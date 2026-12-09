import { Vector3, type Quaternion } from 'three';

/** Chassis-only resistance. All work and caps are in velocity/impulse units. */
export class TrailResistance {
  private readonly force = new Vector3();
  private readonly torque = new Vector3();
  private readonly arm = new Vector3();
  private readonly pointVelocity = new Vector3();
  private readonly direction = new Vector3();
  private readonly moment = new Vector3();
  private readonly bodyMoment = new Vector3();

  clear(): void {
    this.force.set(0, 0, 0);
    this.torque.set(0, 0, 0);
  }

  addWheel(x: number, groundY: number, z: number, bottomY: number, heading: Vector3,
    load: number, rolling: number, waterDrag: number, immersion: number,
    position: Vector3, velocity: Vector3, omegaWorld: Vector3, up: Vector3, inverse: Quaternion,
    inverseMass: number, upCompliance: number, inertia: Vector3, dt: number): number {
    this.arm.set(x - position.x, groundY - position.y, z - position.z);
    this.pointVelocity.copy(omegaWorld).cross(this.arm).add(velocity);
    let v = this.pointVelocity.dot(heading);
    let speed = Math.abs(v);
    if (load > 0 && speed > 0) {
      this.direction.copy(heading).multiplyScalar(-Math.sign(v));
      this.addChannel(rolling * load, speed, up, inverse, inverseMass, upCompliance, inertia, dt);
    }
    this.arm.y = Math.max(groundY, bottomY) - position.y;
    this.pointVelocity.copy(omegaWorld).cross(this.arm).add(velocity);
    this.pointVelocity.y = 0;
    v = this.pointVelocity.lengthSq();
    speed = Math.sqrt(v);
    if (immersion > 0 && speed > 0) {
      this.direction.copy(this.pointVelocity).multiplyScalar(-1 / speed);
      this.addChannel(waterDrag * immersion * v, speed, up, inverse, inverseMass, upCompliance, inertia, dt);
    }
    return speed;
  }

  private addChannel(want: number, speed: number, up: Vector3, inverse: Quaternion,
    inverseMass: number, upCompliance: number, inertia: Vector3, dt: number): void {
    this.moment.copy(this.arm).cross(this.direction);
    this.bodyMoment.copy(this.moment).applyQuaternion(inverse);
    const a = this.direction.dot(up);
    const m = this.bodyMoment;
    const compliance = inverseMass + upCompliance * a * a + m.x * m.x / inertia.x
      + m.y * m.y / inertia.y + m.z * m.z / inertia.z;
    // Share the effective-mass impulse cap across up to eight channels.
    // Cauchy–Schwarz in the kinetic-energy metric bounds their combined work.
    const magnitude = Math.min(want, speed / (8 * compliance * dt));
    this.force.addScaledVector(this.direction, magnitude);
    this.torque.addScaledVector(this.moment, magnitude);
  }

  apply(force: Vector3, torque: Vector3, forceApp: Vector3, velocity: Vector3, up: Vector3,
    inverseMass: number, upCompliance: number, dt: number): void {
    const f = this.force;
    const upResponse = f.dot(up) * upCompliance;
    const dx = (f.x * inverseMass + up.x * upResponse) * dt;
    const dy = (f.y * inverseMass + up.y * upResponse) * dt;
    const dz = (f.z * inverseMass + up.z * upResponse) * dt;
    let scale = 1;
    if (dx * velocity.x < 0) scale = Math.min(scale, Math.abs(velocity.x / dx));
    if (dy * velocity.y < 0) scale = Math.min(scale, Math.abs(velocity.y / dy));
    if (dz * velocity.z < 0) scale = Math.min(scale, Math.abs(velocity.z / dz));
    force.addScaledVector(f, scale);
    forceApp.addScaledVector(f, scale);
    torque.addScaledVector(this.torque, scale);
  }
}
