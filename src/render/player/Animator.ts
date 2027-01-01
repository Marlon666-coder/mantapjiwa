import { Euler, type Bone } from 'three';
import { clamp, clamp01, lerp, smoothstep, wrapAngle } from '../../core/math';
import type { PlayerPose } from '../../sim/Replay';
import { B, MIRROR, NB, OFFSETS } from './Skeleton';

/** Pose = Euler XYZ per bone (NB*3) + hips offset (3). */
export const POSE_LEN = NB * 3 + 3;
const HO = NB * 3; // hips offset index

type Pose = Float32Array;

function S(p: Pose, b: number, x: number, y: number, z: number): void {
  p[b * 3] = x;
  p[b * 3 + 1] = y;
  p[b * 3 + 2] = z;
}
function A(p: Pose, b: number, x: number, y = 0, z = 0): void {
  p[b * 3] += x;
  p[b * 3 + 1] += y;
  p[b * 3 + 2] += z;
}
function SX(p: Pose, b: number, x: number): void {
  p[b * 3] = x;
}
function SY(p: Pose, b: number, y: number): void {
  p[b * 3 + 1] = y;
}
function SZ(p: Pose, b: number, z: number): void {
  p[b * 3 + 2] = z;
}

/** Keyframe interpolation with smooth easing. keys: [t, value][] sorted by t. */
function kf(t: number, keys: readonly (readonly [number, number])[]): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i];
    if (t <= t1) {
      const [t0, v0] = keys[i - 1];
      const u = (t - t0) / Math.max(1e-6, t1 - t0);
      const e = u * u * (3 - 2 * u);
      return v0 + (v1 - v0) * e;
    }
  }
  return keys[keys.length - 1][1];
}

function bump(t: number, a: number, b: number): number {
  if (t <= a || t >= b) return 0;
  const u = (t - a) / (b - a);
  return Math.sin(u * Math.PI);
}

export function mirrorPose(src: Pose, dst: Pose): void {
  for (let i = 0; i < NB; i++) {
    const j = MIRROR[i];
    dst[j * 3] = src[i * 3];
    dst[j * 3 + 1] = -src[i * 3 + 1];
    dst[j * 3 + 2] = -src[i * 3 + 2];
  }
  dst[HO] = -src[HO];
  dst[HO + 1] = src[HO + 1];
  dst[HO + 2] = src[HO + 2];
}

// ------------------------------------------------------------------ base layer

function neutral(p: Pose): void {
  p.fill(0);
}

function idlePose(p: Pose, t: number, gkReady: number, jockey: number): void {
  neutral(p);
  const br = Math.sin(t * 1.7);
  SX(p, B.chest, 0.02 + br * 0.015);
  SX(p, B.neck, -0.02);
  S(p, B.lUpperArm, 0.02, 0, 0.13 + br * 0.01);
  S(p, B.rUpperArm, 0.02, 0, -0.13 - br * 0.01);
  SX(p, B.lForeArm, -0.18);
  SX(p, B.rForeArm, -0.18);
  S(p, B.lThigh, -0.06, 0.08, 0.05);
  S(p, B.rThigh, -0.04, -0.08, -0.05);
  SX(p, B.lShin, 0.12);
  SX(p, B.rShin, 0.1);
  SX(p, B.lFoot, -0.06);
  SX(p, B.rFoot, -0.06);
  // weight shift
  A(p, B.hips, 0, 0, Math.sin(t * 0.6) * 0.02);
  if (gkReady > 0) {
    const w = gkReady;
    p[HO + 1] += -0.13 * w;
    A(p, B.spine, 0.32 * w);
    A(p, B.neck, -0.25 * w);
    A(p, B.lThigh, -0.42 * w, 0, 0.08 * w);
    A(p, B.rThigh, -0.42 * w, 0, -0.08 * w);
    A(p, B.lShin, 0.75 * w);
    A(p, B.rShin, 0.75 * w);
    A(p, B.lFoot, -0.32 * w);
    A(p, B.rFoot, -0.32 * w);
    A(p, B.lUpperArm, -0.55 * w, 0, 0.42 * w);
    A(p, B.rUpperArm, -0.55 * w, 0, -0.42 * w);
    A(p, B.lForeArm, -0.55 * w);
    A(p, B.rForeArm, -0.55 * w);
  }
  if (jockey > 0) {
    const w = jockey;
    p[HO + 1] += -0.08 * w;
    A(p, B.spine, 0.22 * w);
    A(p, B.neck, -0.15 * w);
    A(p, B.lThigh, -0.32 * w, 0.1 * w, 0.1 * w);
    A(p, B.rThigh, -0.28 * w, -0.1 * w, -0.1 * w);
    A(p, B.lShin, 0.55 * w);
    A(p, B.rShin, 0.55 * w);
    A(p, B.lFoot, -0.22 * w);
    A(p, B.rFoot, -0.22 * w);
    A(p, B.lUpperArm, -0.2 * w, 0, 0.25 * w);
    A(p, B.rUpperArm, -0.2 * w, 0, -0.25 * w);
  }
}

/**
 * Locomotion cycle. `phase` in cycles, `speed` m/s, `fwd` / `side` are the
 * movement components relative to the body (unit).
 */
