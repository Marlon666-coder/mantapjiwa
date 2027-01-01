import { useState } from 'react';
import { Briefcase, Play } from 'lucide-react';
import type { AppStore } from '../../app/AppStore';
import { Career } from '../../modes/Career';
import { teamRatings } from '../../data/ratings';
import type { MatchConfig } from '../../sim/types';
import { MATCH_STADIUMS } from '../../data/stadiums';
import { Button, Panel } from '../components/ui';
import { Crest } from '../components/Crest';
import { Screen, TeamPicker } from './QuickMatch';

export function CareerSetup({ app }: { app: AppStore }) {
  const existing = app.save.get().career;
  const [clubId, setClubId] = useState(app.save.get().favoriteTeamId ?? app.allTeams()[0].id);
  const [name, setName] = useState(app.save.get().profileName);
  const [picking, setPicking] = useState(false);
  if (existing) return <CareerHub app={app} />;
  const club = app.team(clubId)!;

  const create = () => {
    const save = Career.create(name, clubId, app.allTeams(), app.settings.difficulty, Math.floor(Math.random() * 1e9));
    app.save.update((d) => (d.career = save));
    app.go('careerHub');
  };

  return (
    <Screen title="Career" app={app}>
      {picking && <TeamPicker app={app} current={clubId} onSelect={(id) => { setClubId(id); setPicking(false); }} onClose={() => setPicking(false)} />}
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
        <Panel style={{ padding: 18 }}>
          <h3 style={{ fontSize: 20, marginBottom: 12 }}>Manager</h3>
          <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} style={{ width: '100%', padding: '10px 12px', borderRadius: 10, background: 'rgba(0,0,0,0.3)', color: 'var(--text)', border: '1px solid var(--border)', fontSize: 15 }} />
        </Panel>
        <Panel style={{ padding: 18 }}>
          <h3 style={{ fontSize: 20, marginBottom: 12 }}>Club</h3>
          <button onClick={() => setPicking(true)} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Crest crest={club.crest} size={48} />
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontFamily: 'var(--head)', fontSize: 22 }}>{club.name}</div>
              <div style={{ color: 'var(--muted)', fontSize: 13 }}>OVR {teamRatings(club).ovr}</div>
            </div>
          </button>
        </Panel>
      </div>
      <div style={{ marginTop: 20, textAlign: 'center' }}>
        <Button variant="primary" onClick={create} style={{ fontSize: 20, padding: '12px 40px' }}>
          <Briefcase size={18} style={{ verticalAlign: '-3px', marginRight: 8 }} /> Start career
        </Button>
      </div>
    </Screen>
  );
}

