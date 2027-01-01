import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { smoothstep } from '../../core/math';
import { B, BIND_WORLD } from './Skeleton';

/** Rectangles in UV space (u0, v0, w, h). Shared by geometry and the kit texture painter. */
export const REGIONS = {
  jersey: [0.0, 0.5, 0.5, 0.5],
  sleeve: [0.5, 0.75, 0.25, 0.25],
  shorts: [0.75, 0.75, 0.25, 0.25],
  forearm: [0.5, 0.625, 0.125, 0.125],
  upperArm: [0.625, 0.625, 0.125, 0.125],
  hand: [0.75, 0.625, 0.125, 0.125],
  skin: [0.875, 0.625, 0.125, 0.125],
  socks: [0.5, 0.5, 0.25, 0.125],
  boots: [0.75, 0.5, 0.25, 0.125],
  head: [0.0, 0.0, 0.5, 0.5],
  hair: [0.5, 0.25, 0.25, 0.25],
  thigh: [0.75, 0.375, 0.125, 0.125],
} as const;

export type RegionName = keyof typeof REGIONS;

/** Head rings (y, rx, rz, zOffset) - exported so the texture painter can place the face. */
export const HEAD_RINGS: [number, number, number, number][] = [
  [1.566, 0.022, 0.024, 0.05],
  [1.59, 0.05, 0.062, 0.036],
  [1.625, 0.068, 0.084, 0.018],
  [1.665, 0.077, 0.096, 0.008],
  [1.705, 0.081, 0.1, 0.0],
  [1.745, 0.081, 0.099, -0.006],
  [1.785, 0.072, 0.09, -0.011],
  [1.815, 0.054, 0.068, -0.013],
  [1.836, 0.026, 0.034, -0.013],
];
export const HEAD_Y0 = HEAD_RINGS[0][0];
export const HEAD_Y1 = HEAD_RINGS[HEAD_RINGS.length - 1][0] + 0.008;

type Influence = [number, number][];

interface Ring {
  c: [number, number, number];
  rx: number;
  ry: number;
  /** superellipse exponent (2 = ellipse). */
  n?: number;
}

interface LoftOptions {
  rings: Ring[];
  radial: number;
  /** Basis of the ring plane: first axis (scaled by rx), second axis (scaled by ry). */
  ax: [number, number, number];
  ay: [number, number, number];
  region: RegionName;
  /** Vertical UV range inside the region (0..1) - defaults to full. */
  v0?: number;
  v1?: number;
  weights: (p: Vector3, ringT: number, theta: number) => Influence;
  capStart?: boolean;
  capEnd?: boolean;
  /** Optional per vertex displacement. */
  displace?: (p: Vector3, ringIndex: number, theta: number) => void;
  /** Rotate the seam: theta offset (radians). */
  thetaOffset?: number;
}

const _p = new Vector3();

function uvIn(region: RegionName, u: number, v: number): [number, number] {
  const r = REGIONS[region];
  const inset = 0.03;
  const uu = inset + u * (1 - inset * 2);
  const vv = inset + v * (1 - inset * 2);
  return [r[0] + uu * r[2], r[1] + vv * r[3]];
}

function superCos(t: number, n: number): number {
  const c = Math.cos(t);
  return Math.sign(c) * Math.pow(Math.abs(c), 2 / n);
}
function superSin(t: number, n: number): number {
  const s = Math.sin(t);
  return Math.sign(s) * Math.pow(Math.abs(s), 2 / n);
}

function normalizeInfluence(inf: Influence): [number[], number[]] {
  const map = new Map<number, number>();
  for (const [b, w] of inf) if (w > 0) map.set(b, (map.get(b) ?? 0) + w);
  const arr = Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = arr.reduce((s, a) => s + a[1], 0) || 1;
  const idx = [0, 0, 0, 0];
  const wt = [0, 0, 0, 0];
  arr.forEach(([b, w], i) => {
    idx[i] = b;
    wt[i] = w / sum;
  });
  if (arr.length === 0) wt[0] = 1;
  return [idx, wt];
}

