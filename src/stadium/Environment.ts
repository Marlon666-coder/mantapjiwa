import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Points,
  PointsMaterial,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  type Texture,
} from 'three';
import type { TimeOfDay } from '../data/types';
import { Rng } from '../core/rng';
import { PITCH } from '../sim/constants';
import { samplePath, type RoundedRect } from './Path';

export interface SkyColors {
  top: string;
  horizon: string;
  bottom: string;
  sun: string;
  sunDir: Vector3;
  sunSize: number;
}

export function skyColors(time: TimeOfDay): SkyColors {
  switch (time) {
    case 'day':
      return { top: '#3d7fd6', horizon: '#b9d8f2', bottom: '#8aa5b8', sun: '#fff4dc', sunDir: new Vector3(-0.45, 0.78, -0.42).normalize(), sunSize: 0.9994 };
    case 'sunset':
      return { top: '#2b3b73', horizon: '#ff9a5a', bottom: '#5a3b3b', sun: '#ffcf8a', sunDir: new Vector3(-0.85, 0.16, -0.5).normalize(), sunSize: 0.9988 };
    default:
      return { top: '#03060d', horizon: '#1a2741', bottom: '#05070b', sun: '#000000', sunDir: new Vector3(0, -1, 0), sunSize: 1 };
  }
}

export class Sky {
  readonly mesh: Mesh;
  readonly stars: Points | null = null;
  private readonly mat: ShaderMaterial;

  constructor(time: TimeOfDay) {
    const c = skyColors(time);
    this.mat = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new Color(c.top).convertSRGBToLinear() },
        uHorizon: { value: new Color(c.horizon).convertSRGBToLinear() },
        uBottom: { value: new Color(c.bottom).convertSRGBToLinear() },
        uSun: { value: new Color(c.sun).convertSRGBToLinear() },
        uSunDir: { value: c.sunDir },
        uSunSize: { value: c.sunSize },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom; uniform vec3 uSun; uniform vec3 uSunDir; uniform float uSunSize;
        varying vec3 vDir;
        void main() {
          float h = vDir.y;
          vec3 col = h > 0.0 ? mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.55)) : mix(uHorizon, uBottom, clamp(-h * 3.0, 0.0, 1.0));
          float sd = dot(normalize(vDir), normalize(uSunDir));
          col += uSun * (smoothstep(uSunSize, 1.0, sd) * 4.0 + pow(max(sd, 0.0), 24.0) * 0.35);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.mesh = new Mesh(new SphereGeometry(900, 32, 16), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    if (time === 'night') {
      const rng = new Rng(3);
      const pts: number[] = [];
      for (let i = 0; i < 900; i++) {
        const th = rng.next() * Math.PI * 2;
        const y = 0.15 + rng.next() * 0.85;
        const r = Math.sqrt(1 - y * y);
        pts.push(Math.cos(th) * r * 800, y * 800, Math.sin(th) * r * 800);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pts, 3));
      (this as { stars: Points | null }).stars = new Points(g, new PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.7, depthWrite: false }));
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    if (this.stars) {
      this.stars.geometry.dispose();
      (this.stars.material as PointsMaterial).dispose();
    }
  }
}

function glowTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.2, 'rgba(255,248,230,0.8)');
  g.addColorStop(0.5, 'rgba(255,240,210,0.18)');
  g.addColorStop(1, 'rgba(255,240,210,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Floodlight fixtures + glow sprites. */
export class Floodlights {
  readonly group = new Group();
  private readonly disposables: { dispose: () => void }[] = [];
  private readonly glowMat: PointsMaterial;

  constructor(style: 'towers' | 'roof', rr: RoundedRect, roofFront: number, roofY: number, on: boolean, glow: boolean) {
    const lampMat = new MeshBasicMaterial({ color: on ? new Color(1.6, 1.55, 1.4) : new Color(0.55, 0.56, 0.58) });
    const housingMat = new MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.6, metalness: 0.5 });
    this.disposables.push(lampMat, housingMat);
    const tex = glowTexture();
    this.disposables.push(tex);
    this.glowMat = new PointsMaterial({
      map: tex,
      size: 14,
      sizeAttenuation: true,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      opacity: on ? 0.55 : 0,
      color: 0xfff4e0,
    });
    this.disposables.push(this.glowMat);
    const glowPts: number[] = [];
    const lampGeo = new BoxGeometry(1.3, 0.7, 0.18);
    this.disposables.push(lampGeo);
    const dummy = new Object3D();
    if (style === 'roof' && roofFront > 0) {
      const samples = samplePath(rr, roofFront + 0.4, 5.5, 8);
      const lamps = new InstancedMesh(lampGeo, lampMat, samples.length * 2);
      let n = 0;
      for (const s of samples) {
        for (let k = 0; k < 2; k++) {
          const x = s.x - s.nx * 0.2;
          const z = s.z - s.nz * 0.2;
          dummy.position.set(x + (k ? s.nz : -s.nz) * 1.4, roofY - 1.7, z + (k ? -s.nx : s.nx) * 1.4);
          dummy.lookAt(0, 0, 0);
          dummy.updateMatrix();
          lamps.setMatrixAt(n++, dummy.matrix);
          if (k === 0 && n % 4 === 1) glowPts.push(dummy.position.x, dummy.position.y, dummy.position.z);
        }
      }
      lamps.count = n;
      this.group.add(lamps);
      this.glowMat.size = 10;
    } else {
      // Four corner towers.
      const towerGeo = new CylinderGeometry(0.45, 1.1, 48, 8);
      const headGeo = new BoxGeometry(9, 5.5, 0.6);
      this.disposables.push(towerGeo, headGeo);
      const lamps = new InstancedMesh(new PlaneGeometry(0.9, 0.9), lampMat, 4 * 24);
      this.disposables.push(lamps.geometry);
      let n = 0;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const tx = sx * (rr.hx + 6);
          const tz = sz * (rr.hz + 6);
          const tower = new Mesh(towerGeo, housingMat);
          tower.position.set(tx, 24, tz);
          this.group.add(tower);
          const head = new Mesh(headGeo, housingMat);
          head.position.set(tx, 49, tz);
          head.lookAt(0, 0, 0);
          this.group.add(head);
          for (let i = 0; i < 24; i++) {
            const lx = ((i % 6) - 2.5) * 1.35;
            const ly = (Math.floor(i / 6) - 1.5) * 1.2;
            dummy.position.set(lx, ly, 0.35);
            dummy.rotation.set(0, 0, 0);
            dummy.updateMatrix();
            dummy.matrix.premultiply(head.matrix);
            lamps.setMatrixAt(n++, dummy.matrix);
          }
          glowPts.push(tx * 0.99, 49, tz * 0.99);
        }
      }
      this.group.add(lamps);
      this.glowMat.size = 38;
    }
    if (glow && on) {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(glowPts, 3));
      this.disposables.push(g);
      const p = new Points(g, this.glowMat);
      p.frustumCulled = false;
      this.group.add(p);
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

/** Dugouts, tunnel, corner flags, pitch-side cameras and a distant skyline. */
export class Extras {
  readonly group = new Group();
  private readonly flags: Mesh[] = [];
  private readonly disposables: { dispose: () => void }[] = [];
  private t = 0;

