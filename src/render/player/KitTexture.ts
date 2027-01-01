import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace, type Texture } from 'three';
import { drawCrest } from '../../data/crest';
import type { CrestDef, Kit } from '../../data/types';
import { HEAD_RINGS, REGIONS, type RegionName } from './PlayerGeometry';

export interface PlayerPaint {
  kit: Kit;
  crest: CrestDef | null;
  number: number;
  name: string;
  skin: string;
  hair: string;
  beard: number;
  isGK: boolean;
  /** Referee style: no crest, no sponsor. */
  official?: boolean;
  captain?: boolean;
  sponsor?: string;
  boots?: string;
  size: number;
}

type Ctx = CanvasRenderingContext2D;

function createCanvas(size: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    return c;
  }
  return new OffscreenCanvas(size, size);
}

/** Canvas rectangle for a UV region. */
function rect(region: RegionName, size: number): [number, number, number, number] {
  const r = REGIONS[region];
  const x = r[0] * size;
  const y = (1 - (r[1] + r[3])) * size;
  return [x, y, r[2] * size, r[3] * size];
}

/** Map a point (u, v) inside a region (0..1, v up) to canvas coords. */
function at(region: RegionName, size: number, u: number, v: number): [number, number] {
  const [x, y, w, h] = rect(region, size);
  const inset = 0.03;
  const uu = inset + u * (1 - inset * 2);
  const vv = inset + v * (1 - inset * 2);
  return [x + uu * w, y + (1 - vv) * h];
}

function fillRegion(ctx: Ctx, region: RegionName, size: number, color: string): void {
  const [x, y, w, h] = rect(region, size);
  ctx.fillStyle = color;
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
}

