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

const GEARS = [3.55, 2.2, 1.6, 1.22, 1.0, 0.82];
/** Desmultiplicación de la marcha atrás (≈ 1ª, como en una caja real). */
const REVERSE_RATIO = 3.9;
const FINAL_DRIVE = 3.62;
const DRIVE_EFFICIENCY = 0.92;
const IDLE_RPM = 900;
const REDLINE_RPM = 6800;
const SHIFT_UP_RPM = 6250;
const SHIFT_DOWN_RPM = 2350;
const SHIFT_COOLDOWN = 0.45; // s
/**
 * Corte de par al cambiar de marcha [s]: una caja real interrumpe el par
 * durante el cambio (caída de encendido / desembrague). Sin esto los cambios
 * son instantáneos y perfectos, más propios de un arcade.
 */
const SHIFT_CUT_TIME = 0.15;
/** Par residual durante el corte (12 %: el motor no se apaga del todo). */
const SHIFT_CUT_RESIDUAL = 0.12;

/** Curva de par [N·m] en función del régimen [rpm], interpolada linealmente. */
const TORQUE_CURVE: Array<[number, number]> = [
  [700, 130],
  [1200, 215],
  [2000, 285],
  [3000, 322],
  [4300, 340],
  [5200, 328],
  [6000, 298],
  [6800, 252],
  [7400, 190],
];

function curveTorque(rpm: number): number {
  const pts = TORQUE_CURVE;
  if (rpm <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [r1, t1] = pts[i];
    const [r0, t0] = pts[i - 1];
    if (rpm <= r1) return t0 + ((rpm - r0) / (r1 - r0)) * (t1 - t0);
  }
  return pts[pts.length - 1][1];
}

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
  rpm = IDLE_RPM;
  private shiftCooldown = 0;
  private shiftCut = 0;

  reset(): void {
    this.gearIndex = 0;
    this.rpm = IDLE_RPM;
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
      const rawRpm = wheelRpm * REVERSE_RATIO * FINAL_DRIVE;
      this.rpm = Math.max(IDLE_RPM, Math.min(REDLINE_RPM + 250, rawRpm));
      this.gearIndex = -1;
      this.shiftCooldown = 0;
      this.shiftCut = 0;
      const throttleClamped = Math.max(0, Math.min(1, throttle));
      let crankTorque = 0;
      if (throttleClamped > 0.02 && this.rpm < REDLINE_RPM) {
        crankTorque = curveTorque(this.rpm) * throttleClamped * cfg.powerScale;
      }
      const driveTorque = -Math.max(0, crankTorque) * REVERSE_RATIO * FINAL_DRIVE * DRIVE_EFFICIENCY;
      out.rpm = this.rpm;
      out.gearIndex = -1;
      out.driveTorque = driveTorque;
      out.engineBrakeTorque = 0;
      return;
    }

    // Al volver de marcha atrás el índice puede venir en -1: reengancha 1ª.
    if (this.gearIndex < 0) this.gearIndex = 0;
    const gear = GEARS[this.gearIndex];
    // Régimen a partir de las ruedas motrices
    const wheelRpm = (Math.abs(drivenOmega) * 60) / (2 * Math.PI);
    const rawRpm = wheelRpm * gear * FINAL_DRIVE;
    this.rpm = Math.max(IDLE_RPM, Math.min(REDLINE_RPM + 250, rawRpm));

    // Autocambio
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    this.shiftCut = Math.max(0, this.shiftCut - dt);
    if (this.shiftCooldown <= 0) {
      if (this.rpm > SHIFT_UP_RPM && this.gearIndex < GEARS.length - 1) {
        this.gearIndex++;
        this.shiftCooldown = SHIFT_COOLDOWN;
        this.shiftCut = SHIFT_CUT_TIME;
      } else if (this.rpm < SHIFT_DOWN_RPM && this.gearIndex > 0) {
        this.gearIndex--;
        this.shiftCooldown = SHIFT_COOLDOWN;
        this.shiftCut = SHIFT_CUT_TIME;
      }
    }

    const gearNow = GEARS[this.gearIndex];
    const throttleClamped = Math.max(0, Math.min(1, throttle));

    // Par en el cigüeñal: acelerador * curva, o freno motor cuando no hay
    // aceleración (o al llegar al limitador de régimen). El arrastre del
    // motor reteniendo ronda −15/−20 N·m por cada 1000 rpm en un turismo.
    let crankTorque: number;
    if (throttleClamped > 0.02 && this.rpm < REDLINE_RPM) {
      crankTorque = curveTorque(this.rpm) * throttleClamped * cfg.powerScale;
      // Cambio en curso: el par cae casi a cero durante el corte.
      if (this.shiftCut > 0) crankTorque *= SHIFT_CUT_RESIDUAL;
    } else {
      crankTorque = -18 * (this.rpm / 1000);
    }

    const driveTorque = Math.max(0, crankTorque) * gearNow * FINAL_DRIVE * DRIVE_EFFICIENCY;
    const engineBrakeTorque = Math.min(0, crankTorque) * gearNow * FINAL_DRIVE;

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
