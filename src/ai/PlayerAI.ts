import { Vector3 } from 'three';
import { clamp, pointSegmentDistXZ } from '../core/math';
import { BALL_RADIUS, PITCH } from '../sim/constants';
import { countBlockers, estimateXG } from '../sim/Kicks';
import type { SimPlayer } from '../sim/Player';
import type { KickKind } from '../sim/types';
import {
  groundPassSafety,
  loftedPassSafety,
  nearestOpponent,
  openness,
  positionValue,
  pressureOn,
  softmaxPick,
  timeToReach,
} from './Evaluate';
import { updateGoalkeeper } from './GoalkeeperAI';
import { getAI } from './PlayerState';

const _t = new Vector3();
const _d = new Vector3();
const _p = new Vector3();
const _q = new Vector3();

/** Main per-step AI for an outfield player (or delegates to the keeper AI). */
export function updatePlayerAI(p: SimPlayer, dt: number): void {
  if (!p.onPitch || p.human) return;
  const m = p.team.match;
  if (p.isGK) {
    updateGoalkeeper(p, dt);
    return;
  }
  if (p.isBlockingAction()) return;
  p.jockey = false;
  const ball = m.ball;
  const team = p.team;
  const tac = team.tac;
  p.faceTarget = p.faceTargetStore.copy(ball.pos);

  if (ball.owner === p) {
    carrierThink(p, dt);
    return;
  }
  if (ball.heldBy) {
    // Keeper has the ball: attackers retreat, teammates get open.
    const a = ball.heldBy.team === team ? getAI(p).support : tac.anchors[p.slot];
    if (a) p.moveTo(a, 0.5);
    return;
  }
  if (tryHeader(p)) return;

  if (!ball.owner && tac.chaser === p) {
    chase(p);
    return;
  }
  if (ball.pass && ball.pass.to === p && !ball.owner) {
    receive(p);
    return;
  }
  if (tac.phase === 'attack') {
    support(p);
  } else {
    defend(p);
  }
}

function tempoMul(p: SimPlayer): number {
  const t = p.team.tactics.tempo;
  return t === 'fast' ? 0.8 : t === 'slow' ? 1.25 : 1;
}

function carrierThink(p: SimPlayer, dt: number): void {
  const ai = getAI(p);
  const m = p.team.match;
  const params = p.team.params;
  ai.decide -= dt;
  if (p.action === 'kick' || p.action === 'tackle') return;
  const pressure = pressureOn(p);
  if (ai.decide > 0 && !(pressure > 1.2 && ai.decide > 0.14 && ai.plan !== 'shield')) {
    executePlan(p, dt, pressure);
    return;
  }
  ai.decide = params.reaction * m.rng.range(0.75, 1.25) * (pressure > 1 ? 0.7 : 1) * tempoMul(p);
  decide(p, pressure);
  executePlan(p, dt, pressure);
}

function executePlan(p: SimPlayer, dt: number, pressure: number): void {
  const ai = getAI(p);
  ai.planTime += dt;
  const team = p.team;
  if (ai.plan === 'shield') {
    const { player: o } = nearestOpponent(p);
    if (o) {
      _d.set(p.pos.x - o.pos.x, 0, p.pos.z - o.pos.z).normalize();
      _t.copy(p.pos).addScaledVector(_d, 3);
      _t.x = clamp(_t.x, -PITCH.halfL + 1, PITCH.halfL - 1);
      _t.z = clamp(_t.z, -PITCH.halfW + 1, PITCH.halfW - 1);
      p.moveTo(_t, 0.35);
      p.faceTarget = p.faceTargetStore.copy(_t);
    } else {
      p.stop();
    }
    return;
  }
  // Dribble towards target.
  const d = Math.hypot(ai.dribbleTarget.x - p.pos.x, ai.dribbleTarget.z - p.pos.z);
  if (d < 1.2) {
    // Reached: extend in the same direction towards goal.
    _d.set(team.oppGoalX - p.pos.x, 0, -p.pos.z * 0.3).normalize();
    ai.dribbleTarget.copy(p.pos).addScaledVector(_d, 5);
  }
  const space = pressure < 0.4;
  p.moveTo(ai.dribbleTarget, space && team.depthOf(p.pos.x) > 30 ? 0.95 : 0.7, 0.2);
  p.faceTarget = null;
  // Skill moves to beat a close defender.
  if (p.dri > 72 && pressure > 0.5 && p.canAct() && m_rng(p) < dt * (0.4 + team.params.ambition * 0.6) * ((p.dri - 60) / 40)) {
    const { player: o, dist } = nearestOpponent(p);
    if (o && dist < 3) {
      const m = team.match;
      _d.set(p.pos.x - o.pos.x, 0, p.pos.z - o.pos.z).normalize();
      // Side-step across the defender.
      _q.set(-_d.z, 0, _d.x);
      if (m.rng.chance(0.5)) _q.multiplyScalar(-1);
      const types = ['stepover', 'feint', 'roulette', 'dragback'] as const;
      m.requestSkill(p, types[m.rng.int(0, types.length - 1)], _q);
    }
  }
}

