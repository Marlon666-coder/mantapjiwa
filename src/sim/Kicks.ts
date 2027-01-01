import { Vector3 } from 'three';
import { clamp, clamp01 } from '../core/math';
import type { Rng } from '../core/rng';
import { BALL_MODEL, groundPassSpeed, loftedSpeedFor, stepBall } from '../physics/BallPhysics';
import { BALL_RADIUS, PITCH } from './constants';
import type { SimPlayer } from './Player';
import type { KickKind, KickRequest } from './types';

export interface KickResult {
  vel: Vector3;
  spin: Vector3;
}

export interface KickContext {
  /** Number of opponents within ~2.5 m. */
  pressure: number;
  /** Difficulty error multiplier for passes. */
  passErr: number;
  /** Difficulty error multiplier for shots. */
  shotErr: number;
  /** Angle (rad) between the kicker's heading and the kick direction. */
  bodyAngle: number;
  firstTime: boolean;
  /** Ball height at the time of the kick. */
  ballHeight: number;
}

const _p = new Vector3();
const _v = new Vector3();
const _w = new Vector3();
const _dir = new Vector3();

/** Simulate until the ball has travelled `dist` horizontally along its path. */
function simulateToDistance(
  p0: Vector3,
  v0: Vector3,
  w0: Vector3,
  dist: number,
  ref: Vector3,
  maxT = 4,
): { height: number; lateral: number; time: number } {
  _p.copy(p0);
  _v.copy(v0);
  _w.copy(w0);
  const ux = ref.x;
  const uz = ref.z;
  let t = 0;
  const dt = 1 / 120;
  let prevAlong = 0;
  let prevY = _p.y;
  let prevLat = 0;
  while (t < maxT) {
    stepBall(_p, _v, _w, dt);
    t += dt;
    const rx = _p.x - p0.x;
    const rz = _p.z - p0.z;
    const along = rx * ux + rz * uz;
    const lat = -rx * uz + rz * ux;
    if (along >= dist) {
      const u = (dist - prevAlong) / Math.max(1e-6, along - prevAlong);
      return { height: prevY + (_p.y - prevY) * u, lateral: prevLat + (lat - prevLat) * u, time: t - dt * (1 - u) };
    }
    if (Math.hypot(_v.x, _v.z) < 0.5) break;
    prevAlong = along;
    prevY = _p.y;
    prevLat = lat;
  }
  return { height: _p.y, lateral: prevLat, time: Infinity };
}

function rollingSpin(vel: Vector3, out: Vector3): Vector3 {
  return out.set(vel.z / BALL_RADIUS, 0, -vel.x / BALL_RADIUS);
}

function errorScale(attr: number): number {
  return clamp(1.32 - attr / 100, 0.3, 1.1);
}

/** Rotate a horizontal direction by `yaw` radians around Y. */
function rotateY(v: Vector3, yaw: number): Vector3 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const x = v.x * c + v.z * s;
  const z = -v.x * s + v.z * c;
  v.x = x;
  v.z = z;
  return v;
}

/**
 * Computes the initial ball velocity / spin for a kick request, including execution errors
 * based on attributes, power, pressure, body orientation and difficulty.
 */
