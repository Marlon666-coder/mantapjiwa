import { Vector3 } from 'three';
import type { SimPlayer } from '../sim/Player';

export type CarrierPlan = 'none' | 'dribble' | 'shield';
export type GKState = 'position' | 'react' | 'dive' | 'rush' | 'claim' | 'hold';

/** Per-player AI memory. */
export interface PlayerAIState {
  decide: number;
  plan: CarrierPlan;
  planTime: number;
  readonly dribbleTarget: Vector3;
  readonly support: Vector3;
  readonly runTarget: Vector3;
  runTime: number;
  readonly intercept: Vector3;
  tackleTimer: number;
  headerTimer: number;
  setPieceTimer: number;
  // Goalkeeper
  gkState: GKState;
  gkTimer: number;
  reactTimer: number;
  readonly gkTarget: Vector3;
  shotSeen: number;
  holdTimer: number;
  /** Last decision label for debugging / HUD. */
  last: string;
}

export function getAI(p: SimPlayer): PlayerAIState {
  const bag = p.ai as { s?: PlayerAIState };
  if (!bag.s) {
    bag.s = {
      decide: Math.random() * 0.3,
      plan: 'none',
      planTime: 0,
      dribbleTarget: new Vector3(),
      support: new Vector3(p.pos.x, 0, p.pos.z),
      runTarget: new Vector3(),
      runTime: 0,
      intercept: new Vector3(),
      tackleTimer: 0,
      headerTimer: 0,
      setPieceTimer: 0,
      gkState: 'position',
      gkTimer: 0,
      reactTimer: 0,
      gkTarget: new Vector3(),
      shotSeen: -1,
      holdTimer: 0,
      last: '',
    };
  }
  return bag.s;
}
