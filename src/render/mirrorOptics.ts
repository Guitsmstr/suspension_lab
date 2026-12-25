/**
 * What a mirror shows (E2-S21). The driver sees in it what an eye behind the
 * glass would see through a window of the same shape: at the mirrored place of
 * his own eye for a flat mirror, closer for a convex one, which shows more.
 * Car frame: x to the left, y up, z ahead [m]. No allocations after construction.
 */
import * as THREE from 'three';

/** How one mirror is made and turned. */
export interface MirrorSetting {
  /** Mesh of its glass in the cabin. */
  readonly node: string;
  /** The point in the middle of the glass, seen from the driver's usual place. */
  readonly aim: readonly [number, number, number];
  /** Radius of its bulge [m]; Infinity for a flat one. */
  readonly radius: number;
}

/** Things this close to the glass belong to its own frame [m]. */
const CLEAR = 0.03;
const FAR = 12000;

export class MirrorOptics {
  readonly centre = new THREE.Vector3();
  /** Axes of the picture: to the right for the eye behind the glass, up, and back through the glass towards that eye. */
  readonly right = new THREE.Vector3();
  readonly up = new THREE.Vector3(0, 1, 0);
  readonly back = new THREE.Vector3();
  readonly width: number;
  readonly height: number;
  private readonly bulge: number;
  private readonly turn = new THREE.Quaternion();
  private readonly carTurn = new THREE.Quaternion();
  private readonly inverse = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly size = new THREE.Vector3();

  /** `outline`: points of the glass. It is turned so that the driver at `eye` sees `aim` in its middle. */
  constructor(outline: readonly THREE.Vector3[], eye: THREE.Vector3, { aim, radius }: Pick<MirrorSetting, 'aim' | 'radius'>) {
    const { centre, right, up, back } = this, box = new THREE.Box3().setFromPoints([...outline]);
    box.getCenter(centre);
    const normal = eye.clone().sub(centre).normalize().add(new THREE.Vector3(...aim).sub(centre).normalize()).normalize();
    back.copy(normal).negate();
    right.crossVectors(up, back).normalize();
    up.crossVectors(back, right);
    this.turn.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, back));
    this.bulge = 2 / radius;
    let w = 0, h = 0;
    for (const p of outline) {
      this.at.copy(p).sub(centre);
      w = Math.max(w, Math.abs(this.at.dot(right)));
      h = Math.max(h, Math.abs(this.at.dot(up)));
    }
    this.width = 2 * w;
    this.height = 2 * h;
  }

  /** A flat mirror: the one inside. */
  get flat(): boolean {
    return this.bulge === 0;
  }

  /** Place of a point of the glass in the picture, from its lower left corner. */
  place(p: THREE.Vector3, out: THREE.Vector2): THREE.Vector2 {
    this.at.copy(p).sub(this.centre);
    return out.set(this.at.dot(this.right) / this.width + 0.5, this.at.dot(this.up) / this.height + 0.5);
  }

  /** Moves `camera` to where the driver's eye, at `eye` in the world, appears behind the glass of a car placed by `car`. */
  aim(camera: THREE.PerspectiveCamera, eye: THREE.Vector3, car: THREE.Matrix4): void {
    const at = this.at.copy(eye).applyMatrix4(this.inverse.copy(car).invert()).sub(this.centre);
    const x = at.dot(this.right), y = at.dot(this.up), away = Math.max(0.05, -at.dot(this.back));
    const share = 1 / (1 + away * this.bulge), depth = away * share;
    camera.position.copy(this.centre).addScaledVector(this.right, x * share).addScaledVector(this.up, y * share).addScaledVector(this.back, depth).applyMatrix4(car);
    car.decompose(at, this.carTurn, this.size);
    camera.quaternion.multiplyQuaternions(this.carTurn, this.turn);
    camera.near = depth + CLEAR;
    camera.far = FAR;
    const k = camera.near / depth, left = -this.width / 2 - x * share, low = -this.height / 2 - y * share;
    camera.projectionMatrix.makePerspective(left * k, (left + this.width) * k, (low + this.height) * k, low * k, camera.near, FAR);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld();
  }
}
