import type { AidsSpec, HdcSpec } from './cars';
import type { ParamValues } from './params';
import { ALPHA_PEAK } from './tire';

/**
 * Driver aids for aid-equipped cars (E2-S2 design §5): ABS, hill-start
 * assist, traction control and ESP.
 *
 * Owned by `Vehicle` and built on the cold path (`setCar`) only when
 * `CarSpec.aids !== null`; cars without aids never reach this code. All state
 * lives in preallocated scalars and `Float64Array`s, and every method writes
 * only into them (zero allocations, Layer A `REGIONS`). Evaluation order is
 * fixed (wheels 0..3), with no clock and no randomness, so it is deterministic.
 *
 * Hooks called from `Vehicle.step`:
 *   1. `preDrive` once per substep, after the drivetrain update: hill-start
 *      state, then TCS and ESP from the previous substep's wheel slips, the
 *      yaw rate and the body slip. Publishes `torqueFactor`, which the
 *      vehicle applies to the drive torque before the axle split;
 *   2. `wheelBrake` per wheel, between the instantaneous slip and the brake
 *      integration (ABS pressure modulation plus hill-hold, TCS and ESP
 *      brake torque);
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
/** TCS / ESP count as intervening while their torque factor is under this. */
const TORQUE_ACTIVE = 0.99;
/** TCS brake path starts this far above the engine-path slip threshold. */
const TCS_BRAKE_MARGIN = 0.03;
/** Driver pedal above which TCS stands down (the driver is braking). */
const TCS_BRAKE_PEDAL = 0.05;
/** ESP engine-torque reduction per unit of yaw error [1/(rad/s)]. */
const ESP_TORQUE_GAIN = 2;
/** ESP engine torque restore rate once the error clears [1/s]. */
const ESP_TORQUE_UP_RATE = 2.5;
/** Front-axle saturation gate for understeer braking (fraction of ALPHA_PEAK). */
const ESP_US_ALPHA_GATE = 0.8;
/** Below this |r_ref| [rad/s] ESP normalises to the actual rotation instead. */
const ESP_REF_MIN = 0.02;
/**
 * ESP arms only after all four tires have stayed loaded this long [s]: while
 * a wheel is in the air, and through the landing that follows, the yaw and
 * slip signals are not tire-driven and braking cannot correct them
 * (airborne / rough-road suppression).
 */
const ESP_SETTLE = 0.3;
/** Speed a braked free wheel may keep over its peer [rad/s] (≈ 0.4 km/h): the lock needs some slip to work on. */
const LOCK_SPEED = 0.3;
/** Share of the speed error the lock removes per substep; higher values ring (E2-S13 sweep). */
const LOCK_GAIN = 0.05;

/** Driver pedal (throttle or brake) above which HDC stands down (override, R44). */
const HDC_PEDAL = 0.05;

export class DriverAids {
  /** ABS brake-pressure factor per wheel, 1 = full driver pedal. */
  readonly absPressure = new Float64Array(4);
  /** Instantaneous slip ratio of each wheel from the latest substep. */
  readonly slipPrev = new Float64Array(4);
  /** Filtered slip angle [rad] of each wheel from the latest substep. */
  readonly alphaPrev = new Float64Array(4);
  /** Vertical tire load [N] of each wheel from the latest substep. */
  readonly loadPrev = new Float64Array(4);
  /** TCS brake torque per wheel [N·m] (driven wheels only). */
  readonly tcsBrake = new Float64Array(4);
  /** Built-up part of the brake-LSD torque per wheel [N·m]. */
  readonly tcsHold = new Float64Array(4);
  /** ESP brake torque per wheel [N·m]. */
  readonly espBrake = new Float64Array(4);
  /** Drive-torque factors [0..1] of TCS and ESP (1 = no reduction). */
  tcsTorque = 1;
  espTorque = 1;
  /** Drive-torque factor at which the tyres last let go (1 = unknown). */
  tcsGripTorque = 1;
  private tcsOver = false;
  /** min(tcsTorque, espTorque): applied to the drive torque by the vehicle. */
  torqueFactor = 1;
  /** Body slip angle |β| [rad] of the previous substep (growth detector). */
  betaPrev = 0;
  /** Seconds all four tires have been loaded without a break (ESP arming). */
  groundTime = 0;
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

