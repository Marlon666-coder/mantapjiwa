import type { PlayerAttributes, PlayerData, Position, TeamData } from './types';
import { FORMATIONS, positionFit } from './formations';

type Weights = Partial<Record<keyof PlayerAttributes, number>>;

const WEIGHTS: Record<Position, Weights> = {
  GK: { gk: 0.86, phy: 0.06, pas: 0.08 },
  CB: { def: 0.5, phy: 0.3, pas: 0.1, pac: 0.1 },
  LB: { def: 0.32, pac: 0.28, pas: 0.16, sta: 0.14, dri: 0.1 },
  RB: { def: 0.32, pac: 0.28, pas: 0.16, sta: 0.14, dri: 0.1 },
  LWB: { pac: 0.3, def: 0.24, pas: 0.18, sta: 0.16, dri: 0.12 },
  RWB: { pac: 0.3, def: 0.24, pas: 0.18, sta: 0.16, dri: 0.12 },
  CDM: { def: 0.36, pas: 0.26, phy: 0.22, sta: 0.16 },
  CM: { pas: 0.36, dri: 0.2, def: 0.14, sta: 0.16, sho: 0.14 },
  CAM: { pas: 0.34, dri: 0.32, sho: 0.24, pac: 0.1 },
  LM: { pac: 0.28, dri: 0.28, pas: 0.26, sho: 0.1, sta: 0.08 },
  RM: { pac: 0.28, dri: 0.28, pas: 0.26, sho: 0.1, sta: 0.08 },
  LW: { pac: 0.3, dri: 0.32, sho: 0.22, pas: 0.16 },
  RW: { pac: 0.3, dri: 0.32, sho: 0.22, pas: 0.16 },
  ST: { sho: 0.44, pac: 0.2, dri: 0.16, phy: 0.14, pas: 0.06 },
};

export function overallFor(attrs: PlayerAttributes, pos: Position): number {
  const w = WEIGHTS[pos];
  let sum = 0;
  let wsum = 0;
  for (const k of Object.keys(w) as (keyof PlayerAttributes)[]) {
    const wt = w[k] ?? 0;
    sum += attrs[k] * wt;
    wsum += wt;
  }
  return Math.round(sum / Math.max(0.0001, wsum));
}

export function playerOverall(p: PlayerData): number {
  return overallFor(p.attrs, p.position);
}

export function playerDisplayName(p: PlayerData): string {
  return `${p.firstName.charAt(0)}. ${p.lastName}`;
}

export function playerShirtName(p: PlayerData): string {
  return p.lastName.toUpperCase();
}

export interface TeamRatings {
  att: number;
  mid: number;
  def: number;
  ovr: number;
}

export function teamRatings(team: TeamData): TeamRatings {
  const formation = FORMATIONS[team.formation];
  const byId = new Map(team.squad.map((p) => [p.id, p] as const));
  const att: number[] = [];
  const mid: number[] = [];
  const def: number[] = [];
  const all: number[] = [];
  team.lineup.forEach((id, i) => {
    const p = byId.get(id);
    const slot = formation.slots[i];
    if (!p || !slot) return;
    const ovr = overallFor(p.attrs, slot.position) * positionFit(p.position, slot.position);
    all.push(ovr);
    if (slot.role === 'ST' || slot.role === 'W' || slot.role === 'AM') att.push(ovr);
    else if (slot.role === 'CM' || slot.role === 'DM' || slot.role === 'WM') mid.push(ovr);
    else def.push(ovr);
  });
  const avg = (a: number[]) => (a.length ? Math.round(a.reduce((s, v) => s + v, 0) / a.length) : 0);
  return { att: avg(att), mid: avg(mid), def: avg(def), ovr: avg(all) };
}

export function bestPlayers(team: TeamData, n: number): PlayerData[] {
  return [...team.squad].sort((a, b) => playerOverall(b) - playerOverall(a)).slice(0, n);
}

export interface LineupPlayerInfo {
  number: number;
  name: string;
  position: string;
  overall: number;
}

/** Starting XI summary for the team-management and result screens. */
export function lineupInfo(team: { players?: unknown } | import('../sim/Team').SimTeam): LineupPlayerInfo[] {
  const t = team as import('../sim/Team').SimTeam;
  return t.players.map((p) => ({
    number: p.data.number,
    name: playerDisplayName(p.data),
    position: p.data.position,
    overall: playerOverall(p.data),
  }));
}
