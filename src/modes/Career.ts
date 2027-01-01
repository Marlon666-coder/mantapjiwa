import { Rng } from '../core/rng';
import { playerOverall, teamRatings } from '../data/ratings';
import type { TeamData } from '../data/types';

export interface LeagueRow {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  points: number;
}

export interface CareerFixture {
  week: number;
  homeId: string;
  awayId: string;
  score: [number, number] | null;
}

export interface SeasonAward {
  season: number;
  champion: string;
  userPosition: number;
  topScorerName: string;
  topScorerGoals: number;
}

export interface CareerSave {
  managerName: string;
  clubId: string;
  season: number;
  week: number;
  budget: number;
  table: LeagueRow[];
  fixtures: CareerFixture[];
  history: SeasonAward[];
  /** Player id -> season goals for the user's squad. */
  scorers: Record<string, number>;
  /** Persisted squad overrides (transfers add ids here). */
  objective: string;
  reputation: number;
  difficulty: string;
  seed: number;
}

function emptyRow(teamId: string): LeagueRow {
  return { teamId, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 };
}

function roundRobin(ids: string[]): CareerFixture[] {
  const teams = ids.slice();
  if (teams.length % 2 === 1) teams.push('BYE');
  const n = teams.length;
  const rounds = n - 1;
  const half = n / 2;
  const arr = teams.slice();
  const out: CareerFixture[] = [];
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < half; i++) {
      const a = arr[i];
      const b = arr[n - 1 - i];
      if (a !== 'BYE' && b !== 'BYE') {
        const home = r % 2 === 0 ? a : b;
        const away = r % 2 === 0 ? b : a;
        out.push({ week: r, homeId: home, awayId: away, score: null });
      }
    }
    arr.splice(1, 0, arr.pop() as string);
  }
  // Second half (reverse fixtures).
  const firstHalf = [...out];
  for (const f of firstHalf) out.push({ week: f.week + rounds, homeId: f.awayId, awayId: f.homeId, score: null });
  return out;
}

/** Season-long league campaign with standings, fixtures, transfers and objectives. */
export class Career {
  constructor(
    readonly save: CareerSave,
    private readonly teamsById: Map<string, TeamData>,
  ) {}

  static create(managerName: string, clubId: string, teams: TeamData[], difficulty: string, seed: number): CareerSave {
    const ids = teams.map((t) => t.id);
    const ovr = teamsOvr(teams, clubId);
    const objective = ovr > 78 ? 'Win the league title' : ovr > 72 ? 'Finish in the top 4' : ovr > 68 ? 'Finish in the top half' : 'Avoid the relegation zone';
    return {
      managerName: managerName.slice(0, 24) || 'Manager',
      clubId,
      season: 1,
      week: 0,
      budget: Math.round((90 - ovr) * 1.2 + 8) * 1_000_000,
      table: ids.map(emptyRow),
      fixtures: roundRobin(ids),
      history: [],
      scorers: {},
      objective,
      reputation: Math.round(ovr),
      difficulty,
      seed,
    };
  }

  get club(): TeamData | undefined {
    return this.teamsById.get(this.save.clubId);
  }

  get totalWeeks(): number {
    return Math.max(...this.save.fixtures.map((f) => f.week)) + 1;
  }

  userFixtureThisWeek(): CareerFixture | null {
    return this.save.fixtures.find((f) => f.week === this.save.week && (f.homeId === this.save.clubId || f.awayId === this.save.clubId)) ?? null;
  }

  weekFixtures(week: number): CareerFixture[] {
    return this.save.fixtures.filter((f) => f.week === week);
  }

  /** Record the user's live result, simulate the rest of the week and advance. */
  completeWeek(userResult: { fixture: CareerFixture; score: [number, number]; scorers?: Record<string, number> } | null): void {
    const rng = new Rng(this.save.seed + this.save.season * 1009 + this.save.week * 31);
    for (const f of this.weekFixtures(this.save.week)) {
      if (f.score) continue;
      if (userResult && f === userResult.fixture) {
        f.score = userResult.score;
      } else {
        f.score = this.simulate(f, rng);
      }
      this.applyResult(f);
    }
    if (userResult?.scorers) {
      for (const [id, g] of Object.entries(userResult.scorers)) this.save.scorers[id] = (this.save.scorers[id] ?? 0) + g;
    }
    this.save.week++;
    if (this.save.week >= this.totalWeeks) this.endSeason();
  }

