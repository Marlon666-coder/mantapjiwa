import { Vector3 } from 'three';
import { clamp, clamp01 } from '../core/math';
import { PITCH } from '../sim/constants';
import type { SimPlayer } from '../sim/Player';
import type { SimTeam } from '../sim/Team';
import { groundPassSafety, openness, positionValue, timeToReach } from './Evaluate';
import { getAI } from './PlayerState';

const _v = new Vector3();
const _c = new Vector3();

const SUPPORT_OFFSETS: [number, number][] = [
  [0, 0],
  [6, 0],
  [-5, 0],
  [0, 6],
  [0, -6],
  [4.5, 4.5],
  [4.5, -4.5],
  [-4, 4],
  [-4, -4],
];

/** Depth (m from the team's own goal line) of the second-last opponent = our offside line. */
export function offsideLineDepth(team: SimTeam): number {
  const depths: number[] = [];
  for (const o of team.opponent.players) {
    if (!o.onPitch) continue;
    depths.push(team.depthOf(o.pos.x));
  }
  depths.sort((a, b) => b - a);
  const second = depths.length >= 2 ? depths[1] : PITCH.length;
  const ballDepth = team.depthOf(team.match.ball.pos.x);
  return Math.max(second, ballDepth, PITCH.length / 2);
}

function lineSettings(team: SimTeam): { gap: number; min: number; max: number } {
  switch (team.tactics.defensiveLine) {
    case 'deep':
      return { gap: 27, min: 6, max: 30 };
    case 'high':
      return { gap: 17, min: 11, max: 48 };
    default:
      return { gap: 22, min: 8, max: 40 };
  }
}

function widthFactor(team: SimTeam): number {
  return team.tactics.width === 'narrow' ? 0.82 : team.tactics.width === 'wide' ? 1.06 : 0.95;
}

function pressZoneDepth(team: SimTeam): number {
  // Depth from our goal inside which the carrier is pressed.
  const base = team.tactics.pressing === 'high' ? 105 : team.tactics.pressing === 'low' ? 42 : 66;
  return base * (0.75 + team.params.pressIntensity * 0.35);
}

