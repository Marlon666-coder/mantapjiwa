import { Vector3 } from 'three';
import { clamp } from '../core/math';
import { BALL_RADIUS, PITCH } from './constants';
import type { MatchEngine } from './MatchEngine';
import type { SimPlayer } from './Player';
import type { SimTeam } from './Team';

const _spot = new Vector3();

/** Goals and balls out of play. Called after every physics step while the ball is live. */
export function checkBallOut(m: MatchEngine): void {
  const b = m.ball;
  if (b.heldBy || b.frozen) return;
  const p = b.pos;
  const lineOuter = PITCH.halfL + PITCH.lineWidth / 2;
  if (Math.abs(p.x) > lineOuter + BALL_RADIUS) {
    const side = Math.sign(p.x);
    const inGoal = Math.abs(p.z) < PITCH.goalHalfW && p.y < PITCH.goalHeight;
    if (m.phase === 'shootout') {
      m.shootout?.onBallOut(inGoal && Math.abs(p.x) < lineOuter + PITCH.goalDepth + 0.5);
      return;
    }
    const attacking = m.teams.find((t) => t.dir === side) as SimTeam;
    const defending = attacking.opponent;
    if (inGoal) {
      m.goalScored(attacking);
      return;
    }
    const last = b.lastTouch?.team ?? attacking;
    if (last === defending) {
      _spot.set(side * PITCH.halfL, 0, Math.sign(p.z || 1) * PITCH.halfW);
      m.ballOut('corner', attacking, _spot);
    } else {
      _spot.set(side * PITCH.halfL, 0, p.z);
      m.ballOut('goalkick', defending, _spot);
    }
    return;
  }
  if (Math.abs(p.z) > PITCH.halfW + PITCH.lineWidth / 2 + BALL_RADIUS) {
    if (m.phase === 'shootout') {
      m.shootout?.onBallOut(false);
      return;
    }
    const last = b.lastTouch?.team ?? m.teams[0];
    const team = last.opponent;
    _spot.set(clamp(p.x, -PITCH.halfL + 1, PITCH.halfL - 1), 0, Math.sign(p.z) * PITCH.halfW);
    m.ballOut('throwin', team, _spot);
  }
}

let lastVelY = 0;

/** Handles Rapier collision events for sounds, deflections and the net. */
export function processCollisionEvents(m: MatchEngine): void {
  const b = m.ball;
  const ballHandle = b.collider.handle;
  m.physics.eventQueue.drainCollisionEvents((h1, h2, started) => {
    if (!started) return;
    let other: number;
    if (h1 === ballHandle) other = h2;
    else if (h2 === ballHandle) other = h1;
    else return;
    const kind = m.physics.kindOf(other);
    const speed = b.speed;
    if (kind === 'post' || kind === 'bar') {
      m.events.emit('post', { speed, bar: kind === 'bar' });
      b.shotBy = null;
    } else if (kind === 'net') {
      m.events.emit('net', { speed });
    } else if (kind === 'ground') {
      if (lastVelY < -2.2) m.events.emit('bounce', { speed: -lastVelY });
    } else if (kind === 'board') {
      m.events.emit('bounce', { speed });
    } else if (!kind) {
      const pl = findPlayerByCollider(m, other);
      if (pl && b.owner !== pl && speed > 2.5) {
        m.registerTouch(pl, 'deflect', false);
        if (b.pass && b.pass.from.team !== pl.team) b.pass = null;
        if (b.shotBy && b.shotBy.team !== pl.team) {
          b.shotBy = null;
          m.events.emit('save', { keeper: pl, type: 'block' });
        }
        m.events.emit('touch', { player: pl, strength: Math.min(1, speed / 20) });
      }
    }
  });
  // Net absorbs energy once the ball is inside the goal.
  const p = b.pos;
  if (Math.abs(p.x) > PITCH.halfL + 0.2 && Math.abs(p.x) < PITCH.halfL + PITCH.goalDepth + 0.3 && Math.abs(p.z) < PITCH.goalHalfW + 0.1 && p.y < PITCH.goalHeight) {
    if (!b.frozen && !b.heldBy) {
      b.vel.multiplyScalar(0.94);
      b.body.setLinvel(b.vel, true);
    }
  }
  lastVelY = b.vel.y;
}

function findPlayerByCollider(m: MatchEngine, handle: number): SimPlayer | null {
  for (const t of m.teams) for (const p of t.players) if (p.collider && p.collider.handle === handle) return p;
  return null;
}

function inOwnPenaltyArea(team: SimTeam, x: number, z: number): boolean {
  const d = team.depthOf(x);
  return d >= -0.5 && d < PITCH.boxDepth && Math.abs(z) < PITCH.boxHalfW;
}

