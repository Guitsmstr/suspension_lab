import { LEGACY_ENGINE, LEGACY_GEARBOX, type EngineSpec, type GearboxSpec } from './cars';

/**
 * Tren motriz: curva de par motor, caja de cambios automática de 6 marchas,
 * diferencial con bloqueo limitado y reparto de par entre ejes.
 */
export interface DrivetrainConfig {
  frontTorqueShare: number; // 0 = tracción trasera, 1 = delantera
  powerScale: number; // multiplicador de par
  /** Marcha atrás: par negativo con la desmultiplicación de reversa. */
  reverse?: boolean;
  /** Brake pedal 0..1; only read by `EngineSpec.declutchOnBrake` (legacy ignores it). */
  brake?: number;
  /**
   * Sine of the road grade along the direction of travel (> 0 uphill); only
   * read by the load-aware upshift gate (`GearboxSpec.loadAwareUpshift`).
   */
  sinGrade?: number;
  /**
   * The 4L idle governor may run (E2-S8 design §4.5): the car's transfer
   * enables it in low range. Only read when `EngineSpec.idleGovernor` is set.
   */
  idleGovernor?: boolean;
  /** Rolling speed of the driven wheels without slip [rad/s]; absent = no wheelspin check. */
  groundOmega?: number;
}

/** Time constant [s] of the driven-wheel acceleration filter (cruise upshift). */
const ACCEL_FILTER_TAU = 1;
/** Extra predicted-rpm margin [rpm] the cruise upshift demands over a normal upshift. */
const CRUISE_UPSHIFT_MARGIN = 500;
/** Time constant [s] of the road-load estimate filter (load-aware upshift gate). */
const LOAD_FILTER_TAU = 1;
/** Low range needs far less clutch slip to move off. */
const LOW_RANGE_LAUNCH = 0.35;
/** Tyre slip counted as real road speed when choosing a gear (drive slip ≈ 10 %). */
const GROUND_SLIP = 1.1;
const GRAVITY = 9.81;
/** Wheel radius used by a bare `new Drivetrain()`; only the cruise upshift reads it. */
const DEFAULT_WHEEL_RADIUS = 0.33;

/** Capacity of the preallocated torque-curve buffers (longest curve in `CARS`). */
const MAX_CURVE_POINTS = 16;

export interface WheelTorques {
  /** Par de freno total disponible [N·m] (el vehículo lo reparte por eje). */
  rpm: number;
  gearIndex: number;
  /** Par de tracción total en las ruedas [N·m], repartido por el vehículo. */
  driveTorque: number;
  /** Par de freno motor [N·m] (negativo). */
  engineBrakeTorque: number;
  /**
   * Engine + flywheel inertia reflected to the driven axle pair [kg·m²]:
   * `inertia·(ratio·finalDrive)²`. 0 for legacy data, while the clutch is open
   * (cut phase) or while declutched on the brake.
   */
  reflectedInertia: number;
  /** Shift torque multiplier currently applied, 0..1 (1 = no cut). */
  driveCut: number;
  /** Positive crank torque as a fraction of the full-load torque at this rpm, 0..1. */
  engineLoad: number;
}

export class Drivetrain {
  gearIndex = 0;
  rpm: number;
  /**
   * Test-only gear hold (R12): when ≥ 0 the auto-shift is bypassed and the
   * forward gear is pinned to this index (clamped to the box). Survives
   * `reset()`; production code never sets it.
   */
  holdGear = -1;
  /** Engine speed while the launch clutch slips [rpm]. */
  private clutchRpm = 0;
  private clutchSlipping = false;
  private shiftCooldown = 0;
  private shiftCut = 0;
  /** Direction of the previous update (reverse-change cut detection). */
  private prevReverse = false;
  /** Previous driven-wheel speed [rad/s] and filtered wheel acceleration [m/s²]. */
  private prevDrivenOmega = 0;
  private accelFilt = 0;
  /**
   * Load-aware upshift gate state: filtered road load [N] at the driven
   * wheels (`F_wheel − m_eff·a`), and the previous step's wheel force [N] and
   * effective mass [kg] that the estimate is built from.
   */
  private loadFilt = 0;
  private prevWheelForce = 0;
  private prevMassEff = 0;

