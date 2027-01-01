import type { Difficulty } from './types';

export interface DifficultyParams {
  label: string;
  /** Seconds between AI decisions for the ball carrier. */
  reaction: number;
  /** Randomness of decisions (softmax temperature). */
  decisionNoise: number;
  passError: number;
  shotError: number;
  /** Added to every AI player attribute. */
  attrBonus: number;
  pressIntensity: number;
  tackleSkill: number;
  /** 0..1 how well players anticipate passes (prediction vs chasing). */
  interceptSkill: number;
  gkReaction: number;
  gkReach: number;
  /** 0..1 how often the AI takes risks (through balls, dribbles, long shots). */
  ambition: number;
}

export const DIFFICULTY_PARAMS: Record<Difficulty, DifficultyParams> = {
  beginner: {
    label: 'Beginner',
    reaction: 0.6,
    decisionNoise: 0.55,
    passError: 1.7,
    shotError: 1.7,
    attrBonus: -14,
    pressIntensity: 0.3,
    tackleSkill: 0.55,
    interceptSkill: 0.25,
    gkReaction: 0.32,
    gkReach: 0.82,
    ambition: 0.25,
  },
  amateur: {
    label: 'Amateur',
    reaction: 0.45,
    decisionNoise: 0.38,
    passError: 1.35,
    shotError: 1.35,
    attrBonus: -7,
    pressIntensity: 0.48,
    tackleSkill: 0.78,
    interceptSkill: 0.45,
    gkReaction: 0.25,
    gkReach: 0.9,
    ambition: 0.4,
  },
  professional: {
    label: 'Professional',
    reaction: 0.32,
    decisionNoise: 0.24,
    passError: 1,
    shotError: 1,
    attrBonus: 0,
    pressIntensity: 0.64,
    tackleSkill: 1,
    interceptSkill: 0.68,
    gkReaction: 0.19,
    gkReach: 1,
    ambition: 0.55,
  },
  worldclass: {
    label: 'World Class',
    reaction: 0.23,
    decisionNoise: 0.14,
    passError: 0.82,
    shotError: 0.85,
    attrBonus: 4,
    pressIntensity: 0.8,
    tackleSkill: 1.12,
    interceptSkill: 0.86,
    gkReaction: 0.15,
    gkReach: 1.06,
    ambition: 0.68,
  },
  legendary: {
    label: 'Legendary',
    reaction: 0.16,
    decisionNoise: 0.07,
    passError: 0.68,
    shotError: 0.72,
    attrBonus: 8,
    pressIntensity: 0.92,
    tackleSkill: 1.25,
    interceptSkill: 1,
    gkReaction: 0.11,
    gkReach: 1.12,
    ambition: 0.8,
  },
};

/** AI used for the human team's teammates (kept constant so higher levels are about the opponent). */
export const TEAMMATE_PARAMS: DifficultyParams = { ...DIFFICULTY_PARAMS.professional, label: 'Teammate' };