export function computeKick(kicker: SimPlayer, req: KickRequest, from: Vector3, ctx: KickContext, rng: Rng): KickResult {
  const vel = new Vector3();
  const spin = new Vector3();
  const tx = req.target.x - from.x;
  const tz = req.target.z - from.z;
  const dist = Math.max(0.5, Math.hypot(tx, tz));
  _dir.set(tx / dist, 0, tz / dist);
  const pressureMul = 1 + Math.min(3, ctx.pressure) * 0.22;
  const bodyMul = 1 + Math.max(0, ctx.bodyAngle - 1.0) * 0.6;
  const ftMul = ctx.firstTime ? 1.2 : 1;
  const weak = rng.chance(0.18) ? 1.3 : 1;
  const fresh = 2 - kicker.freshness;
  const kind: KickKind = req.kind;

  const yawErr = (sd: number) => rng.gaussian() * sd;

  switch (kind) {
    case 'pass':
    case 'through': {
      const arrival = (kind === 'through' ? 7.2 : 6.6) + dist * 0.19 + (req.power - 0.5) * 3;
      let speed = clamp(groundPassSpeed(dist, Math.max(2.5, arrival)), 4, 27);
      const sd = 0.042 * errorScale(kicker.pas) * ctx.passErr * pressureMul * bodyMul * ftMul * weak * fresh * (1 + dist / 55);
      rotateY(_dir, yawErr(sd));
      speed *= 1 + rng.gaussian() * 0.045 * errorScale(kicker.pas) * ctx.passErr;
      vel.copy(_dir).multiplyScalar(speed);
      // Passes from a bouncing ball get a little lift.
      vel.y = ctx.ballHeight > 0.15 ? 0.8 : 0.15;
      rollingSpin(vel, spin);
      break;
    }
    case 'lob':
    case 'cross':
    case 'clear':
    case 'gkpunt':
    case 'gkthrow':
    case 'throwin': {
      let angle: number;
      let targetH = 0.5;
      let backspin = 9;
      let maxSpeed = 33;
      if (kind === 'cross') {
        angle = clamp(0.36 + (req.power - 0.5) * 0.2, 0.26, 0.55);
        targetH = 1.7;
        backspin = 7;
      } else if (kind === 'clear') {
        angle = 0.62;
        backspin = 4;
      } else if (kind === 'gkpunt') {
        angle = 0.66;
        backspin = 3;
      } else if (kind === 'gkthrow') {
        angle = dist > 22 ? 0.4 : 0.18;
        targetH = 0.4;
        backspin = 2;
        maxSpeed = 21;
      } else if (kind === 'throwin') {
        angle = dist > 16 ? 0.52 : 0.38;
        targetH = 0.9;
        backspin = 2;
        maxSpeed = 15;
      } else {
        angle = clamp(0.42 + dist * 0.0045, 0.42, 0.78);
      }
      let speed = clamp(loftedSpeedFor(dist, angle, backspin, targetH), 6, maxSpeed);
      const attr = kind === 'gkpunt' || kind === 'gkthrow' ? Math.max(kicker.pas, kicker.gk * 0.7) : kicker.pas;
      const errMul = kind === 'clear' ? 2 : 1;
      const sd = 0.05 * errorScale(attr) * ctx.passErr * pressureMul * bodyMul * ftMul * weak * fresh * errMul;
      rotateY(_dir, yawErr(sd));
      speed *= 1 + rng.gaussian() * 0.04 * errorScale(attr) * ctx.passErr * errMul;
      const a = angle + rng.gaussian() * sd * 0.5;
      vel.set(_dir.x * Math.cos(a) * speed, Math.sin(a) * speed, _dir.z * Math.cos(a) * speed);
      // backspin axis = dir x up
      // backspin axis = dir x up = (-dz, 0, dx)
      spin.set(-_dir.z, 0, _dir.x).multiplyScalar(backspin);
      // Crosses curl towards goal.
      if (kind === 'cross') spin.y = req.curve * 18;
      break;
    }
    case 'shot':
    case 'finesse':
    case 'chip': {
      const p = clamp01(req.power);
      const sho = kicker.sho;
      if (kind === 'chip') {
        const goalDist = dist;
        const targetH = clamp(req.target.y, 0.6, 2.1);
        const angle = clamp(0.62 + 6 / Math.max(6, goalDist), 0.6, 0.95);
        let speed = loftedSpeedFor(goalDist, angle, 6, targetH);
        const sd = 0.04 * errorScale(sho) * ctx.shotErr * pressureMul * bodyMul * fresh;
        rotateY(_dir, yawErr(sd));
        speed *= 1 + rng.gaussian() * 0.05 * errorScale(sho) * ctx.shotErr;
        vel.set(_dir.x * Math.cos(angle) * speed, Math.sin(angle) * speed, _dir.z * Math.cos(angle) * speed);
        spin.set(-_dir.z, 0, _dir.x).multiplyScalar(6);
        break;
      }
      const finesse = kind === 'finesse';
      let speed = (15 + p * (9 + sho * 0.11)) * (finesse ? 0.84 : 1);
      if (ctx.firstTime) speed *= 0.95;
      speed = clamp(speed, 10, 36);
      const sideSpin = finesse ? clamp(req.curve, -1, 1) * 42 : rng.gaussian() * 3;
      const topSpin = finesse ? 0 : speed * 0.3;
      const ref = _dir.clone();
      const aim = _dir.clone();
      const spinFor = (a: Vector3) => _w.set(a.z * topSpin, sideSpin, -a.x * topSpin);
      // Solve the elevation for the target height (and the aim offset for curl).
      let elev = 0.06;
      for (let iter = 0; iter < (finesse ? 4 : 1); iter++) {
        let lo = -0.12;
        let hi = 0.55;
        for (let i = 0; i < 14; i++) {
          elev = (lo + hi) / 2;
          _v.set(aim.x * Math.cos(elev) * speed, Math.sin(elev) * speed, aim.z * Math.cos(elev) * speed);
          const r = simulateToDistance(from, _v, spinFor(aim), dist, ref);
          if (r.height < req.target.y) lo = elev;
          else hi = elev;
        }
        if (!finesse) break;
        _v.set(aim.x * Math.cos(elev) * speed, Math.sin(elev) * speed, aim.z * Math.cos(elev) * speed);
        const r = simulateToDistance(from, _v, spinFor(aim), dist, ref);
        // Positive lateral = right of the target line; rotating by +yaw turns left.
        rotateY(aim, Math.atan2(r.lateral, dist) * 0.95);
      }
      const base = 0.022 + 0.06 * errorScale(sho) * (0.5 + p * 0.85);
      const sdYaw = base * ctx.shotErr * pressureMul * bodyMul * ftMul * weak * fresh * (finesse ? 0.9 : 1);
      const sdElev = (0.014 + 0.04 * errorScale(sho) * (0.4 + p * p * 1.2)) * ctx.shotErr * pressureMul * ftMul * fresh;
      rotateY(aim, yawErr(sdYaw));
      elev += rng.gaussian() * sdElev + Math.max(0, p - 0.88) * 0.55;
      if (ctx.ballHeight > 0.35) elev += (rng.next() - 0.35) * 0.08; // volleys rise
      speed *= 1 + rng.gaussian() * 0.03;
      vel.set(aim.x * Math.cos(elev) * speed, Math.sin(elev) * speed, aim.z * Math.cos(elev) * speed);
      // Topspin axis = up x dir = (dz, 0, -dx)
      spin.set(aim.z * topSpin, sideSpin, -aim.x * topSpin);
      break;
    }
    case 'header': {
      const attacking = !!req.headerShot;
      const power = 0.5 + req.power * 0.5;
      const speed = attacking
        ? clamp(10 + (kicker.phy + kicker.sho) * 0.035 * power, 8, 19)
        : clamp(5 + dist * 0.55, 6, 17);
      const sd = 0.08 * errorScale((kicker.sho + kicker.phy) / 2) * ctx.shotErr * pressureMul;
      rotateY(_dir, yawErr(sd));
      let elev: number;
      if (attacking) {
        // Aim down towards target height.
        const dy = req.target.y - from.y;
        elev = clamp(Math.atan2(dy, dist) + 0.04, -0.5, 0.3) + rng.gaussian() * sd * 0.8;
      } else {
        elev = clamp(0.12 + dist * 0.012, 0.1, 0.45);
      }
      vel.set(_dir.x * Math.cos(elev) * speed, Math.sin(elev) * speed, _dir.z * Math.cos(elev) * speed);
      break;
    }
  }
  if (!Number.isFinite(vel.x) || !Number.isFinite(vel.y) || !Number.isFinite(vel.z)) {
    vel.set(_dir.x * 8, 0.5, _dir.z * 8);
    spin.set(0, 0, 0);
  }
  return { vel, spin };
}