function locomotionPose(p: Pose, phase: number, speed: number, fwd: number, side: number, dribble: number, t: number): void {
  neutral(p);
  const run = smoothstep(2.0, 5.2, speed);
  const sprint = smoothstep(6.6, 8.8, speed);
  const walk = clamp01(speed / 1.6);
  const back = fwd < -0.35 ? clamp01(-fwd) : 0;
  const lateral = Math.abs(side) > 0.6 ? clamp01((Math.abs(side) - 0.6) / 0.4) : 0;
  const sag = 1 - lateral * 0.75;
  let amp = (lerp(0.3, 0.6, run) + sprint * 0.2) * walk * sag;
  let knee = (lerp(0.42, 1.25, run) + sprint * 0.45) * walk;
  let armAmp = (lerp(0.2, 0.55, run) + sprint * 0.22) * walk;
  const elbow = lerp(-0.22, -1.3, run) - sprint * 0.15;
  let lean = (0.02 + run * 0.12 + sprint * 0.1) * walk;
  const bounce = lerp(0.008, 0.04, run) * walk;
  if (back > 0) {
    amp *= 0.55;
    knee *= 0.6;
    lean = lean * (1 - back) - 0.04 * back;
    armAmp *= 0.6;
  }
  if (dribble > 0) {
    amp *= 1 - 0.15 * dribble;
    lean += 0.06 * dribble;
    armAmp *= 1 - 0.2 * dribble;
  }
  const ph = phase * Math.PI * 2;
  const dir = back > 0 ? -1 : 1;
  for (let leg = 0; leg < 2; leg++) {
    const a = ph + (leg === 0 ? 0 : Math.PI);
    const thigh = leg === 0 ? B.lThigh : B.rThigh;
    const shin = leg === 0 ? B.lShin : B.rShin;
    const foot = leg === 0 ? B.lFoot : B.rFoot;
    const swing = Math.max(0, Math.cos(a));
    const sgn = leg === 0 ? 1 : -1;
    SX(p, thigh, -amp * Math.sin(a) * dir - 0.06 * run);
    SX(p, shin, 0.08 + run * 0.14 + knee * Math.pow(swing, 1.3));
    SX(p, foot, -0.18 * swing * walk + 0.32 * run * Math.max(0, -Math.sin(a)) * (1 - swing));
    SZ(p, thigh, sgn * 0.03 + side * 0.22 * lateral * Math.sin(a) * sgn);
    SY(p, thigh, sgn * 0.04);
  }
  const armSide = 0.1 + run * 0.06 + dribble * 0.15;
  S(p, B.lUpperArm, armAmp * Math.sin(ph) * dir + 0.05, 0, armSide);
  S(p, B.rUpperArm, -armAmp * Math.sin(ph) * dir + 0.05, 0, -armSide);
  SX(p, B.lForeArm, elbow - 0.15 * walk * Math.max(0, -Math.sin(ph)));
  SX(p, B.rForeArm, elbow - 0.15 * walk * Math.max(0, Math.sin(ph)));
  SX(p, B.spine, lean * 0.6);
  SX(p, B.chest, lean * 0.4);
  SY(p, B.chest, 0.11 * run * Math.sin(ph) * dir);
  SY(p, B.hips, -0.09 * run * Math.sin(ph) * dir);
  SZ(p, B.hips, 0.03 * walk * Math.sin(ph) * (1 - run * 0.5));
  SX(p, B.neck, -lean * 0.55 + dribble * 0.18);
  p[HO + 1] = -bounce * (0.5 + 0.5 * Math.cos(2 * ph)) - run * 0.025;
  void t;
}

// ------------------------------------------------------------------ action clips (right footed; mirrored for left)

