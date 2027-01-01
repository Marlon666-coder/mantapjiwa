import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { AppStore } from '../../app/AppStore';
import { FORMATIONS, FORMATION_IDS, positionFit } from '../../data/formations';
import type { FormationId, PlayerData, TeamData, Tactics } from '../../data/types';
import { overallFor, playerDisplayName, playerOverall, teamRatings } from '../../data/ratings';
import { PITCH } from '../../sim/constants';
import { Button, Panel, Segmented } from '../components/ui';
import { Crest } from '../components/Crest';
import { Screen, TeamPicker, selectStyle } from './QuickMatch';
import { ratingColor } from '../components/TeamBadge';

export function TeamSelect({ app }: { app: AppStore }) {
  const [picking, setPicking] = useState(false);
  const firstId = app.save.get().favoriteTeamId ?? app.allTeams()[0].id;
  const [teamId, setTeamId] = useState(firstId);
  return (
    <>
      {picking && <TeamPicker app={app} current={teamId} onSelect={(id) => { setTeamId(id); setPicking(false); }} onClose={() => setPicking(false)} />}
      <TeamManagement app={app} teamId={teamId} onChangeTeam={() => setPicking(true)} />
    </>
  );
}

function TeamManagement({ app, teamId, onChangeTeam }: { app: AppStore; teamId: string; onChangeTeam: () => void }) {
  const team = app.team(teamId)!;
  const [, force] = useState(0);
  const rerender = () => force((n) => n + 1);
  const [tab, setTab] = useState<'lineup' | 'tactics' | 'squad'>('lineup');
  const [selected, setSelected] = useState<string | null>(null);
  const [kit, setKit] = useState<'home' | 'away'>(app.teamKitChoice(teamId));

  const byId = new Map(team.squad.map((p) => [p.id, p]));
  const formation = FORMATIONS[team.formation];

  const persist = () => {
    app.saveTeamEdit(teamId, kit);
    rerender();
  };

  const setFormation = (f: FormationId) => {
    team.formation = f;
    // Re-assign best fitting players to each slot keeping current players where possible.
    const slots = FORMATIONS[f].slots;
    const pool = [...team.lineup];
    const newLineup: string[] = [];
    for (const slot of slots) {
      let bestId = pool[0];
      let bs = -1;
      for (const id of pool) {
        const p = byId.get(id);
        if (!p) continue;
        const s = overallFor(p.attrs, slot.position) * positionFit(p.position, slot.position);
        if (s > bs) {
          bs = s;
          bestId = id;
        }
      }
      newLineup.push(bestId);
      pool.splice(pool.indexOf(bestId), 1);
    }
    team.lineup = newLineup;
    persist();
  };

  const swapInto = (slotIndex: number, playerId: string) => {
    const existingSlot = team.lineup.indexOf(playerId);
    const current = team.lineup[slotIndex];
    team.lineup[slotIndex] = playerId;
    if (existingSlot >= 0) team.lineup[existingSlot] = current;
    setSelected(null);
    persist();
  };

  const onPlayerClick = (playerId: string, slotIndex: number | null) => {
    if (selected === null) {
      setSelected(playerId);
    } else if (selected === playerId) {
      setSelected(null);
    } else if (slotIndex !== null) {
      swapInto(slotIndex, selected);
    } else {
      // Clicking a bench player with a starter selected: bring bench in for the selected starter's slot.
      const slot = team.lineup.indexOf(selected);
      if (slot >= 0) swapInto(slot, playerId);
      else setSelected(playerId);
    }
  };

  const reset = () => {
    app.resetTeam(teamId);
    rerender();
  };

  const r = teamRatings(team);

  return (
    <Screen
      title="Team Management"
      app={app}
      right={
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Button variant="ghost" onClick={reset} title="Reset to default"><RotateCcw size={16} /></Button>
          <Button variant="ghost" onClick={onChangeTeam}>Change club</Button>
        </div>
      }
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 14 }}>
        <Crest crest={team.crest} size={54} />
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: 'var(--head)', fontSize: 26 }}>{team.name}</div>
          <div style={{ color: 'var(--muted)', fontSize: 13 }}>OVR {r.ovr} · ATT {r.att} · MID {r.mid} · DEF {r.def}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 11, color: 'var(--muted)' }}>KIT</div>
          <Segmented options={[{ value: 'home', label: 'Home' }, { value: 'away', label: 'Away' }]} value={kit} onChange={(v) => { setKit(v); app.saveTeamEdit(teamId, v); }} style={{ width: 150 }} />
        </div>
      </div>

      <Segmented
        options={[{ value: 'lineup', label: 'Lineup' }, { value: 'tactics', label: 'Tactics' }, { value: 'squad', label: 'Squad' }]}
        value={tab}
        onChange={setTab}
        style={{ maxWidth: 360, marginBottom: 16 }}
      />

      {tab === 'lineup' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 1fr) 320px', gap: 16, alignItems: 'start' }}>
          <Panel style={{ padding: 12 }}>
            <div style={{ display: 'flex', gap: 10, marginBottom: 10, alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>Formation</span>
              <select value={team.formation} onChange={(e) => setFormation(e.target.value as FormationId)} style={{ ...selectStyle, width: 160 }}>
                {FORMATION_IDS.map((f) => (
                  <option key={f} value={f}>{FORMATIONS[f].name}</option>
                ))}
              </select>
            </div>
            <Pitch team={team} byId={byId} selected={selected} onSlotClick={(i, id) => onPlayerClick(id, i)} />
            <div style={{ fontSize: 12, color: 'var(--muted)', textAlign: 'center', marginTop: 8 }}>Tap a player, then tap another to swap positions.</div>
          </Panel>
          <Panel style={{ padding: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8, letterSpacing: '0.1em' }}>SUBSTITUTES</div>
            <div className="scroll" style={{ maxHeight: 420, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {team.squad.filter((p) => !team.lineup.includes(p.id)).map((p) => (
                <PlayerChip key={p.id} player={p} selected={selected === p.id} captain={p.id === team.captainId} onClick={() => onPlayerClick(p.id, null)} />
              ))}
            </div>
          </Panel>
        </div>
      )}

      {tab === 'tactics' && <TacticsPanel team={team} onChange={persist} formation={formation.name} />}
      {tab === 'squad' && <SquadTable team={team} captainId={team.captainId} onCaptain={(id) => { team.captainId = id; persist(); }} />}
    </Screen>
  );
}

