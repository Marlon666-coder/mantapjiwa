import {
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from 'three';
import { PITCH } from '../sim/constants';

function grassTexture(size: number): Texture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#b8b8b8';
  ctx.fillRect(0, 0, size, size);
  let s = 12345;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  // Blades: short strokes with varied brightness.
  const n = size * size * 0.35;
  for (let i = 0; i < n; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const v = 120 + rnd() * 135;
    ctx.strokeStyle = `rgba(${v},${v},${v},0.55)`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 2, y + (rnd() - 0.5) * 3);
    ctx.stroke();
  }
  // Soft patches (wear) for large-scale variation when sampled at low frequency.
  for (let i = 0; i < 26; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = size * (0.05 + rnd() * 0.15);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rnd() < 0.5;
    g.addColorStop(0, dark ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Thin quad strip from (x1,z1) to (x2,z2) with width w. */
function lineQuad(x1: number, z1: number, x2: number, z2: number, w: number): number[] {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const l = Math.hypot(dx, dz) || 1;
  const nx = (-dz / l) * (w / 2);
  const nz = (dx / l) * (w / 2);
  const y = 0;
  return [
    x1 + nx, y, z1 + nz,
    x1 - nx, y, z1 - nz,
    x2 + nx, y, z2 + nz,
    x2 + nx, y, z2 + nz,
    x1 - nx, y, z1 - nz,
    x2 - nx, y, z2 - nz,
  ];
}

function arc(cx: number, cz: number, r: number, a0: number, a1: number, w: number, seg: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < seg; i++) {
    const t0 = a0 + ((a1 - a0) * i) / seg;
    const t1 = a0 + ((a1 - a0) * (i + 1)) / seg;
    const r0 = r - w / 2;
    const r1 = r + w / 2;
    const p = (a: number, rr: number) => [cx + Math.cos(a) * rr, 0, cz + Math.sin(a) * rr];
    const A = p(t0, r0), Bq = p(t0, r1), C = p(t1, r0), D = p(t1, r1);
    out.push(...A, ...C, ...Bq, ...Bq, ...C, ...D);
  }
  return out;
}

function disc(cx: number, cz: number, r: number, seg = 16): number[] {
  const out: number[] = [];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    out.push(cx, 0, cz, cx + Math.cos(a1) * r, 0, cz + Math.sin(a1) * r, cx + Math.cos(a0) * r, 0, cz + Math.sin(a0) * r);
  }
  return out;
}

export function buildLineGeometry(): BufferGeometry {
  const w = PITCH.lineWidth;
  const L = PITCH.halfL;
  const W = PITCH.halfW;
  const v: number[] = [];
  // Touch lines and goal lines.
  v.push(...lineQuad(-L - w / 2, -W, L + w / 2, -W, w));
  v.push(...lineQuad(-L - w / 2, W, L + w / 2, W, w));
  v.push(...lineQuad(-L, -W, -L, W, w));
  v.push(...lineQuad(L, -W, L, W, w));
  // Halfway line, centre circle, spot.
  v.push(...lineQuad(0, -W, 0, W, w));
  v.push(...arc(0, 0, PITCH.centerRadius, 0, Math.PI * 2, w, 96));
  v.push(...disc(0, 0, 0.15));
  for (const s of [-1, 1]) {
    const gx = s * L;
    const bx = gx - s * PITCH.boxDepth;
    const sx = gx - s * PITCH.sixDepth;
    // Penalty area.
    v.push(...lineQuad(gx, -PITCH.boxHalfW, bx, -PITCH.boxHalfW, w));
    v.push(...lineQuad(gx, PITCH.boxHalfW, bx, PITCH.boxHalfW, w));
    v.push(...lineQuad(bx, -PITCH.boxHalfW - w / 2, bx, PITCH.boxHalfW + w / 2, w));
    // Goal area.
    v.push(...lineQuad(gx, -PITCH.sixHalfW, sx, -PITCH.sixHalfW, w));
    v.push(...lineQuad(gx, PITCH.sixHalfW, sx, PITCH.sixHalfW, w));
    v.push(...lineQuad(sx, -PITCH.sixHalfW - w / 2, sx, PITCH.sixHalfW + w / 2, w));
    // Penalty spot + arc.
    const px = gx - s * PITCH.penaltySpot;
    v.push(...disc(px, 0, 0.12));
    const cosA = (PITCH.boxDepth - PITCH.penaltySpot) / PITCH.centerRadius;
    const a = Math.acos(cosA);
    if (s > 0) v.push(...arc(px, 0, PITCH.centerRadius, Math.PI - a, Math.PI + a, w, 28));
    else v.push(...arc(px, 0, PITCH.centerRadius, -a, a, w, 28));
    // Corner arcs.
    for (const zs of [-1, 1]) {
      const a0 = s > 0 ? (zs > 0 ? Math.PI : Math.PI / 2) : zs > 0 ? -Math.PI / 2 : 0;
      v.push(...arc(gx, zs * W, PITCH.cornerRadius, a0, a0 + Math.PI / 2, w, 10));
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(v, 3));
  const n: number[] = [];
  for (let i = 0; i < v.length / 3; i++) n.push(0, 1, 0);
  g.setAttribute('normal', new Float32BufferAttribute(n, 3));
  return g;
}

export interface PitchOptions {
  textureSize: number;
  anisotropy: number;
  stripeWidth: number;
}

export class Pitch {
  readonly group = new Group();
  private readonly grassMat: MeshStandardMaterial;
  private readonly tex: Texture;

  constructor(o: PitchOptions) {
    this.tex = grassTexture(o.textureSize);
    this.tex.anisotropy = o.anisotropy;
    this.tex.repeat.set(70, 48);
    const mat = new MeshStandardMaterial({ color: 0x4c8f35, map: this.tex, roughness: 0.93, metalness: 0 });
    const stripe = o.stripeWidth;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uStripe = { value: stripe };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPitchPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vPitchPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPitchPos;\nuniform float uStripe;')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
  {
    float inPitch = step(abs(vPitchPos.x), ${(PITCH.halfL + 0.5).toFixed(2)}) * step(abs(vPitchPos.z), ${(PITCH.halfW + 0.5).toFixed(2)});
    float s = step(0.5, fract((vPitchPos.x + 100.0) / uStripe)) * 2.0 - 1.0;
    vec3 vd = normalize(cameraPosition - vPitchPos);
    float sheen = s * (0.075 + 0.06 * vd.x * s);
    float macro = texture2D(map, vPitchPos.xz * 0.013).r - 0.72;
    float edge = 1.0 - inPitch;
    diffuseColor.rgb *= 1.0 + sheen * inPitch + macro * 0.35 - edge * 0.08;
  }`,
        );
    };
    this.grassMat = mat;
    const grass = new Mesh(new PlaneGeometry(132, 96, 1, 1), mat);
    grass.rotation.x = -Math.PI / 2;
    grass.receiveShadow = true;
    this.group.add(grass);

    const lineMat = new MeshStandardMaterial({
      color: 0xf4f7f2,
      roughness: 0.85,
      emissive: 0x2a2a2a,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      side: DoubleSide,
    });
    const lines = new Mesh(buildLineGeometry(), lineMat);
    lines.position.y = 0.006;
    lines.receiveShadow = true;
    this.group.add(lines);
  }

  dispose(): void {
    this.tex.dispose();
    this.grassMat.dispose();
    this.group.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
  }
}
