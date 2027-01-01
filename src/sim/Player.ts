import { Vector3 } from 'three';
import type { PlayerData } from '../data/types';
import type { RoleGroup } from '../data/formations';
import { playerDisplayName } from '../data/ratings';
import { approachAngle, clamp, clamp01, forwardFromHeading, headingFromDir, lenXZ } from '../core/math';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { RCollider, RRigidBody } from '../physics/rapier';
import { CG, PITCH, groups } from './constants';
import type { SimTeam } from './Team';
import type { ActionType, KickRequest, SkillType } from './types';

export interface PlayerMatchStats {
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  passes: number;
  passesCompleted: number;
  tackles: number;
  tacklesWon: number;
  interceptions: number;
  saves: number;
  fouls: number;
  distance: number;
}

export interface DiveState {
  /** Unit vector of the dive direction in the XZ plane. */
  dir: Vector3;
  /** Target height of the hands (m). */
  height: number;
  /** Lateral distance to cover. */
  reach: number;
  /** -1 = dive to the keeper's right, +1 = left (for animation mirroring). */
  side: number;
  /** Whether the save attempt is already resolved. */
  resolved: boolean;
}

const _f = new Vector3();

export type CelebrationType = 'kneeslide' | 'airplane' | 'jump' | 'point' | 'teammate';

/** A footballer in the simulation (no rendering). */
export class SimPlayer {
  readonly data: PlayerData;
  readonly team: SimTeam;
  slot: number;
  role: RoleGroup;
  isGK: boolean;
  readonly name: string;

  // Effective attributes (0..100) including difficulty modifiers.
  pac = 50;
  sho = 50;
  pas = 50;
  dri = 50;
  def = 50;
  phy = 50;
  sta = 50;
  gk = 20;
  readonly heightM: number;

  readonly pos = new Vector3();
  readonly prevPos = new Vector3();
  readonly vel = new Vector3();
  heading = 0;
  prevHeading = 0;

  readonly desired = new Vector3();
  sprint = false;
  jockey = false;
  faceTarget: Vector3 | null = null;
  readonly faceTargetStore = new Vector3();

  energy = 1;
  fatigue = 0;

  action: ActionType = 'none';
  actionTime = 0;
  actionDur = 0;
  actionFired = false;
  /** Free parameter used by the animation layer (e.g. celebration variant, skill direction). */
  actionParam = 0;
  kick: KickRequest | null = null;
  pendingKick: KickRequest | null = null;
  pendingKickTime = 0;
  skill: SkillType | null = null;
  readonly skillDir = new Vector3();
  dive: DiveState | null = null;
  celebration: CelebrationType = 'jump';
  /** Ball touched during the current slide (legal tackle). */
  slideWonBall = false;

  jumpY = 0;
  jumpVel = 0;

  kickCooldown = 0;
  controlCooldown = 0;
  stun = 0;
  tackleCooldown = 0;
  /** Recently wrong-footed by a skill move (slower reactions). */
  beaten = 0;
  lastTouchAnim = -10;

  yellow = 0;
  sentOff = false;
  injured = false;
  onPitch = true;

  human = false;
  /** 0..1 performance rating accumulator. */
  ratingPoints = 0;

  readonly stats: PlayerMatchStats = {
    goals: 0,
    assists: 0,
    shots: 0,
    shotsOnTarget: 0,
    passes: 0,
    passesCompleted: 0,
    tackles: 0,
    tacklesWon: 0,
    interceptions: 0,
    saves: 0,
    fouls: 0,
    distance: 0,
  };

  body: RRigidBody | null = null;
  collider: RCollider | null = null;
  private ballCollisionOn = true;

  /** Opaque per-player AI memory (owned by the AI module). */
  ai: Record<string, unknown> = {};

  constructor(data: PlayerData, team: SimTeam, slot: number, role: RoleGroup) {
    this.data = data;
    this.team = team;
    this.slot = slot;
    this.role = role;
    this.isGK = role === 'GK';
    this.name = playerDisplayName(data);
    this.heightM = data.height / 100;
  }

  applyAttributes(bonus: number, fit: number): void {
    const a = this.data.attrs;
    const f = (v: number) => clamp(v * fit + bonus, 20, 99);
    this.pac = f(a.pac);
    this.sho = f(a.sho);
    this.pas = f(a.pas);
    this.dri = f(a.dri);
    this.def = f(a.def);
    this.phy = f(a.phy);
    this.sta = f(a.sta);
    this.gk = this.isGK ? f(a.gk) : clamp(a.gk, 5, 40);
  }

