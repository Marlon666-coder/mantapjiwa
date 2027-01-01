import {
  ACESFilmicToneMapping,
  Clock,
  PCFShadowMap,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  MeshStandardMaterial,
  Mesh,
} from 'three';
import { loadRapier } from '../physics/rapier';
import { FIXED_DT, PITCH } from '../sim/constants';
import { MatchEngine } from '../sim/MatchEngine';
import type { MatchConfig, MatchPhase, Side } from '../sim/types';
import type { SimPlayer } from '../sim/Player';
import { ReplayClip } from '../sim/Replay';
import { CameraDirector, type GameplayCamera } from '../camera/CameraDirector';
import { HumanController } from '../controls/HumanController';
import { KeyboardInput } from '../controls/KeyboardInput';
import { TouchControls, type TouchLayout } from '../controls/TouchControls';
import type { AudioManager } from '../systems/AudioManager';
import { QUALITY_PRESETS, detectQuality, type QualityLevel, type QualityPreset, type QualitySetting } from '../systems/Quality';
import { Stadium } from '../stadium/Stadium';
import { stadiumById } from '../data/stadiums';
import { Store } from '../core/events';
import { BallModel } from './BallModel';
import { Indicators, OffsideLine } from './Indicators';
import type { HudSnapshot, RadarBlip, Toast } from './HudState';
import { Particles } from './Particles';
import { PlayerManager } from './PlayerManager';
import { PostFX } from './PostFX';
import { clamp, clamp01 } from '../core/math';
import { lineupInfo } from '../data/ratings';

export interface MatchViewOptions {
  container: HTMLElement;
  config: MatchConfig;
  audio: AudioManager;
  quality: QualitySetting;
  touch: boolean;
  touchLayout: TouchLayout;
  onStateChange?: () => void;
}

const _v = new Vector3();
const _spread = new Vector3();

/** Owns the renderer, the engine and all visuals. Runs a fixed-step sim with interpolated rendering. */
export class MatchView {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: CameraDirector;
  readonly engine: MatchEngine;
  readonly stadium: Stadium;
  readonly players: PlayerManager;
  readonly ballModel: BallModel;
  readonly indicators: Indicators;
  readonly offsideLine: OffsideLine;
  readonly grassFx: Particles;
  readonly confettiFx: Particles;
  readonly human: HumanController | null;
  readonly keyboard: KeyboardInput | null;
  readonly touch: TouchControls | null;
  readonly hud = new Store<HudSnapshot>(null as unknown as HudSnapshot);
  readonly toasts = new Store<Toast[]>([]);
  readonly radar = new Store<RadarBlip[]>([]);

  private readonly postFX: PostFX | null;
  private readonly clock = new Clock();
  private accumulator = 0;
  private quality: QualityPreset;
  private qualitySetting: QualitySetting;
  private running = false;
  private raf = 0;
  private replayClip: ReplayClip | null = null;
  private replayTime = 0;
  private replayDuration = 0;
  private toastId = 1;
  private fpsSamples: number[] = [];
  private autoAdjustCooldown = 4;
  private resizeObs: ResizeObserver | null = null;
  private disposed = false;
  private readonly audio: AudioManager;
  private commentary = '';
  private onStateChange?: () => void;
  private celebrationConfettiDone = false;

