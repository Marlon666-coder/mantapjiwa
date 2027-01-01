/** Match clock: 90 game minutes compressed into `halfMinutes` real minutes per half. */
export class MatchClock {
  half: 1 | 2 = 1;
  /** Elapsed game seconds since the start of the match (second half starts at 2700). */
  gameSeconds = 0;
  readonly scale: number;
  addedMinutes = 0;
  addedAnnounced = false;
  running = false;

  constructor(readonly halfMinutes: number) {
    this.scale = 2700 / Math.max(30, halfMinutes * 60);
  }

  get halfStart(): number {
    return this.half === 1 ? 0 : 2700;
  }

  get halfEnd(): number {
    return this.half === 1 ? 2700 : 5400;
  }

  tick(dt: number): void {
    if (this.running) this.gameSeconds += dt * this.scale;
  }

  /** Fraction of the full 90 minutes played (0..1+). */
  get matchFraction(): number {
    return this.gameSeconds / 5400;
  }

  get inAddedTime(): boolean {
    return this.gameSeconds >= this.halfEnd;
  }

  get halfOver(): boolean {
    return this.gameSeconds >= this.halfEnd + this.addedMinutes * 60;
  }

  startSecondHalf(): void {
    this.half = 2;
    this.gameSeconds = 2700;
    this.addedMinutes = 0;
    this.addedAnnounced = false;
  }

  /** "MM:SS" display; keeps counting in added time. */
  display(): string {
    const s = Math.floor(this.gameSeconds);
    const m = Math.floor(s / 60);
    const ss = s % 60;
    return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  }

  /** Minute label for events, e.g. 23' or 45+2'. */
  minuteLabel(): string {
    const m = Math.floor(this.gameSeconds / 60) + 1;
    const end = this.halfEnd / 60;
    if (m > end) return `${end}+${m - end}'`;
    return `${m}'`;
  }
}
