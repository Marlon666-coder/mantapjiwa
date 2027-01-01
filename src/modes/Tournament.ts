import { Rng } from '../core/rng';
import { teamRatings } from '../data/ratings';
import type { TeamData } from '../data/types';

export interface GroupRow {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  points: number;
}

export interface Fixture {
  id: string;
  stage: string;
  homeId: string;
  awayId: string;
  /** null = not played. */
  score: [number, number] | null;
  /** For knockouts decided by a shoot-out. */
  shootout?: [number, number];
  group?: number;
  round: number;
  leg?: 1 | 2;
}

export interface TournamentSave {
  name: string;
  teamIds: string[];
  userTeamId: string;
  format: 'cup' | 'league' | 'groups';
  groups: string[][];
  fixtures: Fixture[];
  standings: GroupRow[][];
  stageIndex: number;
  champion: string | null;
  difficulty: string;
  seed: number;
}

function emptyRow(teamId: string): GroupRow {
  return { teamId, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 };
}

function roundRobin(ids: string[], stage: string, group: number | undefined, rng: Rng, doubleLeg = false): Fixture[] {
  const teams = [...ids];
  if (teams.length % 2 === 1) teams.push('BYE');
  const n = teams.length;
  const rounds = n - 1;
  const half = n / 2;
  const fixtures: Fixture[] = [];
  const arr = teams.slice();
  let fid = 0;
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < half; i++) {
      const a = arr[i];
      const b = arr[n - 1 - i];
      if (a !== 'BYE' && b !== 'BYE') {
        const home = r % 2 === 0 ? a : b;
        const away = r % 2 === 0 ? b : a;
        fixtures.push({ id: `${stage}-${fid++}`, stage, homeId: home, awayId: away, score: null, group, round: r, leg: doubleLeg ? 1 : undefined });
      }
    }
    arr.splice(1, 0, arr.pop() as string);
  }
  if (doubleLeg) {
    const firstLeg = [...fixtures];
    for (const f of firstLeg) fixtures.push({ ...f, id: `${f.id}-2`, homeId: f.awayId, awayId: f.homeId, round: f.round + rounds, leg: 2 });
  }
  void rng;
  return fixtures;
}

/** Creates, advances and scores a tournament. User fixtures are played live; the rest are simulated. */
export class Tournament {
  constructor(
    readonly save: TournamentSave,
    private readonly teamsById: Map<string, TeamData>,
  ) {}

  static create(name: string, teams: TeamData[], userTeamId: string, format: 'cup' | 'league' | 'groups', difficulty: string, seed: number): TournamentSave {
    const rng = new Rng(seed);
    const ids = teams.map((t) => t.id);
    rng.shuffle(ids);
    // Ensure the user team is included.
    if (!ids.includes(userTeamId)) ids[0] = userTeamId;
    const save: TournamentSave = {
      name,
      teamIds: ids,
      userTeamId,
      format,
      groups: [],
      fixtures: [],
      standings: [],
      stageIndex: 0,
      champion: null,
      difficulty,
      seed,
    };
    if (format === 'league') {
      save.groups = [ids];
      save.standings = [ids.map(emptyRow)];
      save.fixtures = roundRobin(ids, 'league', 0, rng, false);
    } else if (format === 'groups') {
      const groupCount = ids.length >= 16 ? 4 : ids.length >= 8 ? 2 : 1;
      const perGroup = Math.floor(ids.length / groupCount);
      for (let g = 0; g < groupCount; g++) {
        const grp = ids.slice(g * perGroup, (g + 1) * perGroup);
        save.groups.push(grp);
        save.standings.push(grp.map(emptyRow));
        save.fixtures.push(...roundRobin(grp, `group${g}`, g, rng, false));
      }
    } else {
      // Straight knockout bracket (pad to power of two with the strongest fictional fillers already present).
      let size = 2;
      while (size < ids.length) size *= 2;
      const bracket = ids.slice(0, size);
      save.groups = [bracket];
      const round1: Fixture[] = [];
      for (let i = 0; i < bracket.length; i += 2) {
        round1.push({ id: `ko-0-${i / 2}`, stage: stageName(bracket.length), homeId: bracket[i], awayId: bracket[i + 1], score: null, round: 0 });
      }
      save.fixtures = round1;
    }
    return save;
  }

  get teams(): TeamData[] {
    return this.save.teamIds.map((id) => this.teamsById.get(id)).filter(Boolean) as TeamData[];
  }

  /** Next fixture involving the user that has not been played. */
  nextUserFixture(): Fixture | null {
    return this.save.fixtures.find((f) => f.score === null && !this.blockedByPriorRound(f) && (f.homeId === this.save.userTeamId || f.awayId === this.save.userTeamId)) ?? null;
  }

  /** Fixtures in the current round/stage not yet played. */
  private currentStageFixtures(): Fixture[] {
    const stages = [...new Set(this.save.fixtures.map((f) => f.stage + ':' + f.round))];
    for (const key of stages) {
      const group = this.save.fixtures.filter((f) => f.stage + ':' + f.round === key);
      if (group.some((f) => f.score === null)) return group;
    }
    return [];
  }

  private blockedByPriorRound(f: Fixture): boolean {
    // For knockouts, a fixture is playable only once its round is reached.
    if (this.save.format === 'cup') {
      const minUnplayed = Math.min(...this.save.fixtures.filter((x) => x.score === null).map((x) => x.round));
      return f.round > minUnplayed;
    }
    return false;
  }

  recordResult(fixtureId: string, score: [number, number], shootout?: [number, number]): void {
    const f = this.save.fixtures.find((x) => x.id === fixtureId);
    if (!f || f.score) return;
    f.score = score;
    if (shootout) f.shootout = shootout;
    this.applyToStandings(f);
    this.maybeAdvance();
  }

