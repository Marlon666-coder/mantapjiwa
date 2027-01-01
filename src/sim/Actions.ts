import { Vector3 } from 'three';
import { angleDiff, clamp, headingFromDir } from '../core/math';
import { groundTravel } from '../physics/BallPhysics';
import { BALL_RADIUS, PITCH } from './constants';
import { computeKick, countBlockers, estimateXG } from './Kicks';
import { kickContactTime } from './KickTiming';
import type { MatchEngine } from './MatchEngine';
import type { SimPlayer } from './Player';
import { commitFoul, recordOffsideSnapshot } from './Rules';
import type { KickRequest } from './types';

const _f = new Vector3();
const _h = new Vector3();
const _fw = new Vector3();
const _v = new Vector3();

const PASS_KINDS = new Set(['pass', 'through', 'lob', 'cross', 'gkthrow', 'gkpunt', 'throwin', 'clear']);
const SHOT_KINDS = new Set(['shot', 'finesse', 'chip']);

export function updateActions(m: MatchEngine, dt: number): void {
  for (const t of m.teams) {
    for (const p of t.players) {
      if (!p.onPitch) continue;
      switch (p.action) {
        case 'kick':
          if (!p.actionFired && p.kick && p.actionTime >= kickContactTime(p.kick.kind)) performKick(m, p, p.kick);
          break;
        case 'tackle':
          if (!p.actionFired && p.actionTime >= 0.2) {
            p.actionFired = true;
            resolveStandingTackle(m, p);
          }
          break;
        case 'slide':
          if (p.actionTime > 0.05 && p.actionTime < 0.62) slideSweep(m, p);
          break;
        case 'jump':
          if (p.kick && !p.actionFired) tryHeaderContact(m, p);
          break;
        case 'skill':
          updateSkill(m, p, dt);
          break;
        default:
          break;
      }
    }
  }
}

function countPressure(p: SimPlayer): number {
  let n = 0;
  for (const o of p.team.opponent.players) {
    if (!o.onPitch) continue;
    const d = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
    if (d < 2.6) n++;
  }
  return n;
}

/** Strike the ball for the player's current kick request. */
export function performKick(m: MatchEngine, p: SimPlayer, req: KickRequest): void {
  p.actionFired = true;
  const b = m.ball;
  const held = b.heldBy === p;
  const header = req.kind === 'header';
  if (!held && !header) {
    const reach = req.firstTime ? 1.25 : b.owner === p ? 1.35 : 1.05;
    p.footPoint(_f);
    const d = Math.hypot(b.pos.x - _f.x, b.pos.z - _f.z);
    const maxH = req.firstTime ? 1.4 : 1.1;
    const frozenOk = b.frozen && d < 1.6;
    if ((d > reach || b.height > maxH) && !frozenOk) {
      // Air kick: missed the ball.
      m.count(`airkick:${req.kind}`);
      return;
    }
  }
  const from = b.pos.clone();
  if (held) from.copy(p.handPoint(_h));
  const kdx = req.target.x - from.x;
  const kdz = req.target.z - from.z;
  const kickHeading = headingFromDir(kdx, kdz);
  const bodyAngle = Math.abs(angleDiff(p.heading, kickHeading));
  const human = p.human || p.team.isHuman;
  const params = p.team.params;
  const res = computeKick(
    p,
    req,
    from,
    {
      pressure: countPressure(p),
      passErr: human ? 0.9 : params.passError,
      shotErr: human ? 1 : params.shotError,
      bodyAngle,
      firstTime: !!req.firstTime,
      ballHeight: held ? 0 : b.height,
    },
    m.rng,
  );
  if (held) {
    b.release();
    b.pos.copy(from);
  }
  const wasSetPiece = (m.phase === 'setpiece' || m.phase === 'kickoff' || m.phase === 'shootout') && m.setPiece?.taker === p;
  const sp = m.setPiece;
  b.kick(res.vel, res.spin);
  b.shotBy = null;
  m.registerTouch(p, req.kind, true);
  p.kickCooldown = 0.32;
  p.controlCooldown = Math.max(p.controlCooldown, 0.3);
  if (!header) p.heading = kickHeading;
  const speed = res.vel.length();
  m.events.emit('kick', { player: p, kind: req.kind, power: req.power, speed });

  const team = p.team;
  if (PASS_KINDS.has(req.kind) || (header && !req.headerShot)) {
    const dist = Math.hypot(kdx, kdz);
    let arrival: number;
    if (req.kind === 'pass' || req.kind === 'through') {
      const t = groundTravel(Math.hypot(res.vel.x, res.vel.z), dist).time;
      arrival = Number.isFinite(t) ? t : dist / 6;
    } else {
      arrival = dist / Math.max(4, Math.hypot(res.vel.x, res.vel.z)) * 1.08;
    }
    b.pass = { from: p, to: req.receiver, target: req.target.clone(), kind: req.kind, time: m.time, arrival };
    if (req.kind !== 'clear' && req.kind !== 'gkpunt') {
      m.stats[team.side].passes++;
      p.stats.passes++;
    }
    m.events.emit('pass', { from: p, to: req.receiver, kind: req.kind });
  } else if (SHOT_KINDS.has(req.kind) || (header && req.headerShot)) {
    b.shotBy = p;
    b.pass = null;
    const gx = team.oppGoalX;
    const blockers = countBlockers(p.pos, gx, team.opponent.players);
    const gk = team.opponent.goalkeeper;
    const xg = estimateXG(p.pos.x, p.pos.z, gx, blockers, gk ? Math.abs(gk.pos.x - gx) : 0);
    // On target?
    m.prediction.run(b.pos, b.vel, b.spin, 3);
    let onTarget = false;
    for (let i = 0; i < m.prediction.count; i++) {
      const s = m.prediction.samples[i];
      if ((s.x - gx) * team.dir >= 0) {
        onTarget = Math.abs(s.z) < PITCH.goalHalfW + BALL_RADIUS && s.y < PITCH.goalHeight + BALL_RADIUS;
        break;
      }
    }
    if (m.phase !== 'shootout') {
      m.stats[team.side].shots++;
      m.stats[team.side].xg += xg;
      p.stats.shots++;
      if (onTarget) {
        m.stats[team.side].shotsOnTarget++;
        p.stats.shotsOnTarget++;
      }
    }
    m.events.emit('shot', { player: p, kind: req.kind, xg });
  }

  if (!(wasSetPiece && m.offsideExempt)) recordOffsideSnapshot(m, p);
  else m.offside = null;
  m.offsideExempt = false;
  if (wasSetPiece && sp) m.onSetPieceKicked(p);
}

