import { Vector3 } from 'three';
import { clamp, clamp01, headingFromDir } from '../core/math';
import { estimateXG } from '../sim/Kicks';
import type { MatchController } from '../sim/MatchEngine';
import { PITCH } from '../sim/constants';
import type { SimPlayer } from '../sim/Player';
import type { SimTeam } from '../sim/Team';
import type { KickKind, Side } from '../sim/types';
import { clearEdges, createInputState, mergeInto, type InputState } from './InputState';

export interface CameraBasis {
  /** Camera forward and right projected onto the ground. */
  forward: Vector3;
  right: Vector3;
}

const _move = new Vector3();
const _tmp = new Vector3();
const _aim = new Vector3();

/**
 * Turns input into commands for the human-controlled team: moves the active player,
 * switches players, performs passes / shots / tackles, and takes set pieces.
 */
export class HumanController implements MatchController {
  readonly team: SimTeam;
  active: SimPlayer;
  private readonly input = createInputState();
  private holdTime = 0;
  private lastSwitch = 0;
  private autoSwitchLock = 0;
  basis: CameraBasis = { forward: new Vector3(0, 0, -1), right: new Vector3(1, 0, 0) };
  private sources: { poll: () => InputState }[] = [];
  onPauseToggle: (() => void) | null = null;

  constructor(
    private readonly engine: import('../sim/MatchEngine').MatchEngine,
    side: Side,
  ) {
    this.team = engine.teams[side];
    this.active = this.team.players.find((p) => !p.isGK) ?? this.team.players[0];
    this.active.human = true;
    engine.controller = this;
    engine.events.on('control', ({ player }) => {
      if (player.team === this.team && player !== this.active && this.autoSwitchLock <= 0) this.setActive(player);
    });
    engine.events.on('goal', () => {
      this.active.human = false;
    });
  }

  addSource(src: { poll: () => InputState }): void {
    this.sources.push(src);
  }

  private setActive(p: SimPlayer): void {
    if (p === this.active) return;
    this.active.human = false;
    this.active = p;
    p.human = true;
    this.engine.events.emit('control', { player: p });
  }

  handlesTaker(p: SimPlayer): boolean {
    return p.team === this.team && (p === this.active || (this.shouldControlKeeper() && p.isGK));
  }

  private shouldControlKeeper(): boolean {
    return false;
  }

  /** Whether the controlled team is attacking (for touch button context). */
  get attacking(): boolean {
    const ball = this.engine.ball;
    const ctrl = ball.owner ?? ball.heldBy;
    if (ctrl) return ctrl.team === this.team;
    return this.engine.possession === this.team;
  }

  preStep(dt: number): void {
    const s = this.input;
    s.moveX = 0;
    s.moveY = 0;
    s.sprint = false;
    s.powerHeld = false;
    s.modifier = false;
    clearEdges(s);
    for (const src of this.sources) mergeInto(s, src.poll());

    if (s.pause && this.onPauseToggle) this.onPauseToggle();
    this.autoSwitchLock = Math.max(0, this.autoSwitchLock - dt);
    this.lastSwitch += dt;

    const engine = this.engine;
    const phase = engine.phase;
    const ball = engine.ball;

    // Keep the active player valid.
    if (!this.active.onPitch || this.active.sentOff) {
      this.setActive(this.team.players.find((p) => !p.isGK) ?? this.team.players[0]);
    }
    this.active.human = true;

    // Set-piece taking.
    if ((phase === 'setpiece' || phase === 'kickoff' || phase === 'shootout') && engine.setPiece?.taker?.team === this.team) {
      this.takeSetPiece(dt, s);
      return;
    }
    if (phase !== 'play') {
      this.active.stop();
      return;
    }

    if (s.powerHeld) this.holdTime += dt;
    const haveBall = ball.owner === this.active;
    const teamHasBall = this.attacking;

    // Switching.
    if (s.switchPlayer && this.lastSwitch > 0.18) {
      this.switchPlayer();
      this.lastSwitch = 0;
    }

    // Movement.
    this.basisMove(s.moveX, s.moveY, _move);
    const moving = _move.lengthSq() > 0.02;
    if (moving) {
      const sp = this.active.maxSpeed(haveBall) * (s.sprint ? 1 : 0.72);
      this.active.setDesired(_move.x * sp, _move.z * sp, s.sprint);
    } else {
      this.active.setDesired(0, 0, false);
    }

    if (haveBall) this.attackActions(s, moving);
    else if (teamHasBall) this.offBallActions(s);
    else this.defendActions(s);

    if (!s.powerHeld) this.holdTime = 0;
  }

