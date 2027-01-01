import type { Kit, TeamData } from './types';

function rgb(hex: string): [number, number, number] {
  const v = parseInt(hex.replace('#', ''), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

/** Perceptual-ish distance between two colours (0..~1.7). */
export function colorDistance(a: string, b: string): number {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt((2 + rm) * dr * dr + 4 * dg * dg + (3 - rm) * db * db) / 3;
}

function kitDistance(a: Kit, b: Kit): number {
  return colorDistance(a.primary, b.primary) * 0.7 + colorDistance(a.shorts, b.shorts) * 0.15 + colorDistance(a.socks, b.socks) * 0.15;
}

export interface ResolvedKits {
  home: Kit;
  away: Kit;
  homeGK: Kit;
  awayGK: Kit;
}

/** Picks kits so that the two teams (and keepers) are easy to tell apart. */
export function resolveKits(home: TeamData, away: TeamData, homeChoice: 'home' | 'away', awayChoice: 'home' | 'away'): ResolvedKits {
  const h = home.kits[homeChoice];
  let a = away.kits[awayChoice];
  if (kitDistance(h, a) < 0.3) {
    const alt = away.kits[awayChoice === 'home' ? 'away' : 'home'];
    if (kitDistance(h, alt) > kitDistance(h, a)) a = alt;
  }
  const pickGK = (team: TeamData, other: Kit[]) => {
    const cands = [team.kits.gk, team.kits.gkAlt];
    let best = cands[0];
    let bs = -1;
    for (const c of cands) {
      const s = Math.min(...other.map((o) => colorDistance(c.primary, o.primary)));
      if (s > bs) {
        bs = s;
        best = c;
      }
    }
    return best;
  };
  const homeGK = pickGK(home, [h, a]);
  const awayGK = pickGK(away, [h, a, homeGK]);
  return { home: h, away: a, homeGK, awayGK };
}
