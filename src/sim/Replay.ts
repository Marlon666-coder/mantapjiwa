import type { SimPlayer } from './Player';
import type { ActionType, KickKind, SkillType } from './types';

/** Visual state of a player, produced either live from the simulation or from a replay frame. */
export interface PlayerPose {
  x: number;
  y: number;
  z: number;
  heading: number;
  vx: number;
  vz: number;
  action: ActionType;
  actionTime: number;
  actionParam: number;
  kickKind: KickKind | null;
  skill: SkillType | null;
  diveSide: number;
  diveHeight: number;
  hasBall: boolean;
  holding: boolean;
  jockey: boolean;
  visible: boolean;
  lastTouch: number;
}

export function emptyPose(): PlayerPose {
  return {
    x: 0,
    y: 0,
    z: 0,
    heading: 0,
    vx: 0,
    vz: 0,
    action: 'none',
    actionTime: 0,
    actionParam: 0,
    kickKind: null,
    skill: null,
    diveSide: 0,
    diveHeight: 0,
    hasBall: false,
    holding: false,
    jockey: false,
    visible: true,
    lastTouch: -10,
  };
}

const ACTIONS: ActionType[] = ['none', 'kick', 'tackle', 'slide', 'jump', 'fall', 'dive', 'catch', 'celebrate', 'dejected', 'skill', 'trap', 'hold'];
const KICKS: (KickKind | null)[] = [null, 'pass', 'through', 'lob', 'cross', 'shot', 'finesse', 'chip', 'clear', 'header', 'gkthrow', 'gkpunt', 'throwin'];
const SKILLS: (SkillType | null)[] = [null, 'stepover', 'dragback', 'roulette', 'flick', 'feint'];

const STRIDE = 16;

export function poseFromPlayer(p: SimPlayer, time: number, out: PlayerPose, alpha = 1): PlayerPose {
  const ball = p.team.match.ball;
  out.x = p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha;
  out.z = p.prevPos.z + (p.pos.z - p.prevPos.z) * alpha;
  out.y = p.jumpY;
  let dh = p.heading - p.prevHeading;
  if (dh > Math.PI) dh -= Math.PI * 2;
  if (dh < -Math.PI) dh += Math.PI * 2;
  out.heading = p.prevHeading + dh * alpha;
  out.vx = p.vel.x;
  out.vz = p.vel.z;
  out.action = p.action;
  out.actionTime = p.actionTime;
  out.actionParam = p.actionParam;
  out.kickKind = p.kick ? p.kick.kind : null;
  out.skill = p.skill;
  out.diveSide = p.dive ? p.dive.side : 0;
  out.diveHeight = p.dive ? p.dive.height : 0;
  out.hasBall = ball.owner === p;
  out.holding = ball.heldBy === p;
  out.jockey = p.jockey;
  out.visible = p.onPitch;
  out.lastTouch = time - p.lastTouchAnim;
  return out;
}

export interface ReplayFrame {
  t: number;
  ball: Float32Array; // x y z qx qy qz qw visible
  players: Float32Array;
}

/**
 * Ring buffer of recent match frames (30 Hz). Used for goal replays.
 * Players are identified by index in `roster` (fixed at construction).
 */
export class ReplayRecorder {
  readonly frames: ReplayFrame[] = [];
  private head = 0;
  private size = 0;
  private acc = 0;
  private readonly interval = 1 / 30;

  constructor(
    readonly roster: SimPlayer[],
    readonly seconds = 10,
  ) {
    const n = Math.ceil(seconds * 30);
    for (let i = 0; i < n; i++) {
      this.frames.push({ t: 0, ball: new Float32Array(8), players: new Float32Array(roster.length * STRIDE) });
    }
  }

  clear(): void {
    this.size = 0;
    this.head = 0;
    this.acc = 0;
  }

  record(dt: number, time: number): void {
    this.acc += dt;
    if (this.acc < this.interval) return;
    this.acc -= this.interval;
    const f = this.frames[this.head];
    f.t = time;
    const match = this.roster[0].team.match;
    const b = match.ball;
    f.ball[0] = b.pos.x;
    f.ball[1] = b.pos.y;
    f.ball[2] = b.pos.z;
    f.ball[3] = b.rot.x;
    f.ball[4] = b.rot.y;
    f.ball[5] = b.rot.z;
    f.ball[6] = b.rot.w;
    f.ball[7] = 1;
    const arr = f.players;
    for (let i = 0; i < this.roster.length; i++) {
      const p = this.roster[i];
      const o = i * STRIDE;
      arr[o] = p.pos.x;
      arr[o + 1] = p.jumpY;
      arr[o + 2] = p.pos.z;
      arr[o + 3] = p.heading;
      arr[o + 4] = p.vel.x;
      arr[o + 5] = p.vel.z;
      arr[o + 6] = ACTIONS.indexOf(p.action);
      arr[o + 7] = p.actionTime;
      arr[o + 8] = p.actionParam;
      arr[o + 9] = KICKS.indexOf(p.kick ? p.kick.kind : null);
      arr[o + 10] = SKILLS.indexOf(p.skill);
      arr[o + 11] = p.dive ? p.dive.side : 0;
      arr[o + 12] = p.dive ? p.dive.height : 0;
      arr[o + 13] = (b.owner === p ? 1 : 0) | (b.heldBy === p ? 2 : 0) | (p.jockey ? 4 : 0) | (p.onPitch ? 8 : 0);
      arr[o + 14] = time - p.lastTouchAnim;
      arr[o + 15] = 0;
    }
    this.head = (this.head + 1) % this.frames.length;
    this.size = Math.min(this.size + 1, this.frames.length);
  }

