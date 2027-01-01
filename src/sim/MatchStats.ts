export interface TeamStats {
  possession: number; // seconds in possession
  shots: number;
  shotsOnTarget: number;
  passes: number;
  passesCompleted: number;
  tackles: number;
  fouls: number;
  corners: number;
  offsides: number;
  yellow: number;
  red: number;
  saves: number;
  xg: number;
}

export function emptyTeamStats(): TeamStats {
  return {
    possession: 0,
    shots: 0,
    shotsOnTarget: 0,
    passes: 0,
    passesCompleted: 0,
    tackles: 0,
    fouls: 0,
    corners: 0,
    offsides: 0,
    yellow: 0,
    red: 0,
    saves: 0,
    xg: 0,
  };
}

export function possessionPct(a: TeamStats, b: TeamStats): [number, number] {
  const total = a.possession + b.possession;
  if (total <= 0) return [50, 50];
  const pa = Math.round((a.possession / total) * 100);
  return [pa, 100 - pa];
}

export function passAccuracy(s: TeamStats): number {
  return s.passes > 0 ? Math.round((s.passesCompleted / s.passes) * 100) : 0;
}
