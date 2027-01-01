import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  NormalBlending,
  Points,
  PointsMaterial,
  CanvasTexture,
  SRGBColorSpace,
  type Texture,
} from 'three';

interface P {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; maxLife: number;
  size: number;
  r: number; g: number; b: number;
}

function softDot(): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Pooled point-sprite particle system for grass spray, confetti and sparks. */
export class Particles {
  readonly points: Points;
  private readonly pool: P[] = [];
  private readonly active: P[] = [];
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly geo: BufferGeometry;
  private readonly tex: Texture;
  private readonly max: number;

  constructor(max = 600, additive = false) {
    this.max = max;
    this.positions = new Float32Array(max * 3);
    this.colors = new Float32Array(max * 3);
    this.geo = new BufferGeometry();
    this.geo.setAttribute('position', new Float32BufferAttribute(this.positions, 3).setUsage(DynamicDrawUsage));
    this.geo.setAttribute('color', new Float32BufferAttribute(this.colors, 3).setUsage(DynamicDrawUsage));
    this.geo.setDrawRange(0, 0);
    this.tex = softDot();
    const mat = new PointsMaterial({
      size: 0.22,
      map: this.tex,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: additive ? AdditiveBlending : NormalBlending,
      sizeAttenuation: true,
    });
    this.points = new Points(this.geo, mat);
    this.points.frustumCulled = false;
    for (let i = 0; i < max; i++) this.pool.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, size: 1, r: 1, g: 1, b: 1 });
  }

  private spawn(): P | null {
    const p = this.pool.pop();
    if (p) this.active.push(p);
    return p ?? null;
  }

  grassSpray(x: number, z: number, dirX: number, dirZ: number, amount = 14): void {
    const col = new Color('#5f9b3f');
    for (let i = 0; i < amount; i++) {
      const p = this.spawn();
      if (!p) break;
      p.x = x;
      p.y = 0.05;
      p.z = z;
      const spread = (Math.random() - 0.5) * 1.6;
      const sp = 1.5 + Math.random() * 3.5;
      p.vx = dirX * sp + -dirZ * spread;
      p.vz = dirZ * sp + dirX * spread;
      p.vy = 1.5 + Math.random() * 3;
      p.maxLife = p.life = 0.5 + Math.random() * 0.4;
      p.size = 0.6 + Math.random() * 0.8;
      const v = 0.7 + Math.random() * 0.4;
      p.r = col.r * v;
      p.g = col.g * v;
      p.b = col.b * v;
    }
  }

  confetti(x: number, y: number, z: number, colors: string[], amount = 90): void {
    const cs = colors.map((c) => new Color(c).convertSRGBToLinear());
    for (let i = 0; i < amount; i++) {
      const p = this.spawn();
      if (!p) break;
      p.x = x + (Math.random() - 0.5) * 6;
      p.y = y + Math.random() * 3;
      p.z = z + (Math.random() - 0.5) * 6;
      const a = Math.random() * Math.PI * 2;
      const sp = 1 + Math.random() * 4;
      p.vx = Math.cos(a) * sp;
      p.vz = Math.sin(a) * sp;
      p.vy = 3 + Math.random() * 5;
      p.maxLife = p.life = 1.6 + Math.random() * 1.4;
      p.size = 0.7 + Math.random() * 0.7;
      const c = cs[Math.floor(Math.random() * cs.length)];
      p.r = c.r;
      p.g = c.g;
      p.b = c.b;
    }
  }

  burst(x: number, y: number, z: number, color: string, amount = 16): void {
    const c = new Color(color).convertSRGBToLinear();
    for (let i = 0; i < amount; i++) {
      const p = this.spawn();
      if (!p) break;
      p.x = x;
      p.y = y;
      p.z = z;
      const a = Math.random() * Math.PI * 2;
      const el = Math.random() * Math.PI;
      const sp = 1 + Math.random() * 3;
      p.vx = Math.cos(a) * Math.sin(el) * sp;
      p.vy = Math.cos(el) * sp + 1;
      p.vz = Math.sin(a) * Math.sin(el) * sp;
      p.maxLife = p.life = 0.4 + Math.random() * 0.4;
      p.size = 0.5 + Math.random();
      p.r = c.r;
      p.g = c.g;
      p.b = c.b;
    }
  }

  update(dt: number): void {
    const gravity = 9.8;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.active.splice(i, 1);
        this.pool.push(p);
        continue;
      }
      p.vy -= gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.03) {
        p.y = 0.03;
        p.vy *= -0.3;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
    }
    const n = Math.min(this.active.length, this.max);
    for (let i = 0; i < n; i++) {
      const p = this.active[i];
      const k = Math.min(1, p.life / p.maxLife + 0.2);
      this.positions[i * 3] = p.x;
      this.positions[i * 3 + 1] = p.y;
      this.positions[i * 3 + 2] = p.z;
      this.colors[i * 3] = p.r * k;
      this.colors[i * 3 + 1] = p.g * k;
      this.colors[i * 3 + 2] = p.b * k;
    }
    this.geo.setDrawRange(0, n);
    (this.geo.getAttribute('position') as Float32BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('color') as Float32BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.tex.dispose();
    (this.points.material as PointsMaterial).dispose();
  }
}
