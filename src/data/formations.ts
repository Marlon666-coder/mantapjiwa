import type { FormationId, Position } from './types';

/** Broad tactical role used by the AI. */
export type RoleGroup = 'GK' | 'CB' | 'FB' | 'DM' | 'CM' | 'AM' | 'WM' | 'W' | 'ST';

export interface FormationSlot {
  /** Label shown in team management. */
  label: string;
  position: Position;
  role: RoleGroup;
  /** Depth from own goal line (0) to opponent goal line (1) in a neutral mid block. */
  x: number;
  /** Lateral position, -1 = team's left touchline, +1 = team's right touchline. */
  z: number;
}

export interface FormationDef {
  id: FormationId;
  name: string;
  slots: FormationSlot[];
}

const gk: FormationSlot = { label: 'GK', position: 'GK', role: 'GK', x: 0.025, z: 0 };

function back4(): FormationSlot[] {
  return [
    { label: 'LB', position: 'LB', role: 'FB', x: 0.235, z: -0.74 },
    { label: 'LCB', position: 'CB', role: 'CB', x: 0.2, z: -0.26 },
    { label: 'RCB', position: 'CB', role: 'CB', x: 0.2, z: 0.26 },
    { label: 'RB', position: 'RB', role: 'FB', x: 0.235, z: 0.74 },
  ];
}

