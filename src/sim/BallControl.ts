import { Vector3 } from 'three';
import { clamp } from '../core/math';
import { BALL_MODEL } from '../physics/BallPhysics';
import { PITCH } from './constants';
import type { MatchEngine } from './MatchEngine';
import type { SimPlayer } from './Player';
import { checkOffsideOnTouch } from './Rules';
import { performKick } from './Actions';
import { kickContactTime } from './KickTiming';
import { getAI } from '../ai/PlayerState';

const _f = new Vector3();
const _d = new Vector3();
const _c = new Vector3();
const _v = new Vector3();

/** Is the keeper allowed to use the hands right now (inside the box, no deliberate back pass)? */
export function handsAllowed(m: MatchEngine, gk: SimPlayer): boolean {
  if (!gk.isGK) return false;
  const team = gk.team;
  const inBox = (x: number, z: number) => team.depthOf(x) < PITCH.boxDepth + 0.2 && team.depthOf(x) > -0.5 && Math.abs(z) < PITCH.boxHalfW + 0.2;
  if (!inBox(gk.pos.x, gk.pos.z) || !inBox(m.ball.pos.x, m.ball.pos.z)) return false;
  const lt = m.ball.lastTouch;
  if (lt && lt.team === team && lt.player !== gk && lt.deliberate) {
    const k = lt.kind;
    if (k === 'pass' || k === 'through' || k === 'lob' || k === 'cross' || k === 'clear' || k === 'throwin' || k === 'touch') return false;
  }
  return true;
}

export function updateBallControl(m: MatchEngine, dt: number): void {
  const b = m.ball;
  if (b.frozen) return;
  if (b.heldBy) {
    b.moveHeld(b.heldBy.handPoint(_v));
    return;
  }
  const o = b.owner;
  if (o) {
    if (!o.onPitch || o.isBlockingAction() || o.action === 'jump' || o.action === 'catch') {
      b.owner = null;
      return;
    }
    const d = Math.hypot(b.pos.x - o.pos.x, b.pos.z - o.pos.z);
    if (d > 1.9 || b.height > 1.3) {
      b.owner = null;
      return;
    }
    dribble(m, o, dt);
    contest(m, o, dt);
    return;
  }
  tryControl(m);
}

