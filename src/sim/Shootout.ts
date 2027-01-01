import { Vector3 } from 'three';
import { PITCH } from './constants';
import type { MatchEngine } from './MatchEngine';
import type { SimPlayer } from './Player';
import { arrangePenalty } from './SetPieces';
import type { Side } from './types';

export interface ShootoutKick {
  side: Side;
  scored: boolean;
  takerName: string;
}

/** Penalty shoot-out state machine (both teams shoot at the +X goal). */
export class Shootout {
  started = false;
  done = false;
  readonly kicks: ShootoutKick[] = [];
  readonly scores: [number, number] = [0, 0];
  readonly taken: [number, number] = [0, 0];
  current: Side = 0;
  state: 'aim' | 'flight' | 'result' = 'aim';
  timer = 0;
  taker: SimPlayer | null = null;
  keeper: SimPlayer | null = null;
  private order: [SimPlayer[], SimPlayer[]];
  private keeperDived = false;

  constructor(private readonly m: MatchEngine) {
    const ord = (side: Side) =>
      [...m.teams[side].players].filter((p) => !p.isGK).sort((a, b) => b.sho + b.phy * 0.2 - (a.sho + a.phy * 0.2)).concat(m.teams[side].players.filter((p) => p.isGK));
    this.order = [ord(0), ord(1)];
    this.current = m.rng.chance(0.5) ? 0 : 1;
  }

  begin(): void {
    this.started = true;
    this.setupKick();
  }

  private setupKick(): void {
    const m = this.m;
    const shooting = m.teams[this.current];
    const defending = shooting.opponent;
    shooting.dir = 1;
    defending.dir = -1;
    const list = this.order[this.current];
    const taker = list[this.taken[this.current] % list.length];
    this.taker = taker;
    this.keeper = defending.goalkeeper ?? null;
    for (const t of m.teams) for (const p of t.players) p.resetForRestart();
    arrangePenalty(shooting, taker, true);
    const spot = new Vector3(PITCH.halfL - PITCH.penaltySpot, 0, 0);
    m.ball.place(spot);
    m.ball.lastTouch = null;
    m.setPiece = { type: 'penalty', team: shooting, spot, taker, time: 0, ready: false, direct: true };
    this.state = 'aim';
    this.timer = 0;
    this.keeperDived = false;
  }

  update(dt: number): void {
    const m = this.m;
    this.timer += dt;
    for (const t of m.teams) {
      for (const p of t.players) {
        if (p === this.taker || p === this.keeper) continue;
        p.stop();
        p.faceTarget = p.faceTargetStore.set(PITCH.halfL, 0, 0);
      }
    }
    const sp = m.setPiece;
    switch (this.state) {
      case 'aim': {
        if (this.taker && m.ball.sinceKick < 0.05 && m.ball.lastTouch?.player === this.taker) {
          this.state = 'flight';
          this.timer = 0;
          this.aiKeeperDive();
          break;
        }
        if (!sp || !this.taker) return;
        sp.time += dt;
        if (!sp.ready && sp.time > 1) {
          sp.ready = true;
          m.events.emit('whistle', { type: 'short' });
        }
        this.taker.stop();
        if (this.keeper) {
          this.keeper.stop();
          this.keeper.faceTarget = this.keeper.faceTargetStore.copy(m.ball.pos);
        }
        const human = m.controller?.handlesTaker(this.taker) ?? false;
        if (sp.ready && (!human || sp.time > 20) && this.taker.action !== 'kick' && sp.time > 2) {
          const side = m.rng.chance(0.5) ? 1 : -1;
          const target = new Vector3(PITCH.halfL + 0.3, m.rng.chance(0.6) ? 0.45 : 1.45, side * (PITCH.goalHalfW - 0.55 - m.rng.next() * 1));
          m.requestKick(this.taker, { kind: 'shot', target, receiver: null, power: 0.72 + m.rng.next() * 0.15, curve: 0 });
        }
        break;
      }
      case 'flight':
        if (!this.keeperDived) this.aiKeeperDive();
        if (this.timer > 3.2 || (m.ball.speed < 0.6 && this.timer > 0.8) || m.ball.heldBy) this.record(false);
        break;
      case 'result':
        if (this.timer > 2) {
          if (this.isDecided()) {
            this.done = true;
            m.onShootoutFinished();
            return;
          }
          this.current = this.current === 0 ? 1 : 0;
          this.setupKick();
        }
        break;
    }
  }

  private aiKeeperDive(): void {
    const k = this.keeper;
    if (!k || this.keeperDived) return;
    const m = this.m;
    if (m.controller?.handlesTaker(k)) {
      this.keeperDived = true;
      return;
    }
    this.keeperDived = true;
    // Predict where the shot goes; guess correctly depending on keeper skill.
    m.prediction.run(m.ball.pos, m.ball.vel, m.ball.spin, 2);
    let z = 0;
    let y = 1;
    for (let i = 0; i < m.prediction.count; i++) {
      const s = m.prediction.samples[i];
      if (s.x >= PITCH.halfL - 0.3) {
        z = s.z;
        y = s.y;
        break;
      }
    }
    const guessRight = m.rng.chance(0.3 + (k.gk / 100) * 0.2 * k.team.params.gkReach);
    const dz = guessRight ? z : m.rng.chance(0.2) ? 0 : -Math.sign(z || 1) * (1.5 + m.rng.next() * 1.5);
    if (Math.abs(dz - k.pos.z) < 0.6) return;
    m.startDive(k, new Vector3(PITCH.halfL - 0.2, guessRight ? y : 0.6 + m.rng.next(), dz), 0.4);
  }

  onBallOut(goal: boolean): void {
    if (this.state !== 'flight') return;
    this.record(goal);
  }

  private record(scored: boolean): void {
    if (this.state !== 'flight') return;
    const m = this.m;
    const side = this.current;
    this.taken[side]++;
    if (scored) this.scores[side]++;
    m.teams[side].shootoutScore = this.scores[side];
    m.teams[side].shootoutTaken = this.taken[side];
    const taker = this.taker as SimPlayer;
    this.kicks.push({ side, scored, takerName: taker.name });
    m.events.emit('shootoutKick', { side, scored, taker });
    this.state = 'result';
    this.timer = 0;
    m.ball.place(m.ball.pos);
  }

  isDecided(): boolean {
    const [a, b] = this.scores;
    const [ta, tb] = this.taken;
    if (ta <= 5 && tb <= 5 && !(ta === 5 && tb === 5 && a === b)) {
      const remA = 5 - ta;
      const remB = 5 - tb;
      if (a + remA < b) return true;
      if (b + remB < a) return true;
      if (ta === 5 && tb === 5) return a !== b;
      return false;
    }
    return ta === tb && a !== b;
  }

  winner(): Side | null {
    if (!this.done) return null;
    return this.scores[0] > this.scores[1] ? 0 : 1;
  }
}
