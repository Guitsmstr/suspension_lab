import type { AidsSpec } from './cars';
import type { ParamValues } from './params';

/**
 * Driver aids for aid-equipped cars (E2-S2 design §5): ABS and hill-start
 * assist (T8); traction control and ESP join in T9.
 *
 * Owned by `Vehicle` and built on the cold path (`setCar`) only when
 * `CarSpec.aids !== null`; cars without aids never reach this code. All state
 * lives in preallocated scalars and `Float64Array`s, and every method writes
 * only into them (zero allocations, Layer A `REGIONS`). Evaluation order is
 * fixed (wheels 0..3), with no clock and no randomness, so it is deterministic.
 *
 * Hooks called from `Vehicle.step`:
 *   1. `preDrive` once per substep, after the drivetrain update (pedal edge,
 *      grade and commanded drive torque → hill-start state);
 *   2. `wheelBrake` per wheel, between the instantaneous slip and the brake
 *      integration (ABS pressure modulation plus hill-hold torque);
 *   3. `endStep` once per substep, before telemetry (activity timers).
 */

const GRAVITY = 9.81;
/** Pedal threshold [0..1] for the hill-start falling edge (design §5.5). */
const HSA_PEDAL = 0.1;
/** Below this speed [m/s] the car counts as stopped for the hill-start edge. */
const HSA_STOP_SPEED = 0.3;
/** Drive force fraction of the slope force that starts the release ramp. */
const HSA_RELEASE_FRACTION = 0.9;
/** Commanded downhill wheel torque [N·m] that drops the hold at once. */
const HSA_DOWNHILL_TORQUE = 1;
/** ABS counts as intervening while any wheel pressure is under this. */
const ABS_ACTIVE_PRESSURE = 0.999;

export class DriverAids {
  /** ABS brake-pressure factor per wheel, 1 = full driver pedal. */
  readonly absPressure = new Float64Array(4);
  /** Instantaneous slip ratio of each wheel from the latest substep. */
  readonly slipPrev = new Float64Array(4);
  /** Seconds since the aid last intervened (0 while active; Infinity = never). */
  absIdle = Infinity;
  tcsIdle = Infinity;
  espIdle = Infinity;
  hsaIdle = Infinity;
  /** Hill-hold time left [s]; 0 = not holding. */
  hsaTimer = 0;
  /** Release-ramp time left [s] once the hold is releasing early. */
  hsaRelease = 0;
  /** Brake pedal of the previous substep (falling-edge detector). */
  brakePrev = 0;

  /** Per-substep latches set by `preDrive` and read by `wheelBrake`. */
  private absOn = false;
  private hsaWheelTorque = 0;
  private absActive = false;

  constructor(
    private readonly spec: AidsSpec,
    private readonly mass: number,
    private readonly wheelRadius: number,
  ) {
    this.reset();
  }

  /** Clears the dynamic state (spawn, teleport, NaN safety net). No allocations. */
  reset(): void {
    for (let i = 0; i < 4; i++) {
      this.absPressure[i] = 1;
      this.slipPrev[i] = 0;
    }
    this.hsaTimer = 0;
    this.hsaRelease = 0;
    this.brakePrev = 0;
    this.hsaWheelTorque = 0;
    this.absActive = false;
    this.absOn = false;
    this.absIdle = Infinity;
    this.tcsIdle = Infinity;
    this.espIdle = Infinity;
    this.hsaIdle = Infinity;
  }

