/**
 * Procedural audio via the Web Audio API. No external sample files, so it ships on
 * GitHub Pages with zero assets. Crowd ambience is filtered noise modulated by excitement;
 * whistles, kicks and cheers are short synthesized one-shots.
 */
export interface AudioSettings {
  master: number;
  sfx: number;
  crowd: number;
  music: number;
  muted: boolean;
}

export const DEFAULT_AUDIO: AudioSettings = { master: 0.8, sfx: 0.9, crowd: 0.7, music: 0.5, muted: false };

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxGain!: GainNode;
  private crowdGain!: GainNode;
  private musicGain!: GainNode;
  private crowdSource: AudioBufferSourceNode | null = null;
  private crowdFilter!: BiquadFilterNode;
  private crowdBase = 0.18;
  private excitement = 0.2;
  private settings: AudioSettings = { ...DEFAULT_AUDIO };
  private started = false;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private suspended = false;

  get isStarted(): boolean {
    return this.started;
  }

  /** Must be called from a user gesture (browser autoplay policy). */
  async start(): Promise<void> {
    if (this.started) {
      if (this.ctx?.state === 'suspended') await this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.crowdGain = this.ctx.createGain();
    this.musicGain = this.ctx.createGain();
    this.sfxGain.connect(this.master);
    this.crowdGain.connect(this.master);
    this.musicGain.connect(this.master);
    this.master.connect(this.ctx.destination);
    this.noiseBuffer = this.makeNoise(2.2);
    this.startCrowd();
    this.started = true;
    this.applySettings();
  }

  setSettings(s: AudioSettings): void {
    this.settings = { ...s };
    this.applySettings();
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  private applySettings(): void {
    if (!this.ctx) return;
    const s = this.settings;
    const m = s.muted ? 0 : s.master;
    this.master.gain.setTargetAtTime(m, this.ctx.currentTime, 0.1);
    this.sfxGain.gain.setTargetAtTime(s.sfx, this.ctx.currentTime, 0.1);
    this.musicGain.gain.setTargetAtTime(s.music * 0.5, this.ctx.currentTime, 0.1);
    this.updateCrowdGain();
  }

  private updateCrowdGain(): void {
    if (!this.ctx) return;
    const g = this.settings.crowd * (this.crowdBase + this.excitement * 0.7);
    this.crowdGain.gain.setTargetAtTime(g, this.ctx.currentTime, 0.4);
    if (this.crowdFilter) this.crowdFilter.frequency.setTargetAtTime(380 + this.excitement * 1400, this.ctx.currentTime, 0.5);
  }

  private makeNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx as AudioContext;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.2;
    }
    return buf;
  }

  private startCrowd(): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.6;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    src.connect(filter);
    filter.connect(lp);
    lp.connect(this.crowdGain);
    src.start();
    this.crowdSource = src;
    this.crowdFilter = filter;
    this.updateCrowdGain();
  }

  setExcitement(v: number): void {
    this.excitement = Math.max(0, Math.min(1, v));
    this.updateCrowdGain();
  }

  private env(gain: GainNode, peak: number, attack: number, decay: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private tone(freq: number, type: OscillatorType, peak: number, attack: number, decay: number, slideTo?: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, this.ctx.currentTime + attack + decay);
    osc.connect(g);
    g.connect(this.sfxGain);
    this.env(g, peak, attack, decay);
    osc.start();
    osc.stop(this.ctx.currentTime + attack + decay + 0.05);
  }

  private noiseBurst(duration: number, peak: number, freq: number, q: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    src.connect(f);
    f.connect(g);
    g.connect(this.sfxGain);
    this.env(g, peak, 0.004, duration);
    src.start();
    src.stop(this.ctx.currentTime + duration + 0.05);
  }

  kick(power: number): void {
    this.noiseBurst(0.09, 0.35 + power * 0.3, 160, 0.8);
    this.tone(90, 'sine', 0.18 + power * 0.2, 0.002, 0.12, 55);
  }

  touch(strength: number): void {
    this.noiseBurst(0.05, 0.12 + strength * 0.12, 260, 1);
  }

  whistle(kind: 'short' | 'long' | 'double' | 'triple'): void {
    const blasts = kind === 'double' ? 2 : kind === 'triple' ? 3 : 1;
    const dur = kind === 'long' || kind === 'triple' ? 0.6 : 0.22;
    for (let i = 0; i < blasts; i++) {
      setTimeout(() => {
        this.tone(2300, 'sawtooth', 0.12, 0.01, dur);
        this.tone(2310 * 1.01, 'square', 0.05, 0.01, dur);
      }, i * (dur * 1000 + 90));
    }
  }

  post(bar: boolean): void {
    this.tone(bar ? 520 : 420, 'sine', 0.3, 0.002, 0.25, bar ? 260 : 210);
    this.noiseBurst(0.12, 0.14, 900, 2);
  }

  net(): void {
    this.noiseBurst(0.18, 0.12, 700, 1.4);
  }

  bounce(speed: number): void {
    if (speed < 2) return;
    this.noiseBurst(0.06, Math.min(0.2, speed * 0.02), 200, 1);
  }

  tackle(): void {
    this.noiseBurst(0.12, 0.25, 300, 0.7);
    this.tone(120, 'square', 0.12, 0.002, 0.1, 70);
  }

  save(): void {
    this.noiseBurst(0.1, 0.22, 500, 1);
  }

  cheer(big: boolean): void {
    this.setExcitement(Math.min(1, this.excitement + (big ? 0.8 : 0.3)));
  }

  goalRoar(): void {
    this.setExcitement(1);
    // Layered roar.
    this.noiseBurst(1.6, 0.4, 500, 0.4);
    this.tone(180, 'sawtooth', 0.12, 0.05, 1.4, 260);
    setTimeout(() => this.setExcitement(0.6), 4000);
  }

  crowdDisappoint(): void {
    this.setExcitement(Math.max(0.1, this.excitement - 0.3));
    this.tone(220, 'sine', 0.1, 0.1, 1.0, 140);
  }

  /** Simple looping menu music (arpeggio + pad). */
  startMusic(): void {
    if (!this.ctx || this.musicTimer) return;
    const scale = [0, 3, 5, 7, 10, 12, 15];
    const root = 196;
    let step = 0;
    const play = () => {
      if (!this.ctx || this.settings.muted || this.settings.music <= 0) return;
      const n = scale[step % scale.length];
      const freq = root * Math.pow(2, n / 12);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.connect(g);
      g.connect(this.musicGain);
      const t = this.ctx.currentTime;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      osc.start();
      osc.stop(t + 0.55);
      if (step % 4 === 0) {
        const pad = this.ctx.createOscillator();
        const pg = this.ctx.createGain();
        pad.type = 'sawtooth';
        pad.frequency.value = freq / 2;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 700;
        pad.connect(lp);
        lp.connect(pg);
        pg.connect(this.musicGain);
        pg.gain.setValueAtTime(0.0001, t);
        pg.gain.linearRampToValueAtTime(0.06, t + 0.3);
        pg.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
        pad.start();
        pad.stop(t + 1.9);
      }
      step = (step + (Math.random() < 0.3 ? 2 : 1)) % (scale.length * 2);
    };
    this.musicTimer = setInterval(play, 300);
  }

  stopMusic(): void {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  suspend(): void {
    if (this.ctx && !this.suspended) {
      this.suspended = true;
      void this.ctx.suspend();
    }
  }

  resume(): void {
    if (this.ctx && this.suspended) {
      this.suspended = false;
      void this.ctx.resume();
    }
  }

  dispose(): void {
    this.stopMusic();
    this.crowdSource?.stop();
    void this.ctx?.close();
    this.ctx = null;
    this.started = false;
  }
}
