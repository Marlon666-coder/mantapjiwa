import { createInputState, type InputState } from './InputState';

export interface TouchLayout {
  joystickSide: 'left' | 'right';
  joystickSize: number;
  buttonSize: number;
  opacity: number;
  sensitivity: number;
}

export const DEFAULT_TOUCH_LAYOUT: TouchLayout = {
  joystickSide: 'left',
  joystickSize: 130,
  buttonSize: 62,
  opacity: 0.85,
  sensitivity: 1,
};

type ActionKey = 'shoot' | 'pass' | 'through' | 'lob' | 'sprint' | 'tackle' | 'slide' | 'skill' | 'switchPlayer';

interface ActionButton {
  key: ActionKey;
  label: string;
  /** Position relative to bottom-right (or bottom-left when joystick is right). */
  cx: number;
  cy: number;
  color: string;
}

const ATTACK_BUTTONS: ActionButton[] = [
  { key: 'shoot', label: 'SHOOT', cx: 70, cy: 70, color: '#e53935' },
  { key: 'pass', label: 'PASS', cx: 150, cy: 120, color: '#43a047' },
  { key: 'through', label: 'THRU', cx: 75, cy: 160, color: '#fb8c00' },
  { key: 'lob', label: 'LOB', cx: 200, cy: 58, color: '#8e24aa' },
  { key: 'skill', label: 'SKILL', cx: 230, cy: 148, color: '#00acc1' },
];

const DEFEND_BUTTONS: ActionButton[] = [
  { key: 'tackle', label: 'TACKLE', cx: 70, cy: 70, color: '#1e88e5' },
  { key: 'slide', label: 'SLIDE', cx: 150, cy: 120, color: '#e53935' },
  { key: 'switchPlayer', label: 'SWITCH', cx: 75, cy: 160, color: '#fdd835' },
  { key: 'skill', label: 'SKILL', cx: 200, cy: 58, color: '#00acc1' },
];

interface Region {
  x: number;
  y: number;
  r: number;
}

/**
 * Touch controls drawn on a dedicated canvas overlay: a floating joystick and
 * context action buttons (attack vs defend). Supports multi-touch.
 */
export class TouchControls {
  readonly state = createInputState();
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private layout: TouchLayout;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private safe = { left: 0, right: 0, bottom: 0, top: 0 };

  private joyTouch: number | null = null;
  private joyOrigin = { x: 0, y: 0 };
  private joyVec = { x: 0, y: 0 };
  private attacking = true;
  private buttonRegions = new Map<ActionKey, Region>();
  private pauseRegion: Region = { x: 0, y: 0, r: 0 };
  private activeButtons = new Map<number, ActionKey>();
  private held = new Set<ActionKey>();
  private edges = new Set<ActionKey>();
  private pauseEdge = false;
  private listeners: (() => void)[] = [];

  constructor(layout: TouchLayout = DEFAULT_TOUCH_LAYOUT) {
    this.layout = { ...layout };
    this.canvas = document.createElement('canvas');
    this.canvas.style.position = 'absolute';
    this.canvas.style.inset = '0';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.touchAction = 'none';
    this.canvas.style.zIndex = '20';
    this.canvas.style.pointerEvents = 'auto';
    this.ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D;
  }

  mount(parent: HTMLElement): void {
    parent.appendChild(this.canvas);
    const opts = { passive: false } as AddEventListenerOptions;
    const start = (e: TouchEvent) => this.onStart(e);
    const move = (e: TouchEvent) => this.onMove(e);
    const end = (e: TouchEvent) => this.onEnd(e);
    this.canvas.addEventListener('touchstart', start, opts);
    this.canvas.addEventListener('touchmove', move, opts);
    this.canvas.addEventListener('touchend', end, opts);
    this.canvas.addEventListener('touchcancel', end, opts);
    this.listeners.push(
      () => this.canvas.removeEventListener('touchstart', start),
      () => this.canvas.removeEventListener('touchmove', move),
      () => this.canvas.removeEventListener('touchend', end),
      () => this.canvas.removeEventListener('touchcancel', end),
    );
    this.resize();
  }

  setLayout(layout: Partial<TouchLayout>): void {
    this.layout = { ...this.layout, ...layout };
    this.draw();
  }

  setVisible(v: boolean): void {
    this.canvas.style.display = v ? 'block' : 'none';
  }

  setAttacking(attacking: boolean): void {
    this.attacking = attacking;
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = rect.width;
    this.h = rect.height;
    this.canvas.width = Math.max(1, Math.round(this.w * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.h * this.dpr));
    const cs = getComputedStyle(document.documentElement);
    const read = (p: string) => parseFloat(cs.getPropertyValue(p)) || 0;
    this.safe = {
      left: read('--sal') || (window.innerWidth > window.innerHeight ? 20 : 8),
      right: read('--sar') || (window.innerWidth > window.innerHeight ? 20 : 8),
      bottom: read('--sab') || 12,
      top: read('--sat') || 8,
    };
    this.computeRegions();
    this.draw();
  }

  private joystickCenter(): { x: number; y: number } {
    const side = this.layout.joystickSide;
    const m = this.layout.joystickSize * 0.7 + 22;
    const x = side === 'left' ? this.safe.left + m : this.w - this.safe.right - m;
    const y = this.h - this.safe.bottom - m;
    return { x, y };
  }

  private computeRegions(): void {
    this.buttonRegions.clear();
    const buttons = this.attacking ? ATTACK_BUTTONS : DEFEND_BUTTONS;
    const side = this.layout.joystickSide === 'left' ? 'right' : 'left';
    const r = this.layout.buttonSize / 2;
    for (const b of buttons) {
      const x = side === 'right' ? this.w - this.safe.right - b.cx : this.safe.left + b.cx;
      const y = this.h - this.safe.bottom - b.cy;
      this.buttonRegions.set(b.key, { x, y, r });
    }
    this.pauseRegion = { x: this.w / 2, y: this.safe.top + 22, r: 22 };
  }

