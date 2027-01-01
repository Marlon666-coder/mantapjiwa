import { useMemo, useState } from 'react';
import { ArrowLeftRight, Play, Shuffle } from 'lucide-react';
import type { AppStore } from '../../app/AppStore';
import { DIFFICULTY_PARAMS } from '../../data/difficulty';
import { MATCH_STADIUMS, stadiumById } from '../../data/stadiums';
import type { Difficulty, TimeOfDay } from '../../data/types';
import type { Side } from '../../sim/types';
import { Button, Panel, ScreenHeader, Segmented } from '../components/ui';
import { Crest } from '../components/Crest';
import { KitSwatch, TeamRow, ratingColor } from '../components/TeamBadge';
import { teamRatings, bestPlayers, playerDisplayName } from '../../data/ratings';

export function QuickMatch({ app }: { app: AppStore }) {
  const teams = app.allTeams();
  const [homeId, setHomeId] = useState(app.save.get().favoriteTeamId ?? teams[0].id);
  const [awayId, setAwayId] = useState(teams[1].id === (app.save.get().favoriteTeamId ?? teams[0].id) ? teams[2].id : teams[1].id);
  const [humanSide, setHumanSide] = useState<Side | null>(0);
  const [stadiumId, setStadiumId] = useState(MATCH_STADIUMS[0].id);
  const [time, setTime] = useState<TimeOfDay>('night');
  const [difficulty, setDifficulty] = useState<Difficulty>(app.settings.difficulty);
  const [picking, setPicking] = useState<'home' | 'away' | null>(null);

  const home = app.team(homeId)!;
  const away = app.team(awayId)!;

  const swap = () => {
    setHomeId(awayId);
    setAwayId(homeId);
    if (humanSide !== null) setHumanSide((humanSide === 0 ? 1 : 0) as Side);
  };

  const randomise = () => {
    const shuffled = [...teams].sort(() => Math.random() - 0.5);
    setHomeId(shuffled[0].id);
    setAwayId(shuffled[1].id);
    setStadiumId(MATCH_STADIUMS[Math.floor(Math.random() * MATCH_STADIUMS.length)].id);
  };

  const start = async () => {
    if (!app.audio.isStarted) await app.audio.start();
    app.audio.setSettings(app.settings.audio);
    app.updateSettings((s) => (s.difficulty = difficulty));
    const config = app.quickMatchConfig(homeId, awayId, humanSide, stadiumId, time, difficulty);
    config.competition = 'Exhibition';
    app.startMatch({
      config,
      returnTo: 'quickMatch',
      title: `${home.shortName} vs ${away.shortName}`,
      onComplete: (res) => {
        app.save.recordResult(
          { date: Date.now(), homeId, awayId, homeName: home.name, awayName: away.name, score: res.score, mode: 'Quick Match', competition: 'Exhibition' },
          humanSide,
        );
      },
    });
  };

  return (
    <Screen title="Quick Match" app={app}>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)', gap: 14, alignItems: 'stretch' }}>
        <TeamCard app={app} teamId={homeId} kit="home" side="HOME" onPick={() => setPicking('home')} />
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 10 }}>
          <Button variant="ghost" onClick={swap} title="Swap home/away" style={{ padding: 10 }}>
            <ArrowLeftRight size={18} />
          </Button>
          <Button variant="ghost" onClick={randomise} title="Randomise" style={{ padding: 10 }}>
            <Shuffle size={18} />
          </Button>
        </div>
        <TeamCard app={app} teamId={awayId} kit="away" side="AWAY" onPick={() => setPicking('away')} />
      </div>

      <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', marginTop: 16 }}>
        <Panel style={{ padding: 16 }}>
          <Label>You control</Label>
          <Segmented
            options={[
              { value: 'h', label: home.shortName },
              { value: 'a', label: away.shortName },
              { value: 'n', label: 'Watch' },
            ]}
            value={humanSide === 0 ? 'h' : humanSide === 1 ? 'a' : 'n'}
            onChange={(v) => setHumanSide(v === 'h' ? 0 : v === 'a' ? 1 : null)}
          />
        </Panel>
        <Panel style={{ padding: 16 }}>
          <Label>Difficulty</Label>
          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as Difficulty)}
            style={selectStyle}
          >
            {(Object.keys(DIFFICULTY_PARAMS) as Difficulty[]).map((d) => (
              <option key={d} value={d}>
                {DIFFICULTY_PARAMS[d].label}
              </option>
            ))}
          </select>
        </Panel>
        <Panel style={{ padding: 16 }}>
          <Label>Time of day</Label>
          <Segmented
            options={[
              { value: 'day', label: 'Day' },
              { value: 'sunset', label: 'Sunset' },
              { value: 'night', label: 'Night' },
            ]}
            value={time}
            onChange={(v) => setTime(v as TimeOfDay)}
          />
        </Panel>
        <Panel style={{ padding: 16 }}>
          <Label>Stadium</Label>
          <select value={stadiumId} onChange={(e) => setStadiumId(e.target.value)} style={selectStyle}>
            {MATCH_STADIUMS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {(s.capacity / 1000).toFixed(0)}k
              </option>
            ))}
          </select>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>{stadiumById(stadiumId).description}</div>
        </Panel>
      </div>

      <div style={{ marginTop: 18, display: 'flex', justifyContent: 'center' }}>
        <Button variant="primary" onClick={start} style={{ fontSize: 22, padding: '14px 48px' }} disabled={homeId === awayId}>
          <Play size={20} style={{ verticalAlign: '-3px', marginRight: 8 }} /> Kick Off
        </Button>
      </div>

      {picking && (
        <TeamPicker
          app={app}
          exclude={picking === 'home' ? awayId : homeId}
          current={picking === 'home' ? homeId : awayId}
          onSelect={(id) => {
            if (picking === 'home') setHomeId(id);
            else setAwayId(id);
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </Screen>
  );
}

function TeamCard({ app, teamId, kit, side, onPick }: { app: AppStore; teamId: string; kit: 'home' | 'away'; side: string; onPick: () => void }) {
  const team = app.team(teamId)!;
  const r = teamRatings(team);
  const stars = bestPlayers(team, 3);
  return (
    <Panel style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--muted)', fontSize: 12, letterSpacing: '0.15em' }}>
        <span>{side}</span>
        <KitSwatch team={team} kit={kit} />
      </div>
      <button onClick={onPick} style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <Crest crest={team.crest} size={64} />
        <div style={{ textAlign: 'left' }}>
          <div style={{ fontFamily: 'var(--head)', fontSize: 26, lineHeight: 1 }}>{team.name}</div>
          <div style={{ color: 'var(--muted)', fontSize: 13 }}>{team.city}</div>
        </div>
      </button>
      <div style={{ display: 'flex', gap: 8, fontSize: 12, color: 'var(--muted)' }}>
        <RatingPill label="ATT" value={r.att} />
        <RatingPill label="MID" value={r.mid} />
        <RatingPill label="DEF" value={r.def} />
        <RatingPill label="OVR" value={r.ovr} strong />
      </div>
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
        {stars.map((p) => (
          <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '2px 0' }}>
            <span style={{ color: 'var(--muted)' }}>{p.number} {playerDisplayName(p)}</span>
            <span className="mono">{p.position}</span>
          </div>
        ))}
      </div>
      <Button variant="ghost" onClick={onPick} style={{ padding: '8px' }}>
        Change team
      </Button>
    </Panel>
  );
}

