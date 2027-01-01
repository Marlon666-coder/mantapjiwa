import {
  AmbientLight,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  BoxGeometry,
  type Texture,
  type Vector3,
  type WebGLRenderer,
} from 'three';
import type { StadiumDef, TimeOfDay } from '../data/types';
import type { QualityPreset } from '../systems/Quality';
import { AdBoards } from './AdBoards';
import { Crowd, type CrowdColors } from './Crowd';
import { Extras, Floodlights, Sky, skyColors } from './Environment';
import { Goal } from './Goal';
import { Pitch } from './Pitch';
import { buildStands, type StandsBuild } from './Stands';

export interface StadiumOptions {
  def: StadiumDef;
  time: TimeOfDay;
  quality: QualityPreset;
  crowdColors: CrowdColors;
  homeColor: string;
  awayColor: string;
}

/** The complete stadium: pitch, goals, stands, crowd, boards, lights and sky. */
export class Stadium {
  readonly group = new Group();
  readonly pitch: Pitch;
  readonly goals: [Goal, Goal];
  readonly stands: StandsBuild;
  readonly crowd: Crowd | null;
  readonly boards: AdBoards;
  readonly lights: Floodlights;
  readonly extras: Extras;
  readonly sky: Sky;
  readonly key: DirectionalLight;
  readonly fill: DirectionalLight;
  readonly hemi: HemisphereLight;
  readonly ambient: AmbientLight;
  readonly fog: Fog;
  envMap: Texture | null = null;

  constructor(readonly opts: StadiumOptions) {
    const { def, time, quality } = opts;
    this.pitch = new Pitch({ textureSize: quality.level === 'low' ? 256 : 512, anisotropy: quality.anisotropy, stripeWidth: 105 / 18 });
    this.group.add(this.pitch.group);
    this.goals = [new Goal(-1, quality.shadows), new Goal(1, quality.shadows)];
    for (const g of this.goals) this.group.add(g.group);
    this.stands = buildStands(def, quality.level === 'low' ? 0.75 : quality.level === 'medium' ? 0.5 : 0.25);
    this.group.add(this.stands.group);
    const fill = def.crowdDensity * quality.crowd;
    this.crowd = fill > 0.005 ? new Crowd(this.stands.seats, fill, opts.crowdColors, def.capacity) : null;
    if (this.crowd) this.group.add(this.crowd.mesh);
    this.boards = new AdBoards();
    this.group.add(this.boards.group);
    const floodOn = time !== 'day';
    this.lights = new Floodlights(def.floodlights, this.stands.rr, this.stands.roofFront, this.stands.roofFrontY, floodOn, !quality.bloom || true);
    this.group.add(this.lights.group);
    this.extras = new Extras(def.accentColor, opts.homeColor, opts.awayColor, time, def.tiers === 1 || def.roof !== 'full');
    this.group.add(this.extras.group);
    this.sky = new Sky(time);
    this.group.add(this.sky.mesh);
    if (this.sky.stars) this.group.add(this.sky.stars);

    // Lighting rig.
    const sc = skyColors(time);
    this.hemi = new HemisphereLight(0xbcd3ff, 0x3b4a2e, 0.6);
    this.ambient = new AmbientLight(0xffffff, 0.15);
    this.key = new DirectionalLight(0xffffff, 2.5);
    this.fill = new DirectionalLight(0xffffff, 0.6);
    if (time === 'day') {
      this.key.color.set('#fff2db');
      this.key.intensity = 3.1;
      this.key.position.copy(sc.sunDir).multiplyScalar(120);
      this.hemi.color.set('#cfe3ff');
      this.hemi.groundColor.set('#4d6a3a');
      this.hemi.intensity = 0.9;
      this.fill.intensity = 0.35;
      this.fill.position.set(60, 40, 80);
      this.crowd?.setLight(1.05, 1.03, 1);
    } else if (time === 'sunset') {
      this.key.color.set('#ffc48a');
      this.key.intensity = 2.3;
      this.key.position.copy(sc.sunDir).multiplyScalar(120).setY(34);
      this.hemi.color.set('#ffd1b0');
      this.hemi.groundColor.set('#3b3a2e');
      this.hemi.intensity = 0.65;
      this.fill.color.set('#dfe8ff');
      this.fill.intensity = 1.1;
      this.fill.position.set(50, 70, 60);
      this.crowd?.setLight(0.95, 0.85, 0.8);
    } else {
      this.key.color.set('#fff6ea');
      this.key.intensity = 2.6;
      this.key.position.set(-35, 90, 55);
      this.hemi.color.set('#9fb3d6');
      this.hemi.groundColor.set('#243222');
      this.hemi.intensity = 0.55;
      this.fill.color.set('#e8eeff');
      this.fill.intensity = 0.9;
      this.fill.position.set(45, 80, -60);
      this.crowd?.setLight(0.78, 0.78, 0.82);
    }
    this.key.castShadow = quality.shadows;
    if (quality.shadows) {
      this.key.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
      const cam = this.key.shadow.camera;
      cam.left = -34;
      cam.right = 34;
      cam.top = 34;
      cam.bottom = -34;
      cam.near = 10;
      cam.far = 260;
      this.key.shadow.bias = -0.0006;
      this.key.shadow.normalBias = 0.02;
      this.key.shadow.radius = 2;
      cam.updateProjectionMatrix();
    }
    this.group.add(this.hemi, this.ambient, this.key, this.key.target, this.fill);
    this.fog = new Fog(new Color(sc.horizon), 250, 1100);
  }