function shade(hex: string, f: number): string {
  const v = parseInt(hex.replace('#', ''), 16);
  let r = (v >> 16) & 255;
  let g = (v >> 8) & 255;
  let b = v & 255;
  if (f < 0) {
    r *= 1 + f;
    g *= 1 + f;
    b *= 1 + f;
  } else {
    r += (255 - r) * f;
    g += (255 - g) * f;
    b += (255 - b) * f;
  }
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

function noise(ctx: Ctx, x: number, y: number, w: number, h: number, amount: number, seed: number, scale = 2): void {
  let s = seed;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const n = Math.floor((w * h) / (scale * scale * 3));
  for (let i = 0; i < n; i++) {
    const a = (rnd() - 0.5) * amount;
    ctx.fillStyle = a > 0 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${-a})`;
    ctx.fillRect(x + rnd() * w, y + rnd() * h, scale, scale);
  }
}

function paintJersey(ctx: Ctx, size: number, o: PlayerPaint): void {
  const k = o.kit;
  const [x, y, w, h] = rect('jersey', size);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - 1, y - 1, w + 2, h + 2);
  ctx.clip();
  ctx.fillStyle = k.primary;
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  const P = (u: number, v: number) => at('jersey', size, u, v);
  ctx.fillStyle = k.secondary;
  switch (o.isGK || o.official ? 'plain' : k.pattern) {
    case 'stripes': {
      const n = 10;
      for (let i = 0; i < n; i++) {
        const [sx] = P(i / n + 0.025, 0);
        ctx.fillRect(sx, y, w / n / 2, h);
      }
      break;
    }
    case 'pinstripes': {
      for (let i = 0; i < 28; i++) {
        const [sx] = P(i / 28, 0);
        ctx.fillRect(sx, y, Math.max(1, w / 160), h);
      }
      break;
    }
    case 'hoops': {
      for (let i = 0; i < 6; i++) {
        const [, sy] = P(0, i / 6 + 0.08);
        ctx.fillRect(x, sy - h / 14, w, h / 12);
      }
      break;
    }
    case 'sash': {
      // Front: from the left shoulder (u~0.46) to the right hip (u~0.04); back: mirrored.
      for (const [u0, u1] of [
        [0.44, 0.06],
        [0.56, 0.94],
      ]) {
        const [ax, ay] = P(u0, 0.95);
        const [bx, by] = P(u1, 0.05);
        ctx.strokeStyle = k.secondary;
        ctx.lineWidth = w * 0.07;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      break;
    }
    case 'halves': {
      const [hx] = P(0.25, 0);
      const [hx2] = P(0.75, 0);
      ctx.fillRect(hx, y, hx2 - hx, h);
      break;
    }
    case 'chevron': {
      for (const uc of [0.25, 0.75]) {
        const [l, t] = P(uc - 0.2, 0.78);
        const [c, m] = P(uc, 0.62);
        const [r] = P(uc + 0.2, 0.78);
        ctx.strokeStyle = k.secondary;
        ctx.lineWidth = h * 0.07;
        ctx.beginPath();
        ctx.moveTo(l, t);
        ctx.lineTo(c, m);
        ctx.lineTo(r, t);
        ctx.stroke();
      }
      break;
    }
    case 'gradient': {
      const g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, k.primary);
      g.addColorStop(1, k.secondary);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      break;
    }
    default:
      break;
  }
  // Side panels.
  ctx.fillStyle = shade(k.accent, -0.05);
  for (const u of [0, 0.5, 1]) {
    const [sx] = P(u, 0);
    ctx.fillRect(sx - w * 0.008, y, w * 0.016, h);
  }
  // Collar + V-neck.
  ctx.fillStyle = k.accent;
  const [, cy] = P(0, 0.965);
  ctx.fillRect(x, y, w, cy - y + h * 0.02);
  const [vx0, vy0] = P(0.205, 1);
  const [vx1, vy1] = P(0.25, 0.9);
  const [vx2] = P(0.295, 1);
  ctx.beginPath();
  ctx.moveTo(vx0, vy0);
  ctx.lineTo(vx1, vy1);
  ctx.lineTo(vx2, vy0);
  ctx.closePath();
  ctx.fill();
  // Hem band.
  const [, hy] = P(0, 0.04);
  ctx.fillStyle = shade(k.primary, -0.18);
  ctx.fillRect(x, hy, w, y + h - hy);
  // Fabric texture.
  noise(ctx, x, y, w, h, 0.05, o.number * 97 + 13, Math.max(1, size / 256));

  if (!o.official) {
    // Crest (left chest = u ~0.33).
    if (o.crest) {
      const [cxp, cyp] = P(0.335, 0.8);
      const cw = w * 0.07;
      drawCrest(ctx, o.crest, cxp - cw / 2, cyp - cw * 0.6, cw);
    }
    // Sponsor.
    const sponsor = o.sponsor ?? 'NOVA';
    const [sx, sy] = P(0.25, 0.6);
    ctx.fillStyle = o.kit.number;
    ctx.font = `800 ${Math.round(h * 0.085)}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sponsor, sx, sy);
    // Small front number (right chest).
    const [fx, fy] = P(0.165, 0.8);
    ctx.font = `800 ${Math.round(h * 0.07)}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    ctx.fillText(String(o.number), fx, fy);
    // Back: name + big number.
    const [nx, ny] = P(0.75, 0.85);
    ctx.font = `700 ${Math.round(h * 0.06)}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    ctx.fillText(o.name.slice(0, 12), nx, ny);
    const [bx, by] = P(0.75, 0.58);
    ctx.font = `800 ${Math.round(h * 0.3)}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    ctx.lineWidth = Math.max(2, h * 0.012);
    ctx.strokeStyle = shade(o.kit.primary, -0.35);
    ctx.strokeText(String(o.number), bx, by);
    ctx.fillText(String(o.number), bx, by);
  }
  ctx.restore();
}

function paintLimbRegion(ctx: Ctx, region: RegionName, size: number, color: string, cuff: string | null, cuffAtEnd: boolean, seed: number): void {
  fillRegion(ctx, region, size, color);
  const [x, y, w, h] = rect(region, size);
  noise(ctx, x, y, w, h, 0.04, seed, Math.max(1, size / 256));
  if (cuff) {
    ctx.fillStyle = cuff;
    // v=1 is the distal end for limbs (canvas top of the region).
    if (cuffAtEnd) ctx.fillRect(x - 1, y - 1, w + 2, h * 0.16);
    else ctx.fillRect(x - 1, y + h * 0.84, w + 2, h * 0.17);
  }
}

function headV(yw: number): number {
  const rings = HEAD_RINGS;
  for (let i = 1; i < rings.length; i++) {
    if (yw <= rings[i][0]) {
      const u = (yw - rings[i - 1][0]) / (rings[i][0] - rings[i - 1][0]);
      return (i - 1 + u) / (rings.length - 1);
    }
  }
  return 1;
}

function paintHead(ctx: Ctx, size: number, o: PlayerPaint): void {
  const [x, y, w, h] = rect('head', size);
  fillRegion(ctx, 'head', size, o.skin);
  const P = (u: number, v: number) => at('head', size, u, v);
  // Subtle shading: darker back of the head & jaw.
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.06)');
  g.addColorStop(0.25, 'rgba(0,0,0,0)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.06)');
  g.addColorStop(0.75, 'rgba(0,0,0,0.12)');
  g.addColorStop(1, 'rgba(0,0,0,0.06)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  noise(ctx, x, y, w, h, 0.03, 7, Math.max(1, size / 256));
  // Scalp under the hair.
  if (o.hair) {
    const [, hy] = P(0, headV(1.755));
    ctx.fillStyle = o.hair;
    ctx.fillRect(x - 1, y - 1, w + 2, hy - y + 1);
    // Sideburns / back hairline.
    const [, by] = P(0, headV(1.66));
    ctx.fillRect(at('head', size, 0.62, 0)[0], y, w * 0.28, by - y);
  }
  const eyeV = headV(1.705);
  const browV = headV(1.727);
  const mouthV = headV(1.624);
  const du = 0.054;
  // Eyes.
  for (const s of [-1, 1]) {
    const [ex, ey] = P(0.25 + s * du, eyeV);
    const ew = w * 0.034;
    const eh = h * 0.018;
    ctx.fillStyle = '#f3efe9';
    ctx.beginPath();
    ctx.ellipse(ex, ey, ew, eh, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a2a1c';
    ctx.beginPath();
    ctx.arc(ex, ey, eh * 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0b0b0b';
    ctx.beginPath();
    ctx.arc(ex, ey, eh * 0.45, 0, Math.PI * 2);
    ctx.fill();
    // Upper lid line.
    ctx.strokeStyle = 'rgba(30,20,15,0.6)';
    ctx.lineWidth = Math.max(1, h * 0.005);
    ctx.beginPath();
    ctx.ellipse(ex, ey, ew, eh, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
    // Brows.
    const [bx, by] = P(0.25 + s * du, browV);
    ctx.strokeStyle = o.hair || '#2a1d14';
    ctx.lineWidth = Math.max(1.5, h * 0.014);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx - ew * 1.1, by + eh * 0.2);
    ctx.quadraticCurveTo(bx, by - eh * 0.6, bx + ew * 1.1, by + eh * 0.1);
    ctx.stroke();
  }
  // Nose shadow.
  const [nx, ny] = P(0.25, headV(1.668));
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.beginPath();
  ctx.ellipse(nx, ny, w * 0.016, h * 0.012, 0, 0, Math.PI * 2);
  ctx.fill();
  // Mouth.
  const [mx, my] = P(0.25, mouthV);
  ctx.strokeStyle = 'rgba(90,40,35,0.85)';
  ctx.lineWidth = Math.max(1.5, h * 0.01);
  ctx.beginPath();
  ctx.moveTo(mx - w * 0.028, my);
  ctx.quadraticCurveTo(mx, my + h * 0.008, mx + w * 0.028, my);
  ctx.stroke();
  // Beard / stubble.
  if (o.beard > 0) {
    ctx.fillStyle = o.beard === 1 ? 'rgba(20,14,10,0.22)' : (o.hair || '#2a1d14');
    const [jx0] = P(0.1, 0);
    const [jx1, jy1] = P(0.4, headV(1.655));
    const [, jy0] = P(0, 0.02);
    ctx.globalAlpha = o.beard === 1 ? 1 : 0.9;
    ctx.beginPath();
    ctx.moveTo(jx0, jy1);
    ctx.quadraticCurveTo((jx0 + jx1) / 2, jy1 + h * 0.03, jx1, jy1);
    ctx.lineTo(jx1, jy0);
    ctx.lineTo(jx0, jy0);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    // Keep the lips visible.
    ctx.strokeStyle = 'rgba(120,55,45,0.9)';
    ctx.lineWidth = Math.max(1.5, h * 0.01);
    ctx.beginPath();
    ctx.moveTo(mx - w * 0.026, my);
    ctx.quadraticCurveTo(mx, my + h * 0.008, mx + w * 0.026, my);
    ctx.stroke();
  }
}

/** Paints the per-player texture atlas (kit + skin + face + hair). */
export function paintPlayerTexture(o: PlayerPaint): Texture {
  const size = o.size;
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d') as Ctx;
  ctx.fillStyle = o.skin;
  ctx.fillRect(0, 0, size, size);
  const k = o.kit;
  paintJersey(ctx, size, o);
  const sleeveColor = o.isGK || o.official ? k.primary : k.pattern === 'halves' ? k.primary : k.primary;
  paintLimbRegion(ctx, 'sleeve', size, sleeveColor, k.accent, true, 3);
  if (o.captain) {
    const [x, y, w, h] = rect('sleeve', size);
    ctx.fillStyle = '#f5c518';
    ctx.fillRect(x + w * 0.5, y + h * 0.55, w * 0.5, h * 0.2);
  }
  const longSleeve = o.isGK;
  paintLimbRegion(ctx, 'upperArm', size, longSleeve ? k.primary : o.skin, null, false, 4);
  paintLimbRegion(ctx, 'forearm', size, longSleeve ? k.primary : o.skin, longSleeve ? k.accent : null, true, 5);
  paintLimbRegion(ctx, 'hand', size, o.isGK ? k.secondary : o.skin, null, false, 6);
  if (o.isGK) {
    const [x, y, w, h] = rect('hand', size);
    ctx.fillStyle = k.accent;
    ctx.fillRect(x, y + h * 0.75, w, h * 0.25);
  }
  fillRegion(ctx, 'skin', size, o.skin);
  fillRegion(ctx, 'thigh', size, o.skin);
  // Shorts.
  fillRegion(ctx, 'shorts', size, k.shorts);
  {
    const [x, y, w, h] = rect('shorts', size);
    noise(ctx, x, y, w, h, 0.05, 11, Math.max(1, size / 256));
    ctx.fillStyle = k.accent;
    for (const u of [0, 0.5, 1]) {
      const [sx] = at('shorts', size, u, 0);
      ctx.fillRect(sx - w * 0.02, y, w * 0.04, h * 0.55);
    }
    // Waistband.
    ctx.fillStyle = shade(k.shorts, -0.2);
    ctx.fillRect(x, y, w, h * 0.06);
    if (!o.official) {
      const [nx, ny] = at('shorts', size, 0.62, 0.72);
      ctx.fillStyle = k.number === k.shorts ? k.accent : shade(k.shorts, 0.6);
      ctx.font = `800 ${Math.round(h * 0.14)}px "Barlow Condensed", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(o.number), nx, ny);
    }
  }
  // Socks.
  paintLimbRegion(ctx, 'socks', size, k.socks, null, false, 8);
  {
    const [x, y, w, h] = rect('socks', size);
    ctx.fillStyle = k.accent;
    ctx.fillRect(x - 1, y + h * 0.82, w + 2, h * 0.07);
    ctx.fillStyle = shade(k.socks, -0.25);
    ctx.fillRect(x - 1, y + h * 0.9, w + 2, h * 0.1);
    // Tape / ankle.
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(x - 1, y, w + 2, h * 0.08);
  }
  // Boots.
  const boot = o.boots ?? '#111111';
  fillRegion(ctx, 'boots', size, boot);
  {
    const [, y, w, h] = rect('boots', size);
    ctx.fillStyle = shade(boot, boot === '#ffffff' ? -0.6 : 0.55);
    const [s0] = at('boots', size, 0.18, 0);
    const [s1] = at('boots', size, 0.7, 0);
    ctx.fillRect(s0, y + h * 0.3, w * 0.08, h * 0.5);
    ctx.fillRect(s1, y + h * 0.3, w * 0.08, h * 0.5);
    // Sole.
    const [sx0] = at('boots', size, 0.4, 0);
    const [sx1] = at('boots', size, 0.6, 0);
    ctx.fillStyle = '#1b1b1b';
    ctx.fillRect(sx0, y, sx1 - sx0, h);
  }
  // Hair.
  fillRegion(ctx, 'hair', size, o.hair || o.skin);
  {
    const [x, y, w, h] = rect('hair', size);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 90; i++) {
      const sx = x + ((i * 37) % 100) / 100 * w;
      ctx.beginPath();
      ctx.moveTo(sx, y);
      ctx.lineTo(sx + ((i % 7) - 3) * 2, y + h);
      ctx.stroke();
    }
    noise(ctx, x, y, w, h, 0.12, 21, Math.max(1, size / 256));
  }
  paintHead(ctx, size, o);

  const tex = new CanvasTexture(canvas as HTMLCanvasElement);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

let roughTex: Texture | null = null;

/** Shared roughness map (green channel) with the same UV layout. */
export function regionRoughnessTexture(): Texture {
  if (roughTex) return roughTex;
  const size = 64;
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d') as Ctx;
  const val = (v: number) => {
    const c = Math.round(v * 255);
    return `rgb(${c},${c},${c})`;
  };
  ctx.fillStyle = val(0.6);
  ctx.fillRect(0, 0, size, size);
  const set = (r: RegionName, v: number) => fillRegion(ctx, r, size, val(v));
  set('jersey', 0.78);
  set('sleeve', 0.78);
  set('shorts', 0.62);
  set('socks', 0.88);
  set('boots', 0.32);
  set('hair', 0.9);
  set('head', 0.58);
  set('skin', 0.58);
  set('thigh', 0.6);
  set('upperArm', 0.6);
  set('forearm', 0.6);
  set('hand', 0.62);
  roughTex = new CanvasTexture(canvas as HTMLCanvasElement);
  roughTex.needsUpdate = true;
  return roughTex;
}
