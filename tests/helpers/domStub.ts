/**
 * Minimal DOM + 2D canvas stub for Node tests. It implements just enough of
 * CanvasRenderingContext2D (no-op geometry calls, real getImageData buffer) and
 * document.createElement('canvas') for the procedural texture/crest painters.
 * WebGL is NOT stubbed — these tests never create a WebGLRenderer.
 */
class StubCtx {
  canvas: { width: number; height: number };
  fillStyle = '#000';
  strokeStyle = '#000';
  lineWidth = 1;
  lineJoin = 'miter';
  lineCap = 'butt';
  font = '10px sans-serif';
  textAlign = 'left';
  textBaseline = 'alphabetic';
  globalAlpha = 1;
  private tf = [1, 0, 0, 1, 0, 0];
  private stack: number[][] = [];

  constructor(w: number, h: number) {
    this.canvas = { width: w, height: h };
  }
  save() {
    this.stack.push([...this.tf]);
  }
  restore() {
    const t = this.stack.pop();
    if (t) this.tf = t;
  }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number) {
    this.tf = [a, b, c, d, e, f];
  }
  getTransform() {
    const [a, b, c, d, e, f] = this.tf;
    return {
      a,
      b,
      c,
      d,
      e,
      f,
      scale: () => this.getTransform(),
    };
  }
  translate() {}
  scale() {}
  rotate() {}
  clip() {}
  beginPath() {}
  closePath() {}
  moveTo() {}
  lineTo() {}
  quadraticCurveTo() {}
  bezierCurveTo() {}
  arc() {}
  ellipse() {}
  rect() {}
  fill() {}
  stroke() {}
  fillRect() {}
  strokeRect() {}
  clearRect() {}
  fillText() {}
  strokeText() {}
  createLinearGradient() {
    return { addColorStop() {} };
  }
  createRadialGradient() {
    return { addColorStop() {} };
  }
  createPattern() {
    return null;
  }
  drawImage() {}
  getImageData(_x: number, _y: number, w: number, h: number) {
    return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  }
  putImageData() {}
  measureText(t: string) {
    return { width: t.length * 6 };
  }
}

class StubCanvas {
  width = 0;
  height = 0;
  style: Record<string, string> = {};
  getContext(kind: string): unknown {
    if (kind === '2d') return new StubCtx(this.width, this.height);
    return null; // no webgl in these tests
  }
  addEventListener() {}
  removeEventListener() {}
  remove() {}
  appendChild() {}
  getBoundingClientRect() {
    return { left: 0, top: 0, width: this.width, height: this.height };
  }
}

let installed = false;

export function installDomStubs(): void {
  if (installed) return;
  installed = true;
  const g = globalThis as Record<string, unknown>;
  class Path2DStub {
    constructor(_d?: string) {}
  }
  if (!('Path2D' in g)) g.Path2D = Path2DStub;
  if (!('OffscreenCanvas' in g)) {
    g.OffscreenCanvas = class {
      width: number;
      height: number;
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
      }
      getContext(kind: string) {
        return kind === '2d' ? new StubCtx(this.width, this.height) : null;
      }
    };
  }
  const doc = {
    createElement(tag: string) {
      if (tag === 'canvas') return new StubCanvas();
      return { style: {}, appendChild() {}, remove() {} };
    },
  };
  if (!('document' in g)) g.document = doc;
  if (!('window' in g)) {
    g.window = { devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }) };
  }
  if (!('navigator' in g)) g.navigator = { userAgent: 'node', hardwareConcurrency: 8 };
}
