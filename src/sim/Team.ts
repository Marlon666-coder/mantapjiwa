import { Vector3 } from 'three';
import type { DifficultyParams } from '../data/difficulty';
import { FORMATIONS, positionFit, type FormationDef } from '../data/formations';
import type { Kit, PlayerData, TeamData, Tactics } from '../data/types';
import { PITCH } from './constants';
import type { MatchEngine } from './MatchEngine';
import { SimPlayer } from './Player';
import type { Side } from './types';

export interface TeamTactical {
  /** 'attack' when we have the ball, 'defend' when they do, 'loose' otherwise. */
  phase: 'attack' | 'defend' | 'loose';
  /** Formation anchor per slot (world coords). */
  anchors: Vector3[];
  /** Player assigned to press the ball carrier. */
  presser: SimPlayer | null;
  /** Second presser / cover. */
  cover: SimPlayer | null;
  /** Marking assignments (player -> opponent). */
  marks: Map<SimPlayer, SimPlayer>;
  /** X coordinate of our defensive line. */
  lineX: number;
  /** Chaser for loose balls. */
  chaser: SimPlayer | null;
  chaserTime: number;
  timer: number;
  /** Player asked to press by the human (through button on defence). */
  calledPresser: SimPlayer | null;
}

export class SimTeam {
  readonly side: Side;
  readonly data: TeamData;
  readonly kit: Kit;
  readonly gkKit: Kit;
  readonly match: MatchEngine;
  formation: FormationDef;
  tactics: Tactics;
  /** Players currently on the pitch, ordered by formation slot. Sent-off players are removed. */
  players: SimPlayer[] = [];
  /** Substitutes available on the bench. */
  bench: SimPlayer[] = [];
  /** Players that already left the pitch (subbed off / sent off). */
  departed: SimPlayer[] = [];
  dir: 1 | -1;
  score = 0;
  subsUsed = 0;
  readonly maxSubs = 5;
  isHuman: boolean;
  params: DifficultyParams;
  opponent!: SimTeam;
  readonly tac: TeamTactical;
  shootoutScore = 0;
  shootoutTaken = 0;

  constructor(
    match: MatchEngine,
    side: Side,
    data: TeamData,
    kit: Kit,
    gkKit: Kit,
    dir: 1 | -1,
    isHuman: boolean,
    params: DifficultyParams,
  ) {
    this.match = match;
    this.side = side;
    this.data = data;
    this.kit = kit;
    this.gkKit = gkKit;
    this.dir = dir;
    this.isHuman = isHuman;
    this.params = params;
    this.formation = FORMATIONS[data.formation] ?? FORMATIONS['4-4-2'];
    this.tactics = { ...data.tactics };
    this.tac = {
      phase: 'loose',
      anchors: this.formation.slots.map(() => new Vector3()),
      presser: null,
      cover: null,
      marks: new Map(),
      lineX: 0,
      chaser: null,
      chaserTime: 0,
      timer: match.rng.next() * 0.2,
      calledPresser: null,
    };
    const byId = new Map<string, PlayerData>(data.squad.map((p) => [p.id, p]));
    const used = new Set<string>();
    this.formation.slots.forEach((slot, i) => {
      const pd = byId.get(data.lineup[i]) ?? data.squad.find((p) => !used.has(p.id) && p.position === slot.position) ?? data.squad.find((p) => !used.has(p.id));
      if (!pd) return;
      used.add(pd.id);
      const sp = new SimPlayer(pd, this, i, slot.role);
      sp.applyAttributes(isHuman ? 0 : params.attrBonus, positionFit(pd.position, slot.position));
      this.players.push(sp);
    });
    for (const pd of data.squad) {
      if (used.has(pd.id)) continue;
      const sp = new SimPlayer(pd, this, -1, pd.position === 'GK' ? 'GK' : 'CM');
      sp.onPitch = false;
      sp.applyAttributes(isHuman ? 0 : params.attrBonus, 1);
      this.bench.push(sp);
    }
  }

  get goalkeeper(): SimPlayer | undefined {
    return this.players.find((p) => p.isGK);
  }

  get ownGoalX(): number {
    return -this.dir * PITCH.halfL;
  }

  get oppGoalX(): number {
    return this.dir * PITCH.halfL;
  }

  /** Convert a team-relative formation coordinate to world space. */
  toWorld(xNorm: number, zNorm: number, out: Vector3, halfWidth: number = PITCH.halfW - 2): Vector3 {
    return out.set(this.ownGoalX + this.dir * xNorm * PITCH.length, 0, zNorm * halfWidth * this.dir);
  }

  /** Distance of a world x from our own goal line (0..105). */
  depthOf(x: number): number {
    return (x - this.ownGoalX) * this.dir;
  }

  allPlayers(): SimPlayer[] {
    return [...this.players, ...this.bench, ...this.departed];
  }

  /** Substitute `out` with `incoming` (from the bench). Returns true on success. */
  substitute(out: SimPlayer, incoming: SimPlayer): boolean {
    if (this.subsUsed >= this.maxSubs) return false;
    const idx = this.players.indexOf(out);
    const bidx = this.bench.indexOf(incoming);
    if (idx < 0 || bidx < 0 || out.sentOff) return false;
    incoming.slot = out.slot;
    incoming.role = out.role;
    incoming.isGK = out.role === 'GK';
    const slotPos = this.formation.slots[out.slot]?.position ?? incoming.data.position;
    incoming.applyAttributes(this.isHuman ? 0 : this.params.attrBonus, positionFit(incoming.data.position, slotPos));
    incoming.onPitch = true;
    incoming.energy = 1;
    incoming.fatigue = 0;
    incoming.teleport(out.pos.x, out.pos.z, out.heading);
    out.onPitch = false;
    out.human = false;
    this.players[idx] = incoming;
    this.bench.splice(bidx, 1);
    this.departed.push(out);
    this.subsUsed++;
    return true;
  }

  sendOff(p: SimPlayer): void {
    const idx = this.players.indexOf(p);
    if (idx < 0) return;
    p.sentOff = true;
    p.onPitch = false;
    p.human = false;
    this.players.splice(idx, 1);
    this.departed.push(p);
  }
}
