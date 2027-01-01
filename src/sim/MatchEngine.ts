import { Vector3 } from 'three';
import { DIFFICULTY_PARAMS, TEAMMATE_PARAMS } from '../data/difficulty';
import { Emitter } from '../core/events';
import { clamp, headingFromDir } from '../core/math';
import { Rng } from '../core/rng';
import { BallPredictor } from '../physics/BallPhysics';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import type { Rapier } from '../physics/rapier';
import { updatePlayerAI } from '../ai/PlayerAI';
import { getAI } from '../ai/PlayerState';
import { updateTeamAI } from '../ai/TeamAI';
import { checkKeeperSave } from '../ai/GoalkeeperAI';
import { resolveKits } from '../data/kits';
import { Ball } from './Ball';
import { updateBallControl } from './BallControl';
import { updateActions, performKick } from './Actions';
import { kickDuration } from './KickTiming';
import { PITCH } from './constants';
import { MatchClock } from './MatchClock';
import { emptyTeamStats, type TeamStats } from './MatchStats';
import { Official } from './Officials';
import type { SimPlayer } from './Player';
import { ReplayRecorder } from './Replay';
import { checkBallOut, processCollisionEvents } from './Rules';
import {
  arrangeCorner,
  arrangeFreeKick,
  arrangeGoalKick,
  arrangeKickoff,
  arrangePenalty,
  clearTakerSpace,
  pickTaker,
} from './SetPieces';
import { Shootout } from './Shootout';
import { SimTeam } from './Team';
import type {
  CardRecord,
  GoalRecord,
  KickRequest,
  MatchConfig,
  MatchEvents,
  MatchPhase,
  SetPieceState,
  SetPieceType,
  Side,
  SkillType,
} from './types';

/** Hook for a local human (or a future network peer) controlling one team. */
export interface MatchController {
  preStep(dt: number): void;
  /** True if this controller takes set pieces for player `p` (waits for input). */
  handlesTaker(p: SimPlayer): boolean;
}

export interface PendingRestart {
  type: SetPieceType;
  team: SimTeam;
  spot: Vector3;
  direct: boolean;
  delay: number;
}

const _v = new Vector3();
const _w = new Vector3();

export const SKILL_DURATION: Record<SkillType, number> = {
  stepover: 0.62,
  feint: 0.5,
  dragback: 0.7,
  roulette: 0.78,
  flick: 0.7,
};

/**
 * The football simulation. Deterministic for a given seed and input sequence,
 * independent from rendering (runs headless in tests).
 */
export class MatchEngine {
  readonly config: MatchConfig;
  readonly physics: PhysicsWorld;
  readonly ball: Ball;
  readonly teams: [SimTeam, SimTeam];
  readonly officials: Official[];
  readonly events = new Emitter<MatchEvents>();
  readonly clock: MatchClock;
  readonly stats: [TeamStats, TeamStats] = [emptyTeamStats(), emptyTeamStats()];
  readonly rng: Rng;
  readonly prediction = new BallPredictor(170, 2);
  readonly replay: ReplayRecorder;
  readonly roster: SimPlayer[];
  private predictionTimer = 0;

  time = 0;
  phase: MatchPhase = 'intro';
  phaseTime = 0;
  setPiece: SetPieceState | null = null;
  pendingRestart: PendingRestart | null = null;
  readonly firstHalfKickoff: SimTeam;
  goals: GoalRecord[] = [];
  cards: CardRecord[] = [];
  possession: SimTeam | null = null;
  lastScorer: SimPlayer | null = null;
  lastGoalSide: Side | null = null;
  offside: { team: SimTeam; players: Set<SimPlayer> } | null = null;
  assistCandidate: { player: SimPlayer; time: number } | null = null;
  controller: MatchController | null = null;
  shootout: Shootout | null = null;
  replaysEnabled = true;
  finished = false;
  paused = false;
  stoppageEvents = 0;
  introDuration = 9;
  /** Set when the last kick was taken from a restart that is exempt from offside. */
  offsideExempt = false;
  /** Diagnostic counters (used by tests / debug overlay). */
  readonly debug: Record<string, number> = {};
  count(key: string): void {
    this.debug[key] = (this.debug[key] ?? 0) + 1;
  }
  /** Seconds the ball has been out of play during the current dead ball. */
  private lastSetPieceTaker: SimPlayer | null = null;

  constructor(R: Rapier, config: MatchConfig) {
    this.config = config;
    this.rng = new Rng(config.seed ?? Math.floor(Math.random() * 1e9));
    this.physics = new PhysicsWorld(R);
    this.ball = new Ball(this.physics);
    this.clock = new MatchClock(config.halfMinutes);
    const kits = resolveKits(config.home, config.away, config.homeKit, config.awayKit);
    const diff = DIFFICULTY_PARAMS[config.difficulty] ?? DIFFICULTY_PARAMS.professional;
    const homeHuman = config.humanSide === 0;
    const awayHuman = config.humanSide === 1;
    const paramsFor = (human: boolean, otherHuman: boolean) => (human ? TEAMMATE_PARAMS : otherHuman ? diff : DIFFICULTY_PARAMS.professional);
    const home = new SimTeam(this, 0, config.home, kits.home, kits.homeGK, 1, homeHuman, paramsFor(homeHuman, awayHuman));
    const away = new SimTeam(this, 1, config.away, kits.away, kits.awayGK, -1, awayHuman, paramsFor(awayHuman, homeHuman));
    home.opponent = away;
    away.opponent = home;
    this.teams = [home, away];
    for (const t of this.teams) for (const p of t.players) p.createBody(this.physics);
    this.roster = [...home.allPlayers(), ...away.allPlayers()];
    this.replay = new ReplayRecorder(this.roster, 10);
    this.officials = [new Official('referee'), new Official('assistant1'), new Official('assistant2')];
    this.firstHalfKickoff = this.rng.chance(0.5) ? home : away;
    if (config.skipIntro) {
      this.beginKickoff(this.firstHalfKickoff);
    } else {
      this.beginIntro();
    }
  }

