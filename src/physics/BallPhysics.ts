import { Vector3 } from 'three';
import { BALL_RADIUS, FIXED_DT, PITCH } from '../sim/constants';

/**
 * Aerodynamic + grass model for a size 5 football.
 * The same equations are used by the Rapier driven ball (before every physics step)
 * and by the trajectory predictor used by the AI and the kick solvers.
 */
export const BALL_MODEL = {
  gravity: 9.81,
  /** Quadratic drag: a = -k |v| v   (0.5 * rho * Cd * A / m). */
  drag: 0.0135,
  /** Magnus: a = k (w x v). */
  magnus: 0.0058,
  /** Constant rolling resistance on grass (m/s^2). */
  rollDecel: 0.78,
  /** Speed dependent rolling resistance (1/s). */
  rollDrag: 0.045,
  /** Effective vertical restitution on grass. */
  groundRestitution: 0.56,
  /** Horizontal speed kept on each bounce. */
  bounceFriction: 0.86,
  /** Spin decay per second in the air. */
  airSpinDecay: 0.35,
};

const _tmp = new Vector3();

export function isGroundedState(y: number, vy: number): boolean {
  return y - BALL_RADIUS < 0.035 && Math.abs(vy) < 0.9;
}

/**
 * Applies drag, Magnus and rolling resistance to `vel`/`spin` (mutates them).
 * When grounded, spin is kept consistent with rolling to avoid fighting the contact solver.
 */
export function applyBallForces(pos: Vector3, vel: Vector3, spin: Vector3, dt: number): boolean {
  const grounded = isGroundedState(pos.y, vel.y);
  const speed = vel.length();
  if (grounded) {
    const h = Math.hypot(vel.x, vel.z);
    if (h > 1e-4) {
      const decel = (BALL_MODEL.rollDecel + BALL_MODEL.rollDrag * h + BALL_MODEL.drag * h * h) * dt;
      const nh = Math.max(0, h - decel);
      const s = nh / h;
      vel.x *= s;
      vel.z *= s;
    }
    if (Math.abs(vel.y) < 0.35) vel.y = 0;
    // Rolling without slipping: w = (vz / r, wy, -vx / r)
    spin.x = vel.z / BALL_RADIUS;
    spin.z = -vel.x / BALL_RADIUS;
    spin.y *= Math.max(0, 1 - 2.5 * dt);
  } else if (speed > 1e-4) {
    // Drag
    const k = BALL_MODEL.drag * speed * dt;
    vel.x -= vel.x * k;
    vel.y -= vel.y * k;
    vel.z -= vel.z * k;
    // Magnus
    _tmp.crossVectors(spin, vel).multiplyScalar(BALL_MODEL.magnus * dt);
    vel.add(_tmp);
    spin.multiplyScalar(Math.max(0, 1 - BALL_MODEL.airSpinDecay * dt));
  }
  return grounded;
}

export interface PredictedSample {
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

/**
 * Forward simulation of the ball (no player / goal collisions, ground bounces included).
 * Stores one sample every `sampleEvery` physics steps.
 */
export class BallPredictor {
  readonly samples: PredictedSample[] = [];
  count = 0;
  private readonly p = new Vector3();
  private readonly v = new Vector3();
  private readonly w = new Vector3();
  readonly sampleDt: number;

