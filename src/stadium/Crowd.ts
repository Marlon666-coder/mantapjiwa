import {
  CanvasTexture,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type Texture,
} from 'three';
import { Rng } from '../core/rng';
import type { Seat } from './Stands';

function atlas(): Texture {
  // 4 body variants x 2 frames (arms down / arms up). R = shirt, G = skin, B = hair/dark.
  const cw = 64;
  const ch = 96;
  const c = document.createElement('canvas');
  c.width = cw * 4;
  c.height = ch * 2;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, c.width, c.height);
  const shirt = 'rgb(255,0,0)';
  const skin = 'rgb(0,255,0)';
  const dark = 'rgb(0,0,255)';
  for (let v = 0; v < 4; v++) {
    for (let f = 0; f < 2; f++) {
      const ox = v * cw;
      // Canvas y=0 is the top; frame 1 (arms up) in the top row so that uv.y=1 maps to it.
      const oy = (1 - f) * ch;
      const cx = ox + cw / 2;
      const broad = [1, 0.9, 1.08, 0.95][v];
      // Torso.
      ctx.fillStyle = shirt;
      ctx.beginPath();
      const tw = 17 * broad;
      ctx.moveTo(cx - tw, oy + ch);
      ctx.lineTo(cx - tw, oy + ch * 0.5);
      ctx.quadraticCurveTo(cx - tw, oy + ch * 0.4, cx - tw * 0.55, oy + ch * 0.38);
      ctx.lineTo(cx + tw * 0.55, oy + ch * 0.38);
      ctx.quadraticCurveTo(cx + tw, oy + ch * 0.4, cx + tw, oy + ch * 0.5);
      ctx.lineTo(cx + tw, oy + ch);
      ctx.closePath();
      ctx.fill();
      // Arms.
      ctx.strokeStyle = shirt;
      ctx.lineCap = 'round';
      ctx.lineWidth = 8 * broad;
      ctx.beginPath();
      if (f === 0) {
        ctx.moveTo(cx - tw * 0.9, oy + ch * 0.46);
        ctx.lineTo(cx - tw * 1.05, oy + ch * 0.82);
        ctx.moveTo(cx + tw * 0.9, oy + ch * 0.46);
        ctx.lineTo(cx + tw * 1.05, oy + ch * 0.82);
      } else {
        ctx.moveTo(cx - tw * 0.8, oy + ch * 0.44);
        ctx.lineTo(cx - tw * 1.25, oy + ch * 0.1);
        ctx.moveTo(cx + tw * 0.8, oy + ch * 0.44);
        ctx.lineTo(cx + tw * 1.25, oy + ch * 0.1);
      }
      ctx.stroke();
      // Hands.
      ctx.fillStyle = skin;
      const hy = f === 0 ? oy + ch * 0.84 : oy + ch * 0.07;
      const hx = f === 0 ? tw * 1.05 : tw * 1.27;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(cx + s * hx, hy, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
      // Neck + head.
      ctx.fillRect(cx - 4, oy + ch * 0.3, 8, ch * 0.1);
      ctx.beginPath();
      ctx.ellipse(cx, oy + ch * 0.24, 9.5, 11.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // Hair / cap.
      ctx.fillStyle = dark;
      ctx.beginPath();
      if (v === 2) {
        ctx.ellipse(cx, oy + ch * 0.17, 11, 6, 0, Math.PI, Math.PI * 2);
        ctx.fillRect(cx - 11, oy + ch * 0.165, 22, 3);
      } else {
        ctx.ellipse(cx, oy + ch * 0.19, 10, v === 3 ? 9 : 7, 0, Math.PI, Math.PI * 2);
      }
      ctx.fill();
      // Scarf for variant 1.
      if (v === 1) {
        ctx.fillStyle = dark;
        ctx.fillRect(cx - 10, oy + ch * 0.37, 20, 5);
      }
    }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export interface CrowdColors {
  home: string[];
  away: string[];
}

const NEUTRAL = ['#e0e0e0', '#263238', '#546e7a', '#795548', '#1e88e5', '#fdd835', '#43a047', '#f5f5f5', '#8e24aa'];
const SKIN_LO = new Color('#f1cfb3').convertSRGBToLinear();
const SKIN_HI = new Color('#4a2e1d').convertSRGBToLinear();

/** Instanced billboard crowd animated on the GPU. */
export class Crowd {
  readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;
  private readonly tex: Texture;
  private time = 0;
  private cheerHome = 0;
  private cheerAway = 0;
  private excite = 0.25;

  constructor(seats: Seat[], fill: number, colors: CrowdColors, seed = 1) {
    const rng = new Rng(seed);
    const chosen: Seat[] = [];
    for (const s of seats) if (rng.next() < fill) chosen.push(s);
    const n = chosen.length;
    const quad = new PlaneGeometry(1, 1);
    quad.translate(0, 0.5, 0);
    const geo = new InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));
    const iPos = new Float32Array(n * 3);
    const iCol = new Float32Array(n * 3);
    const iMisc = new Float32Array(n * 4);
    const c = new Color();
    for (let i = 0; i < n; i++) {
      const s = chosen[i];
      iPos[i * 3] = s.x;
      iPos[i * 3 + 1] = s.y + 0.15;
      iPos[i * 3 + 2] = s.z;
      // Away fans in one corner + end section, neutrals sprinkled.
      let team = 0;
      const awaySector = (s.part === 6 || (s.part === 2 && s.t > 0.55)) && s.tier === 0;
      if (awaySector) team = 1;
      if (rng.next() < 0.1) team = 2;
      const palette = team === 0 ? colors.home : team === 1 ? colors.away : NEUTRAL;
      c.set(palette[Math.floor(rng.next() * palette.length)]).convertSRGBToLinear();
      const v = 0.8 + rng.next() * 0.35;
      iCol[i * 3] = c.r * v;
      iCol[i * 3 + 1] = c.g * v;
      iCol[i * 3 + 2] = c.b * v;
      iMisc[i * 4] = rng.next();
      iMisc[i * 4 + 1] = team;
      iMisc[i * 4 + 2] = Math.floor(rng.next() * 4);
      iMisc[i * 4 + 3] = Math.pow(rng.next(), 1.4);
    }
    geo.setAttribute('iPos', new InstancedBufferAttribute(iPos, 3));
    geo.setAttribute('iCol', new InstancedBufferAttribute(iCol, 3));
    geo.setAttribute('iMisc', new InstancedBufferAttribute(iMisc, 4));
    geo.instanceCount = n;
    this.tex = atlas();
    this.mat = new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCam: { value: new Vector3() },
        uCheer: { value: new Vector2() },
        uExcite: { value: 0.2 },
        uAtlas: { value: this.tex },
        uLight: { value: new Color(1, 1, 1) },
        uSkinLo: { value: SKIN_LO },
        uSkinHi: { value: SKIN_HI },
      },
      vertexShader: /* glsl */ `
        attribute vec3 iPos;
        attribute vec3 iCol;
        attribute vec4 iMisc;
        uniform float uTime;
        uniform vec3 uCam;
        uniform vec2 uCheer;
        uniform float uExcite;
        varying vec2 vUv;
        varying vec3 vCol;
        varying float vSkin;
        varying float vShade;
        void main() {
          float team = iMisc.y;
          float cheer = team < 0.5 ? uCheer.x : (team < 1.5 ? uCheer.y : max(uCheer.x, uCheer.y) * 0.6);
          float ex = max(uExcite * 0.45, cheer);
          float ph = iMisc.x * 6.2831;
          float jump = max(0.0, sin(uTime * (6.5 + iMisc.x * 3.0) + ph)) * 0.32 * smoothstep(0.55, 1.0, ex);
          float bob = sin(uTime * (1.2 + iMisc.x) + ph) * 0.025 * (0.4 + ex);
          vec3 toCam = uCam - iPos;
          toCam.y = 0.0;
          toCam = normalize(toCam);
          vec3 right = vec3(toCam.z, 0.0, -toCam.x);
          float w = 0.6;
          float h = 0.92;
          vec3 p = iPos + right * (position.x * w) + vec3(0.0, position.y * h + jump + bob, 0.0);
          float armsUp = step(0.62, ex) * step(0.2, sin(uTime * 2.6 + ph * 3.0)) + step(0.9, ex);
          float frame = clamp(armsUp, 0.0, 1.0);
          vUv = vec2((iMisc.z + uv.x) / 4.0, (frame + uv.y) / 2.0);
          vCol = iCol;
          vSkin = iMisc.w;
          vShade = 0.82 + 0.18 * uv.y;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uAtlas;
        uniform vec3 uLight;
        uniform vec3 uSkinLo;
        uniform vec3 uSkinHi;
        varying vec2 vUv;
        varying vec3 vCol;
        varying float vSkin;
        varying float vShade;
        void main() {
          vec4 t = texture2D(uAtlas, vUv);
          if (t.a < 0.5) discard;
          vec3 skin = mix(uSkinLo, uSkinHi, vSkin);
          vec3 col = vCol * t.r + skin * t.g + vec3(0.03, 0.025, 0.02) * t.b;
          col *= uLight * vShade;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.mesh = new Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
  }

  get count(): number {
    return (this.mesh.geometry as InstancedBufferGeometry).instanceCount;
  }

  setLight(r: number, g: number, b: number): void {
    (this.mat.uniforms.uLight.value as Color).setRGB(r, g, b);
  }

  /** Big reaction for a team (0 home, 1 away). */
  cheer(team: 0 | 1, amount = 1): void {
    if (team === 0) this.cheerHome = Math.max(this.cheerHome, amount);
    else this.cheerAway = Math.max(this.cheerAway, amount);
  }

  setExcitement(v: number): void {
    this.excite = v;
  }

  update(dt: number, camPos: Vector3): void {
    this.time += dt;
    this.cheerHome = Math.max(0, this.cheerHome - dt * 0.12);
    this.cheerAway = Math.max(0, this.cheerAway - dt * 0.12);
    const u = this.mat.uniforms;
    u.uTime.value = this.time;
    (u.uCam.value as Vector3).copy(camPos);
    (u.uCheer.value as Vector2).set(this.cheerHome, this.cheerAway);
    u.uExcite.value = this.excite;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.tex.dispose();
  }
}
