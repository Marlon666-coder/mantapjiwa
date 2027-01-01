import { useState } from 'react';
import { Play, Trophy } from 'lucide-react';
import type { AppStore } from '../../app/AppStore';
import { Rng } from '../../core/rng';
import { Tournament, stageName, type Fixture } from '../../modes/Tournament';
import type { MatchConfig } from '../../sim/types';
import { MATCH_STADIUMS } from '../../data/stadiums';
import { Button, Panel, Segmented } from '../components/ui';
import { Crest } from '../components/Crest';
import { Screen, TeamPicker } from './QuickMatch';

export function TournamentSetup({ app }: { app: AppStore }) {
  const existing = app.save.get().tournament;
  const [teamId, setTeamId] = useState(app.save.get().favoriteTeamId ?? app.allTeams()[0].id);
  const [format, setFormat] = useState<'cup' | 'groups' | 'league'>('cup');
  const [size, setSize] = useState(8);
  const [picking, setPicking] = useState(false);
  const team = app.team(teamId)!;

  if (existing) return <TournamentHub app={app} />;

  const create = () => {
    const pool = [...app.allTeams()];
    const chosen = [team, ...pool.filter((t) => t.id !== teamId).sort(() => Math.random() - 0.5).slice(0, size - 1)];
    const save = Tournament.create(
      format === 'league' ? 'Premier Cup League' : format === 'groups' ? 'Continental Cup' : 'Knockout Cup',
      chosen,
      teamId,
      format,
      app.settings.difficulty,
      Math.floor(Math.random() * 1e9),
    );
    app.save.update((d) => (d.tournament = save));
    app.go('tournamentHub');
  };

  return (
    <Screen title="Tournament" app={app}>
      {picking && <TeamPicker app={app} current={teamId} onSelect={(id) => { setTeamId(id); setPicking(false); }} onClose={() => setPicking(false)} />}
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
        <Panel style={{ padding: 18 }}>
          <h3 style={{ fontSize: 20, marginBottom: 12 }}>Your club</h3>
          <button onClick={() => setPicking(true)} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Crest crest={team.crest} size={48} />
            <span style={{ fontFamily: 'var(--head)', fontSize: 22 }}>{team.name}</span>
          </button>
          <div style={{ marginTop: 12 }}><Button variant="ghost" onClick={() => setPicking(true)}>Change</Button></div>
        </Panel>
        <Panel style={{ padding: 18 }}>
          <h3 style={{ fontSize: 20, marginBottom: 12 }}>Format</h3>
          <Segmented options={[{ value: 'cup', label: 'Knockout' }, { value: 'groups', label: 'Groups+KO' }, { value: 'league', label: 'League' }]} value={format} onChange={(v) => setFormat(v)} />
          <div style={{ marginTop: 16, fontSize: 12, color: 'var(--muted)' }}>Teams</div>
          <Segmented
            style={{ marginTop: 6 }}
            options={format === 'league' ? [{ value: '6', label: '6' }, { value: '8', label: '8' }, { value: '10', label: '10' }] : [{ value: '4', label: '4' }, { value: '8', label: '8' }, { value: '16', label: '16' }]}
            value={String(size)}
            onChange={(v) => setSize(parseInt(v))}
          />
        </Panel>
      </div>
      <div style={{ marginTop: 20, textAlign: 'center' }}>
        <Button variant="primary" onClick={create} style={{ fontSize: 20, padding: '12px 40px' }}>
          <Trophy size={18} style={{ verticalAlign: '-3px', marginRight: 8 }} /> Create tournament
        </Button>
      </div>
    </Screen>
  );
}