  private basisMove(mx: number, my: number, out: Vector3): Vector3 {
    const f = this.basis.forward;
    const r = this.basis.right;
    out.set(r.x * mx + f.x * my, 0, r.z * mx + f.z * my);
    // Attacking left-to-right should feel like "up = forward" regardless of camera flips handled by basis.
    return out;
  }

  private aimDir(out: Vector3): Vector3 {
    // Use stick direction if pushed, else player's heading, else towards goal.
    if (Math.hypot(this.input.moveX, this.input.moveY) > 0.25) {
      this.basisMove(this.input.moveX, this.input.moveY, out).normalize();
    } else if (this.active.speed > 1) {
      out.set(this.active.vel.x, 0, this.active.vel.z).normalize();
    } else {
      out.set(Math.sin(this.active.heading), 0, Math.cos(this.active.heading));
    }
    return out;
  }

  private power(): number {
    return clamp(0.42 + this.holdTime * 1.05, 0.42, 1);
  }

  private attackActions(s: InputState, moving: boolean): void {
    const engine = this.engine;
    const p = this.active;
    const team = this.team;
    if (s.shoot) {
      this.doShot(s.modifier);
    } else if (s.pass) {
      this.doPass(moving ? 'pass' : 'pass');
    } else if (s.through) {
      this.doThrough();
    } else if (s.lob) {
      this.doLob();
    } else if (s.skill && p.dri > 40) {
      this.aimDir(_aim);
      // Skill perpendicular to aim.
      _tmp.set(-_aim.z, 0, _aim.x);
      if (this.input.moveX * team.dir < 0) _tmp.multiplyScalar(-1);
      engine.requestSkill(p, this.input.moveX >= 0 ? 'stepover' : 'feint', _tmp);
    }
  }

  private offBallActions(s: InputState): void {
    // Call for a through ball by teammate? Simple: request nearest teammate who has the ball to pass is not modelled;
    // instead pressing shoot when a teammate has it triggers a first-time shot buffer when we receive it.
    if (s.shoot) this.active.pendingKick = { kind: 'shot', target: this.goalTarget(_aim), receiver: null, power: this.power(), curve: 0, firstTime: true };
    else if (s.pass) this.active.pendingKick = null;
  }

  private defendActions(s: InputState): void {
    const engine = this.engine;
    const p = this.active;
    if (s.slide) engine.requestSlide(p);
    else if (s.tackle || s.pass) engine.requestTackle(p);
    // Contain / jockey with the modifier.
    p.jockey = s.modifier || s.sprint === false ? false : p.jockey;
    if (s.modifier) {
      p.jockey = true;
      const ball = engine.ball;
      p.faceTarget = p.faceTargetStore.copy(ball.pos);
    }
    // Hold switch handled in preStep; also trigger teammate pressing via through button.
    if (s.through) {
      const presser = this.nearestTeammateTo(engine.ball.pos, p);
      if (presser) this.team.tac.calledPresser = presser;
    }
  }

  private goalTarget(out: Vector3): Vector3 {
    const gx = this.team.oppGoalX;
    return out.set(gx + this.team.dir * 0.3, 0.6, 0);
  }

  private doShot(finesse: boolean): void {
    const engine = this.engine;
    const p = this.active;
    const gx = this.team.oppGoalX;
    const gk = this.team.opponent.goalkeeper;
    // Aim at the corner away from the keeper, biased by stick.
    let z = 0;
    if (gk) z = gk.pos.z > 0 ? -(PITCH.goalHalfW - 0.6) : PITCH.goalHalfW - 0.6;
    if (Math.abs(this.input.moveX) > 0.4) z = Math.sign(this.basisMove(this.input.moveX, 0, _tmp).z || this.input.moveX) * (PITCH.goalHalfW - 0.6);
    const power = this.power();
    const dGoal = Math.hypot(gx - p.pos.x, p.pos.z);
    const high = this.input.moveY > 0.5 && !finesse;
    const y = high ? 1.4 : finesse ? 0.8 : clamp(0.3 + power * 0.5, 0.3, 1.1);
    let kind: KickKind = finesse ? 'finesse' : 'shot';
    if (finesse && this.input.moveY > 0.6 && dGoal > 14) kind = 'chip';
    const curve = finesse ? (z > 0 ? 1 : -1) : 0;
    _aim.set(gx + this.team.dir * 0.3, y, z);
    engine.requestKick(p, { kind, target: _aim.clone(), receiver: null, power, curve });
  }