function kickClip(p: Pose, kind: string, t: number): void {
  const support = B.lThigh;
  switch (kind) {
    case 'pass':
    case 'through':
    case 'header-pass': {
      A(p, B.rThigh, kf(t, [[0, 0.1], [0.08, 0.42], [0.13, -0.2], [0.24, -0.55], [0.42, 0]]), kf(t, [[0, 0], [0.08, -0.55], [0.2, -0.55], [0.42, 0]]), 0);
      SX(p, B.rShin, kf(t, [[0, 0.3], [0.08, 1.15], [0.13, 0.4], [0.24, 0.2], [0.42, 0.15]]));
      SX(p, B.rFoot, kf(t, [[0, 0], [0.1, -0.2], [0.42, 0]]));
      SX(p, support, -0.12);
      SX(p, B.lShin, 0.32);
      A(p, B.lUpperArm, 0, 0, kf(t, [[0, 0.1], [0.12, 0.55], [0.42, 0.15]]));
      A(p, B.rUpperArm, kf(t, [[0, 0], [0.12, 0.35], [0.42, 0]]), 0, -0.2);
      A(p, B.spine, kf(t, [[0, 0.05], [0.13, 0.12], [0.42, 0.04]]));
      SY(p, B.hips, kf(t, [[0, 0], [0.1, 0.25], [0.3, -0.1], [0.42, 0]]));
      break;
    }
    case 'shot':
    case 'finesse':
    case 'volley': {
      const fin = kind === 'finesse' ? 1 : 0;
      SX(p, B.rThigh, kf(t, [[0, 0], [0.16, 0.78], [0.24, -0.5], [0.36, -1.28], [0.5, -0.6], [0.66, 0]]));
      SY(p, B.rThigh, kf(t, [[0, 0], [0.16, -0.15 - fin * 0.45], [0.36, -0.2 - fin * 0.4], [0.66, 0]]));
      SX(p, B.rShin, kf(t, [[0, 0.2], [0.16, 1.75], [0.24, 0.35], [0.36, 0.1], [0.5, 0.4], [0.66, 0.15]]));
      SX(p, B.rFoot, kf(t, [[0, 0], [0.16, 0.35], [0.24, 0.45], [0.66, 0]]));
      SX(p, support, kf(t, [[0, 0], [0.16, -0.22], [0.4, -0.12], [0.66, 0]]));
      SX(p, B.lShin, kf(t, [[0, 0.1], [0.16, 0.42], [0.66, 0.12]]));
      S(p, B.lUpperArm, kf(t, [[0, 0], [0.18, -0.4], [0.4, -0.2], [0.66, 0]]), 0, kf(t, [[0, 0.15], [0.16, 0.95], [0.4, 0.6], [0.66, 0.15]]));
      S(p, B.rUpperArm, kf(t, [[0, 0], [0.16, -0.5], [0.36, 0.5], [0.66, 0]]), 0, kf(t, [[0, -0.15], [0.2, -0.45], [0.66, -0.15]]));
      SX(p, B.spine, kf(t, [[0, 0.06], [0.16, -0.08], [0.3, 0.2], [0.66, 0.05]]));
      SY(p, B.hips, kf(t, [[0, 0], [0.16, 0.25 + fin * 0.15], [0.32, -0.3 - fin * 0.2], [0.66, 0]]));
      p[HO + 1] += kf(t, [[0, 0], [0.3, 0.03], [0.42, 0.05], [0.66, 0]]);
      break;
    }
    case 'lob':
    case 'cross':
    case 'clear':
    case 'chip': {
      const chip = kind === 'chip' ? 1 : 0;
      const back = chip ? 0.45 : 0.72;
      SX(p, B.rThigh, kf(t, [[0, 0], [0.15, back], [0.22, -0.6], [0.36, -1.4 + chip * 0.5], [0.62, 0]]));
      SY(p, B.rThigh, kf(t, [[0, 0], [0.15, -0.25], [0.62, 0]]));
      SX(p, B.rShin, kf(t, [[0, 0.2], [0.15, 1.6 - chip * 0.4], [0.22, 0.45], [0.36, 0.1], [0.62, 0.15]]));
      SX(p, B.rFoot, kf(t, [[0, 0], [0.2, -0.3 * chip + 0.2], [0.62, 0]]));
      SX(p, support, -0.25);
      SX(p, B.lShin, 0.45);
      S(p, B.lUpperArm, -0.3, 0, kf(t, [[0, 0.15], [0.15, 1.0], [0.62, 0.2]]));
      S(p, B.rUpperArm, kf(t, [[0, 0], [0.2, -0.4], [0.62, 0]]), 0, -0.5);
      SX(p, B.spine, kf(t, [[0, 0.04], [0.2, -0.2], [0.4, -0.12], [0.62, 0.04]]));
      SY(p, B.hips, kf(t, [[0, 0], [0.14, 0.3], [0.32, -0.25], [0.62, 0]]));
      break;
    }
    case 'throwin': {
      const up = kf(t, [[0, -1.2], [0.35, -2.95], [0.52, -2.2], [0.7, -1.4], [0.95, -0.6]]);
      SX(p, B.lUpperArm, up);
      SX(p, B.rUpperArm, up);
      SZ(p, B.lUpperArm, 0.18);
      SZ(p, B.rUpperArm, -0.18);
      SX(p, B.lForeArm, kf(t, [[0, -1], [0.35, -1.5], [0.52, -0.4], [0.95, -0.3]]));
      SX(p, B.rForeArm, kf(t, [[0, -1], [0.35, -1.5], [0.52, -0.4], [0.95, -0.3]]));
      SX(p, B.spine, kf(t, [[0, 0], [0.35, -0.32], [0.55, 0.32], [0.95, 0.05]]));
      SX(p, B.chest, kf(t, [[0, 0], [0.35, -0.15], [0.55, 0.15], [0.95, 0]]));
      SX(p, B.lThigh, -0.35);
      SX(p, B.lShin, 0.3);
      SX(p, B.rThigh, 0.2);
      SX(p, B.rShin, 0.2);
      break;
    }
    case 'gkthrow': {
      SX(p, B.rUpperArm, kf(t, [[0, -0.6], [0.3, 1.1], [0.45, -2.5], [0.7, -1.2], [0.9, 0]]));
      SZ(p, B.rUpperArm, kf(t, [[0, -0.2], [0.3, -0.5], [0.45, -0.2], [0.9, -0.15]]));
      SX(p, B.rForeArm, kf(t, [[0, -1.2], [0.3, -0.6], [0.45, -0.2], [0.9, -0.2]]));
      S(p, B.lUpperArm, kf(t, [[0, -0.6], [0.3, -1.4], [0.5, -0.2], [0.9, 0]]), 0, 0.2);
      SX(p, B.lThigh, kf(t, [[0, 0], [0.3, -0.5], [0.6, -0.3], [0.9, 0]]));
      SX(p, B.lShin, kf(t, [[0, 0], [0.3, 0.3], [0.9, 0.1]]));
      SX(p, B.spine, kf(t, [[0, 0], [0.3, -0.2], [0.5, 0.3], [0.9, 0.05]]));
      SY(p, B.chest, kf(t, [[0, 0], [0.3, 0.4], [0.5, -0.3], [0.9, 0]]));
      break;
    }
    case 'gkpunt': {
      const hold = kf(t, [[0, -1.1], [0.35, -1.2], [0.45, -0.3], [1, 0]]);
      SX(p, B.lUpperArm, hold);
      SX(p, B.rUpperArm, hold);
      SX(p, B.lForeArm, kf(t, [[0, -1.2], [0.4, -0.6], [1, -0.2]]));
      SX(p, B.rForeArm, kf(t, [[0, -1.2], [0.4, -0.6], [1, -0.2]]));
      SZ(p, B.lUpperArm, kf(t, [[0.4, 0.1], [0.6, 0.9], [1, 0.2]]));
      SX(p, B.rThigh, kf(t, [[0, 0], [0.38, 0.6], [0.5, -0.6], [0.66, -1.6], [1, 0]]));
      SX(p, B.rShin, kf(t, [[0, 0.1], [0.38, 1.4], [0.5, 0.3], [0.66, 0.05], [1, 0.1]]));
      SX(p, B.lThigh, -0.2);
      SX(p, B.lShin, 0.35);
      SX(p, B.spine, kf(t, [[0, 0.1], [0.5, -0.2], [0.7, -0.1], [1, 0]]));
      p[HO + 1] += kf(t, [[0.45, 0], [0.62, 0.1], [0.8, 0], [1, 0]]);
      break;
    }
  }
}