function Pitch({ team, byId, selected, onSlotClick }: { team: TeamData; byId: Map<string, PlayerData>; selected: string | null; onSlotClick: (slotIndex: number, playerId: string) => void }) {
  const formation = FORMATIONS[team.formation];
  const W = 300;
  const H = (W * PITCH.width) / PITCH.length * 1.15;
  return (
    <div style={{ position: 'relative', width: '100%', aspectRatio: `${PITCH.width} / ${PITCH.length}`, maxWidth: 360, margin: '0 auto', background: 'linear-gradient(0deg, #0c3a1d, #104a26)', borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border)' }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
        <rect x={6} y={6} width={W - 12} height={H - 12} fill="none" stroke="rgba(255,255,255,0.25)" />
        <line x1={6} y1={H / 2} x2={W - 6} y2={H / 2} stroke="rgba(255,255,255,0.18)" />
        <circle cx={W / 2} cy={H / 2} r={28} fill="none" stroke="rgba(255,255,255,0.18)" />
        <rect x={W / 2 - 55} y={6} width={110} height={44} fill="none" stroke="rgba(255,255,255,0.18)" />
        <rect x={W / 2 - 55} y={H - 50} width={110} height={44} fill="none" stroke="rgba(255,255,255,0.18)" />
      </svg>
      {formation.slots.map((slot, i) => {
        const id = team.lineup[i];
        const p = byId.get(id);
        if (!p) return null;
        // Our own half is the bottom (attack upward).
        const x = (0.5 + (slot.z * 0.42)) * 100;
        const y = (1 - slot.x * 1.02) * 100;
        const fit = positionFit(p.position, slot.position);
        return (
          <button
            key={i}
            onClick={() => onSlotClick(i, id)}
            style={{
              position: 'absolute',
              left: `${x}%`,
              top: `${y}%`,
              transform: 'translate(-50%, -50%)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 2,
            }}
          >
            <span
              style={{
                width: 34,
                height: 34,
                borderRadius: '50%',
                background: selected === id ? '#fff' : team.kits.home.primary,
                color: selected === id ? '#000' : team.kits.home.number,
                border: `2px solid ${fit < 0.9 ? 'var(--warn)' : 'rgba(255,255,255,0.6)'}`,
                display: 'grid',
                placeItems: 'center',
                fontFamily: 'var(--head)',
                fontWeight: 800,
                fontSize: 15,
              }}
            >
              {p.number}
            </span>
            <span style={{ fontSize: 9, background: 'rgba(0,0,0,0.6)', padding: '1px 4px', borderRadius: 4, whiteSpace: 'nowrap', maxWidth: 70, overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.lastName}</span>
          </button>
        );
      })}
    </div>
  );
}

function PlayerChip({ player, selected, captain, onClick }: { player: PlayerData; selected: boolean; captain: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 10px', borderRadius: 8, background: selected ? 'rgba(46,230,166,0.2)' : 'rgba(255,255,255,0.03)', border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`, textAlign: 'left' }}>
      <span className="mono" style={{ width: 22, textAlign: 'center', color: 'var(--muted)' }}>{player.number}</span>
      <span style={{ flex: 1 }}>{playerDisplayName(player)} {captain && <span style={{ color: 'var(--gold)', fontSize: 11 }}>(C)</span>}</span>
      <span style={{ fontSize: 11, color: 'var(--muted)' }}>{player.position}</span>
      <span style={{ fontFamily: 'var(--head)', fontWeight: 800, color: ratingColor(playerOverall(player)) }}>{playerOverall(player)}</span>
    </button>
  );
}

function TacticsPanel({ team, onChange, formation }: { team: TeamData; onChange: () => void; formation: string }) {
  const [, f] = useState(0);
  const set = <K extends keyof Tactics>(k: K, v: Tactics[K]) => {
    team.tactics[k] = v;
    f((n) => n + 1);
    onChange();
  };
  const row = (label: string, k: keyof Tactics, opts: { value: string; label: string }[]) => (
    <div style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>{label}</div>
      <Segmented options={opts as never} value={team.tactics[k] as string} onChange={(v) => set(k, v as never)} />
    </div>
  );
  return (
    <Panel style={{ padding: 18, maxWidth: 520 }}>
      <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14 }}>Formation: <strong style={{ color: 'var(--text)' }}>{formation}</strong></div>
      {row('Style', 'style', [{ value: 'possession', label: 'Possession' }, { value: 'balanced', label: 'Balanced' }, { value: 'direct', label: 'Direct' }, { value: 'counter', label: 'Counter' }])}
      {row('Pressing', 'pressing', [{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }])}
      {row('Defensive line', 'defensiveLine', [{ value: 'deep', label: 'Deep' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }])}
      {row('Width', 'width', [{ value: 'narrow', label: 'Narrow' }, { value: 'normal', label: 'Normal' }, { value: 'wide', label: 'Wide' }])}
      {row('Tempo', 'tempo', [{ value: 'slow', label: 'Slow' }, { value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }])}
    </Panel>
  );
}