/** Tactical update for a team (anchors, pressing, marking, chaser, support spots). */
export function updateTeamAI(team: SimTeam, dt: number): void {
  const tac = team.tac;
  tac.timer -= dt;
  if (tac.timer > 0) return;
  tac.timer = 0.2;
  const m = team.match;
  const ball = m.ball;
  const controller = ball.owner ?? ball.heldBy;
  if (controller) tac.phase = controller.team === team ? 'attack' : 'defend';
  else if (ball.pass && m.time - ball.pass.time < ball.pass.arrival + 0.8) tac.phase = ball.pass.from.team === team ? 'attack' : 'defend';
  else tac.phase = 'loose';

  const bx = ball.pos.x;
  const bz = ball.pos.z;
  const ballDepth = team.depthOf(bx);
  const offLine = offsideLineDepth(team);
  const ls = lineSettings(team);
  const HW = PITCH.halfW - 1.5;
  const wf = widthFactor(team);

  // Defensive line depth.
  let line: number;
  if (tac.phase === 'attack') line = clamp(ballDepth - 34, 14, ls.max + 10);
  else line = clamp(ballDepth - ls.gap, ls.min, ls.max);
  // Never leave an opponent runner unchecked behind the line: drop with the deepest attacker.
  if (tac.phase !== 'attack') {
    for (const o of team.opponent.players) {
      if (!o.onPitch || o.isGK) continue;
      const od = team.depthOf(o.pos.x);
      if (od < line - 1 && od > 4) line = Math.max(ls.min, od - 1);
    }
  }
  tac.lineX = team.ownGoalX + team.dir * line;

  // Anchors.
  const counter = team.tactics.style === 'counter';
  for (const p of team.players) {
    const slot = team.formation.slots[p.slot];
    const anchor = tac.anchors[p.slot];
    if (!slot || !anchor) continue;
    if (slot.role === 'GK') {
      team.toWorld(0.03, 0, anchor);
      continue;
    }
    const rel = clamp01((slot.x - 0.2) / 0.45);
    let depthAtt = slot.x * PITCH.length + (ballDepth - 45) * 0.55;
    if (slot.role === 'FB' && ballDepth > 50) depthAtt += 7;
    if (slot.role === 'ST') depthAtt += 4;
    if (slot.role === 'W') depthAtt += 3;
    depthAtt = Math.max(depthAtt, line + rel * 30);
    if (slot.role === 'ST') depthAtt = Math.max(depthAtt, offLine - 2.5);
    if (slot.role === 'W' || slot.role === 'AM') depthAtt = Math.max(depthAtt, offLine - 9);
    depthAtt = Math.min(depthAtt, offLine - 0.8, 97);
    const depthDef = line + rel * (counter ? 34 : 27) + (slot.role === 'ST' && counter ? 6 : 0);
    const zAtt = slot.z * HW * wf * team.dir + bz * 0.18;
    const zDef = slot.z * HW * 0.64 * team.dir + bz * 0.38;
    let depth: number;
    let z: number;
    if (tac.phase === 'attack') {
      depth = depthAtt;
      z = zAtt;
    } else if (tac.phase === 'defend') {
      depth = depthDef;
      z = zDef;
    } else {
      const k = ballDepth < 52 ? 0.7 : 0.35;
      depth = depthAtt * (1 - k) + depthDef * k;
      z = zAtt * (1 - k) + zDef * k;
    }
    depth = clamp(depth, 3, 100);
    anchor.set(team.ownGoalX + team.dir * depth, 0, clamp(z, -HW, HW));
  }

  // Pressing.
  tac.presser = null;
  tac.cover = null;
  const carrier = controller && controller.team !== team ? controller : null;
  const humanP = team.isHuman ? team.players.find((p) => p.human) ?? null : null;
  if (carrier && !ball.heldBy) {
    const carrierDepth = team.depthOf(carrier.pos.x);
    const inZone = carrierDepth < pressZoneDepth(team) || carrierDepth < 30;
    let best: SimPlayer | null = null;
    let bestCost = Infinity;
    let second: SimPlayer | null = null;
    let secondCost = Infinity;
    for (const p of team.players) {
      if (p.isGK || !p.onPitch || p === humanP) continue;
      const a = tac.anchors[p.slot];
      const cost = timeToReach(p, carrier.pos.x, carrier.pos.z) + (a ? Math.hypot(a.x - carrier.pos.x, a.z - carrier.pos.z) * 0.06 : 0);
      if (cost < bestCost) {
        second = best;
        secondCost = bestCost;
        best = p;
        bestCost = cost;
      } else if (cost < secondCost) {
        second = p;
        secondCost = cost;
      }
    }
    const humanClose = humanP ? Math.hypot(humanP.pos.x - carrier.pos.x, humanP.pos.z - carrier.pos.z) < 7 : false;
    if (inZone && !humanClose) tac.presser = best;
    if (inZone && team.params.pressIntensity > 0.5 && carrierDepth < 62) tac.cover = humanClose ? best : second;
    if (tac.calledPresser && tac.calledPresser.onPitch && tac.calledPresser !== humanP) tac.presser = tac.calledPresser;
  }

  // Marking.
  tac.marks.clear();
  if (tac.phase !== 'attack') {
    const threats = team.opponent.players
      .filter((o) => o.onPitch && !o.isGK && o !== carrier)
      .map((o) => ({ o, threat: positionValue(team.opponent, o.pos.x, o.pos.z) }))
      .sort((a, b) => b.threat - a.threat);
    const available = team.players.filter((p) => !p.isGK && p !== tac.presser && p !== tac.cover && p !== humanP && p.onPitch);
    for (const { o } of threats) {
      if (team.depthOf(o.pos.x) > 62) continue;
      let best: SimPlayer | null = null;
      let bd = 17;
      for (const d of available) {
        if (tac.marks.has(d)) continue;
        const a = tac.anchors[d.slot];
        if (!a) continue;
        const dist = Math.hypot(a.x - o.pos.x, a.z - o.pos.z);
        if (dist < bd) {
          bd = dist;
          best = d;
        }
      }
      if (best) tac.marks.set(best, o);
    }
  }

  // Loose ball / pass interception chaser.
  updateChaser(team);

  // Support spots & runs in attack.
  const carrierOwn = controller && controller.team === team ? controller : null;
  for (const p of team.players) {
    if (p.isGK || !p.onPitch) continue;
    const ai = getAI(p);
    const anchor = tac.anchors[p.slot];
    if (!anchor) continue;
    if (tac.phase !== 'attack' || !carrierOwn || p === carrierOwn) {
      ai.support.copy(anchor);
      ai.runTime = 0;
      continue;
    }
    // Runs in behind.
    ai.runTime = Math.max(0, ai.runTime - 0.2);
    const slot = team.formation.slots[p.slot];
    const runner = slot && (slot.role === 'ST' || slot.role === 'W' || slot.role === 'AM' || (slot.role === 'FB' && ballDepth > 60));
    if (runner && ai.runTime <= 0 && m.rng.chance(0.09 + team.params.ambition * 0.12)) {
      const myDepth = team.depthOf(p.pos.x);
      if (myDepth > offLine - 16 && myDepth < offLine + 0.5 && offLine < 96) {
        ai.runTime = 2.6;
        const runDepth = Math.min(offLine + 10 + m.rng.range(0, 6), 99);
        const lane = clamp(p.pos.z + m.rng.range(-6, 6), -PITCH.boxHalfW - 4, PITCH.boxHalfW + 4);
        ai.runTarget.set(team.ownGoalX + team.dir * runDepth, 0, lane);
      }
    }
    if (ai.runTime > 0) {
      ai.support.copy(ai.runTarget);
      continue;
    }
    const dBall = Math.hypot(anchor.x - bx, anchor.z - bz);
    if (dBall > 34) {
      ai.support.copy(anchor);
      continue;
    }
    let best = -Infinity;
    for (const [ox, oz] of SUPPORT_OFFSETS) {
      _c.set(anchor.x + ox * team.dir, 0, anchor.z + oz);
      _c.x = clamp(_c.x, -PITCH.halfL + 2, PITCH.halfL - 2);
      _c.z = clamp(_c.z, -HW, HW);
      const depth = team.depthOf(_c.x);
      if (depth > offLine - 0.6) _c.x = team.ownGoalX + team.dir * (offLine - 0.6);
      const open = Math.min(openness(team, _c.x, _c.z), 9);
      const dCar = Math.hypot(_c.x - carrierOwn.pos.x, _c.z - carrierOwn.pos.z);
      const safety = dCar < 40 ? groundPassSafety(team, carrierOwn.pos, _c, 14, 0.8) : 0.3;
      const score =
        open * 0.07 +
        safety * 0.55 +
        positionValue(team, _c.x, _c.z) * 0.9 -
        Math.abs(dCar - 14) * 0.012 -
        Math.hypot(_c.x - p.pos.x, _c.z - p.pos.z) * 0.012 -
        (dCar < 6 ? 0.3 : 0);
      if (score > best) {
        best = score;
        ai.support.copy(_c);
      }
    }
  }
}

