import { Store } from '../core/events';
import { cloneTeam, defaultTeams } from '../data/teams';
import { FORMATIONS } from '../data/formations';
import type { Difficulty, TeamData, TimeOfDay } from '../data/types';
import { AudioManager } from '../systems/AudioManager';
import { SaveManager, type SaveData, type Settings, type TeamEdit } from '../systems/SaveManager';
import { DEFAULT_AUDIO } from '../systems/AudioManager';
import { DEFAULT_BINDINGS } from '../controls/KeyboardInput';
import { DEFAULT_TOUCH_LAYOUT } from '../controls/TouchControls';
import type { MatchConfig, Side } from '../sim/types';
import { isMobileDevice } from '../systems/Quality';

export type Screen =
  | 'loading'
  | 'menu'
  | 'quickMatch'
  | 'tournamentSetup'
  | 'tournamentHub'
  | 'careerSetup'
  | 'careerHub'
  | 'training'
  | 'teamManagement'
  | 'teamSelect'
  | 'settings'
  | 'statistics'
  | 'profile'
  | 'stadiumViewer'
  | 'match'
  | 'result';

export interface PendingMatch {
  config: MatchConfig;
  /** Where to go after the match. */
  returnTo: Screen;
  /** Called with the result when the match ends. */
  onComplete?: (result: MatchResult) => void;
  title: string;
}

export interface MatchResult {
  score: [number, number];
  homeId: string;
  awayId: string;
  winner: Side | null;
  shootout: [number, number] | null;
}

function defaultSettings(): Settings {
  const mobile = isMobileDevice();
  return {
    audio: { ...DEFAULT_AUDIO },
    quality: 'auto',
    camera: 'broadcast',
    cameraZoom: 1,
    bindings: { ...DEFAULT_BINDINGS },
    touchLayout: { ...DEFAULT_TOUCH_LAYOUT },
    difficulty: 'professional',
    halfMinutes: mobile ? 3 : 4,
    offside: true,
    injuries: true,
    cards: true,
    replays: true,
    reduceMotion: false,
  };
}

function defaultSave(): SaveData {
  return {
    version: 3,
    profileName: 'Player One',
    favoriteTeamId: null,
    stats: { played: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, tournamentsWon: 0 },
    settings: defaultSettings(),
    teamEdits: {},
    history: [],
    career: null,
    tournament: null,
  };
}

export interface AppState {
  screen: Screen;
  previous: Screen;
  pendingMatch: PendingMatch | null;
  lastResult: (MatchResult & { title: string }) | null;
  /** For team management: which team id is being edited. */
  editingTeamId: string | null;
  loadingLabel: string;
  ready: boolean;
}

/** Top-level application state and services shared across React screens. */
export class AppStore {
  readonly state = new Store<AppState>({
    screen: 'loading',
    previous: 'menu',
    pendingMatch: null,
    lastResult: null,
    editingTeamId: null,
    loadingLabel: 'Loading',
    ready: false,
  });
  readonly save: SaveManager;
  readonly audio = new AudioManager();
  readonly mobile = isMobileDevice();
  private teams: TeamData[];

  constructor() {
    this.save = new SaveManager(defaultSave);
    this.teams = defaultTeams().map(cloneTeam);
    this.applyTeamEdits();
  }

  get settings(): Settings {
    return this.save.get().settings;
  }

  updateSettings(mut: (s: Settings) => void): void {
    this.save.update((d) => mut(d.settings));
    this.audio.setSettings(this.settings.audio);
    this.state.set((s) => ({ ...s }));
  }

  /** Returns a fresh working copy of all teams (with user edits applied). */
  allTeams(): TeamData[] {
    return this.teams;
  }

  team(id: string): TeamData | undefined {
    return this.teams.find((t) => t.id === id);
  }

  teamsById(): Map<string, TeamData> {
    return new Map(this.teams.map((t) => [t.id, t]));
  }

  /** Apply persisted lineup/formation edits onto the working team copies. */
  private applyTeamEdits(): void {
    const edits = this.save.get().teamEdits;
    for (const t of this.teams) {
      const e = edits[t.id];
      if (!e) continue;
      if (FORMATIONS[e.formation]) t.formation = e.formation;
      if (e.lineup.length === 11 && e.lineup.every((id) => t.squad.some((p) => p.id === id))) t.lineup = [...e.lineup];
      if (t.squad.some((p) => p.id === e.captainId)) t.captainId = e.captainId;
      if (e.tactics) t.tactics = { ...t.tactics, ...e.tactics };
    }
  }

  saveTeamEdit(id: string, kit: 'home' | 'away'): void {
    const t = this.team(id);
    if (!t) return;
    const edit: TeamEdit = {
      formation: t.formation,
      lineup: [...t.lineup],
      captainId: t.captainId,
      tactics: { ...t.tactics },
      kit,
    };
    this.save.update((d) => {
      d.teamEdits[id] = edit;
    });
  }

  teamKitChoice(id: string): 'home' | 'away' {
    return this.save.get().teamEdits[id]?.kit ?? 'home';
  }

  resetTeam(id: string): void {
    const fresh = defaultTeams().find((t) => t.id === id);
    if (!fresh) return;
    const idx = this.teams.findIndex((t) => t.id === id);
    if (idx >= 0) this.teams[idx] = cloneTeam(fresh);
    this.save.update((d) => {
      delete d.teamEdits[id];
    });
  }

  // ---------------------------------------------------------------- navigation

  go(screen: Screen): void {
    this.state.set((s) => ({ ...s, previous: s.screen, screen }));
  }

  back(): void {
    this.state.set((s) => ({ ...s, screen: s.previous, previous: 'menu' }));
  }

  setReady(): void {
    this.state.set((s) => ({ ...s, ready: true, screen: 'menu' }));
  }

  setLoading(label: string): void {
    this.state.set((s) => ({ ...s, loadingLabel: label }));
  }

  startMatch(pending: PendingMatch): void {
    // Apply global settings onto the config.
    const s = this.settings;
    pending.config.difficulty = pending.config.difficulty ?? s.difficulty;
    this.state.set((st) => ({ ...st, pendingMatch: pending, previous: st.screen, screen: 'match' }));
  }

  finishMatch(result: MatchResult & { title: string }): void {
    const pending = this.state.get().pendingMatch;
    this.state.set((s) => ({ ...s, lastResult: result, pendingMatch: null, screen: 'result' }));
    pending?.onComplete?.(result);
  }

  returnFromResult(): void {
    const pending = this.state.get().pendingMatch;
    const to = pending?.returnTo ?? 'menu';
    this.state.set((s) => ({ ...s, screen: to, pendingMatch: null }));
  }

  quickMatchConfig(homeId: string, awayId: string, humanSide: Side | null, stadiumId: string, time: TimeOfDay, difficulty: Difficulty): MatchConfig {
    const s = this.settings;
    return {
      home: this.team(homeId)!,
      away: this.team(awayId)!,
      homeKit: this.teamKitChoice(homeId),
      awayKit: this.teamKitChoice(awayId) === 'home' ? 'away' : 'home',
      humanSide,
      difficulty,
      halfMinutes: s.halfMinutes,
      stadiumId,
      timeOfDay: time,
      mode: 'quick',
      knockout: false,
      offside: s.offside,
      injuries: s.injuries,
      cards: s.cards,
      seed: Math.floor(Math.random() * 1e9),
      skipIntro: false,
    };
  }
}

export const appStore = new AppStore();