/** Builds a skinned lofted tube (rings connected around). */
function loft(o: LoftOptions): BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const si: number[] = [];
  const sw: number[] = [];
  const index: number[] = [];
  const R = o.radial;
  const nr = o.rings.length;
  const v0 = o.v0 ?? 0;
  const v1 = o.v1 ?? 1;
  const thOff = o.thetaOffset ?? Math.PI;
  for (let i = 0; i < nr; i++) {
    const ring = o.rings[i];
    const n = ring.n ?? 2;
    const t = nr > 1 ? i / (nr - 1) : 0;
    for (let j = 0; j <= R; j++) {
      // theta decreases so texture u runs left->right when viewed from the outside.
      const th = thOff - (j / R) * Math.PI * 2;
      const cx = superCos(th, n) * ring.rx;
      const cy = superSin(th, n) * ring.ry;
      _p.set(
        ring.c[0] + o.ax[0] * cx + o.ay[0] * cy,
        ring.c[1] + o.ax[1] * cx + o.ay[1] * cy,
        ring.c[2] + o.ax[2] * cx + o.ay[2] * cy,
      );
      if (o.displace) o.displace(_p, i, th);
      pos.push(_p.x, _p.y, _p.z);
      const [u, v] = uvIn(o.region, j / R, v0 + (v1 - v0) * t);
      uv.push(u, v);
      const [bi, bw] = normalizeInfluence(o.weights(_p, t, th));
      si.push(...bi);
      sw.push(...bw);
    }
  }
  const row = R + 1;
  for (let i = 0; i < nr - 1; i++) {
    for (let j = 0; j < R; j++) {
      const a = i * row + j;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const addCap = (ringIdx: number, atStart: boolean) => {
    const ring = o.rings[ringIdx];
    const center = pos.length / 3;
    pos.push(ring.c[0], ring.c[1], ring.c[2]);
    const [u, v] = uvIn(o.region, 0.5, atStart ? v0 : v1);
    uv.push(u, v);
    _p.set(ring.c[0], ring.c[1], ring.c[2]);
    const [bi, bw] = normalizeInfluence(o.weights(_p, atStart ? 0 : 1, 0));
    si.push(...bi);
    sw.push(...bw);
    const base = ringIdx * row;
    for (let j = 0; j < R; j++) {
      if (atStart) index.push(center, base + j, base + j + 1);
      else index.push(center, base + j + 1, base + j);
    }
  };
  if (o.capStart) addCap(0, true);
  if (o.capEnd) addCap(nr - 1, false);

  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(sw, 4));
  g.setIndex(index);
  ensureOutward(g, o);
  g.computeVertexNormals();
  fixSeamNormals(g, nr, row);
  return g;
}

/** Flip winding if the first quad's normal points inwards. */
function ensureOutward(g: BufferGeometry, o: LoftOptions): void {
  const idx = g.getIndex();
  const p = g.getAttribute('position');
  if (!idx || o.rings.length < 2) return;
  const mid = Math.floor((o.rings.length - 1) / 2);
  const row = o.radial + 1;
  const quad = mid * o.radial * 6;
  const a = idx.getX(quad);
  const b = idx.getX(quad + 1);
  const c = idx.getX(quad + 2);
  const va = new Vector3().fromBufferAttribute(p, a);
  const vb = new Vector3().fromBufferAttribute(p, b);
  const vc = new Vector3().fromBufferAttribute(p, c);
  const n = new Vector3().subVectors(vb, va).cross(new Vector3().subVectors(vc, va));
  const ring = o.rings[mid];
  const out = va.clone().sub(new Vector3(ring.c[0], ring.c[1], ring.c[2]));
  void row;
  if (n.dot(out) < 0) {
    const arr = idx.array as Uint16Array | Uint32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const t = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = t;
    }
    idx.needsUpdate = true;
  }
}

function fixSeamNormals(g: BufferGeometry, rings: number, row: number): void {
  const n = g.getAttribute('normal');
  for (let i = 0; i < rings; i++) {
    const a = i * row;
    const b = a + row - 1;
    const x = n.getX(a) + n.getX(b);
    const y = n.getY(a) + n.getY(b);
    const z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l);
    n.setXYZ(b, x / l, y / l, z / l);
  }
  n.needsUpdate = true;
}

const wp = (name: keyof typeof B) => BIND_WORLD[B[name]];

/** Weight helper for a limb segment from joint of `bone` to joint of `child`. */
function limbWeights(parent: number, bone: number, child: number) {
  return (_: Vector3, t: number): Influence => {
    const inf: Influence = [];
    const wParent = t < 0.22 ? 0.5 * (1 - smoothstep(0, 0.22, t)) : 0;
    const wChild = t > 0.78 ? 0.5 * smoothstep(0.78, 1, t) : 0;
    inf.push([parent, wParent], [bone, 1 - wParent - wChild], [child, wChild]);
    return inf;
  };
}

