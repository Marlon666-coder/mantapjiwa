import { describe, expect, it } from 'vitest';
import { defaultTeams } from '../src/data/teams';
import { loadRapier } from '../src/physics/rapier';
import { FIXED_DT, PITCH } from '../src/sim/constants';
import { MatchEngine } from '../src/sim/MatchEngine';
import { passAccuracy } from '../src/sim/MatchStats';

/** Diagnostic run: prints event breakdowns to tune gameplay. Always passes unless NaN. */
describe('diagnostics', () => {
  it('event breakdown', async () => {
    const R = await loadRapier();
    const teams = defaultTeams();
    const counts: Record<string, number> = {};
    const inc = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);
    let totalGoals = 0;
    const shotDist: number[] = [];
    for (const seed of [5, 6]) {
      const m = new MatchEngine(R, {
        home: teams[seed % 16], away: teams[(seed + 3) % 16], homeKit: 'home', awayKit: 'away', humanSide: null,
        difficulty: 'professional', halfMinutes: 3, stadiumId: 'garuda-arena', timeOfDay: 'night', mode: 'quick',
        knockout: false, offside: true, injuries: true, cards: true, seed, skipIntro: true,
      });
      m.replaysEnabled = false;
      m.events.on('kick', (e) => inc(`kick:${e.kind}`));
      m.events.on('out', (e) => inc(`out:${e.type}`));
      m.events.on('save', (e) => inc(`save:${e.type}`));
      m.events.on('post', () => inc('post'));
      m.events.on('foul', () => inc('foul'));
      m.events.on('offside', () => inc('offside'));
      m.events.on('tackle', (e) => inc(`tackle:${e.slide ? 'slide' : 'stand'}:${e.success ? 'won' : 'lost'}`));
      m.events.on('card', (e) => inc(`card:${e.color}`));
      m.events.on('goal', () => inc('goal'));
      m.events.on('shot', (e) => {
        shotDist.push(Math.round(Math.hypot(e.player.team.oppGoalX - e.player.pos.x, e.player.pos.z)));
      });
      let steps = 0;
      const zone = [0, 0, 0];
      while (!m.finished && steps < 60 * 60 * 20) {
        m.step(FIXED_DT);
        if (m.phase === 'play') zone[Math.min(2, Math.floor((m.ball.pos.x + 52.5) / 35))]++;
        const o = m.ball.owner;
        if (o && m.phase === 'play') {
          const d = o.team.depthOf(o.pos.x);
          if (d > 75) m.count('carrier:final3rd');
          else if (d > 35) m.count('carrier:mid');
          else m.count('carrier:own3rd');
        }
        if (m.phase === 'halftime') m.startSecondHalf();
        steps++;
      }
      totalGoals += m.teams[0].score + m.teams[1].score;
      console.log('debug', JSON.stringify(m.debug));
      console.log('ball thirds (home->away):', zone.map((z) => Math.round(z / 60)).join(' / '));
      const [a, b] = m.stats;
      console.log(`seed ${seed}: ${m.teams[0].score}-${m.teams[1].score} shots ${a.shots}/${a.shotsOnTarget} ${b.shots}/${b.shotsOnTarget} pass% ${passAccuracy(a)} ${passAccuracy(b)} xg ${a.xg.toFixed(1)} ${b.xg.toFixed(1)}`);
      expect(Number.isFinite(m.ball.pos.x)).toBe(true);
      m.dispose();
    }
    shotDist.sort((x, y) => x - y);
    console.log('counts', JSON.stringify(counts, null, 0));
    console.log('shot distances', shotDist.join(','));
    console.log('goals', totalGoals, 'pitch', PITCH.length);
  });
});