function resolveStandingTackle(m: MatchEngine, p: SimPlayer): void {
  const b = m.ball;
  p.forward(_fw);
  p.footPoint(_f).addScaledVector(_fw, 0.42);
  const dBall = Math.hypot(b.pos.x - _f.x, b.pos.z - _f.z);
  const owner = b.owner;
  p.stats.tackles++;
  m.stats[p.team.side].tackles++;
  if (dBall < 1.05 && b.height < 0.7) {
    if (owner && owner.team !== p.team) {
      owner.forward(_v);
      const toTackler = _h.set(p.pos.x - owner.pos.x, 0, p.pos.z - owner.pos.z).normalize();
      const behind = _v.dot(toTackler) < -0.3;
      const skill = p.human ? 1 : Math.sqrt(p.team.params.tackleSkill);
      const pSucc = clamp(0.52 + (p.def - owner.dri) / 85 + (behind ? -0.2 : 0.06) + (owner.beaten > 0 ? -0.1 : 0), 0.12, 0.9) * skill;
      if (m.rng.chance(pSucc)) {
        p.stats.tacklesWon++;
        owner.controlCooldown = 0.5;
        owner.stun = 0.25;
        m.registerTouch(p, 'tackle', true);
        if (m.rng.chance(0.5)) {
          b.owner = p;
          b.touchTimer = 0;
          b.setVelocity(_v.set(p.vel.x, 0, p.vel.z));
          m.setPossession(p.team);
        } else {
          b.owner = null;
          const lat = (m.rng.next() - 0.5) * 3;
          b.setVelocity(_v.set(_fw.x * (3 + m.rng.next() * 3) - _fw.z * lat, 0, _fw.z * (3 + m.rng.next() * 3) + _fw.x * lat));
        }
        m.events.emit('tackle', { by: p, on: owner, success: true, slide: false });
      } else {
        const dBody = Math.hypot(p.pos.x - owner.pos.x, p.pos.z - owner.pos.z);
        const foulChance = (behind ? 0.55 : 0.2) * (1.3 - p.def / 100);
        if (dBody < 1.05 && m.rng.chance(foulChance)) {
          commitFoul(m, p, owner, 0.28 + (behind ? 0.28 : 0) + m.rng.next() * 0.3);
        } else {
          p.stun = 0.35;
        }
        m.events.emit('tackle', { by: p, on: owner, success: false, slide: false });
      }
    } else if (!owner) {
      b.setVelocity(_v.set(_fw.x * 4.5, 0, _fw.z * 4.5));
      m.registerTouch(p, 'tackle', true);
    }
  } else {
    p.stun = 0.3;
    if (owner && owner.team !== p.team && Math.hypot(p.pos.x - owner.pos.x, p.pos.z - owner.pos.z) < 0.9 && m.rng.chance(0.2)) {
      commitFoul(m, p, owner, 0.3 + m.rng.next() * 0.25);
    }
    m.events.emit('tackle', { by: p, on: owner, success: false, slide: false });
  }
}

