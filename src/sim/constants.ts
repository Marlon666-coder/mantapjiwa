/** Pitch dimensions in metres. The pitch is centred on the origin, length along X, width along Z. */
export const PITCH = {
  length: 105,
  width: 68,
  halfL: 52.5,
  halfW: 34,
  lineWidth: 0.12,
  goalHalfW: 3.66,
  goalHeight: 2.44,
  goalDepth: 2.0,
  postRadius: 0.06,
  boxDepth: 16.5,
  boxHalfW: 20.16,
  sixDepth: 5.5,
  sixHalfW: 9.16,
  penaltySpot: 11,
  centerRadius: 9.15,
  cornerRadius: 1,
  /** Advertising boards distance from the touch line / goal line. */
  boardSide: 5.2,
  boardEnd: 6.2,
} as const;

export const BALL_RADIUS = 0.11;
export const BALL_MASS = 0.43;

export const FIXED_DT = 1 / 60;

/** Collision group bits. */
export const CG = {
  GROUND: 0x0001,
  BALL: 0x0002,
  PLAYER: 0x0004,
  GOAL: 0x0008,
  NET: 0x0010,
  BOARD: 0x0020,
} as const;

export function groups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}