export const FORMATIONS: Record<FormationId, FormationDef> = {
  '4-4-2': {
    id: '4-4-2',
    name: '4-4-2 Flat',
    slots: [
      gk,
      ...back4(),
      { label: 'LM', position: 'LM', role: 'WM', x: 0.43, z: -0.72 },
      { label: 'LCM', position: 'CM', role: 'CM', x: 0.39, z: -0.22 },
      { label: 'RCM', position: 'CM', role: 'CM', x: 0.39, z: 0.22 },
      { label: 'RM', position: 'RM', role: 'WM', x: 0.43, z: 0.72 },
      { label: 'LS', position: 'ST', role: 'ST', x: 0.6, z: -0.17 },
      { label: 'RS', position: 'ST', role: 'ST', x: 0.6, z: 0.17 },
    ],
  },
  '4-3-3': {
    id: '4-3-3',
    name: '4-3-3 Attack',
    slots: [
      gk,
      ...back4(),
      { label: 'LCM', position: 'CM', role: 'CM', x: 0.41, z: -0.34 },
      { label: 'CDM', position: 'CDM', role: 'DM', x: 0.33, z: 0 },
      { label: 'RCM', position: 'CM', role: 'CM', x: 0.41, z: 0.34 },
      { label: 'LW', position: 'LW', role: 'W', x: 0.6, z: -0.7 },
      { label: 'ST', position: 'ST', role: 'ST', x: 0.64, z: 0 },
      { label: 'RW', position: 'RW', role: 'W', x: 0.6, z: 0.7 },
    ],
  },
  '4-2-3-1': {
    id: '4-2-3-1',
    name: '4-2-3-1 Wide',
    slots: [
      gk,
      ...back4(),
      { label: 'LDM', position: 'CDM', role: 'DM', x: 0.33, z: -0.2 },
      { label: 'RDM', position: 'CDM', role: 'DM', x: 0.33, z: 0.2 },
      { label: 'LAM', position: 'LM', role: 'W', x: 0.52, z: -0.66 },
      { label: 'CAM', position: 'CAM', role: 'AM', x: 0.5, z: 0 },
      { label: 'RAM', position: 'RM', role: 'W', x: 0.52, z: 0.66 },
      { label: 'ST', position: 'ST', role: 'ST', x: 0.65, z: 0 },
    ],
  },
  '3-5-2': {
    id: '3-5-2',
    name: '3-5-2',
    slots: [
      gk,
      { label: 'LCB', position: 'CB', role: 'CB', x: 0.2, z: -0.42 },
      { label: 'CB', position: 'CB', role: 'CB', x: 0.18, z: 0 },
      { label: 'RCB', position: 'CB', role: 'CB', x: 0.2, z: 0.42 },
      { label: 'LWB', position: 'LWB', role: 'FB', x: 0.38, z: -0.82 },
      { label: 'LCM', position: 'CM', role: 'CM', x: 0.41, z: -0.3 },
      { label: 'CDM', position: 'CDM', role: 'DM', x: 0.33, z: 0 },
      { label: 'RCM', position: 'CM', role: 'CM', x: 0.41, z: 0.3 },
      { label: 'RWB', position: 'RWB', role: 'FB', x: 0.38, z: 0.82 },
      { label: 'LS', position: 'ST', role: 'ST', x: 0.61, z: -0.17 },
      { label: 'RS', position: 'ST', role: 'ST', x: 0.61, z: 0.17 },
    ],
  },
  '5-3-2': {
    id: '5-3-2',
    name: '5-3-2',
    slots: [
      gk,
      { label: 'LWB', position: 'LWB', role: 'FB', x: 0.26, z: -0.8 },
      { label: 'LCB', position: 'CB', role: 'CB', x: 0.19, z: -0.38 },
      { label: 'CB', position: 'CB', role: 'CB', x: 0.17, z: 0 },
      { label: 'RCB', position: 'CB', role: 'CB', x: 0.19, z: 0.38 },
      { label: 'RWB', position: 'RWB', role: 'FB', x: 0.26, z: 0.8 },
      { label: 'LCM', position: 'CM', role: 'CM', x: 0.4, z: -0.33 },
      { label: 'CM', position: 'CM', role: 'CM', x: 0.37, z: 0 },
      { label: 'RCM', position: 'CM', role: 'CM', x: 0.4, z: 0.33 },
      { label: 'LS', position: 'ST', role: 'ST', x: 0.6, z: -0.17 },
      { label: 'RS', position: 'ST', role: 'ST', x: 0.6, z: 0.17 },
    ],
  },
  '4-1-2-1-2': {
    id: '4-1-2-1-2',
    name: '4-1-2-1-2 Diamond',
    slots: [
      gk,
      ...back4(),
      { label: 'CDM', position: 'CDM', role: 'DM', x: 0.32, z: 0 },
      { label: 'LCM', position: 'CM', role: 'CM', x: 0.41, z: -0.4 },
      { label: 'RCM', position: 'CM', role: 'CM', x: 0.41, z: 0.4 },
      { label: 'CAM', position: 'CAM', role: 'AM', x: 0.5, z: 0 },
      { label: 'LS', position: 'ST', role: 'ST', x: 0.62, z: -0.17 },
      { label: 'RS', position: 'ST', role: 'ST', x: 0.62, z: 0.17 },
    ],
  },
  '3-4-3': {
    id: '3-4-3',
    name: '3-4-3',
    slots: [
      gk,
      { label: 'LCB', position: 'CB', role: 'CB', x: 0.2, z: -0.42 },
      { label: 'CB', position: 'CB', role: 'CB', x: 0.18, z: 0 },
      { label: 'RCB', position: 'CB', role: 'CB', x: 0.2, z: 0.42 },
      { label: 'LM', position: 'LM', role: 'WM', x: 0.41, z: -0.76 },
      { label: 'LCM', position: 'CM', role: 'CM', x: 0.38, z: -0.22 },
      { label: 'RCM', position: 'CM', role: 'CM', x: 0.38, z: 0.22 },
      { label: 'RM', position: 'RM', role: 'WM', x: 0.41, z: 0.76 },
      { label: 'LW', position: 'LW', role: 'W', x: 0.6, z: -0.62 },
      { label: 'ST', position: 'ST', role: 'ST', x: 0.64, z: 0 },
      { label: 'RW', position: 'RW', role: 'W', x: 0.6, z: 0.62 },
    ],
  },
};

export const FORMATION_IDS = Object.keys(FORMATIONS) as FormationId[];

/** How well a player position fits a slot position (1 = natural, lower = out of position). */
export function positionFit(player: Position, slot: Position): number {
  if (player === slot) return 1;
  const groups: Position[][] = [
    ['GK'],
    ['CB'],
    ['LB', 'LWB'],
    ['RB', 'RWB'],
    ['CDM', 'CM'],
    ['CM', 'CAM'],
    ['LM', 'LW'],
    ['RM', 'RW'],
    ['CAM', 'ST'],
    ['LW', 'ST'],
    ['RW', 'ST'],
    ['LB', 'RB', 'LWB', 'RWB'],
    ['LM', 'RM', 'LW', 'RW'],
    ['CB', 'CDM'],
  ];
  for (const g of groups) if (g.includes(player) && g.includes(slot)) return 0.92;
  if (player === 'GK' || slot === 'GK') return 0.3;
  return 0.78;
}