  // Cold-path copies of the active car data (written only by `configure`).
  private engine: EngineSpec = LEGACY_ENGINE;
  private gearbox: GearboxSpec = LEGACY_GEARBOX;
  private readonly curveRpm = new Float64Array(MAX_CURVE_POINTS);
  private readonly curveNm = new Float64Array(MAX_CURVE_POINTS);
  private curveLen = 0;
  private readonly ratios = new Float64Array(MAX_CURVE_POINTS);
  private gearCount = 0;
  private reverseRatio = 0;
  private finalDrive = 0;
  private efficiency = 0;
  private speedLimit = Infinity;
  /** Idle-governor data (E2-S8 design §4.5); null = no governor (legacy, bit-exact). */
  private governor: EngineSpec['idleGovernor'] = null;
  /**
   * Drive-intent latch of the idle governor: set by the throttle, cleared by
   * the brake, by reverse and when the governor is disabled (leaving 4L).
   */
  driveIntent = false;
  private idleRpm = 0;
  private limiterRpm = 0;
  private overrevRpm = 0;
  private engineBrakePerKrpm = 0;
  private engineInertia = 0;
  private declutchOnBrake = false;
  /** Shift map endpoints: [throttle 0, throttle 1 − throttle 0]. */
  private shiftUpRpm = 0;
  private shiftUpSpan = 0;
  private shiftDownRpm = 0;
  private shiftDownSpan = 0;
  private hysteresisRpm = 0;
  private cruiseUpshiftAccel = 0;
  private loadAwareUpshift = false;
  /** Vehicle mass [kg] for the road-load estimate (0 for a bare `new Drivetrain()`). */
  private mass = 0;
  private wheelRadius = DEFAULT_WHEEL_RADIUS;
  private cooldown = 0;
  /**
   * Corte de par al cambiar de marcha: una caja real interrumpe el par
   * durante el cambio (caída de encendido / desembrague). Sin esto los
   * cambios son instantáneos y perfectos, más propios de un arcade.
   */
  private cutTime = 0;
  /** Par residual durante el corte (legacy 12 %: el motor no se apaga del todo). */
  private cutResidual = 0;
  /** Linear torque restore after the residual phase [s] (legacy 0: no ramp). */
  private cutRamp = 0;
  private reverseCut = false;

  constructor(
    engine: EngineSpec = LEGACY_ENGINE,
    gearbox: GearboxSpec = LEGACY_GEARBOX,
    wheelRadius = DEFAULT_WHEEL_RADIUS,
    mass = 0,
  ) {
    this.configure(engine, gearbox, wheelRadius, mass);
    this.rpm = this.idleRpm;
  }