  // ---------------------------------------------------------------- queries

  get humanTeam(): SimTeam | null {
    return this.config.humanSide === null ? null : this.teams[this.config.humanSide];
  }

  allOnPitch(): SimPlayer[] {
    return [...this.teams[0].players, ...this.teams[1].players];
  }

  isLive(): boolean {
    return this.phase === 'play';
  }

  score(): [number, number] {
    return [this.teams[0].score, this.teams[1].score];
  }

  // ---------------------------------------------------------------- phases

  setPhase(phase: MatchPhase): void {
    if (phase === this.phase) return;
    const prev = this.phase;
    this.phase = phase;
    this.phaseTime = 0;
    this.events.emit('phase', { phase, prev });
  }

  private beginIntro(): void {
    this.setPhase('intro');
    this.phase = 'intro';
    // Players walk out of the tunnel (main stand side, +Z).
    const tunnelZ = PITCH.halfW + 7;
    for (const t of this.teams) {
      t.players.forEach((p, i) => {
        const lane = t.side === 0 ? -0.9 : 0.9;
        p.teleport(lane, tunnelZ + i * 1.4, Math.PI);
        p.resetForRestart();
      });
    }
    this.ball.place(new Vector3(0, 0, 0));
  }

  private updateIntro(): void {
    // Walk to the line-up along the halfway line facing the main camera.
    for (const t of this.teams) {
      t.players.forEach((p, i) => {
        const x = (t.side === 0 ? -1 : 1) * (1.6 + i * 1.15);
        const target = _v.set(x, 0, 4);
        const delay = i * 0.35;
        if (this.phaseTime < delay + 0.2) {
          p.stop();
          return;
        }
        const d = Math.hypot(target.x - p.pos.x, target.z - p.pos.z);
        if (d > 0.3) {
          p.moveTo(target, 0.26, 0.1);
          p.faceTarget = null;
        } else {
          p.stop();
          p.faceTarget = p.faceTargetStore.set(p.pos.x, 0, 40);
        }
      });
    }
    if (this.phaseTime > this.introDuration) this.beginKickoff(this.firstHalfKickoff);
  }

  skipIntro(): void {
    if (this.phase === 'intro') this.beginKickoff(this.firstHalfKickoff);
  }

  beginKickoff(team: SimTeam): void {
    this.applyPendingAISubs();
    this.ball.place(new Vector3(0, 0, 0));
    this.ball.lastTouch = null;
    this.offside = null;
    for (const t of this.teams) for (const p of t.players) p.resetForRestart();
    const taker = arrangeKickoff(team);
    this.setPiece = { type: 'kickoff', team, spot: new Vector3(0, 0, 0), taker, time: 0, ready: false, direct: false };
    this.setPhase('kickoff');
    this.events.emit('setpiece', { type: 'kickoff', team });
  }

  private enterDeadBall(restart: PendingRestart): void {
    this.pendingRestart = restart;
    this.clock.running = true;
    this.setPhase('deadball');
  }

  /** Called by Rules when the ball leaves the pitch. */
  ballOut(type: SetPieceType, team: SimTeam, spot: Vector3): void {
    if (this.phase !== 'play') return;
    this.events.emit('out', { type, team });
    if (type === 'corner') this.stats[team.side].corners++;
    this.events.emit('whistle', { type: 'short' });
    this.enterDeadBall({ type, team, spot: spot.clone(), direct: false, delay: 1.25 });
  }

  /** Called by Rules for fouls and offsides. */
  stopForFreeKick(type: 'freekick' | 'penalty', team: SimTeam, spot: Vector3, direct: boolean, delay: number): void {
    if (this.phase !== 'play') return;
    this.events.emit('whistle', { type: 'short' });
    this.enterDeadBall({ type, team, spot: spot.clone(), direct, delay });
  }

