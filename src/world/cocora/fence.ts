/** The trail's fences: posts that fall when the physics breaks them, and their slack wire. */
import * as THREE from 'three';
import type { Solid } from '../../vehicle/solidContacts';
import { breathe } from './air';
import type { FencePost } from './placement';

/** Heights of the three wires above the ground [m]. */
const WIRES = [0.42, 0.76, 1.06];
/** A fallen post rests almost flat [rad]. */
const FLAT = 1.45;

/** Wires between two posts, pieces of each, and ends of a piece. */
const STRAND = WIRES.length * 4 * 2;

export class FenceView {
  readonly posts: THREE.InstancedMesh;
  readonly wire: THREE.LineSegments;
  private list: readonly FencePost[] = [];
  private readonly angle: Float32Array;
  private readonly speed: Float32Array;
  /** Per wire vertex: the two posts, the share between them, ground height and height above it. */
  private readonly strands: Float32Array;
  private readonly origin = new THREE.Vector3();
  private readonly stamp = new THREE.Object3D();
  private readonly axis = new THREE.Vector3();
  private readonly lean = new THREE.Quaternion();
  private seen = 0;
  private falling = false;

  constructor(capacity: number, shadow: boolean) {
    this.posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.072, 0.105, 1, 5),
      breathe(new THREE.MeshStandardMaterial({ color: 0x6f5c4b, roughness: 1 })), capacity);
    this.posts.name = 'weathered-fence-posts';
    this.posts.castShadow = shadow;
    this.angle = new Float32Array(capacity);
    this.speed = new Float32Array(capacity);
    this.strands = new Float32Array(capacity * STRAND * 5);
    this.wire = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * STRAND * 3), 3)),
      new THREE.LineBasicMaterial({ color: 0x4a4a46 }));
    this.wire.name = 'fence-wire';
  }

  /** Puts up `list`, drawn around `origin`; those that `solids` says are broken lie on the ground. */
  show(list: readonly FencePost[], solids?: readonly Solid[], origin?: THREE.Vector3): void {
    const { posts, wire, strands, angle, speed } = this, position = wire.geometry.getAttribute('position') as THREE.BufferAttribute, tint = new THREE.Color();
    this.list = list;
    if (origin) this.origin.copy(origin);
    posts.position.copy(this.origin);
    wire.position.copy(this.origin);
    let v = 0;
    list.forEach((post, i) => {
      const s = solids?.[i];
      angle[i] = s?.broken ? FLAT : 0;
      speed[i] = 0;
      this.place(i, (s?.fallX ?? 0) * angle[i], (s?.fallZ ?? 0) * angle[i]);
      posts.setColorAt(i, tint.setScalar(post.shade));
      if (!post.joined) return;
      const last = list[i - 1];
      for (const up of WIRES) for (let k = 0; k < 4; k++) for (const t of [k / 4, (k + 1) / 4]) {
        const ground = last.y + (post.y - last.y) * t, above = up - 0.16 * t * (1 - t);
        position.setXYZ(v, last.x + (post.x - last.x) * t - this.origin.x, ground + above - this.origin.y, last.z + (post.z - last.z) * t - this.origin.z);
        strands.set([i - 1, i, t, ground, above], v++ * 5);
      }
    });
    posts.count = list.length;
    wire.geometry.setDrawRange(0, v);
    this.hang();
    this.posts.instanceMatrix.needsUpdate = true;
    if (posts.instanceColor) posts.instanceColor.needsUpdate = true;
    posts.boundingSphere = wire.geometry.boundingSphere = null;
  }

  /** Per frame: `solids` are the posts in placement order and `version` their store's change count. */
  update(dt: number, solids: readonly Solid[], version: number): void {
    if (version === this.seen && !this.falling) return;
    this.seen = version;
    this.falling = false;
    for (let i = 0; i < this.list.length; i++) {
      const s = solids[i];
      let angle = 0;
      if (s.broken) {
        // Tips like a rod about its foot.
        this.speed[i] += dt * 12 * Math.sin(this.angle[i] + 0.25);
        angle = Math.min(FLAT, this.angle[i] + this.speed[i] * dt);
        this.falling ||= angle < FLAT;
      } else this.speed[i] = 0;
      if (angle === this.angle[i]) continue;
      this.angle[i] = angle;
      this.place(i, s.fallX * angle, s.fallZ * angle);
    }
    this.posts.instanceMatrix.needsUpdate = true;
    this.hang();
  }

  /** Heights of the wires, which come down with their posts. */
  private hang(): void {
    const position = this.wire.geometry.getAttribute('position') as THREE.BufferAttribute;
    const d = this.strands;
    for (let v = 0, o = 0; v < this.wire.geometry.drawRange.count; v++, o += 5) {
      const a = Math.cos(this.angle[d[o]]), b = Math.cos(this.angle[d[o + 1]]);
      position.setY(v, d[o + 3] - this.origin.y + Math.max(0.05, d[o + 4] * (a + (b - a) * d[o + 2])));
    }
    position.needsUpdate = true;
  }

  /** Stands post `i` on its foot, tipped by the rotation vector (tipX, tipZ) towards that direction. */
  private place(i: number, tipX: number, tipZ: number): void {
    const post = this.list[i];
    const stamp = this.stamp;
    stamp.rotation.set(post.tiltX, post.yaw, post.tiltZ);
    const angle = Math.hypot(tipX, tipZ);
    this.axis.set(0, 1, 0);
    if (angle > 0) {
      this.lean.setFromAxisAngle(this.axis.set(tipZ / angle, 0, -tipX / angle), angle);
      stamp.quaternion.premultiply(this.lean);
      this.axis.set(0, 1, 0).applyQuaternion(this.lean);
    }
    stamp.position.set(post.x, post.y - 0.10, post.z).sub(this.origin).addScaledVector(this.axis, post.height / 2);
    stamp.scale.set(1, post.height, 1);
    stamp.updateMatrix();
    this.posts.setMatrixAt(i, stamp.matrix);
  }
}
