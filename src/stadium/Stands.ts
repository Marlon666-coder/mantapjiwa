import {
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from 'three';
import type { StadiumDef } from '../data/types';
import { samplePath, type PathSample, type RoundedRect } from './Path';

export interface Seat {
  x: number;
  y: number;
  z: number;
  /** Path part (for sector assignment). */
  part: number;
  /** Normalized position along the path (0..1). */
  t: number;
  tier: number;
}

type SegKind = 'tread' | 'riser' | 'wall' | 'glass' | 'roofTop' | 'roofBottom' | 'fascia' | 'concrete';

interface Seg {
  d0: number;
  y0: number;
  d1: number;
  y1: number;
  kind: SegKind;
  color: string;
  /** Tread row index (for the seat texture v). */
  row?: number;
}

export interface StandsBuild {
  group: Group;
  seats: Seat[];
  rr: RoundedRect;
  /** Roof front edge (distance from the inner boundary) and height, for floodlights. */
  roofFront: number;
  roofFrontY: number;
  roof: 'full' | 'partial' | 'none';
  /** Outer height (for the skyline / camera). */
  topY: number;
  outerD: number;
  dispose: () => void;
}

function seatTexture(colors: string[], crowdFill: number): Texture {
  const w = 256;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = colors[0] ?? '#888888';
  ctx.fillRect(0, 0, w, h);
  // Seat backs: 16 per tile.
  const n = 16;
  let s = 7;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const fan = ['#ffffff', '#e6e6e6', '#202020', '#c62828', '#1565c0', '#f9a825', '#2e7d32', '#6a1b9a', ...colors];
  for (let i = 0; i < n; i++) {
    const x = (i / n) * w;
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(x + 2, h * 0.15, w / n - 4, h * 0.55);
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(x + 3, h * 0.17, w / n - 6, h * 0.08);
    // Distant crowd filler: a head and shoulders in some seats.
    if (rnd() < crowdFill) {
      const col = fan[Math.floor(rnd() * fan.length)];
      ctx.fillStyle = col;
      ctx.fillRect(x + 3, h * 0.35, w / n - 6, h * 0.45);
      ctx.fillStyle = ['#f0c8a8', '#c99a72', '#8d5a3b', '#5a3a26'][Math.floor(rnd() * 4)];
      ctx.beginPath();
      ctx.arc(x + w / n / 2, h * 0.26, w / n / 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  return t;
}

function windowTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 32;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#0b0f14';
  ctx.fillRect(0, 0, 128, 32);
  for (let i = 0; i < 8; i++) {
    const g = ctx.createLinearGradient(0, 4, 0, 28);
    g.addColorStop(0, '#fff2d0');
    g.addColorStop(1, '#d8b47a');
    ctx.fillStyle = g;
    ctx.fillRect(i * 16 + 2, 5, 12, 20);
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  return t;
}

function steppedTier(d0: number, y0: number, rows: number, depth: number, rise: number, tread: string, riser: string, rowOffset: number): Seg[] {
  const segs: Seg[] = [];
  let d = d0;
  let y = y0;
  for (let i = 0; i < rows; i++) {
    segs.push({ d0: d, y0: y, d1: d, y1: y + rise, kind: 'riser', color: riser });
    segs.push({ d0: d, y0: y + rise, d1: d + depth, y1: y + rise, kind: 'tread', color: tread, row: rowOffset + i });
    y += rise;
    d += depth;
  }
  return segs;
}

/** Builds the stadium bowl: stepped tiers, VIP facade, back wall and roof. */
export function buildStands(def: StadiumDef, crowdFill: number): StandsBuild {
  const rr: RoundedRect = { hx: 63.5, hz: 44, r: 17 };
  const k = def.standDepth;
  const rowDepth = 0.82;
  const segs: Seg[] = [];
  const structure = def.structureColor;
  const seat = '#ffffff';
  const seat2 = '#f2f2f2';
  const riser = '#3b4046';
  // Front wall.
  segs.push({ d0: 0, y0: 0, d1: 0, y1: 1.3, kind: 'wall', color: '#1d2228' });
  segs.push({ d0: 0, y0: 1.3, d1: 0.9, y1: 1.3, kind: 'concrete', color: '#5b6168' });
  const lowerRows = Math.max(5, Math.round((def.tiers === 1 ? 34 : 24) * k));
  const lower = steppedTier(0.9, 1.3, lowerRows, rowDepth, def.tiers === 1 ? 0.42 : 0.38, seat, riser, 0);
  segs.push(...lower);
  let d = 0.9 + lowerRows * rowDepth;
  let y = 1.3 + lowerRows * (def.tiers === 1 ? 0.42 : 0.38);
  const tierStarts: { d: number; y: number; rows: number; rise: number; tier: number }[] = [
    { d: 0.9, y: 1.3, rows: lowerRows, rise: def.tiers === 1 ? 0.42 : 0.38, tier: 0 },
  ];
  if (def.tiers === 2) {
    // VIP boxes / concourse facade.
    segs.push({ d0: d, y0: y, d1: d + 0.6, y1: y, kind: 'concrete', color: '#4a5058' });
    d += 0.6;
    segs.push({ d0: d, y0: y, d1: d, y1: y + 1.0, kind: 'wall', color: structure });
    segs.push({ d0: d, y0: y + 1.0, d1: d, y1: y + 3.4, kind: 'glass', color: '#ffffff' });
    segs.push({ d0: d, y0: y + 3.4, d1: d - 1.6, y1: y + 3.9, kind: 'wall', color: structure });
    const upperRows = Math.round(26 * k);
    const uy = y + 3.9;
    const ud = d - 1.6;
    const upper = steppedTier(ud, uy, upperRows, rowDepth, 0.5, seat2, riser, lowerRows + 2);
    segs.push(...upper);
    tierStarts.push({ d: ud, y: uy, rows: upperRows, rise: 0.5, tier: 1 });
    d = ud + upperRows * rowDepth;
    y = uy + upperRows * 0.5;
  }
  // Back wall.
  segs.push({ d0: d, y0: y, d1: d + 0.5, y1: y + 2.4, kind: 'wall', color: structure });
  const outerD = d + 0.5;
  const topY = y + 2.4;
  // Outer facade (seen from high cameras).
  segs.push({ d0: outerD, y0: topY, d1: outerD + 1.5, y1: 0, kind: 'wall', color: structure });

  // Sweep.
  const samples = samplePath(rr, 0, 7, 12);
  const parts: Record<string, { pos: number[]; col: number[]; uv: number[]; idx: number[] }> = {};
  const get = (kind: string) => (parts[kind] ??= { pos: [], col: [], uv: [], idx: [] });
  const tmpC = new Color();
  const straightOnly = (sp: PathSample) => sp.part === 1 || sp.part === 3;
  for (const sg of segs) {
    const bucket = sg.kind === 'tread' ? 'tread' : sg.kind === 'glass' ? 'glass' : 'solid';
    const P = get(bucket);
    const base = P.pos.length / 3;
    tmpC.set(sg.color);
    for (let i = 0; i < samples.length; i++) {
      const sp = samples[i];
      // Corner offsets use the radius growth automatically because we displace along the normal.
      for (const [dd, yy] of [
        [sg.d0, sg.y0],
        [sg.d1, sg.y1],
      ]) {
        P.pos.push(sp.x + sp.nx * dd, yy, sp.z + sp.nz * dd);
        P.col.push(tmpC.r, tmpC.g, tmpC.b);
      }
      const u = sp.s / (sg.kind === 'glass' ? 6 : 8.8);
      P.uv.push(u, sg.kind === 'tread' ? 0 : 0, u, 1);
    }
    for (let i = 0; i < samples.length - 1; i++) {
      const a = base + i * 2;
      P.idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  // Roof.
  let roofFront = 0;
  let roofFrontY = 0;
  if (def.roof !== 'none') {
    const P = get('roof');
    const backD = outerD + 0.5;
    const backY = topY + 3.5;
    roofFront = def.tiers === 2 ? 7 : 4;
    roofFrontY = topY + 1.2;
    const roofSegs: [number, number, number, number, string][] = [
      [backD, backY, roofFront, roofFrontY, def.roofColor],
      [roofFront, roofFrontY, roofFront, roofFrontY - 1.3, '#20252b'],
      [roofFront, roofFrontY - 1.3, backD, backY - 1.6, '#3a4048'],
    ];
    for (const [d0, y0, d1, y1, color] of roofSegs) {
      const base = P.pos.length / 3;
      tmpC.set(color);
      let count = 0;
      for (const sp of samples) {
        if (def.roof === 'partial' && !straightOnly(sp)) continue;
        P.pos.push(sp.x + sp.nx * d0, y0, sp.z + sp.nz * d0, sp.x + sp.nx * d1, y1, sp.z + sp.nz * d1);
        P.col.push(tmpC.r, tmpC.g, tmpC.b, tmpC.r, tmpC.g, tmpC.b);
        P.uv.push(0, 0, 0, 1);
        count++;
      }
      for (let i = 0; i < count - 1; i++) {
        const a = base + i * 2;
        // Avoid bridging between the two separate partial roofs.
        const pa = P.pos[(a + 2) * 3] - P.pos[a * 3];
        const pb = P.pos[(a + 2) * 3 + 2] - P.pos[a * 3 + 2];
        if (Math.hypot(pa, pb) > 12) continue;
        P.idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    }
  }

  const group = new Group();
  const disposables: { dispose: () => void }[] = [];
  const seatTex = seatTexture(def.seatColors, crowdFill);
  const winTex = windowTexture();
  disposables.push(seatTex, winTex);
  const mk = (name: string, mat: MeshStandardMaterial) => {
    const P = parts[name];
    if (!P) return;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(P.pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(P.col, 3));
    g.setAttribute('uv', new Float32BufferAttribute(P.uv, 2));
    g.setIndex(P.idx);
    g.computeVertexNormals();
    const m = new Mesh(g, mat);
    m.matrixAutoUpdate = false;
    m.receiveShadow = false;
    group.add(m);
    disposables.push(g, mat);
  };
  mk('solid', new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, side: 2 }));
  mk('tread', new MeshStandardMaterial({ vertexColors: true, map: seatTex, roughness: 0.7 }));
  mk(
    'glass',
    new MeshStandardMaterial({ color: 0x222831, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0.9, roughness: 0.2, metalness: 0.3 }),
  );
  mk('roof', new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.35, side: 2 }));

  // Seats for the crowd (one per spectator position).
  const seats: Seat[] = [];
  const spacing = 0.56;
  for (const tier of tierStarts) {
    for (let r = 0; r < tier.rows; r++) {
      const dd = tier.d + r * rowDepth + rowDepth * 0.55;
      const yy = tier.y + (r + 1) * tier.rise;
      const rowSamples = samplePath(rr, dd, spacing, Math.max(6, Math.round(((rr.r + dd) * Math.PI) / 2 / spacing)));
      const total = rowSamples[rowSamples.length - 1].s;
      for (let i = 0; i < rowSamples.length - 1; i++) {
        const sp = rowSamples[i];
        // Tunnel gap in the near main stand.
        if (sp.part === 1 && Math.abs(sp.x) < 3.2 && tier.tier === 0 && r < 8) continue;
        // Vomitories: small gaps every ~40 m.
        const gap = (sp.s % 42) < 1.6 && r > 3 && r < 9;
        if (gap) continue;
        seats.push({ x: sp.x, y: yy, z: sp.z, part: sp.part, t: sp.s / total, tier: tier.tier });
      }
    }
  }
  return {
    group,
    seats,
    rr,
    roofFront,
    roofFrontY,
    roof: def.roof,
    topY,
    outerD,
    dispose: () => {
      for (const d2 of disposables) d2.dispose();
    },
  };
}