function tackleClip(p: Pose, t: number): void {
  SX(p, B.rThigh, kf(t, [[0, 0], [0.18, -1.05], [0.38, -0.9], [0.55, 0]]));
  SZ(p, B.rThigh, kf(t, [[0, 0], [0.18, -0.25], [0.55, 0]]));
  SX(p, B.rShin, kf(t, [[0, 0.1], [0.18, 0.15], [0.55, 0.1]]));
  SX(p, B.rFoot, kf(t, [[0, 0], [0.18, -0.35], [0.55, 0]]));
  SX(p, B.lThigh, kf(t, [[0, 0], [0.18, 0.3], [0.55, 0]]));
  SX(p, B.lShin, kf(t, [[0, 0.1], [0.18, 1.0], [0.55, 0.1]]));
  SX(p, B.spine, kf(t, [[0, 0], [0.18, 0.35], [0.55, 0.05]]));
  S(p, B.lUpperArm, -0.5, 0, 0.6);
  S(p, B.rUpperArm, 0.4, 0, -0.5);
  p[HO + 1] += kf(t, [[0, 0], [0.18, -0.22], [0.4, -0.18], [0.55, 0]]);
}

function slideClip(p: Pose, t: number): void {
  const down = kf(t, [[0, 0], [0.14, 1], [0.66, 1], [1.05, 0]]);
  SX(p, B.hips, -1.05 * down);
  p[HO + 1] += -0.6 * down;
  p[HO + 2] += 0.1 * down;
  SX(p, B.rThigh, -0.62 * down);
  SX(p, B.rShin, 0.05 + 0.05 * down);
  SX(p, B.rFoot, -0.3 * down);
  SX(p, B.lThigh, 0.35 * down);
  SZ(p, B.lThigh, 0.15 * down);
  SX(p, B.lShin, 1.55 * down);
  SX(p, B.spine, 0.3 * down);
  SX(p, B.neck, 0.35 * down);
  S(p, B.lUpperArm, 0.6 * down, 0, 0.55 * down);
  S(p, B.rUpperArm, -0.6 * down, 0, -0.9 * down);
  SX(p, B.lForeArm, -0.3);
  SX(p, B.rForeArm, -0.6);
}

function fallClip(p: Pose, t: number): void {
  const down = kf(t, [[0, 0], [0.38, 1], [1.1, 1], [1.75, 0]]);
  SX(p, B.hips, 1.42 * down);
  p[HO + 1] += -0.78 * down;
  p[HO + 2] += 0.25 * down;
  S(p, B.lUpperArm, -2.3 * down, 0, 0.45 * down);
  S(p, B.rUpperArm, -2.3 * down, 0, -0.45 * down);
  SX(p, B.lForeArm, -0.9 * down);
  SX(p, B.rForeArm, -0.9 * down);
  SX(p, B.neck, -0.55 * down);
  SX(p, B.lThigh, -0.15 * down);
  SX(p, B.lShin, 0.3 * down);
  SX(p, B.rThigh, 0.1 * down);
  SX(p, B.rShin, 0.5 * down);
  // A stumble before going down.
  A(p, B.spine, bump(t, 0, 0.35) * 0.3);
  // Getting up: knee support.
  const up = bump(t, 1.1, 1.75);
  A(p, B.lThigh, -1.2 * up);
  A(p, B.lShin, 1.6 * up);
}

/** Dive to the keeper's right (side = +1). */
function diveClip(p: Pose, t: number, height: number, holding: boolean): void {
  const high = smoothstep(1.2, 2.2, height);
  const low = 1 - smoothstep(0.3, 1.0, height);
  const roll = kf(t, [[0, 0], [0.08, 0.1], [0.36, 1.35 - high * 0.2 + low * 0.15], [1.0, 1.42], [1.35, 0]]);
  SZ(p, B.hips, roll);
  p[HO] += kf(t, [[0, 0], [0.36, -0.2], [1.0, -0.3], [1.35, 0]]);
  p[HO + 1] += kf(t, [[0, 0], [0.08, -0.12], [0.3, 0.1 + high * 0.35], [0.6, -0.72], [1.05, -0.74], [1.35, 0]]);
  const armsUp = kf(t, [[0, -0.6], [0.2, -2.6], [0.6, -2.85], [1.0, -2.6], [1.35, -0.3]]);
  const hug = holding ? smoothstep(0.55, 0.8, t) * (1 - smoothstep(1.15, 1.35, t)) : 0;
  SX(p, B.lUpperArm, lerp(armsUp, -1.1, hug));
  SX(p, B.rUpperArm, lerp(armsUp, -1.0, hug));
  SZ(p, B.lUpperArm, lerp(-0.1, -0.2, hug));
  SZ(p, B.rUpperArm, lerp(-0.25, 0.25, hug));
  SX(p, B.lForeArm, lerp(-0.15, -1.5, hug));
  SX(p, B.rForeArm, lerp(-0.15, -1.5, hug));
  SX(p, B.lThigh, kf(t, [[0, -0.3], [0.36, -0.25], [1.0, -0.45], [1.35, 0]]));
  SX(p, B.lShin, kf(t, [[0, 0.6], [0.36, 0.2], [1.0, 0.7], [1.35, 0.1]]));
  SX(p, B.rThigh, kf(t, [[0, -0.3], [0.36, 0.1], [1.0, -0.2], [1.35, 0]]));
  SX(p, B.rShin, kf(t, [[0, 0.6], [0.36, 0.15], [1.0, 0.4], [1.35, 0.1]]));
  SZ(p, B.rThigh, kf(t, [[0, 0], [0.36, -0.25], [1.35, 0]]));
  SX(p, B.spine, 0.05);
  SZ(p, B.neck, -0.35 * smoothstep(0.1, 0.4, t));
}

