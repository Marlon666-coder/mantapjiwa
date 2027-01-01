import { Vector3 } from 'three';

export const TAU = Math.PI * 2;

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function invLerp(a: number, b: number, v: number): number {
  if (a === b) return 0;
  return clamp01((v - a) / (b - a));
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = invLerp(e0, e1, x);
  return t * t * (3 - 2 * t);
}

/** Frame-rate independent exponential smoothing factor. */
export function dampFactor(lambda: number, dt: number): number {
  return 1 - Math.exp(-lambda * dt);
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, dampFactor(lambda, dt));
}

/** Wrap an angle to [-PI, PI]. */
export function wrapAngle(a: number): number {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

export function angleDiff(from: number, to: number): number {
  return wrapAngle(to - from);
}

/** Rotate `current` toward `target` by at most `maxStep` radians. */
export function approachAngle(current: number, target: number, maxStep: number): number {
  const d = angleDiff(current, target);
  if (Math.abs(d) <= maxStep) return target;
  return wrapAngle(current + Math.sign(d) * maxStep);
}

export function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  return wrapAngle(current + angleDiff(current, target) * dampFactor(lambda, dt));
}

/** Heading (rotation.y) whose forward vector (sin h, 0, cos h) points along (dx, dz). */
export function headingFromDir(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

export function forwardFromHeading(h: number, out: Vector3): Vector3 {
  return out.set(Math.sin(h), 0, Math.cos(h));
}

export function dist2D(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return Math.sqrt(dx * dx + dz * dz);
}

export function distXZ(a: Vector3, b: Vector3): number {
  return dist2D(a.x, a.z, b.x, b.z);
}

export function lenXZ(v: Vector3): number {
  return Math.sqrt(v.x * v.x + v.z * v.z);
}

/** Distance from point P to segment AB in the XZ plane, also returns t along the segment. */
export function pointSegmentDistXZ(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { d: number; t: number } {
  const abx = bx - ax;
  const abz = bz - az;
  const len2 = abx * abx + abz * abz;
  let t = 0;
  if (len2 > 1e-9) t = clamp01(((px - ax) * abx + (pz - az) * abz) / len2);
  const cx = ax + abx * t;
  const cz = az + abz * t;
  return { d: dist2D(px, pz, cx, cz), t };
}

/** Closest distance between two 3D segments (p1-q1) and (p2-q2). */
export function segmentSegmentDist(p1: Vector3, q1: Vector3, p2: Vector3, q2: Vector3): number {
  const d1x = q1.x - p1.x, d1y = q1.y - p1.y, d1z = q1.z - p1.z;
  const d2x = q2.x - p2.x, d2y = q2.y - p2.y, d2z = q2.z - p2.z;
  const rx = p1.x - p2.x, ry = p1.y - p2.y, rz = p1.z - p2.z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s = 0;
  let t = 0;
  if (a <= 1e-9 && e <= 1e-9) {
    return Math.sqrt(rx * rx + ry * ry + rz * rz);
  }
  if (a <= 1e-9) {
    s = 0;
    t = clamp01(f / e);
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-9) {
      t = 0;
      s = clamp01(-c / a);
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom !== 0 ? clamp01((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }
  const cx = p1.x + d1x * s - (p2.x + d2x * t);
  const cy = p1.y + d1y * s - (p2.y + d2y * t);
  const cz = p1.z + d1z * s - (p2.z + d2z * t);
  return Math.sqrt(cx * cx + cy * cy + cz * cz);
}

/** Critically damped spring (Unity style SmoothDamp) for scalars. */
export class SmoothDamp {
  value: number;
  velocity = 0;
  constructor(initial = 0) {
    this.value = initial;
  }
  update(target: number, smoothTime: number, dt: number, maxSpeed = Infinity): number {
    smoothTime = Math.max(0.0001, smoothTime);
    const omega = 2 / smoothTime;
    const x = omega * dt;
    const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    let change = this.value - target;
    const maxChange = maxSpeed * smoothTime;
    change = clamp(change, -maxChange, maxChange);
    const t = this.value - change;
    const temp = (this.velocity + omega * change) * dt;
    this.velocity = (this.velocity - omega * temp) * exp;
    let out = t + (change + temp) * exp;
    if (target - this.value > 0 === out > target) {
      out = target;
      this.velocity = (out - target) / dt;
    }
    this.value = out;
    return out;
  }
  reset(v: number): void {
    this.value = v;
    this.velocity = 0;
  }
}

export class SmoothDampVec3 {
  readonly x: SmoothDamp;
  readonly y: SmoothDamp;
  readonly z: SmoothDamp;
  readonly value = new Vector3();
  constructor(initial?: Vector3) {
    this.x = new SmoothDamp(initial?.x ?? 0);
    this.y = new SmoothDamp(initial?.y ?? 0);
    this.z = new SmoothDamp(initial?.z ?? 0);
    this.value.set(this.x.value, this.y.value, this.z.value);
  }
  update(target: Vector3, smoothTime: number, dt: number): Vector3 {
    this.value.set(
      this.x.update(target.x, smoothTime, dt),
      this.y.update(target.y, smoothTime, dt),
      this.z.update(target.z, smoothTime, dt),
    );
    return this.value;
  }
  reset(v: Vector3): void {
    this.x.reset(v.x);
    this.y.reset(v.y);
    this.z.reset(v.z);
    this.value.copy(v);
  }
}

export function isFiniteVec(v: Vector3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}
