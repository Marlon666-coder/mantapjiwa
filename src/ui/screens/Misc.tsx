import { useState } from 'react';
import type { AppStore } from '../../app/AppStore';
import { teamRatings } from '../../data/ratings';
import { Button, Panel } from '../components/ui';
import { Crest } from '../components/Crest';
import { Screen, TeamPicker } from './QuickMatch';
import { TeamRow } from '../components/TeamBadge';

export function Statistics({ app }: { app: AppStore }) {
  const d = app.save.get();
  const s = d.stats;
  const winPct = s.played ? Math.round((s.wins / s.played) * 100) : 0;
  return (
    <Screen title="Statistics" app={app}>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', marginBottom: 20 }}>
        <Stat label="Played" value={s.played} />
        <Stat label="Wins" value={s.wins} color="var(--accent)" />
        <Stat label="Draws" value={s.draws} />
        <Stat label="Losses" value={s.losses} color="var(--danger)" />
        <Stat label="Win %" value={`${winPct}%`} />
        <Stat label="Goals for" value={s.goalsFor} />
        <Stat label="Goals against" value={s.goalsAgainst} />
        <Stat label="Trophies" value={s.tournamentsWon} color="var(--gold)" />
      </div>
      <h3 style={{ fontSize: 20, marginBottom: 10 }}>Recent matches</h3>
      <Panel style={{ padding: 0, overflow: 'hidden' }}>
        {d.history.length === 0 && <div style={{ padding: 20, color: 'var(--muted)' }}>No matches played yet. Start a Quick Match to build your history.</div>}
        {[...d.history].reverse().slice(0, 20).map((h, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderTop: i ? '1px solid var(--border)' : 'none' }}>
            <span style={{ fontSize: 11, color: 'var(--dim)', width: 90 }}>{h.competition ?? h.mode}</span>
            <span style={{ flex: 1, textAlign: 'right' }}>{h.homeName}</span>
            <span className="mono" style={{ fontFamily: 'var(--head)', fontWeight: 800, fontSize: 18, minWidth: 54, textAlign: 'center' }}>{h.score[0]} - {h.score[1]}</span>
            <span style={{ flex: 1 }}>{h.awayName}</span>
            <span style={{ fontSize: 11, color: 'var(--dim)', width: 70, textAlign: 'right' }}>{new Date(h.date).toLocaleDateString()}</span>
          </div>
        ))}
      </Panel>
    </Screen>
  );
}

function Stat({ label, value, color }: { label: string; value: number | string; color?: string }) {
  return (
    <Panel style={{ padding: 16, textAlign: 'center' }}>
      <div style={{ fontFamily: 'var(--head)', fontWeight: 800, fontSize: 34, color: color ?? 'var(--text)' }}>{value}</div>
      <div style={{ fontSize: 12, color: 'var(--muted)', letterSpacing: '0.08em' }}>{label.toUpperCase()}</div>
    </Panel>
  );
}

export function Profile({ app }: { app: AppStore }) {
  const [, force] = useState(0);
  const d = app.save.get();
  const [picking, setPicking] = useState(false);
  const fav = d.favoriteTeamId ? app.team(d.favoriteTeamId) : null;
  return (
    <Screen title="Profile" app={app}>
      {picking && <TeamPicker app={app} current={d.favoriteTeamId ?? undefined} onSelect={(id) => { app.save.update((x) => (x.favoriteTeamId = id)); setPicking(false); force((n) => n + 1); }} onClose={() => setPicking(false)} />}
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
        <Panel style={{ padding: 18 }}>
          <h3 style={{ fontSize: 20, marginBottom: 14 }}>Manager</h3>
          <label style={{ fontSize: 12, color: 'var(--muted)' }}>Display name</label>
          <input
            value={d.profileName}
            maxLength={24}
            onChange={(e) => { app.save.update((x) => (x.profileName = e.target.value)); force((n) => n + 1); }}
            style={{ width: '100%', marginTop: 6, padding: '10px 12px', borderRadius: 10, background: 'rgba(0,0,0,0.3)', color: 'var(--text)', border: '1px solid var(--border)', fontSize: 15 }}
          />
          <div style={{ marginTop: 18, fontSize: 13, color: 'var(--muted)' }}>
            {d.stats.played} matches · {d.stats.wins}W {d.stats.draws}D {d.stats.losses}L
          </div>
        </Panel>
        <Panel style={{ padding: 18 }}>
          <h3 style={{ fontSize: 20, marginBottom: 14 }}>Favourite club</h3>
          {fav ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <Crest crest={fav.crest} size={56} />
              <div>
                <div style={{ fontFamily: 'var(--head)', fontSize: 22 }}>{fav.name}</div>
                <div style={{ color: 'var(--muted)', fontSize: 13 }}>OVR {teamRatings(fav).ovr}</div>
              </div>
            </div>
          ) : (
            <div style={{ color: 'var(--muted)', fontSize: 14 }}>No favourite selected.</div>
          )}
          <div style={{ marginTop: 16 }}>
            <Button onClick={() => setPicking(true)}>Choose favourite</Button>
          </div>
        </Panel>
      </div>
    </Screen>
  );
}

export function StatisticsOrProfile() {
  return null;
}

export function TeamLeagueList({ app, onPick, current }: { app: AppStore; onPick: (id: string) => void; current?: string }) {
  const teams = [...app.allTeams()].sort((a, b) => teamRatings(b).ovr - teamRatings(a).ovr);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {teams.map((t) => (
        <TeamRow key={t.id} team={t} selected={t.id === current} onClick={() => onPick(t.id)} />
      ))}
    </div>
  );
}
