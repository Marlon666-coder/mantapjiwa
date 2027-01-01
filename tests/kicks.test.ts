import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { defaultTeams } from '../src/data/teams';
import { loadRapier } from '../src/physics/rapier';
import { FIXED_DT, PITCH } from '../src/sim/constants';
import { computeKick } from '../src/sim/Kicks';
import { MatchEngine } from '../src/sim/MatchEngine';
import type { KickRequest, MatchConfig } from '../src/sim/types';

function cfg(): MatchConfig {
  const t = defaultTeams();
  return {
    home: t[0], away: t[1], homeKit: 'home', awayKit: 'away', humanSide: null, difficulty: 'professional', halfMinutes: 3,
    stadiumId: 'garuda-arena', timeOfDay: 'night', mode: 'quick', knockout: false, offside: false, injuries: false, cards: false, seed: 1, skipIntro: true,
  };
}

/** Fires a kick with the real Rapier ball and returns where it crosses x = lineX (or where it stops). */
async function fire(req: KickRequest, from: Vector3, lineX: number, noError = true) {
  const R = await loadRapier();
  const m = new MatchEngine(R, cfg());
  const kicker = m.teams[0].players[9];
  const ctx = { pressure: 0, passErr: noError ? 0 : 1, shotErr: noError ? 0 : 1, bodyAngle: 0, firstTime: false, ballHeight: 0 };
  const rng = new Rng(3);
  const res = computeKick(kicker, req, from, ctx, rng);
  // Move everybody away.
  for (const t of m.teams) for (const p of t.players) p.teleport(0, 60, 0);
  m.ball.place(from);
  m.ball.unfreeze();
  m.ball.kick(res.vel, res.spin);
  let cross: Vector3 | null = null;
  let t = 0;
  for (let i = 0; i < 600; i++) {
    const prev = m.ball.pos.clone();
    m.ball.preStep(FIXED_DT);
    m.physics.step();
    m.ball.postStep();
    t += FIXED_DT;
    if ((prev.x - lineX) * (m.ball.pos.x - lineX) <= 0 && prev.x !== m.ball.pos.x) {
      const u = (lineX - prev.x) / (m.ball.pos.x - prev.x);
      cross = prev.clone().lerp(m.ball.pos, u);
      break;
    }
  }
  const out = { vel: res.vel.clone(), cross, t, end: m.ball.pos.clone() };
  m.dispose();
  return out;
}

describe('kick solvers', () => {
  it('straight driven shot hits the aimed point', async () => {
    for (const [dist, z0, tz, ty, power] of [
      [18, 0, 2.5, 0.5, 0.7],
      [22, 8, -2.8, 1.8, 0.8],
      [12, -4, 3, 1.2, 0.5],
    ]) {
      const from = new Vector3(PITCH.halfL - dist, 0.11, z0);
      const target = new Vector3(PITCH.halfL + 0.3, ty, tz);
      const r = await fire({ kind: 'shot', target, receiver: null, power, curve: 0 }, from, PITCH.halfL);
      console.log(`shot d=${dist} aim (${tz}, ${ty}) -> cross ${r.cross?.z.toFixed(2)}, ${r.cross?.y.toFixed(2)} speed ${r.vel.length().toFixed(1)} t=${r.t.toFixed(2)}`);
      expect(r.cross).not.toBeNull();
      // Within ~0.75 m at the goal line (the driven ball drifts slightly from spin/drag).
      expect(Math.abs((r.cross as Vector3).z - tz)).toBeLessThan(0.75);
      expect(Math.abs((r.cross as Vector3).y - ty)).toBeLessThan(0.75);
    }
  });

  it('finesse shot curls onto target', async () => {
    const from = new Vector3(PITCH.halfL - 20, 0.11, 10);
    const target = new Vector3(PITCH.halfL + 0.3, 1.2, -2.8);
    for (const curve of [1, -1]) {
      const r = await fire({ kind: 'finesse', target, receiver: null, power: 0.7, curve }, from, PITCH.halfL);
      console.log(`finesse curve=${curve} -> cross ${r.cross?.z.toFixed(2)}, ${r.cross?.y.toFixed(2)}`);
      expect(r.cross).not.toBeNull();
      expect(Math.abs((r.cross as Vector3).z - target.z)).toBeLessThan(0.9);
    }
  });

  it('ground pass arrives at the target', async () => {
    for (const d of [8, 15, 25, 35]) {
      const from = new Vector3(0, 0.11, 0);
      const target = new Vector3(d, 0, 0);
      const r = await fire({ kind: 'pass', target, receiver: null, power: 0.5, curve: 0 }, from, d);
      console.log(`pass d=${d} v0=${r.vel.length().toFixed(1)} t=${r.t.toFixed(2)} cross=${r.cross ? 'yes' : 'no'} end=${r.end.x.toFixed(1)}`);
      expect(r.cross).not.toBeNull();
    }
  });

  it('lofted pass lands near the target', async () => {
    for (const d of [20, 35, 50]) {
      const from = new Vector3(0, 0.11, 0);
      const target = new Vector3(d, 0, 0);
      const R = await loadRapier();
      const m = new MatchEngine(R, cfg());
      const kicker = m.teams[0].players[5];
      const res = computeKick(kicker, { kind: 'lob', target, receiver: null, power: 0.5, curve: 0 }, from, { pressure: 0, passErr: 0, shotErr: 0, bodyAngle: 0, firstTime: false, ballHeight: 0 }, new Rng(1));
      for (const t of m.teams) for (const p of t.players) p.teleport(0, 60, 0);
      m.ball.place(from);
      m.ball.kick(res.vel, res.spin);
      let landX = NaN;
      let wasAir = false;
      for (let i = 0; i < 600; i++) {
        m.ball.preStep(FIXED_DT);
        m.physics.step();
        m.ball.postStep();
        if (m.ball.height > 0.3) wasAir = true;
        if (wasAir && m.ball.height < 0.6 && m.ball.vel.y < 0) {
          landX = m.ball.pos.x;
          break;
        }
      }
      console.log(`lob d=${d} lands at ${landX.toFixed(1)} v0=${res.vel.length().toFixed(1)}`);
      expect(Math.abs(landX - d)).toBeLessThan(Math.max(3, d * 0.12));
      m.dispose();
    }
  });
});
