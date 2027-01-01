import { Vector3 } from 'three';
import { clamp, headingFromDir } from '../core/math';
import { PITCH } from './constants';
import type { SimPlayer } from './Player';
import type { SimTeam } from './Team';

function face(p: SimPlayer, tx: number, tz: number): number {
  return headingFromDir(tx - p.pos.x, tz - p.pos.z);
}

function place(p: SimPlayer, x: number, z: number, lookX: number, lookZ: number): void {
  const cx = clamp(x, -PITCH.halfL + 0.5, PITCH.halfL - 0.5);
  const cz = clamp(z, -PITCH.halfW + 0.5, PITCH.halfW - 0.5);
  p.resetForRestart();
  p.teleport(cx, cz, headingFromDir(lookX - cx, lookZ - cz));
}

/** Pick the best player for a set piece by a scoring function. */
export function pickTaker(team: SimTeam, score: (p: SimPlayer) => number, allowGK = false): SimPlayer {
  let best: SimPlayer | null = null;
  let bs = -Infinity;
  for (const p of team.players) {
    if (!p.onPitch || (p.isGK && !allowGK)) continue;
    const s = score(p);
    if (s > bs) {
      bs = s;
      best = p;
    }
  }
  return best ?? team.players[0];
}

/** Both teams in their own half. `kicking` team's taker stands on the centre spot. */
export function arrangeKickoff(kicking: SimTeam): SimPlayer {
  const other = kicking.opponent;
  const tmp = new Vector3();
  let taker: SimPlayer | null = null;
  // Taker = most advanced central player.
  let best = -Infinity;
  for (const p of kicking.players) {
    const slot = kicking.formation.slots[p.slot];
    if (!slot) continue;
    const s = slot.x * 2 - Math.abs(slot.z);
    if (s > best && !p.isGK) {
      best = s;
      taker = p;
    }
  }
  for (const team of [kicking, other]) {
    for (const p of team.players) {
      const slot = team.formation.slots[p.slot];
      if (!slot) continue;
      let xn = Math.min(0.47, slot.x * 0.78 + (slot.role === 'GK' ? 0 : 0.02));
      if (slot.role === 'GK') xn = 0.02;
      team.toWorld(xn, slot.z * 0.92, tmp);
      if (team !== kicking) {
        // Stay outside the centre circle.
        const d = Math.hypot(tmp.x, tmp.z);
        if (d < PITCH.centerRadius + 0.6) {
          const k = (PITCH.centerRadius + 0.8) / Math.max(0.1, d);
          tmp.x *= k;
          tmp.z *= k;
          if ((tmp.x - team.ownGoalX) * team.dir > PITCH.halfL - 0.5) tmp.x = -team.dir * 0.6;
        }
      }
      place(p, tmp.x, tmp.z, 0, tmp.z * 0.3);
    }
  }
  const t = taker ?? kicking.players[kicking.players.length - 1];
  place(t, -kicking.dir * 0.45, 0.35, kicking.dir * 10, 0);
  // Support player just behind.
  const support = kicking.players.find((p) => p !== t && kicking.formation.slots[p.slot]?.role !== 'GK' && (kicking.formation.slots[p.slot]?.role === 'ST' || kicking.formation.slots[p.slot]?.role === 'AM' || kicking.formation.slots[p.slot]?.role === 'CM'));
  if (support) place(support, -kicking.dir * 6, -2.5, 0, 0);
  return t;
}

