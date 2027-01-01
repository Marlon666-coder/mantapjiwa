import type { TeamData } from '../../data/types';
import { teamRatings } from '../../data/ratings';
import { Crest } from './Crest';

export function KitSwatch({ team, kit, size = 26 }: { team: TeamData; kit: 'home' | 'away'; size?: number }) {
  const k = team.kits[kit];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M8 3 L4 6 L6 9 L8 8 V21 H16 V8 L18 9 L20 6 L16 3 Q12 5 8 3 Z" fill={k.primary} stroke="rgba(0,0,0,0.3)" strokeWidth="0.5" />
      {k.pattern === 'stripes' && (
        <g fill={k.secondary}>
          <rect x="9" y="5" width="1.4" height="16" />
          <rect x="13.6" y="5" width="1.4" height="16" />
        </g>
      )}
      {k.pattern === 'hoops' && (
        <g fill={k.secondary}>
          <rect x="7" y="10" width="10" height="2" />
          <rect x="7" y="15" width="10" height="2" />
        </g>
      )}
      {k.pattern === 'sash' && <path d="M8 8 L16 19" stroke={k.secondary} strokeWidth="2.2" />}
      {k.pattern === 'halves' && <path d="M12 5 V21 H16 V8 L18 9 L20 6 L16 3 Q14 4 12 5 Z" fill={k.secondary} />}
    </svg>
  );
}

export function TeamRow({ team, kit, selected, onClick, dim }: { team: TeamData; kit?: 'home' | 'away'; selected?: boolean; onClick?: () => void; dim?: boolean }) {
  const r = teamRatings(team);
  return (
    <button
      onClick={onClick}
      disabled={dim}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        width: '100%',
        padding: '10px 12px',
        borderRadius: 10,
        background: selected ? `linear-gradient(90deg, ${hexA(team.kits.home.accent, 0.22)}, rgba(255,255,255,0.04))` : 'rgba(255,255,255,0.03)',
        border: `1px solid ${selected ? hexA(team.kits.home.accent, 0.5) : 'var(--border)'}`,
        textAlign: 'left',
        opacity: dim ? 0.4 : 1,
      }}
    >
      <Crest crest={team.crest} size={30} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontFamily: 'var(--head)', fontSize: 17, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{team.name}</div>
        <div style={{ fontSize: 11, color: 'var(--muted)' }}>{team.nickname} · {team.formation}</div>
      </div>
      {kit && <KitSwatch team={team} kit={kit} />}
      <span style={{ fontFamily: 'var(--head)', fontWeight: 800, fontSize: 20, color: ratingColor(r.ovr) }}>{r.ovr}</span>
    </button>
  );
}

export function ratingColor(ovr: number): string {
  if (ovr >= 82) return '#2ee6a6';
  if (ovr >= 76) return '#8bd34f';
  if (ovr >= 70) return '#f5c518';
  return '#e0a44f';
}

function hexA(hex: string, a: number): string {
  const v = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${a})`;
}