  private constructor(R: Awaited<ReturnType<typeof loadRapier>>, private readonly opts: MatchViewOptions) {
    this.audio = opts.audio;
    this.onStateChange = opts.onStateChange;
    const gl = document.createElement('canvas').getContext('webgl2');
    const level: QualityLevel = opts.quality === 'auto' ? detectQuality(gl) : opts.quality;
    this.qualitySetting = opts.quality;
    this.quality = QUALITY_PRESETS[level];

    this.renderer = new WebGLRenderer({ antialias: this.quality.antialias, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setClearColor(0x0a0e14, 1);
    opts.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    this.engine = new MatchEngine(R, opts.config);
    this.camera = new CameraDirector();
    this.camera.setMode(opts.config.skipIntro ? 'broadcast' : 'intro', true);

    const def = stadiumById(opts.config.stadiumId);
    const home = this.engine.teams[0];
    const away = this.engine.teams[1];
    this.stadium = new Stadium({
      def,
      time: opts.config.timeOfDay,
      quality: this.quality,
      crowdColors: { home: [home.kit.primary, home.kit.secondary, home.kit.accent], away: [away.kit.primary, away.kit.secondary, away.kit.accent] },
      homeColor: home.kit.primary,
      awayColor: away.kit.primary,
    });
    this.scene.add(this.stadium.group);
    this.scene.fog = this.stadium.fog;
    this.stadium.buildEnvironment(this.renderer);
    this.applyEnvMap();

    this.players = new PlayerManager(this.engine, this.quality);
    this.scene.add(this.players.group);
    this.ballModel = new BallModel(this.quality.shadows);
    this.scene.add(this.ballModel.group);
    this.scene.add(this.ballModel.shadow);
    this.indicators = new Indicators();
    this.scene.add(this.indicators.group);
    this.offsideLine = new OffsideLine();
    this.scene.add(this.offsideLine.mesh);
    this.grassFx = new Particles(500, false);
    this.confettiFx = new Particles(500, false);
    if (this.quality.particles) {
      this.scene.add(this.grassFx.points);
      this.scene.add(this.confettiFx.points);
    }
    this.postFX = this.quality.bloom ? new PostFX(this.renderer, this.scene, this.camera.camera) : null;

    // Controls.
    const humanSide = opts.config.humanSide;
    if (humanSide !== null) {
      this.human = new HumanController(this.engine, humanSide);
      this.keyboard = new KeyboardInput();
      this.human.addSource({ poll: () => this.keyboard!.poll() });
      this.human.onPauseToggle = () => this.togglePause();
      if (opts.touch) {
        this.touch = new TouchControls(opts.touchLayout);
        this.touch.mount(opts.container);
        this.human.addSource({ poll: () => this.touch!.poll() });
      } else {
        this.touch = null;
      }
    } else {
      this.human = null;
      this.keyboard = new KeyboardInput();
      this.keyboard.onPauseToggleProxy = () => this.togglePause();
      this.touch = null;
    }

    this.bindEvents();
    this.setGameplayCameraForSide();
    this.resize();
    this.publishHud();
  }

  static async create(opts: MatchViewOptions): Promise<MatchView> {
    const R = await loadRapier();
    return new MatchView(R, opts);
  }

  private applyEnvMap(): void {
    const env = this.stadium.envMap;
    if (!env) return;
    this.scene.traverse((o) => {
      if (o instanceof Mesh && o.material instanceof MeshStandardMaterial && o.material.metalness > 0.05) {
        o.material.envMap = env;
        o.material.envMapIntensity = 0.6;
        o.material.needsUpdate = true;
      }
    });
  }

  private setGameplayCameraForSide(): void {
    const c = this.hudCameraColor();
    this.indicators.setColor(c);
  }

  private hudCameraColor(): string {
    const side = this.opts.config.humanSide;
    if (side === null) return '#39d98a';
    return this.engine.teams[side].kit.accent;
  }

  // ---------------------------------------------------------------- events

  private bindEvents(): void {
    const e = this.engine.events;
    const a = this.audio;
    e.on('kick', ({ power, kind }) => {
      if (kind !== 'throwin' && kind !== 'gkthrow') a.kick(power);
    });
    e.on('touch', ({ strength }) => a.touch(strength));
    e.on('whistle', ({ type }) => a.whistle(type));
    e.on('post', ({ bar }) => {
      a.post(bar);
      this.camera.addShake(0.12);
    });
    e.on('net', () => a.net());
    e.on('bounce', ({ speed }) => a.bounce(speed));
    e.on('tackle', ({ success, slide, by, on }) => {
      a.tackle();
      if (slide && this.quality.particles) this.grassFx.grassSpray(by.pos.x, by.pos.z, Math.sin(by.heading), Math.cos(by.heading), 18);
      if (success) a.cheer(false);
      void on;
    });
    e.on('save', ({ keeper }) => {
      a.save();
      a.cheer(false);
      this.stadium.crowd?.cheer(keeper.team.side as 0 | 1, 0.5);
    });
    e.on('shot', () => this.stadium.crowd?.setExcitement(0.8));
    e.on('goal', (g) => {
      a.goalRoar();
      const scoringTeam = this.engine.teams[g.side];
      this.stadium.crowd?.cheer(g.side as 0 | 1, 1);
      this.stadium.boards.showGoal(scoringTeam.data.name, scoringTeam.kit.primary, scoringTeam.kit.secondary);
      this.camera.addShake(0.2);
      this.pushToast(g.ownGoal ? 'OWN GOAL' : 'GOAL!', `${g.scorerName}  ${g.minute}${g.assistName ? '  (assist ' + g.assistName + ')' : ''}`, 'goal');
      this.commentary = `${scoringTeam.data.name} score! ${g.scorerName} makes it ${this.engine.teams[0].score}-${this.engine.teams[1].score}.`;
      this.celebrationConfettiDone = false;
    });
    e.on('foul', ({ penalty }) => {
      this.pushToast(penalty ? 'PENALTY' : 'FREE KICK', '', 'warn');
      this.commentary = penalty ? 'Penalty given!' : 'Free kick awarded.';
    });
    e.on('card', ({ player, color }) => {
      this.pushToast(color === 'red' ? 'RED CARD' : 'YELLOW CARD', player.name, 'warn');
      this.commentary = `${color === 'red' ? 'Red' : 'Yellow'} card for ${player.name}.`;
    });
    e.on('offside', ({ player }) => {
      this.pushToast('OFFSIDE', player.name, 'warn');
      this.commentary = 'Offside flag is up.';
    });
    e.on('out', ({ type }) => {
      this.commentary = type === 'corner' ? 'Corner kick.' : type === 'throwin' ? 'Throw-in.' : 'Goal kick.';
    });
    e.on('sub', ({ out, in: inc }) => this.pushToast('SUBSTITUTION', `${inc.name} on for ${out.name}`, 'info'));
    e.on('injury', ({ player }) => this.pushToast('INJURY', player.name, 'warn'));
    e.on('addedTime', ({ minutes }) => this.pushToast(`+${minutes} MIN`, 'Added time', 'info'));
    e.on('phase', ({ phase, prev }) => this.onPhase(phase, prev));
    e.on('shootoutKick', ({ scored, taker }) => {
      this.pushToast(scored ? 'SCORED' : 'MISSED', taker.name, scored ? 'good' : 'warn');
      if (scored) a.goalRoar();
      else a.crowdDisappoint();
    });
  }

  private onPhase(phase: MatchPhase, prev: MatchPhase): void {
    switch (phase) {
      case 'play':
        this.camera.setMode(this.camera.gameplay);
        break;
      case 'kickoff':
      case 'setpiece':
        if (this.human && this.engine.setPiece?.taker?.team === this.human.team) this.camera.setMode('setpiece');
        else this.camera.setMode(this.camera.gameplay);
        break;
      case 'goal':
      case 'celebration':
        this.camera.setMode('celebration');
        break;
      case 'replay':
        this.startReplay();
        break;
      case 'halftime':
        this.pushToast('HALF TIME', `${this.engine.teams[0].score} - ${this.engine.teams[1].score}`, 'info');
        this.commentary = 'Half time.';
        break;
      case 'fulltime':
        this.pushToast('FULL TIME', `${this.engine.teams[0].score} - ${this.engine.teams[1].score}`, 'info');
        this.commentary = 'Full time.';
        break;
      case 'intro':
        this.camera.setMode('intro', true);
        break;
      default:
        break;
    }
    if (prev === 'replay' || prev === 'celebration') this.camera.snap();
    this.onStateChange?.();
  }

  private startReplay(): void {
    const seconds = 7;
    this.replayClip = this.engine.replay.snapshot(seconds);
    this.replayDuration = this.replayClip.duration;
    this.replayTime = 0;
    this.camera.replayAngle = 0;
    this.camera.setMode('replay', true);
    this.players.showOfficials(false);
  }

  skipReplay(): void {
    if (this.engine.phase === 'replay') {
      this.replayClip = null;
      this.players.showOfficials(true);
      this.engine.finishReplay();
    } else {
      this.engine.skipCelebration();
    }
  }

  skipIntro(): void {
    this.engine.skipIntro();
  }

  // ---------------------------------------------------------------- loop

  start(): void {
    if (this.running) return;
    this.running = true;
    this.keyboard?.attach();
    this.clock.start();
    const loop = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      this.frame();
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
  }

  togglePause(): void {
    this.engine.paused = !this.engine.paused;
    if (this.engine.paused) this.audio.suspend();
    else this.audio.resume();
    this.publishHud();
    this.onStateChange?.();
  }

  setPaused(p: boolean): void {
    if (this.engine.paused === p) return;
    this.togglePause();
  }

  private frame(): void {
    let dt = this.clock.getDelta();
    dt = Math.min(dt, 0.1);
    const phase = this.engine.phase;

    if (phase === 'replay' && this.replayClip) {
      this.updateReplay(dt);
    } else {
      if (!this.engine.paused) {
        this.accumulator += dt;
        let steps = 0;
        while (this.accumulator >= FIXED_DT && steps < 5) {
          if (this.human) {
            this.camera.groundBasis(this.human.basis.forward, this.human.basis.right);
            // Flip controls so "forward" is always towards the opponent goal for the player's team.
          }
          this.engine.step(FIXED_DT);
          this.accumulator -= FIXED_DT;
          steps++;
        }
      }
      const alpha = clamp01(this.accumulator / FIXED_DT);
      this.updateLive(dt, alpha);
    }

    this.render();
    this.monitorPerf(dt);
    this.publishHud();
  }

  private updateLive(dt: number, alpha: number): void {
    const ball = this.engine.ball;
    // Interpolated ball position.
    if (ball.heldBy) {
      const e = this.players.entryFor(ball.heldBy);
      if (e) {
        this.players.handWorld(ball.heldBy, _v);
        this.ballModel.update(_v, ball.rot);
      } else {
        this.ballModel.update(ball.pos, ball.rot);
      }
    } else {
      _v.copy(ball.prevPos).lerp(ball.pos, alpha);
      this.ballModel.update(_v, ball.rot);
    }

    const camPos = this.camera.camera.position;
    this.players.updateLive(dt, alpha, camPos);
    this.stadium.update(dt, camPos, ball.pos);
    if (this.quality.particles) {
      this.grassFx.update(dt);
      this.confettiFx.update(dt);
      if (this.engine.phase === 'celebration' && !this.celebrationConfettiDone && this.engine.phaseTime > 0.2) {
        const side = this.engine.lastGoalSide ?? 0;
        const t = this.engine.teams[side];
        this.confettiFx.confetti(camPos.x * 0.2, 16, 0, [t.kit.primary, t.kit.secondary, t.kit.accent, '#ffffff'], 140);
        this.celebrationConfettiDone = true;
      }
    }

    this.updateCamera(dt);
    this.updateIndicators(dt);
    if (this.stadium.key.castShadow) this.stadium.focusShadows(ball.pos.x, ball.pos.z);
    this.audio.setExcitement(this.crowdExcitement());
    if (this.touch && this.human) this.touch.setAttacking(this.human.attacking);
  }

  private updateReplay(dt: number): void {
    if (!this.replayClip) return;
    this.replayTime += dt;
    const clip = this.replayClip;
    const t = Math.min(this.replayTime, this.replayDuration);
    this.players.updateReplay(clip, t, dt);
    const bp = { x: 0, y: 0, z: 0 };
    const q = { x: 0, y: 0, z: 0, w: 1 };
    clip.ballAt(t, bp, q);
    _v.set(bp.x, bp.y, bp.z);
    this.ballModel.mesh.position.copy(_v);
    this.ballModel.mesh.quaternion.set(q.x, q.y, q.z, q.w);
    this.ballModel.update(_v, this.ballModel.mesh.quaternion);
    this.stadium.update(dt, this.camera.camera.position, _v);
    this.indicators.setVisible(false);
    // Change angle partway through, then finish.
    if (this.replayTime > this.replayDuration * 0.5 && this.camera.replayAngle === 0) {
      this.camera.replayAngle = 1;
      this.camera.snap();
    }
    this.camera.update(dt, { target: _v, velocity: _spread.set(0, 0, 0), attackDir: 1, spread: 20 });
    if (this.replayTime > this.replayDuration + 0.6) {
      this.replayClip = null;
      this.players.showOfficials(true);
      this.engine.finishReplay();
    }
    if (this.quality.particles) this.confettiFx.update(dt);
  }

  private updateCamera(dt: number): void {
    const ball = this.engine.ball;
    const ctrl = ball.owner ?? ball.heldBy;
    const focusP = this.human ? this.human.active : ctrl;
    _v.copy(ball.pos);
    if (focusP && this.engine.phase === 'play') _v.lerp(focusP.pos, 0.35);
    const vel = _spread.copy(ball.vel).setY(0);
    // Spread of nearby players for zoom.
    let minX = _v.x;
    let maxX = _v.x;
    let minZ = _v.z;
    let maxZ = _v.z;
    for (const t of this.engine.teams) {
      for (const p of t.players) {
        if (Math.hypot(p.pos.x - _v.x, p.pos.z - _v.z) > 30) continue;
        minX = Math.min(minX, p.pos.x);
        maxX = Math.max(maxX, p.pos.x);
        minZ = Math.min(minZ, p.pos.z);
        maxZ = Math.max(maxZ, p.pos.z);
      }
    }
    const spread = Math.max(maxX - minX, maxZ - minZ);
    let attackDir = 1;
    if (this.human) attackDir = this.human.team.dir;
    else if (ctrl) attackDir = ctrl.team.dir;
    const subject = this.engine.celebrant?.pos ?? (this.engine.setPiece?.spot ?? undefined);
    this.camera.update(dt, { target: _v, velocity: vel, attackDir, spread, subject });
  }

  private updateIndicators(dt: number): void {
    if (this.human && this.engine.phase === 'play') {
      this.indicators.setVisible(true);
      this.indicators.update(dt, this.human.active.pos);
    } else if (this.human && (this.engine.phase === 'setpiece' || this.engine.phase === 'kickoff') && this.engine.setPiece?.taker?.team === this.human.team) {
      this.indicators.setVisible(true);
      this.indicators.update(dt, this.engine.setPiece.taker?.pos ?? null);
    } else {
      this.indicators.setVisible(false);
    }
    const off = this.engine.offside;
    if (off && this.engine.config.offside && this.engine.phase === 'play') {
      // draw at the offside line x
      let lineX = 0;
      const team = off.team;
      const depths = team.opponent.players.filter((p) => p.onPitch).map((p) => team.depthOf(p.pos.x)).sort((a, b) => b - a);
      const second = depths[1] ?? PITCH.length / 2;
      lineX = team.ownGoalX + team.dir * Math.max(second, PITCH.length / 2);
      this.offsideLine.show(lineX);
    } else {
      this.offsideLine.hide();
    }
  }

  private crowdExcitement(): number {
    const ball = this.engine.ball;
    const phase = this.engine.phase;
    if (phase === 'goal' || phase === 'celebration') return 1;
    let e = 0.2;
    // Attacking near either box raises tension.
    const d0 = this.engine.teams[0].depthOf(ball.pos.x) / PITCH.length;
    e += clamp01(d0 - 0.72) * 2;
    e += clamp01((1 - d0) - 0.72) * 2;
    if (ball.shotBy) e += 0.4;
    return clamp01(e);
  }

  private render(): void {
    if (this.postFX) this.postFX.render();
    else this.renderer.render(this.scene, this.camera.camera);
  }

  // ---------------------------------------------------------------- settings

  setGameplayCamera(c: GameplayCamera): void {
    this.camera.setGameplay(c);
  }

  setZoom(z: number): void {
    this.camera.zoom = clamp(z, 0.8, 1.3);
  }

  setQuality(setting: QualitySetting): void {
    this.qualitySetting = setting;
    if (setting !== 'auto') {
      // Requires a rebuild to take full effect; we at least adjust cheap knobs live.
      const q = QUALITY_PRESETS[setting];
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.maxPixelRatio));
      this.renderer.shadowMap.enabled = q.shadows;
      this.stadium.key.castShadow = q.shadows;
    }
  }

