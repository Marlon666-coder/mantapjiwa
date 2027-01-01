import type * as RAPIER_NS from '@dimforge/rapier3d-compat';

export type Rapier = typeof RAPIER_NS;
export type RWorld = RAPIER_NS.World;
export type RRigidBody = RAPIER_NS.RigidBody;
export type RCollider = RAPIER_NS.Collider;

let rapierPromise: Promise<Rapier> | null = null;
let rapierInstance: Rapier | null = null;

/** Lazily loads and initialises the Rapier WASM module (inlined, so it works on GitHub Pages). */
export function loadRapier(): Promise<Rapier> {
  if (!rapierPromise) {
    rapierPromise = import('@dimforge/rapier3d-compat').then(async (mod) => {
      const R = ((mod as unknown as { default?: Rapier }).default ?? mod) as Rapier;
      await R.init();
      rapierInstance = R;
      return R;
    });
  }
  return rapierPromise;
}

export function getRapier(): Rapier {
  if (!rapierInstance) throw new Error('Rapier has not been initialised yet. Call loadRapier() first.');
  return rapierInstance;
}