  /** Cold path (`Vehicle.setCar`): copies engine/gearbox data into preallocated fields. */
  configure(engine: EngineSpec, gearbox: GearboxSpec, wheelRadius = DEFAULT_WHEEL_RADIUS, mass = 0): void {
    const curve = engine.torqueCurve;
    if (curve.length < 1 || curve.length > MAX_CURVE_POINTS) {
      throw new Error(`Drivetrain: torque curve needs 1..${MAX_CURVE_POINTS} points (got ${curve.length})`);
    }
    if (gearbox.ratios.length < 1 || gearbox.ratios.length > MAX_CURVE_POINTS) {
      throw new Error(`Drivetrain: gearbox needs 1..${MAX_CURVE_POINTS} ratios (got ${gearbox.ratios.length})`);
    }
    this.engine = engine;
    this.gearbox = gearbox;
    for (let i = 0; i < curve.length; i++) {
      this.curveRpm[i] = curve[i][0];
      this.curveNm[i] = curve[i][1];
    }
    this.curveLen = curve.length;
    for (let i = 0; i < gearbox.ratios.length; i++) this.ratios[i] = gearbox.ratios[i];
    this.gearCount = gearbox.ratios.length;
    this.reverseRatio = gearbox.reverseRatio;
    this.finalDrive = gearbox.finalDrive;
    this.efficiency = gearbox.efficiency;
    this.speedLimit = gearbox.speedLimit ?? Infinity;
    this.idleRpm = engine.idleRpm;
    this.limiterRpm = engine.limiterRpm;
    this.overrevRpm = engine.overrevRpm;
    this.engineBrakePerKrpm = engine.engineBrakePerKrpm;
    this.engineInertia = engine.inertia;
    this.declutchOnBrake = engine.declutchOnBrake;
    this.governor = engine.idleGovernor;
    this.driveIntent = false;
    this.shiftUpRpm = gearbox.shiftUpRpm[0];
    this.shiftUpSpan = gearbox.shiftUpRpm[1] - gearbox.shiftUpRpm[0];
    this.shiftDownRpm = gearbox.shiftDownRpm[0];
    this.shiftDownSpan = gearbox.shiftDownRpm[1] - gearbox.shiftDownRpm[0];
    this.hysteresisRpm = gearbox.hysteresisRpm;
    this.cruiseUpshiftAccel = gearbox.cruiseUpshiftAccel;
    this.loadAwareUpshift = gearbox.loadAwareUpshift;
    this.mass = mass;
    this.wheelRadius = wheelRadius;
    this.cooldown = gearbox.cooldown;
    this.cutTime = gearbox.cutTime;
    this.cutResidual = gearbox.cutResidual;
    this.cutRamp = gearbox.cutRamp;
    this.reverseCut = gearbox.reverseCut;
    if (this.gearIndex >= this.gearCount) this.gearIndex = this.gearCount - 1;
  }

  /**
   * Cold path (transfer-case event, E2-S8 design §4.2): the stored effective
   * final drive becomes `gearbox.finalDrive · ratio` and the efficiency
   * `gearbox.efficiency · efficiency`. Cars without a transfer case never call
   * it; `configure` restores the plain gearbox values.
   */
  setTransfer(ratio: number, efficiency: number): void {
    this.finalDrive = this.gearbox.finalDrive * ratio;
    this.efficiency = this.gearbox.efficiency * efficiency;
  }

  /** Effective final drive (`finalDrive` × the transfer ratio when one is engaged). */
  get effectiveFinalDrive(): number {
    return this.finalDrive;
  }

  /** Active engine data (reference stored by `configure`). */
  get engineSpec(): EngineSpec {
    return this.engine;
  }

  /** Active gearbox data (reference stored by `configure`). */
  get gearboxSpec(): GearboxSpec {
    return this.gearbox;
  }

  /** Curva de par [N·m] en función del régimen [rpm], interpolada linealmente. */
  private curveTorque(rpm: number): number {
    const rs = this.curveRpm;
    const ts = this.curveNm;
    const n = this.curveLen;
    if (rpm <= rs[0]) return ts[0];
    for (let i = 1; i < n; i++) {
      const r1 = rs[i];
      const t1 = ts[i];
      const r0 = rs[i - 1];
      const t0 = ts[i - 1];
      if (rpm <= r1) return t0 + ((rpm - r0) / (r1 - r0)) * (t1 - t0);
    }
    return ts[n - 1];
  }

  reset(): void {
    this.gearIndex = 0;
    this.rpm = this.clutchRpm = this.idleRpm;
    this.clutchSlipping = false;
    this.shiftCooldown = 0;
    this.shiftCut = 0;
    this.prevReverse = false;
    this.prevDrivenOmega = 0;
    this.accelFilt = 0;
    this.loadFilt = 0;
    this.prevWheelForce = 0;
    this.prevMassEff = 0;
    this.driveIntent = false;
  }

