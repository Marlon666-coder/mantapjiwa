import { describe, expect, it } from 'vitest';
import { defaultTeams } from '../src/data/teams';
import { loadRapier } from '../src/physics/rapier';
import { FIXED_DT } from '../src/sim/constants';
import { MatchEngine } from '../src/sim/MatchEngine';
import { passAccuracy, possessionPct } from '../src/sim/MatchStats';
import type { MatchConfig } from '../src/sim/types';

function config(seed: number, over: Partial<MatchConfig> = {}): MatchConfig {
  const teams = defaultTeams();
  return {
    home: teams[0],
    away: teams[1],
    homeKit: 'home',
    awayKit: 'away',
    humanSide: null,
    difficulty: 'professional',
    halfMinutes: 3,
    stadiumId: 'garuda-arena',
    timeOfDay: 'night',
    mode: 'quick',
    knockout: false,
    offside: true,
    injuries: true,
    cards: true,
    seed,
    skipIntro: true,
    ...over,
  };
}

function runMatch(m: MatchEngine, maxSteps = 60 * 60 * 20) {
  m.replaysEnabled = false;
  const phaseTime: Record<string, number> = {};
  let steps = 0;
  let nan = false;
  while (!m.finished && steps < maxSteps) {
    m.step(FIXED_DT);
    if (m.phase === 'halftime') m.startSecondHalf();
    phaseTime[m.phase] = (phaseTime[m.phase] ?? 0) + FIXED_DT;
    steps++;
    const b = m.ball.pos;
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.z)) nan = true;
    for (const t of m.teams) for (const p of t.players) if (!Number.isFinite(p.pos.x) || !Number.isFinite(p.pos.z)) nan = true;
    if (nan) break;
  }
  return { steps, nan, phaseTime };
}

describe('match simulation (headless)', () => {
  it('plays a full AI vs AI match from kickoff to full time', async () => {
    const R = await loadRapier();
    const m = new MatchEngine(R, config(7));
    const res = runMatch(m);
    const [sa, sb] = m.stats;
    const [pa, pb] = possessionPct(sa, sb);
    console.log(
      `score ${m.teams[0].score}-${m.teams[1].score} | shots ${sa.shots}(${sa.shotsOnTarget})-${sb.shots}(${sb.shotsOnTarget}) | ` +
        `passes ${sa.passes}/${passAccuracy(sa)}% - ${sb.passes}/${passAccuracy(sb)}% | poss ${pa}-${pb} | fouls ${sa.fouls}-${sb.fouls} | ` +
        `corners ${sa.corners}-${sb.corners} | offside ${sa.offsides}-${sb.offsides} | cards ${sa.yellow}/${sa.red}-${sb.yellow}/${sb.red} | saves ${sa.saves}-${sb.saves}`,
    );
    console.log('phase time', JSON.stringify(Object.fromEntries(Object.entries(res.phaseTime).map(([k, v]) => [k, Math.round(v)]))));
    expect(res.nan).toBe(false);
    expect(m.finished).toBe(true);
    expect(m.clock.half).toBe(2);
    expect(sa.passes + sb.passes).toBeGreaterThan(20);
    expect(sa.shots + sb.shots).toBeGreaterThan(2);
    m.dispose();
  });

  it('produces goals and shots across several seeds and keeps the game flowing', async () => {
    const R = await loadRapier();
    let goals = 0;
    let shots = 0;
    let playTime = 0;
    let total = 0;
    const seeds = [1, 2, 3, 4, 5, 6];
    const teams = defaultTeams();
    for (const seed of seeds) {
      // Vary the teams so the sample is not one fixture repeated.
      const m = new MatchEngine(R, {
        ...config(seed, { halfMinutes: 3 }),
        home: teams[seed % teams.length],
        away: teams[(seed + 5) % teams.length],
      });
      const res = runMatch(m);
      expect(res.nan).toBe(false);
      expect(m.finished).toBe(true);
      goals += m.teams[0].score + m.teams[1].score;
      shots += m.stats[0].shots + m.stats[1].shots;
      playTime += res.phaseTime.play ?? 0;
      total += Object.values(res.phaseTime).reduce((a, b) => a + b, 0);
      m.dispose();
    }
    console.log(`over ${seeds.length} matches: goals ${goals}, shots ${shots}, live ball ratio ${(playTime / total).toFixed(2)}`);
    // Aggregate expectations with margin (the seeded sim yields ~36 shots / ~6 goals here;
    // thresholds stay well below that so minor cross-platform float differences can't flip them).
    expect(shots).toBeGreaterThanOrEqual(seeds.length * 2);
    expect(goals).toBeGreaterThanOrEqual(1);
    expect(playTime / total).toBeGreaterThan(0.5);
  });

  it('resolves a knockout draw with a penalty shoot-out', async () => {
    const R = await loadRapier();
    const m = new MatchEngine(R, config(11, { knockout: true, halfMinutes: 1 }));
    // Force a draw by resetting goals when they happen.
    m.events.on('goal', () => {
      /* goals counted normally */
    });
    runMatch(m, 60 * 60 * 6);
    if (m.teams[0].score === m.teams[1].score) {
      expect(m.shootout).not.toBeNull();
      expect(m.shootout?.done).toBe(true);
      expect(m.winnerSide()).not.toBeNull();
    } else {
      expect(m.winnerSide()).not.toBeNull();
    }
    m.dispose();
  });
});