  // ---- E2-S8 (design §6): transfer-aware aids and HDC; data-gated ----
  /** Transfer mode set by `Vehicle` on the cold path (0 = 2H, 1 = 4H, 2 = 4L). */
  transferMode = 0;
  /** ESP suspended in low range (`TransferSpec.espOffInLow`, cold). */
  espOffInLow = false;
  /** ESP suspended in mode 1 too (`TransferSpec.espOffLocked`, cold). */
  espOffLocked = false;
  /** TCS engine-torque cut allowed in low range (`TransferSpec.tcsTorqueCutInLow`, cold). */
  tcsTorqueCutInLow = true;
  /** ESP currently suspended by low range (drives the static "ESP OFF" flag, R46). */
  espSuspended = false;
  /** HDC brake demand, pedal-equivalent 0..brakeMax (0 = not engaged). */
  hdcPedal = 0;
  /** HDC integral term [pedal], clamped to ±iMax; reset when disengaged. */
  hdcInteg = 0;
  /** Seconds since HDC last intervened (0 while active; Infinity = never). */
  hdcIdle = Infinity;
  /** HDC per-wheel pressure factor when ABS is unavailable (slip cap). */
  readonly hdcPressure = new Float64Array(4);
  /** Hill-descent-control data of the car; null = none (every HDC branch skipped). */
  readonly hdcSpec: HdcSpec | null;
  private readonly brakeLsd: boolean;

  /** Per-substep latches set by `preDrive` and read by `wheelBrake`. */
  private absOn = false;
  private hsaWheelTorque = 0;
  private absActive = false;

  /** Side of each wheel: +1 on the left (body +X), −1 on the right. */
  private readonly side = new Float64Array(4);

  constructor(
    private readonly spec: AidsSpec,
    private readonly mass: number,
    private readonly wheelRadius: number,
    private readonly wheelbase: number,
    cornerX: readonly number[],
    private readonly wheelInertia = Infinity,
  ) {
    for (let i = 0; i < 4; i++) this.side[i] = cornerX[i] > 0 ? 1 : -1;
    this.hdcSpec = spec.hdc;
    this.brakeLsd = spec.tcs.brakeLsd === true;
    this.reset();
  }

