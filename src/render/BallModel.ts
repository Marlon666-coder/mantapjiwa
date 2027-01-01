import {
  CanvasTexture,
  CircleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  SRGBColorSpace,
  type Quaternion,
  type Vector3,
} from 'three';
import { BALL_RADIUS } from '../sim/constants';

function ballTexture(): CanvasTexture {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#f4f4f2';
  ctx.fillRect(0, 0, w, h);
  // Curved panel "blades" (original design).
  const colors = ['#d7263d', '#1b1b3a', '#d7263d', '#1b1b3a'];
  for (let i = 0; i < 4; i++) {
    const x0 = (i / 4) * w;
    ctx.fillStyle = colors[i];
    ctx.beginPath();
    for (let t = 0; t <= 1.001; t += 0.05) {
      const y = t * h;
      const x = x0 + Math.sin(t * Math.PI) * w * 0.09 + Math.sin(t * Math.PI * 2) * w * 0.03;
      if (t === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let t = 1; t >= -0.001; t -= 0.05) {
      const y = t * h;
      const x = x0 + w * 0.05 + Math.sin(t * Math.PI) * w * 0.13 + Math.sin(t * Math.PI * 2) * w * 0.03;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }
  // Seams.
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const x0 = (i / 8) * w;
    ctx.beginPath();
    for (let t = 0; t <= 1.001; t += 0.05) {
      const x = x0 + Math.sin(t * Math.PI * 2) * 18;
      const y = t * h;
      if (t === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (const y of [h * 0.33, h * 0.67]) {
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const yy = y + Math.sin((x / w) * Math.PI * 8) * 10;
      if (x === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Visual ball + blob shadow. */
export class BallModel {
  readonly group = new Group();
  readonly mesh: Mesh;
  readonly shadow: Mesh;
  private readonly tex: CanvasTexture;

  constructor(castShadow: boolean) {
    this.tex = ballTexture();
    const mat = new MeshStandardMaterial({ map: this.tex, roughness: 0.42, metalness: 0 });
    this.mesh = new Mesh(new SphereGeometry(BALL_RADIUS, 28, 18), mat);
    this.mesh.castShadow = castShadow;
    this.group.add(this.mesh);
    const sm = new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false });
    this.shadow = new Mesh(new CircleGeometry(BALL_RADIUS * 1.1, 20), sm);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 2;
  }

  update(pos: Vector3, rot: Quaternion): void {
    this.mesh.position.copy(pos);
    this.mesh.quaternion.copy(rot);
    const h = Math.max(0, pos.y - BALL_RADIUS);
    this.shadow.position.set(pos.x, 0.015, pos.z);
    const s = 1 + h * 0.35;
    this.shadow.scale.setScalar(s);
    (this.shadow.material as MeshBasicMaterial).opacity = 0.35 / (1 + h * 0.8);
  }

  dispose(): void {
    this.tex.dispose();
    (this.mesh.material as MeshStandardMaterial).dispose();
    this.mesh.geometry.dispose();
    this.shadow.geometry.dispose();
    (this.shadow.material as MeshBasicMaterial).dispose();
  }
}
