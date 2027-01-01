import type { CrestDef, CrestEmblem, CrestShape } from './types';

/** Crests are drawn in a 100 x 120 box. Layers are shared by the SVG (UI) and Canvas (3D textures) renderers. */
export interface CrestLayer {
  d: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  /** Uniform scale about the crest centre (50, 60). */
  scale?: number;
  /** Clip the layer to the (inner) crest shape. */
  clip?: boolean;
}

export const CREST_W = 100;
export const CREST_H = 120;

const SHAPES: Record<CrestShape, string> = {
  shield: 'M50 4 L92 14 L92 56 C92 86 72 104 50 116 C28 104 8 86 8 56 L8 14 Z',
  round: 'M50 12 A48 48 0 1 1 49.99 12 Z',
  modern: 'M14 8 H86 Q94 8 94 16 V68 Q94 90 50 114 Q6 90 6 68 V16 Q6 8 14 8 Z',
  classic: 'M8 10 Q30 16 50 6 Q70 16 92 10 V60 Q90 96 50 114 Q10 96 8 60 Z',
  diamond: 'M50 4 L96 60 L50 116 L4 60 Z',
  hexagon: 'M50 4 L94 30 L94 90 L50 116 L6 90 L6 30 Z',
};

function starPath(cx: number, cy: number, r1: number, r2: number, points = 5): string {
  let d = '';
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? r1 : r2;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    d += `${i === 0 ? 'M' : 'L'}${(cx + Math.cos(a) * r).toFixed(2)} ${(cy + Math.sin(a) * r).toFixed(2)} `;
  }
  return d + 'Z';
}

function polygonPath(cx: number, cy: number, r: number, n: number, rot = -Math.PI / 2): string {
  let d = '';
  for (let i = 0; i < n; i++) {
    const a = rot + (i * Math.PI * 2) / n;
    d += `${i === 0 ? 'M' : 'L'}${(cx + Math.cos(a) * r).toFixed(2)} ${(cy + Math.sin(a) * r).toFixed(2)} `;
  }
  return d + 'Z';
}

function emblemLayers(e: CrestEmblem, fg: string, dark: string): CrestLayer[] {
  switch (e) {
    case 'star':
      return [{ d: starPath(50, 50, 22, 9), fill: fg }];
    case 'ball': {
      const layers: CrestLayer[] = [
        { d: 'M50 30 A20 20 0 1 1 49.99 30 Z', fill: '#f5f5f5', stroke: dark, strokeWidth: 2 },
        { d: polygonPath(50, 50, 7.5, 5), fill: dark },
      ];
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        const x1 = 50 + Math.cos(a) * 7.5;
        const y1 = 50 + Math.sin(a) * 7.5;
        const x2 = 50 + Math.cos(a) * 19;
        const y2 = 50 + Math.sin(a) * 19;
        layers.push({ d: `M${x1.toFixed(2)} ${y1.toFixed(2)} L${x2.toFixed(2)} ${y2.toFixed(2)}`, stroke: dark, strokeWidth: 2 });
      }
      return layers;
    }
    case 'wing':
      return [
        {
          d: 'M26 64 C30 44 46 32 76 28 C70 34 68 38 70 41 C63 43 61 46 63 49 C56 51 54 54 56 57 C48 59 40 61 26 64 Z',
          fill: fg,
        },
      ];
    case 'wave':
      return [
        { d: 'M24 54 C30 46 38 46 44 54 S56 62 62 54 S72 46 78 50 L78 58 C72 54 68 58 62 62 S50 70 44 62 S32 58 24 62 Z', fill: fg },
        { d: 'M24 68 C30 60 38 60 44 68 S56 76 62 68 S72 60 78 64 L78 70 C72 66 68 70 62 74 S50 80 44 74 S32 70 24 74 Z', fill: fg },
      ];
    case 'mountain':
      return [
        { d: 'M22 70 L42 36 L50 48 L58 30 L80 70 Z', fill: fg },
        { d: 'M58 30 L64 40 L60 39 L57 43 L53 39 Z', fill: dark },
      ];
    case 'bolt':
      return [{ d: 'M57 24 L35 57 L49 57 L41 80 L67 44 L53 44 L61 24 Z', fill: fg }];
    case 'crown':
      return [
        { d: 'M27 64 L29 36 L40 50 L50 30 L60 50 L71 36 L73 64 Z', fill: fg },
        { d: 'M27 67 H73 V74 H27 Z', fill: fg },
      ];
    case 'tower':
      return [
        { d: 'M34 74 V40 H38 V33 H44 V40 H48 V33 H52 V40 H56 V33 H62 V40 H66 V74 Z', fill: fg },
        { d: 'M45 74 V62 Q50 55 55 62 V74 Z', fill: dark },
      ];
    case 'leaf':
      return [
        { d: 'M50 26 C68 38 70 58 50 76 C30 58 32 38 50 26 Z', fill: fg },
        { d: 'M50 32 V72 M50 48 L42 42 M50 56 L58 50 M50 64 L42 58', stroke: dark, strokeWidth: 2 },
      ];
    case 'sun': {
      const layers: CrestLayer[] = [{ d: 'M50 39 A11 11 0 1 1 49.99 39 Z', fill: fg }];
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI * 2) / 10;
        const x0 = 50 + Math.cos(a - 0.14) * 14;
        const y0 = 50 + Math.sin(a - 0.14) * 14;
        const x1 = 50 + Math.cos(a) * 23;
        const y1 = 50 + Math.sin(a) * 23;
        const x2 = 50 + Math.cos(a + 0.14) * 14;
        const y2 = 50 + Math.sin(a + 0.14) * 14;
        layers.push({ d: `M${x0.toFixed(2)} ${y0.toFixed(2)} L${x1.toFixed(2)} ${y1.toFixed(2)} L${x2.toFixed(2)} ${y2.toFixed(2)} Z`, fill: fg });
      }
      return layers;
    }
    case 'anchor':
      return [
        { d: 'M50 24 A5.5 5.5 0 1 1 49.99 24 Z', stroke: fg, strokeWidth: 3.5 },
        { d: 'M48 35 H52 V68 C58 67 64 62 66 55 L71 57 C67 68 59 74 50 74 C41 74 33 68 29 57 L34 55 C36 62 42 67 48 68 Z', fill: fg },
        { d: 'M39 41 H61 V45.5 H39 Z', fill: fg },
      ];
    case 'flame':
      return [
        {
          d: 'M50 22 C59 35 67 42 65 57 C64 67 57 76 50 76 C42 76 35 68 35 59 C35 50 42 46 44 37 C47 44 48 48 52 50 C54 42 52 32 50 22 Z',
          fill: fg,
        },
        { d: 'M50 52 C55 58 57 62 56 67 C55 71 52 73 50 73 C47 73 44 70 44 66 C44 61 48 59 50 52 Z', fill: dark },
      ];
  }
}