/** Finds which player of `team` can reach the ball first (using the shared ball prediction). */
function updateChaser(team: SimTeam): void {
  const m = team.match;
  const tac = team.tac;
  const ball = m.ball;
  tac.chaser = null;
  tac.chaserTime = Infinity;
  if (ball.owner || ball.heldBy || ball.frozen) return;
  const pred = m.prediction;
  const ownPass = ball.pass && ball.pass.from.team === team;
  const humanP = team.isHuman ? team.players.find((p) => p.human) ?? null : null;
  for (const p of team.players) {
    if (!p.onPitch || p === humanP) continue;
    if (p.isGK && team.depthOf(ball.pos.x) > PITCH.boxDepth + 8) continue;
    const ai = getAI(p);
    let found = Infinity;
    const anticip = team.params.interceptSkill;
    for (let i = 0; i < pred.count; i += 2) {
      const s = pred.samples[i];
      if (s.y > 2.4) continue;
      const tr = timeToReach(p, s.x, s.z) + (1 - anticip) * 0.35;
      if (tr <= s.t + 0.05) {
        found = s.t;
        ai.intercept.set(s.x, 0, s.z);
        break;
      }
    }
    if (found === Infinity && pred.count > 0) {
      const last = pred.samples[pred.count - 1];
      found = pred.samples[pred.count - 1].t + timeToReach(p, last.x, last.z);
      ai.intercept.set(last.x, 0, last.z);
    }
    // Prefer the intended receiver for our own passes.
    if (ownPass && ball.pass?.to === p) found -= 0.6;
    if (found < tac.chaserTime) {
      tac.chaserTime = found;
      tac.chaser = p;
    }
  }
  // Don't chase an own pass with a teammate if the receiver has it covered.
  if (ownPass && ball.pass?.to && tac.chaser !== ball.pass.to && ball.pass.to.onPitch && !ball.pass.to.human) {
    const rec = ball.pass.to;
    tac.chaser = rec;
  }
  if (humanP && ownPass && ball.pass?.to === humanP) tac.chaser = null;
  void _v;
}