  /**
   * Shift torque multiplier for the current `shiftCut` (design §3.3): the
   * residual while the clutch is open, then a linear restore over `cutRamp`.
   * Legacy (`cutRamp` 0) always takes the residual branch, as before.
   */
  private cutFactor(): number {
    const sc = this.shiftCut;
    if (sc <= 0) return 1;
    if (sc > this.cutRamp) return this.cutResidual;
    return this.cutResidual + (1 - this.cutResidual) * (1 - sc / this.cutRamp);
  }

  /** Launch clutch: engine speed for `throttle` when the wheels alone would give `coupled` rpm. */
  private launchClutch(dt: number, throttle: number, coupled: number, lowRange: boolean): number {
    const launch = this.engine.launch;
    this.clutchSlipping = false;
    if (launch === null || throttle <= 0.05) return (this.clutchRpm = coupled);
    // Low range is geared short enough to move off almost without slipping it.
    const target = this.idleRpm + (launch.rpm - this.idleRpm) * throttle * (lowRange ? LOW_RANGE_LAUNCH : 1);
    if (coupled >= target) return (this.clutchRpm = coupled);
    this.clutchRpm = Math.min(target, Math.max(this.clutchRpm, coupled) + launch.rise * dt);
    this.clutchSlipping = this.clutchRpm > coupled;
    return this.clutchRpm;
  }