function slideSweep(m: MatchEngine, p: SimPlayer): void {
  const b = m.ball;
  p.forward(_fw);
  const sx = p.pos.x + _fw.x * 0.85;
  const sz = p.pos.z + _fw.z * 0.85;
  if (!p.slideWonBall && b.height < 0.45 && !b.heldBy) {
    const d = Math.hypot(b.pos.x - sx, b.pos.z - sz);
    if (d < 0.82) {
      const owner = b.owner;
      b.owner = null;
      const lat = (m.rng.next() - 0.5) * 4;
      const k = 4 + p.speed * 0.55;
      b.kick(_v.set(_fw.x * k - _fw.z * lat, 0.6, _fw.z * k + _fw.x * lat), _h.set(0, 0, 0));
      p.slideWonBall = true;
      m.registerTouch(p, 'tackle', true);
      if (owner && owner.team !== p.team) {
        owner.controlCooldown = 0.5;
        p.stats.tacklesWon++;
      }
      m.events.emit('tackle', { by: p, on: owner, success: true, slide: true });
    }
  }
  for (const o of p.team.opponent.players) {
    if (!o.onPitch || o.action === 'fall' || o.action === 'dive') continue;
    const d1 = Math.hypot(o.pos.x - sx, o.pos.z - sz);
    const d2 = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
    if (Math.min(d1, d2) > 0.72) continue;
    const hadBall = b.owner === o;
    if (hadBall) b.owner = null;
    o.startAction('fall', 1.8);
    o.vel.multiplyScalar(0.5);
    if (!p.slideWonBall) {
      o.forward(_v);
      const behind = _v.dot(_h.set(p.pos.x - o.pos.x, 0, p.pos.z - o.pos.z).normalize()) < -0.2;
      commitFoul(m, p, o, 0.5 + (behind ? 0.32 : 0) + p.speed / 35 + m.rng.next() * 0.2);
    } else if (m.rng.chance(0.06)) {
      commitFoul(m, p, o, 0.45 + m.rng.next() * 0.2);
    }
  }
}

function tryHeaderContact(m: MatchEngine, p: SimPlayer): void {
  if (p.actionTime > 0.85) {
    p.actionFired = true;
    return;
  }
  const b = m.ball;
  if (b.owner || b.heldBy) return;
  p.headPoint(_h);
  const d = Math.hypot(b.pos.x - _h.x, b.pos.y - _h.y, b.pos.z - _h.z);
  if (d < 0.58 && p.kick) {
    performKick(m, p, p.kick);
  }
}

function updateSkill(m: MatchEngine, p: SimPlayer, dt: number): void {
  const t = p.actionTime;
  const b = m.ball;
  const sd = p.skillDir;
  switch (p.skill) {
    case 'stepover':
    case 'feint':
      if (t < 0.3) {
        p.desired.multiplyScalar(0.4);
      } else {
        if (!p.actionFired) {
          p.actionFired = true;
          p.vel.addScaledVector(sd, 3.2);
        }
        p.desired.set(sd.x * 5.5, 0, sd.z * 5.5);
      }
      break;
    case 'dragback':
      if (t < 0.38) {
        p.desired.set(0, 0, 0);
        p.vel.multiplyScalar(Math.max(0, 1 - 8 * dt));
      } else {
        if (!p.actionFired) {
          p.actionFired = true;
          p.heading = headingFromDir(sd.x, sd.z);
        }
        p.desired.set(sd.x * 4.5, 0, sd.z * 4.5);
      }
      break;
    case 'roulette':
      p.desired.set(sd.x * 3.6, 0, sd.z * 3.6);
      break;
    case 'flick':
      if (t >= 0.28 && !p.actionFired) {
        p.actionFired = true;
        if (b.owner === p) {
          b.owner = null;
          p.forward(_fw);
          b.kick(_v.set(_fw.x * 5.8, 5.4, _fw.z * 5.8), _h.set(-_fw.z * 6, 0, _fw.x * 6));
          m.registerTouch(p, 'touch', true);
          p.controlCooldown = 0.55;
          m.events.emit('kick', { player: p, kind: 'lob', power: 0.2, speed: 8 });
        }
      }
      p.forward(_fw);
      p.desired.set(_fw.x * 5, 0, _fw.z * 5);
      break;
    default:
      break;
  }
}