function RatingPill({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, background: 'rgba(0,0,0,0.25)', borderRadius: 8, padding: '5px 0' }}>
      <span style={{ fontSize: 10 }}>{label}</span>
      <span style={{ fontFamily: 'var(--head)', fontWeight: 800, fontSize: strong ? 20 : 16, color: ratingColor(value) }}>{value}</span>
    </span>
  );
}

export function TeamPicker({ app, exclude, current, onSelect, onClose }: { app: AppStore; exclude?: string; current?: string; onSelect: (id: string) => void; onClose: () => void }) {
  const [sort, setSort] = useState<'rating' | 'name' | 'tier'>('rating');
  const teams = useMemo(() => {
    const arr = [...app.allTeams()];
    if (sort === 'rating') arr.sort((a, b) => teamRatings(b).ovr - teamRatings(a).ovr);
    else if (sort === 'name') arr.sort((a, b) => a.name.localeCompare(b.name));
    else arr.sort((a, b) => a.tier - b.tier || teamRatings(b).ovr - teamRatings(a).ovr);
    return arr;
  }, [app, sort]);
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(5,8,14,0.8)', display: 'grid', placeItems: 'center', zIndex: 60, padding: 16 }} onClick={onClose}>
      <div style={{ width: 'min(94vw, 520px)', maxHeight: '86vh', background: 'var(--panel-solid)', border: '1px solid var(--border)', borderRadius: 16, display: 'flex', flexDirection: 'column' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ padding: 16, display: 'flex', alignItems: 'center', gap: 12, borderBottom: '1px solid var(--border)' }}>
          <h2 style={{ fontSize: 22, flex: 1 }}>Select team</h2>
          <Segmented options={[{ value: 'rating', label: 'OVR' }, { value: 'tier', label: 'Tier' }, { value: 'name', label: 'A-Z' }]} value={sort} onChange={(v) => setSort(v)} style={{ width: 180 }} />
        </div>
        <div className="scroll" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto' }}>
          {teams.map((t) => (
            <TeamRow key={t.id} team={t} selected={t.id === current} dim={t.id === exclude} onClick={() => t.id !== exclude && onSelect(t.id)} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 12, color: 'var(--muted)', letterSpacing: '0.12em', marginBottom: 8 }}>{children}</div>;
}

export function Screen({ title, app, children, right }: { title: string; app: AppStore; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="scroll fade-in" style={{ position: 'absolute', inset: 0, padding: 'calc(var(--sat) + 20px) clamp(16px, 4vw, 48px) calc(var(--sab) + 24px)', overflowY: 'auto' }}>
      <div style={{ maxWidth: 1080, margin: '0 auto' }}>
        <ScreenHeader title={title} onBack={() => app.go('menu')} right={right} />
        {children}
      </div>
    </div>
  );
}

export const selectStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: 10,
  background: 'rgba(0,0,0,0.3)',
  color: 'var(--text)',
  border: '1px solid var(--border)',
  fontFamily: 'var(--body)',
  fontSize: 14,
};