  private simulate(f: CareerFixture, rng: Rng): [number, number] {
    const home = this.teamsById.get(f.homeId);
    const away = this.teamsById.get(f.awayId);
    if (!home || !away) return [0, 0];
    const rh = teamRatings(home).ovr + 4;
    const ra = teamRatings(away).ovr;
    const gh = rng.poisson(Math.max(0.15, 1.35 + (rh - ra) * 0.045));
    const ga = rng.poisson(Math.max(0.12, 1.1 - (rh - ra) * 0.04));
    // Track AI scorers loosely for the golden boot race.
    this.creditScorers(home, gh, rng);
    this.creditScorers(away, ga, rng);
    return [gh, ga];
  }

  private creditScorers(team: TeamData, goals: number, rng: Rng): void {
    const attackers = [...team.squad].sort((a, b) => playerOverall(b) - playerOverall(a)).filter((p) => p.position === 'ST' || p.position === 'CAM' || p.position.includes('W')).slice(0, 5);
    for (let i = 0; i < goals; i++) {
      const p = attackers.length ? rng.pick(attackers) : rng.pick(team.squad);
      this.save.scorers[p.id] = (this.save.scorers[p.id] ?? 0) + 1;
    }
  }

  private applyResult(f: CareerFixture): void {
    if (!f.score) return;
    const h = this.save.table.find((r) => r.teamId === f.homeId);
    const a = this.save.table.find((r) => r.teamId === f.awayId);
    if (!h || !a) return;
    const [gh, ga] = f.score;
    h.played++;
    a.played++;
    h.gf += gh;
    h.ga += ga;
    a.gf += ga;
    a.ga += gh;
    if (gh > ga) {
      h.won++;
      h.points += 3;
      a.lost++;
    } else if (ga > gh) {
      a.won++;
      a.points += 3;
      h.lost++;
    } else {
      h.drawn++;
      a.drawn++;
      h.points++;
      a.points++;
    }
    this.sort();
  }

  private sort(): void {
    this.save.table.sort((x, y) => y.points - x.points || y.gf - y.ga - (x.gf - x.ga) || y.gf - x.gf || x.teamId.localeCompare(y.teamId));
  }

  userPosition(): number {
    return this.save.table.findIndex((r) => r.teamId === this.save.clubId) + 1;
  }

  private endSeason(): void {
    const champion = this.save.table[0]?.teamId ?? this.save.clubId;
    const pos = this.userPosition();
    let topName = '';
    let topGoals = 0;
    for (const [id, g] of Object.entries(this.save.scorers)) {
      if (g > topGoals) {
        topGoals = g;
        const p = this.playerById(id);
        topName = p ? `${p.firstName} ${p.lastName}` : id;
      }
    }
    this.save.history.push({ season: this.save.season, champion, userPosition: pos, topScorerName: topName, topScorerGoals: topGoals });
    // New season.
    this.save.season++;
    this.save.week = 0;
    this.save.budget += Math.round((21 - pos) * 1_500_000 + (champion === this.save.clubId ? 20_000_000 : 0));
    this.save.reputation = Math.min(99, this.save.reputation + (pos <= 3 ? 2 : pos <= 10 ? 0 : -1));
    for (const r of this.save.table) Object.assign(r, emptyRow(r.teamId));
    this.save.scorers = {};
    this.save.fixtures = roundRobin(this.save.table.map((r) => r.teamId));
  }

  private playerById(id: string) {
    for (const t of this.teamsById.values()) {
      const p = t.squad.find((s) => s.id === id);
      if (p) return p;
    }
    return null;
  }

  teamName(id: string): string {
    return this.teamsById.get(id)?.name ?? id;
  }

  topScorers(limit = 5): { name: string; team: string; goals: number }[] {
    return Object.entries(this.save.scorers)
      .map(([id, goals]) => {
        const p = this.playerById(id);
        const team = [...this.teamsById.values()].find((t) => t.squad.some((s) => s.id === id));
        return { name: p ? `${p.firstName.charAt(0)}. ${p.lastName}` : id, team: team?.shortName ?? '', goals };
      })
      .sort((a, b) => b.goals - a.goals)
      .slice(0, limit);
  }

  seasonFinished(): boolean {
    return this.save.week >= this.totalWeeks;
  }
}

function teamsOvr(teams: TeamData[], id: string): number {
  const t = teams.find((x) => x.id === id);
  return t ? teamRatings(t).ovr : 72;
}