  /** Simulate every remaining fixture in the current stage that does not involve the user. */
  simulateAround(rng: Rng): void {
    for (const f of this.currentStageFixtures()) {
      if (f.score) continue;
      if (f.homeId === this.save.userTeamId || f.awayId === this.save.userTeamId) continue;
      const res = this.simFixture(f, rng);
      f.score = res.score;
      if (res.shootout) f.shootout = res.shootout;
      this.applyToStandings(f);
    }
    this.maybeAdvance();
  }

  private simFixture(f: Fixture, rng: Rng): { score: [number, number]; shootout?: [number, number] } {
    const home = this.teamsById.get(f.homeId);
    const away = this.teamsById.get(f.awayId);
    if (!home || !away) return { score: [0, 0] };
    const rh = teamRatings(home).ovr + 4; // home advantage
    const ra = teamRatings(away).ovr;
    const expH = Math.max(0.15, 1.35 + (rh - ra) * 0.045);
    const expA = Math.max(0.12, 1.1 - (rh - ra) * 0.04);
    const gh = rng.poisson(expH);
    const ga = rng.poisson(expA);
    const score: [number, number] = [gh, ga];
    if (this.isKnockout(f) && gh === ga) {
      // Shoot-out.
      let sh = 0;
      let sa = 0;
      for (let i = 0; i < 5; i++) {
        if (rng.chance(0.75)) sh++;
        if (rng.chance(0.73)) sa++;
      }
      while (sh === sa) {
        if (rng.chance(0.75)) sh++;
        if (rng.chance(0.73)) sa++;
      }
      return { score, shootout: [sh, sa] };
    }
    return { score };
  }

  private isKnockout(f: Fixture): boolean {
    return this.save.format === 'cup' || f.stage.startsWith('ko') || f.stage === 'semi' || f.stage === 'final' || f.stage === 'quarter';
  }

  private applyToStandings(f: Fixture): void {
    if (f.group === undefined || !f.score) return;
    const table = this.save.standings[f.group];
    if (!table) return;
    const h = table.find((r) => r.teamId === f.homeId);
    const a = table.find((r) => r.teamId === f.awayId);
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
      a.lost++;
      h.points += 3;
    } else if (gh < ga) {
      a.won++;
      h.lost++;
      a.points += 3;
    } else {
      h.drawn++;
      a.drawn++;
      h.points += 1;
      a.points += 1;
    }
    this.sortTable(table);
  }

  private sortTable(table: GroupRow[]): void {
    table.sort((x, y) => y.points - x.points || y.gf - y.ga - (x.gf - x.ga) || y.gf - x.gf || x.teamId.localeCompare(y.teamId));
  }

  private maybeAdvance(): void {
    if (this.currentStageFixtures().length > 0) return;
    const rng = new Rng(this.save.seed + this.save.stageIndex * 131 + this.save.fixtures.length);
    if (this.save.format === 'league') {
      if (this.save.fixtures.every((f) => f.score)) this.save.champion = this.save.standings[0][0]?.teamId ?? null;
      return;
    }
    if (this.save.format === 'groups' && this.save.stageIndex === 0) {
      // Build knockout from group top 2.
      const qualifiers: string[] = [];
      for (const table of this.save.standings) {
        qualifiers.push(table[0]?.teamId, table[1]?.teamId);
      }
      const valid = qualifiers.filter(Boolean) as string[];
      rng.shuffle(valid);
      this.save.fixtures.push(...this.buildKnockoutRound(valid, 1));
      this.save.stageIndex = 1;
      return;
    }
    // Knockout progression.
    const lastRound = Math.max(...this.save.fixtures.map((f) => f.round));
    const roundFixtures = this.save.fixtures.filter((f) => f.round === lastRound);
    if (roundFixtures.some((f) => !f.score)) return;
    if (roundFixtures.length === 1) {
      this.save.champion = this.winner(roundFixtures[0]);
      return;
    }
    const winners = roundFixtures.map((f) => this.winner(f)).filter(Boolean) as string[];
    this.save.fixtures.push(...this.buildKnockoutRound(winners, lastRound + 1));
    this.save.stageIndex++;
  }

  private buildKnockoutRound(ids: string[], round: number): Fixture[] {
    const stage = stageName(ids.length);
    const out: Fixture[] = [];
    for (let i = 0; i < ids.length; i += 2) {
      if (ids[i + 1] === undefined) {
        out.push({ id: `${stage}-${round}-${i / 2}`, stage, homeId: ids[i], awayId: ids[i], score: [0, 0], round });
      } else {
        out.push({ id: `${stage}-${round}-${i / 2}`, stage, homeId: ids[i], awayId: ids[i + 1], score: null, round });
      }
    }
    return out;
  }

  private winner(f: Fixture): string {
    if (!f.score) return f.homeId;
    const [h, a] = f.score;
    if (h > a) return f.homeId;
    if (a > h) return f.awayId;
    if (f.shootout) return f.shootout[0] >= f.shootout[1] ? f.homeId : f.awayId;
    return f.homeId;
  }

  get champion(): string | null {
    return this.save.champion;
  }

  isComplete(): boolean {
    return this.save.champion !== null;
  }

  teamName(id: string): string {
    return this.teamsById.get(id)?.name ?? id;
  }
}

export function stageName(teamsInRound: number): string {
  switch (teamsInRound) {
    case 2:
      return 'Final';
    case 4:
      return 'Semi-final';
    case 8:
      return 'Quarter-final';
    case 16:
      return 'Round of 16';
    case 32:
      return 'Round of 32';
    default:
      return `Round of ${teamsInRound}`;
  }
}