  private onStart(e: TouchEvent): void {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const x = t.clientX - this.canvas.getBoundingClientRect().left;
      const y = t.clientY - this.canvas.getBoundingClientRect().top;
      // Pause.
      if (Math.hypot(x - this.pauseRegion.x, y - this.pauseRegion.y) < this.pauseRegion.r) {
        this.pauseEdge = true;
        continue;
      }
      // Button?
      let hit: ActionKey | null = null;
      let best = Infinity;
      for (const [key, reg] of this.buttonRegions) {
        const d = Math.hypot(x - reg.x, y - reg.y);
        if (d < reg.r * 1.35 && d < best) {
          best = d;
          hit = key;
        }
      }
      if (hit) {
        this.activeButtons.set(t.identifier, hit);
        this.held.add(hit);
        this.edges.add(hit);
        continue;
      }
      // Joystick: any touch on the joystick half that is not a button.
      const jc = this.joystickCenter();
      const joyHalf = this.layout.joystickSide === 'left' ? x < this.w * 0.55 : x > this.w * 0.45;
      if (this.joyTouch === null && joyHalf) {
        this.joyTouch = t.identifier;
        this.joyOrigin = { x, y };
        void jc;
      }
    }
    this.draw();
  }

  private onMove(e: TouchEvent): void {
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.joyTouch) {
        const x = t.clientX - rect.left;
        const y = t.clientY - rect.top;
        let dx = x - this.joyOrigin.x;
        let dy = y - this.joyOrigin.y;
        const max = this.layout.joystickSize * 0.6;
        const len = Math.hypot(dx, dy);
        if (len > max) {
          dx = (dx / len) * max;
          dy = (dy / len) * max;
          // Re-centre so the stick follows the thumb.
          this.joyOrigin.x = x - dx;
          this.joyOrigin.y = y - dy;
        }
        this.joyVec = { x: (dx / max) * this.layout.sensitivity, y: (dy / max) * this.layout.sensitivity };
      }
    }
    this.draw();
  }

  private onEnd(e: TouchEvent): void {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.joyTouch) {
        this.joyTouch = null;
        this.joyVec = { x: 0, y: 0 };
      }
      const key = this.activeButtons.get(t.identifier);
      if (key) {
        this.activeButtons.delete(t.identifier);
        if (![...this.activeButtons.values()].includes(key)) this.held.delete(key);
      }
    }
    this.draw();
  }

  poll(): InputState {
    const s = this.state;
    s.moveX = Math.max(-1, Math.min(1, this.joyVec.x));
    s.moveY = Math.max(-1, Math.min(1, -this.joyVec.y));
    const m = Math.hypot(s.moveX, s.moveY);
    if (m > 1) {
      s.moveX /= m;
      s.moveY /= m;
    }
    s.sprint = this.held.has('sprint');
    s.powerHeld = this.held.has('shoot') || this.held.has('lob');
    s.modifier = false;
    s.pass = this.edges.has('pass');
    s.through = this.edges.has('through');
    s.shoot = this.edges.has('shoot');
    s.lob = this.edges.has('lob');
    s.tackle = this.edges.has('tackle');
    s.slide = this.edges.has('slide');
    s.skill = this.edges.has('skill');
    s.switchPlayer = this.edges.has('switchPlayer');
    s.pause = this.pauseEdge;
    this.edges.clear();
    this.pauseEdge = false;
    return s;
  }

  draw(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.globalAlpha = this.layout.opacity;
    // Joystick.
    const jc = this.joystickCenter();
    const or = this.joyTouch !== null ? this.joyOrigin : jc;
    const R = this.layout.joystickSize / 2;
    ctx.beginPath();
    ctx.arc(or.x, or.y, R, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10,14,20,0.4)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.stroke();
    const knobX = or.x + this.joyVec.x * R * 0.6;
    const knobY = or.y + this.joyVec.y * R * 0.6;
    const grd = ctx.createRadialGradient(knobX, knobY, 2, knobX, knobY, R * 0.42);
    grd.addColorStop(0, 'rgba(255,255,255,0.95)');
    grd.addColorStop(1, 'rgba(180,195,210,0.75)');
    ctx.beginPath();
    ctx.arc(knobX, knobY, R * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = grd;
    ctx.fill();
    // Buttons.
    const buttons = this.attacking ? ATTACK_BUTTONS : DEFEND_BUTTONS;
    for (const b of buttons) {
      const reg = this.buttonRegions.get(b.key);
      if (!reg) continue;
      const pressed = this.held.has(b.key);
      ctx.beginPath();
      ctx.arc(reg.x, reg.y, reg.r, 0, Math.PI * 2);
      ctx.fillStyle = pressed ? b.color : 'rgba(18,22,28,0.55)';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = b.color;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(reg.r * 0.42)}px "Barlow Condensed", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, reg.x, reg.y);
    }
    // Pause.
    ctx.beginPath();
    ctx.arc(this.pauseRegion.x, this.pauseRegion.y, this.pauseRegion.r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(18,22,28,0.5)';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(this.pauseRegion.x - 6, this.pauseRegion.y - 7, 4, 14);
    ctx.fillRect(this.pauseRegion.x + 2, this.pauseRegion.y - 7, 4, 14);
    ctx.restore();
  }

  unmount(): void {
    for (const l of this.listeners) l();
    this.listeners = [];
    this.canvas.remove();
  }
}
