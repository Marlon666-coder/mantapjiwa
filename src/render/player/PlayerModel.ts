import { Group, MeshStandardMaterial, SkinnedMesh, Sphere, Vector3, type Bone, type Skeleton, type Texture } from 'three';
import type { PlayerPose } from '../../sim/Replay';
import { Animator, applyPose, type AnimOptions } from './Animator';
import { paintPlayerTexture, regionRoughnessTexture, type PlayerPaint } from './KitTexture';
import { buildPlayerGeometry } from './PlayerGeometry';
import { B, createSkeleton } from './Skeleton';

export interface PlayerModelOptions {
  paint: Omit<PlayerPaint, 'size'>;
  hairStyle: number;
  heightM: number;
  detail: number;
  texSize: number;
  castShadow: boolean;
}

/** Skinned, procedurally animated footballer. */
export class PlayerModel {
  readonly group = new Group();
  readonly mesh: SkinnedMesh;
  readonly bones: Bone[];
  readonly animator = new Animator();
  private readonly skeleton: Skeleton;
  private readonly material: MeshStandardMaterial;
  private readonly texture: Texture;
  readonly scale: number;

  constructor(o: PlayerModelOptions) {
    const geo = buildPlayerGeometry(o.hairStyle, o.detail);
    const { bones, skeleton, root } = createSkeleton();
    this.bones = bones;
    this.skeleton = skeleton;
    this.texture = paintPlayerTexture({ ...o.paint, size: o.texSize });
    this.material = new MeshStandardMaterial({
      map: this.texture,
      roughnessMap: regionRoughnessTexture(),
      roughness: 1,
      metalness: 0,
    });
    const mesh = new SkinnedMesh(geo, this.material);
    mesh.add(root);
    mesh.bind(skeleton);
    mesh.castShadow = o.castShadow;
    mesh.receiveShadow = false;
    mesh.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 1.9);
    this.mesh = mesh;
    this.group.add(mesh);
    this.scale = o.heightM / 1.8;
    this.group.scale.setScalar(this.scale);
  }

  /** Update animation and transform from a (live or replay) pose. */
  update(pose: PlayerPose, dt: number, opts: AnimOptions): void {
    this.group.visible = pose.visible;
    if (!pose.visible) return;
    const p = this.animator.update(pose, dt, opts);
    applyPose(p, this.bones);
    this.group.position.set(pose.x, pose.y, pose.z);
    this.group.rotation.y = pose.heading;
  }

  /** World position of the hands (used to attach the ball while holding). */
  handWorld(out: Vector3): Vector3 {
    const l = this.bones[B.lHand];
    const r = this.bones[B.rHand];
    l.updateWorldMatrix(true, false);
    r.updateWorldMatrix(true, false);
    const a = new Vector3().setFromMatrixPosition(l.matrixWorld);
    const b = new Vector3().setFromMatrixPosition(r.matrixWorld);
    return out.copy(a).add(b).multiplyScalar(0.5);
  }

  headWorld(out: Vector3): Vector3 {
    const h = this.bones[B.head];
    h.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(h.matrixWorld);
  }

  dispose(): void {
    this.material.dispose();
    this.texture.dispose();
    this.skeleton.dispose();
    this.group.removeFromParent();
  }
}