  /** Clears the dynamic state (spawn, teleport, NaN safety net). No allocations. */
  reset(): void {
    for (let i = 0; i < 4; i++) {
      this.absPressure[i] = 1;
      this.slipPrev[i] = 0;
      this.alphaPrev[i] = 0;
      this.loadPrev[i] = 0;
      this.tcsBrake[i] = 0;
      this.tcsHold[i] = 0;
      this.espBrake[i] = 0;
      this.hdcPressure[i] = 1;
    }
    this.hdcPedal = 0;
    this.hdcInteg = 0;
    this.hdcIdle = Infinity;
    this.tcsTorque = this.tcsGripTorque = 1;
    this.tcsOver = false;
    this.espTorque = 1;
    this.torqueFactor = 1;
    this.betaPrev = 0;
    this.groundTime = 0;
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
   * axis' world-up component (positive = nose uphill), `fwdSpeed` the
   * signed forward speed [m/s], `sigma` the body slip angle [rad], `yawRate`
   * the body yaw rate [rad/s] (positive = turning left), `steerAngle` the
   * bicycle steer angle [rad] (positive = right), `muSurf` the mean surface
   * factor under the wheels, `frontShare` the front drive share. E2-S8:
   * `throttle` is the raw accelerator pedal and `sinPath` the sine of the
   * grade along the velocity (< 0 descending), read only by HDC.
   */
  preDrive(
    dt: number,
    P: ParamValues,
    brake: number,
    speed: number,
    driveTorque: number,
    sinPitch: number,
    fwdSpeed: number,
    sigma: number,
    yawRate: number,
    steerAngle: number,
    muSurf: number,
    frontShare: number,
    throttle: number,
    sinPath: number,
  ): void {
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

    // In reverse the raw brake pedal is the accelerator, not a TCS override.
    const serviceBrake = this.brakeLsd && driveTorque < 0 ? 0 : brake;
    this.tractionControl(dt, P, serviceBrake, driveTorque, fwdSpeed, frontShare, muSurf * P.tireMu);
    this.stability(dt, P, speed, fwdSpeed, sigma, yawRate, steerAngle, muSurf);
    if (this.hdcSpec !== null) this.descentControl(dt, P, this.hdcSpec, speed, throttle, brake, sinPath);
    this.torqueFactor = this.tcsTorque < this.espTorque ? this.tcsTorque : this.espTorque;
  }

  /**
   * TCS (design §5.3). Engine path: while the largest driven-wheel slip is
   * past `slip`, the torque factor falls at
   * `torqueDownRate·min(1, torqueGain·(κmax − slip))` per second; once it is
   * back under, it restores at `torqueUpRate`. Integrating rather than the
   * design's proportional target: a proportional law settles where the
   * excess pays for the torque cut, ≈ 0.16 on grass, past R24's 0.15. Brake path (limited-slip effect on
   * split μ): each driven wheel past `slip + 0.03` gets
   * `brakeGain·(κ − slip − 0.03)` N·m, capped at `brakeMax`. Off in
   * reverse for legacy TCS, while the driver brakes, and when `P.aidTcs` is 0.
   * Brake LSD uses directional drive slip in either gear direction and
   * requires excess slip over the peer on the same axle; its pressure
   * tracks the torque that keeps the free wheel turning with its peer. With `gripFloor` the engine cut stops
   * at a share of the estimated tyre grip (Σ load·μ·R), so a car never chokes.
   */
  private tractionControl(dt: number, P: ParamValues, brake: number, driveTorque: number, fwdSpeed: number, frontShare: number, mu: number): void {
    const tcs = this.spec.tcs;
    let active = false;
    const lsd = this.brakeLsd;
    if (P.aidTcs < 0.5 || (!lsd && (driveTorque < 0 || fwdSpeed < -0.5)) || brake > TCS_BRAKE_PEDAL) {
      this.tcsTorque = 1;
      for (let i = 0; i < 4; i++) this.tcsBrake[i] = this.tcsHold[i] = 0;
    } else {
      let kMax = 0;
      let grip = 0;
      // Explicit slip brake on a wheel that carries only its own inertia:
      // keep the per-step loop gain below 1 or it rings at crawl speed.
      const vRef = Math.max(Math.abs(fwdSpeed), 1.2);
      const gain = Math.min(tcs.brakeGain, (this.wheelInertia * vRef) / (dt * this.wheelRadius));
      const direction = driveTorque < 0 || (driveTorque === 0 && fwdSpeed < 0) ? -1 : 1;
      for (let i = 0; i < 4; i++) {
        const driven = i < 2 ? frontShare > 0.02 : frontShare < 0.98;
        const k = driven ? (lsd ? direction * this.slipPrev[i] : this.slipPrev[i]) : 0;
        // The brakes handle one spinning wheel per axle; only an axle that
        // spins on both sides asks for less engine.
        const common = lsd ? Math.min(k, direction * this.slipPrev[i ^ 1]) : k;
        if (common > kMax) kMax = common;
        const brakeSlip = lsd && driven ? k - Math.max(0, direction * this.slipPrev[i ^ 1]) : k;
        let b = driven ? gain * (brakeSlip - tcs.slip - TCS_BRAKE_MARGIN) : 0;
        if (b < 0) b = 0;
        if (driven && tcs.brakeRate !== undefined) {
          // Electronic diff lock: pressure tracks whatever torque keeps the
          // free wheel turning with its peer, and lets go once it grips.
          const excess = (brakeSlip * vRef) / this.wheelRadius - LOCK_SPEED;
          const want = (LOCK_GAIN * this.wheelInertia * excess) / dt;
          const most = tcs.brakeRate * dt;
          const hold = this.tcsHold[i] + (want > most ? most : want < -3 * most ? -3 * most : want);
          this.tcsHold[i] = hold < 0 ? 0 : hold > tcs.brakeMax ? tcs.brakeMax : hold;
          b += this.tcsHold[i];
        }
        if (b > tcs.brakeMax) b = tcs.brakeMax;
        this.tcsBrake[i] = b;
        if (b > 0) active = true;
        if (driven) grip += this.loadPrev[i] * mu * this.wheelRadius;
      }
      // Integrating torque path: pulls down while the slip is past the
      // threshold (rate grows with the excess, saturating at torqueDownRate),
      // restores slowly once it is back under it.
      const over = kMax - tcs.slip;
      // Never cut below what the tyres can still take.
      const floor = driveTorque === 0 ? 0 : Math.min(1, ((tcs.gripFloor ?? 0) * (1 - 0.5 * Math.min(1, Math.max(0, over))) * grip) / Math.abs(driveTorque));
      let tq = this.tcsTorque;
      if (over > 0 && !this.tcsOver) this.tcsGripTorque = tq;
      this.tcsOver = over > 0;
      if (over > 0) tq -= tcs.torqueDownRate * Math.min(1, tcs.torqueGain * over) * dt;
      else {
        // Back to just under the torque that broke traction, then feel for
        // more; low slip means grip to spare, so nothing holds the engine back.
        const feeling = tcs.gripFloor !== undefined && over > -0.5 * tcs.slip && tq > 0.85 * this.tcsGripTorque;
        tq += (feeling ? 0.12 : 1) * tcs.torqueUpRate * dt;
      }
      this.tcsTorque = tq < floor ? floor : tq > 1 ? 1 : tq;
      // Low range without the torque cut (E2-S8 §6.1): brake-only, keeps momentum.
      if (this.transferMode === 2 && !this.tcsTorqueCutInLow) this.tcsTorque = 1;
      if (this.tcsTorque < TORQUE_ACTIVE) active = true;
    }
    this.tcsIdle = active ? 0 : this.tcsIdle + dt;
  }

  /**
   * ESP (design §5.4). Yaw reference from the linear bicycle model with a
   * friction cap, `r_ref = −v·δ / (L + K_us·v²)` (left-positive yaw, δ
   * positive to the right), `|r_ref| ≤ muRef·muSurf·g / v`. Yaw rates are
   * normalised to the commanded turn direction (`rN`, positive towards the
   * turn); braking a wheel yaws the car towards that wheel's side.
   *   - Oversteer (`rN` past `|r_ref|` by `osThr + osThrRel·|r_ref|`, or
   *     |β| > betaMax and growing): brake the outer front wheel with
   *     `osGain·e`, capped at `osBrakeMax`.
   *   - Understeer (`rN` short of `|r_ref|` by `usThr + usThrRel·|r_ref|`)
   *     only while the front axle is saturated (|α_front| > 0.8·ALPHA_PEAK):
   *     brake the inner rear wheel with `usGain·e`, capped at `usBrakeMax`.
   *     Mild understeer below the gate is left alone (R20).
   * Either case also pulls the engine torque to `max(torqueFloor, 1 − 2e)`.
   * Off below `minSpeed`, in reverse, when `P.aidEsp` is 0, and until all
   * four tires have been loaded for `ESP_SETTLE` (airborne suppression).
   */
  private stability(
    dt: number,
    P: ParamValues,
    speed: number,
    fwdSpeed: number,
    sigma: number,
    yawRate: number,
    steerAngle: number,
    muSurf: number,
  ): void {
    const esp = this.spec.esp;
    // ESP suspended in low range (E2-S8 §6.2, R42): decays as when toggled off.
    const suspended = (this.transferMode === 2 && this.espOffInLow) || (this.transferMode === 1 && this.espOffLocked);
    this.espSuspended = suspended;
    const espOn = P.aidEsp >= 0.5 && !suspended;
    const beta = Math.abs(sigma);
    const growing = beta > this.betaPrev;
    this.betaPrev = beta;
    for (let i = 0; i < 4; i++) this.espBrake[i] = 0;
    const grounded = this.loadPrev[0] > 0 && this.loadPrev[1] > 0 && this.loadPrev[2] > 0 && this.loadPrev[3] > 0;
    this.groundTime = grounded ? this.groundTime + dt : 0;
    let e = 0;
    if (espOn && fwdSpeed > esp.minSpeed && this.groundTime >= ESP_SETTLE) {
      let rRef = (-speed * steerAngle) / (this.wheelbase + esp.understeerGradient * speed * speed);
      const rCap = (esp.muRef * muSurf * GRAVITY) / speed;
      if (rRef > rCap) rRef = rCap;
      else if (rRef < -rCap) rRef = -rCap;
      const rRefAbs = Math.abs(rRef);
      // Normalise to the commanded turn direction (the actual rotation's
      // when the reference is near zero): positive = towards the turn.
      const dir = rRefAbs > ESP_REF_MIN ? (rRef > 0 ? 1 : -1) : yawRate >= 0 ? 1 : -1;
      const rN = dir * yawRate;
      // Oversteer: rotating past the reference, towards the turn.
      let osErr = rN - rRefAbs - (esp.osThr + esp.osThrRel * rRefAbs);
      // Corrective side: away from the turn (the outer front).
      let osSide = -dir;
      if (growing && beta > esp.betaMax && beta - esp.betaMax > osErr && yawRate !== 0) {
        // Body slip running away: counter the rotation that feeds it.
        osErr = beta - esp.betaMax;
        osSide = yawRate > 0 ? -1 : 1;
      }
      if (osErr > 0) {
        e = osErr;
        let b = esp.osGain * e;
        if (b > esp.osBrakeMax) b = esp.osBrakeMax;
        for (let i = 0; i < 2; i++) if (this.side[i] === osSide) this.espBrake[i] = b;
      } else {
        // Understeer: rotating less than asked, only once the fronts saturate.
        const usErr = rRefAbs - rN - (esp.usThr + esp.usThrRel * rRefAbs);
        const alphaF = 0.5 * (Math.abs(this.alphaPrev[0]) + Math.abs(this.alphaPrev[1]));
        if (usErr > 0 && alphaF > ESP_US_ALPHA_GATE * ALPHA_PEAK) {
          e = usErr;
          let b = esp.usGain * e;
          if (b > esp.usBrakeMax) b = esp.usBrakeMax;
          // Inner rear: the side of the commanded turn.
          for (let i = 2; i < 4; i++) if (this.side[i] === dir) this.espBrake[i] = b;
        }
      }
    }
    if (!espOn) {
      // Switched off (or suspended in 4L): release the torque reduction at once, like ABS/TCS
      // (the brake request was already cleared above).
      this.espTorque = 1;
    } else if (e > 0) {
      const target = Math.max(esp.torqueFloor, 1 - ESP_TORQUE_GAIN * e);
      this.espTorque = target < this.espTorque ? target : Math.min(target, this.espTorque + ESP_TORQUE_UP_RATE * dt);
    } else {
      this.espTorque = Math.min(1, this.espTorque + ESP_TORQUE_UP_RATE * dt);
    }
    this.espIdle = e > 0 || this.espTorque < TORQUE_ACTIVE ? 0 : this.espIdle + dt;
  }

  /**
   * Hill descent control (E2-S8 design §6.3, R44). Engaged while armed, in 4H
   * or 4L, below `maxSpeed`, descending (`sinPath < −minSinGrade`) and with
   * neither pedal pressed; then `hdcPedal = clamp(kp·e + I, 0, brakeMax)`
   * with `e = |v| − target` and `I = ki·∫e` clamped to ±iMax (no
   * integration while the output is saturated in the error's direction).
   * Disengaged: pedal and integral reset (driver override is immediate).
   */
  private descentControl(
    dt: number,
    P: ParamValues,
    hdc: HdcSpec,
    speed: number,
    throttle: number,
    brake: number,
    sinPath: number,
  ): void {
    const mode = this.transferMode;
    const engaged =
      P.aidHdc >= 0.5 &&
      mode >= hdc.minMode &&
      speed < hdc.maxSpeed &&
      sinPath < -hdc.minSinGrade &&
      throttle < HDC_PEDAL &&
      brake < HDC_PEDAL;
    if (!engaged) {
      this.hdcPedal = 0;
      this.hdcInteg = 0;
      for (let i = 0; i < 4; i++) this.hdcPressure[i] = 1;
    } else {
      const e = speed - (mode === 2 ? hdc.targetLow : hdc.targetHigh);
      const pTerm = hdc.kp * e;
      const raw = pTerm + this.hdcInteg;
      // Anti-windup: freeze the integral while saturated in the error's direction.
      if (!((raw >= hdc.brakeMax && e > 0) || (raw <= 0 && e < 0))) {
        let integ = this.hdcInteg + hdc.ki * e * dt;
        if (integ > hdc.iMax) integ = hdc.iMax;
        else if (integ < -hdc.iMax) integ = -hdc.iMax;
        this.hdcInteg = integ;
      }
      const u = pTerm + this.hdcInteg;
      this.hdcPedal = u < 0 ? 0 : u > hdc.brakeMax ? hdc.brakeMax : u;
    }
    this.hdcIdle = this.hdcPedal > 0 ? 0 : this.hdcIdle + dt;
  }

  /**
   * Per wheel, before the brake integration. `pedalTorque` is the driver's
   * service-brake torque on this wheel (handbrake excluded: it stays
   * unmodulated), `hdcTorque` the separate HDC request, `hdcLimit` its one-step
   * torque ceiling without ABS, `kappa` the instantaneous slip ratio, and
   * `vLong` the wheel's longitudinal ground speed [m/s].
   *
   * ABS (design §5.2): per-wheel two-threshold hysteresis pressure modulator.
   * Braking slip beyond `lockSlip` dumps pressure at `releaseRate`; slip back
   * inside `reapplySlip` rebuilds it at `applyRate`; in between it holds.
   */
  wheelBrake(
    i: number, dt: number, pedalTorque: number, kappa: number, vLong: number, alpha: number, load: number,
    hdcTorque = 0, hdcLimit = Infinity,
  ): number {
    this.slipPrev[i] = kappa;
    this.alphaPrev[i] = alpha;
    this.loadPrev[i] = load;
    const abs = this.spec.abs;
    const absAvailable = this.absOn && Math.abs(vLong) >= abs.minSpeed;
    const hdc = this.hdcSpec;
    if (hdc !== null && hdcTorque > 0 && !absAvailable) {
      // HDC protects its own request even with ABS off or below its speed floor.
      const slip = vLong >= 0 ? kappa : -kappa;
      let h = this.hdcPressure[i];
      if (slip < -hdc.slipCap) h = Math.max(0, h - abs.releaseRate * dt);
      else if (slip > -0.5 * hdc.slipCap) h = Math.min(1, h + abs.applyRate * dt);
      this.hdcPressure[i] = h;
      hdcTorque = Math.min(hdcTorque * h, hdcLimit);
    }
    const serviceTorque = hdcTorque > pedalTorque ? hdcTorque : pedalTorque;
    let p = this.absPressure[i];
    if (!absAvailable || serviceTorque <= 0) {
      p = 1;
    } else {
      // Braking slip is negative in the direction of travel.
      const slip = vLong >= 0 ? kappa : -kappa;
      if (slip < -abs.lockSlip) p = Math.max(0, p - abs.releaseRate * dt);
      else if (slip > -abs.reapplySlip) p = Math.min(1, p + abs.applyRate * dt);
      if (p < ABS_ACTIVE_PRESSURE) this.absActive = true;
    }
    this.absPressure[i] = p;
    return serviceTorque * p + this.hsaWheelTorque + this.tcsBrake[i] + this.espBrake[i];
  }

  /** Once per substep, after the corner loop: advances the ABS timer (TCS and ESP advance in `preDrive`). */
  endStep(dt: number): void {
    this.absIdle = this.absActive ? 0 : this.absIdle + dt;
  }
}