function catchClip(p: Pose, t: number): void {
  const reach = kf(t, [[0, 0.5], [0.15, 1], [0.35, 0.4], [0.5, 0]]);
  const hold = smoothstep(0.2, 0.45, t);
  SX(p, B.lUpperArm, lerp(-1.25, -0.55, hold) * (0.4 + reach * 0.6));
  SX(p, B.rUpperArm, lerp(-1.25, -0.55, hold) * (0.4 + reach * 0.6));
  SZ(p, B.lUpperArm, -0.12);
  SZ(p, B.rUpperArm, 0.12);
  SX(p, B.lForeArm, lerp(-0.7, -1.75, hold));
  SX(p, B.rForeArm, lerp(-0.7, -1.75, hold));
  SX(p, B.spine, 0.2);
  SX(p, B.lThigh, -0.25);
  SX(p, B.rThigh, -0.25);
  SX(p, B.lShin, 0.45);
  SX(p, B.rShin, 0.45);
  p[HO + 1] += -0.06;
}

function holdLayer(p: Pose): void {
  SX(p, B.lUpperArm, -0.6);
  SX(p, B.rUpperArm, -0.6);
  SZ(p, B.lUpperArm, -0.05);
  SZ(p, B.rUpperArm, 0.05);
  SX(p, B.lForeArm, -1.72);
  SX(p, B.rForeArm, -1.72);
  SY(p, B.lUpperArm, 0.3);
  SY(p, B.rUpperArm, -0.3);
}

function jumpClip(p: Pose, t: number, header: boolean, shot: boolean): void {
  const crouch = bump(t, 0, 0.16);
  const air = smoothstep(0.1, 0.22, t) * (1 - smoothstep(0.65, 0.85, t));
  const land = bump(t, 0.7, 0.95);
  SX(p, B.lThigh, -0.35 * crouch - 0.35 * air - 0.35 * land);
  SX(p, B.rThigh, -0.35 * crouch - 0.15 * air - 0.35 * land);
  SX(p, B.lShin, 0.7 * crouch + 0.75 * air + 0.6 * land);
  SX(p, B.rShin, 0.7 * crouch + 0.35 * air + 0.6 * land);
  SX(p, B.lFoot, 0.3 * air);
  SX(p, B.rFoot, 0.3 * air);
  S(p, B.lUpperArm, -0.9 * air - 0.3 * crouch, 0, 0.55 * air);
  S(p, B.rUpperArm, -0.9 * air - 0.3 * crouch, 0, -0.55 * air);
  SX(p, B.lForeArm, -0.6 * air);
  SX(p, B.rForeArm, -0.6 * air);
  p[HO + 1] += -0.12 * crouch - 0.1 * land;
  if (header) {
    const cock = kf(t, [[0, 0], [0.24, 1], [0.32, -1.2], [0.5, -0.4], [0.9, 0]]);
    SX(p, B.spine, -0.18 * cock + (shot ? 0.08 : 0));
    SX(p, B.neck, -0.4 * cock);
    SX(p, B.chest, -0.1 * cock);
  }
}

function celebrateClip(p: Pose, t: number, type: number): void {
  switch (type) {
    case 0: {
      // Running with arms raised.
      const pump = Math.sin(t * 9) * 0.15;
      SX(p, B.lUpperArm, -2.6 + pump);
      SX(p, B.rUpperArm, -2.6 - pump);
      SZ(p, B.lUpperArm, 0.35);
      SZ(p, B.rUpperArm, -0.35);
      SX(p, B.lForeArm, -0.3);
      SX(p, B.rForeArm, -0.3);
      SX(p, B.neck, -0.3);
      break;
    }
    case 1: {
      // Knee slide.
      const k = smoothstep(0, 0.35, t);
      p[HO + 1] += -0.47 * k;
      SX(p, B.lThigh, -0.05 * k);
      SX(p, B.rThigh, -0.05 * k);
      SZ(p, B.lThigh, 0.12 * k);
      SZ(p, B.rThigh, -0.12 * k);
      SX(p, B.lShin, 1.58 * k);
      SX(p, B.rShin, 1.58 * k);
      SX(p, B.lFoot, 0.6 * k);
      SX(p, B.rFoot, 0.6 * k);
      SX(p, B.spine, -0.38 * k);
      SX(p, B.chest, -0.15 * k);
      SX(p, B.neck, -0.35 * k);
      S(p, B.lUpperArm, -0.5, 0, 1.75 * k + Math.sin(t * 3) * 0.08);
      S(p, B.rUpperArm, -0.5, 0, -1.75 * k - Math.sin(t * 3) * 0.08);
      SX(p, B.lForeArm, -0.35);
      SX(p, B.rForeArm, -0.35);
      break;
    }
    case 2: {
      // Airplane.
      SZ(p, B.lUpperArm, 1.5);
      SZ(p, B.rUpperArm, -1.5);
      SX(p, B.lForeArm, -0.05);
      SX(p, B.rForeArm, -0.05);
      SZ(p, B.hips, Math.sin(t * 2.2) * 0.22);
      SZ(p, B.spine, Math.sin(t * 2.2) * 0.12);
      SX(p, B.spine, 0.1);
      break;
    }
    case 3: {
      // Jumping fist pump.
      const j = Math.max(0, Math.sin(t * 5.5));
      p[HO + 1] += j * 0.28 - 0.05;
      SX(p, B.rUpperArm, -2.85);
      SZ(p, B.rUpperArm, -0.2);
      SX(p, B.rForeArm, -0.7 + Math.sin(t * 11) * 0.3);
      S(p, B.lUpperArm, -0.4, 0, 0.5);
      SX(p, B.lForeArm, -1.2);
      SX(p, B.lThigh, -0.4 * j);
      SX(p, B.rThigh, -0.4 * j);
      SX(p, B.lShin, 0.8 * j);
      SX(p, B.rShin, 0.8 * j);
      SX(p, B.neck, -0.25);
      break;
    }
    case 4: {
      // Pointing to the sky.
      SX(p, B.lUpperArm, -2.95);
      SX(p, B.rUpperArm, -2.95);
      SZ(p, B.lUpperArm, 0.25);
      SZ(p, B.rUpperArm, -0.25);
      SX(p, B.neck, -0.5);
      SX(p, B.spine, -0.1);
      break;
    }
    default: {
      // Teammates joining: arms up, small hops.
      const j = Math.max(0, Math.sin(t * 6 + 1));
      p[HO + 1] += j * 0.12;
      SX(p, B.lUpperArm, -2.2 + Math.sin(t * 8) * 0.2);
      SX(p, B.rUpperArm, -2.2 - Math.sin(t * 8) * 0.2);
      SZ(p, B.lUpperArm, 0.4);
      SZ(p, B.rUpperArm, -0.4);
      SX(p, B.lForeArm, -0.6);
      SX(p, B.rForeArm, -0.6);
    }
  }
}