  /**
   * @param dt
   * @param throttle 0..1
   * @param drivenOmega velocidad media de las ruedas motrices [rad/s]
   * @param cfg
   * @param out hot-path out-param: caller-owned storage, written in place
   */
  updateInto(
    dt: number,
    throttle: number,
    drivenOmega: number,
    cfg: DrivetrainConfig,
    out: WheelTorques,
  ): void {
    const reverse = cfg.reverse === true;
    // Change of direction (D ↔ R): only cuts when the gearbox asks for it.
    const dirChanged = reverse !== this.prevReverse;
    this.prevReverse = reverse;
    const throttleClamped = Math.max(0, Math.min(1, throttle));
    const brake = cfg.brake ?? 0;
    // Declutch on the brake: closed throttle + brake opens the clutch, so
    // neither the engine brake nor the engine inertia reach the wheels.
    const declutched = this.declutchOnBrake && brake > 0.3 && throttleClamped < 0.05;
    // Idle-governor drive-intent latch (E2-S8 design §4.5, R21).
    const gov = this.governor;
    if (gov !== null) {
      if (cfg.idleGovernor !== true || reverse || brake > 0.05) this.driveIntent = false;
      else if (throttleClamped > 0.05) this.driveIntent = true;
    }

    // Marcha atrás: sin cambios (fija) y par negativo. gearIndex = -1.
    if (reverse) {
      const wheelRpm = (Math.abs(drivenOmega) * 60) / (2 * Math.PI);
      const rawRpm = wheelRpm * this.reverseRatio * this.finalDrive;
      this.rpm = Math.max(this.idleRpm, Math.min(this.limiterRpm + this.overrevRpm, rawRpm));
      this.rpm = this.launchClutch(dt, throttleClamped, this.rpm, cfg.idleGovernor === true);
      this.gearIndex = -1;
      this.shiftCooldown = 0;
      if (this.reverseCut) {
        this.shiftCut = Math.max(0, this.shiftCut - dt);
        if (dirChanged) this.shiftCut = this.cutTime + this.cutRamp;
      } else {
        this.shiftCut = 0;
      }
      this.prevDrivenOmega = drivenOmega;
      this.accelFilt = 0;
      this.loadFilt = 0;
      this.prevWheelForce = 0;
      const k = this.cutFactor();
      let crankTorque = 0;
      let load = 0;
      if (throttleClamped > 0.02 && this.rpm < this.limiterRpm) {
        crankTorque = this.curveTorque(this.rpm) * throttleClamped * cfg.powerScale;
        load = throttleClamped;
        if (this.reverseCut && this.shiftCut > 0) {
          crankTorque *= k;
          load *= k;
        }
      }
      const driveTorque = -Math.max(0, crankTorque) * this.reverseRatio * this.finalDrive * this.efficiency;
      out.rpm = this.rpm;
      out.gearIndex = -1;
      out.driveTorque = driveTorque;
      out.engineBrakeTorque = 0;
      out.reflectedInertia = this.reflected(this.reverseRatio, declutched);
      out.driveCut = k;
      out.engineLoad = load;
      return;
    }

    // Al volver de marcha atrás el índice puede venir en -1: reengancha 1ª.
    if (this.gearIndex < 0) this.gearIndex = 0;
    const hold = this.holdGear;
    if (hold >= 0) this.gearIndex = hold < this.gearCount ? hold : this.gearCount - 1;
    const ratios = this.ratios;
    const gear = ratios[this.gearIndex];
    // Régimen a partir de las ruedas motrices
    const wheelRpm = (Math.abs(drivenOmega) * 60) / (2 * Math.PI);
    const rawRpm = wheelRpm * gear * this.finalDrive;
    this.rpm = Math.max(this.idleRpm, Math.min(this.limiterRpm + this.overrevRpm, rawRpm));

    // Driven-wheel acceleration [m/s²], first-order filtered (cruise upshift).
    if (dt > 0) {
      const accel = ((drivenOmega - this.prevDrivenOmega) / dt) * this.wheelRadius;
      this.accelFilt += (accel - this.accelFilt) * (dt / (ACCEL_FILTER_TAU + dt));
      if (this.loadAwareUpshift) {
        // Road load at the wheels = last step's engine force − m_eff·a
        // (grade, drag, rolling and brake drag together), filtered.
        const load = this.prevWheelForce - this.prevMassEff * accel;
        this.loadFilt += (load - this.loadFilt) * (dt / (LOAD_FILTER_TAU + dt));
      }
    }
    this.prevDrivenOmega = drivenOmega;

    // Auto-shift: throttle-scheduled map with a predicted-rpm guard (§3.2).
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    this.shiftCut = Math.max(0, this.shiftCut - dt);
    if (dirChanged && this.reverseCut) this.shiftCut = this.cutTime + this.cutRamp;
    if (hold < 0 && this.shiftCooldown <= 0) {
      const g = this.gearIndex;
      const top = this.gearCount - 1;
      const up = this.shiftUpRpm + this.shiftUpSpan * throttleClamped;
      const down = this.shiftDownRpm + this.shiftDownSpan * throttleClamped;
      const rpm = this.rpm;
      // Wheelspin is not road speed: hold the gear until the tyres hook up.
      const groundRpm = ((cfg.groundOmega ?? Infinity) * 60 * ratios[g] * this.finalDrive) / (2 * Math.PI);
      const nextRpm = g < top ? (Math.min(rpm, groundRpm * GROUND_SLIP) * ratios[g + 1]) / ratios[g] : 0;
      // Load-aware gate: with throttle applied, the next gear at this
      // throttle must still cover the road load, or the car would slow down
      // into the kickdown line and hunt (R6). Closed throttle: no demand.
      const canHold =
        !this.loadAwareUpshift ||
        g >= top ||
        throttleClamped <= 0.02 ||
        this.holdsInNextGear(nextRpm, ratios[g + 1], down + this.hysteresisRpm, throttleClamped, cfg);
      // Pinned near the limiter with the wheels spinning: a taller gear helps
      // once it can pull at road speed.
      const launch = this.engine.launch;
      const pinned = launch !== null && rpm > 0.97 * this.limiterRpm && nextRpm > launch.rpm;
      if (rpm > up && g < top && (pinned || nextRpm > down + this.hysteresisRpm) && canHold) {
        this.stepGear(1);
      } else if (
        this.cruiseUpshiftAccel > 0 &&
        g < top &&
        this.accelFilt < this.cruiseUpshiftAccel &&
        nextRpm > down + this.hysteresisRpm + CRUISE_UPSHIFT_MARGIN &&
        canHold
      ) {
        this.stepGear(1);
      } else if (rpm < down && g > 0 && (rpm * ratios[g - 1]) / ratios[g] < up - this.hysteresisRpm) {
        this.stepGear(-1);
      }
    }

    const gearNow = ratios[this.gearIndex];
    const coupled = Math.max(this.idleRpm, Math.min(this.limiterRpm + this.overrevRpm, wheelRpm * gearNow * this.finalDrive));
    this.rpm = this.launchClutch(dt, throttleClamped, coupled, cfg.idleGovernor === true);
    const k = this.cutFactor();

    // Crank torque: throttle × curve, or engine brake with the throttle
    // closed (or at the rev limiter). The closed-throttle engine drag is
    // per-car data (`engineBrakePerKrpm`).
    // Idle governor (R21): while latched in a forward gear, the throttle is
    // raised to hold the engine at idle (a manual car with the clutch out).
    const throttleEff =
      gov !== null && this.driveIntent ? this.governedThrottle(gov.maxThrottle, gov.gain, rawRpm, throttleClamped) : throttleClamped;
    const governed = throttleEff > throttleClamped;
    let crankTorque: number;
    let load = 0;
    if ((throttleEff > 0.02 || governed) && this.rpm < this.limiterRpm) {
      crankTorque = this.curveTorque(this.rpm) * throttleEff * cfg.powerScale;
      load = throttleEff;
      // Speed limiter: the torque fades out over the last metre per second.
      if (this.speedLimit !== Infinity) {
        const room = Math.max(0, Math.min(1, this.speedLimit - Math.abs(drivenOmega) * this.wheelRadius));
        crankTorque *= room;
        load *= room;
      }
      // Shift in progress: torque drops to the residual, then ramps back.
      if (this.shiftCut > 0) {
        crankTorque *= k;
        load *= k;
      }
    } else if (declutched) {
      crankTorque = 0;
    } else {
      crankTorque = -this.engineBrakePerKrpm * (this.rpm / 1000);
    }

    const driveTorque = Math.max(0, crankTorque) * gearNow * this.finalDrive * this.efficiency;
    const engineBrakeTorque = Math.min(0, crankTorque) * gearNow * this.finalDrive;

    out.rpm = this.rpm;
    out.gearIndex = this.gearIndex;
    out.driveTorque = driveTorque;
    out.engineBrakeTorque = engineBrakeTorque;
    out.reflectedInertia = this.reflected(gearNow, declutched);
    out.driveCut = k;
    out.engineLoad = load;
    if (this.loadAwareUpshift) {
      const r = this.wheelRadius;
      this.prevWheelForce = (driveTorque + engineBrakeTorque) / r;
      this.prevMassEff = this.mass + out.reflectedInertia / (r * r);
    }
  }