export function arrangeCorner(attack: SimTeam, spot: Vector3): SimPlayer {
  const defend = attack.opponent;
  const gx = attack.oppGoalX;
  const d = attack.dir;
  const nearZ = Math.sign(spot.z) || 1;
  const taker = pickTaker(attack, (p) => p.pas * 1.2 + (p.role === 'W' || p.role === 'WM' ? 8 : 0) - (p.role === 'CB' ? 30 : 0));
  // Attackers: tall players in the box.
  const boxSpots: [number, number][] = [
    [gx - d * 5.5, nearZ * 2.5],
    [gx - d * 7.5, -nearZ * 3],
    [gx - d * 10.5, nearZ * 0.5],
    [gx - d * 8.5, nearZ * 6.5],
    [gx - d * 12.5, -nearZ * 5],
    [gx - d * 18, nearZ * 4],
    [gx - d * 19, -nearZ * 9],
  ];
  const attackers = attack.players
    .filter((p) => p !== taker && !p.isGK)
    .sort((a, b) => b.heightM * 100 + b.phy * 0.5 - (a.heightM * 100 + a.phy * 0.5));
  attackers.forEach((p, i) => {
    if (i < boxSpots.length) {
      const [x, z] = boxSpots[i];
      place(p, x, z, gx, 0);
    } else {
      // Rest defend the counter.
      place(p, -d * 8 + d * i, (i % 2 === 0 ? 1 : -1) * 10, gx, 0);
    }
  });
  const gk = attack.goalkeeper;
  if (gk) place(gk, attack.ownGoalX + d * 16, 0, 0, 0);
  place(taker, spot.x + d * 0.6, spot.z + nearZ * 0.6, gx - d * 11, 0);

  // Defenders: mark box attackers, one at near post, one at edge, one up front.
  const defenders = defend.players.filter((p) => !p.isGK).sort((a, b) => b.def - a.def);
  const dGoal = defend.ownGoalX;
  const dd = defend.dir;
  let di = 0;
  const marked = attackers.slice(0, 6);
  for (const a of marked) {
    const p = defenders[di++];
    if (!p) break;
    place(p, a.pos.x + dd * 0.9, a.pos.z + (a.pos.z > 0 ? -0.5 : 0.5), spot.x, spot.z);
  }
  const zonal: [number, number][] = [
    [dGoal + dd * 0.8, nearZ * 3.2],
    [dGoal + dd * 5.5, nearZ * 5],
    [dGoal + dd * 19, 0],
    [-dd * 3, nearZ * 8],
  ];
  for (const [x, z] of zonal) {
    const p = defenders[di++];
    if (!p) break;
    place(p, x, z, spot.x, spot.z);
  }
  const dgk = defend.goalkeeper;
  if (dgk) place(dgk, dGoal + dd * 0.6, nearZ * 0.5, spot.x, spot.z);
  return taker;
}

export function arrangeGoalKick(team: SimTeam, spot: Vector3): SimPlayer {
  const gk = team.goalkeeper ?? team.players[0];
  const tmp = new Vector3();
  for (const p of team.players) {
    const slot = team.formation.slots[p.slot];
    if (!slot) continue;
    team.toWorld(Math.min(0.55, slot.x * 0.85 + 0.04), slot.z * 1.05, tmp);
    place(p, tmp.x, tmp.z, 0, 0);
  }
  place(gk, spot.x - team.dir * 0.8, spot.z, 0, 0);
  const opp = team.opponent;
  for (const p of opp.players) {
    const slot = opp.formation.slots[p.slot];
    if (!slot) continue;
    opp.toWorld(Math.min(0.7, slot.x + 0.1), slot.z, tmp);
    // Stay out of the penalty area.
    const depthInOurBox = (tmp.x - team.ownGoalX) * team.dir;
    if (depthInOurBox < PITCH.boxDepth + 1.5 && !p.isGK) tmp.x = team.ownGoalX + team.dir * (PITCH.boxDepth + 2 + (p.slot % 4) * 0.8);
    place(p, tmp.x, tmp.z, spot.x, spot.z);
  }
  return gk;
}