  getQualityLevel(): QualityLevel {
    return this.quality.level;
  }

  needsRebuildForQuality(setting: QualitySetting): boolean {
    if (setting === 'auto') return false;
    return QUALITY_PRESETS[setting].playerDetail !== this.quality.playerDetail || QUALITY_PRESETS[setting].crowd !== this.quality.crowd;
  }

  setTouchLayout(layout: Partial<TouchLayout>): void {
    this.touch?.setLayout(layout);
  }

  private monitorPerf(dt: number): void {
    this.fpsSamples.push(dt);
    if (this.fpsSamples.length > 90) this.fpsSamples.shift();
    this.autoAdjustCooldown -= dt;
    if (this.qualitySetting !== 'auto' || this.autoAdjustCooldown > 0 || this.fpsSamples.length < 60) return;
    const avg = this.fpsSamples.reduce((s, v) => s + v, 0) / this.fpsSamples.length;
    const fps = 1 / avg;
    if (fps < 34 && this.quality.level !== 'low') {
      this.autoAdjustCooldown = 8;
      this.stepQualityDown();
    } else if (fps > 58 && this.renderer.getPixelRatio() < this.quality.maxPixelRatio) {
      this.autoAdjustCooldown = 8;
      this.renderer.setPixelRatio(Math.min(this.quality.maxPixelRatio, this.renderer.getPixelRatio() + 0.25));
    }
  }

