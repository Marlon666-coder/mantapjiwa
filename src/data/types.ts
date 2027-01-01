export type Position =
  | 'GK'
  | 'CB'
  | 'LB'
  | 'RB'
  | 'LWB'
  | 'RWB'
  | 'CDM'
  | 'CM'
  | 'CAM'
  | 'LM'
  | 'RM'
  | 'LW'
  | 'RW'
  | 'ST';

export const POSITIONS: Position[] = ['GK', 'CB', 'LB', 'RB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'LW', 'RW', 'ST'];

export type Foot = 'L' | 'R';

export interface PlayerAttributes {
  pac: number; // pace
  sho: number; // shooting
  pas: number; // passing
  dri: number; // dribbling
  def: number; // defending
  phy: number; // physical
  sta: number; // stamina
  gk: number; // goalkeeping (diving/handling/reflexes combined)
}

export const ATTRIBUTE_KEYS: (keyof PlayerAttributes)[] = ['pac', 'sho', 'pas', 'dri', 'def', 'phy', 'sta', 'gk'];

export const ATTRIBUTE_LABELS: Record<keyof PlayerAttributes, string> = {
  pac: 'Pace',
  sho: 'Shooting',
  pas: 'Passing',
  dri: 'Dribbling',
  def: 'Defending',
  phy: 'Physical',
  sta: 'Stamina',
  gk: 'Goalkeeping',
};

export interface PlayerAppearance {
  skin: number; // index into SKIN_TONES
  hairStyle: number; // index into HAIR_STYLES
  hairColor: number; // index into HAIR_COLORS
  beard: number; // 0 none, 1 stubble, 2 beard
}

export interface PlayerData {
  id: string;
  firstName: string;
  lastName: string;
  age: number;
  position: Position;
  number: number;
  height: number; // cm
  foot: Foot;
  attrs: PlayerAttributes;
  appearance: PlayerAppearance;
  potential: number;
}

export type KitPattern = 'plain' | 'stripes' | 'hoops' | 'sash' | 'halves' | 'pinstripes' | 'chevron' | 'gradient';

export const KIT_PATTERNS: KitPattern[] = ['plain', 'stripes', 'hoops', 'sash', 'halves', 'pinstripes', 'chevron', 'gradient'];

export interface Kit {
  primary: string;
  secondary: string;
  accent: string;
  pattern: KitPattern;
  shorts: string;
  socks: string;
  number: string;
}

export type CrestShape = 'shield' | 'round' | 'modern' | 'classic' | 'diamond' | 'hexagon';
export type CrestEmblem = 'star' | 'ball' | 'wing' | 'wave' | 'mountain' | 'bolt' | 'crown' | 'tower' | 'leaf' | 'sun' | 'anchor' | 'flame';

export interface CrestDef {
  shape: CrestShape;
  primary: string;
  secondary: string;
  accent: string;
  emblem: CrestEmblem;
  initials: string;
  stripes: boolean;
}

export type FormationId = '4-4-2' | '4-3-3' | '4-2-3-1' | '3-5-2' | '5-3-2' | '4-1-2-1-2' | '3-4-3';

export interface Tactics {
  pressing: 'low' | 'medium' | 'high';
  defensiveLine: 'deep' | 'normal' | 'high';
  width: 'narrow' | 'normal' | 'wide';
  tempo: 'slow' | 'normal' | 'fast';
  style: 'possession' | 'balanced' | 'direct' | 'counter';
}

export interface TeamData {
  id: string;
  name: string;
  shortName: string;
  city: string;
  nickname: string;
  crest: CrestDef;
  kits: { home: Kit; away: Kit; gk: Kit; gkAlt: Kit };
  squad: PlayerData[];
  formation: FormationId;
  /** 11 player ids ordered by formation slot. */
  lineup: string[];
  captainId: string;
  tactics: Tactics;
  stadiumId: string;
  tier: number; // 1 (elite) .. 4 (underdog)
}

export type Difficulty = 'beginner' | 'amateur' | 'professional' | 'worldclass' | 'legendary';

export const DIFFICULTIES: Difficulty[] = ['beginner', 'amateur', 'professional', 'worldclass', 'legendary'];

export type TimeOfDay = 'day' | 'sunset' | 'night';

export interface StadiumDef {
  id: string;
  name: string;
  city: string;
  capacity: number;
  description: string;
  tiers: 1 | 2;
  roof: 'full' | 'partial' | 'none';
  seatColors: string[];
  structureColor: string;
  roofColor: string;
  accentColor: string;
  defaultTime: TimeOfDay;
  standDepth: number; // scale of stand depth
  crowdDensity: number; // 0..1
  floodlights: 'towers' | 'roof';
}
