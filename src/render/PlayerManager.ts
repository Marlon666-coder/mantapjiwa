import { Group, Vector3 } from 'three';
import type { Kit } from '../data/types';
import { playerShirtName } from '../data/ratings';
import type { MatchEngine } from '../sim/MatchEngine';
import { emptyPose, poseFromPlayer, type PlayerPose, type ReplayClip } from '../sim/Replay';
import type { SimPlayer } from '../sim/Player';
import type { Official } from '../sim/Officials';
import type { QualityPreset } from '../systems/Quality';
import { HAIR_COLORS, SKIN_TONES } from '../data/names';
import type { AnimOptions } from './player/Animator';
import { PlayerModel } from './player/PlayerModel';

interface Entry {
  player: SimPlayer;
  model: PlayerModel;
  pose: PlayerPose;
  index: number;
  lastFrame: number;
}

const _cam = new Vector3();

/** Creates and updates all player models (and officials) from the engine or a replay. */
export class PlayerManager {
  readonly group = new Group();
  private readonly entries: Entry[] = [];
  private readonly officialEntries: { official: Official; model: PlayerModel; pose: PlayerPose }[] = [];
  private frame = 0;

  constructor(
    private readonly engine: MatchEngine,
    private readonly quality: QualityPreset,
  ) {
    const roster = engine.roster;
    roster.forEach((p, i) => {
      const kit = kitFor(p);
      const model = new PlayerModel({
        paint: {
          kit,
          crest: p.team.data.crest,
          number: p.data.number,
          name: playerShirtName(p.data),
          skin: SKIN_TONES[p.data.appearance.skin] ?? SKIN_TONES[2],
          hair: p.data.appearance.hairStyle === 4 ? '' : HAIR_COLORS[p.data.appearance.hairColor] ?? HAIR_COLORS[0],
          beard: p.data.appearance.beard,
          isGK: p.isGK,
          captain: p.data.id === p.team.data.captainId,
          boots: bootColor(i),
        },
        hairStyle: p.data.appearance.hairStyle,
        heightM: p.heightM,
        detail: this.quality.playerDetail,
        texSize: this.quality.playerTexture,
        castShadow: this.quality.shadows,
      });
      this.group.add(model.group);
      this.entries.push({ player: p, model, pose: emptyPose(), index: i, lastFrame: -1 });
    });

    // Officials: referee (dark), two assistants (bright).
    const refKit = officialKit('#1b1b1b', '#f5c518');
    const arKit = officialKit('#f5c518', '#1b1b1b');
    engine.officials.forEach((o, i) => {
      const model = new PlayerModel({
        paint: {
          kit: i === 0 ? refKit : arKit,
          crest: null,
          number: 0,
          name: '',
          skin: SKIN_TONES[2 + (i % 3)],
          hair: HAIR_COLORS[i % HAIR_COLORS.length],
          beard: 0,
          isGK: false,
          official: true,
          boots: '#111111',
        },
        hairStyle: i,
        heightM: 1.8,
        detail: Math.min(1, this.quality.playerDetail) as 0 | 1,
        texSize: 256,
        castShadow: this.quality.shadows,
      });
      this.group.add(model.group);
      this.officialEntries.push({ official: o, model, pose: emptyPose() });
    });
  }

  /** Index of a player in the roster (for replay lookup). */
  indexOf(p: SimPlayer): number {
    return this.entries.findIndex((e) => e.player === p);
  }

  entryFor(p: SimPlayer): Entry | undefined {
    return this.entries.find((e) => e.player === p);
  }

  private animOptions(p: SimPlayer, ballX: number, ballZ: number): AnimOptions {
    let gkReady = 0;
    if (p.isGK && this.engine.phase === 'play') {
      const dist = Math.hypot(ballX - p.pos.x, ballZ - p.pos.z);
      gkReady = dist < 30 ? 1 - Math.min(1, dist / 30) : 0;
    }
    return {
      isGK: p.isGK,
      leftFooted: p.data.foot === 'L',
      gkReady,
      lookX: ballX,
      lookZ: ballZ,
    };
  }