function m_rng(p: SimPlayer): number {
  return p.team.match.rng.next();
}

type Option = { item: () => void; score: number; label: string };

function decide(p: SimPlayer, pressure: number): void {
  const m = p.team.match;
  const ai = getAI(p);
  const team = p.team;
  const opp = team.opponent;
  const params = team.params;
  const ball = m.ball;
  const options: Option[] = [];
  const curValue = positionValue(team, p.pos.x, p.pos.z);
  // Cost of losing the ball here = the opponent's chance to score from this spot.
  const lossAt = (x: number, z: number) => 0.006 + positionValue(opp, x, z) * 0.9;
  const lossHere = lossAt(p.pos.x, p.pos.z);
  const oppAnt = opp.params.interceptSkill;
  const ambition = params.ambition;
  const myDepth = team.depthOf(p.pos.x);
  const tempo = team.tactics.tempo === 'fast' ? 1.3 : team.tactics.tempo === 'slow' ? 0.75 : 1;
  /** Reward for moving the ball towards goal (per metre). */
  const progress = (x: number) => Math.max(-6, team.depthOf(x) - myDepth) * 0.00055 * tempo * (0.8 + ambition * 0.4);

  // --- Shoot
  const gx = team.oppGoalX;
  const dGoal = Math.hypot(gx - p.pos.x, p.pos.z);
  if (dGoal < 35) {
    const blockers = countBlockers(p.pos, gx, opp.players);
    const gk = opp.goalkeeper;
    const off = gk ? Math.abs(gk.pos.x - gx) : 0;
    const xg = estimateXG(p.pos.x, p.pos.z, gx, blockers, off);
    let s = xg * (1.4 + p.sho / 260);
    if (dGoal > 24) s *= 0.55 + ambition * 0.55;
    if (dGoal < 16) s *= 1.25;
    // After a shot the ball is usually lost.
    s -= lossAt(gx - team.dir * 14, 0) * 0.3;
    options.push({ item: () => doShoot(p, dGoal, off), score: s, label: `shoot xg=${xg.toFixed(3)}` });
  }

  // --- Pass
  for (const t of team.players) {
    if (t === p || !t.onPitch) continue;
    if (t.isGK && (team.depthOf(p.pos.x) > 38 || pressure < 0.9)) continue;
    const lead = t.human ? 0.2 : 0.45;
    _t.set(t.pos.x + t.vel.x * lead, 0, t.pos.z + t.vel.z * lead);
    const d = Math.hypot(_t.x - ball.pos.x, _t.z - ball.pos.z);
    if (d < 4.5 || d > 52) continue;
    let kind: KickKind = 'pass';
    let safety = d <= 36 ? groundPassSafety(team, ball.pos, _t, 7 + d * 0.45, oppAnt) * (1 - d / 160) : 0;
    if ((safety < 0.45 && d > 16) || d > 36) {
      const ls = loftedPassSafety(team, t, _t, d / 17 + 0.4) * (d > 40 ? 0.55 : 0.62);
      if (ls > safety) {
        safety = ls;
        kind = 'lob';
      }
    }
    // Receiver under pressure is less valuable.
    const open = openness(team, _t.x, _t.z);
    const recvFactor = open < 1.5 ? 0.7 : open < 3 ? 0.9 : 1;
    const value = positionValue(team, _t.x, _t.z) * recvFactor + 0.004;
    let score = safety * (value + progress(_t.x) * (kind === 'lob' ? 0.4 : 1)) - (1 - safety) * lossAt(_t.x, _t.z);
    if (team.tactics.style === 'possession' && kind === 'pass') score += 0.0015;
    if (team.tactics.style === 'direct' && team.depthOf(_t.x) > team.depthOf(p.pos.x) + 10) score += 0.0015;
    const target = _t.clone();
    options.push({ item: () => doPass(p, t, target, kind), score, label: `${kind}->${t.data.number} s=${safety.toFixed(2)}` });

    // Through ball into space for runners.
    const tai = getAI(t);
    const runningForward = (t.vel.x * team.dir > 3.5 || tai.runTime > 0) && team.depthOf(t.pos.x) > 42;
    if (runningForward && !t.isGK) {
      if (tai.runTime > 0) _d.set(tai.runTarget.x - t.pos.x, 0, tai.runTarget.z - t.pos.z);
      else _d.set(t.vel.x, 0, t.vel.z);
      if (_d.lengthSq() < 0.01) continue;
      _d.normalize();
      const lead2 = 5 + t.speed * 0.55;
      _q.set(t.pos.x + _d.x * lead2, 0, t.pos.z + _d.z * lead2);
      _q.x = clamp(_q.x, -PITCH.halfL + 3, PITCH.halfL - 3);
      _q.z = clamp(_q.z, -PITCH.halfW + 1.5, PITCH.halfW - 1.5);
      const dd = Math.hypot(_q.x - ball.pos.x, _q.z - ball.pos.z);
      if (dd > 45 || dd < 8) continue;
      let lane = groundPassSafety(team, ball.pos, _q, 8 + dd * 0.45, oppAnt);
      const tr = timeToReach(t, _q.x, _q.z);
      let oppBest = 99;
      for (const o of opp.players) {
        if (!o.onPitch) continue;
        oppBest = Math.min(oppBest, timeToReach(o, _q.x, _q.z) - (o.isGK ? 0.25 : 0));
      }
      const race = 1 / (1 + Math.exp(-(oppBest - tr) * 3));
      let kindT: KickKind = 'through';
      if (lane < 0.45) {
        const ls = loftedPassSafety(team, t, _q, dd / 17);
        if (ls > lane) {
          lane = ls;
          kindT = 'lob';
        }
      }
      const safetyT = lane * race;
      const valueT = positionValue(team, _q.x, _q.z) + 0.004;
      const scoreT = safetyT * (valueT + progress(_q.x)) * (0.9 + ambition * 0.3) - (1 - safetyT) * lossAt(_q.x, _q.z);
      const tgt = _q.clone();
      options.push({ item: () => doPass(p, t, tgt, kindT), score: scoreT, label: `through->${t.data.number} s=${safetyT.toFixed(2)}` });
    }
  }

  // --- Cross
  if (team.depthOf(p.pos.x) > 72 && Math.abs(p.pos.z) > 12) {
    let best: SimPlayer | null = null;
    let bestOpen = 0;
    let inBox = 0;
    for (const t of team.players) {
      if (t === p || t.isGK) continue;
      if (team.depthOf(t.pos.x) > 86 && Math.abs(t.pos.z) < 13) {
        inBox++;
        const o = openness(team, t.pos.x, t.pos.z);
        if (o > bestOpen) {
          bestOpen = o;
          best = t;
        }
      }
    }
    if (inBox > 0) {
      const target = best ? best.pos.clone() : new Vector3(gx - team.dir * 9, 0, 0);
      target.x += team.dir * 1.2;
      const hp = clamp(0.25 + Math.min(bestOpen, 4) * 0.08 + Math.min(inBox, 3) * 0.05, 0.2, 0.7);
      const xgHeader = estimateXG(target.x, target.z, gx, 1, 0) * 0.55;
      const score = hp * xgHeader + 0.004 - (1 - hp) * lossAt(target.x, target.z) * 0.5;
      const curve = p.pos.z * team.dir > 0 ? 1 : -1;
      options.push({ item: () => doCross(p, best, target, curve), score, label: 'cross' });
    }
  }

  // --- Dribble
  const goalDirX = gx - p.pos.x;
  const goalDirZ = -p.pos.z * 0.4;
  const base = Math.atan2(goalDirZ, goalDirX);
  const angles = [0, 0.6, -0.6, 1.2, -1.2, 1.75, -1.75, Math.PI];
  for (const a of angles) {
    const ang = base + a;
    _d.set(Math.cos(ang), 0, Math.sin(ang));
    const len = 6;
    _t.copy(p.pos).addScaledVector(_d, len);
    if (Math.abs(_t.x) > PITCH.halfL - 1 || Math.abs(_t.z) > PITCH.halfW - 1) continue;
    let space = 8;
    for (const o of opp.players) {
      if (!o.onPitch) continue;
      const r = pointSegmentDistXZ(o.pos.x, o.pos.z, p.pos.x, p.pos.z, _t.x, _t.z);
      const eff = r.d + (r.t < 0.05 ? 1.2 : 0);
      if (eff < space) space = eff;
    }
    const keep = clamp((space - 0.6) / 4.5, 0.08, 0.96) * (0.72 + p.dri / 330);
    let score = keep * (positionValue(team, _t.x, _t.z) + 0.004 + progress(_t.x)) - (1 - keep) * lossAt(p.pos.x, p.pos.z);
    if (ai.plan === 'dribble') {
      const cur = Math.atan2(ai.dribbleTarget.z - p.pos.z, ai.dribbleTarget.x - p.pos.x);
      if (Math.abs(cur - ang) < 0.4) score += 0.0015;
    }
    const tgt = _t.clone();
    options.push({
      item: () => {
        ai.plan = 'dribble';
        ai.planTime = 0;
        ai.dribbleTarget.copy(tgt);
      },
      score,
      label: `dribble ${a.toFixed(1)} sp=${space.toFixed(1)}`,
    });
  }

  // --- Clear
  if (team.depthOf(p.pos.x) < 26 && pressure > 0.7) {
    options.push({ item: () => doClear(p), score: 0.004 - lossHere * 0.35, label: 'clear' });
  }
  // --- Shield / hold
  const holdKeep = clamp(1 - pressure * 0.45, 0.15, 0.95);
  options.push({
    item: () => {
      ai.plan = 'shield';
      ai.planTime = 0;
    },
    score: holdKeep * (curValue + 0.003) - (1 - holdKeep) * lossHere - 0.001,
    label: 'shield',
  });

  const temp = 0.0035 + params.decisionNoise * 0.028;
  const choice = softmaxPick(options, temp, m.rng.next());
  if (choice) {
    const label = options.find((o) => o.item === choice)?.label ?? '';
    ai.last = label;
    if (dGoal < 30) m.count(`decide30:${label.split(/[ -]/)[0]}`);
    choice();
  }
}

