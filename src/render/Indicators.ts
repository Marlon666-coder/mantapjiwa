import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  type Texture,
  Vector3,
} from 'three';
import { PITCH } from '../sim/constants';

function arrowTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(32, 6);
  ctx.lineTo(56, 42);
  ctx.lineTo(40, 42);
  ctx.lineTo(40, 58);
  ctx.lineTo(24, 58);
  ctx.lineTo(24, 42);
  ctx.lineTo(8, 42);
  ctx.closePath();
  ctx.fill();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Selection ring + bobbing arrow over the active player, plus a pass/aim indicator. */
export class Indicators {
  readonly group = new Group();
  private readonly ring: Mesh;
  private readonly arrow: Sprite;
  private readonly aim: Mesh;
  private readonly tex: Texture;
  private t = 0;
  private color = new Color('#39d98a');
  private visible = true;

  constructor() {
    const ringGeo = new RingGeometry(0.55, 0.72, 40, 1);
    const ringMat = new MeshBasicMaterial({ color: this.color, transparent: true, opacity: 0.9, side: DoubleSide, depthWrite: false, blending: AdditiveBlending });
    this.ring = new Mesh(ringGeo, ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 3;
    this.group.add(this.ring);

    this.tex = arrowTexture();
    this.arrow = new Sprite(new SpriteMaterial({ map: this.tex, color: this.color, depthTest: false, transparent: true }));
    this.arrow.scale.set(0.8, 0.8, 0.8);
    this.arrow.renderOrder = 4;
    this.group.add(this.arrow);

    // Aim line (thin quad strip updated each frame).
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(new Float32Array(12), 3));
    this.aim = new Mesh(geo, new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false, side: DoubleSide }));
    this.aim.rotation.x = 0;
    this.aim.visible = false;
    this.aim.renderOrder = 3;
    this.group.add(this.aim);
  }

  setColor(hex: string): void {
    this.color.set(hex);
    (this.ring.material as MeshBasicMaterial).color.copy(this.color);
    this.arrow.material.color.copy(this.color);
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.group.visible = v;
  }

  update(dt: number, pos: Vector3 | null): void {
    if (!this.visible || !pos) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.t += dt;
    this.ring.position.set(pos.x, 0.03, pos.z);
    const s = 1 + Math.sin(this.t * 4) * 0.04;
    this.ring.scale.setScalar(s);
    this.arrow.position.set(pos.x, 2.35 + Math.sin(this.t * 4) * 0.08, pos.z);
  }

  showAim(from: Vector3, to: Vector3): void {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.5) {
      this.aim.visible = false;
      return;
    }
    const ux = dx / len;
    const uz = dz / len;
    const w = 0.18;
    const pos = this.aim.geometry.getAttribute('position') as Float32BufferAttribute;
    const y = 0.04;
    pos.setXYZ(0, from.x - uz * w, y, from.z + ux * w);
    pos.setXYZ(1, from.x + uz * w, y, from.z - ux * w);
    pos.setXYZ(2, to.x - uz * w, y, to.z + ux * w);
    pos.setXYZ(3, to.x + uz * w, y, to.z - ux * w);
    this.aim.geometry.setIndex([0, 2, 1, 1, 2, 3]);
    pos.needsUpdate = true;
    this.aim.visible = true;
  }

  hideAim(): void {
    this.aim.visible = false;
  }

  dispose(): void {
    this.ring.geometry.dispose();
    (this.ring.material as MeshBasicMaterial).dispose();
    this.arrow.material.dispose();
    this.tex.dispose();
    this.aim.geometry.dispose();
    (this.aim.material as MeshBasicMaterial).dispose();
  }
}

/** Offside line drawn across the pitch when flagged. */
export class OffsideLine {
  readonly mesh: Mesh;
  constructor() {
    const geo = new BufferGeometry();
    const w = 0.1;
    const verts = new Float32Array([0, 0.05, -PITCH.halfW, 0, 0.05, PITCH.halfW, 0, 0.05, -PITCH.halfW, 0, 0.05, PITCH.halfW]);
    geo.setAttribute('position', new Float32BufferAttribute(verts, 3));
    this.mesh = new Mesh(geo, new MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.5, depthWrite: false }));
    this.mesh.visible = false;
    void w;
  }
  show(x: number): void {
    const pos = this.mesh.geometry.getAttribute('position') as Float32BufferAttribute;
    const w = 0.12;
    pos.setXYZ(0, x - w, 0.05, -PITCH.halfW);
    pos.setXYZ(1, x - w, 0.05, PITCH.halfW);
    pos.setXYZ(2, x + w, 0.05, -PITCH.halfW);
    pos.setXYZ(3, x + w, 0.05, PITCH.halfW);
    this.mesh.geometry.setIndex([0, 1, 2, 2, 1, 3]);
    pos.needsUpdate = true;
    this.mesh.visible = true;
  }
  hide(): void {
    this.mesh.visible = false;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicMaterial).dispose();
  }
}
