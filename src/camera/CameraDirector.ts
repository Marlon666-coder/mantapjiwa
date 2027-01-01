import { PerspectiveCamera, Vector3 } from 'three';
import { clamp, lerp, SmoothDampVec3, SmoothDamp } from '../core/math';
import { PITCH } from '../sim/constants';

export type GameplayCamera = 'broadcast' | 'dynamic' | 'closeup';
export type CameraMode = GameplayCamera | 'intro' | 'celebration' | 'replay' | 'setpiece' | 'showcase' | 'free';

export interface CameraFocus {
  /** Main point of interest (ball / carrier). */
  target: Vector3;
  /** Velocity of the target (for look-ahead). */
  velocity: Vector3;
  /** Direction the controlled team attacks (+1 / -1 on X). */
  attackDir: number;
  /** Spread of the relevant players (metres) used to zoom. */
  spread: number;
  /** Optional subject (scorer / taker). */
  subject?: Vector3;
  subjectHeading?: number;
}

const _look = new Vector3();
const _pos = new Vector3();
const _tmp = new Vector3();

/** Drives the perspective camera for gameplay and cinematic shots with smooth motion. */
export class CameraDirector {
  readonly camera: PerspectiveCamera;
  mode: CameraMode = 'broadcast';
  gameplay: GameplayCamera = 'broadcast';
  private readonly posS = new SmoothDampVec3(new Vector3(0, 30, 70));
  private readonly lookS = new SmoothDampVec3(new Vector3(0, 0, 0));
  private readonly fovS = new SmoothDamp(32);
  private modeTime = 0;
  private shake = 0;
  private shakeT = 0;
  private cut = true;
  replayAngle = 0;
  /** Extra zoom multiplier (user setting, 0.8..1.25). */
  zoom = 1;
  private aspect = 16 / 9;

  constructor() {
    this.camera = new PerspectiveCamera(32, 16 / 9, 0.3, 2000);
    this.camera.position.set(0, 30, 70);
    this.camera.lookAt(0, 0, 0);
  }

  setAspect(a: number): void {
    this.aspect = a;
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }

  setMode(mode: CameraMode, cut = false): void {
    if (mode !== this.mode) {
      this.mode = mode;
      this.modeTime = 0;
      if (cut) this.cut = true;
    }
  }

  setGameplay(g: GameplayCamera): void {
    this.gameplay = g;
    if (this.mode === 'broadcast' || this.mode === 'dynamic' || this.mode === 'closeup') this.mode = g;
  }