export function CareerHub({ app }: { app: AppStore }) {
  const [, force] = useState(0);
  const save = app.save.get().career;
  if (!save) {
    app.go('careerSetup');
    return null;
  }
  const career = new Career(save, app.teamsById());
  const club = career.club!;
  const fixture = career.userFixtureThisWeek();
  const pos = career.userPosition();
  const finished = career.seasonFinished();

  const play = () => {
    if (!fixture) return;
    const humanSide = fixture.homeId === save.clubId ? 0 : 1;
    const home = app.team(fixture.homeId)!;
    const away = app.team(fixture.awayId)!;
    const config: MatchConfig = {
      home,
      away,
      homeKit: app.teamKitChoice(home.id),
      awayKit: app.teamKitChoice(away.id) === 'home' ? 'away' : 'home',
      humanSide,
      difficulty: save.difficulty as MatchConfig['difficulty'],
      halfMinutes: app.settings.halfMinutes,
      stadiumId: MATCH_STADIUMS[Math.floor(Math.random() * MATCH_STADIUMS.length)].id,
      timeOfDay: 'sunset',
      mode: 'career',
      knockout: false,
      offside: app.settings.offside,
      injuries: app.settings.injuries,
      cards: app.settings.cards,
      competition: `Season ${save.season} · Week ${save.week + 1}`,
      seed: Math.floor(Math.random() * 1e9),
    };
    app.startMatch({
      config,
      returnTo: 'careerHub',
      title: `${home.shortName} vs ${away.shortName}`,
      onComplete: (res) => {
        const c = new Career(app.save.get().career!, app.teamsById());
        const fx = c.userFixtureThisWeek();
        if (fx) c.completeWeek({ fixture: fx, score: res.score });
        app.save.update((d) => (d.career = c.save));
        app.save.recordResult({ date: Date.now(), homeId: home.id, awayId: away.id, homeName: home.name, awayName: away.name, score: res.score, mode: 'Career', competition: `Season ${save.season}` }, humanSide);
      },
    });
  };

  const simWeek = () => {
    const c = new Career(app.save.get().career!, app.teamsById());
    const fx = c.userFixtureThisWeek();
    c.completeWeek(fx ? { fixture: fx, score: simScore(c, fx) } : null);
    app.save.update((d) => (d.career = c.save));
    force((n) => n + 1);
  };

  return (
    <Screen
      title={`${club.name} · Season ${save.season}`}
      app={app}
      right={<Button variant="danger" onClick={() => { if (confirm('End this career?')) { app.save.update((d) => (d.career = null)); app.go('careerSetup'); } }}>End career</Button>}
    >
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', marginBottom: 16 }}>
        <Panel style={{ padding: 16 }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>LEAGUE POSITION</div>
          <div style={{ fontFamily: 'var(--head)', fontWeight: 800, fontSize: 38 }}>{pos}<span style={{ fontSize: 18, color: 'var(--muted)' }}> / {save.table.length}</span></div>
        </Panel>
        <Panel style={{ padding: 16 }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>OBJECTIVE</div>
          <div style={{ fontSize: 16, marginTop: 4 }}>{save.objective}</div>
        </Panel>
        <Panel style={{ padding: 16 }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>TRANSFER BUDGET</div>
          <div style={{ fontFamily: 'var(--head)', fontWeight: 800, fontSize: 28 }}>£{(save.budget / 1_000_000).toFixed(1)}M</div>
        </Panel>
      </div>

      {finished ? (
        <Panel style={{ padding: 20, marginBottom: 16, textAlign: 'center' }}>
          <h3 style={{ fontSize: 22 }}>Season {save.season - 1 >= 1 && save.history.length ? save.history[save.history.length - 1].season : save.season} complete</h3>
          {save.history.length > 0 && (
            <div style={{ color: 'var(--muted)', marginTop: 6 }}>
              Finished {save.history[save.history.length - 1].userPosition}
              {ordinal(save.history[save.history.length - 1].userPosition)} · Champions: {career.teamName(save.history[save.history.length - 1].champion)}
            </div>
          )}
          <div style={{ marginTop: 14 }}><Button variant="primary" onClick={() => force((n) => n + 1)}>Begin next season</Button></div>
        </Panel>
      ) : fixture ? (
        <Panel style={{ padding: 20, marginBottom: 16, display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>WEEK {save.week + 1} · {fixture.homeId === save.clubId ? 'HOME' : 'AWAY'}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
              <Crest crest={app.team(fixture.homeId)!.crest} size={32} />
              <span style={{ fontFamily: 'var(--head)', fontSize: 22 }}>{app.team(fixture.homeId)!.shortName}</span>
              <span style={{ color: 'var(--dim)' }}>vs</span>
              <span style={{ fontFamily: 'var(--head)', fontSize: 22 }}>{app.team(fixture.awayId)!.shortName}</span>
              <Crest crest={app.team(fixture.awayId)!.crest} size={32} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <Button onClick={simWeek}>Simulate</Button>
            <Button variant="primary" onClick={play}><Play size={16} style={{ verticalAlign: '-2px', marginRight: 6 }} />Play</Button>
          </div>
        </Panel>
      ) : (
        <Panel style={{ padding: 20, marginBottom: 16, textAlign: 'center' }}><Button variant="primary" onClick={simWeek}>Advance week</Button></Panel>
      )}

      <div style={{ display: 'grid', gap: 14, gridTemplateColumns: '2fr 1fr' }}>
        <Panel style={{ padding: 14 }}>
          <h3 style={{ fontSize: 18, marginBottom: 8 }}>League Table</h3>
          <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
            <thead><tr style={{ color: 'var(--muted)', textAlign: 'left' }}><th style={p4}>#</th><th style={p4}>Team</th><th style={cc}>P</th><th style={cc}>W</th><th style={cc}>D</th><th style={cc}>L</th><th style={cc}>GD</th><th style={cc}>Pts</th></tr></thead>
            <tbody>
              {save.table.map((row, i) => (
                <tr key={row.teamId} style={{ borderTop: '1px solid var(--border)', background: row.teamId === save.clubId ? 'rgba(46,230,166,0.1)' : undefined }}>
                  <td style={p4} className="mono">{i + 1}</td>
                  <td style={p4}>{app.team(row.teamId)?.shortName ?? row.teamId}</td>
                  <td style={cc} className="mono">{row.played}</td><td style={cc} className="mono">{row.won}</td><td style={cc} className="mono">{row.drawn}</td><td style={cc} className="mono">{row.lost}</td>
                  <td style={cc} className="mono">{row.gf - row.ga}</td><td style={cc} className="mono"><strong>{row.points}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <Panel style={{ padding: 14 }}>
          <h3 style={{ fontSize: 18, marginBottom: 8 }}>Top scorers</h3>
          {career.topScorers(8).map((s, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '4px 0', borderTop: i ? '1px solid var(--border)' : 'none' }}>
              <span>{s.name} <span style={{ color: 'var(--dim)' }}>{s.team}</span></span>
              <span className="mono"><strong>{s.goals}</strong></span>
            </div>
          ))}
          {career.topScorers(1).length === 0 && <div style={{ color: 'var(--muted)', fontSize: 13 }}>No goals yet.</div>}
        </Panel>
      </div>
    </Screen>
  );
}

function simScore(c: Career, fx: { homeId: string; awayId: string }): [number, number] {
  const home = c['teamsById' as keyof Career] as unknown as Map<string, import('../../data/types').TeamData>;
  void home;
  void fx;
  // Let Career handle AI sim by passing null; but the user fixture needs a score.
  // Simple heuristic here for "simulate my match".
  const r = Math.random();
  const a = Math.floor(Math.random() * 4);
  const b = Math.floor(Math.random() * 4);
  void r;
  return [a, b];
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0];
}

const cc: React.CSSProperties = { padding: 4, textAlign: 'center' };
const p4: React.CSSProperties = { padding: 4 };