function dejectedClip(p: Pose, t: number, type: number): void {
  if (type === 0) {
    S(p, B.lUpperArm, -2.3, 0.2, 1.05);
    S(p, B.rUpperArm, -2.3, -0.2, -1.05);
    SX(p, B.lForeArm, -2.15);
    SX(p, B.rForeArm, -2.15);
    SX(p, B.neck, 0.2 + Math.sin(t) * 0.05);
    SX(p, B.spine, 0.08);
  } else {
    S(p, B.lUpperArm, 0.25, 0.4, 0.6);
    S(p, B.rUpperArm, 0.25, -0.4, -0.6);
    SX(p, B.lForeArm, -1.5);
    SX(p, B.rForeArm, -1.5);
    SX(p, B.neck, 0.45);
    SX(p, B.spine, 0.15);
  }
}

function skillClip(p: Pose, skill: string, t: number): void {
  switch (skill) {
    case 'stepover': {
      SX(p, B.rThigh, kf(t, [[0, 0], [0.12, -0.55], [0.28, -0.4], [0.4, 0], [0.62, 0]]));
      SZ(p, B.rThigh, kf(t, [[0, 0], [0.12, 0.45], [0.28, -0.45], [0.4, -0.1], [0.62, 0]]));
      SX(p, B.rShin, kf(t, [[0, 0.1], [0.12, 0.9], [0.28, 0.7], [0.4, 0.2], [0.62, 0.1]]));
      SZ(p, B.hips, kf(t, [[0, 0], [0.2, 0.18], [0.38, -0.3], [0.62, 0]]));
      SZ(p, B.spine, kf(t, [[0, 0], [0.2, 0.12], [0.38, -0.2], [0.62, 0]]));
      S(p, B.lUpperArm, -0.2, 0, 0.6);
      S(p, B.rUpperArm, -0.2, 0, -0.6);
      p[HO + 1] += -0.06;
      break;
    }
    case 'feint': {
      SZ(p, B.hips, kf(t, [[0, 0], [0.18, 0.32], [0.34, -0.25], [0.5, 0]]));
      SY(p, B.chest, kf(t, [[0, 0], [0.18, 0.4], [0.34, -0.3], [0.5, 0]]));
      SX(p, B.lThigh, -0.3);
      SX(p, B.lShin, 0.5);
      SX(p, B.rThigh, -0.3);
      SX(p, B.rShin, 0.5);
      S(p, B.lUpperArm, -0.2, 0, kf(t, [[0, 0.3], [0.18, 0.9], [0.5, 0.3]]));
      S(p, B.rUpperArm, -0.2, 0, kf(t, [[0, -0.3], [0.34, -0.9], [0.5, -0.3]]));
      p[HO + 1] += -0.08;
      break;
    }
    case 'dragback': {
      SX(p, B.rThigh, kf(t, [[0, 0], [0.1, -0.55], [0.35, 0.15], [0.5, 0], [0.7, 0]]));
      SX(p, B.rShin, kf(t, [[0, 0.1], [0.1, 0.55], [0.35, 0.7], [0.7, 0.1]]));
      SX(p, B.rFoot, kf(t, [[0, 0], [0.1, -0.3], [0.35, 0.2], [0.7, 0]]));
      SX(p, B.spine, kf(t, [[0, 0], [0.2, -0.1], [0.45, 0.2], [0.7, 0]]));
      SY(p, B.hips, kf(t, [[0.35, 0], [0.55, 1.2], [0.7, 0]]));
      S(p, B.lUpperArm, -0.2, 0, 0.5);
      break;
    }
    case 'roulette': {
      const spin = wrapAngle(smoothstep(0.05, 0.75, t) * Math.PI * 2);
      SY(p, B.hips, spin);
      SX(p, B.lThigh, -0.3 * bump(t, 0.1, 0.4));
      SX(p, B.rThigh, -0.3 * bump(t, 0.35, 0.7));
      SX(p, B.lShin, 0.6 * bump(t, 0.1, 0.4));
      SX(p, B.rShin, 0.6 * bump(t, 0.35, 0.7));
      S(p, B.lUpperArm, -0.3, 0, 0.7);
      S(p, B.rUpperArm, -0.3, 0, -0.7);
      p[HO + 1] += -0.05;
      break;
    }
    case 'flick': {
      SX(p, B.rThigh, kf(t, [[0, 0], [0.15, -0.3], [0.28, 0.45], [0.45, 0.1], [0.7, 0]]));
      SX(p, B.rShin, kf(t, [[0, 0.1], [0.15, 0.4], [0.28, 1.9], [0.45, 0.6], [0.7, 0.1]]));
      SX(p, B.spine, kf(t, [[0, 0], [0.28, 0.35], [0.7, 0.05]]));
      S(p, B.lUpperArm, -0.5, 0, 0.6);
      S(p, B.rUpperArm, 0.3, 0, -0.6);
      break;
    }
  }
}