  /**
   * Load-aware upshift gate (R6): true if, at the current throttle, the next
   * gear either still covers the estimated road load at `nextRpm`, or the car
   * would settle (slow down to an equilibrium) above `floorRpm` — the kickdown
   * line plus hysteresis — instead of falling through it and hunting. The road
   * load is split into the grade term `m·g·sinGrade`, which stays as the car
   * slows, and the rest (drag, rolling), scaled with speed².
   */
  private holdsInNextGear(
    nextRpm: number,
    ratio: number,
    floorRpm: number,
    throttle: number,
    cfg: DrivetrainConfig,
  ): boolean {
    const load = this.loadFilt;
    if (this.nextGearForce(nextRpm, ratio, throttle, cfg.powerScale) >= load) return true;
    if (floorRpm >= nextRpm) return false;
    const grade = this.mass * GRAVITY * (cfg.sinGrade ?? 0);
    const s = floorRpm / nextRpm;
    return this.nextGearForce(floorRpm, ratio, throttle, cfg.powerScale) >= grade + (load - grade) * s * s;
  }

  /**
   * Wheel force [N] the engine would deliver in the next gear at `nextRpm`
   * and the current throttle (0 past the limiter, where the fuel is cut).
   */
  private nextGearForce(nextRpm: number, ratio: number, throttle: number, powerScale: number): number {
    if (nextRpm >= this.limiterRpm) return 0;
    const crank = this.curveTorque(nextRpm) * throttle * powerScale;
    return (crank * ratio * this.finalDrive * this.efficiency) / this.wheelRadius;
  }

