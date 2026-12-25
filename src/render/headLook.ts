/**
 * The driver's head turned with the mouse (E2-S20): looks out of every window
 * and comes back to the road by itself once the car moves. No allocations.
 */
import * as THREE from 'three';

const DEG = Math.PI / 180;
/** Radians per pixel at the widest lens, for a turn that follows the hand. */
const TURN = 0.0036;
const YAW_LIMIT = 150 * DEG;
const UP_LIMIT = 35 * DEG;
const DOWN_LIMIT = 50 * DEG;
/** The last part before a limit gives way less and less. */
const SOFT = 22 * DEG;
/** How fast the view reaches the hand, and how gently it returns [1/s]. */
const FOLLOW = 28;
const RETURN = 2.4;
/** Moving faster than this [m/s] with the mouse let go for so long [s], the driver looks ahead again. */
const RETURN_SPEED = 8 / 3.6;
const RETURN_AFTER = 2;
/** The eye sits this far ahead of the neck and above it [m]. */
const NECK = { ahead: 0.075, above: 0.05 };
/** Looking over the shoulder the body leans towards that window and past its pillar [m], between these angles. */
const LEAN = { aside: 0.12, ahead: 0.15 };
const LEAN_FROM = 60 * DEG;
const LEAN_FULL = 125 * DEG;
/** Looking aside ends the look into the bend and levels the gaze, which rests on the bonnet when driving. */
const AWAY = 25 * DEG;
/** Lens [deg of height] and what one pixel of the wheel changes. */
export const SEAT_FOV = 60;
const NARROW_FOV = 35;
const FOV_STEP = 0.03;

export class HeadLook {
  /** Turn from straight ahead: to the left and up [rad]. */
  yaw = 0;
  pitch = 0;
  fov = SEAT_FOV;
  /** Lens asked for with the mouse wheel. */
  lens = SEAT_FOV;
  /** Mouse button down on the view. */
  held = false;
  /** Way of the eye from its place in the seat, body frame [m]. */
  readonly shift = new THREE.Vector3();
  private toYaw = 0;
  private toPitch = 0;
  private idle = 0;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  /** Mouse moved by so many pixels with the button held: right looks right, up looks up. */
  drag(dx: number, dy: number): void {
    const turn = TURN * (this.fov / SEAT_FOV);
    this.idle = 0;
    this.toYaw = give(this.toYaw, -dx * turn, -YAW_LIMIT, YAW_LIMIT);
    this.toPitch = give(this.toPitch, -dy * turn, -DOWN_LIMIT, UP_LIMIT);
  }

  zoom(delta: number): void {
    this.lens = THREE.MathUtils.clamp(this.lens + delta * FOV_STEP, NARROW_FOV, SEAT_FOV);
  }

  /** Turns to a given direction, for the automatic checks. */
  aim(yaw: number, pitch: number): void {
    this.toYaw = yaw;
    this.toPitch = pitch;
    this.idle = 0;
  }

  /** Looks ahead again: at once after a cut, otherwise in one quick turn. */
  centre(cut = false): void {
    this.aim(0, 0);
    this.lens = SEAT_FOV;
    if (!cut) return;
    this.yaw = this.pitch = 0;
    this.fov = SEAT_FOV;
  }

  /** 1 looking along the road, 0 once the driver looks aside. */
  get ahead(): number {
    return 1 - THREE.MathUtils.smoothstep(Math.abs(this.yaw), 0, AWAY);
  }

  update(dt: number, speed: number): void {
    this.idle = this.held ? 0 : this.idle + dt;
    if (speed > RETURN_SPEED && this.idle > RETURN_AFTER) {
      // Starts slowly, so that the head does not jerk away from the view.
      const back = Math.exp(-RETURN * Math.min(1, this.idle - RETURN_AFTER) * dt);
      this.toYaw *= back;
      this.toPitch *= back;
    }
    const follow = 1 - Math.exp(-FOLLOW * dt);
    this.yaw += (this.toYaw - this.yaw) * follow;
    this.pitch += (this.toPitch - this.pitch) * follow;
    this.fov += (this.lens - this.fov) * (1 - Math.exp(-0.4 * FOLLOW * dt));

    this.euler.set(-this.pitch, this.yaw, 0);
    this.shift.set(0, NECK.above, NECK.ahead).applyEuler(this.euler);
    this.shift.y -= NECK.above;
    const lean = THREE.MathUtils.smoothstep(Math.abs(this.yaw), LEAN_FROM, LEAN_FULL);
    this.shift.x += Math.sign(this.yaw) * LEAN.aside * lean;
    this.shift.z += LEAN.ahead * lean - NECK.ahead;
  }
}

/** Turns `angle` by `by`; towards a limit it gives way less and less. */
function give(angle: number, by: number, low: number, high: number): number {
  const room = by > 0 ? high - angle : angle - low;
  return THREE.MathUtils.clamp(angle + by * Math.min(1, room / SOFT), low, high);
}