  private doPass(kind: KickKind): void {
    const engine = this.engine;
    const p = this.active;
    this.aimDir(_aim);
    const receiver = this.bestPassReceiver(_aim);
    const target = receiver ? receiver.pos.clone().addScaledVector(receiver.vel, 0.35) : p.pos.clone().addScaledVector(_aim, 14);
    engine.requestKick(p, { kind, target, receiver, power: this.power(), curve: 0 });
  }

  private doThrough(): void {
    const engine = this.engine;
    const p = this.active;
    this.aimDir(_aim);
    const receiver = this.bestRunner(_aim);
    let target: Vector3;
    if (receiver) {
      const lead = 6 + receiver.speed * 0.6;
      const dir = receiver.speed > 1 ? _tmp.set(receiver.vel.x, 0, receiver.vel.z).normalize() : _aim;
      target = receiver.pos.clone().addScaledVector(dir, lead);
    } else {
      target = p.pos.clone().addScaledVector(_aim, 18);
    }
    target.x = clamp(target.x, -PITCH.halfL + 2, PITCH.halfL - 2);
    target.z = clamp(target.z, -PITCH.halfW + 1, PITCH.halfW - 1);
    engine.requestKick(p, { kind: 'through', target, receiver, power: this.power(), curve: 0 });
  }

  private doLob(): void {
    const engine = this.engine;
    const p = this.active;
    this.aimDir(_aim);
    const inFinalThird = this.team.depthOf(p.pos.x) > 72;
    const receiver = this.bestPassReceiver(_aim);
    const target = receiver ? receiver.pos.clone() : p.pos.clone().addScaledVector(_aim, 26);
    engine.requestKick(p, { kind: inFinalThird && Math.abs(p.pos.z) > 14 ? 'cross' : 'lob', target, receiver, power: this.power(), curve: 0 });
  }

  private bestPassReceiver(dir: Vector3): SimPlayer | null {
    const p = this.active;
    let best: SimPlayer | null = null;
    let bs = -Infinity;
    for (const t of this.team.players) {
      if (t === p || !t.onPitch) continue;
      _tmp.set(t.pos.x - p.pos.x, 0, t.pos.z - p.pos.z);
      const d = _tmp.length();
      if (d < 3 || d > 55) continue;
      _tmp.multiplyScalar(1 / d);
      const align = _tmp.dot(dir);
      if (align < 0.2) continue;
      const score = align * 2 - d * 0.015 + this.team.depthOf(t.pos.x) * 0.004;
      if (score > bs) {
        bs = score;
        best = t;
      }
    }
    return best;
  }

  private bestRunner(dir: Vector3): SimPlayer | null {
    const p = this.active;
    let best: SimPlayer | null = null;
    let bs = -Infinity;
    for (const t of this.team.players) {
      if (t === p || !t.onPitch || t.isGK) continue;
      _tmp.set(t.pos.x - p.pos.x, 0, t.pos.z - p.pos.z);
      const d = _tmp.length();
      if (d < 3 || d > 45) continue;
      _tmp.multiplyScalar(1 / d);
      const align = _tmp.dot(dir);
      const forwardRun = (t.vel.x * this.team.dir > 1 ? 1 : 0) + (this.team.depthOf(t.pos.x) > this.team.depthOf(p.pos.x) ? 0.5 : 0);
      const score = align * 1.6 + forwardRun - d * 0.01;
      if (score > bs) {
        bs = score;
        best = t;
      }
    }
    return best;
  }

