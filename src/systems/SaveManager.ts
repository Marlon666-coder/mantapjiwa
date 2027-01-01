import type { AudioSettings } from './AudioManager';
import type { QualitySetting } from './Quality';
import type { KeyBindings } from '../controls/KeyboardInput';
import type { TouchLayout } from '../controls/TouchControls';
import type { Difficulty, FormationId, Tactics } from '../data/types';
import type { CareerSave } from '../modes/Career';
import type { TournamentSave } from '../modes/Tournament';
import type { GameplayCamera } from '../camera/CameraDirector';

export const SAVE_VERSION = 3;
const KEY = 'project-stadium:v3';

export interface TeamEdit {
  formation: FormationId;
  lineup: string[];
  captainId: string;
  tactics: Tactics;
  kit: 'home' | 'away';
}

export interface MatchResultRecord {
  date: number;
  homeId: string;
  awayId: string;
  homeName: string;
  awayName: string;
  score: [number, number];
  mode: string;
  competition?: string;
}

export interface ProfileStats {
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  tournamentsWon: number;
}

export interface Settings {
  audio: AudioSettings;
  quality: QualitySetting;
  camera: GameplayCamera;
  cameraZoom: number;
  bindings: KeyBindings;
  touchLayout: TouchLayout;
  difficulty: Difficulty;
  halfMinutes: number;
  offside: boolean;
  injuries: boolean;
  cards: boolean;
  replays: boolean;
  reduceMotion: boolean;
}

export interface SaveData {
  version: number;
  profileName: string;
  favoriteTeamId: string | null;
  stats: ProfileStats;
  settings: Settings;
  teamEdits: Record<string, TeamEdit>;
  history: MatchResultRecord[];
  career: CareerSave | null;
  tournament: TournamentSave | null;
}

function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function num(v: unknown, def: number, min = -Infinity, max = Infinity): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : def;
  return Math.min(max, Math.max(min, n));
}

function str(v: unknown, def: string): string {
  return typeof v === 'string' ? v : def;
}

function bool(v: unknown, def: boolean): boolean {
  return typeof v === 'boolean' ? v : def;
}

/**
 * Loads, validates and persists all player progress to localStorage.
 * Corrupt or partial data is healed against the defaults so the game always opens.
 */
