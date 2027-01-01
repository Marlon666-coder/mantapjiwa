import type { CardRecord, GoalRecord, MatchPhase, Side } from '../sim/types';
import type { TeamStats } from '../sim/MatchStats';

export interface HudTeam {
  name: string;
  short: string;
  primary: string;
  secondary: string;
}

export interface Toast {
  id: number;
  text: string;
  sub?: string;
  tone: 'info' | 'warn' | 'good' | 'goal';
  time: number;
}

export interface ActivePlayerInfo {
  name: string;
  number: number;
  stamina: number;
  position: string;
}

export interface HudSnapshot {
  home: HudTeam;
  away: HudTeam;
  score: [number, number];
  clock: string;
  half: 1 | 2;
  added: number;
  phase: MatchPhase;
  possession: [number, number];
  active: ActivePlayerInfo | null;
  /** Radar blips: x,z (-1..1), side, active, isBall. */
  commentary: string;
  goals: GoalRecord[];
  cards: CardRecord[];
  chargeRatio: number;
  showCharge: boolean;
  competition: string | null;
  stats: [TeamStats, TeamStats];
  paused: boolean;
  humanSide: Side | null;
}

export interface RadarBlip {
  x: number;
  z: number;
  side: Side | 2;
  active: boolean;
  ball: boolean;
}