  private beginRestart(): void {
    const r = this.pendingRestart;
    this.pendingRestart = null;
    if (!r) {
      this.setPhase('play');
      return;
    }
    if (this.checkHalfEnd(true)) return;
    this.applyPendingAISubs();
    for (const t of this.teams) for (const p of t.players) p.resetForRestart();
    const spot = r.spot.clone();
    spot.x = clamp(spot.x, -PITCH.halfL, PITCH.halfL);
    spot.z = clamp(spot.z, -PITCH.halfW, PITCH.halfW);
    let taker: SimPlayer;
    switch (r.type) {
      case 'throwin': {
        spot.z = Math.sign(spot.z || 1) * (PITCH.halfW + 0.35);
        taker = pickTaker(r.team, (p) => -Math.hypot(p.pos.x - spot.x, p.pos.z - spot.z) + (p.role === 'FB' ? 6 : 0));
        taker.resetForRestart();
        taker.teleport(spot.x, spot.z, headingFromDir(0, -Math.sign(spot.z)));
        clearTakerSpace(r.team, spot, 2.2);
        this.ball.hold(taker, taker.handPoint(_v).setY(2.15));
        break;
      }
      case 'corner': {
        spot.x = Math.sign(spot.x) * (PITCH.halfL - 0.35);
        spot.z = Math.sign(spot.z || 1) * (PITCH.halfW - 0.35);
        taker = arrangeCorner(r.team, spot);
        this.ball.place(spot);
        break;
      }
      case 'goalkick': {
        const gx = r.team.ownGoalX + r.team.dir * 5.2;
        spot.set(gx, 0, Math.sign(spot.z || 1) * 4.5);
        taker = arrangeGoalKick(r.team, spot);
        this.ball.place(spot);
        break;
      }
      case 'penalty': {
        taker = arrangePenalty(r.team, null);
        spot.set(r.team.oppGoalX - r.team.dir * PITCH.penaltySpot, 0, 0);
        this.ball.place(spot);
        break;
      }
      case 'freekick':
      default: {
        // Move free kicks out of the goal area edges a little.
        const res = arrangeFreeKick(r.team, spot, r.direct);
        taker = res.taker;
        this.ball.place(spot);
        break;
      }
    }
    this.offsideExempt = r.type === 'throwin' || r.type === 'corner' || r.type === 'goalkick';
    // Taker stands just behind the ball facing the default target.
    if (r.type !== 'throwin') {
      const aimX = r.type === 'goalkick' ? r.team.ownGoalX + r.team.dir * 50 : r.team.oppGoalX;
      const aimZ = r.type === 'corner' ? 0 : spot.z * 0.2;
      _w.set(aimX - spot.x, 0, aimZ - spot.z).normalize();
      taker.teleport(spot.x - _w.x * 0.7, spot.z - _w.z * 0.7, headingFromDir(_w.x, _w.z));
    }
    this.setPiece = { type: r.type, team: r.team, spot, taker, time: 0, ready: false, direct: r.direct };
    this.setPhase('setpiece');
    this.events.emit('setpiece', { type: r.type, team: r.team });
  }

  private updateSetPiece(dt: number): void {
    const sp = this.setPiece;
    if (!sp || !sp.taker) {
      this.setPhase('play');
      return;
    }
    sp.time += dt;
    if (!sp.ready && sp.time > (sp.type === 'kickoff' ? 1.4 : 0.9)) {
      sp.ready = true;
      if (sp.type === 'kickoff' || sp.type === 'penalty') this.events.emit('whistle', { type: 'short' });
    }
    const taker = sp.taker;
    // Non-takers hold position (throw-ins let the AI move).
    for (const t of this.teams) {
      for (const p of t.players) {
        if (p === taker) continue;
        if (sp.type === 'throwin' && sp.time > 0.5) {
          updatePlayerAI(p, dt);
        } else {
          p.stop();
          p.faceTarget = p.faceTargetStore.copy(this.ball.pos);
        }
      }
    }
    if (sp.type === 'throwin' && this.ball.heldBy === taker) {
      this.ball.moveHeld(taker.handPoint(_v).setY(2.15));
    }
    taker.stop();
    if (!sp.ready || taker.action === 'kick') return;
    const human = this.controller?.handlesTaker(taker) ?? false;
    if (human && sp.time < 18) return;
    const ai = getAI(taker);
    if (sp.time < 1.2 + (ai.setPieceTimer || 0.6)) {
      if (!ai.setPieceTimer) ai.setPieceTimer = this.rng.range(0.3, 1.3);
      return;
    }
    ai.setPieceTimer = 0;
    this.aiTakeSetPiece(sp);
  }

