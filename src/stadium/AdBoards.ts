import { BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from 'three';
import { PITCH } from '../sim/constants';

const SPONSORS: [string, string, string][] = [
  ['NOVA ENERGY', '#0d47a1', '#ffffff'],
  ['ARC MOBILE', '#111111', '#00e5ff'],
  ['SKYLINE AIR', '#ffffff', '#c62828'],
  ['VERTEX BANK', '#1b5e20', '#ffffff'],
  ['PULSE SPORTS', '#ff6d00', '#111111'],
  ['ORBIT TECH', '#4a148c', '#ffffff'],
  ['KOPI NUSA', '#3e2723', '#ffcc80'],
  ['TERRA MOTORS', '#c62828', '#ffffff'],
  ['LUMEN TV', '#000000', '#ffeb3b'],
  ['PROJECT STADIUM', '#0b1f3a', '#7cff6b'],
];

const W = 2048;
const H = 64;

/** LED advertising boards around the pitch with animated content. */
export class AdBoards {
  readonly group = new Group();
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly tex: CanvasTexture;
  private readonly mat: MeshBasicMaterial;
  private readonly frameMat: MeshStandardMaterial;
  private t = 0;
  private page = 0;
  private goalTimer = 0;
  private goalText = '';
  private goalColors: [string, string] = ['#ffffff', '#000000'];

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    this.tex = new CanvasTexture(this.canvas);
    this.tex.colorSpace = SRGBColorSpace;
    this.tex.wrapS = RepeatWrapping;
    this.mat = new MeshBasicMaterial({ map: this.tex });
    this.frameMat = new MeshStandardMaterial({ color: 0x15181c, roughness: 0.6 });
    this.draw();
    const h = 0.9;
    const sideZ = PITCH.halfW + PITCH.boardSide;
    const endX = PITCH.halfL + PITCH.boardEnd;
    const mk = (len: number, x: number, z: number, rotY: number) => {
      const g = new BoxGeometry(len, h, 0.12);
      // Only the inner face (+z of the box) shows the LED texture.
      const mats = [this.frameMat, this.frameMat, this.frameMat, this.frameMat, this.mat, this.frameMat];
      const uv = g.getAttribute('uv');
      // Face 4 (+z) uvs: repeat along the length.
      for (let i = 16; i < 20; i++) uv.setX(i, uv.getX(i) * (len / 24));
      const m = new Mesh(g, mats);
      m.position.set(x, h / 2, z);
      m.rotation.y = rotY;
      this.group.add(m);
    };
    mk(endX * 2, 0, -sideZ, 0);
    mk(endX * 2, 0, sideZ, Math.PI);
    mk(sideZ * 2, -endX, 0, Math.PI / 2);
    mk(sideZ * 2, endX, 0, -Math.PI / 2);
  }

  private draw(): void {
    const ctx = this.ctx;
    const n = 5;
    const pw = W / n;
    if (this.goalTimer > 0) {
      for (let i = 0; i < n; i++) {
        const on = Math.floor(this.t * 6) % 2 === 0;
        ctx.fillStyle = on ? this.goalColors[0] : this.goalColors[1];
        ctx.fillRect(i * pw, 0, pw, H);
        ctx.fillStyle = on ? this.goalColors[1] : this.goalColors[0];
        ctx.font = '900 46px "Barlow Condensed", "Arial Narrow", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(i % 2 === 0 ? 'GOAL!' : this.goalText, i * pw + pw / 2, H / 2 + 2);
      }
    } else {
      for (let i = 0; i < n; i++) {
        const [name, bg, fg] = SPONSORS[(this.page * 3 + i) % SPONSORS.length];
        const g = ctx.createLinearGradient(i * pw, 0, i * pw, H);
        g.addColorStop(0, bg);
        g.addColorStop(1, shadeHex(bg, -0.25));
        ctx.fillStyle = g;
        ctx.fillRect(i * pw, 0, pw, H);
        ctx.fillStyle = fg;
        ctx.font = '800 40px "Barlow Condensed", "Arial Narrow", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(name, i * pw + pw / 2, H / 2 + 2);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(i * pw, 0, pw, H / 2);
      }
    }
    // LED pixel grid.
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let x = 0; x < W; x += 4) ctx.fillRect(x, 0, 1, H);
    for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
    this.tex.needsUpdate = true;
  }

  showGoal(teamName: string, primary: string, secondary: string): void {
    this.goalTimer = 7;
    this.goalText = teamName.toUpperCase();
    this.goalColors = [primary, secondary];
  }

  update(dt: number): void {
    this.t += dt;
    this.tex.offset.x = (this.t * 0.02) % 1;
    if (this.goalTimer > 0) {
      this.goalTimer -= dt;
      if (Math.floor(this.t * 6) !== Math.floor((this.t - dt) * 6)) this.draw();
      if (this.goalTimer <= 0) this.draw();
      return;
    }
    const p = Math.floor(this.t / 9);
    if (p !== this.page) {
      this.page = p;
      this.draw();
    }
  }

  dispose(): void {
    this.tex.dispose();
    this.mat.dispose();
    this.frameMat.dispose();
    this.group.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
  }
}

function shadeHex(hex: string, f: number): string {
  const v = parseInt(hex.replace('#', ''), 16);
  const k = 1 + f;
  const r = Math.round(((v >> 16) & 255) * k);
  const g = Math.round(((v >> 8) & 255) * k);
  const b = Math.round((v & 255) * k);
  return `rgb(${r},${g},${b})`;
}