  addShake(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  /** Instantly place the camera on the next update. */
  snap(): void {
    this.cut = true;
  }

  update(dt: number, f: CameraFocus): void {
    this.modeTime += dt;
    const narrow = this.aspect < 1.2;
    let smooth = 0.5;
    let lookSmooth = 0.28;
    let fov = 32;
    const t = f.target;
    switch (this.mode) {
      case 'broadcast': {
        // Elevated side-on TV camera in the main stand.
        const lead = _tmp.copy(f.velocity).multiplyScalar(0.35);
        _look.set(clamp(t.x + lead.x, -PITCH.halfL + 6, PITCH.halfL - 6), 0, clamp(t.z * 0.55 + lead.z * 0.3, -20, 16));
        const zoomSpread = clamp(f.spread, 18, 46);
        const dist = (narrow ? 95 : 64) * this.zoom;
        _pos.set(_look.x * 0.72, 30 * this.zoom, _look.z + dist + Math.max(0, -t.z) * 0.2);
        fov = clamp(18 + zoomSpread * 0.42, 24, 38) * (narrow ? 1.25 : 1);
        smooth = 0.55;
        lookSmooth = 0.32;
        break;
      }
      case 'dynamic': {
        // Lower, closer, rotates slightly towards the attacking goal.
        const lead = _tmp.copy(f.velocity).multiplyScalar(0.5);
        _look.set(clamp(t.x + lead.x + f.attackDir * 5, -PITCH.halfL + 4, PITCH.halfL - 4), 0.5, clamp(t.z + lead.z * 0.4, -28, 26));
        const yaw = f.attackDir * 0.32;
        const dist = 34 * this.zoom * (narrow ? 1.3 : 1);
        _pos.set(_look.x - Math.sin(yaw) * dist, 17 * this.zoom, _look.z + Math.cos(yaw) * dist);
        fov = 40;
        smooth = 0.4;
        lookSmooth = 0.2;
        break;
      }
      case 'closeup': {
        // Behind the attacking direction, close to the action (end-to-end).
        _look.set(t.x + f.attackDir * 10, 0.5, t.z * 0.9);
        _pos.set(t.x - f.attackDir * 17 * this.zoom, 9.5 * this.zoom, t.z * 0.9 + 7);
        fov = 50;
        smooth = 0.35;
        lookSmooth = 0.2;
        break;
      }
      case 'setpiece': {
        // Behind the ball looking at the target goal.
        const s = f.subject ?? t;
        const gx = f.attackDir * PITCH.halfL;
        const dx = gx - s.x;
        const dz = -s.z;
        const l = Math.hypot(dx, dz) || 1;
        _pos.set(s.x - (dx / l) * 9, 3.6, s.z - (dz / l) * 9 + 1.5);
        _look.set(s.x + (dx / l) * 18, 0.8, s.z + (dz / l) * 18);
        fov = 44;
        smooth = 0.6;
        lookSmooth = 0.4;
        break;
      }
      case 'celebration': {
        const s = f.subject ?? t;
        const a = this.modeTime * 0.35 + 0.8;
        const r = 6.5 - Math.min(2.2, this.modeTime * 0.45);
        _pos.set(s.x + Math.sin(a) * r, 1.7 + this.modeTime * 0.08, s.z + Math.cos(a) * r);
        _look.set(s.x, 1.3, s.z);
        fov = 38;
        smooth = 0.5;
        lookSmooth = 0.15;
        break;
      }
      case 'replay': {
        const s = t;
        const angle = this.replayAngle;
        if (angle === 0) {
          // Behind the goal, elevated.
          const gx = Math.sign(s.x || 1) * (PITCH.halfL + 14);
          _pos.set(gx, 7, s.z * 0.3);
          _look.set(s.x, 0.8, s.z);
          fov = 40;
        } else if (angle === 1) {
          // Low tracking from the side.
          _pos.set(s.x - Math.sign(s.x || 1) * 8, 2.2, s.z + 13);
          _look.set(s.x, 0.9, s.z);
          fov = 36;
        } else {
          // High spider cam.
          _pos.set(s.x - Math.sign(s.x || 1) * 6, 18, s.z + 6);
          _look.set(s.x, 0, s.z);
          fov = 45;
        }
        smooth = 0.25;
        lookSmooth = 0.1;
        break;
      }
      case 'intro': {
        const a = -0.9 + this.modeTime * 0.055;
        const r = 70 - this.modeTime * 3.2;
        _pos.set(Math.sin(a) * r, 14 + Math.max(0, 22 - this.modeTime * 2.4), Math.cos(a) * r + 20);
        _look.set(0, 1.6, 8 - Math.min(4, this.modeTime * 0.5));
        fov = 38;
        smooth = 0.9;
        lookSmooth = 0.6;
        break;
      }
      case 'showcase': {
        const s = f.subject ?? t;
        const a = this.modeTime * 0.06;
        _pos.set(s.x + Math.sin(a) * 4.2 + 1.2, 1.55, s.z + Math.cos(a) * 4.2 + 2.2);
        _look.set(s.x - 0.6, 1.15, s.z);
        fov = 40;
        smooth = 1.2;
        lookSmooth = 0.8;
        break;
      }
      case 'free':
      default:
        return;
    }
    if (this.cut) {
      this.posS.reset(_pos);
      this.lookS.reset(_look);
      this.fovS.reset(fov);
      this.cut = false;
    }
    const p = this.posS.update(_pos, smooth, dt);
    const l = this.lookS.update(_look, lookSmooth, dt);
    const fv = this.fovS.update(fov, 0.6, dt);
    this.camera.position.copy(p);
    if (this.shake > 0.001) {
      this.shakeT += dt * 40;
      const s = this.shake;
      this.camera.position.x += Math.sin(this.shakeT * 1.3) * s;
      this.camera.position.y += Math.sin(this.shakeT * 1.7 + 1) * s * 0.6;
      this.shake = Math.max(0, this.shake - dt * 1.6);
    }
    this.camera.lookAt(l);
    if (Math.abs(this.camera.fov - fv) > 0.01) {
      this.camera.fov = fv;
      this.camera.updateProjectionMatrix();
    }
    void lerp;
  }

  /** Camera-relative basis on the ground plane (for input). */
  groundBasis(outForward: Vector3, outRight: Vector3): void {
    this.camera.getWorldDirection(outForward);
    outForward.y = 0;
    if (outForward.lengthSq() < 1e-6) outForward.set(0, 0, -1);
    outForward.normalize();
    outRight.set(-outForward.z, 0, outForward.x);
  }
}
