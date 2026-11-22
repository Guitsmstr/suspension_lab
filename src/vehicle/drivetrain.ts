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
}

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
}

export class Drivetrain {
  gearIndex = 0;
  rpm: number;
  private shiftCooldown = 0;
  private shiftCut = 0;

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
  private idleRpm = 0;
  private limiterRpm = 0;
  private overrevRpm = 0;
  private engineBrakePerKrpm = 0;
  private shiftUpRpm = 0;
  private shiftDownRpm = 0;
  private cooldown = 0;
  /**
   * Corte de par al cambiar de marcha: una caja real interrumpe el par
   * durante el cambio (caída de encendido / desembrague). Sin esto los
   * cambios son instantáneos y perfectos, más propios de un arcade.
   */
  private cutTime = 0;
  /** Par residual durante el corte (legacy 12 %: el motor no se apaga del todo). */
  private cutResidual = 0;

  constructor(engine: EngineSpec = LEGACY_ENGINE, gearbox: GearboxSpec = LEGACY_GEARBOX) {
    this.configure(engine, gearbox);
    this.rpm = this.idleRpm;
  }

  /** Cold path (`Vehicle.setCar`): copies engine/gearbox data into preallocated fields. */
  configure(engine: EngineSpec, gearbox: GearboxSpec): void {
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
    this.idleRpm = engine.idleRpm;
    this.limiterRpm = engine.limiterRpm;
    this.overrevRpm = engine.overrevRpm;
    this.engineBrakePerKrpm = engine.engineBrakePerKrpm;
    this.shiftUpRpm = gearbox.shiftUpRpm[0];
    this.shiftDownRpm = gearbox.shiftDownRpm[0];
    this.cooldown = gearbox.cooldown;
    this.cutTime = gearbox.cutTime;
    this.cutResidual = gearbox.cutResidual;
    if (this.gearIndex >= this.gearCount) this.gearIndex = this.gearCount - 1;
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
    this.rpm = this.idleRpm;
    this.shiftCooldown = 0;
    this.shiftCut = 0;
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
    // Marcha atrás: sin cambios (fija) y par negativo. gearIndex = -1.
    if (cfg.reverse) {
      const wheelRpm = (Math.abs(drivenOmega) * 60) / (2 * Math.PI);
      const rawRpm = wheelRpm * this.reverseRatio * this.finalDrive;
      this.rpm = Math.max(this.idleRpm, Math.min(this.limiterRpm + this.overrevRpm, rawRpm));
      this.gearIndex = -1;
      this.shiftCooldown = 0;
      this.shiftCut = 0;
      const throttleClamped = Math.max(0, Math.min(1, throttle));
      let crankTorque = 0;
      if (throttleClamped > 0.02 && this.rpm < this.limiterRpm) {
        crankTorque = this.curveTorque(this.rpm) * throttleClamped * cfg.powerScale;
      }
      const driveTorque = -Math.max(0, crankTorque) * this.reverseRatio * this.finalDrive * this.efficiency;
      out.rpm = this.rpm;
      out.gearIndex = -1;
      out.driveTorque = driveTorque;
      out.engineBrakeTorque = 0;
      return;
    }

    // Al volver de marcha atrás el índice puede venir en -1: reengancha 1ª.
    if (this.gearIndex < 0) this.gearIndex = 0;
    const ratios = this.ratios;
    const gear = ratios[this.gearIndex];
    // Régimen a partir de las ruedas motrices
    const wheelRpm = (Math.abs(drivenOmega) * 60) / (2 * Math.PI);
    const rawRpm = wheelRpm * gear * this.finalDrive;
    this.rpm = Math.max(this.idleRpm, Math.min(this.limiterRpm + this.overrevRpm, rawRpm));

    // Autocambio
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    this.shiftCut = Math.max(0, this.shiftCut - dt);
    if (this.shiftCooldown <= 0) {
      if (this.rpm > this.shiftUpRpm && this.gearIndex < this.gearCount - 1) {
        this.gearIndex++;
        this.shiftCooldown = this.cooldown;
        this.shiftCut = this.cutTime;
      } else if (this.rpm < this.shiftDownRpm && this.gearIndex > 0) {
        this.gearIndex--;
        this.shiftCooldown = this.cooldown;
        this.shiftCut = this.cutTime;
      }
    }

    const gearNow = ratios[this.gearIndex];
    const throttleClamped = Math.max(0, Math.min(1, throttle));

    // Par en el cigüeñal: acelerador * curva, o freno motor cuando no hay
    // aceleración (o al llegar al limitador de régimen). El arrastre del
    // motor reteniendo ronda −15/−20 N·m por cada 1000 rpm en un turismo.
    let crankTorque: number;
    if (throttleClamped > 0.02 && this.rpm < this.limiterRpm) {
      crankTorque = this.curveTorque(this.rpm) * throttleClamped * cfg.powerScale;
      // Cambio en curso: el par cae casi a cero durante el corte.
      if (this.shiftCut > 0) crankTorque *= this.cutResidual;
    } else {
      crankTorque = -this.engineBrakePerKrpm * (this.rpm / 1000);
    }

    const driveTorque = Math.max(0, crankTorque) * gearNow * this.finalDrive * this.efficiency;
    const engineBrakeTorque = Math.min(0, crankTorque) * gearNow * this.finalDrive;

    out.rpm = this.rpm;
    out.gearIndex = this.gearIndex;
    out.driveTorque = driveTorque;
    out.engineBrakeTorque = engineBrakeTorque;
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
    const out: WheelTorques = { rpm: 0, gearIndex: 0, driveTorque: 0, engineBrakeTorque: 0 };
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