  createBody(physics: PhysicsWorld): void {
    const R = physics.R;
    const body = physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(this.pos.x, 0.9, this.pos.z));
    const col = physics.world.createCollider(
      R.ColliderDesc.capsule(0.52, 0.27)
        .setTranslation(0, 0, 0)
        .setRestitution(0.45)
        .setFriction(0.5)
        .setCollisionGroups(groups(CG.PLAYER, CG.BALL)),
      body,
    );
    this.body = body;
    this.collider = col;
    this.ballCollisionOn = true;
  }

  removeBody(physics: PhysicsWorld): void {
    if (this.body) physics.world.removeRigidBody(this.body);
    this.body = null;
    this.collider = null;
  }

  forward(out: Vector3): Vector3 {
    return forwardFromHeading(this.heading, out);
  }

  footPoint(out: Vector3): Vector3 {
    forwardFromHeading(this.heading, out);
    return out.multiplyScalar(0.34).add(this.pos).setY(0);
  }

  headPoint(out: Vector3): Vector3 {
    forwardFromHeading(this.heading, out);
    out.multiplyScalar(0.1).add(this.pos);
    out.y = this.heightM * 0.93 + this.jumpY;
    return out;
  }

  handPoint(out: Vector3): Vector3 {
    forwardFromHeading(this.heading, out);
    out.multiplyScalar(0.32).add(this.pos);
    out.y = 1.05 + this.jumpY;
    return out;
  }

  get speed(): number {
    return lenXZ(this.vel);
  }

  /** Top speed with current state. */
  maxSpeed(withBall: boolean): number {
    const sprintSpeed = 6.9 + this.pac * 0.024;
    let s = this.sprint ? sprintSpeed : sprintSpeed * 0.74;
    if (withBall) s *= 0.89 + this.dri * 0.0007;
    if (this.jockey) s = Math.min(s, 3.4);
    const e = this.energy;
    if (e < 0.35) s *= 0.8 + 0.2 * (e / 0.35);
    if (this.injured) s *= 0.75;
    if (this.beaten > 0) s *= 0.75;
    return s;
  }

  acceleration(): number {
    let a = 5.4 + this.pac * 0.032;
    if (this.energy < 0.3) a *= 0.85;
    return a;
  }

  isBlockingAction(): boolean {
    const a = this.action;
    return a === 'slide' || a === 'fall' || a === 'dive' || a === 'celebrate' || a === 'dejected';
  }

  /** Can start a new action (kick, tackle, ...)? */
  canAct(): boolean {
    return this.onPitch && !this.sentOff && this.stun <= 0 && (this.action === 'none' || this.action === 'hold');
  }

  /** Can control / receive the ball right now? */
  canControl(): boolean {
    if (!this.onPitch || this.sentOff) return false;
    if (this.controlCooldown > 0) return false;
    const a = this.action;
    if (a === 'fall' || a === 'dive' || a === 'celebrate' || a === 'dejected') return false;
    if (a === 'slide') return false;
    if (a === 'kick' && !this.actionFired) return true;
    return true;
  }

  startAction(type: ActionType, duration: number, param = 0): void {
    this.action = type;
    this.actionTime = 0;
    this.actionDur = duration;
    this.actionFired = false;
    this.actionParam = param;
  }

  endAction(): void {
    this.action = 'none';
    this.actionTime = 0;
    this.actionDur = 0;
    this.actionFired = false;
    this.kick = null;
    this.skill = null;
    this.dive = null;
  }

  setDesired(vx: number, vz: number, sprint: boolean): void {
    this.desired.set(vx, 0, vz);
    this.sprint = sprint;
  }

  /** Move towards a point, arriving smoothly. `urgency` 0..1 scales speed (1 = sprint). */
  moveTo(target: Vector3, urgency: number, stopRadius = 0.35): void {
    const dx = target.x - this.pos.x;
    const dz = target.z - this.pos.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < stopRadius) {
      this.desired.set(0, 0, 0);
      this.sprint = false;
      return;
    }
    const sprint = urgency > 0.8 && d > 3;
    const base = sprint ? 6.9 + this.pac * 0.024 : (6.9 + this.pac * 0.024) * 0.74;
    const want = Math.min(base * Math.max(0.25, urgency / 0.8), base);
    // Slow down on arrival: v = sqrt(2 a d)
    const arrive = Math.sqrt(2 * 6 * Math.max(0, d - stopRadius * 0.5));
    const speed = Math.min(want, arrive);
    this.desired.set((dx / d) * speed, 0, (dz / d) * speed);
    this.sprint = sprint;
  }

  stop(): void {
    this.desired.set(0, 0, 0);
    this.sprint = false;
  }

  /** Integrate movement, stamina, timers. Called every fixed step. */
  update(dt: number, gameMinuteFrac: number): void {
    this.prevPos.copy(this.pos);
    this.prevHeading = this.heading;
    if (!this.onPitch) return;

    this.kickCooldown = Math.max(0, this.kickCooldown - dt);
    this.controlCooldown = Math.max(0, this.controlCooldown - dt);
    this.stun = Math.max(0, this.stun - dt);
    this.tackleCooldown = Math.max(0, this.tackleCooldown - dt);
    this.beaten = Math.max(0, this.beaten - dt);
    if (this.pendingKick) {
      this.pendingKickTime -= dt;
      if (this.pendingKickTime <= 0) this.pendingKick = null;
    }

    if (this.action !== 'none') this.actionTime += dt;

    const hasBall = this.team.match.ball.owner === this;
    let moveMul = 1;
    switch (this.action) {
      case 'kick':
        moveMul = this.kick && (this.kick.kind === 'shot' || this.kick.kind === 'finesse' || this.kick.kind === 'lob' || this.kick.kind === 'cross') ? 0.35 : 0.55;
        break;
      case 'tackle':
        moveMul = 0.7;
        break;
      case 'catch':
      case 'trap':
        moveMul = 0.4;
        break;
      case 'hold':
        moveMul = this.isGK ? 0.55 : 0;
        break;
      case 'skill':
        moveMul = 0.9;
        break;
      case 'jump':
        moveMul = 0.6;
        break;
      default:
        moveMul = 1;
    }

    if (this.action === 'slide') {
      this.updateSlide(dt);
    } else if (this.action === 'dive') {
      this.updateDive(dt);
    } else if (this.isBlockingAction()) {
      // fall / celebrate / dejected: friction only (celebration movement is driven by desired velocity)
      if (this.action === 'celebrate') {
        this.integrateVelocity(dt, hasBall, 1);
      } else {
        const k = Math.max(0, 1 - 6 * dt);
        this.vel.x *= k;
        this.vel.z *= k;
      }
    } else {
      this.integrateVelocity(dt, hasBall, this.stun > 0 ? 0.35 : moveMul);
    }

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.stats.distance += lenXZ(this.vel) * dt;

    // Vertical (jumps / headers)
    if (this.jumpY > 0 || this.jumpVel > 0) {
      this.jumpVel -= 9.81 * dt;
      this.jumpY += this.jumpVel * dt;
      if (this.jumpY <= 0) {
        this.jumpY = 0;
        this.jumpVel = 0;
      }
    }

    // Heading
    const sp = lenXZ(this.vel);
    let targetHeading = this.heading;
    if (this.faceTarget && (this.jockey || sp < 2.2 || this.action === 'hold')) {
      targetHeading = headingFromDir(this.faceTarget.x - this.pos.x, this.faceTarget.z - this.pos.z);
    } else if (sp > 0.25) {
      targetHeading = headingFromDir(this.vel.x, this.vel.z);
    } else if (this.faceTarget) {
      targetHeading = headingFromDir(this.faceTarget.x - this.pos.x, this.faceTarget.z - this.pos.z);
    }
    if (this.action !== 'slide' && this.action !== 'dive' && this.action !== 'fall') {
      let turnRate = sp < 2 ? 11 : sp < 5 ? 8 : 5.5;
      if (hasBall) turnRate *= 0.78 + this.dri * 0.0035;
      if (this.action === 'kick' && this.actionFired) turnRate *= 0.3;
      this.heading = approachAngle(this.heading, targetHeading, turnRate * dt);
    }

    // Stamina
    const sprinting = this.sprint && sp > 6;
    const staF = 1.35 - this.sta / 100;
    if (sprinting) {
      this.energy -= 0.05 * staF * dt;
      this.fatigue += 0.0012 * staF * dt;
    } else {
      const rec = sp < 2.5 ? 0.075 : sp < 5 ? 0.048 : 0.025;
      this.energy += rec * dt;
    }
    const timeFatigue = gameMinuteFrac * 0.22 * (1.3 - this.sta / 100);
    const totalFatigue = clamp(this.fatigue + timeFatigue, 0, 0.45);
    this.energy = clamp(this.energy, 0, 1 - totalFatigue);

    // Keep inside the stadium bowl.
    const lim = PITCH.halfL + 4.5;
    const limZ = PITCH.halfW + 4;
    if (this.pos.x > lim) this.pos.x = lim;
    if (this.pos.x < -lim) this.pos.x = -lim;
    if (this.pos.z > limZ) this.pos.z = limZ;
    if (this.pos.z < -limZ) this.pos.z = -limZ;

    // Finish timed actions.
    if (this.action !== 'none' && this.action !== 'hold' && this.actionDur > 0 && this.actionTime >= this.actionDur) {
      const was = this.action;
      this.endAction();
      if (was === 'fall' || was === 'slide' || was === 'dive') this.controlCooldown = Math.max(this.controlCooldown, 0.1);
    }
  }

  private integrateVelocity(dt: number, hasBall: boolean, moveMul: number): void {
    const max = this.maxSpeed(hasBall) * moveMul;
    let tx = this.desired.x;
    let tz = this.desired.z;
    const tl = Math.sqrt(tx * tx + tz * tz);
    if (tl > max) {
      tx = (tx / tl) * max;
      tz = (tz / tl) * max;
    }
    const dvx = tx - this.vel.x;
    const dvz = tz - this.vel.z;
    const dvl = Math.sqrt(dvx * dvx + dvz * dvz);
    if (dvl < 1e-5) return;
    const cur = lenXZ(this.vel);
    // Accelerating vs braking / turning.
    const dot = cur > 0.1 && tl > 0.1 ? (this.vel.x * tx + this.vel.z * tz) / (cur * Math.min(tl, max)) : 1;
    let a = this.acceleration();
    if (tl < cur * 0.8 || dot < 0.3) a = 12 + this.phy * 0.03;
    if (dot < -0.2 && cur > 5) a *= 0.75; // momentum when reversing at speed
    const step = Math.min(dvl, a * dt);
    this.vel.x += (dvx / dvl) * step;
    this.vel.z += (dvz / dvl) * step;
  }

  private updateSlide(dt: number): void {
    const t = this.actionTime;
    this.forward(_f);
    if (t < 0.6) {
      const sp = Math.max(0, lenXZ(this.vel) - 6.5 * dt);
      this.vel.set(_f.x * sp, 0, _f.z * sp);
    } else {
      const k = Math.max(0, 1 - 10 * dt);
      this.vel.multiplyScalar(k);
    }
  }

  private updateDive(dt: number): void {
    const d = this.dive;
    if (!d) return;
    const t = this.actionTime;
    if (t < 0.38) {
      const sp = clamp(d.reach / 0.38, 0, 7.5);
      this.vel.set(d.dir.x * sp, 0, d.dir.z * sp);
    } else {
      const k = Math.max(0, 1 - 9 * dt);
      this.vel.multiplyScalar(k);
    }
  }

  /** Sync the kinematic capsule with the simulated position. */
  syncBody(ballCollision: boolean): void {
    if (!this.body || !this.collider) return;
    const lying = this.action === 'slide' || this.action === 'dive' || this.action === 'fall';
    const y = lying ? 0.35 : 0.8 + this.jumpY;
    this.body.setNextKinematicTranslation({ x: this.pos.x, y, z: this.pos.z });
    const on = ballCollision && !lying && this.onPitch && !this.sentOff;
    if (on !== this.ballCollisionOn) {
      this.ballCollisionOn = on;
      this.collider.setCollisionGroups(groups(CG.PLAYER, on ? CG.BALL : 0));
    }
  }

  teleport(x: number, z: number, heading?: number): void {
    this.pos.set(x, 0, z);
    this.prevPos.copy(this.pos);
    this.vel.set(0, 0, 0);
    this.desired.set(0, 0, 0);
    this.jumpY = 0;
    this.jumpVel = 0;
    if (heading !== undefined) {
      this.heading = heading;
      this.prevHeading = heading;
    }
    if (this.body) {
      this.body.setTranslation({ x, y: 0.8, z }, true);
    }
  }

  resetForRestart(): void {
    this.endAction();
    this.pendingKick = null;
    this.stun = 0;
    this.kickCooldown = 0;
    this.controlCooldown = 0;
    this.jockey = false;
    this.faceTarget = null;
    this.beaten = 0;
  }

  /** Quick 0..1 "in form" factor from energy used for kick accuracy. */
  get freshness(): number {
    return clamp01(0.75 + this.energy * 0.25);
  }
}