  /**
   * Idle-governor law (E2-S8 design §4.5): `max(throttle, min(maxThrottle,
   * gain·max(0, idle − rpmRaw)/idle))`.
   */
  private governedThrottle(maxThrottle: number, gain: number, rawRpm: number, throttle: number): number {
    const thrGov = Math.min(maxThrottle, (gain * Math.max(0, this.idleRpm - rawRpm)) / this.idleRpm);
    return thrGov > throttle ? thrGov : throttle;
  }

  /** Steps the forward gear by `dir` and starts the cooldown and the torque cut. */
  private stepGear(dir: number): void {
    this.gearIndex += dir;
    this.shiftCooldown = this.cooldown;
    this.shiftCut = this.cutTime + this.cutRamp;
  }

  /**
   * Engine inertia reflected through `ratio·finalDrive` (§3.4). 0 for legacy
   * data (`inertia` 0), while the clutch is open (`shiftCut > cutRamp`) or
   * while declutched on the brake.
   */
  private reflected(ratio: number, declutched: boolean): number {
    if (this.engineInertia === 0 || declutched || this.clutchSlipping || this.shiftCut > this.cutRamp) return 0;
    const gr = ratio * this.finalDrive;
    return this.engineInertia * gr * gr;
  }

  /**
   * @param dt
   * @param throttle 0..1
   * @param drivenOmega velocidad media de las ruedas motrices [rad/s]
   */
  update(
    dt: number,
    throttle: number,
    drivenOmega: number,
    cfg: DrivetrainConfig,
  ): WheelTorques {
    const out: WheelTorques = {
      rpm: 0,
      gearIndex: 0,
      driveTorque: 0,
      engineBrakeTorque: 0,
      reflectedInertia: 0,
      driveCut: 1,
      engineLoad: 0,
    };
    this.updateInto(dt, throttle, drivenOmega, cfg, out);
    return out;
  }
}

/**
 * Diferencial: reparte el par del eje entre izquierda y derecha con un
 * factor de bloqueo proporcional a la diferencia de velocidad de giro.
 * Hot-path out-param: escribe en `out[iLeft]` / `out[iLeft + 1]` sin asignar.
 */
export function splitAxleTorqueInto(
  axleTorque: number,
  omegaLeft: number,
  omegaRight: number,
  // ArrayLike alone is read-only under strict TS (TS2542 on write), so the
  // mutable index intersection keeps the ArrayLike spelling while allowing
  // the in-place writes this hot-path API exists for.
  out: ArrayLike<number> & { [index: number]: number },
  iLeft: number,
  lockFactor = 0.35,
): void {
  const diff = omegaRight - omegaLeft;
  // Tope simétrico al signo del par (en marcha atrás el par es negativo).
  const maxShift = Math.abs(axleTorque) * 0.45;
  const shift = Math.max(-maxShift, Math.min(maxShift, diff * lockFactor * 45));
  out[iLeft] = axleTorque * 0.5 + shift;
  out[iLeft + 1] = axleTorque * 0.5 - shift;
}

/**
 * Diferencial: reparte el par del eje entre izquierda y derecha con un
 * factor de bloqueo proporcional a la diferencia de velocidad de giro.
 */
export function splitAxleTorque(
  axleTorque: number,
  omegaLeft: number,
  omegaRight: number,
  lockFactor = 0.35,
): [number, number] {
  const out: [number, number] = [0, 0];
  splitAxleTorqueInto(axleTorque, omegaLeft, omegaRight, out, 0, lockFactor);
  return out;
}