function doShoot(p: SimPlayer, dGoal: number, keeperOff: number): void {
  const m = p.team.match;
  const team = p.team;
  const gx = team.oppGoalX;
  const gk = team.opponent.goalkeeper;
  const gkz = gk ? gk.pos.z : 0;
  const side = gkz > 0.35 ? -1 : gkz < -0.35 ? 1 : m.rng.chance(0.5) ? -1 : 1;
  const z = side * (PITCH.goalHalfW - 0.45 - m.rng.next() * 0.7);
  const low = m.rng.chance(0.55);
  const y = low ? 0.22 + m.rng.next() * 0.45 : 0.9 + m.rng.next() * 1.05;
  let kind: KickKind = 'shot';
  let curve = 0;
  const target = new Vector3(gx + team.dir * 0.3, y, z);
  if (keeperOff > 7 && dGoal > 13 && dGoal < 30 && m.rng.chance(0.4)) {
    kind = 'chip';
    target.y = 1.5;
  } else if (p.sho > 68 && dGoal > 12 && dGoal < 27 && Math.abs(p.pos.z) > 4 && m.rng.chance(0.45)) {
    kind = 'finesse';
    // Curl into the far corner.
    const dx = gx - p.pos.x;
    const dz = -p.pos.z;
    const l = Math.hypot(dx, dz) || 1;
    const lateral = -(target.z) * (dx / l) + 0 * dz;
    curve = lateral > 0 ? 1 : -1;
    curve *= 0.7 + m.rng.next() * 0.3;
  }
  const power = kind === 'chip' ? 0.5 : clamp(0.55 + dGoal / 50 + m.rng.range(-0.08, 0.12), 0.5, 0.95);
  m.requestKick(p, { kind, target, receiver: null, power, curve });
}