  /** Build a simple environment map for reflections (posts, boots, glass). */
  buildEnvironment(renderer: WebGLRenderer): void {
    const pm = new PMREMGenerator(renderer);
    const s = new Scene();
    const sc = skyColors(this.opts.time);
    s.background = new Color(sc.horizon);
    const bright = new MeshBasicMaterial({ color: this.opts.time === 'day' ? 0xffffff : 0xfff3dd });
    const geo = new BoxGeometry(30, 4, 4);
    for (let i = 0; i < 6; i++) {
      const m = new Mesh(geo, bright);
      const a = (i / 6) * Math.PI * 2;
      m.position.set(Math.cos(a) * 60, 40, Math.sin(a) * 60);
      m.lookAt(0, 0, 0);
      s.add(m);
    }
    const ground = new Mesh(new BoxGeometry(200, 1, 200), new MeshBasicMaterial({ color: 0x2f5a25 }));
    ground.position.y = -10;
    s.add(ground);
    this.envMap = pm.fromScene(s, 0.04).texture;
    geo.dispose();
    bright.dispose();
    ground.geometry.dispose();
    (ground.material as MeshBasicMaterial).dispose();
    pm.dispose();
  }

  /** Keep the shadow frustum centred on the action for sharp shadows. */
  focusShadows(x: number, z: number): void {
    const dir = this.key.position.clone().normalize();
    this.key.target.position.set(x, 0, z);
    this.key.position.set(x + dir.x * 120, dir.y * 120, z + dir.z * 120);
    this.key.target.updateMatrixWorld();
  }

  update(dt: number, camPos: Vector3, ball: Vector3): void {
    this.crowd?.update(dt, camPos);
    this.boards.update(dt);
    this.extras.update(dt);
    for (const g of this.goals) g.update(dt, ball);
    this.sky.mesh.position.copy(camPos);
    if (this.sky.stars) this.sky.stars.position.copy(camPos);
  }

  dispose(): void {
    this.pitch.dispose();
    for (const g of this.goals) g.dispose();
    this.stands.dispose();
    this.crowd?.dispose();
    this.boards.dispose();
    this.lights.dispose();
    this.extras.dispose();
    this.sky.dispose();
    this.envMap?.dispose();
    this.key.dispose();
    this.fill.dispose();
    this.group.removeFromParent();
  }
}