/** Records who is in an offside position at the moment a teammate plays the ball. */
export function recordOffsideSnapshot(m: MatchEngine, kicker: SimPlayer): void {
  if (!m.config.offside) {
    m.offside = null;
    return;
  }
  const team = kicker.team;
  const depths = team.opponent.players.filter((o) => o.onPitch).map((o) => team.depthOf(o.pos.x));
  depths.sort((a, b) => b - a);
  const second = depths.length >= 2 ? depths[1] : PITCH.length;
  const ballDepth = team.depthOf(m.ball.pos.x);
  const line = Math.max(second, ballDepth, PITCH.length / 2);
  const flagged = new Set<SimPlayer>();
  for (const p of team.players) {
    if (p === kicker || !p.onPitch) continue;
    if (team.depthOf(p.pos.x) > line + 0.25) flagged.add(p);
  }
  m.offside = flagged.size ? { team, players: flagged } : null;
}

/** Returns true if touching the ball now is an offside offence (and stops play). */
export function checkOffsideOnTouch(m: MatchEngine, p: SimPlayer): boolean {
  const off = m.offside;
  if (!off) return false;
  if (off.team !== p.team) {
    m.offside = null;
    return false;
  }
  if (off.players.has(p)) {
    m.offside = null;
    m.stats[p.team.side].offsides++;
    m.events.emit('offside', { player: p });
    m.stopForFreeKick('freekick', p.team.opponent, p.pos, false, 1.8);
    return true;
  }
  m.offside = null;
  return false;
}

/** A foul by `by` on `on`. Severity ~0..1.3 decides cards. */
export function commitFoul(m: MatchEngine, by: SimPlayer, on: SimPlayer, severity: number): void {
  if (m.phase !== 'play') return;
  by.stats.fouls++;
  m.stats[by.team.side].fouls++;
  if (on.action !== 'fall') {
    on.startAction('fall', 1.8);
    on.vel.multiplyScalar(0.4);
  }
  if (m.ball.owner === on) m.ball.owner = null;
  const spot = on.pos.clone();
  const penalty = inOwnPenaltyArea(by.team, spot.x, spot.z);
  m.events.emit('foul', { by, on, penalty });
  m.stoppageEvents += 0.5;
  let card: 'yellow' | 'red' | null = null;
  if (m.config.cards) {
    // Denying an obvious goal-scoring opportunity.
    const attackDepth = on.team.depthOf(spot.x);
    let goalSide = 0;
    for (const d of by.team.players) {
      if (d === by || d.isGK || !d.onPitch) continue;
      if (on.team.depthOf(d.pos.x) > attackDepth) goalSide++;
    }
    const dogso = attackDepth > 74 && goalSide === 0 && Math.abs(spot.z) < 22;
    if (dogso && !penalty) card = 'red';
    else if (dogso && penalty) card = 'yellow';
    else if (severity > 0.98) card = 'red';
    else if (severity > 0.66) card = 'yellow';
  }
  if (card) applyCard(m, by, card);
  if (m.config.injuries && m.rng.chance(0.045 * severity)) {
    on.injured = true;
    m.events.emit('injury', { player: on });
    m.stoppageEvents += 1;
    if (!on.team.isHuman) m.pendingAISubs.add(on);
  }
  const restartSpot = spot.clone();
  restartSpot.x = clamp(restartSpot.x, -PITCH.halfL + 1, PITCH.halfL - 1);
  restartSpot.z = clamp(restartSpot.z, -PITCH.halfW + 1, PITCH.halfW - 1);
  m.stopForFreeKick(penalty ? 'penalty' : 'freekick', on.team, restartSpot, true, card ? 2.8 : 1.8);
}

export function applyCard(m: MatchEngine, p: SimPlayer, color: 'yellow' | 'red'): void {
  let final = color;
  if (color === 'yellow') {
    p.yellow++;
    m.stats[p.team.side].yellow++;
    if (p.yellow >= 2) final = 'red';
  }
  if (final === 'red') m.stats[p.team.side].red++;
  m.cards.push({ side: p.team.side, playerId: p.data.id, playerName: p.name, color: final, minute: m.clock.minuteLabel() });
  m.events.emit('card', { player: p, color: final });
  const ref = m.officials[0];
  ref.showCard(final);
  if (final === 'red') {
    p.team.sendOff(p);
    if (p.body) p.removeBody(m.physics);
    if (m.ball.owner === p) m.ball.owner = null;
    // Keeper sent off: bring on the reserve keeper if possible, otherwise an outfield player goes in goal.
    if (p.isGK) {
      const team = p.team;
      const reserve = team.bench.find((b) => b.data.position === 'GK');
      const outfield = [...team.players].sort((a, b) => a.energy - b.energy)[0];
      if (reserve && outfield && team.subsUsed < team.maxSubs) {
        outfield.role = 'GK';
        outfield.slot = 0;
        m.pendingAISubs.delete(outfield);
        team.substitute(outfield, reserve);
        reserve.isGK = true;
        reserve.role = 'GK';
        reserve.slot = 0;
        reserve.createBody(m.physics);
        if (outfield.body) outfield.removeBody(m.physics);
      } else if (outfield) {
        outfield.isGK = true;
        outfield.role = 'GK';
        outfield.slot = 0;
      }
    }
  }
}