function trapClip(p: Pose, t: number): void {
  const k = bump(t, 0, 0.35);
  SX(p, B.spine, -0.32 * k);
  SX(p, B.chest, -0.18 * k);
  SX(p, B.neck, 0.25 * k);
  S(p, B.lUpperArm, -0.2, 0, 0.75 * k);
  S(p, B.rUpperArm, -0.2, 0, -0.75 * k);
  SX(p, B.lThigh, -0.2 * k);
  SX(p, B.lShin, 0.35 * k);
}

function refereeClip(p: Pose, t: number, kind: 'card' | 'point' | 'whistle'): void {
  if (kind === 'card') {
    const up = smoothstep(0, 0.3, t) * (1 - smoothstep(1.8, 2.2, t));
    SX(p, B.rUpperArm, -2.95 * up);
    SZ(p, B.rUpperArm, -0.1 * up);
    SX(p, B.rForeArm, -0.05);
  } else if (kind === 'point') {
    const up = smoothstep(0, 0.3, t) * (1 - smoothstep(1.8, 2.2, t));
    SX(p, B.rUpperArm, -1.5 * up);
    SZ(p, B.rUpperArm, -0.5 * up);
  }
}

// ------------------------------------------------------------------ animator

const _euler = new Euler();

export interface AnimOptions {
  isGK: boolean;
  leftFooted: boolean;
  /** 0..1 how "ready" a keeper stands (ball close). */
  gkReady: number;
  /** World position of something to look at (ball). */
  lookX: number;
  lookZ: number;
  official?: 'card' | 'point' | 'whistle' | null;
  officialTime?: number;
}

/** Procedural animation: base locomotion + action layer + additive look/lean, blended smoothly. */
export class Animator {
  private readonly base = new Float32Array(POSE_LEN);
  private readonly act = new Float32Array(POSE_LEN);
  private readonly tmp = new Float32Array(POSE_LEN);
  private readonly last = new Float32Array(POSE_LEN);
  readonly out = new Float32Array(POSE_LEN);
  private phase = Math.random();
  private speedSm = 0;
  private fwdSm = 1;
  private sideSm = 0;
  private lean = 0;
  private prevHeading = 0;
  private actionW = 0;
  private fadeOut = 0;
  private curAction = 'none';
  private time = Math.random() * 10;
  private jockeySm = 0;
  private gkSm = 0;
  private holdSm = 0;
  private dribbleSm = 0;
  private headYaw = 0;
  private touchT = 10;

  reset(): void {
    this.actionW = 0;
    this.fadeOut = 0;
    this.curAction = 'none';
  }

  update(pose: PlayerPose, dt: number, opts: AnimOptions): Float32Array {
    this.time += dt;
    const speed = Math.hypot(pose.vx, pose.vz);
    const k = 1 - Math.exp(-dt * 10);
    this.speedSm += (speed - this.speedSm) * k;
    const fh = pose.heading;
    const fx = Math.sin(fh);
    const fz = Math.cos(fh);
    if (speed > 0.3) {
      const f = (pose.vx * fx + pose.vz * fz) / speed;
      // right = (-fz... ) for heading forward (fx, fz), right = (-fz, fx)?  right = cross(fwd, up) = (-fz, 0, fx)
      const s = (pose.vx * -fz + pose.vz * fx) / speed;
      this.fwdSm += (f - this.fwdSm) * k;
      this.sideSm += (s - this.sideSm) * k;
    } else {
      this.fwdSm += (1 - this.fwdSm) * k;
      this.sideSm += (0 - this.sideSm) * k;
    }
    // Locomotion phase.
    const sp = this.speedSm;
    const cadence = sp < 0.15 ? 0 : sp < 2.2 ? 0.55 + sp * 0.2 : 1.0 + (sp - 2.2) * 0.078;
    this.phase = (this.phase + cadence * dt) % 1;
    // Turning lean.
    let dh = fh - this.prevHeading;
    if (dh > Math.PI) dh -= Math.PI * 2;
    if (dh < -Math.PI) dh += Math.PI * 2;
    this.prevHeading = fh;
    const yawRate = dt > 0 ? dh / dt : 0;
    const targetLean = clamp(-yawRate * sp * 0.018, -0.35, 0.35);
    this.lean += (targetLean - this.lean) * (1 - Math.exp(-dt * 6));

    this.jockeySm += ((pose.jockey ? 1 : 0) - this.jockeySm) * (1 - Math.exp(-dt * 8));
    this.gkSm += (opts.gkReady - this.gkSm) * (1 - Math.exp(-dt * 5));
    this.holdSm += ((pose.holding && pose.action !== 'dive' ? 1 : 0) - this.holdSm) * (1 - Math.exp(-dt * 10));
    this.dribbleSm += ((pose.hasBall ? 1 : 0) - this.dribbleSm) * (1 - Math.exp(-dt * 6));

    // ---- base layer
    const idleW = 1 - smoothstep(0.15, 0.9, sp);
    locomotionPose(this.base, this.phase, sp, this.fwdSm, this.sideSm, this.dribbleSm, this.time);
    if (idleW > 0.001) {
      idlePose(this.tmp, this.time, this.gkSm, this.jockeySm);
      blend(this.base, this.tmp, idleW, this.base);
    } else if (this.jockeySm > 0.01) {
      // Jockey while moving: crouched stance.
      A(this.base, B.spine, 0.15 * this.jockeySm);
      this.base[HO + 1] += -0.06 * this.jockeySm;
      A(this.base, B.lShin, 0.25 * this.jockeySm);
      A(this.base, B.rShin, 0.25 * this.jockeySm);
    }
    if (this.holdSm > 0.01) {
      this.tmp.set(this.base);
      holdLayer(this.tmp);
      blend(this.base, this.tmp, this.holdSm, this.base);
    }
    // Dribble touch flick.
    if (pose.hasBall && pose.lastTouch < 0.25 && pose.lastTouch >= 0 && sp > 1) this.touchT = pose.lastTouch;
    else this.touchT += dt;
    if (this.touchT < 0.24) {
      const b = bump(this.touchT, 0, 0.24);
      const thigh = opts.leftFooted ? B.lThigh : B.rThigh;
      const shin = opts.leftFooted ? B.lShin : B.rShin;
      A(this.base, thigh, -0.35 * b);
      A(this.base, shin, -0.25 * b);
    }

    // ---- action layer
    const action = pose.action;
    let key: string = action;
    if (action === 'kick' && pose.kickKind) key = `kick:${pose.kickKind}`;
    if (action === 'skill' && pose.skill) key = `skill:${pose.skill}`;
    const has = this.evalAction(pose, opts);
    if (has) {
      if (key !== this.curAction) {
        this.curAction = key;
        this.actionW = action === 'dive' || action === 'fall' ? 0.35 : 0;
      }
      const fadeIn = action === 'celebrate' || action === 'dejected' ? 4 : 14;
      this.actionW = Math.min(1, this.actionW + dt * fadeIn);
      this.last.set(this.act);
      this.fadeOut = 1;
      blend(this.base, this.act, this.actionW, this.out);
    } else {
      this.curAction = 'none';
      if (this.fadeOut > 0) {
        this.fadeOut = Math.max(0, this.fadeOut - dt * 6);
        const w = this.fadeOut * this.actionW;
        blend(this.base, this.last, w, this.out);
        if (this.fadeOut <= 0) this.actionW = 0;
      } else {
        this.out.set(this.base);
      }
    }

    // ---- additive: look at the ball, lean into turns
    const lookYaw = Math.atan2(opts.lookX - pose.x, opts.lookZ - pose.z);
    let rel = lookYaw - fh;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const canLook = action === 'none' || action === 'hold' || action === 'catch';
    const want = canLook ? clamp(rel, -1.1, 1.1) : 0;
    this.headYaw += (want - this.headYaw) * (1 - Math.exp(-dt * 6));
    A(this.out, B.neck, 0, this.headYaw * 0.45, 0);
    A(this.out, B.head, 0, this.headYaw * 0.45, 0);
    A(this.out, B.chest, 0, this.headYaw * 0.15, 0);
    if (action === 'none') A(this.out, B.hips, 0, 0, this.lean);
    return this.out;
  }

