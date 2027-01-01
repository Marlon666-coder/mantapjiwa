import { Quaternion, Vector3 } from 'three';
import { applyBallForces } from '../physics/BallPhysics';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { Rapier, RCollider, RRigidBody } from '../physics/rapier';
import { BALL_MASS, BALL_RADIUS, CG, groups } from './constants';
import type { SimPlayer } from './Player';
import type { PassIntent, TouchInfo } from './types';

/**
 * The match ball. A Rapier dynamic rigid body (CCD enabled) with custom aerodynamic
 * and grass forces applied before each physics step.
 */
export class Ball {
  readonly body: RRigidBody;
  readonly collider: RCollider;
  readonly pos = new Vector3(0, BALL_RADIUS, 0);
  readonly prevPos = new Vector3(0, BALL_RADIUS, 0);
  readonly vel = new Vector3();
  readonly spin = new Vector3();
  readonly rot = new Quaternion();
  readonly prevRot = new Quaternion();

  /** Player dribbling the ball (ball still simulated physically). */
  owner: SimPlayer | null = null;
  /** Player holding the ball in the hands (goalkeeper / throw-in). */
  heldBy: SimPlayer | null = null;
  lastTouch: TouchInfo | null = null;
  pass: PassIntent | null = null;
  /** Last time the owner touched the ball while dribbling. */
  touchTimer = 0;
  grounded = true;
  /** When true the ball is parked (set pieces) and does not move. */
  frozen = false;
  /** Seconds since the ball was last kicked. */
  sinceKick = 99;
  lastKickSpeed = 0;
  /** The ball is being shot towards a goal (set on shot kicks). */
  shotBy: SimPlayer | null = null;

  private readonly R: Rapier;
  private kinematic = false;

  constructor(physics: PhysicsWorld) {
    const R = physics.R;
    this.R = R;
    const bodyDesc = R.RigidBodyDesc.dynamic()
      .setTranslation(0, BALL_RADIUS, 0)
      .setCcdEnabled(true)
      .setAngularDamping(0.05)
      .setLinearDamping(0);
    this.body = physics.world.createRigidBody(bodyDesc);
    const colDesc = R.ColliderDesc.ball(BALL_RADIUS)
      .setMass(BALL_MASS)
      .setRestitution(0.8)
      .setFriction(0.62)
      .setRestitutionCombineRule(R.CoefficientCombineRule.Multiply)
      .setFrictionCombineRule(R.CoefficientCombineRule.Multiply)
      .setCollisionGroups(groups(CG.BALL, CG.GROUND | CG.GOAL | CG.NET | CG.BOARD | CG.PLAYER))
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    this.collider = physics.world.createCollider(colDesc, this.body);
  }

  /** Called before the physics step. */
  preStep(dt: number): void {
    this.prevPos.copy(this.pos);
    this.prevRot.copy(this.rot);
    this.sinceKick += dt;
    if (this.frozen || this.heldBy) return;
    const lv = this.body.linvel();
    const av = this.body.angvel();
    this.vel.set(lv.x, lv.y, lv.z);
    this.spin.set(av.x, av.y, av.z);
    this.grounded = applyBallForces(this.pos, this.vel, this.spin, dt);
    this.body.setLinvel(this.vel, true);
    this.body.setAngvel(this.spin, true);
  }

  /** Called after the physics step. */
  postStep(): void {
    const t = this.body.translation();
    const r = this.body.rotation();
    this.pos.set(t.x, t.y, t.z);
    this.rot.set(r.x, r.y, r.z, r.w);
    if (!this.frozen && !this.heldBy) {
      const lv = this.body.linvel();
      const av = this.body.angvel();
      this.vel.set(lv.x, lv.y, lv.z);
      this.spin.set(av.x, av.y, av.z);
      // Guard against tunnelling below the ground.
      if (this.pos.y < BALL_RADIUS - 0.05) {
        this.pos.y = BALL_RADIUS;
        this.body.setTranslation({ x: this.pos.x, y: BALL_RADIUS, z: this.pos.z }, true);
        if (this.vel.y < 0) {
          this.vel.y = 0;
          this.body.setLinvel(this.vel, true);
        }
      }
    }
  }

  get speed(): number {
    return this.vel.length();
  }

  get height(): number {
    return this.pos.y - BALL_RADIUS;
  }

  private setKinematic(on: boolean): void {
    if (on === this.kinematic) return;
    this.kinematic = on;
    this.body.setBodyType(on ? this.R.RigidBodyType.KinematicPositionBased : this.R.RigidBodyType.Dynamic, true);
  }

  /** Apply a kick: sets linear and angular velocity. */
  kick(vel: Vector3, spin: Vector3): void {
    if (this.heldBy) {
      // Leaving the hands: start from the current hand position.
      this.body.setTranslation(this.pos, true);
    }
    this.frozen = false;
    this.heldBy = null;
    this.owner = null;
    this.setKinematic(false);
    this.body.setGravityScale(1, true);
    this.vel.copy(vel);
    this.spin.copy(spin);
    this.body.setLinvel(vel, true);
    this.body.setAngvel(spin, true);
    this.sinceKick = 0;
    this.lastKickSpeed = vel.length();
    this.grounded = false;
  }

  /** Directly set the horizontal velocity (dribble touches / first touches). */
  setVelocity(vel: Vector3, spinFromRoll = true): void {
    this.vel.copy(vel);
    this.body.setLinvel(vel, true);
    if (spinFromRoll) {
      this.spin.set(vel.z / BALL_RADIUS, this.spin.y * 0.5, -vel.x / BALL_RADIUS);
      this.body.setAngvel(this.spin, true);
    }
  }

  /** Teleport and freeze the ball (set pieces). */
  place(p: Vector3): void {
    this.owner = null;
    this.heldBy = null;
    this.pass = null;
    this.shotBy = null;
    this.frozen = true;
    this.setKinematic(false);
    this.pos.set(p.x, BALL_RADIUS, p.z);
    this.prevPos.copy(this.pos);
    this.vel.set(0, 0, 0);
    this.spin.set(0, 0, 0);
    this.body.setTranslation({ x: p.x, y: BALL_RADIUS, z: p.z }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setGravityScale(0, true);
  }

  unfreeze(): void {
    if (!this.frozen) return;
    this.frozen = false;
    this.body.setGravityScale(1, true);
  }

  /** Attach the ball to a player's hands (goalkeeper catch / throw-in). */
  hold(player: SimPlayer, handPos: Vector3): void {
    this.heldBy = player;
    this.owner = null;
    this.pass = null;
    this.shotBy = null;
    this.frozen = false;
    this.body.setGravityScale(1, true);
    this.setKinematic(true);
    this.moveHeld(handPos, true);
  }

  moveHeld(handPos: Vector3, snap = false): void {
    this.pos.copy(handPos);
    if (snap) this.prevPos.copy(handPos);
    this.vel.set(0, 0, 0);
    if (snap) this.body.setTranslation(handPos, true);
    else this.body.setNextKinematicTranslation(handPos);
  }

  /** Release from the hands (used before kick/throw). */
  release(): void {
    if (!this.heldBy) return;
    this.heldBy = null;
    this.setKinematic(false);
    this.body.setGravityScale(1, true);
  }
}