  get length(): number {
    return this.size;
  }

  /** Frame i in chronological order (0 = oldest). */
  frame(i: number): ReplayFrame {
    const idx = (this.head - this.size + i + this.frames.length * 2) % this.frames.length;
    return this.frames[idx];
  }

  /** Snapshot of the last `seconds` for playback (copies so recording may continue). */
  snapshot(seconds: number): ReplayClip {
    const count = Math.min(this.size, Math.ceil(seconds * 30));
    const frames: ReplayFrame[] = [];
    for (let i = this.size - count; i < this.size; i++) {
      const f = this.frame(i);
      frames.push({ t: f.t, ball: f.ball.slice(), players: f.players.slice() });
    }
    return new ReplayClip(frames, this.roster.length);
  }
}

export class ReplayClip {
  constructor(
    readonly frames: ReplayFrame[],
    readonly playerCount: number,
  ) {}

  get duration(): number {
    if (this.frames.length < 2) return 0;
    return this.frames[this.frames.length - 1].t - this.frames[0].t;
  }

  private locate(t: number): { a: ReplayFrame; b: ReplayFrame; u: number } {
    const f = this.frames;
    const t0 = f[0].t + t;
    let i = 0;
    while (i < f.length - 2 && f[i + 1].t < t0) i++;
    const a = f[i];
    const b = f[Math.min(f.length - 1, i + 1)];
    const span = b.t - a.t;
    const u = span > 0 ? Math.min(1, Math.max(0, (t0 - a.t) / span)) : 0;
    return { a, b, u };
  }

  ballAt(t: number, pos: { x: number; y: number; z: number }, quat: { x: number; y: number; z: number; w: number; }): void {
    const { a, b, u } = this.locate(t);
    pos.x = a.ball[0] + (b.ball[0] - a.ball[0]) * u;
    pos.y = a.ball[1] + (b.ball[1] - a.ball[1]) * u;
    pos.z = a.ball[2] + (b.ball[2] - a.ball[2]) * u;
    // nlerp quaternion
    let bx = b.ball[3], by = b.ball[4], bz = b.ball[5], bw = b.ball[6];
    const dot = a.ball[3] * bx + a.ball[4] * by + a.ball[5] * bz + a.ball[6] * bw;
    if (dot < 0) {
      bx = -bx; by = -by; bz = -bz; bw = -bw;
    }
    let qx = a.ball[3] + (bx - a.ball[3]) * u;
    let qy = a.ball[4] + (by - a.ball[4]) * u;
    let qz = a.ball[5] + (bz - a.ball[5]) * u;
    let qw = a.ball[6] + (bw - a.ball[6]) * u;
    const l = Math.hypot(qx, qy, qz, qw) || 1;
    qx /= l; qy /= l; qz /= l; qw /= l;
    quat.x = qx; quat.y = qy; quat.z = qz; quat.w = qw;
  }

  playerAt(t: number, index: number, out: PlayerPose): PlayerPose {
    const { a, b, u } = this.locate(t);
    const o = index * STRIDE;
    const A = a.players;
    const B = b.players;
    out.x = A[o] + (B[o] - A[o]) * u;
    out.y = A[o + 1] + (B[o + 1] - A[o + 1]) * u;
    out.z = A[o + 2] + (B[o + 2] - A[o + 2]) * u;
    let dh = B[o + 3] - A[o + 3];
    if (dh > Math.PI) dh -= Math.PI * 2;
    if (dh < -Math.PI) dh += Math.PI * 2;
    out.heading = A[o + 3] + dh * u;
    out.vx = A[o + 4] + (B[o + 4] - A[o + 4]) * u;
    out.vz = A[o + 5] + (B[o + 5] - A[o + 5]) * u;
    const src = u < 0.5 ? A : B;
    out.action = ACTIONS[src[o + 6]] ?? 'none';
    const sameAction = A[o + 6] === B[o + 6];
    out.actionTime = sameAction ? A[o + 7] + (B[o + 7] - A[o + 7]) * u : src[o + 7];
    out.actionParam = src[o + 8];
    out.kickKind = KICKS[src[o + 9]] ?? null;
    out.skill = SKILLS[src[o + 10]] ?? null;
    out.diveSide = src[o + 11];
    out.diveHeight = src[o + 12];
    const flags = src[o + 13];
    out.hasBall = (flags & 1) !== 0;
    out.holding = (flags & 2) !== 0;
    out.jockey = (flags & 4) !== 0;
    out.visible = (flags & 8) !== 0;
    out.lastTouch = A[o + 14] + (B[o + 14] - A[o + 14]) * u;
    return out;
  }
}