function tryControl(m: MatchEngine): void {
  const b = m.ball;
  if (b.sinceKick < 0.04) return;
  const h = b.height;
  let best: SimPlayer | null = null;
  let bestScore = Infinity;
  for (const t of m.teams) {
    for (const p of t.players) {
      if (!p.canControl()) continue;
      if (b.lastTouch?.player === p && b.sinceKick < 0.22 && b.lastTouch.deliberate) continue;
      p.footPoint(_f);
      const d = Math.hypot(b.pos.x - _f.x, b.pos.z - _f.z);
      if (p.isGK && p.action !== 'dive' && handsAllowed(m, p)) {
        const reachH = 2.35 + p.jumpY;
        if (d < 1.0 && h < reachH && b.speed < 23) {
          m.keeperCatch(p);
          return;
        }
      }
      const reach = h < 0.5 ? 0.6 : h < 1.4 ? 0.46 : 0;
      if (reach === 0 || d > reach) continue;
      let score = d;
      if (b.pass?.to === p) score -= 0.3;
      if (p.pendingKick) score -= 0.2;
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
  }
  if (best) receiveBall(m, best);
}

export function receiveBall(m: MatchEngine, p: SimPlayer): void {
  const b = m.ball;
  if (checkOffsideOnTouch(m, p)) return;
  const pass = b.pass;
  if (pass && pass.from !== p) {
    m.count(`pass:${pass.kind}:${pass.from.team === p.team ? (pass.to === p ? 'target' : 'mate') : 'opp'}`);
    if (pass.from.team === p.team) {
      m.stats[p.team.side].passesCompleted++;
      pass.from.stats.passesCompleted++;
      m.assistCandidate = { player: pass.from, time: m.time };
    } else {
      p.stats.interceptions++;
    }
  } else if (b.lastTouch && b.lastTouch.team !== p.team) {
    m.assistCandidate = null;
  }
  // First-time kick buffered by the human / AI.
  const pk = p.pendingKick;
  if (pk && (p.action === 'none' || p.action === 'hold')) {
    p.pendingKick = null;
    p.startAction('kick', 0.5);
    p.kick = pk;
    p.actionTime = kickContactTime(pk.kind);
    b.pass = null;
    b.shotBy = null;
    performKick(m, p, pk);
    return;
  }
  const rvx = b.vel.x - p.vel.x;
  const rvz = b.vel.z - p.vel.z;
  const rel = Math.hypot(rvx, rvz) + Math.abs(b.vel.y) * 0.5;
  const difficulty = Math.max(0, rel - 9) / 18 + Math.max(0, b.height - 0.25) * 0.35 + Math.max(0, b.spin.length() - 60) / 300;
  const skill = (p.dri * 0.6 + p.phy * 0.15 + p.pas * 0.25) / 100;
  const pClean = clamp(0.7 + skill * 0.42 - difficulty * 0.6 + (p.human ? 0.08 : 0), 0.15, 0.985);
  b.pass = null;
  b.shotBy = null;
  m.registerTouch(p, 'touch', true);
  if (m.rng.chance(pClean)) {
    m.count('control:clean');
    b.owner = p;
    b.touchTimer = 0.18;
    p.forward(_f);
    _v.set(p.vel.x + _f.x * 0.8, 0, p.vel.z + _f.z * 0.8);
    b.setVelocity(_v);
    m.setPossession(p.team);
    const ai = getAI(p);
    ai.decide = Math.min(ai.decide, p.team.params.reaction * 0.45);
    ai.plan = 'none';
    m.events.emit('control', { player: p });
    m.events.emit('touch', { player: p, strength: 0.3 });
    if (b.height > 0.7) p.startAction('trap', 0.35);
  } else {
    // Heavy touch: ball bounces off.
    m.count('control:heavy');
    const k = 0.3 + Math.min(0.35, difficulty * 0.15);
    p.forward(_f);
    _v.set(b.vel.x * k + _f.x * 1.5 + (m.rng.next() - 0.5) * 2.2, 0, b.vel.z * k + _f.z * 1.5 + (m.rng.next() - 0.5) * 2.2);
    b.setVelocity(_v);
    p.controlCooldown = 0.3;
    m.events.emit('touch', { player: p, strength: 0.6 });
  }
}

function dribble(m: MatchEngine, o: SimPlayer, dt: number): void {
  const b = m.ball;
  b.touchTimer += dt;
  const sp = o.speed;
  if (sp > 0.4) _d.set(o.vel.x / sp, 0, o.vel.z / sp);
  else o.forward(_d);
  // Right of travel direction = (-dz, 0, dx)
  const footSide = o.data.foot === 'R' ? 1 : -1;
  let ahead = 0.42 + sp * 0.075 + (o.sprint && sp > 6 ? 0.28 : 0);
  if (o.action === 'kick' && !o.actionFired) ahead = 0.5 + sp * 0.05;
  let lateral = 0.06 * footSide;
  if (o.action === 'skill') {
    const t = o.actionTime;
    switch (o.skill) {
      case 'dragback':
        if (t < 0.4) {
          ahead = -0.25;
          lateral = 0;
        }
        break;
      case 'roulette':
        ahead = 0.3;
        break;
      case 'stepover':
      case 'feint':
        if (t < 0.3) ahead = 0.35;
        break;
      default:
        break;
    }
  }
  _c.set(o.pos.x + _d.x * ahead - _d.z * lateral, 0, o.pos.z + _d.z * ahead + _d.x * lateral);
  const dev = Math.hypot(b.pos.x - _c.x, b.pos.z - _c.z);
  const interval = sp < 0.5 ? 0.34 : clamp(0.46 - sp * 0.026, 0.24, 0.46) * (o.sprint && sp > 6 ? 1.3 : 1);
  const need = b.touchTimer >= interval || (b.touchTimer > 0.09 && dev > 0.33 + sp * 0.04);
  if (need && b.height < 0.35) {
    const T = interval;
    _v.set(_c.x + o.vel.x * T - b.pos.x, 0, _c.z + o.vel.z * T - b.pos.z);
    const dist = _v.length();
    let v0 = dist / T + BALL_MODEL.rollDecel * T * 0.5;
    v0 = Math.min(v0, 14);
    if (dist > 1e-4) _v.multiplyScalar(v0 / dist);
    else _v.set(0, 0, 0);
    b.setVelocity(_v);
    b.touchTimer = 0;
    o.lastTouchAnim = m.time;
    m.registerTouch(o, 'touch', true);
    if (sp > 1.5) m.events.emit('touch', { player: o, strength: Math.min(1, v0 / 12) * 0.5 });
  } else if (sp < 0.5 && dev < 0.6 && b.height < 0.3) {
    // Close control while standing.
    const k = Math.min(1, 6 * dt);
    _v.set(b.vel.x * (1 - k) + (_c.x - b.pos.x) * 4 * k, 0, b.vel.z * (1 - k) + (_c.z - b.pos.z) * 4 * k);
    b.setVelocity(_v);
  }
}

/** Opponents close to the ball may nick it / shoulder the carrier off it. */
function contest(m: MatchEngine, o: SimPlayer, dt: number): void {
  const b = m.ball;
  for (const opp of o.team.opponent.players) {
    if (!opp.canControl() || opp.action !== 'none') continue;
    opp.footPoint(_f);
    const d = Math.hypot(b.pos.x - _f.x, b.pos.z - _f.z);
    if (d > 0.72) continue;
    const rate = 0.6 * (opp.human ? 1.1 : opp.team.params.tackleSkill) * (opp.beaten > 0 ? 0.15 : 1) * (opp.jockey ? 1.35 : 1);
    const strength = (opp.def * 0.62 + opp.phy * 0.38 + 5) / (o.dri * 0.62 + o.phy * 0.38 + 5);
    const shield = o.action === 'skill' ? 0.25 : 1;
    if (!m.rng.chance(rate * strength * strength * shield * dt)) continue;
    o.controlCooldown = 0.45;
    opp.stats.tacklesWon++;
    opp.stats.tackles++;
    m.stats[opp.team.side].tackles++;
    m.registerTouch(opp, 'tackle', true);
    m.events.emit('tackle', { by: opp, on: o, success: true, slide: false });
    if (m.rng.chance(0.55)) {
      b.owner = opp;
      b.touchTimer = 0;
      _v.set(opp.vel.x, 0, opp.vel.z);
      b.setVelocity(_v);
      m.setPossession(opp.team);
    } else {
      b.owner = null;
      _v.set(b.pos.x - o.pos.x, 0, b.pos.z - o.pos.z).normalize().multiplyScalar(3 + m.rng.next() * 2);
      _v.x += (m.rng.next() - 0.5) * 2;
      _v.z += (m.rng.next() - 0.5) * 2;
      b.setVelocity(_v);
    }
    return;
  }
}