  private aiTakeSetPiece(sp: SetPieceState): void {
    const taker = sp.taker;
    if (!taker) return;
    const team = sp.team;
    const rng = this.rng;
    const mates = team.players.filter((p) => p !== taker && p.onPitch);
    const openest = (maxD: number, minD = 5) => {
      let best: SimPlayer | null = null;
      let bs = -Infinity;
      for (const p of mates) {
        const d = Math.hypot(p.pos.x - sp.spot.x, p.pos.z - sp.spot.z);
        if (d > maxD || d < minD || p.isGK) continue;
        let open = 99;
        for (const o of team.opponent.players) open = Math.min(open, Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z));
        const s = Math.min(open, 8) + team.depthOf(p.pos.x) * 0.03;
        if (s > bs) {
          bs = s;
          best = p;
        }
      }
      return best;
    };
    let req: KickRequest | null = null;
    switch (sp.type) {
      case 'kickoff': {
        const to = mates.filter((p) => !p.isGK).sort((a, b) => Math.hypot(a.pos.x, a.pos.z) - Math.hypot(b.pos.x, b.pos.z))[0];
        if (to) req = { kind: 'pass', target: to.pos.clone(), receiver: to, power: 0.35, curve: 0 };
        break;
      }
      case 'throwin': {
        const to = openest(22, 4);
        if (to) req = { kind: 'throwin', target: to.pos.clone(), receiver: to, power: 0.5, curve: 0 };
        else req = { kind: 'throwin', target: new Vector3(sp.spot.x + team.dir * 12, 0, sp.spot.z * 0.6), receiver: null, power: 0.5, curve: 0 };
        break;
      }
      case 'corner': {
        const box = mates.filter((p) => team.depthOf(p.pos.x) > 86 && Math.abs(p.pos.z) < 12);
        if (box.length && rng.chance(0.85)) {
          const to = box.sort((a, b) => b.heightM + b.phy / 100 - (a.heightM + a.phy / 100))[rng.int(0, Math.min(2, box.length - 1))];
          const tgt = to.pos.clone();
          req = { kind: 'cross', target: tgt, receiver: to, power: 0.55, curve: sp.spot.z * team.dir > 0 ? 1 : -1 };
        } else {
          const to = openest(16, 4);
          if (to) req = { kind: 'pass', target: to.pos.clone(), receiver: to, power: 0.4, curve: 0 };
        }
        break;
      }
      case 'goalkick': {
        const short = openest(26, 8);
        if (short && (team.tactics.style === 'possession' || rng.chance(0.45))) {
          req = { kind: 'pass', target: short.pos.clone(), receiver: short, power: 0.5, curve: 0 };
        } else {
          let fwd: SimPlayer | null = null;
          for (const p of mates) if (!fwd || team.depthOf(p.pos.x) > team.depthOf(fwd.pos.x)) fwd = p;
          const tgt = new Vector3(team.ownGoalX + team.dir * rng.range(50, 64), 0, fwd ? fwd.pos.z : 0);
          req = { kind: 'lob', target: tgt, receiver: fwd, power: 0.9, curve: 0 };
        }
        break;
      }
      case 'penalty': {
        const side = rng.chance(0.5) ? 1 : -1;
        const target = new Vector3(team.oppGoalX + team.dir * 0.3, rng.chance(0.6) ? 0.4 : 1.4, side * (PITCH.goalHalfW - 0.6 - rng.next() * 0.9));
        req = { kind: 'shot', target, receiver: null, power: 0.78, curve: 0 };
        break;
      }
      case 'freekick':
      default: {
        const dGoal = Math.hypot(team.oppGoalX - sp.spot.x, sp.spot.z);
        if (sp.direct && dGoal < 30 && Math.abs(sp.spot.z) < 22 && rng.chance(0.65)) {
          const side = sp.spot.z > 0 ? -1 : 1;
          const target = new Vector3(team.oppGoalX + team.dir * 0.3, 1.6 + rng.next() * 0.6, side * (PITCH.goalHalfW - 0.55));
          const curve = -side * team.dir > 0 ? 1 : -1;
          req = { kind: 'finesse', target, receiver: null, power: 0.72, curve };
        } else if (sp.direct && dGoal < 38) {
          const box = mates.filter((p) => team.depthOf(p.pos.x) > 84);
          const to = box[rng.int(0, Math.max(0, box.length - 1))];
          if (to) req = { kind: 'cross', target: to.pos.clone(), receiver: to, power: 0.55, curve: 0 };
        }
        if (!req) {
          const to = openest(30, 5);
          if (to) req = { kind: 'pass', target: to.pos.clone(), receiver: to, power: 0.5, curve: 0 };
          else req = { kind: 'lob', target: new Vector3(sp.spot.x + team.dir * 30, 0, 0), receiver: null, power: 0.8, curve: 0 };
        }
      }
    }
    if (req) this.requestKick(taker, req);
  }

  private celebrationSpot = new Vector3();

  /** Called by Rules when a goal is scored. */
  goalScored(scoringTeam: SimTeam): void {
    if (this.phase !== 'play') return;
    const lt = this.ball.lastTouch;
    const ownGoal = !!lt && lt.team !== scoringTeam;
    let scorer: SimPlayer = lt?.player ?? scoringTeam.players[scoringTeam.players.length - 1];
    if (!lt) scorer = scoringTeam.players[scoringTeam.players.length - 1];
    scoringTeam.score++;
    const assist =
      !ownGoal && this.assistCandidate && this.assistCandidate.player !== scorer && this.assistCandidate.player.team === scoringTeam && this.time - this.assistCandidate.time < 9
        ? this.assistCandidate.player
        : null;
    if (!ownGoal) scorer.stats.goals++;
    if (assist) assist.stats.assists++;
    const record: GoalRecord = {
      side: scoringTeam.side,
      scorerId: scorer.data.id,
      scorerName: scorer.name,
      assistName: assist ? assist.name : null,
      minute: this.clock.minuteLabel(),
      ownGoal,
      penalty: this.lastSetPieceTaker === scorer && this.lastRestartType === 'penalty' && this.time - this.lastRestartTime < 4,
    };
    this.goals.push(record);
    this.lastScorer = ownGoal ? null : scorer;
    this.lastGoalSide = scoringTeam.side;
    this.stoppageEvents += 1;
    this.events.emit('goal', { ...record, scorer });
    this.events.emit('whistle', { type: 'long' });
    this.setPhase('goal');
    this.clock.running = false;
    // Celebration choice.
    const celebrator = ownGoal ? (assist ?? scoringTeam.players.find((p) => !p.isGK) ?? scorer) : scorer;
    const types = ['kneeslide', 'airplane', 'jump', 'point'] as const;
    celebrator.celebration = types[this.rng.int(0, types.length - 1)];
    this.celebrant = celebrator;
    const sx = Math.sign(this.ball.pos.x) || 1;
    const sz = celebrator.pos.z >= 0 ? 1 : -1;
    this.celebrationSpot.set(sx * (PITCH.halfL - 6), 0, sz * (PITCH.halfW - 3));
  }

  celebrant: SimPlayer | null = null;
  lastRestartType: SetPieceType | null = null;
  lastRestartTime = -10;

  private updateGoalPhases(dt: number): void {
    const scorer = this.celebrant;
    const scoringSide = this.lastGoalSide;
    for (const t of this.teams) {
      for (const p of t.players) {
        if (p === scorer) continue;
        if (t.side === scoringSide) {
          // Join the celebration.
          if (scorer) {
            const d = Math.hypot(scorer.pos.x - p.pos.x, scorer.pos.z - p.pos.z);
            if (p.isGK) {
              if (p.action !== 'celebrate' && this.phaseTime > 0.5) p.startAction('celebrate', 0, 4);
              p.stop();
            } else if (d > 2.2) {
              p.moveTo(scorer.pos, 0.95, 1.8);
              p.faceTarget = null;
            } else {
              p.stop();
              p.faceTarget = p.faceTargetStore.copy(scorer.pos);
              if (p.action !== 'celebrate') p.startAction('celebrate', 0, 5);
            }
          }
        } else {
          if (p.action !== 'dejected' && this.phaseTime > 0.4 + (p.slot % 4) * 0.15) p.startAction('dejected', 0, p.slot % 2);
          const k = Math.max(0, 1 - 3 * dt);
          p.vel.multiplyScalar(k);
          p.stop();
        }
      }
    }
    if (scorer) {
      const d = Math.hypot(this.celebrationSpot.x - scorer.pos.x, this.celebrationSpot.z - scorer.pos.z);
      if (scorer.action !== 'celebrate') scorer.startAction('celebrate', 0, 0);
      if (scorer.actionParam === 0 && d > 2.5 && this.phaseTime < 4) {
        scorer.moveTo(this.celebrationSpot, 1, 1);
        scorer.faceTarget = null;
      } else {
        scorer.actionParam = 1 + ['kneeslide', 'airplane', 'jump', 'point'].indexOf(scorer.celebration);
        if (scorer.celebration === 'kneeslide' && scorer.actionTime < 0.1) {
          // keep momentum for the slide
        }
        scorer.stop();
        scorer.faceTarget = scorer.faceTargetStore.set(0, 0, 0);
      }
    }
  }

  private finishCelebration(): void {
    for (const t of this.teams) for (const p of t.players) p.endAction();
    const concede = this.lastGoalSide === null ? this.teams[0] : this.teams[1 - this.lastGoalSide];
    if (this.checkHalfEnd(true)) return;
    this.beginKickoff(concede);
  }

  /** Called by the view when the replay finished or was skipped. */
  finishReplay(): void {
    if (this.phase !== 'replay') return;
    this.finishCelebration();
  }

  /** Skip the celebration (and replay) straight to the kickoff. */
  skipCelebration(): void {
    if (this.phase === 'goal' || this.phase === 'celebration') {
      if (this.replaysEnabled) this.setPhase('replay');
      else this.finishCelebration();
    }
  }

  /** Returns true if the half ended. */
  private checkHalfEnd(force = false): boolean {
    const c = this.clock;
    if (!c.addedAnnounced && c.gameSeconds >= c.halfEnd) {
      c.addedAnnounced = true;
      c.addedMinutes = clamp(Math.round(1 + this.stoppageEvents * 0.6 + this.rng.next() * 1.5), 1, 6);
      this.stoppageEvents = 0;
      this.events.emit('addedTime', { minutes: c.addedMinutes, half: c.half });
    }
    if (!c.addedAnnounced || !c.halfOver) return false;
    if (!force && this.phase === 'play') {
      // Let a dangerous attack finish (up to 40 game seconds).
      const over = c.gameSeconds - (c.halfEnd + c.addedMinutes * 60);
      const b = this.ball.pos;
      const dangerous = Math.abs(b.x) > PITCH.halfL - 28 && (this.ball.owner || this.ball.sinceKick < 2);
      if (dangerous && over < 40) return false;
    }
    if (this.phase === 'setpiece' && this.setPiece?.type === 'penalty') return false;
    this.endHalf();
    return true;
  }

  private endHalf(): void {
    this.clock.running = false;
    this.ball.place(this.ball.pos);
    for (const t of this.teams) for (const p of t.players) p.resetForRestart();
    if (this.clock.half === 1) {
      this.events.emit('whistle', { type: 'double' });
      this.setPhase('halftime');
    } else {
      this.events.emit('whistle', { type: 'triple' });
      this.setPhase('fulltime');
      const [a, b] = this.score();
      if (this.config.knockout && a === b) {
        this.shootout = new Shootout(this);
      } else {
        this.finished = true;
      }
    }
  }

  /** Called by the UI after the half-time screen. */
  startSecondHalf(): void {
    if (this.phase !== 'halftime') return;
    this.clock.startSecondHalf();
    for (const t of this.teams) t.dir = t.dir === 1 ? -1 : 1;
    const kick = this.firstHalfKickoff.opponent;
    this.beginKickoff(kick);
  }

  /** Called by the UI when a shoot-out should start (after the full-time whistle). */
  startShootout(): void {
    if (this.shootout && this.phase === 'fulltime') {
      this.setPhase('shootout');
      this.shootout.begin();
    }
  }

  onShootoutFinished(): void {
    this.finished = true;
    this.setPhase('fulltime');
  }

  winnerSide(): Side | null {
    const [a, b] = this.score();
    if (a > b) return 0;
    if (b > a) return 1;
    if (this.shootout && this.shootout.done) return this.shootout.winner();
    return null;
  }

  // ---------------------------------------------------------------- requests (AI + human)

  /** Start a kick (pass / shot / ...). Returns false if the player cannot kick now. */
  requestKick(p: SimPlayer, req: KickRequest): boolean {
    if (!p.onPitch || p.sentOff) return false;
    if (p.action === 'kick' && !p.actionFired) return false;
    if (!(p.action === 'none' || p.action === 'hold' || p.action === 'skill')) return false;
    const held = this.ball.heldBy === p;
    const owner = this.ball.owner === p;
    const sp = this.setPiece;
    const spPhase = this.phase === 'setpiece' || this.phase === 'kickoff' || this.phase === 'shootout';
    const atSetPiece = spPhase && sp && sp.taker === p;
    if (spPhase && !atSetPiece && this.phase !== 'shootout') return false;
    if (this.phase === 'shootout' && !atSetPiece && !held && !owner) return false;
    if (atSetPiece && !sp.ready) return false;
    if (!held && !owner && !atSetPiece) {
      // First-time kick: buffer until the ball arrives (within a short window).
      const d = Math.hypot(this.ball.pos.x - p.pos.x, this.ball.pos.z - p.pos.z);
      if (d > 1.3) {
        p.pendingKick = { ...req, firstTime: true };
        p.pendingKickTime = 1.1;
        return true;
      }
      req = { ...req, firstTime: true };
    }
    if (atSetPiece) {
      // Face the kick direction from behind the ball.
      const spot = this.ball.pos;
      _w.set(req.target.x - spot.x, 0, req.target.z - spot.z).normalize();
      if (sp.type !== 'throwin') p.teleport(spot.x - _w.x * 0.55, spot.z - _w.z * 0.55, headingFromDir(_w.x, _w.z));
      else p.heading = headingFromDir(_w.x, _w.z);
    }
    p.startAction('kick', kickDuration(req.kind));
    p.kick = req;
    if (held && p.isGK && (req.kind === 'pass' || req.kind === 'lob')) {
      req.kind = req.kind === 'pass' ? 'gkthrow' : 'gkpunt';
    }
    return true;
  }

  requestTackle(p: SimPlayer): boolean {
    if (!p.canAct() || p.tackleCooldown > 0 || this.phase !== 'play') return false;
    p.startAction('tackle', 0.55);
    p.tackleCooldown = 0.9;
    // Lunge towards where the ball will be.
    const b = this.ball;
    _w.set(b.pos.x + b.vel.x * 0.2 - p.pos.x, 0, b.pos.z + b.vel.z * 0.2 - p.pos.z);
    if (_w.lengthSq() > 0.01) {
      _w.normalize();
      p.heading = headingFromDir(_w.x, _w.z);
      p.vel.addScaledVector(_w, 1.6);
    }
    return true;
  }

  requestSlide(p: SimPlayer): boolean {
    if (!p.canAct() || p.tackleCooldown > 0 || this.phase !== 'play') return false;
    p.startAction('slide', 1.15);
    p.tackleCooldown = 1.6;
    p.slideWonBall = false;
    p.forward(_v);
    const sp = Math.max(p.speed + 1.2, 6.6);
    p.vel.set(_v.x * sp, 0, _v.z * sp);
    return true;
  }

  requestHeader(p: SimPlayer, target: Vector3, shot: boolean): boolean {
    if (!p.canAct()) return false;
    // Solve jump so the head meets the ball.
    let tArrive = 0.35;
    let hArrive = 1.9;
    let best = Infinity;
    for (let i = 0; i < this.prediction.count; i++) {
      const s = this.prediction.samples[i];
      if (s.t > 0.8) break;
      const d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z);
      if (d < best && s.y > 1.0) {
        best = d;
        tArrive = Math.max(0.15, s.t);
        hArrive = s.y;
      }
    }
    const need = clamp(hArrive - p.heightM * 0.93, 0, 0.75);
    const g = 9.81;
    const v = clamp((need + 0.5 * g * tArrive * tArrive) / tArrive, 0, 3.9);
    p.startAction('jump', 0.95);
    p.jumpVel = need > 0.08 ? v : 0;
    p.kick = { kind: 'header', target, receiver: null, power: 0.7, curve: 0, headerShot: shot };
    p.actionParam = shot ? 1 : 0;
    return true;
  }

  requestSkill(p: SimPlayer, type: SkillType, dir: Vector3): boolean {
    if (!p.canAct() || this.ball.owner !== p || this.phase !== 'play') return false;
    p.startAction('skill', SKILL_DURATION[type]);
    p.skill = type;
    p.skillDir.copy(dir).setY(0).normalize();
    p.actionParam = ['stepover', 'dragback', 'roulette', 'flick', 'feint'].indexOf(type);
    // Defenders nearby are wrong-footed depending on skill.
    for (const o of p.team.opponent.players) {
      const d = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
      if (d < 3.2 && !o.isGK) {
        const chance = clamp(0.35 + (p.dri - o.def) / 60, 0.1, 0.85);
        if (this.rng.chance(chance)) o.beaten = 0.55 + p.dri / 300;
      }
    }
    return true;
  }

  /** Start a goalkeeper dive towards `point` which the ball reaches in `time` seconds. */
  startDive(gk: SimPlayer, point: Vector3, time: number): void {
    const team = gk.team;
    const lateral = point.z - gk.pos.z;
    const forwardStep = clamp((point.x - gk.pos.x) * team.dir, -0.5, 1.2);
    const maxReach = (2.2 + (gk.gk / 100) * 1.25) * team.params.gkReach;
    const reach = clamp(Math.abs(lateral) - 0.35, 0.1, maxReach);
    const dir = new Vector3(forwardStep * team.dir * 0.3, 0, Math.sign(lateral) || 1).normalize();
    // Side relative to the keeper's facing (right = cross(forward, up)).
    gk.forward(_v);
    const rightX = _v.z;
    const rightZ = -_v.x;
    const side = Math.sign(dir.x * rightX + dir.z * rightZ) || 1;
    gk.startAction('dive', 1.35);
    gk.dive = { dir, height: clamp(point.y, 0.15, 2.5), reach, side, resolved: false };
    gk.actionParam = side;
    gk.tackleCooldown = 0.6;
    void time;
  }

  keeperCatch(gk: SimPlayer): void {
    const b = this.ball;
    b.hold(gk, gk.handPoint(_v));
    b.pass = null;
    b.shotBy = null;
    this.registerTouch(gk, 'save', true);
    getAI(gk).holdTimer = 0;
    if (gk.action !== 'dive') gk.startAction('catch', 0.5);
    this.setPossession(gk.team);
    this.offside = null;
  }

  registerTouch(p: SimPlayer, kind: 'touch' | 'deflect' | 'tackle' | 'save' | KickRequest['kind'], deliberate: boolean): void {
    this.ball.lastTouch = { player: p, team: p.team, time: this.time, deliberate, kind };
    p.lastTouchAnim = this.time;
  }

  setPossession(team: SimTeam | null): void {
    if (team === this.possession) return;
    this.possession = team;
    this.events.emit('possession', { team });
  }

  /** Substitution (human or AI). Only while the ball is dead or at half-time. */
  substitute(side: Side, out: SimPlayer, incoming: SimPlayer): boolean {
    const team = this.teams[side];
    const live = this.phase === 'play';
    if (live) return false;
    const wasHuman = out.human;
    if (!team.substitute(out, incoming)) return false;
    if (out.body) out.removeBody(this.physics);
    incoming.createBody(this.physics);
    incoming.human = wasHuman;
    this.stoppageEvents += 0.5;
    this.events.emit('sub', { side, out, in: incoming });
    return true;
  }

  // ---------------------------------------------------------------- main step

  step(dt: number): void {
    if (this.paused) return;
    if (this.phase === 'replay' || this.phase === 'halftime') return;
    if (this.phase === 'fulltime' && (this.finished || !this.shootout)) return;
    if (this.phase === 'fulltime' && this.shootout && !this.shootout.started) {
      this.phaseTime += dt;
      if (this.phaseTime > 3) this.startShootout();
      return;
    }
    this.time += dt;
    this.phaseTime += dt;
    if (this.phase === 'play') this.clock.running = true;
    this.clock.tick(this.phase === 'play' || this.phase === 'deadball' || this.phase === 'setpiece' ? dt : 0);

    // Shared ball prediction (AI + keepers).
    this.predictionTimer -= dt;
    if (this.predictionTimer <= 0 || this.ball.sinceKick < dt * 1.5) {
      this.predictionTimer = 0.1;
      this.prediction.run(this.ball.pos, this.ball.vel, this.ball.spin, 5.5);
    }

    switch (this.phase) {
      case 'intro':
        this.updateIntro();
        break;
      case 'kickoff':
      case 'setpiece':
        this.updateSetPiece(dt);
        break;
      case 'deadball':
        this.updateDeadBall(dt);
        if (this.phaseTime > (this.pendingRestart?.delay ?? 1.2)) this.beginRestart();
        break;
      case 'goal':
        this.updateGoalPhases(dt);
        if (this.phaseTime > 1.8) this.setPhase('celebration');
        break;
      case 'celebration':
        this.updateGoalPhases(dt);
        if (this.phaseTime > 5.2) {
          if (this.replaysEnabled) this.setPhase('replay');
          else this.finishCelebration();
        }
        break;
      case 'shootout':
        this.shootout?.update(dt);
        break;
      default:
        break;
    }

    if (this.phase === 'play') {
      this.controller?.preStep(dt);
      updateTeamAI(this.teams[0], dt);
      updateTeamAI(this.teams[1], dt);
      for (const t of this.teams) for (const p of t.players) updatePlayerAI(p, dt);
    } else if (this.phase === 'kickoff' || this.phase === 'setpiece' || this.phase === 'shootout') {
      this.controller?.preStep(dt);
    }

    updateActions(this, dt);
    const frac = this.clock.matchFraction;
    for (const t of this.teams) for (const p of t.players) p.update(dt, frac);
    this.separatePlayers();
    if (this.phase === 'play' || this.phase === 'shootout') updateBallControl(this, dt);
    else if (this.ball.heldBy && this.phase !== 'setpiece') this.ball.moveHeld(this.ball.heldBy.handPoint(_v));

    // Physics.
    this.ball.preStep(dt);
    for (const t of this.teams) {
      for (const p of t.players) {
        const collide =
          !p.isGK &&
          this.ball.owner !== p &&
          p.kickCooldown <= 0 &&
          (this.phase === 'play' || this.phase === 'deadball' || this.phase === 'shootout');
        p.syncBody(collide);
      }
    }
    this.physics.step();
    this.ball.postStep();
    processCollisionEvents(this);

    if (this.phase === 'play' || this.phase === 'shootout') {
      for (const t of this.teams) {
        const gk = t.goalkeeper;
        if (gk && checkKeeperSave(gk)) break;
      }
    }
    if (this.phase === 'play' || this.phase === 'shootout') checkBallOut(this);
    if (this.ball.heldBy) this.ball.moveHeld(this.ball.heldBy.handPoint(_v).setY(this.ball.heldBy.handPoint(_v).y + (this.ball.heldBy.action === 'hold' ? 0 : 0)));

    for (const o of this.officials) o.update(this, dt);

    // Possession stats.
    if (this.phase === 'play') {
      const ctrl = this.ball.owner ?? this.ball.heldBy;
      if (ctrl) this.setPossession(ctrl.team);
      if (this.possession) this.stats[this.possession.side].possession += dt;
      this.checkHalfEnd(false);
      this.aiSubstitutions();
    }
    if (this.phase === 'play' || this.phase === 'goal' || this.phase === 'deadball' || this.phase === 'setpiece' || this.phase === 'kickoff') {
      this.replay.record(dt, this.time);
    }
  }

  private updateDeadBall(dt: number): void {
    // Players relax towards their shape.
    for (const t of this.teams) {
      for (const p of t.players) {
        if (p.human) continue;
        const a = t.tac.anchors[p.slot];
        if (a) p.moveTo(a, 0.35, 1);
        p.faceTarget = p.faceTargetStore.copy(this.ball.pos);
      }
    }
    void dt;
  }

  /** Soft collision between players. */
  private separatePlayers(): void {
    const ps = this.allOnPitch();
    const minD = 0.62;
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i];
      if (!a.onPitch) continue;
      for (let j = i + 1; j < ps.length; j++) {
        const b = ps[j];
        if (!b.onPitch) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= minD * minD || d2 < 1e-8) continue;
        const d = Math.sqrt(d2);
        const push = (minD - d) * 0.5;
        const nx = dx / d;
        const nz = dz / d;
        // Stronger players move less.
        const wa = b.phy / (a.phy + b.phy);
        a.pos.x -= nx * push * 2 * wa;
        a.pos.z -= nz * push * 2 * wa;
        b.pos.x += nx * push * 2 * (1 - wa);
        b.pos.z += nz * push * 2 * (1 - wa);
      }
    }
  }

  private subTimer = 0;

  private aiSubstitutions(): void {
    this.subTimer -= 1 / 60;
    if (this.subTimer > 0) return;
    this.subTimer = 5;
    // AI subs happen at the next dead ball; we only schedule here.
    for (const t of this.teams) {
      if (t.isHuman) continue;
      if (this.clock.gameSeconds < 55 * 60 && !t.players.some((p) => p.injured)) continue;
      if (t.subsUsed >= t.maxSubs) continue;
      const tired = t.players.filter((p) => !p.isGK && (p.energy < 0.55 || p.injured)).sort((a, b) => a.energy - b.energy)[0];
      if (tired) this.pendingAISubs.add(tired);
    }
  }

  readonly pendingAISubs = new Set<SimPlayer>();

  /** Apply AI substitutions during dead balls (called from Rules/restarts). */
  applyPendingAISubs(): void {
    for (const out of Array.from(this.pendingAISubs)) {
      this.pendingAISubs.delete(out);
      const t = out.team;
      if (!out.onPitch || t.isHuman) continue;
      const slotPos = t.formation.slots[out.slot]?.position;
      const options = t.bench.filter((b) => (out.isGK ? b.data.position === 'GK' : b.data.position !== 'GK'));
      options.sort((a, b) => (b.data.position === slotPos ? 1 : 0) - (a.data.position === slotPos ? 1 : 0) || b.data.attrs.sta - a.data.attrs.sta);
      const incoming = options[0];
      if (incoming) this.substitute(t.side, out, incoming);
    }
  }

  /** Called by Actions after a set-piece kick to resume play. */
  onSetPieceKicked(p: SimPlayer): void {
    const sp = this.setPiece;
    if (!sp) return;
    this.lastSetPieceTaker = p;
    this.lastRestartType = sp.type;
    this.lastRestartTime = this.time;
    this.setPiece = null;
    this.ball.unfreeze();
    p.controlCooldown = Math.max(p.controlCooldown, 0.75);
    if (this.phase === 'kickoff' || this.phase === 'setpiece') {
      this.setPhase('play');
      this.clock.running = true;
    }
  }

  dispose(): void {
    this.events.clear();
    this.physics.dispose();
  }

  /** Execute a kick immediately (used by tests / shoot-out). */
  forceKick(p: SimPlayer, req: KickRequest): void {
    p.kick = req;
    performKick(this, p, req);
  }
}