const _a = new Vector3();

/** Rough expected-goals estimate for a shot from (x, z) at goal `goalX`. */
export function estimateXG(x: number, z: number, goalX: number, blockers: number, keeperOffLine: number): number {
  const dx = Math.abs(goalX - x);
  const d = Math.hypot(dx, z);
  // Visible goal angle.
  const a1 = Math.atan2(z - PITCH.goalHalfW, dx);
  const a2 = Math.atan2(z + PITCH.goalHalfW, dx);
  const angle = Math.abs(a2 - a1);
  let xg = 1 / (1 + Math.exp(-(-2.0 + angle * 3.2 - d * 0.07)));
  xg *= Math.pow(0.6, blockers);
  xg *= 1 - clamp01(keeperOffLine / 12) * 0.2;
  return clamp(xg, 0.005, 0.95);
}

/** Number of opponents standing inside the shooting cone from `from` to the goal. */
export function countBlockers(from: Vector3, goalX: number, opponents: SimPlayer[], includeKeeper = false): number {
  let n = 0;
  for (const o of opponents) {
    if (!o.onPitch || (o.isGK && !includeKeeper)) continue;
    _a.set(goalX, 0, 0);
    const gx = goalX - from.x;
    const ox = o.pos.x - from.x;
    if (Math.sign(gx) !== Math.sign(ox) || Math.abs(ox) > Math.abs(gx)) continue;
    const t = ox / gx;
    const zLeft = from.z + (-PITCH.goalHalfW - from.z) * t;
    const zRight = from.z + (PITCH.goalHalfW - from.z) * t;
    const margin = 0.45;
    if (o.pos.z > Math.min(zLeft, zRight) - margin && o.pos.z < Math.max(zLeft, zRight) + margin) n++;
  }
  return n;
}

export { BALL_MODEL };