  /** Writes the action pose into this.act. Returns false when no action is active. */
  private evalAction(pose: PlayerPose, opts: AnimOptions): boolean {
    const a = pose.action;
    const t = pose.actionTime;
    if (opts.official) {
      this.act.set(this.base);
      refereeClip(this.act, opts.officialTime ?? 0, opts.official);
      return true;
    }
    if (a === 'none' || a === 'hold') return false;
    const right = !opts.leftFooted;
    const mirrorIt = (fn: (p: Pose) => void, useRight: boolean) => {
      if (useRight) {
        this.act.set(this.base);
        fn(this.act);
      } else {
        mirrorPose(this.base, this.tmp);
        fn(this.tmp);
        mirrorPose(this.tmp, this.act);
      }
    };
    switch (a) {
      case 'kick': {
        const kind = pose.kickKind ?? 'pass';
        if (kind === 'header') {
          this.act.set(this.base);
          jumpClip(this.act, t + 0.22, true, pose.actionParam > 0);
          return true;
        }
        mirrorIt((p) => kickClip(p, kind, t), right);
        return true;
      }
      case 'tackle':
        mirrorIt((p) => tackleClip(p, t), right);
        return true;
      case 'slide':
        mirrorIt((p) => slideClip(p, t), right);
        return true;
      case 'fall':
        this.act.set(this.base);
        fallClip(this.act, t);
        return true;
      case 'dive': {
        const side = pose.diveSide || 1;
        mirrorIt((p) => diveClip(p, t, pose.diveHeight, pose.holding), side > 0);
        return true;
      }
      case 'catch':
        this.act.set(this.base);
        catchClip(this.act, t);
        return true;
      case 'jump':
        this.act.set(this.base);
        jumpClip(this.act, t, true, pose.actionParam > 0);
        return true;
      case 'celebrate':
        this.act.set(this.base);
        celebrateClip(this.act, t, Math.round(pose.actionParam));
        return true;
      case 'dejected':
        this.act.set(this.base);
        dejectedClip(this.act, t, Math.round(pose.actionParam));
        return true;
      case 'skill':
        mirrorIt((p) => skillClip(p, pose.skill ?? 'stepover', t), right);
        return true;
      case 'trap':
        this.act.set(this.base);
        trapClip(this.act, t);
        return true;
      default:
        return false;
    }
  }
}

function blend(a: Pose, b: Pose, w: number, out: Pose): void {
  if (w <= 0) {
    if (out !== a) out.set(a);
    return;
  }
  if (w >= 1) {
    if (out !== b) out.set(b);
    return;
  }
  for (let i = 0; i < POSE_LEN; i++) out[i] = a[i] + (b[i] - a[i]) * w;
}

/** Apply a pose to bones (quaternions + hips offset). */
export function applyPose(pose: Float32Array, bones: Bone[]): void {
  for (let i = 0; i < NB; i++) {
    _euler.set(pose[i * 3], pose[i * 3 + 1], pose[i * 3 + 2], 'XYZ');
    bones[i].quaternion.setFromEuler(_euler);
  }
  const hips = bones[B.hips];
  const o = OFFSETS[B.hips];
  hips.position.set(o[0] + pose[HO], o[1] + pose[HO + 1], o[2] + pose[HO + 2]);
}
