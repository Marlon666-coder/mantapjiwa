import { clamp } from '../core/math';
import { createInputState, type InputState } from './InputState';

export interface KeyBindings {
  up: string[];
  down: string[];
  left: string[];
  right: string[];
  sprint: string[];
  pass: string[];
  through: string[];
  shoot: string[];
  lob: string[];
  tackle: string[];
  slide: string[];
  skill: string[];
  switchPlayer: string[];
  modifier: string[];
  pause: string[];
}

export const DEFAULT_BINDINGS: KeyBindings = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  pass: ['KeyK', 'Numpad2'],
  through: ['KeyL', 'Numpad1'],
  shoot: ['KeyJ', 'Space'],
  lob: ['KeyI', 'Numpad3'],
  tackle: ['KeyK'],
  slide: ['KeyU'],
  skill: ['KeyO'],
  switchPlayer: ['Tab', 'KeyQ'],
  modifier: ['ControlLeft', 'KeyE'],
  pause: ['Escape', 'KeyP'],
};

/** Keyboard + mouse and gamepad input. Shoot/pass double as defensive actions contextually. */
export class KeyboardInput {
  readonly state = createInputState();
  private readonly down = new Set<string>();
  private readonly pressed = new Set<string>();
  private bindings: KeyBindings;
  private enabled = true;
  private gamepadIndex: number | null = null;
  private prevButtons: boolean[] = [];
  /** Optional pause callback used when there is no human controller (AI vs AI spectating). */
  onPauseToggleProxy: (() => void) | null = null;

  constructor(bindings: KeyBindings = DEFAULT_BINDINGS) {
    this.bindings = bindings;
  }

  attach(target: Window = window): () => void {
    const kd = (e: KeyboardEvent) => {
      if (!this.enabled) return;
      if (e.code === 'Tab') e.preventDefault();
      if (this.isBound(e.code) && !e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    };
    const ku = (e: KeyboardEvent) => this.down.delete(e.code);
    const blur = () => this.down.clear();
    const gp = (e: GamepadEvent) => {
      this.gamepadIndex = e.gamepad.index;
    };
    target.addEventListener('keydown', kd);
    target.addEventListener('keyup', ku);
    target.addEventListener('blur', blur);
    target.addEventListener('gamepadconnected', gp as EventListener);
    return () => {
      target.removeEventListener('keydown', kd);
      target.removeEventListener('keyup', ku);
      target.removeEventListener('blur', blur);
      target.removeEventListener('gamepadconnected', gp as EventListener);
    };
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.down.clear();
  }

  setBindings(b: KeyBindings): void {
    this.bindings = b;
  }

  private isBound(code: string): boolean {
    for (const arr of Object.values(this.bindings)) if (arr.includes(code)) return true;
    return false;
  }

  private anyDown(codes: string[]): boolean {
    for (const c of codes) if (this.down.has(c)) return true;
    return false;
  }

  private anyPressed(codes: string[]): boolean {
    for (const c of codes) if (this.pressed.has(c)) return true;
    return false;
  }

  /** Reads the current frame. Call once per frame; edges are cleared after. */
  poll(): InputState {
    const s = this.state;
    const b = this.bindings;
    let mx = 0;
    let my = 0;
    if (this.anyDown(b.left)) mx -= 1;
    if (this.anyDown(b.right)) mx += 1;
    if (this.anyDown(b.up)) my += 1;
    if (this.anyDown(b.down)) my -= 1;
    s.sprint = this.anyDown(b.sprint);
    s.modifier = this.anyDown(b.modifier);
    s.powerHeld = this.anyDown(b.shoot) || this.anyDown(b.lob);
    s.pass = this.anyPressed(b.pass);
    s.through = this.anyPressed(b.through);
    s.shoot = this.anyPressed(b.shoot);
    s.lob = this.anyPressed(b.lob);
    s.tackle = this.anyPressed(b.tackle);
    s.slide = this.anyPressed(b.slide);
    s.skill = this.anyPressed(b.skill);
    s.switchPlayer = this.anyPressed(b.switchPlayer);
    s.pause = this.anyPressed(b.pause);
    if (s.pause && this.onPauseToggleProxy) this.onPauseToggleProxy();

    // Gamepad overlay.
    this.pollGamepad(s, (x, y) => {
      if (Math.hypot(x, y) > Math.hypot(mx, my)) {
        mx = x;
        my = y;
      }
    });
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    s.moveX = mx;
    s.moveY = my;
    this.pressed.clear();
    return s;
  }

  private pollGamepad(s: InputState, setMove: (x: number, y: number) => void): void {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    const pad = this.gamepadIndex !== null ? pads[this.gamepadIndex] : pads.find((p) => p) ?? null;
    if (!pad) return;
    const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : v);
    const lx = dz(pad.axes[0] ?? 0);
    const ly = dz(-(pad.axes[1] ?? 0));
    if (Math.hypot(lx, ly) > 0.05) setMove(lx, ly);
    const btn = (i: number) => (pad.buttons[i]?.pressed ?? false);
    const edge = (i: number) => btn(i) && !this.prevButtons[i];
    // Standard mapping: 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 9 start.
    s.sprint ||= btn(7) || btn(5);
    s.modifier ||= btn(6) || btn(4);
    s.powerHeld ||= btn(0) || btn(3);
    s.shoot ||= edge(0);
    s.pass ||= edge(2);
    s.through ||= edge(1);
    s.lob ||= edge(3);
    s.tackle ||= edge(2);
    s.slide ||= edge(1);
    s.skill ||= btn(4) && edge(0);
    s.switchPlayer ||= edge(5) || edge(4);
    s.pause ||= edge(9);
    this.prevButtons = pad.buttons.map((bb) => bb.pressed);
  }

  /** Mouse-free power read (0..1) from how long shoot has been held. */
  static powerFromHold(held: number): number {
    return clamp(0.4 + held * 1.1, 0.4, 1);
  }
}