  private stepQualityDown(): void {
    // Cheap live degradations without a full rebuild.
    const r = this.renderer.getPixelRatio();
    if (r > 1) {
      this.renderer.setPixelRatio(Math.max(1, r - 0.25));
    } else if (this.stadium.key.castShadow) {
      this.stadium.key.castShadow = false;
      this.renderer.shadowMap.enabled = false;
    }
  }

  resize(): void {
    const c = this.opts.container;
    const w = c.clientWidth || window.innerWidth;
    const h = c.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.setAspect(w / h);
    this.postFX?.setSize(w, h);
    this.touch?.resize();
  }

  observeResize(): void {
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(this.opts.container);
  }

  // ---------------------------------------------------------------- HUD

  private pushToast(text: string, sub: string, tone: Toast['tone']): void {
    const t: Toast = { id: this.toastId++, text, sub, tone, time: performance.now() };
    const list = [...this.toasts.get(), t].slice(-4);
    this.toasts.set(list);
    setTimeout(() => {
      this.toasts.set(this.toasts.get().filter((x) => x.id !== t.id));
    }, tone === 'goal' ? 5000 : 3200);
  }

  private publishHud(): void {
    const eng = this.engine;
    const home = eng.teams[0];
    const away = eng.teams[1];
    const poss = eng.stats[0].possession + eng.stats[1].possession;
    const possPct: [number, number] = poss > 0 ? [Math.round((eng.stats[0].possession / poss) * 100), 0] : [50, 0];
    possPct[1] = 100 - possPct[0];
    let active = null;
    if (this.human && (eng.phase === 'play' || eng.phase === 'setpiece' || eng.phase === 'kickoff')) {
      const p = this.human.active;
      active = { name: p.name, number: p.data.number, stamina: p.energy, position: p.data.position };
    }
    this.hud.set({
      home: { name: home.data.name, short: home.data.shortName, primary: home.kit.primary, secondary: home.kit.secondary },
      away: { name: away.data.name, short: away.data.shortName, primary: away.kit.primary, secondary: away.kit.secondary },
      score: eng.score(),
      clock: eng.clock.display(),
      half: eng.clock.half,
      added: eng.clock.inAddedTime ? eng.clock.addedMinutes : 0,
      phase: eng.phase,
      possession: possPct,
      active,
      commentary: this.commentary,
      goals: eng.goals,
      cards: eng.cards,
      chargeRatio: this.human ? this.human.chargeRatio : 0,
      showCharge: !!this.human && this.human.chargeRatio > 0.02,
      competition: eng.config.competition ?? null,
      stats: eng.stats,
      paused: eng.paused,
      humanSide: eng.config.humanSide,
    });
    this.updateRadar();
  }

