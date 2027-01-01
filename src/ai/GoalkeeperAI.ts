import { Vector3 } from 'three';
import { clamp, segmentSegmentDist, smoothstep } from '../core/math';
import { BALL_RADIUS, PITCH } from '../sim/constants';
import type { SimPlayer } from '../sim/Player';
import { openness, pressureOn, timeToReach } from './Evaluate';
import { getAI } from './PlayerState';

const _t = new Vector3();
const _f = new Vector3();
const _h = new Vector3();
const _l = new Vector3();

export interface ShotPrediction {
  /** Point where the ball crosses the keeper's depth plane. */
  point: Vector3;
  time: number;
  /** Crossing of the goal line. */
  lineZ: number;
  lineY: number;
  onTarget: boolean;
}

const _pred: ShotPrediction = { point: new Vector3(), time: 0, lineZ: 0, lineY: 0, onTarget: false };

/** Uses the shared ball prediction to see if the ball is heading into `gk`'s goal. */
export function predictShot(gk: SimPlayer): ShotPrediction | null {
  const m = gk.team.match;
  const team = gk.team;
  const ball = m.ball;
  if (ball.owner || ball.heldBy || ball.frozen) return null;
  if (ball.vel.x * -team.dir < 3) return null;
  const pred = m.prediction;
  const gkDepth = Math.max(0.2, team.depthOf(gk.pos.x));
  let planeFound = false;
  for (let i = 1; i < pred.count; i++) {
    const s = pred.samples[i];
    const depth = team.depthOf(s.x);
    if (!planeFound && depth <= gkDepth) {
      _pred.point.set(s.x, s.y, s.z);
      _pred.time = s.t;
      planeFound = true;
    }
    if (depth <= 0) {
      _pred.lineZ = s.z;
      _pred.lineY = s.y;
      _pred.onTarget = Math.abs(s.z) < PITCH.goalHalfW + BALL_RADIUS && s.y < PITCH.goalHeight + BALL_RADIUS;
      if (!planeFound) {
        _pred.point.set(s.x, s.y, s.z);
        _pred.time = s.t;
      }
      return _pred.time < 2.2 ? _pred : null;
    }
    if (s.t > 2.2) break;
  }
  return null;
}

export function updateGoalkeeper(gk: SimPlayer, dt: number): void {
  const m = gk.team.match;
  const ball = m.ball;
  const team = gk.team;
  const ai = getAI(gk);
  if (gk.isBlockingAction()) return;
  gk.jockey = false;
  gk.faceTarget = gk.faceTargetStore.copy(ball.pos);

  if (ball.heldBy === gk) {
    distribute(gk, dt);
    return;
  }
  if (ball.owner === gk) {
    withBallAtFeet(gk, dt);
    return;
  }

  // Shot reaction.
  const shot = predictShot(gk);
  if (shot && shot.onTarget && (ball.shotBy || ball.speed > 11)) {
    if (ai.shotSeen < 0) ai.shotSeen = m.time;
    const reaction = team.params.gkReaction * (1.2 - gk.gk / 260);
    if (m.time - ai.shotSeen < reaction) {
      gk.stop();
      return;
    }
    const lateral = shot.point.z - gk.pos.z;
    if (Math.abs(lateral) < 0.75 && shot.point.y < 2.0) {
      // Step across and make a standing save.
      _t.set(gk.pos.x, 0, shot.point.z);
      gk.moveTo(_t, 1, 0.02);
      ai.gkState = 'react';
    } else if (gk.canAct()) {
      m.startDive(gk, shot.point, shot.time);
      ai.gkState = 'dive';
    }
    return;
  }
  ai.shotSeen = -1;

  // Claim balls into the box.
  const depthBall = team.depthOf(ball.pos.x);
  if (!ball.owner && team.tac.chaser === gk && depthBall < PITCH.boxDepth + 3 && Math.abs(ball.pos.z) < PITCH.boxHalfW + 2) {
    const ip = getAI(gk).intercept;
    gk.moveTo(ip, 1, 0.05);
    ai.gkState = 'rush';
    return;
  }

  // 1v1: an attacker through on goal inside the box -> come out to narrow the angle.
  const carrier = ball.owner && ball.owner.team !== team ? ball.owner : null;
  if (carrier && team.depthOf(carrier.pos.x) < PITCH.boxDepth + 2) {
    const dGoal = Math.hypot(carrier.pos.x - team.ownGoalX, carrier.pos.z);
    const out = clamp(dGoal * 0.35, 1, 6);
    _l.set(carrier.pos.x - team.ownGoalX, 0, carrier.pos.z).normalize();
    _t.set(team.ownGoalX + _l.x * out, 0, _l.z * out);
    gk.moveTo(_t, 0.95, 0.15);
    // Smother if very close.
    if (Math.hypot(carrier.pos.x - gk.pos.x, carrier.pos.z - gk.pos.z) < 1.6 && gk.canAct() && gk.tackleCooldown <= 0 && m.rng.chance(0.08)) {
      m.startDive(gk, _f.set(ball.pos.x, 0.25, ball.pos.z), 0.25);
    }
    ai.gkState = 'position';
    return;
  }

  positionKeeper(gk);
}