export class SaveManager {
  private data: SaveData;
  private dirty = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly defaults: () => SaveData) {
    this.data = this.load();
  }

  private load(): SaveData {
    const base = this.defaults();
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(KEY);
    } catch {
      return base;
    }
    if (!raw) return base;
    try {
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      return this.validate(parsed, base);
    } catch {
      // Keep a backup of the corrupt blob for debugging, then start fresh.
      try {
        localStorage.setItem(KEY + ':corrupt', raw.slice(0, 20000));
      } catch {
        /* ignore */
      }
      return base;
    }
  }

  private validate(p: Partial<SaveData>, base: SaveData): SaveData {
    const out = deepClone(base);
    out.profileName = str(p.profileName, base.profileName).slice(0, 24) || base.profileName;
    out.favoriteTeamId = typeof p.favoriteTeamId === 'string' ? p.favoriteTeamId : null;
    if (p.stats && typeof p.stats === 'object') {
      const s = p.stats as unknown as Record<string, unknown>;
      out.stats = {
        played: num(s.played, 0, 0),
        wins: num(s.wins, 0, 0),
        draws: num(s.draws, 0, 0),
        losses: num(s.losses, 0, 0),
        goalsFor: num(s.goalsFor, 0, 0),
        goalsAgainst: num(s.goalsAgainst, 0, 0),
        tournamentsWon: num(s.tournamentsWon, 0, 0),
      };
    }
    if (p.settings && typeof p.settings === 'object') {
      const s = p.settings as Partial<Settings>;
      const d = base.settings;
      out.settings = {
        audio: {
          master: num(s.audio?.master, d.audio.master, 0, 1),
          sfx: num(s.audio?.sfx, d.audio.sfx, 0, 1),
          crowd: num(s.audio?.crowd, d.audio.crowd, 0, 1),
          music: num(s.audio?.music, d.audio.music, 0, 1),
          muted: bool(s.audio?.muted, d.audio.muted),
        },
        quality: (['auto', 'low', 'medium', 'high'] as QualitySetting[]).includes(s.quality as QualitySetting) ? (s.quality as QualitySetting) : d.quality,
        camera: (['broadcast', 'dynamic', 'closeup'] as GameplayCamera[]).includes(s.camera as GameplayCamera) ? (s.camera as GameplayCamera) : d.camera,
        cameraZoom: num(s.cameraZoom, d.cameraZoom, 0.8, 1.3),
        bindings: s.bindings && typeof s.bindings === 'object' ? { ...d.bindings, ...(s.bindings as KeyBindings) } : d.bindings,
        touchLayout: s.touchLayout && typeof s.touchLayout === 'object' ? { ...d.touchLayout, ...(s.touchLayout as TouchLayout) } : d.touchLayout,
        difficulty: (['beginner', 'amateur', 'professional', 'worldclass', 'legendary'] as Difficulty[]).includes(s.difficulty as Difficulty) ? (s.difficulty as Difficulty) : d.difficulty,
        halfMinutes: num(s.halfMinutes, d.halfMinutes, 1, 20),
        offside: bool(s.offside, d.offside),
        injuries: bool(s.injuries, d.injuries),
        cards: bool(s.cards, d.cards),
        replays: bool(s.replays, d.replays),
        reduceMotion: bool(s.reduceMotion, d.reduceMotion),
      };
    }
    if (p.teamEdits && typeof p.teamEdits === 'object') {
      out.teamEdits = {};
      for (const [id, edit] of Object.entries(p.teamEdits as Record<string, TeamEdit>)) {
        if (edit && Array.isArray(edit.lineup) && edit.lineup.length === 11 && edit.lineup.every((x) => typeof x === 'string')) {
          out.teamEdits[id] = {
            formation: edit.formation,
            lineup: edit.lineup,
            captainId: str(edit.captainId, edit.lineup[0]),
            tactics: edit.tactics,
            kit: edit.kit === 'away' ? 'away' : 'home',
          };
        }
      }
    }
    if (Array.isArray(p.history)) {
      out.history = (p.history as MatchResultRecord[]).filter((h) => h && Array.isArray(h.score) && h.score.length === 2).slice(-50);
    }
    out.career = p.career && typeof p.career === 'object' ? (p.career as CareerSave) : null;
    out.tournament = p.tournament && typeof p.tournament === 'object' ? (p.tournament as TournamentSave) : null;
    out.version = SAVE_VERSION;
    return out;
  }

  get(): SaveData {
    return this.data;
  }

  update(mut: (d: SaveData) => void): void {
    mut(this.data);
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    this.dirty = true;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => this.flush(), 400);
  }

  flush(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.dirty) return;
    this.dirty = false;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Quota or privacy mode: trim history and retry once.
      try {
        this.data.history = this.data.history.slice(-10);
        localStorage.setItem(KEY, JSON.stringify(this.data));
      } catch {
        /* give up silently; progress stays in memory for the session */
      }
    }
  }

  reset(): void {
    this.data = this.defaults();
    this.scheduleFlush();
  }

  recordResult(rec: MatchResultRecord, humanSide: 0 | 1 | null): void {
    this.update((d) => {
      d.history.push(rec);
      if (d.history.length > 50) d.history.shift();
      if (humanSide !== null) {
        const gf = rec.score[humanSide];
        const ga = rec.score[1 - humanSide];
        d.stats.played++;
        d.stats.goalsFor += gf;
        d.stats.goalsAgainst += ga;
        if (gf > ga) d.stats.wins++;
        else if (gf < ga) d.stats.losses++;
        else d.stats.draws++;
      }
    });
  }
}
