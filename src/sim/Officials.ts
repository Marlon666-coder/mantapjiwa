import { Vector3 } from 'three';
import { approachAngle, clamp, headingFromDir } from '../core/math';
import { PITCH } from './constants';
import type { MatchEngine } from './MatchEngine';

export type OfficialRole = 'referee' | 'assistant1' | 'assistant2';

/** Referee and assistants: positioned for realism, never touch the ball. */
export class Official {
  readonly pos = new Vector3();
  readonly prevPos = new Vector3();
  readonly vel = new Vector3();
  heading = 0;
  prevHeading = 0;
  action: 'none' | 'card' | 'point' | 'whistle' = 'none';
  actionTime = 0;
  cardColor: 'yellow' | 'red' = 'yellow';

  constructor(readonly role: OfficialRole) {
    if (role === 'referee') this.pos.set(-4, 0, -6);
    else if (role === 'assistant1') this.pos.set(20, 0, -PITCH.halfW - 0.9);
    else this.pos.set(-20, 0, PITCH.halfW + 0.9);
  }

  showCard(color: 'yellow' | 'red'): void {
    this.action = 'card';
    this.actionTime = 0;
    this.cardColor = color;
  }

  update(m: MatchEngine, dt: number): void {
    this.prevPos.copy(this.pos);
    this.prevHeading = this.heading;
    if (this.action !== 'none') {
      this.actionTime += dt;
      if (this.actionTime > 2.2) this.action = 'none';
    }
    const ball = m.ball;
    const target = new Vector3();
    if (this.role === 'referee') {
      // Diagonal system: stay ~12-16 m from the ball, goal-side diagonal.
      const sx = ball.pos.x > 0 ? 1 : -1;
      target.set(ball.pos.x - sx * 9, 0, ball.pos.z + (ball.pos.z > 0 ? -11 : 11) * 0.9);
      if (m.phase === 'goal' || m.phase === 'celebration') target.set(ball.pos.x * 0.5, 0, 0);
    } else {
      const far = this.role === 'assistant1';
      const half = far ? 1 : -1;
      // Follow the second-last defender of the team defending this half (or the ball if closer to goal).
      let line = 0;
      for (const t of m.teams) {
        if (Math.sign(t.ownGoalX) !== half) continue;
        const depths = t.players.filter((p) => p.onPitch).map((p) => Math.abs(p.pos.x - t.ownGoalX));
        depths.sort((a, b) => a - b);
        const second = depths.length > 1 ? depths[1] : 0;
        line = t.ownGoalX - Math.sign(t.ownGoalX) * second;
      }
      if (Math.sign(ball.pos.x) === half && Math.abs(ball.pos.x) > Math.abs(line)) line = ball.pos.x;
      target.set(clamp(line, half > 0 ? 0 : -PITCH.halfL, half > 0 ? PITCH.halfL : 0), 0, far ? -PITCH.halfW - 0.9 : PITCH.halfW + 0.9);
    }
    const dx = target.x - this.pos.x;
    const dz = target.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    const maxSpeed = this.role === 'referee' ? 6.5 : 6;
    const want = d < 0.6 ? 0 : Math.min(maxSpeed, d * 0.9);
    const tvx = d > 0.01 ? (dx / d) * want : 0;
    const tvz = d > 0.01 ? (dz / d) * want : 0;
    const k = Math.min(1, dt * 3);
    this.vel.x += (tvx - this.vel.x) * k;
    this.vel.z += (tvz - this.vel.z) * k;
    if (this.role !== 'referee') this.vel.z = 0;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    const face = sp > 1.5 && this.role === 'referee' ? headingFromDir(this.vel.x, this.vel.z) : headingFromDir(ball.pos.x - this.pos.x, ball.pos.z - this.pos.z);
    this.heading = approachAngle(this.heading, face, 6 * dt);
  }
}
