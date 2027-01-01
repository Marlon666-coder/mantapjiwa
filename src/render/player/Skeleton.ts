import { Bone, Skeleton } from 'three';

export const BONE_NAMES = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'lClav',
  'lUpperArm',
  'lForeArm',
  'lHand',
  'rClav',
  'rUpperArm',
  'rForeArm',
  'rHand',
  'lThigh',
  'lShin',
  'lFoot',
  'lToe',
  'rThigh',
  'rShin',
  'rFoot',
  'rToe',
] as const;

export type BoneName = (typeof BONE_NAMES)[number];
export const NB = BONE_NAMES.length;

export const B = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i])) as Record<BoneName, number>;

/** Parent index per bone (-1 = root). */
export const PARENT: number[] = [
  -1, // hips
  B.hips, // spine
  B.spine, // chest
  B.chest, // neck
  B.neck, // head
  B.chest, // lClav
  B.lClav, // lUpperArm
  B.lUpperArm, // lForeArm
  B.lForeArm, // lHand
  B.chest, // rClav
  B.rClav, // rUpperArm
  B.rUpperArm, // rForeArm
  B.rForeArm, // rHand
  B.hips, // lThigh
  B.lThigh, // lShin
  B.lShin, // lFoot
  B.lFoot, // lToe
  B.hips, // rThigh
  B.rThigh, // rShin
  B.rShin, // rFoot
  B.rFoot, // rToe
];

/**
 * Bind pose offsets (relative to parent) for a 1.80 m reference body.
 * Character faces +Z, left side is +X.
 */
export const OFFSETS: [number, number, number][] = [
  [0, 0.97, 0], // hips
  [0, 0.11, 0], // spine
  [0, 0.17, 0], // chest (1.25)
  [0, 0.24, 0], // neck (1.49)
  [0, 0.09, 0], // head (1.58)
  [0.03, 0.19, 0], // lClav (1.44)
  [0.16, -0.01, 0], // lUpperArm (0.19, 1.43)
  [0, -0.285, 0], // lForeArm (elbow 1.145)
  [0, -0.255, 0], // lHand (wrist 0.89)
  [-0.03, 0.19, 0],
  [-0.16, -0.01, 0],
  [0, -0.285, 0],
  [0, -0.255, 0],
  [0.095, -0.05, 0], // lThigh (0.095, 0.92)
  [0, -0.44, 0], // lShin (knee 0.48)
  [0, -0.41, 0], // lFoot (ankle 0.07)
  [0, -0.03, 0.13], // lToe
  [-0.095, -0.05, 0],
  [0, -0.44, 0],
  [0, -0.41, 0],
  [0, -0.03, 0.13],
];

/** World-space bind positions of every bone. */
export const BIND_WORLD: [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  for (let i = 0; i < NB; i++) {
    const p = PARENT[i];
    const o = OFFSETS[i];
    if (p < 0) out.push([o[0], o[1], o[2]]);
    else out.push([out[p][0] + o[0], out[p][1] + o[1], out[p][2] + o[2]]);
  }
  return out;
})();

/** Mirror map: left <-> right bone indices. */
export const MIRROR: number[] = BONE_NAMES.map((n) => {
  if (n.startsWith('l') && n !== 'lClav' && !BONE_NAMES.includes(('r' + n.slice(1)) as BoneName)) return B[n];
  if (n.startsWith('l')) return B[('r' + n.slice(1)) as BoneName];
  if (n.startsWith('r')) return B[('l' + n.slice(1)) as BoneName];
  return B[n];
});

export function createSkeleton(): { bones: Bone[]; skeleton: Skeleton; root: Bone } {
  const bones: Bone[] = [];
  for (let i = 0; i < NB; i++) {
    const b = new Bone();
    b.name = BONE_NAMES[i];
    const o = OFFSETS[i];
    b.position.set(o[0], o[1], o[2]);
    bones.push(b);
    if (PARENT[i] >= 0) bones[PARENT[i]].add(b);
  }
  const skeleton = new Skeleton(bones);
  return { bones, skeleton, root: bones[0] };
}