function doPass(p: SimPlayer, to: SimPlayer, target: Vector3, kind: KickKind): void {
  const m = p.team.match;
  m.requestKick(p, { kind, target, receiver: to, power: 0.5, curve: 0 });
}

function doCross(p: SimPlayer, to: SimPlayer | null, target: Vector3, curve: number): void {
  const m = p.team.match;
  m.requestKick(p, { kind: 'cross', target, receiver: to, power: 0.55, curve });
}

function doClear(p: SimPlayer): void {
  const m = p.team.match;
  const team = p.team;
  const z = clamp(p.pos.z * 1.6 + m.rng.range(-10, 10), -PITCH.halfW + 2, PITCH.halfW - 2);
  const target = new Vector3(team.ownGoalX + team.dir * m.rng.range(48, 62), 0, z);
  m.requestKick(p, { kind: 'clear', target, receiver: null, power: 0.9, curve: 0 });
}

/** Move to the interception point of a loose ball / opponent pass. */
function chase(p: SimPlayer): void {
  const m = p.team.match;
  const ai = getAI(p);
  const ball = m.ball;
  const d = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
  if (d < 2.5 && ball.height < 1) {
    // Go straight to the ball, slightly behind it relative to goal to face forward.
    _t.copy(ball.pos).addScaledVector(_d.set(ball.vel.x, 0, ball.vel.z), 0.18);
    p.moveTo(_t, 1, 0.05);
  } else {
    p.moveTo(ai.intercept, 1, 0.2);
  }
}

