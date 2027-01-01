import { Vector3 } from 'three';
import { clamp, clamp01 } from '../core/math';
import { PITCH } from '../sim/constants';
import type { SimPlayer } from '../sim/Player';
import type { SimTeam } from '../sim/Team';
import { estimateXG } from '../sim/Kicks';

/**
 * Value (in "goal probability" units, xT-like) of having the ball at (x, z) for `team`.
 * Far from goal it grows slowly with depth; near goal it is driven by the open-play xG.
 */
export function positionValue(team: SimTeam, x: number, z: number): number {
  const depth = clamp01(team.depthOf(x) / PITCH.length);
  let v = 0.004 + 0.085 * Math.pow(depth, 2.2);
  if (depth > 0.6) v = Math.max(v, 0.55 * estimateXG(x, z, team.oppGoalX, 0, 0));
  return v;
}

/** Minimum distance from any opponent to point (x, z). */
export function openness(team: SimTeam, x: number, z: number): number {
  let best = 99;
  for (const o of team.opponent.players) {
    if (!o.onPitch) continue;
    const d = Math.hypot(o.pos.x - x, o.pos.z - z);
    if (d < best) best = d;
  }
  return best;
}

export function nearestOpponent(p: SimPlayer): { player: SimPlayer | null; dist: number } {
  let best: SimPlayer | null = null;
  let bd = 99;
  for (const o of p.team.opponent.players) {
    if (!o.onPitch) continue;
    const d = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
    if (d < bd) {
      bd = d;
      best = o;
    }
  }
  return { player: best, dist: bd };
}

export function pressureOn(p: SimPlayer, radius = 2.6): number {
  let n = 0;
  for (const o of p.team.opponent.players) {
    if (!o.onPitch) continue;
    const d = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
    if (d < radius) n += 1 - d / (radius * 1.5);
  }
  return n;
}

/**
 * Probability that a ground pass from `from` to `target` reaches its destination.
 * Models opponents' time to reach the ball path vs the ball's travel time.
 */
export function groundPassSafety(team: SimTeam, from: Vector3, target: Vector3, ballSpeed: number, anticipation = 0.8): number {
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.5) return 1;
  const ux = dx / len;
  const uz = dz / len;
  let safe = 1;
  const avgSpeed = Math.max(4, ballSpeed * 0.82);
  for (const o of team.opponent.players) {
    if (!o.onPitch) continue;
    const ox = o.pos.x - from.x;
    const oz = o.pos.z - from.z;
    let along = ox * ux + oz * uz;
    if (along < -1 || along > len + 2.5) continue;
    along = clamp(along, 0, len);
    const lat = Math.abs(-ox * uz + oz * ux);
    const reach = o.isGK ? 1.4 : 0.85;
    const tBall = along / avgSpeed;
    const oppSpeed = 6.2 + o.pac * 0.02;
    const tOpp = Math.max(0, lat - reach) / oppSpeed + 0.4 / Math.sqrt(Math.max(0.2, anticipation));
    const margin = tBall - tOpp;
    const risk = (1 / (1 + Math.exp(-margin * 4.5))) * 0.82;
    safe *= 1 - risk;
    if (safe < 0.02) return 0.02;
  }
  return safe;
}

/** Safety for a lofted pass: only opponents near the landing point matter. */
export function loftedPassSafety(team: SimTeam, receiver: SimPlayer | null, target: Vector3, flightTime: number): number {
  let recvTime = 0.3;
  if (receiver) {
    const d = Math.hypot(receiver.pos.x - target.x, receiver.pos.z - target.z);
    recvTime = d / (6 + receiver.pac * 0.02);
  }
  let safe = 1;
  for (const o of team.opponent.players) {
    if (!o.onPitch) continue;
    const d = Math.hypot(o.pos.x - target.x, o.pos.z - target.z);
    const reach = o.isGK ? 2.2 : 1.2;
    const tOpp = Math.max(0, d - reach) / (6 + o.pac * 0.02);
    const margin = Math.max(recvTime, 0) - tOpp - (o.isGK ? 0 : 0.15);
    if (tOpp > flightTime + 0.6) continue;
    const risk = 1 / (1 + Math.exp(-margin * 3));
    safe *= 1 - risk * 0.75;
  }
  // Lofted balls are harder to control.
  return safe * 0.85;
}

/** Time for a player to reach a point (simple kinematic estimate). */
export function timeToReach(p: SimPlayer, x: number, z: number): number {
  const d = Math.hypot(x - p.pos.x, z - p.pos.z);
  const vmax = 6.9 + p.pac * 0.024;
  const a = 6;
  // Current velocity component towards target.
  const vx = p.vel.x;
  const vz = p.vel.z;
  const toward = d > 0.01 ? (vx * (x - p.pos.x) + vz * (z - p.pos.z)) / d : 0;
  const v0 = clamp(toward, 0, vmax);
  const tAcc = (vmax - v0) / a;
  const dAcc = v0 * tAcc + 0.5 * a * tAcc * tAcc;
  let t: number;
  if (dAcc >= d) {
    t = (-v0 + Math.sqrt(v0 * v0 + 2 * a * d)) / a;
  } else {
    t = tAcc + (d - dAcc) / vmax;
  }
  return t + (p.action !== 'none' ? 0.3 : 0) + (p.stun > 0 ? p.stun : 0);
}

export function softmaxPick<T>(options: { item: T; score: number }[], temperature: number, rnd: number): T | null {
  if (options.length === 0) return null;
  const t = Math.max(0.01, temperature);
  let max = -Infinity;
  for (const o of options) if (o.score > max) max = o.score;
  let sum = 0;
  const w = options.map((o) => {
    const e = Math.exp((o.score - max) / t);
    sum += e;
    return e;
  });
  let r = rnd * sum;
  for (let i = 0; i < options.length; i++) {
    r -= w[i];
    if (r <= 0) return options[i].item;
  }
  return options[options.length - 1].item;
}