export function crestLayers(c: CrestDef): CrestLayer[] {
  const shape = SHAPES[c.shape];
  const layers: CrestLayer[] = [
    { d: shape, fill: c.accent },
    { d: shape, fill: c.primary, scale: 0.9 },
  ];
  if (c.stripes) {
    for (let x = 14; x < 92; x += 16) {
      layers.push({ d: `M${x} 0 H${x + 8} V120 H${x} Z`, fill: c.secondary, clip: true });
    }
    // Keep the emblem readable over stripes.
    layers.push({ d: 'M50 24 A27 27 0 1 1 49.99 24 Z', fill: c.primary, clip: true });
  }
  const dark = c.primary;
  const fg = c.stripes ? c.accent : c.secondary;
  layers.push(...emblemLayers(c.emblem, fg, dark));
  // Name band.
  layers.push({ d: 'M18 82 H82 V98 H18 Z', fill: c.accent, clip: true });
  return layers;
}

export function crestTextColor(c: CrestDef): string {
  return c.primary;
}

/** Draw a crest into a 2D canvas context. (x, y) is the top-left corner, w the width. */
export function drawCrest(ctx: CanvasRenderingContext2D, c: CrestDef, x: number, y: number, w: number): void {
  const s = w / CREST_W;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const inner = new Path2D(SHAPES[c.shape]);
  for (const layer of crestLayers(c)) {
    ctx.save();
    if (layer.clip) {
      // Clip to the inner (90%) crest shape, then undo the scale for the layer itself.
      ctx.translate(50, 60);
      ctx.scale(0.9, 0.9);
      ctx.translate(-50, -60);
      ctx.clip(inner);
      ctx.translate(50, 60);
      ctx.scale(1 / 0.9, 1 / 0.9);
      ctx.translate(-50, -60);
    }
    if (layer.scale && layer.scale !== 1) {
      ctx.translate(50, 60);
      ctx.scale(layer.scale, layer.scale);
      ctx.translate(-50, -60);
    }
    const p = new Path2D(layer.d);
    if (layer.fill) {
      ctx.fillStyle = layer.fill;
      ctx.fill(p);
    }
    if (layer.stroke) {
      ctx.strokeStyle = layer.stroke;
      ctx.lineWidth = layer.strokeWidth ?? 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke(p);
    }
    ctx.restore();
  }
  ctx.fillStyle = crestTextColor(c);
  ctx.font = '800 14px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(c.initials, 50, 90.5);
  ctx.restore();
}

export function crestShapePath(shape: CrestShape): string {
  return SHAPES[shape];
}