  /**
   * Once per substep, after the drivetrain update. `brake` is the raw pedal
   * (0..1), `speed` the chassis speed [m/s], `driveTorque` the signed
   * commanded wheel torque (negative in reverse), `sinPitch` the forward
   * axis' world-up component (positive = nose uphill).
   */
  preDrive(dt: number, P: ParamValues, brake: number, speed: number, driveTorque: number, sinPitch: number): void {
    this.absOn = P.aidAbs >= 0.5;
    this.absActive = false;

    // ---- Hill-start assist (design §5.5): always on for aid-equipped cars ----
    const hsa = this.spec.hsa;
    const cosPitch = Math.sqrt(Math.max(1e-9, 1 - sinPitch * sinPitch));
    const grade = sinPitch / cosPitch;
    const falling = this.brakePrev > HSA_PEDAL && brake <= HSA_PEDAL;
    this.brakePrev = brake;
    if (brake > HSA_PEDAL) {
      // The driver holds the car himself: any pending hold ends.
      this.hsaTimer = 0;
      this.hsaRelease = 0;
    } else if (falling && speed < HSA_STOP_SPEED && Math.abs(grade) > hsa.minGrade && hsa.holdTime > 0) {
      this.hsaTimer = hsa.holdTime;
      this.hsaRelease = 0;
    }

    let hold = 0;
    if (this.hsaTimer > 0) {
      // Drive torque projected uphill: > 0 pulls the car up the slope.
      const uphill = sinPitch >= 0 ? driveTorque : -driveTorque;
      if (uphill < -HSA_DOWNHILL_TORQUE) {
        // Drive commanded downhill: release at once.
        this.hsaTimer = 0;
        this.hsaRelease = 0;
      } else {
        const slopeForce = this.mass * GRAVITY * Math.abs(sinPitch);
        if (this.hsaRelease <= 0 && uphill / this.wheelRadius > HSA_RELEASE_FRACTION * slopeForce) {
          // Enough drive to climb: hand over with a linear ramp.
          this.hsaRelease = hsa.releaseTime > 0 ? hsa.releaseTime : dt;
        }
        const ramp = this.hsaRelease > 0 ? this.hsaRelease / (hsa.releaseTime > 0 ? hsa.releaseTime : dt) : 1;
        hold = 0.25 * hsa.holdTorque * ramp;
        this.hsaTimer -= dt;
        if (this.hsaRelease > 0) {
          this.hsaRelease -= dt;
          if (this.hsaRelease <= 0) this.hsaTimer = 0;
        }
        if (this.hsaTimer <= 0) {
          this.hsaTimer = 0;
          this.hsaRelease = 0;
        }
      }
    }
    this.hsaWheelTorque = hold;
    this.hsaIdle = hold > 0 ? 0 : this.hsaIdle + dt;
  }

  /**
   * Per wheel, before the brake integration. `pedalTorque` is the driver's
   * service-brake torque on this wheel (handbrake excluded: it stays
   * unmodulated), `kappa` the instantaneous slip ratio, `vLong` the wheel's
   * longitudinal ground speed [m/s]. Returns the brake torque to apply.
   *
   * ABS (design §5.2): per-wheel two-threshold hysteresis pressure modulator.
   * Braking slip beyond `lockSlip` dumps pressure at `releaseRate`; slip back
   * inside `reapplySlip` rebuilds it at `applyRate`; in between it holds.
   */
  wheelBrake(i: number, dt: number, pedalTorque: number, kappa: number, vLong: number): number {
    this.slipPrev[i] = kappa;
    const abs = this.spec.abs;
    let p = this.absPressure[i];
    if (!this.absOn || pedalTorque <= 0 || Math.abs(vLong) < abs.minSpeed) {
      p = 1;
    } else {
      // Braking slip is negative in the direction of travel.
      const slip = vLong >= 0 ? kappa : -kappa;
      if (slip < -abs.lockSlip) p = Math.max(0, p - abs.releaseRate * dt);
      else if (slip > -abs.reapplySlip) p = Math.min(1, p + abs.applyRate * dt);
      if (p < ABS_ACTIVE_PRESSURE) this.absActive = true;
    }
    this.absPressure[i] = p;
    return pedalTorque * p + this.hsaWheelTorque;
  }

  /** Once per substep, after the corner loop: advances the activity timers. */
  endStep(dt: number): void {
    this.absIdle = this.absActive ? 0 : this.absIdle + dt;
    this.tcsIdle += dt;
    this.espIdle += dt;
  }
}
