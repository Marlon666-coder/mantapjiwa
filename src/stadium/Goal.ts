import {
  BufferAttribute,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  type Texture,
  type Vector3,
} from 'three';
import { PITCH } from '../sim/constants';

function netTexture(): Texture {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, s, s);
  ctx.strokeStyle = 'rgba(255,255,255,1)';
  ctx.lineWidth = 4;
  // Hexagonal-ish diamond mesh.
  ctx.beginPath();
  ctx.moveTo(0, s / 2);
  ctx.lineTo(s / 2, 0);
  ctx.lineTo(s, s / 2);
  ctx.lineTo(s / 2, s);
  ctx.closePath();
  ctx.stroke();
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

interface Ripple {
  z: number;
  y: number;
  t: number;
  amp: number;
}

/** A goal frame with nets. side = -1 (left, x<0) or +1 (right). */
export class Goal {
  readonly group = new Group();
  private readonly back: Mesh;
  private readonly roof: Mesh;
  private readonly backBase: Float32Array;
  private readonly roofBase: Float32Array;
  private readonly ripples: Ripple[] = [];
  private readonly tex: Texture;
  private readonly mats: MeshStandardMaterial[] = [];

  constructor(readonly side: number, castShadow: boolean) {
    const gx = side * PITCH.halfL;
    const r = PITCH.postRadius;
    const hw = PITCH.goalHalfW + r;
    const gh = PITCH.goalHeight;
    const depth = PITCH.goalDepth;
    const frameMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.15 });
    const barMat = new MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.5, metalness: 0.4 });
    this.mats.push(frameMat, barMat);
    const post = new CylinderGeometry(r, r, gh + r, 14);
    for (const zs of [-1, 1]) {
      const m = new Mesh(post, frameMat);
      m.position.set(gx, (gh + r) / 2, zs * hw);
      m.castShadow = castShadow;
      this.group.add(m);
    }
    const bar = new Mesh(new CylinderGeometry(r, r, hw * 2 + r * 2, 14), frameMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(gx, gh + r, 0);
    bar.castShadow = castShadow;
    this.group.add(bar);
    // Support frame at the back.
    const thin = new CylinderGeometry(0.025, 0.025, 1, 8);
    const addTube = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
      const m = new Mesh(thin, barMat);
      const dx = x2 - x1;
      const dy = y2 - y1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dy, dz);
      m.scale.y = len;
      m.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
      m.lookAt(x2, y2, z2);
      m.rotateX(Math.PI / 2);
      this.group.add(m);
    };
    const bx = gx + side * depth;
    for (const zs of [-1, 1]) {
      addTube(gx, gh, zs * hw, bx, gh * 0.82, zs * hw);
      addTube(bx, 0, zs * hw, bx, gh * 0.82, zs * hw);
      addTube(gx, 0.02, zs * hw, bx, 0.02, zs * hw);
    }
    addTube(bx, gh * 0.82, -hw, bx, gh * 0.82, hw);
    addTube(bx, 0.02, -hw, bx, 0.02, hw);

    this.tex = netTexture();
    const netMat = new MeshStandardMaterial({
      map: this.tex,
      alphaTest: 0.45,
      transparent: false,
      side: DoubleSide,
      color: 0xf2f2f2,
      roughness: 0.9,
    });
    this.mats.push(netMat);
    const cell = 0.14;
    // Back net: plane in the ZY plane.
    const backGeo = new PlaneGeometry(hw * 2, gh * 0.82, 26, 10);
    (backGeo.getAttribute('uv') as BufferAttribute).array.forEach((_, i, arr) => {
      (arr as Float32Array)[i] *= i % 2 === 0 ? (hw * 2) / cell : (gh * 0.82) / cell;
    });
    this.back = new Mesh(backGeo, netMat);
    this.back.rotation.y = Math.PI / 2;
    this.back.position.set(bx, (gh * 0.82) / 2, 0);
    this.group.add(this.back);
    // Roof and side nets built directly in world space (no rotations).
    const mapPlane = (segU: number, segV: number, fn: (u: number, v: number) => [number, number, number], uScale: number, vScale: number) => {
      const g = new PlaneGeometry(1, 1, segU, segV);
      const pos = g.getAttribute('position') as BufferAttribute;
      const uv = g.getAttribute('uv') as BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const u = uv.getX(i);
        const v = uv.getY(i);
        const [x, y, z] = fn(u, v);
        pos.setXYZ(i, x, y, z);
        uv.setXY(i, u * uScale, v * vScale);
      }
      g.computeVertexNormals();
      return g;
    };
    const roofGeo = mapPlane(26, 6, (u, v) => [gx + side * depth * v, gh - gh * 0.18 * v, -hw + 2 * hw * u], (hw * 2) / cell, depth / cell);
    this.roof = new Mesh(roofGeo, netMat);
    this.group.add(this.roof);
    for (const zs of [-1, 1]) {
      const sg = mapPlane(8, 8, (u, v) => {
        const x = gx + side * depth * u;
        const top = gh - gh * 0.18 * u;
        return [x, top * v, zs * hw];
      }, depth / cell, gh / cell);
      this.group.add(new Mesh(sg, netMat));
    }
    this.backBase = Float32Array.from((this.back.geometry.getAttribute('position') as BufferAttribute).array as Float32Array);
    this.roofBase = Float32Array.from((this.roof.geometry.getAttribute('position') as BufferAttribute).array as Float32Array);
  }

  /** Trigger a net ripple at the ball position. */
  hit(ball: Vector3, strength: number): void {
    this.ripples.push({ z: ball.z, y: ball.y, t: 0, amp: Math.min(0.35, 0.05 + strength * 0.012) });
    if (this.ripples.length > 4) this.ripples.shift();
  }

  update(dt: number, ball: Vector3): void {
    const gx = this.side * PITCH.halfL;
    const depthIn = (ball.x - gx) * this.side;
    const inside = depthIn > 0 && Math.abs(ball.z) < PITCH.goalHalfW + 0.2 && ball.y < PITCH.goalHeight;
    const bulge = inside ? Math.max(0, depthIn - (PITCH.goalDepth - 0.35)) : 0;
    for (const r of this.ripples) r.t += dt;
    while (this.ripples.length && this.ripples[0].t > 2) this.ripples.shift();
    if (!this.ripples.length && bulge <= 0 && !this.dirty) return;
    this.dirty = this.ripples.length > 0 || bulge > 0;
    const pos = this.back.geometry.getAttribute('position') as BufferAttribute;
    const base = this.backBase;
    for (let i = 0; i < pos.count; i++) {
      // Plane local: x along width (world -z after rotation), y height.
      const lx = base[i * 3];
      const ly = base[i * 3 + 1] + (PITCH.goalHeight * 0.82) / 2;
      const wz = -lx;
      let d = 0;
      for (const r of this.ripples) {
        const dist2 = (wz - r.z) ** 2 + (ly - r.y) ** 2;
        d += r.amp * Math.exp(-dist2 / 0.9) * Math.cos(r.t * 14) * Math.exp(-r.t * 2.2);
      }
      if (bulge > 0) {
        const dist2 = (wz - ball.z) ** 2 + (ly - ball.y) ** 2;
        d += (bulge + 0.08) * Math.exp(-dist2 / 0.5);
      }
      // Fixed edges.
      const edge = Math.min(1, (PITCH.goalHalfW + 0.06 - Math.abs(lx)) / 0.5, ly / 0.3, (PITCH.goalHeight * 0.82 - ly) / 0.3);
      pos.setZ(i, base[i * 3 + 2] + d * Math.max(0, edge) * this.side);
    }
    pos.needsUpdate = true;
    void this.roofBase;
  }

  private dirty = false;

  dispose(): void {
    this.tex.dispose();
    for (const m of this.mats) m.dispose();
    this.group.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
  }
}