  constructor(accent: string, homeColor: string, awayColor: string, time: TimeOfDay, skyline: boolean) {
    const dark = new MeshStandardMaterial({ color: 0x1c2026, roughness: 0.7, metalness: 0.3 });
    const glass = new MeshStandardMaterial({ color: 0x9fb4c4, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.35 });
    const seatH = new MeshStandardMaterial({ color: homeColor, roughness: 0.6 });
    const seatA = new MeshStandardMaterial({ color: awayColor, roughness: 0.6 });
    const accentM = new MeshStandardMaterial({ color: accent, roughness: 0.5 });
    const white = new MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.5 });
    this.disposables.push(dark, glass, seatH, seatA, accentM, white);
    const z = PITCH.halfW + 3.4;
    // Dugouts.
    for (const s of [-1, 1]) {
      const g = new Group();
      const base = new Mesh(new BoxGeometry(9, 0.3, 2), dark);
      base.position.y = 0.15;
      const back = new Mesh(new BoxGeometry(9, 2.1, 0.15), dark);
      back.position.set(0, 1.05, 0.95);
      const roof = new Mesh(new BoxGeometry(9.2, 0.08, 2.2), glass);
      roof.position.set(0, 2.15, 0);
      roof.rotation.x = -0.08;
      const seats = new Mesh(new BoxGeometry(8.4, 0.5, 0.6), s < 0 ? seatH : seatA);
      seats.position.set(0, 0.55, 0.55);
      for (const m of [base, back, roof, seats]) {
        this.disposables.push(m.geometry);
        g.add(m);
      }
      g.position.set(s * 9.5, 0, z);
      this.group.add(g);
    }
    // Tunnel (retractable).
    const tunnel = new Group();
    const shell = new Mesh(new CylinderGeometry(1.7, 1.7, 7, 16, 1, true, 0, Math.PI), accentM);
    shell.rotation.z = Math.PI / 2;
    shell.rotation.y = Math.PI / 2;
    shell.position.set(0, 0.1, 0);
    const inner = new Mesh(new PlaneGeometry(3.2, 2.2), new MeshBasicMaterial({ color: 0x050607 }));
    inner.position.set(0, 1.1, 3.4);
    inner.rotation.y = Math.PI;
    this.disposables.push(shell.geometry, inner.geometry, inner.material as MeshBasicMaterial);
    tunnel.add(shell, inner);
    tunnel.position.set(0, 0, PITCH.halfW + 6.5);
    this.group.add(tunnel);
    // Fourth official table.
    const table = new Mesh(new BoxGeometry(2.4, 0.9, 0.9), white);
    table.position.set(0, 0.45, z - 0.3);
    this.disposables.push(table.geometry);
    this.group.add(table);
    // Corner flags.
    const poleGeo = new CylinderGeometry(0.02, 0.02, 1.5, 6);
    const flagGeo = new PlaneGeometry(0.42, 0.3, 6, 1);
    flagGeo.translate(0.21, 0, 0);
    const flagMat = new MeshStandardMaterial({ color: accent, side: 2, roughness: 0.7 });
    this.disposables.push(poleGeo, flagGeo, flagMat);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pole = new Mesh(poleGeo, white);
        pole.position.set(sx * PITCH.halfL, 0.75, sz * PITCH.halfW);
        const flag = new Mesh(flagGeo.clone(), flagMat);
        flag.position.set(sx * PITCH.halfL, 1.35, sz * PITCH.halfW);
        this.disposables.push(flag.geometry);
        this.flags.push(flag);
        this.group.add(pole, flag);
      }
    }
    // Pitch-side cameras + photographers behind the goals.
    const camBody = new BoxGeometry(0.5, 0.35, 0.7);
    const tripod = new CylinderGeometry(0.04, 0.2, 1.4, 5);
    this.disposables.push(camBody, tripod);
    for (const [x, zz] of [
      [-30, PITCH.halfW + 4],
      [30, PITCH.halfW + 4],
      [PITCH.halfL + 4.5, -12],
      [PITCH.halfL + 4.5, 12],
      [-PITCH.halfL - 4.5, -12],
      [-PITCH.halfL - 4.5, 12],
    ]) {
      const t = new Mesh(tripod, dark);
      t.position.set(x, 0.7, zz);
      const b = new Mesh(camBody, dark);
      b.position.set(x, 1.55, zz);
      b.lookAt(0, 1.5, 0);
      this.group.add(t, b);
    }
    if (skyline) this.buildSkyline(time);
  }

  private buildSkyline(time: TimeOfDay): void {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    ctx.fillStyle = time === 'night' ? '#0b0f16' : '#5d6d7e';
    ctx.fillRect(0, 0, 64, 128);
    const rng = new Rng(9);
    for (let y = 4; y < 128; y += 8) {
      for (let x = 4; x < 64; x += 8) {
        const lit = rng.next() < (time === 'day' ? 0.15 : 0.45);
        ctx.fillStyle = lit ? (time === 'day' ? '#a9c3d9' : '#ffd79a') : time === 'night' ? '#121822' : '#4a5866';
        ctx.fillRect(x, y, 4, 5);
      }
    }
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.wrapS = tex.wrapT = RepeatWrapping;
    const mat = new MeshStandardMaterial({
      map: tex,
      emissive: time === 'day' ? 0x000000 : 0xffffff,
      emissiveMap: time === 'day' ? null : tex,
      emissiveIntensity: time === 'night' ? 0.6 : 0.25,
      roughness: 0.8,
    });
    const geo = new BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const n = 110;
    const inst = new InstancedMesh(geo, mat, n);
    const d = new Object3D();
    for (let i = 0; i < n; i++) {
      const a = rng.next() * Math.PI * 2;
      const r = 230 + rng.next() * 240;
      d.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      const h = 20 + Math.pow(rng.next(), 2) * 110;
      d.scale.set(14 + rng.next() * 26, h, 14 + rng.next() * 26);
      d.rotation.y = rng.next() * Math.PI;
      d.updateMatrix();
      inst.setMatrixAt(i, d.matrix);
    }
    this.disposables.push(tex, mat, geo);
    this.group.add(inst);
  }

  update(dt: number): void {
    this.t += dt;
    for (let i = 0; i < this.flags.length; i++) {
      const f = this.flags[i];
      f.rotation.y = Math.sin(this.t * 1.7 + i) * 0.5 + 0.6;
      const pos = f.geometry.getAttribute('position');
      for (let v = 0; v < pos.count; v++) {
        const x = pos.getX(v);
        pos.setZ(v, Math.sin(this.t * 6 + x * 12 + i) * 0.03 * (x / 0.42));
      }
      pos.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