  constructor(
    private readonly maxSamples = 180,
    private readonly sampleEvery = 2,
  ) {
    for (let i = 0; i < maxSamples; i++) this.samples.push({ t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
    this.sampleDt = FIXED_DT * sampleEvery;
  }

  run(pos: Vector3, vel: Vector3, spin: Vector3, duration: number): this {
    this.p.copy(pos);
    this.v.copy(vel);
    this.w.copy(spin);
    const steps = Math.min(Math.ceil(duration / FIXED_DT), this.maxSamples * this.sampleEvery);
    this.count = 0;
    this.write(0);
    for (let i = 1; i <= steps; i++) {
      stepBall(this.p, this.v, this.w, FIXED_DT);
      if (i % this.sampleEvery === 0 && this.count < this.maxSamples) this.write(i * FIXED_DT);
    }
    return this;
  }

  private write(t: number): void {
    const s = this.samples[this.count++];
    s.t = t;
    s.x = this.p.x;
    s.y = this.p.y;
    s.z = this.p.z;
    s.vx = this.v.x;
    s.vy = this.v.y;
    s.vz = this.v.z;
  }

  /** Linear interpolated position at time t (clamped to the simulated range). */
  positionAt(t: number, out: Vector3): Vector3 {
    if (this.count === 0) return out.set(0, 0, 0);
    const f = t / this.sampleDt;
    const i = Math.min(this.count - 1, Math.max(0, Math.floor(f)));
    const j = Math.min(this.count - 1, i + 1);
    const a = this.samples[i];
    const b = this.samples[j];
    const u = Math.min(1, Math.max(0, f - i));
    return out.set(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u);
  }

  get duration(): number {
    return this.count > 0 ? this.samples[this.count - 1].t : 0;
  }
}

/** One integration step of the simplified ball model (semi-implicit Euler). */
export function stepBall(p: Vector3, v: Vector3, w: Vector3, dt: number): void {
  applyBallForces(p, v, w, dt);
  v.y -= BALL_MODEL.gravity * dt;
  p.x += v.x * dt;
  p.y += v.y * dt;
  p.z += v.z * dt;
  if (p.y < BALL_RADIUS) {
    p.y = BALL_RADIUS;
    if (v.y < -0.9) {
      v.y = -v.y * BALL_MODEL.groundRestitution;
      v.x *= BALL_MODEL.bounceFriction;
      v.z *= BALL_MODEL.bounceFriction;
    } else {
      v.y = 0;
    }
  }
}

/** Time for a ground ball with initial speed v0 to travel distance d (Infinity if it stops before). */
export function groundTravel(v0: number, d: number): { time: number; arrivalSpeed: number } {
  let s = 0;
  let v = v0;
  let t = 0;
  const dt = FIXED_DT;
  while (s < d) {
    const decel = BALL_MODEL.rollDecel + BALL_MODEL.rollDrag * v + BALL_MODEL.drag * v * v;
    v -= decel * dt;
    if (v <= 0) return { time: Infinity, arrivalSpeed: 0 };
    s += v * dt;
    t += dt;
    if (t > 20) break;
  }
  return { time: t, arrivalSpeed: v };
}

/** Initial speed for a ground pass that arrives at distance d with `arrival` m/s. */
export function groundPassSpeed(d: number, arrival: number): number {
  let lo = arrival;
  let hi = 45;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    const r = groundTravel(mid, d);
    if (r.arrivalSpeed < arrival) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

const _pp = new Vector3();
const _pv = new Vector3();
const _pw = new Vector3();

/**
 * Simulates a lofted ball and returns the horizontal distance where it first comes down
 * through `targetHeight` (descending), and the time.
 */
export function loftedRange(speed: number, angle: number, backspin: number, targetHeight: number): { dist: number; time: number } {
  _pp.set(0, BALL_RADIUS, 0);
  _pv.set(Math.cos(angle) * speed, Math.sin(angle) * speed, 0);
  // Backspin for a ball moving along +X: axis = d x up = (1,0,0)x(0,1,0) = (0,0,1)
  _pw.set(0, 0, backspin);
  let t = 0;
  let prevY = _pp.y;
  let prevX = 0;
  for (let i = 0; i < 900; i++) {
    _pv.y -= BALL_MODEL.gravity * FIXED_DT;
    // air only
    const sp = _pv.length();
    const k = BALL_MODEL.drag * sp * FIXED_DT;
    _pv.multiplyScalar(1 - k);
    const mx = (_pw.y * _pv.z - _pw.z * _pv.y) * BALL_MODEL.magnus * FIXED_DT;
    const my = (_pw.z * _pv.x - _pw.x * _pv.z) * BALL_MODEL.magnus * FIXED_DT;
    const mz = (_pw.x * _pv.y - _pw.y * _pv.x) * BALL_MODEL.magnus * FIXED_DT;
    _pv.x += mx;
    _pv.y += my;
    _pv.z += mz;
    _pw.multiplyScalar(1 - BALL_MODEL.airSpinDecay * FIXED_DT);
    prevY = _pp.y;
    prevX = _pp.x;
    _pp.addScaledVector(_pv, FIXED_DT);
    t += FIXED_DT;
    if (_pv.y < 0 && _pp.y <= targetHeight && prevY > targetHeight) {
      const u = (prevY - targetHeight) / Math.max(1e-6, prevY - _pp.y);
      return { dist: prevX + (_pp.x - prevX) * u, time: t - FIXED_DT * (1 - u) };
    }
    if (_pp.y < 0) break;
  }
  return { dist: _pp.x, time: t };
}

/** Finds the launch speed so a lofted ball with `angle` comes down at distance d (at targetHeight). */
export function loftedSpeedFor(d: number, angle: number, backspin: number, targetHeight = BALL_RADIUS): number {
  let lo = 3;
  let hi = 42;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    const r = loftedRange(mid, angle, backspin, targetHeight);
    if (r.dist < d) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** True if the point is inside the pitch (with margin). */
export function insidePitch(x: number, z: number, margin = 0): boolean {
  return Math.abs(x) <= PITCH.halfL + margin && Math.abs(z) <= PITCH.halfW + margin;
}
