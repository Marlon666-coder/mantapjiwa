import { Rng } from '../core/rng';
import { clamp } from '../core/math';
import { FORMATIONS } from './formations';
import { NAME_POOLS } from './names';
import type {
  CrestDef,
  CrestEmblem,
  CrestShape,
  FormationId,
  Kit,
  KitPattern,
  PlayerAttributes,
  PlayerData,
  Position,
  Tactics,
  TeamData,
} from './types';

interface TeamIdentity {
  id: string;
  name: string;
  shortName: string;
  city: string;
  nickname: string;
  tier: number;
  home: [string, string, string]; // primary, secondary, accent
  homePattern: KitPattern;
  homeShorts: string;
  homeSocks: string;
  away: [string, string, string];
  awayPattern: KitPattern;
  awayShorts: string;
  awaySocks: string;
  crestShape: CrestShape;
  emblem: CrestEmblem;
  formation: FormationId;
  tactics: Tactics;
  pools: [string, number][];
  stadiumId: string;
}

const T = (p: Partial<Tactics>): Tactics => ({
  pressing: 'medium',
  defensiveLine: 'normal',
  width: 'normal',
  tempo: 'normal',
  style: 'balanced',
  ...p,
});

export const TEAM_IDENTITIES: TeamIdentity[] = [
  {
    id: 'nusantara-tigers', name: 'Nusantara Tigers', shortName: 'NUS', city: 'Nusantara', nickname: 'The Tigers', tier: 1,
    home: ['#c8102e', '#ffffff', '#f2c94c'], homePattern: 'plain', homeShorts: '#ffffff', homeSocks: '#c8102e',
    away: ['#f4f4f4', '#c8102e', '#1b1b1b'], awayPattern: 'sash', awayShorts: '#1b1b1b', awaySocks: '#f4f4f4',
    crestShape: 'shield', emblem: 'flame', formation: '4-3-3', tactics: T({ pressing: 'high', tempo: 'fast', style: 'balanced' }),
    pools: [['id', 7], ['br', 1], ['es', 1], ['nl', 1]], stadiumId: 'garuda-arena',
  },
  {
    id: 'atlas-city', name: 'Atlas City FC', shortName: 'ATL', city: 'Atlas City', nickname: 'The Skyline', tier: 1,
    home: ['#6cb4ee', '#0b1f3a', '#ffffff'], homePattern: 'plain', homeShorts: '#0b1f3a', homeSocks: '#6cb4ee',
    away: ['#0b1f3a', '#6cb4ee', '#f2c94c'], awayPattern: 'chevron', awayShorts: '#0b1f3a', awaySocks: '#0b1f3a',
    crestShape: 'round', emblem: 'tower', formation: '4-2-3-1', tactics: T({ style: 'possession', tempo: 'normal', defensiveLine: 'high' }),
    pools: [['en', 3], ['es', 2], ['fr', 2], ['br', 2], ['de', 1], ['wa', 1]], stadiumId: 'crown-dome',
  },
  {
    id: 'redwood-athletic', name: 'Redwood Athletic', shortName: 'RWA', city: 'Redwood', nickname: 'The Timber', tier: 1,
    home: ['#b3121b', '#111111', '#ffffff'], homePattern: 'stripes', homeShorts: '#111111', homeSocks: '#111111',
    away: ['#ffffff', '#b3121b', '#111111'], awayPattern: 'pinstripes', awayShorts: '#ffffff', awaySocks: '#ffffff',
    crestShape: 'classic', emblem: 'leaf', formation: '4-4-2', tactics: T({ style: 'direct', pressing: 'high' }),
    pools: [['it', 4], ['es', 2], ['br', 2], ['wa', 1], ['fr', 1]], stadiumId: 'harbor-park',
  },
  {
    id: 'port-azure', name: 'Port Azure', shortName: 'PAZ', city: 'Port Azure', nickname: 'The Mariners', tier: 2,
    home: ['#1565c0', '#ffffff', '#ffd54f'], homePattern: 'stripes', homeShorts: '#1565c0', homeSocks: '#1565c0',
    away: ['#ffd54f', '#1565c0', '#0d47a1'], awayPattern: 'plain', awayShorts: '#1565c0', awaySocks: '#ffd54f',
    crestShape: 'shield', emblem: 'anchor', formation: '4-3-3', tactics: T({ width: 'wide', style: 'balanced' }),
    pools: [['es', 3], ['br', 3], ['fr', 1], ['id', 1], ['wa', 1]], stadiumId: 'harbor-park',
  },
  {
    id: 'borneo-hornbills', name: 'Borneo Hornbills', shortName: 'BOR', city: 'Borneo Coast', nickname: 'Hornbills', tier: 2,
    home: ['#f57c00', '#111111', '#ffffff'], homePattern: 'stripes', homeShorts: '#111111', homeSocks: '#f57c00',
    away: ['#111111', '#f57c00', '#ffffff'], awayPattern: 'plain', awayShorts: '#111111', awaySocks: '#111111',
    crestShape: 'hexagon', emblem: 'wing', formation: '4-2-3-1', tactics: T({ style: 'counter', tempo: 'fast', defensiveLine: 'deep' }),
    pools: [['id', 7], ['br', 1], ['jp', 1], ['kr', 1]], stadiumId: 'garuda-arena',
  },
  {
    id: 'sumatra-thunder', name: 'Sumatra Thunder', shortName: 'SUM', city: 'Sumatra', nickname: 'Thunder', tier: 2,
    home: ['#ffd600', '#111111', '#ffffff'], homePattern: 'sash', homeShorts: '#111111', homeSocks: '#ffd600',
    away: ['#263238', '#ffd600', '#ffffff'], awayPattern: 'gradient', awayShorts: '#263238', awaySocks: '#263238',
    crestShape: 'diamond', emblem: 'bolt', formation: '4-4-2', tactics: T({ pressing: 'high', style: 'direct' }),
    pools: [['id', 7], ['wa', 1], ['nl', 1], ['es', 1]], stadiumId: 'garuda-arena',
  },
  {
    id: 'crimson-harbor', name: 'Crimson Harbor', shortName: 'CRH', city: 'Crimson Bay', nickname: 'The Harbormen', tier: 2,
    home: ['#9b1b30', '#0b1f3a', '#ffffff'], homePattern: 'halves', homeShorts: '#0b1f3a', homeSocks: '#9b1b30',
    away: ['#e0e0e0', '#9b1b30', '#0b1f3a'], awayPattern: 'plain', awayShorts: '#e0e0e0', awaySocks: '#e0e0e0',
    crestShape: 'shield', emblem: 'anchor', formation: '3-5-2', tactics: T({ style: 'possession', width: 'wide' }),
    pools: [['en', 4], ['fr', 2], ['nl', 2], ['wa', 2]], stadiumId: 'harbor-park',
  },
  {
    id: 'golden-coast', name: 'Golden Coast SC', shortName: 'GCS', city: 'Golden Coast', nickname: 'The Suns', tier: 2,
    home: ['#f9a825', '#1b5e20', '#ffffff'], homePattern: 'plain', homeShorts: '#1b5e20', homeSocks: '#f9a825',
    away: ['#1b5e20', '#f9a825', '#ffffff'], awayPattern: 'hoops', awayShorts: '#1b5e20', awaySocks: '#1b5e20',
    crestShape: 'round', emblem: 'sun', formation: '4-1-2-1-2', tactics: T({ style: 'balanced', tempo: 'fast' }),
    pools: [['br', 4], ['es', 2], ['wa', 2], ['id', 2]], stadiumId: 'crown-dome',
  },
  {
    id: 'java-volcanoes', name: 'Java Volcanoes', shortName: 'JAV', city: 'Java Highlands', nickname: 'Volcanoes', tier: 3,
    home: ['#7f1d1d', '#ff7043', '#fbe9e7'], homePattern: 'gradient', homeShorts: '#3e2723', homeSocks: '#7f1d1d',
    away: ['#fbe9e7', '#7f1d1d', '#ff7043'], awayPattern: 'chevron', awayShorts: '#fbe9e7', awaySocks: '#fbe9e7',
    crestShape: 'modern', emblem: 'mountain', formation: '4-3-3', tactics: T({ pressing: 'high', style: 'direct' }),
    pools: [['id', 8], ['br', 1], ['kr', 1]], stadiumId: 'garuda-arena',
  },
  {
    id: 'celebes-eagles', name: 'Celebes Eagles', shortName: 'CEL', city: 'Celebes', nickname: 'The Eagles', tier: 3,
    home: ['#0d2b5c', '#f2c94c', '#ffffff'], homePattern: 'chevron', homeShorts: '#0d2b5c', homeSocks: '#f2c94c',
    away: ['#ffffff', '#0d2b5c', '#f2c94c'], awayPattern: 'plain', awayShorts: '#0d2b5c', awaySocks: '#ffffff',
    crestShape: 'classic', emblem: 'wing', formation: '5-3-2', tactics: T({ defensiveLine: 'deep', style: 'counter', pressing: 'low' }),
    pools: [['id', 7], ['jp', 1], ['nl', 1], ['wa', 1]], stadiumId: 'harbor-park',
  },
  {
    id: 'northbridge-rovers', name: 'Northbridge Rovers', shortName: 'NBR', city: 'Northbridge', nickname: 'The Rovers', tier: 3,
    home: ['#5e35b1', '#ffffff', '#ffca28'], homePattern: 'plain', homeShorts: '#ffffff', homeSocks: '#5e35b1',
    away: ['#ffca28', '#5e35b1', '#311b92'], awayPattern: 'sash', awayShorts: '#5e35b1', awaySocks: '#ffca28',
    crestShape: 'shield', emblem: 'crown', formation: '4-4-2', tactics: T({ style: 'balanced' }),
    pools: [['en', 5], ['de', 2], ['nl', 2], ['fr', 1]], stadiumId: 'harbor-park',
  },
  {
    id: 'bali-tide', name: 'Bali Tide FC', shortName: 'BAL', city: 'Bali', nickname: 'The Tide', tier: 3,
    home: ['#00897b', '#ffffff', '#ffab40'], homePattern: 'hoops', homeShorts: '#ffffff', homeSocks: '#00897b',
    away: ['#ffffff', '#00897b', '#ffab40'], awayPattern: 'plain', awayShorts: '#00897b', awaySocks: '#ffffff',
    crestShape: 'round', emblem: 'wave', formation: '4-2-3-1', tactics: T({ style: 'possession', tempo: 'slow' }),
    pools: [['id', 7], ['br', 1], ['jp', 1], ['es', 1]], stadiumId: 'crown-dome',
  },
  {
    id: 'silverlake-united', name: 'Silverlake United', shortName: 'SLU', city: 'Silverlake', nickname: 'The Lakers', tier: 3,
    home: ['#9e9e9e', '#111111', '#e53935'], homePattern: 'plain', homeShorts: '#111111', homeSocks: '#9e9e9e',
    away: ['#e53935', '#111111', '#ffffff'], awayPattern: 'halves', awayShorts: '#111111', awaySocks: '#e53935',
    crestShape: 'hexagon', emblem: 'star', formation: '3-4-3', tactics: T({ pressing: 'high', defensiveLine: 'high', style: 'direct' }),
    pools: [['de', 4], ['nl', 2], ['en', 2], ['kr', 1], ['jp', 1]], stadiumId: 'crown-dome',
  },
  {
    id: 'ironvale', name: 'Ironvale FC', shortName: 'IRV', city: 'Ironvale', nickname: 'The Forge', tier: 4,
    home: ['#111111', '#ffffff', '#9e9e9e'], homePattern: 'pinstripes', homeShorts: '#111111', homeSocks: '#111111',
    away: ['#ffffff', '#111111', '#9e9e9e'], awayPattern: 'plain', awayShorts: '#ffffff', awaySocks: '#ffffff',
    crestShape: 'modern', emblem: 'tower', formation: '5-3-2', tactics: T({ defensiveLine: 'deep', pressing: 'low', style: 'counter' }),
    pools: [['de', 3], ['en', 3], ['it', 2], ['fr', 2]], stadiumId: 'harbor-park',
  },
  {
    id: 'riverside-wanderers', name: 'Riverside Wanderers', shortName: 'RVW', city: 'Riverside', nickname: 'The Wanderers', tier: 4,
    home: ['#2e7d32', '#ffffff', '#c5e1a5'], homePattern: 'hoops', homeShorts: '#ffffff', homeSocks: '#2e7d32',
    away: ['#fff8e1', '#2e7d32', '#1b5e20'], awayPattern: 'plain', awayShorts: '#2e7d32', awaySocks: '#fff8e1',
    crestShape: 'classic', emblem: 'wave', formation: '4-4-2', tactics: T({ style: 'balanced', tempo: 'slow' }),
    pools: [['en', 3], ['es', 2], ['it', 2], ['wa', 2], ['id', 1]], stadiumId: 'harbor-park',
  },
  {
    id: 'stormhaven', name: 'Stormhaven', shortName: 'STH', city: 'Stormhaven', nickname: 'The Storm', tier: 4,
    home: ['#1a237e', '#00e5ff', '#ffffff'], homePattern: 'chevron', homeShorts: '#1a237e', homeSocks: '#00e5ff',
    away: ['#00e5ff', '#1a237e', '#ffffff'], awayPattern: 'plain', awayShorts: '#ffffff', awaySocks: '#00e5ff',
    crestShape: 'diamond', emblem: 'bolt', formation: '4-3-3', tactics: T({ pressing: 'high', tempo: 'fast', style: 'direct' }),
    pools: [['nl', 3], ['fr', 2], ['wa', 2], ['kr', 2], ['br', 1]], stadiumId: 'crown-dome',
  },
];