/** Intended receiver: meet the ball on its path. */
function receive(p: SimPlayer): void {
  const m = p.team.match;
  const ball = m.ball;
  const pred = m.prediction;
  let found = false;
  for (let i = 0; i < pred.count; i++) {
    const s = pred.samples[i];
    if (s.y > 1.3) continue;
    const tr = timeToReach(p, s.x, s.z);
    if (tr <= s.t + 0.05) {
      _t.set(s.x, 0, s.z);
      found = true;
      break;
    }
  }
  if (!found && ball.pass) _t.copy(ball.pass.target);
  const d = Math.hypot(_t.x - p.pos.x, _t.z - p.pos.z);
  p.moveTo(_t, d > 4 ? 0.95 : 0.6, 0.15);
  p.faceTarget = p.faceTargetStore.copy(ball.pos);
}

function support(p: SimPlayer): void {
  const ai = getAI(p);
  const d = Math.hypot(ai.support.x - p.pos.x, ai.support.z - p.pos.z);
  const urgency = ai.runTime > 0 ? 1 : d > 12 ? 0.85 : d > 4 ? 0.6 : 0.35;
  p.moveTo(ai.support, urgency, 0.6);
}

function defend(p: SimPlayer): void {
  const team = p.team;
  const tac = team.tac;
  const m = team.match;
  const ball = m.ball;
  const carrier = ball.owner && ball.owner.team !== team ? ball.owner : null;
  if (carrier && tac.presser === p) {
    press(p, carrier);
    return;
  }
  if (carrier && tac.cover === p) {
    // Stand between the carrier and our goal, ~6 m goal side.
    _d.set(team.ownGoalX - carrier.pos.x, 0, -carrier.pos.z * 0.6).normalize();
    _t.copy(carrier.pos).addScaledVector(_d, 6.5);
    p.moveTo(_t, 0.8, 0.4);
    return;
  }
  const mark = tac.marks.get(p);
  const anchor = tac.anchors[p.slot];
  if (mark) {
    // Goal side of the mark, nudged towards the ball.
    _d.set(team.ownGoalX - mark.pos.x, 0, -mark.pos.z * 0.5).normalize();
    _t.copy(mark.pos).addScaledVector(_d, 1.7);
    _q.set(ball.pos.x - mark.pos.x, 0, ball.pos.z - mark.pos.z);
    const ql = _q.length();
    if (ql > 0.1) _t.addScaledVector(_q, 0.7 / ql);
    if (anchor) _t.lerp(anchor, 0.25);
    const d = Math.hypot(_t.x - p.pos.x, _t.z - p.pos.z);
    p.moveTo(_t, d > 6 ? 0.9 : 0.65, 0.3);
    return;
  }
  if (anchor) {
    const d = Math.hypot(anchor.x - p.pos.x, anchor.z - p.pos.z);
    p.moveTo(anchor, d > 12 ? 0.85 : 0.5, 0.6);
  }
}