  private nearestTeammateTo(pos: Vector3, except: SimPlayer): SimPlayer | null {
    let best: SimPlayer | null = null;
    let bd = Infinity;
    for (const t of this.team.players) {
      if (t === except || t.isGK || !t.onPitch) continue;
      const d = Math.hypot(t.pos.x - pos.x, t.pos.z - pos.z);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return best;
  }

  private switchPlayer(): void {
    const ball = this.engine.ball;
    const candidates = this.team.players.filter((p) => p.onPitch && p !== this.active);
    if (!candidates.length) return;
    // Prefer the player best placed to get to the ball, slightly biased by stick direction.
    this.basisMove(this.input.moveX, this.input.moveY, _move);
    const hasDir = _move.lengthSq() > 0.1;
    let best: SimPlayer | null = null;
    let bs = -Infinity;
    for (const c of candidates) {
      const toBall = Math.hypot(ball.pos.x - c.pos.x, ball.pos.z - c.pos.z);
      let score = -toBall;
      if (c.isGK) score -= 40;
      if (hasDir) {
        _tmp.set(c.pos.x - this.active.pos.x, 0, c.pos.z - this.active.pos.z);
        const d = _tmp.length();
        if (d > 0.5) score += (_tmp.x * _move.x + _tmp.z * _move.z) / d * 12;
      }
      if (score > bs) {
        bs = score;
        best = c;
      }
    }
    if (best) {
      this.setActive(best);
      this.autoSwitchLock = 0.6;
    }
  }

  private takeSetPiece(dt: number, s: InputState): void {
    const sp = this.engine.setPiece;
    if (!sp || !sp.taker) return;
    const taker = sp.taker;
    this.setActive(taker);
    if (!sp.ready) return;
    if (s.powerHeld) this.holdTime += dt;
    const aimFromStick = Math.hypot(s.moveX, s.moveY) > 0.25;
    // Allow the taker to turn using the stick before the kick.
    if (aimFromStick) {
      this.basisMove(s.moveX, s.moveY, _aim).normalize();
      taker.heading = headingFromDir(_aim.x, _aim.z);
    }
    const gx = this.team.oppGoalX;
    const doKick = (kind: KickKind, target: Vector3, receiver: SimPlayer | null, curve = 0) =>
      this.engine.requestKick(taker, { kind, target, receiver, power: this.power(), curve });

    if (sp.type === 'penalty' || (this.engine.phase === 'shootout')) {
      if (s.shoot || s.pass) {
        let z = 0;
        if (aimFromStick) z = Math.sign(_aim.z) * (PITCH.goalHalfW - 0.6);
        const y = s.moveY > 0.4 ? 1.4 : 0.4;
        doKick('shot', _tmp.set(gx + this.team.dir * 0.3, y, z), null);
      }
      return;
    }
    if (sp.type === 'throwin') {
      if (s.pass || s.shoot) {
        const receiver = aimFromStick ? this.bestPassReceiver(_aim) : this.bestPassReceiver(this.dirFromHeading(_aim));
        doKick('throwin', receiver ? receiver.pos.clone() : taker.pos.clone().addScaledVector(this.dirFromHeading(_aim), 12), receiver);
      }
      return;
    }
    this.aimDir(_aim);
    if (s.shoot) doKick('finesse', _tmp.set(gx + this.team.dir * 0.3, 1.4, Math.sign(_aim.z || 1) * (PITCH.goalHalfW - 0.6)), null, _aim.z > 0 ? 1 : -1);
    else if (s.lob) {
      const receiver = this.bestPassReceiver(_aim);
      doKick('cross', receiver ? receiver.pos.clone() : _tmp.set(gx - this.team.dir * 8, 0, 0), receiver);
    } else if (s.pass || s.through) {
      const receiver = this.bestPassReceiver(_aim);
      doKick(s.through ? 'through' : 'pass', receiver ? receiver.pos.clone() : taker.pos.clone().addScaledVector(_aim, 14), receiver);
    }
  }

  private dirFromHeading(out: Vector3): Vector3 {
    return out.set(Math.sin(this.active.heading), 0, Math.cos(this.active.heading));
  }

  /** Indicator helpers for the HUD. */
  shotQuality(): number {
    const p = this.active;
    const gx = this.team.oppGoalX;
    return estimateXG(p.pos.x, p.pos.z, gx, 0, 0);
  }

  get chargeRatio(): number {
    return clamp01(this.holdTime / 0.55);
  }
}