/** Returns the taker. `wall` players are set for dangerous free kicks. */
export function arrangeFreeKick(team: SimTeam, spot: Vector3, direct: boolean): { taker: SimPlayer; wall: SimPlayer[] } {
  const opp = team.opponent;
  const gx = team.oppGoalX;
  const distGoal = Math.hypot(gx - spot.x, spot.z);
  const dangerous = direct && distGoal < 34 && Math.abs(spot.z) < 26;
  const taker = dangerous ? pickTaker(team, (p) => p.sho * 0.6 + p.pas * 0.5) : pickTaker(team, (p) => p.pas - Math.hypot(p.pos.x - spot.x, p.pos.z - spot.z) * 0.8);
  const tmp = new Vector3();
  const wall: SimPlayer[] = [];

  if (dangerous) {
    // Attackers into the box.
    const spots: [number, number][] = [
      [gx - team.dir * 9, -4],
      [gx - team.dir * 8, 3],
      [gx - team.dir * 12, 0.5],
      [gx - team.dir * 11, 7],
      [gx - team.dir * 14, -8],
    ];
    const others = team.players.filter((p) => p !== taker && !p.isGK).sort((a, b) => b.heightM - a.heightM);
    others.forEach((p, i) => {
      if (i < spots.length) place(p, spots[i][0], spots[i][1], gx, 0);
      else place(p, -team.dir * 5 + team.dir * i * 2, (i % 2 ? 1 : -1) * 12, gx, 0);
    });
    const gk = team.goalkeeper;
    if (gk) place(gk, team.ownGoalX + team.dir * 18, 0, 0, 0);
    place(taker, spot.x - team.dir * 1.6, spot.z + (spot.z > 0 ? 0.6 : -0.6), gx, 0);

    // Wall: 9.15 m from the ball on the line to the goal centre, shifted to the near post.
    const wallSize = distGoal < 20 ? 5 : distGoal < 26 ? 4 : 3;
    const toGoalX = gx - spot.x;
    const toGoalZ = -spot.z;
    const l = Math.hypot(toGoalX, toGoalZ) || 1;
    const ux = toGoalX / l;
    const uz = toGoalZ / l;
    const px = -uz;
    const pz = ux;
    const nearShift = spot.z > 0 ? 0.35 : -0.35;
    const defs = opp.players.filter((p) => !p.isGK).sort((a, b) => a.def - b.def);
    for (let i = 0; i < wallSize && i < defs.length; i++) {
      const off = (i - (wallSize - 1) / 2) * 0.62 + nearShift * (wallSize * 0.5);
      const x = spot.x + ux * 9.15 + px * off;
      const z = spot.z + uz * 9.15 + pz * off;
      place(defs[i], x, z, spot.x, spot.z);
      wall.push(defs[i]);
    }
    const rest = opp.players.filter((p) => !p.isGK && !wall.includes(p));
    const attackersInBox = others.slice(0, 5);
    rest.forEach((p, i) => {
      const a = attackersInBox[i];
      if (a) place(p, a.pos.x - team.dir * -0.8, a.pos.z + 0.6, spot.x, spot.z);
      else place(p, opp.ownGoalX + opp.dir * 22, (i % 2 ? 1 : -1) * 6, spot.x, spot.z);
    });
    const ogk = opp.goalkeeper;
    if (ogk) place(ogk, opp.ownGoalX + opp.dir * 0.7, spot.z > 0 ? -1.2 : 1.2, spot.x, spot.z);
  } else {
    // Simple restart: keep shape around the ball, opponents 9.15 m away.
    for (const t of [team, opp]) {
      for (const p of t.players) {
        const slot = t.formation.slots[p.slot];
        if (!slot) continue;
        const ballDepth = t.depthOf(spot.x) / PITCH.length;
        const xn = clamp(slot.x + (ballDepth - 0.45) * 0.6, 0.02, 0.92);
        t.toWorld(p.isGK ? 0.03 : xn, slot.z, tmp);
        tmp.z = tmp.z * 0.85 + spot.z * 0.15;
        if (t === opp) {
          const d = Math.hypot(tmp.x - spot.x, tmp.z - spot.z);
          if (d < 9.5) {
            const k = 9.6 / Math.max(0.1, d);
            tmp.x = spot.x + (tmp.x - spot.x) * k;
            tmp.z = spot.z + (tmp.z - spot.z) * k;
          }
        }
        place(p, tmp.x, tmp.z, spot.x, spot.z);
      }
    }
    place(taker, spot.x - team.dir * 1.0, spot.z, gx, 0);
  }
  return { taker, wall };
}

export function arrangePenalty(team: SimTeam, taker: SimPlayer | null, shootout = false): SimPlayer {
  const opp = team.opponent;
  const gx = team.oppGoalX;
  const spotX = gx - team.dir * PITCH.penaltySpot;
  const t = taker ?? pickTaker(team, (p) => p.sho * 1.0 + p.phy * 0.2);
  const arcX = gx - team.dir * (PITCH.boxDepth + 2.5);
  let i = 0;
  for (const tm of [team, opp]) {
    for (const p of tm.players) {
      if (p === t || (p.isGK && p.team === opp)) continue;
      if (shootout) {
        // Everyone waits in the centre circle.
        const a = (i++ / 20) * Math.PI * 2;
        place(p, Math.cos(a) * 4, Math.sin(a) * 4, 0, 0);
      } else if (p.isGK) {
        place(p, p.team.ownGoalX + p.team.dir * 14, 0, spotX, 0);
      } else {
        const lateral = ((i++ % 10) - 4.5) * 2.2;
        place(p, arcX - team.dir * (i % 3) * 1.2, lateral + (lateral > 0 ? 7 : -7) * 0.4, gx, 0);
      }
    }
  }
  place(t, spotX - team.dir * 2.2, 0.6, gx, 0);
  const gk = opp.goalkeeper;
  if (gk) place(gk, gx - team.dir * 0.2, 0, spotX, 0);
  return t;
}

export function clearTakerSpace(team: SimTeam, spot: Vector3, radius: number): void {
  for (const p of team.opponent.players) {
    const dx = p.pos.x - spot.x;
    const dz = p.pos.z - spot.z;
    const d = Math.hypot(dx, dz);
    if (d < radius) {
      const k = (radius + 0.3) / Math.max(0.1, d);
      let nx = spot.x + dx * k;
      let nz = spot.z + dz * k;
      nx = clamp(nx, -PITCH.halfL + 1, PITCH.halfL - 1);
      nz = clamp(nz, -PITCH.halfW + 1, PITCH.halfW - 1);
      p.teleport(nx, nz, face(p, spot.x, spot.z));
    }
  }
}