function positionKeeper(gk: SimPlayer): void {
  const team = gk.team;
  const m = team.match;
  const ball = m.ball;
  const ai = getAI(gk);
  ai.gkState = 'position';
  const bd = team.depthOf(ball.pos.x);
  let off = clamp(bd * 0.085, 0.6, 4.2);
  if (team.tac.phase === 'attack' && bd > 55) off = clamp((bd - 50) * 0.22 + 6, 6, 15);
  _l.set(ball.pos.x - team.ownGoalX, 0, ball.pos.z);
  const l = _l.length();
  if (l > 0.01) _l.multiplyScalar(1 / l);
  else _l.set(team.dir, 0, 0);
  _t.set(team.ownGoalX + _l.x * off, 0, _l.z * off);
  if (off < 7) _t.z = clamp(_t.z, -PITCH.goalHalfW + 0.35, PITCH.goalHalfW - 0.35);
  // Stay slightly off the line.
  if (team.depthOf(_t.x) < 0.5) _t.x = team.ownGoalX + team.dir * 0.5;
  const d = Math.hypot(_t.x - gk.pos.x, _t.z - gk.pos.z);
  gk.moveTo(_t, d > 5 ? 0.85 : 0.5, 0.2);
}

function distribute(gk: SimPlayer, dt: number): void {
  const team = gk.team;
  const m = team.match;
  const ai = getAI(gk);
  ai.gkState = 'hold';
  ai.holdTimer += dt;
  // Walk to the edge of the six yard box.
  _t.set(team.ownGoalX + team.dir * 8, 0, clamp(gk.pos.z, -6, 6));
  gk.moveTo(_t, 0.4, 0.5);
  gk.faceTarget = gk.faceTargetStore.set(team.ownGoalX + team.dir * 60, 0, 0);
  if (gk.human || ai.holdTimer < 1.4 + (m.rng.next() * 0.4) || !gk.canAct()) return;
  // Opponents must be out of the box before we distribute quickly.
  let target: SimPlayer | null = null;
  let best = -Infinity;
  for (const t of team.players) {
    if (t === gk) continue;
    const d = Math.hypot(t.pos.x - gk.pos.x, t.pos.z - gk.pos.z);
    if (d < 10 || d > 34) continue;
    const open = openness(team, t.pos.x, t.pos.z);
    const sc = open - d * 0.08;
    if (open > 6 && sc > best) {
      best = sc;
      target = t;
    }
  }
  ai.holdTimer = 0;
  if (target && (team.tactics.style === 'possession' || m.rng.chance(0.6))) {
    const tgt = target.pos.clone().addScaledVector(target.vel, 0.3);
    m.requestKick(gk, { kind: 'gkthrow', target: tgt, receiver: target, power: 0.5, curve: 0 });
    return;
  }
  // Punt to the most advanced teammate.
  let fwd: SimPlayer | null = null;
  let fd = -Infinity;
  for (const t of team.players) {
    if (t === gk) continue;
    const d = team.depthOf(t.pos.x);
    if (d > fd) {
      fd = d;
      fwd = t;
    }
  }
  const tgt = fwd ? fwd.pos.clone() : new Vector3(0, 0, 0);
  tgt.x = team.ownGoalX + team.dir * clamp(team.depthOf(tgt.x), 40, 68);
  m.requestKick(gk, { kind: 'gkpunt', target: tgt, receiver: fwd, power: 0.9, curve: 0 });
}

function withBallAtFeet(gk: SimPlayer, dt: number): void {
  const team = gk.team;
  const m = team.match;
  const ai = getAI(gk);
  ai.decide -= dt;
  gk.stop();
  if (ai.decide > 0 || !gk.canAct()) return;
  ai.decide = 0.35;
  const pressure = pressureOn(gk, 6);
  let target: SimPlayer | null = null;
  let best = -Infinity;
  for (const t of team.players) {
    if (t === gk) continue;
    const d = Math.hypot(t.pos.x - gk.pos.x, t.pos.z - gk.pos.z);
    if (d < 8 || d > 38) continue;
    const sc = openness(team, t.pos.x, t.pos.z) - d * 0.05;
    if (sc > best) {
      best = sc;
      target = t;
    }
  }
  if (target && best > 3.5 && pressure < 1.2) {
    m.requestKick(gk, { kind: 'pass', target: target.pos.clone(), receiver: target, power: 0.5, curve: 0 });
  } else {
    const tgt = new Vector3(team.ownGoalX + team.dir * 55, 0, clamp(gk.pos.z * 2 + m.rng.range(-12, 12), -28, 28));
    m.requestKick(gk, { kind: 'clear', target: tgt, receiver: null, power: 0.9, curve: 0 });
  }
}