export function TournamentHub({ app }: { app: AppStore }) {
  const [, force] = useState(0);
  const save = app.save.get().tournament;
  if (!save) {
    app.go('tournamentSetup');
    return null;
  }
  const tour = new Tournament(save, app.teamsById());
  const userNext = tour.nextUserFixture();
  const champion = tour.champion;

  const playNext = () => {
    if (!userNext) return;
    const home = app.team(userNext.homeId)!;
    const away = app.team(userNext.awayId)!;
    const humanSide = userNext.homeId === save.userTeamId ? 0 : 1;
    const stadium = MATCH_STADIUMS[Math.floor(Math.random() * MATCH_STADIUMS.length)].id;
    const config: MatchConfig = {
      home,
      away,
      homeKit: app.teamKitChoice(home.id),
      awayKit: app.teamKitChoice(away.id) === 'home' ? 'away' : 'home',
      humanSide,
      difficulty: save.difficulty as MatchConfig['difficulty'],
      halfMinutes: app.settings.halfMinutes,
      stadiumId: stadium,
      timeOfDay: 'night',
      mode: 'tournament',
      knockout: save.format !== 'league' && save.stageIndex >= (save.format === 'groups' ? 1 : 0),
      offside: app.settings.offside,
      injuries: app.settings.injuries,
      cards: app.settings.cards,
      competition: `${save.name} · ${userNext.stage}`,
      seed: Math.floor(Math.random() * 1e9),
    };
    app.startMatch({
      config,
      returnTo: 'tournamentHub',
      title: `${home.shortName} vs ${away.shortName}`,
      onComplete: (res) => {
        const t = new Tournament(app.save.get().tournament!, app.teamsById());
        t.recordResult(userNext.id, res.score, res.shootout ?? undefined);
        t.simulateAround(new Rng(Math.floor(Math.random() * 1e9)));
        app.save.update((d) => (d.tournament = t.save));
        app.save.recordResult({ date: Date.now(), homeId: home.id, awayId: away.id, homeName: home.name, awayName: away.name, score: res.score, mode: 'Tournament', competition: save.name }, humanSide);
        if (t.champion === save.userTeamId) app.save.update((d) => d.stats.tournamentsWon++);
      },
    });
  };

  const simRound = () => {
    const t = new Tournament(app.save.get().tournament!, app.teamsById());
    // Simulate the user match too (auto-result).
    const next = t.nextUserFixture();
    if (next) {
      const rng = new Rng(Math.floor(Math.random() * 1e9));
      const home = app.team(next.homeId)!;
      const away = app.team(next.awayId)!;
      const rh = home.tier;
      const ra = away.tier;
      const gh = rng.poisson(Math.max(0.3, 1.4 + (ra - rh) * 0.2));
      const ga = rng.poisson(Math.max(0.3, 1.4 + (rh - ra) * 0.2));
      let shootout: [number, number] | undefined;
      let score: [number, number] = [gh, ga];
      if (save.format !== 'league' && gh === ga) {
        shootout = [rng.chance(0.5) ? 4 : 3, rng.chance(0.5) ? 3 : 4];
        if (shootout[0] === shootout[1]) shootout[0]++;
      }
      t.recordResult(next.id, score, shootout);
    }
    t.simulateAround(new Rng(Math.floor(Math.random() * 1e9)));
    app.save.update((d) => (d.tournament = t.save));
    force((n) => n + 1);
  };

  return (
    <Screen
      title={save.name}
      app={app}
      right={<Button variant="danger" onClick={() => { if (confirm('Abandon this tournament?')) { app.save.update((d) => (d.tournament = null)); app.go('tournamentSetup'); } }}>Abandon</Button>}
    >
      {champion ? (
        <Panel style={{ padding: 30, textAlign: 'center', marginBottom: 18 }}>
          <Trophy size={48} style={{ color: 'var(--gold)' }} />
          <h2 style={{ fontSize: 34, marginTop: 10 }}>{tour.teamName(champion)}</h2>
          <div style={{ color: 'var(--muted)' }}>Champions{champion === save.userTeamId ? ' — congratulations!' : ''}</div>
          <div style={{ marginTop: 16 }}>
            <Button variant="primary" onClick={() => { app.save.update((d) => (d.tournament = null)); app.go('tournamentSetup'); }}>New tournament</Button>
          </div>
        </Panel>
      ) : userNext ? (
        <Panel style={{ padding: 20, marginBottom: 18, display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>NEXT FIXTURE · {userNext.stage}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
              <Crest crest={app.team(userNext.homeId)!.crest} size={32} />
              <span style={{ fontFamily: 'var(--head)', fontSize: 22 }}>{app.team(userNext.homeId)!.shortName}</span>
              <span style={{ color: 'var(--dim)' }}>vs</span>
              <span style={{ fontFamily: 'var(--head)', fontSize: 22 }}>{app.team(userNext.awayId)!.shortName}</span>
              <Crest crest={app.team(userNext.awayId)!.crest} size={32} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <Button onClick={simRound}>Simulate</Button>
            <Button variant="primary" onClick={playNext}><Play size={16} style={{ verticalAlign: '-2px', marginRight: 6 }} />Play</Button>
          </div>
        </Panel>
      ) : (
        <Panel style={{ padding: 20, marginBottom: 18, textAlign: 'center' }}>
          <Button variant="primary" onClick={simRound}>Advance tournament</Button>
        </Panel>
      )}

      {save.standings.length > 0 && save.standings[0].length > 0 && (
        <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', marginBottom: 18 }}>
          {save.standings.map((table, gi) => (
            <Panel key={gi} style={{ padding: 14 }}>
              {save.standings.length > 1 && <div style={{ fontFamily: 'var(--head)', fontSize: 16, marginBottom: 8 }}>Group {String.fromCharCode(65 + gi)}</div>}
              <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
                <thead><tr style={{ color: 'var(--muted)', textAlign: 'left' }}><th style={{ padding: 4 }}>Team</th><th style={cc}>P</th><th style={cc}>W</th><th style={cc}>D</th><th style={cc}>L</th><th style={cc}>GD</th><th style={cc}>Pts</th></tr></thead>
                <tbody>
                  {table.map((row, i) => (
                    <tr key={row.teamId} style={{ borderTop: '1px solid var(--border)', background: row.teamId === save.userTeamId ? 'rgba(46,230,166,0.08)' : undefined }}>
                      <td style={{ padding: 4 }}>{i + 1}. {app.team(row.teamId)?.shortName ?? row.teamId}</td>
                      <td style={cc} className="mono">{row.played}</td><td style={cc} className="mono">{row.won}</td><td style={cc} className="mono">{row.drawn}</td><td style={cc} className="mono">{row.lost}</td>
                      <td style={cc} className="mono">{row.gf - row.ga}</td><td style={cc} className="mono"><strong>{row.points}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          ))}
        </div>
      )}

      <Bracket tour={tour} app={app} userId={save.userTeamId} />
    </Screen>
  );
}

function Bracket({ tour, app, userId }: { tour: Tournament; app: AppStore; userId: string }) {
  const save = tour.save;
  const rounds = [...new Set(save.fixtures.map((f) => f.round))].sort((a, b) => a - b);
  if (save.format === 'league') {
    const played = save.fixtures.filter((f) => f.score);
    return (
      <Panel style={{ padding: 14 }}>
        <h3 style={{ fontSize: 18, marginBottom: 10 }}>Results</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 300, overflowY: 'auto' }} className="scroll">
          {played.slice(-20).reverse().map((f) => <FixtureRow key={f.id} f={f} app={app} userId={userId} />)}
        </div>
      </Panel>
    );
  }
  return (
    <div style={{ display: 'flex', gap: 14, overflowX: 'auto', paddingBottom: 8 }} className="scroll">
      {rounds.map((rd) => {
        const fixtures = save.fixtures.filter((f) => f.round === rd);
        return (
          <div key={rd} style={{ minWidth: 220 }}>
            <div style={{ fontFamily: 'var(--head)', fontSize: 15, color: 'var(--muted)', marginBottom: 8 }}>{fixtures[0]?.stage ?? stageName(fixtures.length * 2)}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {fixtures.map((f) => <FixtureRow key={f.id} f={f} app={app} userId={userId} card />)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function FixtureRow({ f, app, userId, card }: { f: Fixture; app: AppStore; userId: string; card?: boolean }) {
  const involvesUser = f.homeId === userId || f.awayId === userId;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 6, padding: card ? '8px 10px' : '4px 6px', background: card ? (involvesUser ? 'rgba(46,230,166,0.1)' : 'rgba(255,255,255,0.03)') : undefined, border: card ? '1px solid var(--border)' : undefined, borderRadius: 8, fontSize: 13 }}>
      <span style={{ textAlign: 'right', fontWeight: f.score && f.score[0] > f.score[1] ? 700 : 400 }}>{app.team(f.homeId)?.shortName ?? f.homeId}</span>
      <span className="mono" style={{ minWidth: 40, textAlign: 'center', color: f.score ? 'var(--text)' : 'var(--dim)' }}>{f.score ? `${f.score[0]}-${f.score[1]}` : 'vs'}{f.shootout ? `(${f.shootout[0]}-${f.shootout[1]})` : ''}</span>
      <span style={{ fontWeight: f.score && f.score[1] > f.score[0] ? 700 : 400 }}>{app.team(f.awayId)?.shortName ?? f.awayId}</span>
    </div>
  );
}

const cc: React.CSSProperties = { padding: 4, textAlign: 'center' };
