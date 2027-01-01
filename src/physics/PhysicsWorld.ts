import { CG, FIXED_DT, PITCH, groups } from '../sim/constants';
import type { Rapier, RCollider, RWorld } from './rapier';

export type StaticKind = 'ground' | 'post' | 'bar' | 'net' | 'board';

/**
 * Owns the Rapier world plus the static geometry of the pitch:
 * ground, goal frames (posts + crossbar), goal nets and advertising boards.
 */
export class PhysicsWorld {
  readonly world: RWorld;
  readonly eventQueue: InstanceType<Rapier['EventQueue']>;
  private readonly staticKinds = new Map<number, StaticKind>();

  constructor(readonly R: Rapier) {
    this.world = new R.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = FIXED_DT;
    this.eventQueue = new R.EventQueue(true);
    this.buildStatic();
  }

  kindOf(colliderHandle: number): StaticKind | undefined {
    return this.staticKinds.get(colliderHandle);
  }

  private addStatic(desc: InstanceType<Rapier['ColliderDesc']>, kind: StaticKind, membership: number): RCollider {
    desc.setCollisionGroups(groups(membership, CG.BALL));
    const c = this.world.createCollider(desc);
    this.staticKinds.set(c.handle, kind);
    return c;
  }

  private buildStatic(): void {
    const R = this.R;
    // Ground (large so balls that leave the pitch keep rolling naturally).
    this.addStatic(
      R.ColliderDesc.cuboid(120, 0.5, 90).setTranslation(0, -0.5, 0).setFriction(0.9).setRestitution(0.7),
      'ground',
      CG.GROUND,
    );

    const postR = PITCH.postRadius;
    const gw = PITCH.goalHalfW + postR;
    const gh = PITCH.goalHeight;
    const depth = PITCH.goalDepth;
    for (const side of [-1, 1]) {
      const x = side * PITCH.halfL;
      for (const zs of [-1, 1]) {
        this.addStatic(
          R.ColliderDesc.cylinder(gh / 2 + postR / 2, postR).setTranslation(x, gh / 2, zs * gw).setRestitution(0.92).setFriction(0.3),
          'post',
          CG.GOAL,
        );
      }
      // Crossbar: a cylinder along Z (rotate 90 degrees around X).
      const q = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };
      this.addStatic(
        R.ColliderDesc.cylinder(gw + postR, postR).setTranslation(x, gh + postR, 0).setRotation(q).setRestitution(0.92).setFriction(0.3),
        'bar',
        CG.GOAL,
      );
      // Nets: back, roof, sides. Low restitution and high friction so the net "catches" the ball.
      const backX = x + side * (depth + 0.03);
      this.addStatic(
        R.ColliderDesc.cuboid(0.03, gh / 2, gw).setTranslation(backX, gh / 2, 0).setRestitution(0.08).setFriction(1),
        'net',
        CG.NET,
      );
      this.addStatic(
        R.ColliderDesc.cuboid(depth / 2, 0.03, gw).setTranslation(x + side * (depth / 2 + 0.05), gh + 0.05, 0).setRestitution(0.08).setFriction(1),
        'net',
        CG.NET,
      );
      for (const zs of [-1, 1]) {
        this.addStatic(
          R.ColliderDesc.cuboid(depth / 2, gh / 2, 0.03)
            .setTranslation(x + side * (depth / 2 + 0.05), gh / 2, zs * (gw + 0.04))
            .setRestitution(0.08)
            .setFriction(1),
          'net',
          CG.NET,
        );
      }
    }

    // Advertising boards around the pitch.
    const bh = 0.5;
    const sideZ = PITCH.halfW + PITCH.boardSide;
    const endX = PITCH.halfL + PITCH.boardEnd;
    for (const s of [-1, 1]) {
      this.addStatic(
        R.ColliderDesc.cuboid(endX, bh, 0.1).setTranslation(0, bh, s * sideZ).setRestitution(0.6),
        'board',
        CG.BOARD,
      );
      this.addStatic(
        R.ColliderDesc.cuboid(0.1, bh, sideZ).setTranslation(s * endX, bh, 0).setRestitution(0.6),
        'board',
        CG.BOARD,
      );
    }
  }

  step(): void {
    this.world.step(this.eventQueue);
  }

  dispose(): void {
    this.eventQueue.free();
    this.world.free();
  }
}
