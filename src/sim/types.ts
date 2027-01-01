import type { Vector3 } from 'three';
import type { Difficulty, TeamData, TimeOfDay } from '../data/types';
import type { SimPlayer } from './Player';
import type { SimTeam } from './Team';

export type Side = 0 | 1;

export type MatchMode = 'quick' | 'friendly' | 'tournament' | 'career' | 'training';

export interface MatchConfig {
  home: TeamData;
  away: TeamData;
  homeKit: 'home' | 'away';
  awayKit: 'home' | 'away';
  /** Which side the local human controls (null = AI vs AI). */
  humanSide: Side | null;
  difficulty: Difficulty;
  /** Real minutes per half. */
  halfMinutes: number;
  stadiumId: string;
  timeOfDay: TimeOfDay;
  mode: MatchMode;
  /** Penalty shoot-out if the match is drawn. */
  knockout: boolean;
  offside: boolean;
  injuries: boolean;
  cards: boolean;
  seed?: number;
  /** Skip the walk-out intro. */
  skipIntro?: boolean;
  /** Label shown in the HUD (competition name). */
  competition?: string;
}

export type MatchPhase =
  | 'intro'
  | 'kickoff'
  | 'play'
  | 'deadball'
  | 'setpiece'
  | 'goal'
  | 'celebration'
  | 'replay'
  | 'halftime'
  | 'fulltime'
  | 'shootout';

export type SetPieceType = 'kickoff' | 'throwin' | 'corner' | 'goalkick' | 'freekick' | 'penalty' | 'dropball';

export type KickKind =
  | 'pass'
  | 'through'
  | 'lob'
  | 'cross'
  | 'shot'
  | 'finesse'
  | 'chip'
  | 'clear'
  | 'header'
  | 'gkthrow'
  | 'gkpunt'
  | 'throwin';

export type ActionType =
  | 'none'
  | 'kick'
  | 'tackle'
  | 'slide'
  | 'jump'
  | 'fall'
  | 'dive'
  | 'catch'
  | 'celebrate'
  | 'dejected'
  | 'skill'
  | 'trap'
  | 'hold';

export type SkillType = 'stepover' | 'dragback' | 'roulette' | 'flick' | 'feint';

export interface KickRequest {
  kind: KickKind;
  target: Vector3;
  receiver: SimPlayer | null;
  /** 0..1 */
  power: number;
  /** -1..1 curve for finesse shots / crosses. */
  curve: number;
  /** Set by the engine when the kick was requested before the ball arrived (first-time kick). */
  firstTime?: boolean;
  /** Headers: aimed at goal (true) or a headed pass / clearance. */
  headerShot?: boolean;
}

export interface TouchInfo {
  player: SimPlayer;
  team: SimTeam;
  time: number;
  /** Was the touch a deliberate kick (pass/shot) rather than a deflection? */
  deliberate: boolean;
  kind: KickKind | 'touch' | 'deflect' | 'tackle' | 'save';
}

export interface PassIntent {
  from: SimPlayer;
  to: SimPlayer | null;
  target: Vector3;
  kind: KickKind;
  time: number;
  arrival: number;
}

export interface SetPieceState {
  type: SetPieceType;
  team: SimTeam;
  spot: Vector3;
  taker: SimPlayer | null;
  /** Time spent in the setup. */
  time: number;
  ready: boolean;
  /** For free kicks: direct shot allowed. */
  direct: boolean;
}

export interface GoalRecord {
  side: Side;
  scorerId: string;
  scorerName: string;
  assistName: string | null;
  minute: string;
  ownGoal: boolean;
  penalty: boolean;
}

export interface CardRecord {
  side: Side;
  playerId: string;
  playerName: string;
  color: 'yellow' | 'red';
  minute: string;
}

export interface MatchEvents {
  kick: { player: SimPlayer; kind: KickKind; power: number; speed: number };
  touch: { player: SimPlayer; strength: number };
  pass: { from: SimPlayer; to: SimPlayer | null; kind: KickKind };
  shot: { player: SimPlayer; kind: KickKind; xg: number };
  save: { keeper: SimPlayer; type: 'catch' | 'parry' | 'block' };
  goal: GoalRecord & { scorer: SimPlayer };
  whistle: { type: 'short' | 'long' | 'double' | 'triple' };
  out: { type: SetPieceType; team: SimTeam };
  foul: { by: SimPlayer; on: SimPlayer; penalty: boolean };
  card: { player: SimPlayer; color: 'yellow' | 'red' };
  offside: { player: SimPlayer };
  post: { speed: number; bar: boolean };
  net: { speed: number };
  bounce: { speed: number };
  tackle: { by: SimPlayer; on: SimPlayer | null; success: boolean; slide: boolean };
  phase: { phase: MatchPhase; prev: MatchPhase };
  setpiece: { type: SetPieceType; team: SimTeam };
  sub: { side: Side; out: SimPlayer; in: SimPlayer };
  injury: { player: SimPlayer };
  addedTime: { minutes: number; half: 1 | 2 };
  possession: { team: SimTeam | null };
  control: { player: SimPlayer };
  shootoutKick: { side: Side; scored: boolean; taker: SimPlayer };
  message: { text: string; tone: 'info' | 'warn' | 'good' };
}