function press(p: SimPlayer, carrier: SimPlayer): void {
  const team = p.team;
  const m = team.match;
  const ai = getAI(p);
  const params = team.params;
  const ball = m.ball;
  _d.set(team.ownGoalX - carrier.pos.x, 0, -carrier.pos.z * 0.35).normalize();
  _t.copy(carrier.pos).addScaledVector(_d, 1.45).addScaledVector(carrier.vel, 0.22);
  const d = Math.hypot(carrier.pos.x - p.pos.x, carrier.pos.z - p.pos.z);
  if (d > 5) {
    p.moveTo(_t, 0.7 + params.pressIntensity * 0.3, 0.2);
  } else {
    p.jockey = d < 3.5;
    p.faceTarget = p.faceTargetStore.copy(ball.pos);
    p.moveTo(_t, 0.7, 0.15);
  }
  ai.tackleTimer -= 1 / 60;
  if (ai.tackleTimer > 0 || !p.canAct() || p.tackleCooldown > 0) return;
  ai.tackleTimer = 0.2;
  p.footPoint(_p);
  const ballDist = Math.hypot(ball.pos.x - _p.x, ball.pos.z - _p.z);
  carrier.footPoint(_q);
  const exposed = Math.hypot(ball.pos.x - _q.x, ball.pos.z - _q.z) > 0.42;
  const skill = params.tackleSkill * (p.def / 80);
  if (d < 1.9 && ballDist < 1.35) {
    const chance = (0.2 + params.pressIntensity * 0.25 + (exposed ? 0.35 : 0)) * skill;
    if (m.rng.chance(chance)) m.requestTackle(p);
  } else if (d > 1.6 && d < 3.4 && carrier.speed > 5 && ball.height < 0.3) {
    // Slide when chasing a runner; avoid in our own box.
    const inOwnBox = team.depthOf(carrier.pos.x) < PITCH.boxDepth + 1 && Math.abs(carrier.pos.z) < PITCH.boxHalfW + 1;
    p.forward(_q);
    _p.set(ball.pos.x - p.pos.x, 0, ball.pos.z - p.pos.z).normalize();
    const aligned = _q.dot(_p) > 0.9;
    const rate = (inOwnBox ? 0.03 : 0.12) * params.pressIntensity * (p.def / 75);
    if (aligned && m.rng.chance(rate)) m.requestSlide(p);
  }
}