const GK_KITS: [string, string][] = [
  ['#2ee66b', '#0b3d1c'],
  ['#ff6d00', '#2b1200'],
  ['#8e24aa', '#f3e5f5'],
  ['#212121', '#00e5ff'],
  ['#eeff41', '#263238'],
  ['#00b0ff', '#002f6c'],
];

function makeKit(c: [string, string, string], pattern: KitPattern, shorts: string, socks: string): Kit {
  return {
    primary: c[0],
    secondary: c[1],
    accent: c[2],
    pattern,
    shorts,
    socks,
    number: pickNumberColor(c[0], c[1]),
  };
}

export function hexLuminance(hex: string): number {
  const v = parseInt(hex.replace('#', ''), 16);
  const r = ((v >> 16) & 255) / 255;
  const g = ((v >> 8) & 255) / 255;
  const b = (v & 255) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function pickNumberColor(primary: string, secondary: string): string {
  const lp = hexLuminance(primary);
  const ls = hexLuminance(secondary);
  if (Math.abs(lp - ls) > 0.35) return secondary;
  return lp > 0.5 ? '#111111' : '#ffffff';
}

interface SlotProfile {
  offsets: Partial<PlayerAttributes>;
}

const PROFILE: Record<string, SlotProfile> = {
  GK: { offsets: { gk: 8, phy: -4, pas: -14, pac: -20, sho: -38, dri: -30, def: -30, sta: -10 } },
  CB: { offsets: { def: 8, phy: 6, pas: -8, pac: -6, sho: -26, dri: -16, sta: 0, gk: -62 } },
  FB: { offsets: { def: 2, pac: 6, pas: -2, sta: 6, dri: -4, sho: -18, phy: -3, gk: -62 } },
  DM: { offsets: { def: 5, pas: 1, phy: 4, sta: 5, dri: -6, sho: -10, pac: -8, gk: -62 } },
  CM: { offsets: { pas: 5, dri: 1, def: -6, sta: 5, sho: -4, phy: -2, pac: -4, gk: -62 } },
  AM: { offsets: { pas: 5, dri: 6, sho: 2, def: -25, phy: -8, pac: 0, sta: -2, gk: -62 } },
  W: { offsets: { pac: 8, dri: 6, pas: 0, sho: -2, def: -22, phy: -8, sta: 2, gk: -62 } },
  ST: { offsets: { sho: 8, pac: 3, dri: 2, phy: 2, pas: -6, def: -30, sta: -2, gk: -62 } },
};

function profileFor(pos: Position): SlotProfile {
  switch (pos) {
    case 'GK':
      return PROFILE.GK;
    case 'CB':
      return PROFILE.CB;
    case 'LB':
    case 'RB':
    case 'LWB':
    case 'RWB':
      return PROFILE.FB;
    case 'CDM':
      return PROFILE.DM;
    case 'CM':
      return PROFILE.CM;
    case 'CAM':
      return PROFILE.AM;
    case 'LM':
    case 'RM':
    case 'LW':
    case 'RW':
      return PROFILE.W;
    case 'ST':
      return PROFILE.ST;
  }
}

function weightedPool(rng: Rng, pools: [string, number][]) {
  const total = pools.reduce((s, p) => s + p[1], 0);
  let r = rng.next() * total;
  for (const [id, w] of pools) {
    r -= w;
    if (r <= 0) return NAME_POOLS.find((p) => p.id === id) ?? NAME_POOLS[0];
  }
  return NAME_POOLS[0];
}

function makePlayer(
  rng: Rng,
  teamId: string,
  idx: number,
  pos: Position,
  base: number,
  pools: [string, number][],
  usedNames: Set<string>,
  number: number,
): PlayerData {
  const pool = weightedPool(rng, pools);
  let first = rng.pick(pool.first);
  let last = rng.pick(pool.last);
  for (let tries = 0; tries < 8 && usedNames.has(`${first} ${last}`); tries++) {
    first = rng.pick(pool.first);
    last = rng.pick(pool.last);
  }
  usedNames.add(`${first} ${last}`);
  const prof = profileFor(pos).offsets;
  const keys: (keyof PlayerAttributes)[] = ['pac', 'sho', 'pas', 'dri', 'def', 'phy', 'sta', 'gk'];
  const attrs = {} as PlayerAttributes;
  for (const k of keys) {
    const off = prof[k] ?? 0;
    const noise = rng.gaussian() * 3.6;
    const floor = k === 'gk' && pos !== 'GK' ? 8 : 25;
    attrs[k] = Math.round(clamp(base + off + noise, floor, 97));
  }
  const age = rng.int(18, 34);
  const leftSided = pos === 'LB' || pos === 'LWB' || pos === 'LM' || pos === 'LW';
  const foot = rng.chance(leftSided ? 0.62 : 0.2) ? 'L' : 'R';
  const height =
    pos === 'GK' ? rng.int(184, 198) : pos === 'CB' ? rng.int(180, 195) : pos === 'ST' ? rng.int(172, 194) : rng.int(166, 189);
  const potential = Math.round(clamp(base + (age < 23 ? rng.range(4, 14) : age < 28 ? rng.range(0, 5) : 0) + 2, base, 95));
  return {
    id: `${teamId}-${idx}`,
    firstName: first,
    lastName: last,
    age,
    position: pos,
    number,
    height,
    foot,
    attrs,
    appearance: {
      skin: rng.pick(pool.skin),
      hairStyle: rng.next() < 0.08 ? 4 : rng.pick([0, 0, 0, 1, 1, 3, 5, pool.skin[0] >= 5 ? 2 : 0]),
      hairColor: rng.pick(pool.hair),
      beard: rng.next() < 0.25 ? 1 : rng.next() < 0.15 ? 2 : 0,
    },
    potential,
  };
}

const BENCH_POSITIONS: Position[] = ['GK', 'CB', 'LB', 'RB', 'CDM', 'CM', 'CAM', 'LW', 'ST'];

function numberFor(pos: Position, used: Set<number>, rng: Rng): number {
  const prefs: Record<Position, number[]> = {
    GK: [1, 13, 25, 31],
    CB: [4, 5, 3, 6, 15, 24],
    LB: [3, 12, 21, 28],
    RB: [2, 22, 27, 26],
    LWB: [3, 12, 21],
    RWB: [2, 22, 27],
    CDM: [6, 16, 8, 18],
    CM: [8, 14, 16, 18, 20],
    CAM: [10, 20, 23],
    LM: [11, 17, 19],
    RM: [7, 17, 19],
    LW: [11, 7, 17, 19],
    RW: [7, 11, 17],
    ST: [9, 19, 10, 29, 99],
  };
  for (const n of prefs[pos]) {
    if (!used.has(n)) {
      used.add(n);
      return n;
    }
  }
  let n = rng.int(12, 40);
  while (used.has(n)) n++;
  used.add(n);
  return n;
}

function makeCrest(id: TeamIdentity, rng: Rng): CrestDef {
  const initials = id.shortName.slice(0, 1) + (id.name.split(' ')[1]?.charAt(0) ?? id.shortName.charAt(1));
  return {
    shape: id.crestShape,
    primary: id.home[0],
    secondary: id.home[1] === id.home[0] ? '#ffffff' : id.home[1],
    accent: id.home[2],
    emblem: id.emblem,
    initials: initials.toUpperCase(),
    stripes: rng.next() < 0.4,
  };
}

function tierBase(tier: number): number {
  return [0, 81, 76, 71, 66][tier] ?? 70;
}

export function generateTeam(identity: TeamIdentity, index: number): TeamData {
  const rng = new Rng(`project-stadium:${identity.id}`);
  const base = tierBase(identity.tier);
  const formation = FORMATIONS[identity.formation];
  const usedNames = new Set<string>();
  const usedNumbers = new Set<number>();
  const squad: PlayerData[] = [];
  let idx = 0;
  const starIdx = new Set([rng.int(6, 10), rng.int(1, 10)]);
  formation.slots.forEach((slot, i) => {
    const b = base + (starIdx.has(i) ? 4 : 0) + rng.range(-1.5, 1.5);
    squad.push(makePlayer(rng, identity.id, idx++, slot.position, b, identity.pools, usedNames, numberFor(slot.position, usedNumbers, rng)));
  });
  for (const pos of BENCH_POSITIONS) {
    const b = base - 4 + rng.range(-2, 2);
    squad.push(makePlayer(rng, identity.id, idx++, pos, b, identity.pools, usedNames, numberFor(pos, usedNumbers, rng)));
  }
  const gkKit = GK_KITS[index % GK_KITS.length];
  const gkAlt = GK_KITS[(index + 3) % GK_KITS.length];
  const lineup = squad.slice(0, 11).map((p) => p.id);
  // Captain: oldest high rated outfield starter.
  const captain = [...squad.slice(1, 11)].sort((a, b) => b.age * 0.6 + b.attrs.phy * 0.2 - (a.age * 0.6 + a.attrs.phy * 0.2))[0];
  return {
    id: identity.id,
    name: identity.name,
    shortName: identity.shortName,
    city: identity.city,
    nickname: identity.nickname,
    crest: makeCrest(identity, rng),
    kits: {
      home: makeKit(identity.home, identity.homePattern, identity.homeShorts, identity.homeSocks),
      away: makeKit(identity.away, identity.awayPattern, identity.awayShorts, identity.awaySocks),
      gk: makeKit([gkKit[0], gkKit[1], '#ffffff'], 'plain', gkKit[0], gkKit[0]),
      gkAlt: makeKit([gkAlt[0], gkAlt[1], '#ffffff'], 'plain', gkAlt[0], gkAlt[0]),
    },
    squad,
    formation: identity.formation,
    lineup,
    captainId: captain.id,
    tactics: { ...identity.tactics },
    stadiumId: identity.stadiumId,
    tier: identity.tier,
  };
}

let cache: TeamData[] | null = null;

/** The default (unmodified) fictional teams. Deterministic across sessions. */
export function defaultTeams(): TeamData[] {
  if (!cache) cache = TEAM_IDENTITIES.map((id, i) => generateTeam(id, i));
  return cache;
}

export function cloneTeam(t: TeamData): TeamData {
  return JSON.parse(JSON.stringify(t)) as TeamData;
}
