/** Rounded rectangle path around the pitch used to sweep stands, roofs and crowd rows. */
export interface PathSample {
  x: number;
  z: number;
  nx: number;
  nz: number;
  /** Arc length at this sample (for texture u). */
  s: number;
  /** Which side: 0 right end (+X), 1 near side (+Z), 2 left end, 3 far side (-Z), 4..7 corners. */
  part: number;
}

export interface RoundedRect {
  hx: number;
  hz: number;
  r: number;
}

/** Samples the path offset outwards by `d`. */
export function samplePath(rr: RoundedRect, d: number, straightStep: number, arcSegs: number): PathSample[] {
  const out: PathSample[] = [];
  const { hx, hz, r } = rr;
  const cx = hx - r;
  const cz = hz - r;
  const R = r + d;
  let s = 0;
  let px = NaN;
  let pz = NaN;
  const push = (x: number, z: number, nx: number, nz: number, part: number) => {
    if (!Number.isNaN(px)) s += Math.hypot(x - px, z - pz);
    px = x;
    pz = z;
    out.push({ x, z, nx, nz, s, part });
  };
  const straight = (x0: number, z0: number, x1: number, z1: number, nx: number, nz: number, part: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.ceil(len / straightStep));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      push(x0 + (x1 - x0) * t + nx * d, z0 + (z1 - z0) * t + nz * d, nx, nz, part);
    }
  };
  const arc = (ccx: number, ccz: number, a0: number, part: number) => {
    for (let i = 0; i < arcSegs; i++) {
      const a = a0 + (i / arcSegs) * (Math.PI / 2);
      const nx = Math.cos(a);
      const nz = Math.sin(a);
      push(ccx + nx * R, ccz + nz * R, nx, nz, part);
    }
  };
  straight(hx, -cz, hx, cz, 1, 0, 0);
  arc(cx, cz, 0, 4);
  straight(cx, hz, -cx, hz, 0, 1, 1);
  arc(-cx, cz, Math.PI / 2, 5);
  straight(-hx, cz, -hx, -cz, -1, 0, 2);
  arc(-cx, -cz, Math.PI, 6);
  straight(-cx, -hz, cx, -hz, 0, -1, 3);
  arc(cx, -cz, Math.PI * 1.5, 7);
  // close the loop
  const f = out[0];
  push(f.x, f.z, f.nx, f.nz, f.part);
  return out;
}

export function pathLength(rr: RoundedRect, d: number): number {
  return 2 * (rr.hx - rr.r) * 2 + 2 * (rr.hz - rr.r) * 2 + 2 * Math.PI * (rr.r + d);
}