/** Attempt a header if a high ball is arriving at head height. */
function tryHeader(p: SimPlayer): boolean {
  const m = p.team.match;
  const ball = m.ball;
  if (ball.owner || ball.heldBy || ball.height < 1.1 || !p.canAct()) return false;
  const ai = getAI(p);
  if (ai.headerTimer > m.time) return false;
  // Teammates of the passer prefer to bring the ball down unless it is a cross into the box.
  const pass = ball.pass;
  const ownPass = pass && pass.from.team === p.team;
  const attackBox = p.team.depthOf(p.pos.x) > PITCH.length - PITCH.boxDepth - 2 && Math.abs(p.pos.z) < PITCH.boxHalfW;
  // Teammates of the passer bring long balls down instead of heading them (outside the box).
  if (ownPass && !attackBox && ball.height < 2.9) return false;
  // Only the nearest player of each team contests the header.
  const chaser = p.team.tac.chaser;
  if (chaser && chaser !== p && !(ownPass && pass?.to === p)) return false;
  const pred = m.prediction;
  // Look ahead 0.15 .. 0.55 s for the ball passing at head height near us.
  for (let i = 0; i < pred.count; i++) {
    const s = pred.samples[i];
    if (s.t < 0.12) continue;
    if (s.t > 0.55) break;
    const reachH = p.heightM * 0.93 + 0.55;
    const minH = ownPass && !attackBox ? 1.75 : 1.3;
    if (s.y < minH || s.y > reachH) continue;
    const dh = Math.hypot(s.x - p.pos.x, s.z - p.pos.z);
    if (dh < 1.3) {
      // Uncontested high balls are brought down instead of headed (outside the boxes).
      const ownBoxHere = p.team.depthOf(s.x) < PITCH.boxDepth + 4;
      if (!attackBox && !ownBoxHere) {
        let nearestOpp = 99;
        for (const o of p.team.opponent.players) nearestOpp = Math.min(nearestOpp, Math.hypot(o.pos.x - s.x, o.pos.z - s.z));
        if (nearestOpp > 2.6) return false;
      }
      ai.headerTimer = m.time + 1.2;
      const team = p.team;
      const gx = team.oppGoalX;
      const inOppBox = team.depthOf(p.pos.x) > PITCH.length - PITCH.boxDepth - 2 && Math.abs(p.pos.z) < PITCH.boxHalfW;
      const inOwnBox = team.depthOf(p.pos.x) < PITCH.boxDepth + 4;
      let target: Vector3;
      let shot = false;
      if (inOppBox) {
        target = new Vector3(gx + team.dir * 0.2, 0.3 + m.rng.next() * 1.2, (m.rng.next() - 0.5) * 2 * (PITCH.goalHalfW - 0.5));
        shot = true;
      } else if (inOwnBox) {
        target = new Vector3(p.pos.x + team.dir * 22, 0, p.pos.z * 1.5 + (m.rng.next() - 0.5) * 10);
      } else {
        // Head towards the best teammate ahead.
        let best: SimPlayer | null = null;
        let bs = -Infinity;
        for (const t of team.players) {
          if (t === p || t.isGK) continue;
          const d = Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
          if (d < 4 || d > 22) continue;
          const sc = positionValue(team, t.pos.x, t.pos.z) + openness(team, t.pos.x, t.pos.z) * 0.02;
          if (sc > bs) {
            bs = sc;
            best = t;
          }
        }
        target = best ? best.pos.clone() : new Vector3(p.pos.x + team.dir * 12, 0, p.pos.z);
      }
      _t.set(s.x, 0, s.z);
      p.moveTo(_t, 1, 0.05);
      m.requestHeader(p, target, shot);
      return true;
    }
  }
  void BALL_RADIUS;
  return false;
}

/** AI used during set pieces for players who are not the taker. */
export function setPieceIdle(p: SimPlayer): void {
  const ball = p.team.match.ball;
  p.stop();
  p.jockey = false;
  p.faceTarget = p.faceTargetStore.copy(ball.pos);
}