/** Rings along the line from a to b with radius profile [(t, rx, ry)]. */
function limbRings(a: [number, number, number], b: [number, number, number], profile: [number, number, number][], n = 2): Ring[] {
  return profile.map(([t, rx, ry]) => ({
    c: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
    rx,
    ry,
    n,
  }));
}

export type HairStyle = 0 | 1 | 2 | 3 | 4 | 5;

const cache = new Map<string, BufferGeometry>();

/**
 * Procedural footballer body (bind pose for a 1.80 m player), skinned to the skeleton in Skeleton.ts.
 * `detail` 0 = low, 1 = medium, 2 = high.
 */
export function buildPlayerGeometry(hairStyle: number, detail: number): BufferGeometry {
  const key = `${hairStyle}:${detail}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const R = detail >= 2 ? 22 : detail === 1 ? 16 : 11;
  const r = detail >= 2 ? 14 : detail === 1 ? 10 : 8;
  const parts: BufferGeometry[] = [];
  const X: [number, number, number] = [1, 0, 0];
  const Z: [number, number, number] = [0, 0, 1];
  const Y: [number, number, number] = [0, 1, 0];

  // ---------------- Torso (jersey)
  const torsoRings: [number, number, number, number, number][] = [
    // y, rx, rz, zoff, n
    [0.965, 0.172, 0.118, 0.0, 2.3],
    [0.99, 0.168, 0.114, 0.0, 2.3],
    [1.05, 0.152, 0.104, 0.006, 2.2],
    [1.12, 0.155, 0.106, 0.01, 2.2],
    [1.2, 0.17, 0.114, 0.014, 2.3],
    [1.28, 0.182, 0.118, 0.015, 2.4],
    [1.355, 0.19, 0.112, 0.01, 2.7],
    [1.415, 0.192, 0.1, 0.0, 3.0],
    [1.462, 0.14, 0.078, 0.0, 2.4],
    [1.495, 0.07, 0.062, 0.006, 2],
  ];
  const torsoW = (p: Vector3): Influence => {
    const y = p.y;
    const wSpine = smoothstep(0.95, 1.1, y) * (1 - smoothstep(1.16, 1.3, y));
    const wChest = smoothstep(1.16, 1.3, y);
    const wHips = 1 - smoothstep(0.95, 1.1, y);
    const inf: Influence = [
      [B.hips, wHips],
      [B.spine, wSpine],
      [B.chest, wChest],
    ];
    const ax = Math.abs(p.x);
    if (y > 1.3 && ax > 0.1) {
      const w = smoothstep(0.1, 0.19, ax) * smoothstep(1.3, 1.44, y) * 0.5;
      const side = p.x > 0 ? 'l' : 'r';
      inf.push([side === 'l' ? B.lUpperArm : B.rUpperArm, w], [side === 'l' ? B.lClav : B.rClav, w * 0.5]);
      inf[2][1] *= 1 - w;
    }
    return inf;
  };
  parts.push(
    loft({
      rings: torsoRings.map(([y, rx, rz, zo, n]) => ({ c: [0, y, zo], rx, ry: rz, n })),
      radial: R,
      ax: X,
      ay: Z,
      region: 'jersey',
      weights: torsoW,
    }),
  );
  // Jersey hem flare (slightly larger ring below the jersey, over the shorts).
  parts.push(
    loft({
      rings: [
        { c: [0, 0.94, 0], rx: 0.178, ry: 0.124, n: 2.3 },
        { c: [0, 0.975, 0], rx: 0.174, ry: 0.12, n: 2.3 },
      ],
      radial: R,
      ax: X,
      ay: Z,
      region: 'jersey',
      v0: 0,
      v1: 0.04,
      weights: () => [[B.hips, 1]],
    }),
  );

  // ---------------- Shorts (pelvis)
  parts.push(
    loft({
      rings: [
        { c: [0, 0.8, -0.005], rx: 0.15, ry: 0.11, n: 2.4 },
        { c: [0, 0.86, -0.004], rx: 0.166, ry: 0.118, n: 2.4 },
        { c: [0, 0.93, 0], rx: 0.17, ry: 0.118, n: 2.3 },
        { c: [0, 0.975, 0], rx: 0.166, ry: 0.112, n: 2.3 },
      ],
      radial: R,
      ax: X,
      ay: Z,
      region: 'shorts',
      v0: 0.55,
      v1: 1,
      capStart: true,
      weights: (p) => {
        const side = p.x > 0 ? B.lThigh : B.rThigh;
        const w = smoothstep(0.9, 0.8, p.y) * smoothstep(0.02, 0.1, Math.abs(p.x)) * 0.5;
        return [
          [B.hips, 1 - w],
          [side, w],
        ];
      },
    }),
  );

  for (const side of ['l', 'r'] as const) {
    const s = side === 'l' ? 1 : -1;
    const thigh = side === 'l' ? B.lThigh : B.rThigh;
    const shin = side === 'l' ? B.lShin : B.rShin;
    const foot = side === 'l' ? B.lFoot : B.rFoot;
    const toe = side === 'l' ? B.lToe : B.rToe;
    const hip = wp(side === 'l' ? 'lThigh' : 'rThigh');
    const knee = wp(side === 'l' ? 'lShin' : 'rShin');
    const ankle = wp(side === 'l' ? 'lFoot' : 'rFoot');
    const clav = side === 'l' ? B.lClav : B.rClav;
    const upper = side === 'l' ? B.lUpperArm : B.rUpperArm;
    const fore = side === 'l' ? B.lForeArm : B.rForeArm;
    const hand = side === 'l' ? B.lHand : B.rHand;
    const shoulder = wp(side === 'l' ? 'lUpperArm' : 'rUpperArm');
    const elbow = wp(side === 'l' ? 'lForeArm' : 'rForeArm');
    const wrist = wp(side === 'l' ? 'lHand' : 'rHand');

    // Shorts leg (flared tube).
    const shortTop: [number, number, number] = [hip[0] * 0.92, hip[1] + 0.06, hip[2]];
    const shortBot: [number, number, number] = [hip[0] * 1.08, hip[1] - 0.23, hip[2] + 0.005];
    parts.push(
      loft({
        rings: limbRings(shortTop, shortBot, [
          [0, 0.1, 0.1],
          [0.35, 0.098, 0.096],
          [0.75, 0.094, 0.09],
          [1, 0.096, 0.092],
        ]),
        radial: r,
        ax: X,
        ay: Z,
        region: 'shorts',
        v0: 0,
        v1: 0.5,
        weights: (_p, t) => [
          [B.hips, 0.45 * (1 - t)],
          [thigh, 0.55 + 0.45 * t],
        ],
      }),
    );
    // Thigh (skin).
    parts.push(
      loft({
        rings: limbRings([hip[0], hip[1] - 0.12, hip[2]], knee, [
          [0, 0.082, 0.08],
          [0.3, 0.077, 0.078],
          [0.65, 0.066, 0.066],
          [0.9, 0.056, 0.056],
          [1, 0.053, 0.055],
        ]),
        radial: r,
        ax: X,
        ay: Z,
        region: 'thigh',
        weights: (_p, t) => {
          const wC = t > 0.75 ? 0.5 * smoothstep(0.75, 1, t) : 0;
          return [
            [thigh, 1 - wC],
            [shin, wC],
          ];
        },
      }),
    );
    // Shin + sock.
    parts.push(
      loft({
        rings: limbRings(knee, [ankle[0], ankle[1] + 0.02, ankle[2]], [
          [0, 0.052, 0.054],
          [0.12, 0.054, 0.058],
          [0.3, 0.056, 0.062],
          [0.5, 0.05, 0.055],
          [0.72, 0.042, 0.045],
          [0.9, 0.036, 0.038],
          [1, 0.035, 0.037],
        ]),
        radial: r,
        ax: X,
        ay: Z,
        region: 'socks',
        weights: limbWeights(thigh, shin, foot),
      }),
    );
    // Boot (loft along +Z).
    const bootRings: [number, number, number][] = [
      // z, half width, top height
      [-0.072, 0.03, 0.06],
      [-0.055, 0.042, 0.092],
      [-0.02, 0.046, 0.105],
      [0.03, 0.05, 0.09],
      [0.08, 0.052, 0.07],
      [0.13, 0.05, 0.055],
      [0.175, 0.042, 0.044],
      [0.205, 0.028, 0.034],
      [0.222, 0.012, 0.024],
    ];
    parts.push(
      loft({
        rings: bootRings.map(([z, hw, top]) => ({ c: [ankle[0] + s * 0.004, top / 2 + 0.004, z], rx: hw, ry: top / 2, n: 2.4 })),
        radial: r,
        ax: X,
        ay: Y,
        region: 'boots',
        capStart: true,
        capEnd: true,
        thetaOffset: Math.PI / 2,
        displace: (p) => {
          if (p.y < 0.006) p.y = 0.006;
        },
        weights: (p) => {
          const w = smoothstep(0.06, 0.13, p.z);
          return [
            [foot, 1 - w],
            [toe, w],
          ];
        },
      }),
    );

    // Sleeve (short).
    const sleeveTop: [number, number, number] = [shoulder[0] - s * 0.01, shoulder[1] + 0.02, shoulder[2]];
    const sleeveBot: [number, number, number] = [shoulder[0] + s * 0.012, shoulder[1] - 0.15, shoulder[2]];
    parts.push(
      loft({
        rings: limbRings(sleeveTop, sleeveBot, [
          [0, 0.066, 0.068],
          [0.4, 0.064, 0.062],
          [1, 0.06, 0.058],
        ]),
        radial: r,
        ax: X,
        ay: Z,
        region: 'sleeve',
        weights: (_p, t) => [
          [clav, 0.35 * (1 - t)],
          [upper, 0.65 + 0.35 * t],
        ],
      }),
    );
    // Upper arm.
    parts.push(
      loft({
        rings: limbRings([shoulder[0], shoulder[1] - 0.06, shoulder[2]], elbow, [
          [0, 0.052, 0.054],
          [0.4, 0.05, 0.05],
          [0.8, 0.043, 0.043],
          [1, 0.04, 0.04],
        ]),
        radial: r,
        ax: X,
        ay: Z,
        region: 'upperArm',
        weights: (_p, t) => {
          const wC = t > 0.78 ? 0.5 * smoothstep(0.78, 1, t) : 0;
          return [
            [upper, 1 - wC],
            [fore, wC],
          ];
        },
      }),
    );
    // Forearm.
    parts.push(
      loft({
        rings: limbRings(elbow, wrist, [
          [0, 0.04, 0.04],
          [0.2, 0.043, 0.041],
          [0.6, 0.035, 0.03],
          [1, 0.028, 0.023],
        ]),
        radial: r,
        ax: X,
        ay: Z,
        region: 'forearm',
        weights: limbWeights(upper, fore, hand),
      }),
    );
    // Hand (flattened mitten).
    parts.push(
      loft({
        rings: limbRings(wrist, [wrist[0], wrist[1] - 0.18, wrist[2] + 0.01], [
          [0, 0.03, 0.022],
          [0.3, 0.044, 0.022],
          [0.65, 0.042, 0.018],
          [0.9, 0.032, 0.014],
          [1, 0.016, 0.01],
        ]),
        radial: Math.max(8, r - 2),
        ax: [0, 0, 1],
        ay: [s, 0, 0],
        region: 'hand',
        capEnd: true,
        weights: (_p, t) => [
          [fore, t < 0.15 ? 0.3 : 0],
          [hand, t < 0.15 ? 0.7 : 1],
        ],
      }),
    );
    // Ear.
    parts.push(
      loft({
        rings: [
          { c: [s * 0.078, 1.668, -0.004], rx: 0.004, ry: 0.012 },
          { c: [s * 0.084, 1.69, -0.006], rx: 0.007, ry: 0.02 },
          { c: [s * 0.083, 1.715, -0.008], rx: 0.006, ry: 0.016 },
          { c: [s * 0.078, 1.728, -0.008], rx: 0.003, ry: 0.006 },
        ],
        radial: 8,
        ax: X,
        ay: Z,
        region: 'skin',
        capStart: true,
        capEnd: true,
        weights: () => [[B.head, 1]],
      }),
    );
  }

  // ---------------- Neck
  parts.push(
    loft({
      rings: [
        { c: [0, 1.47, -0.004], rx: 0.058, ry: 0.056 },
        { c: [0, 1.53, 0.0], rx: 0.053, ry: 0.052 },
        { c: [0, 1.6, 0.004], rx: 0.05, ry: 0.05 },
      ],
      radial: r,
      ax: X,
      ay: Z,
      region: 'skin',
      weights: (_p, t) => [
        [B.chest, t < 0.3 ? 0.5 * (1 - t / 0.3) : 0],
        [B.neck, t < 0.3 ? 0.5 + 0.5 * (t / 0.3) : 1 - 0.5 * smoothstep(0.6, 1, t)],
        [B.head, 0.5 * smoothstep(0.6, 1, t)],
      ],
    }),
  );

  // ---------------- Head with nose / brow shaping.
  const headRings = HEAD_RINGS.map(([y, rx, rz, zo]) => ({ c: [0, y, zo] as [number, number, number], rx, ry: rz, n: 2.15 }));
  const headFront = (th: number) => {
    // theta where the point faces +Z is PI/2.
    const d = Math.atan2(Math.sin(th - Math.PI / 2), Math.cos(th - Math.PI / 2));
    return d;
  };
  parts.push(
    loft({
      rings: headRings,
      radial: R,
      ax: X,
      ay: Z,
      region: 'head',
      capStart: true,
      capEnd: true,
      displace: (p, i, th) => {
        const d = headFront(th);
        const y = p.y;
        // Nose.
        const nose = Math.exp(-(d * d) / 0.018) * Math.exp(-((y - 1.675) * (y - 1.675)) / 0.0006);
        p.z += nose * 0.024;
        // Brow ridge.
        const brow = Math.exp(-(d * d) / 0.22) * Math.exp(-((y - 1.728) * (y - 1.728)) / 0.00018);
        p.z += brow * 0.006;
        // Eye sockets.
        const eye = Math.exp(-((Math.abs(d) - 0.34) ** 2) / 0.012) * Math.exp(-((y - 1.706) * (y - 1.706)) / 0.00022);
        p.z -= eye * 0.006;
        // Flatter face.
        if (Math.abs(d) < 0.9 && i > 0) p.z -= 0.004 * Math.cos(d);
      },
      weights: (p) => [
        [B.head, p.y < 1.585 ? 0.85 : 1],
        [B.neck, p.y < 1.585 ? 0.15 : 0],
      ],
    }),
  );

  // ---------------- Hair
  const style = hairStyle as HairStyle;
  if (style !== 4) {
    const thick = style === 1 ? 0.0035 : style === 2 ? 0.05 : style === 5 ? 0.014 : 0.011;
    const hairlineFront = style === 2 ? 1.752 : 1.762;
    const rings: Ring[] = [];
    const startY = style === 3 ? 1.6 : 1.675;
    const src = HEAD_RINGS.filter((h) => h[0] >= startY - 0.03);
    if (style === 3) rings.push({ c: [0, 1.585, -0.02], rx: 0.07, ry: 0.07, n: 2 });
    for (const [y, rx, rz, zo] of src) {
      rings.push({ c: [0, y, zo], rx: rx + thick, ry: rz + thick, n: 2.15 });
    }
    parts.push(
      loft({
        rings,
        radial: R,
        ax: X,
        ay: Z,
        region: 'hair',
        capEnd: true,
        displace: (p, _i, th) => {
          const d = headFront(th);
          const front = Math.cos(d); // 1 at the face
          const hairline = hairlineFront - (1 - Math.max(0, front)) * 0.075;
          const low = style === 3 ? (front > 0.35 ? hairline : 1.6) : hairline - (front < -0.3 ? 0.055 : 0);
          if (p.y < low) {
            // Tuck below-hairline vertices inside the skull.
            const k = 0.9;
            p.x *= k;
            p.z = p.z * k - 0.004;
          }
          if (style === 2) {
            const bump = Math.sin(th * 7) * Math.sin(p.y * 90) * 0.006;
            p.x += Math.sign(p.x) * bump;
            p.y += 0.018 * smoothstep(1.76, 1.84, p.y);
          }
          if (style === 5 && front > 0.4 && p.y > 1.77) {
            p.y += 0.02 * front;
            p.z += 0.012 * front;
          }
          if (style === 3 && front < 0.2 && p.y < 1.72) {
            p.z -= 0.012;
          }
        },
        weights: () => [[B.head, 1]],
      }),
    );
  }

  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('Failed to merge player geometry');
  for (const p of parts) p.dispose();
  merged.computeBoundingSphere();
  cache.set(key, merged);
  return merged;
}

export function disposePlayerGeometryCache(): void {
  for (const g of cache.values()) g.dispose();
  cache.clear();
}