/**
 * Save detection: checks whether the ball's path this step passes through the keeper's
 * body / hands. Returns true if the ball was saved (caught / parried / tipped).
 */
export function checkKeeperSave(gk: SimPlayer): boolean {
  const team = gk.team;
  const m = team.match;
  const ball = m.ball;
  if (!gk.onPitch || ball.owner || ball.heldBy || ball.frozen) return false;
  if (ball.lastTouch?.player === gk && ball.sinceKick < 0.35) return false;
  if (ball.vel.x * -team.dir < 2 || ball.speed < 5) return false;
  const inBoxArea = team.depthOf(gk.pos.x) < PITCH.boxDepth + 1 && Math.abs(gk.pos.z) < PITCH.boxHalfW + 1;
  let radius: number;
  if (gk.action === 'dive' && gk.dive) {
    const d = gk.dive;
    const prog = smoothstep(0, 0.34, gk.actionTime);
    const reach = 0.35 + prog * 1.1;
    const hy = 1.9 + (clamp(d.height, 0.15, 2.5) - 1.9) * prog;
    _f.set(gk.pos.x, 0.25, gk.pos.z);
    _h.set(gk.pos.x + d.dir.x * reach, hy, gk.pos.z + d.dir.z * reach);
    radius = 0.3;
  } else {
    if (gk.action === 'fall' || gk.action === 'slide') return false;
    _f.set(gk.pos.x, 0.05, gk.pos.z);
    _h.set(gk.pos.x, 2.15 + gk.jumpY, gk.pos.z);
    radius = 0.4;
  }
  const dist = segmentSegmentDist(ball.prevPos, ball.pos, _f, _h);
  if (dist > radius + BALL_RADIUS) return false;
  resolveSave(gk, inBoxArea);
  return true;
}

function resolveSave(gk: SimPlayer, handsAllowed: boolean): void {
  const team = gk.team;
  const m = team.match;
  const ball = m.ball;
  const speed = ball.speed;
  const skill = (gk.gk / 100) * team.params.gkReach;
  const strain = gk.dive ? clamp(gk.dive.reach / 3.4, 0, 1) : 0;
  const saveChance = clamp(0.34 + skill * 0.52 - strain * 0.26 - Math.max(0, speed - 18) / 34, 0.14, 0.93);
  if (!m.rng.chance(saveChance)) {
    // Fingertips: slight deflection but the ball carries on.
    ball.vel.multiplyScalar(0.82);
    ball.vel.z += (m.rng.next() - 0.5) * 2;
    ball.vel.y += m.rng.next() * 1.2;
    ball.setVelocity(ball.vel, false);
    m.registerTouch(gk, 'deflect', false);
    return;
  }
  const catchChance = clamp(0.2 + skill * 0.55 - Math.max(0, speed - 15) / 20 - strain * 0.35, 0.03, 0.9);
  gk.stats.saves++;
  m.stats[team.side].saves++;
  if (handsAllowed && m.rng.chance(catchChance)) {
    m.keeperCatch(gk);
    m.events.emit('save', { keeper: gk, type: 'catch' });
    return;
  }
  // Parry / tip away.
  const out = team.dir; // towards the field
  const high = ball.pos.y > 1.95;
  const v = ball.vel;
  if (high && m.rng.chance(0.6)) {
    // Tipped over the bar.
    v.set(v.x * 0.25, 4 + m.rng.next() * 2, v.z * 0.4);
  } else {
    const sideSign = Math.sign(ball.pos.z - gk.pos.z) || (m.rng.chance(0.5) ? 1 : -1);
    const k = 0.25 + m.rng.next() * 0.25;
    v.set(Math.abs(v.x) * k * out, Math.abs(v.y) * 0.3 + m.rng.next() * 2.5, v.z * 0.3 + sideSign * (2 + m.rng.next() * 5));
  }
  ball.kick(v.clone(), ball.spin.clone().multiplyScalar(0.3));
  ball.shotBy = null;
  m.registerTouch(gk, 'save', false);
  m.events.emit('save', { keeper: gk, type: 'parry' });
}

/** Human keeper dive helper (penalties / training): dive towards a lateral direction. */
export function humanDive(gk: SimPlayer, lateral: number, high: boolean): void {
  const m = gk.team.match;
  const team = gk.team;
  const reach = Math.abs(lateral) > 0.3 ? 3 : 0.4;
  const z = gk.pos.z + Math.sign(lateral) * reach;
  _t.set(team.ownGoalX + team.dir * 0.4, high ? 1.8 : 0.5, z);
  m.startDive(gk, _t, 0.45);
}

export function keeperTimeToBall(gk: SimPlayer): number {
  const b = gk.team.match.ball;
  return timeToReach(gk, b.pos.x, b.pos.z);
}