function SquadTable({ team, captainId, onCaptain }: { team: TeamData; captainId: string; onCaptain: (id: string) => void }) {
  const players = [...team.squad].sort((a, b) => playerOverall(b) - playerOverall(a));
  return (
    <Panel style={{ padding: 0, overflow: 'hidden' }}>
      <div className="scroll" style={{ maxHeight: 520, overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ position: 'sticky', top: 0, background: 'var(--panel-solid)', textAlign: 'left', color: 'var(--muted)' }}>
              <th style={th}>#</th><th style={th}>Name</th><th style={th}>Pos</th><th style={th}>Age</th><th style={thC}>OVR</th>
              <th style={thC}>PAC</th><th style={thC}>SHO</th><th style={thC}>PAS</th><th style={thC}>DRI</th><th style={thC}>DEF</th><th style={thC}>PHY</th><th style={th}>C</th>
            </tr>
          </thead>
          <tbody>
            {players.map((p) => (
              <tr key={p.id} style={{ borderTop: '1px solid var(--border)' }}>
                <td style={{ ...td, color: 'var(--muted)' }} className="mono">{p.number}</td>
                <td style={td}>{playerDisplayName(p)}</td>
                <td style={{ ...td, color: 'var(--muted)' }}>{p.position}</td>
                <td style={tdC} className="mono">{p.age}</td>
                <td style={{ ...tdC, fontFamily: 'var(--head)', fontWeight: 800, color: ratingColor(playerOverall(p)) }}>{playerOverall(p)}</td>
                <td style={tdC} className="mono">{p.attrs.pac}</td>
                <td style={tdC} className="mono">{p.attrs.sho}</td>
                <td style={tdC} className="mono">{p.attrs.pas}</td>
                <td style={tdC} className="mono">{p.attrs.dri}</td>
                <td style={tdC} className="mono">{p.attrs.def}</td>
                <td style={tdC} className="mono">{p.attrs.phy}</td>
                <td style={td}>
                  <input type="radio" name="captain" checked={captainId === p.id} onChange={() => onCaptain(p.id)} style={{ accentColor: 'var(--gold)' }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

const th: React.CSSProperties = { padding: '10px 10px', fontWeight: 600, fontSize: 11, letterSpacing: '0.05em' };
const thC: React.CSSProperties = { ...th, textAlign: 'center' };
const td: React.CSSProperties = { padding: '8px 10px' };
const tdC: React.CSSProperties = { ...td, textAlign: 'center' };
