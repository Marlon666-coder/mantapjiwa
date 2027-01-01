/** Normalised input shared by keyboard, gamepad and touch sources. */
export interface InputState {
  /** Movement vector in camera space, magnitude 0..1. */
  moveX: number;
  moveY: number;
  sprint: boolean;
  /** Edge-triggered action requests (consumed by the controller). */
  pass: boolean;
  through: boolean;
  shoot: boolean;
  lob: boolean;
  tackle: boolean;
  slide: boolean;
  skill: boolean;
  switchPlayer: boolean;
  /** Held while charging a shot/pass (0..1). */
  powerHeld: boolean;
  /** Modifier for finesse/low shots. */
  modifier: boolean;
  pause: boolean;
}

export function createInputState(): InputState {
  return {
    moveX: 0,
    moveY: 0,
    sprint: false,
    pass: false,
    through: false,
    shoot: false,
    lob: false,
    tackle: false,
    slide: false,
    skill: false,
    switchPlayer: false,
    powerHeld: false,
    modifier: false,
    pause: false,
  };
}

const EDGES: (keyof InputState)[] = ['pass', 'through', 'shoot', 'lob', 'tackle', 'slide', 'skill', 'switchPlayer', 'pause'];

export function clearEdges(s: InputState): void {
  for (const k of EDGES) (s[k] as boolean) = false;
}

export function mergeInto(dst: InputState, src: InputState): void {
  if (Math.hypot(src.moveX, src.moveY) > Math.hypot(dst.moveX, dst.moveY)) {
    dst.moveX = src.moveX;
    dst.moveY = src.moveY;
  }
  dst.sprint ||= src.sprint;
  dst.powerHeld ||= src.powerHeld;
  dst.modifier ||= src.modifier;
  for (const k of EDGES) (dst[k] as boolean) ||= src[k] as boolean;
}