  private updateRadar(): void {
    const blips: RadarBlip[] = [];
    const active = this.human?.active;
    for (const t of this.engine.teams) {
      for (const p of t.players) {
        if (!p.onPitch) continue;
        blips.push({
          x: clamp(p.pos.x / PITCH.halfL, -1, 1),
          z: clamp(p.pos.z / PITCH.halfW, -1, 1),
          side: t.side,
          active: p === active,
          ball: false,
        });
      }
    }
    const b = this.engine.ball.pos;
    blips.push({ x: clamp(b.x / PITCH.halfL, -1, 1), z: clamp(b.z / PITCH.halfW, -1, 1), side: 2, active: false, ball: true });
    this.radar.set(blips);
  }

  /** Match result summary for the end screen. */
  result() {
    const eng = this.engine;
    return {
      home: eng.teams[0].data,
      away: eng.teams[1].data,
      score: eng.score(),
      goals: eng.goals,
      cards: eng.cards,
      stats: eng.stats,
      winner: eng.winnerSide(),
      shootout: eng.shootout ? { scores: eng.shootout.scores, kicks: eng.shootout.kicks } : null,
      finished: eng.finished,
      manOfTheMatch: this.manOfTheMatch(),
      lineups: { home: lineupInfo(eng.teams[0]), away: lineupInfo(eng.teams[1]) },
    };
  }

  private manOfTheMatch(): { name: string; side: Side; line: string } | null {
    let best: SimPlayer | null = null;
    let bs = -1;
    for (const t of this.engine.teams) {
      for (const p of t.allPlayers()) {
        const s = p.stats.goals * 3 + p.stats.assists * 2 + p.stats.tacklesWon * 0.3 + p.stats.saves * 0.5 + p.stats.passesCompleted * 0.02;
        if (s > bs) {
          bs = s;
          best = p;
        }
      }
    }
    if (!best) return null;
    const line = `${best.stats.goals}G ${best.stats.assists}A`;
    return { name: best.name, side: best.team.side, line };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.resizeObs?.disconnect();
    this.touch?.unmount();
    this.engine.dispose();
    this.players.dispose();
    this.ballModel.dispose();
    this.indicators.dispose();
    this.offsideLine.dispose();
    this.grassFx.dispose();
    this.confettiFx.dispose();
    this.postFX?.dispose();
    this.stadium.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