  updateLive(dt: number, alpha: number, camPos: Vector3): void {
    this.frame++;
    const ball = this.engine.ball;
    const bx = ball.pos.x;
    const bz = ball.pos.z;
    camPos.clone();
    for (const e of this.entries) {
      const p = e.player;
      if (!p.onPitch && p.action !== 'celebrate') {
        if (e.model.group.visible) e.model.group.visible = false;
        continue;
      }
      // LOD: update far, off-screen players less often.
      const far = Math.hypot(p.pos.x - camPos.x, p.pos.z - camPos.z) > 55;
      if (far && this.quality.farAnimEvery > 1 && this.frame % this.quality.farAnimEvery !== e.index % this.quality.farAnimEvery) {
        continue;
      }
      poseFromPlayer(p, this.engine.time, e.pose, alpha);
      e.model.update(e.pose, dt * (far ? this.quality.farAnimEvery : 1), this.animOptions(p, bx, bz));
    }
    this.updateOfficials(dt, alpha, bx, bz);
  }

  /** Drive models from a replay clip. */
  updateReplay(clip: ReplayClip, time: number, dt: number): void {
    const ball = { x: 0, y: 0, z: 0 };
    const q = { x: 0, y: 0, z: 0, w: 1 };
    clip.ballAt(time, ball, q);
    for (const e of this.entries) {
      clip.playerAt(time, e.index, e.pose);
      e.model.update(e.pose, dt, this.animOptions(e.player, ball.x, ball.z));
    }
    // Officials stand still during replay.
    for (const oe of this.officialEntries) oe.model.group.visible = false;
  }

  showOfficials(v: boolean): void {
    for (const oe of this.officialEntries) oe.model.group.visible = v;
  }

  private updateOfficials(dt: number, alpha: number, bx: number, bz: number): void {
    for (const oe of this.officialEntries) {
      const o = oe.official;
      oe.model.group.visible = true;
      const pose = oe.pose;
      pose.x = o.prevPos.x + (o.pos.x - o.prevPos.x) * alpha;
      pose.z = o.prevPos.z + (o.pos.z - o.prevPos.z) * alpha;
      pose.y = 0;
      let dh = o.heading - o.prevHeading;
      if (dh > Math.PI) dh -= Math.PI * 2;
      if (dh < -Math.PI) dh += Math.PI * 2;
      pose.heading = o.prevHeading + dh * alpha;
      pose.vx = o.vel.x;
      pose.vz = o.vel.z;
      pose.action = 'none';
      pose.visible = true;
      const opts = this.animOptions({ isGK: false, data: { foot: 'R' } } as unknown as SimPlayer, bx, bz);
      opts.official = o.action === 'card' ? 'card' : o.action === 'point' ? 'point' : null;
      opts.officialTime = o.actionTime;
      oe.model.update(pose, dt, opts);
    }
  }

  /** World position of a player's hands (for attaching the held ball). */
  handWorld(p: SimPlayer, out: Vector3): Vector3 {
    const e = this.entryFor(p);
    if (e) return e.model.handWorld(out);
    return out.copy(p.pos).setY(1);
  }

  dispose(): void {
    for (const e of this.entries) e.model.dispose();
    for (const oe of this.officialEntries) oe.model.dispose();
    void _cam;
  }
}

function kitFor(p: SimPlayer): Kit {
  return p.isGK ? p.team.gkKit : p.team.kit;
}

const BOOTS = ['#111111', '#ffffff', '#00e5ff', '#e53935', '#f9a825', '#7c4dff', '#ff4081', '#00e676'];
function bootColor(i: number): string {
  return BOOTS[i % BOOTS.length];
}

function officialKit(primary: string, accent: string): Kit {
  return { primary, secondary: accent, accent, pattern: 'plain', shorts: primary, socks: primary, number: accent };
}
