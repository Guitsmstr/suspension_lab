/**
 * Modelo de vehículo multi-cuerpo en tiempo real.
 *
 * Grados de libertad:
 *   - Chasis rígido: 6 DOF (posición + cuaternión, velocidad lineal y angular).
 *   - Cada rueda: 1 DOF vertical (masa no suspendida, "wheel hop") + giro propio.
 *
 * Fuerzas modeladas:
 *   - Muelle + amortiguador con coeficientes distintos en compresión y rebote
 *   - Topes elásticos progresivos (bump/droop stops)
 *   - Barras estabilizadoras (fuerza proporcional a la diferencia de recorrido)
 *   - Neumático: Pacejka simplificado con slip ratio y slip angle combinados
 *   - Transferencia de carga a través del centro de rollo y geometría anti-dive/anti-squat
 *   - Tren motriz (par motor + caja + diferencial), frenos, aerodinámica
 *
 * Integración: semi-implícita de Euler con paso fijo (ver main.ts).
 */
import * as THREE from 'three';
import type { ParamStore } from './params';
import {
  CARS,
  LEGACY_BRAKES,
  LEGACY_DIFF,
  LEGACY_TIRE,
  chassisVectors,
  type CarId,
  type CameraFraming,
  type CarSpec,
  type RigidAxleSpec,
  type TransferSpec,
  type TravelSpec,
} from './cars';
import { DriverAids } from './aids';
import { Drivetrain, splitAxleTorqueInto, type DrivetrainConfig, type WheelTorques } from './drivetrain';
import { tireForces, type TireConfig, type TireForces } from './tire';
import {
  camberAt,
  damperForce,
  stopForceFor,
  wheelRateAt,
  type AxleKinematics,
} from './suspension';
import type { SurfaceInfo, SurfaceKind, TrailKind, TrailSurfaceInfo, TrailSurfaceQuery } from '../world/surface';
import { MAX_IMMERSION } from '../world/cocora/materials';
import { TrailResistance } from './trailResistance';
import { SolidContacts, type SolidField } from './solidContacts';

export interface TerrainSampler {
  heightAt(x: number, z: number): number;
  /** Normal del terreno. Opcional: si falta se usa (0, 1, 0). */
  normalAt?(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
  /** Factor de agarre de la superficie (1 = asfalto). Si falta se usa 1. */
  surfaceMuAt?(x: number, z: number): number;
  /** Nombre de la superficie bajo (x, z), para la telemetría. */
  surfaceKindAt?(x: number, z: number): string;
  /**
   * Unified surface answer (E3-S2): kind + grip factor from a single
   * evaluation into the caller-owned out param. Optional: when absent,
   * Vehicle.surfaceSlot falls back to composing surfaceMuAt + surfaceKindAt
   * (exact current behavior — ring samplers stay unmodified). Small-world
   * Terrain implements the unified path; memo ownership stays in Vehicle
   * (no slot forwarding through the sampler).
   */
  surfaceInfoAt?(x: number, z: number, out: SurfaceInfo): SurfaceInfo;
  /** Present only while the opt-in trail delegate is active. */
  trailSurfaceInfoAt?: TrailSurfaceQuery;
}

/** Obstáculo vertical (roca, tronco): colisionador cilíndrico. */
export interface Obstacle {
  x: number;
  z: number;
  radius: number;
  /** Altura absoluta del borde superior (mundo). */
  top: number;
}

/** Campo de obstáculos consultado por la física. */
export interface ObstacleSampler {
  /** Copia en `out` los obstáculos que pueden tocar un punto en (x, z). */
  near(x: number, z: number, out: Obstacle[]): number;
  /** Solids met by the car's whole outline (E2-S17); absent on the small tracks. */
  readonly solids?: SolidField;
}

// ---------- Constantes del vehículo ----------
// Valores del deportivo: se mantienen exportados por compatibilidad (tests,
// panel y visual los usan como referencia). El 4x4 vive en `cars.ts` y el
// Vehicle activo expone sus propias dimensiones (ver campos de instancia).
export const CAR_MASS = 1350; // kg
export const COM_HEIGHT = 0.52; // m sobre el suelo
export const WHEELBASE = 2.75; // m
export const TRACK = 1.62; // m
export const WHEEL_RADIUS = 0.34; // m
export const UNSPRUNG_FRONT = 42; // kg por rueda delantera
export const UNSPRUNG_REAR = 46; // kg por rueda trasera
const FRONT_LOAD_SHARE = 0.52; // reparto de peso estático al eje delantero
/** Masa suspendida: el chasis rígido NO incluye las masas no suspendidas. */
export const SPRUNG_MASS = CAR_MASS - 2 * UNSPRUNG_FRONT - 2 * UNSPRUNG_REAR;
/** Masa suspendida por esquina (para las métricas de puesta a punto). */
export const SPRUNG_MASS_FRONT = (SPRUNG_MASS * FRONT_LOAD_SHARE) / 2;
export const SPRUNG_MASS_REAR = (SPRUNG_MASS * (1 - FRONT_LOAD_SHARE)) / 2;
/** Distancia del centro de masas a cada eje (reparto de peso 52/48). */
export const FRONT_AXLE_Z = WHEELBASE * (1 - FRONT_LOAD_SHARE); // +1.32
export const REAR_AXLE_Z = -WHEELBASE * FRONT_LOAD_SHARE; // -1.43
const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;
/** Respaldo aerodinámico hasta que `setCar` publica el del coche activo. */
const DEFAULT_DRAG_AREA = 0.72; // Cd·A [m²]
const DEFAULT_LIFT_AREA = 0.55; // Cl·A [m²] como apoyo hacia abajo
const ROLLING_RESISTANCE = 0.014;
/** Por debajo de esta velocidad del punto de contacto la goma no patina:
 * la rueda queda ligada a la rodadura (fricción estática) [m/s]. */
const STATIC_LOCK_SPEED = 0.5;
/**
 * Piso de frecuencia [1/s] del filtro de deslizamiento (relajación del
 * neumático). El modelo de longitud de relajación (σ/v) tiende a τ→∞ al bajar
 * la velocidad: por debajo de ~10 m/s la κ instantánea (vRef clampeado a 1,2)
 * deja una constante de tiempo de ~0,3 ms frente al paso de 3,3 ms y el
 * integrador entra en ciclo límite (ringing de 120-150 Hz al rodar con freno
 * motor por debajo de 2 m/s). El piso deja la respuesta cuasi-estática
 * (τ ≈ 33 ms, imperceptible al volante) y amortigua el modo numérico.
 */
const SLIP_RATE_MIN = 30;
/** Velocidad máxima marcha atrás [m/s] (~30 km/h, como una reversa real). */
const MAX_REVERSE_SPEED = 8.5;
/**
 * Tope absoluto de demanda lateral que permite la asistencia de dirección [g].
 * NO es física: es la ayuda al conductor de teclado (equivalente al
 * "speed sensitivity" de Assetto Corsa / rFactor o a la desmultiplicación
 * variable de una dirección activa real). Un coche real admite el tope de
 * cremallera a cualquier velocidad y desliza si supera el agarre; aquí se
 * recorta al ángulo que demanda como máximo este G (modelo bicicleta:
 * δ = atan(a·L/v²)) para no pedir ~9 g en parking a 70 km/h. El tope
 * efectivo además se adapta al agarre estimado (ver `step`): en hierba cae
 * a ~0,9 g en vez de quedarse en 1,6 g. 1,6 g deja jugar al límite del
 * neumático (~1 g) sin demandas absurdas.
 */
const MAX_STEER_LAT_G = 1.6;
/** Por debajo de esta velocidad la dirección conserva todo el tope [m/s]. */
const STEER_FULL_LOCK_SPEED = 6;

// ---------- Contacto de la carrocería con el terreno ----------
/**
 * Puntos de la cara inferior de la carrocería, en el frame del cuerpo (y desde
 * el centro de masas). Reproducen la zona baja del visual: deflector, estribos,
 * difusor y esquinas de los paragolpes. Sin ellos el chasis atravesaría el
 * terreno en badenes y pendientes (el coche "se hunde").
 */
export const CHASSIS_CONTACTS: ReadonlyArray<THREE.Vector3> = [
  new THREE.Vector3(0, -0.415, 2.02),
  new THREE.Vector3(-0.62, -0.365, 1.96),
  new THREE.Vector3(0.62, -0.365, 1.96),
  new THREE.Vector3(-0.83, -0.385, 0.8),
  new THREE.Vector3(0.83, -0.385, 0.8),
  new THREE.Vector3(-0.83, -0.385, -0.4),
  new THREE.Vector3(0.83, -0.385, -0.4),
  new THREE.Vector3(0, -0.375, -2.02),
  new THREE.Vector3(-0.62, -0.365, -1.96),
  new THREE.Vector3(0.62, -0.365, -1.96),
];
const BODY_K = 1_800_000; // N/m — rigidez del contacto carrocería/terreno
const BODY_C = 26_000; // N·s/m — amortiguación (≈0,5 de la crítica)
const BODY_FMAX = 90_000; // N — techo de la fuerza normal
const BODY_MU = 0.4; // rozamiento del chasis al raspar
const BODY_CT = 5_000; // N·s/m — rozamiento viscoso tangencial
/**
 * Penetración que se tolera en la carrocería [m]; la que exceda de este valor se
 * corrige geométricamente tras la integración para que el contacto nunca se vea
 * como un hundimiento del coche en el terreno.
 */
const BODY_MAX_PEN = 0.02;

// ---------- Contacto con obstáculos (rocas, troncos) ----------
const OBST_K = 400_000; // N/m
const OBST_C = 10_000; // N·s/m
const OBST_FMAX = 80_000; // N
const OBST_MU = 0.5; // rozamiento contra rocas y troncos
const OBST_CT = 4_000; // N·s/m — rozamiento viscoso tangencial

// ---------- Neumático vertical ----------
/** Techo de la fuerza vertical del neumático (≈3,4× la carga estática por rueda). */
const MAX_TIRE_FZ = 45_000; // N
/** Penetración máxima que alimenta al muelle vertical (evita picos de fuerza). */
const MAX_TIRE_PEN = 0.35; // m
/**
 * Suelo blando: en tierra y hierba el neumático se hunde (la goma deja de
 * mandar y aparece la resistencia del suelo, Bekker/Wong). Se modela con más
 * resistencia a la rodadura y menos rigidez vertical (más deflexión = el
 * coche baja unos mm y cuesta moverlo). Referencias: rodadura en hierba
 * ≈0,03-0,05 frente a 0,014 en asfalto.
 */
const SOFT_ROLLING: Record<string, number> = { asphalt: 1, dirt: 2.0, grass: 3.2 };
const SOFT_VERTICAL: Record<string, number> = { asphalt: 1, dirt: 0.85, grass: 0.7 };

/** Memo slots: wheels 0-3, car center 4 (E3-S2 per-substep surface memo). */
const SURFACE_SLOT_COUNT = 5;

/** Per-substep surface memo entry: stamped with the substep that evaluated it. */
interface SurfaceMemoEntry {
  step: number;
  kind: SurfaceKind;
  mu: number;
  trail: TrailSurfaceInfo | null;
}

function makeTrailInfo(): TrailSurfaceInfo {
  return { kind: 'gravel', mu: 1, rolling: 0, waterDrag: 0, depth: 0, groundY: 0 };
}

export interface TrailWheelSample {
  kind: TrailKind | null;
  x: number;
  y: number;
  z: number;
  slipSpeed: number;
  speed: number;
  normalLoad: number;
  depth: number;
  immersion: number;
}

function makeTrailWheelSample(): TrailWheelSample {
  return { kind: null, x: 0, y: 0, z: 0, slipSpeed: 0, speed: 0, normalLoad: 0, depth: 0, immersion: 0 };
}

const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);
const RIGHT = new THREE.Vector3(1, 0, 0);

/** Transfer modes (E2-S8 design §4.2): 0 = 2H, 1 = 4H, 2 = 4L. */
export type TransferMode = 0 | 1 | 2;
/**
 * Outcome of `Vehicle.requestTransfer` (R15, R16). `unavailable`: the active
 * car has no transfer case (the request has no effect, R17).
 */
export type TransferResult = 'ok' | 'refused-speed-4wd' | 'refused-speed-low' | 'unavailable';

export interface CornerSpec {
  index: number;
  front: boolean;
  x: number;
  z: number;
  /** Altura del centro de la rueda relativa al CoM en la posición estática. */
  yStatic: number;
  /** Punto de anclaje superior del amortiguador, en el frame del cuerpo. */
  hardpoint: THREE.Vector3;
  unsprungMass: number;
  wheelInertia: number;
  /** Fuerza estática del muelle [N] (precarga). */
  staticLoad: number;
  kin: AxleKinematics;
  /** Travel limits and stops of this corner's axle (E2-S8 design §3.5). */
  travel: TravelSpec;
  /** Corner of a rigid axle (E2-S8 design §3.2): baked from `suspension.rigid`. */
  rigid: boolean;
}

export interface CornerState {
  /** Compresión relativa a la posición estática [m], positiva = comprimido. */
  s: number;
  sdot: number;
  sddot: number;
  wheelOmega: number;
  kappa: number;
  alpha: number;
  steer: number;
  camber: number;
  tireLoad: number;
  tireDeflection: number;
  contact: boolean;
  springForce: number;
  damperForce: number;
  arbForce: number;
}

/**
 * Estado de esquina interpolado para el render (solo lectura): la física corre
 * a paso fijo y el dibujo a dt de frame, así que el visual se interpola entre
 * el penúltimo y el último subpaso (ver `Vehicle.renderCorner`).
 */
export interface RenderCornerState {
  s: number;
  steer: number;
  camber: number;
  tireDeflection: number;
  wheelOmega: number;
}

export interface WheelTelemetry {
  travel: number; // mm, compresión relativa al estático
  travelVel: number; // m/s
  slipRatio: number;
  slipAngle: number; // grados
  tireLoad: number; // N
  steer: number; // grados
  camber: number; // grados
  contact: boolean;
}

export interface VehicleTelemetry {
  speed: number; // m/s
  speedKph: number;
  rpm: number;
  gear: number;
  gLat: number;
  gLong: number;
  roll: number; // grados
  pitch: number; // grados
  /** Superficie bajo el centro del coche ('asphalt' | 'dirt' | 'grass'). */
  surface: string;
  /** Shift torque multiplier currently applied, 0..1 (1 = no cut). */
  driveCut: number;
  /** Positive crank torque as a fraction of full-load torque, 0..1 (audio gain). */
  engineLoad: number;
  /**
   * Driver-aid activity: seconds since ABS / TCS / ESP / hill-start assist last
   * intervened (0 while active). Infinity when the aid never acted or the car
   * has no aids (`CarSpec.aids === null`).
   */
  aidAbs: number;
  aidTcs: number;
  aidEsp: number;
  aidHsa: number;
  /** Seconds since hill descent control last braked (0 while active; Infinity = never / no HDC). */
  hdcActive: number;
  /** ESP suspended by low range (static "ESP OFF" flag, E2-S8 R46). */
  espSuspended: boolean;
  /** Transfer mode (0 = 2H, 1 = 4H, 2 = 4L); 0 for cars without a transfer case. */
  transferMode: number;
  wheels: WheelTelemetry[];
}

interface Corner extends CornerSpec {
  vAttachPrev: THREE.Vector3;
}

function makeCornerState(): CornerState {
  return {
    s: 0,
    sdot: 0,
    sddot: 0,
    wheelOmega: 0,
    kappa: 0,
    alpha: 0,
    steer: 0,
    camber: 0,
    tireLoad: 0,
    tireDeflection: 0,
    contact: true,
    springForce: 0,
    damperForce: 0,
    arbForce: 0,
  };
}

/**
 * Builds the four suspension corner defs from CarSpec data (cold path only:
 * called from `setCar`, never from `step`). Hardpoint per design §2.1:
 * (±lateral / height / axleZ + axleOffset); `x = ±spec.track/2`;
 * `kin` by axle from `spec.suspension.kinematics` (front pair → `.front`,
 * rear pair → `.rear` — axle data, not car identity).
 */
export function buildCornerDefs(
  spec: CarSpec,
  frontAxleZ: number,
  rearAxleZ: number,
): CornerSpec[] {
  const sprungMass = spec.mass - 2 * spec.unsprungFront - 2 * spec.unsprungRear;
  const loadF = (sprungMass * GRAVITY * spec.frontShare) / 2;
  const loadR = (sprungMass * GRAVITY * (1 - spec.frontShare)) / 2;
  const yStatic = -spec.comHeight + spec.wheelRadius;
  const half = spec.track / 2;
  const f = spec.suspension.front;
  const r = spec.suspension.rear;
  const kinF = spec.suspension.kinematics.front;
  const kinR = spec.suspension.kinematics.rear;
  const travF = spec.suspension.travel.front;
  const travR = spec.suspension.travel.rear;
  const rigidF = spec.suspension.rigid.front !== null;
  const rigidR = spec.suspension.rigid.rear !== null;
  return [
    {
      index: 0,
      front: true,
      x: -half,
      z: frontAxleZ,
      yStatic,
      hardpoint: new THREE.Vector3(-f.lateral, f.height, frontAxleZ + f.axleOffset),
      unsprungMass: spec.unsprungFront,
      wheelInertia: spec.wheelInertiaFront,
      staticLoad: loadF,
      kin: kinF,
      travel: travF,
      rigid: rigidF,
    },
    {
      index: 1,
      front: true,
      x: half,
      z: frontAxleZ,
      yStatic,
      hardpoint: new THREE.Vector3(f.lateral, f.height, frontAxleZ + f.axleOffset),
      unsprungMass: spec.unsprungFront,
      wheelInertia: spec.wheelInertiaFront,
      staticLoad: loadF,
      kin: kinF,
      travel: travF,
      rigid: rigidF,
    },
    {
      index: 2,
      front: false,
      x: -half,
      z: rearAxleZ,
      yStatic,
      hardpoint: new THREE.Vector3(-r.lateral, r.height, rearAxleZ + r.axleOffset),
      unsprungMass: spec.unsprungRear,
      wheelInertia: spec.wheelInertiaRear,
      staticLoad: loadR,
      kin: kinR,
      travel: travR,
      rigid: rigidR,
    },
    {
      index: 3,
      front: false,
      x: half,
      z: rearAxleZ,
      yStatic,
      hardpoint: new THREE.Vector3(r.lateral, r.height, rearAxleZ + r.axleOffset),
      unsprungMass: spec.unsprungRear,
      wheelInertia: spec.wheelInertiaRear,
      staticLoad: loadR,
      kin: kinR,
      travel: travR,
      rigid: rigidR,
    },
  ];
}

export class Vehicle {
  readonly position = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  readonly velocity = new THREE.Vector3();
  /** Velocidad angular en el frame del cuerpo. */
  readonly omega = new THREE.Vector3();

  readonly corners: Corner[] = [];
  readonly cornerStates: CornerState[] = [];
  readonly telemetry: VehicleTelemetry;
  /** Veces que la red de seguridad ha reaparecido el coche (NaN o similar). */
  resetCount = 0;
  /** Marcha atrás engranada (selector en R). La pone/quita la lógica de pedales. */
  reversing = false;

  // --- estado previo para interpolar el render (paso fijo → dibujo a dt) ---
  private readonly prevPosition = new THREE.Vector3();
  private readonly prevQuaternion = new THREE.Quaternion();
  private readonly prevCorners: RenderCornerState[] = [0, 1, 2, 3].map(() => ({
    s: 0,
    steer: 0,
    camber: 0,
    tireDeflection: 0,
    wheelOmega: 0,
  }));

  private readonly drivetrain = new Drivetrain();
  /** Driver aids of the active car; null when `CarSpec.aids === null` (every hook skipped). */
  private aids: DriverAids | null = null;
  /** Config por rueda (sin asignaciones en el bucle): cada una lleva su μ de superficie. */
  private readonly cornerTireCfg: TireConfig[] = [0, 1, 2, 3].map(() => ({
    mu: 1.05,
    loadSens: 0.25,
    fzNominal: 4000,
    muLongScale: LEGACY_TIRE.muLongScale,
  }));
  private readonly tf: TireForces = { fx: 0, fy: 0 };
  private readonly inertia = new THREE.Vector3(2200, 2750, 620); // Ixx pitch, Iyy yaw, Izz roll
  private readonly spawn = new THREE.Vector3();
  private spawnYaw = 0;

  // --- dimensiones del coche activo (ver `cars.ts`) ---
  carId: CarId = 'sport';
  /** Puntos bajos de la carrocería activa (anti-hundimiento). */
  chassisContacts: THREE.Vector3[] = [];
  comHeight = COM_HEIGHT;
  wheelRadius = WHEEL_RADIUS;
  trackWidth = TRACK;
  wheelbase = WHEELBASE;
  frontAxleZ = WHEELBASE * (1 - 0.52);
  rearAxleZ = -WHEELBASE * 0.52;
  sprungMass = SPRUNG_MASS;
  sprungMassFront = SPRUNG_MASS_FRONT;
  sprungMassRear = SPRUNG_MASS_REAR;
  /** Aerodinámica del coche activo (ver `CarSpec.dragArea/liftArea`). */
  dragArea = DEFAULT_DRAG_AREA;
  private rollingDrag = 0;
  liftArea = DEFAULT_LIFT_AREA;
  /** Altura del ojo del conductor para la cámara del capó. */
  hoodY = 1.18;
  /** Camera framing of the active car; undefined = the rig's own. */
  framing: CameraFraming | undefined;
  /** Brake data of the active car (`CarSpec.brakes`), cached on the cold path. */
  private brakeMaxTorque = LEGACY_BRAKES.maxTorque;
  private brakeShareFront = LEGACY_BRAKES.shareFront;
  private brakeShareRear = LEGACY_BRAKES.shareRear;
  private handbrakeTorque = LEGACY_BRAKES.handbrakeTorque;
  /** Longitudinal friction scale of the active car (`CarSpec.tire`), mirrored into `cornerTireCfg`. */
  tireMuLongScale = LEGACY_TIRE.muLongScale;
  /** Axle differential lock factors (`CarSpec.differential`), baked on the cold path. */
  private diffFront = LEGACY_DIFF.front;
  private diffRear = LEGACY_DIFF.rear;
  /** `CarSpec.differential.kinematicOpen` (E2-S8 T13b, ADR D29), baked on the cold path. */
  private kinematicOpenDiff = LEGACY_DIFF.kinematicOpen;
  /** Kinematic open diff scratch: front / rear carrier speed [rad/s] at the start of the step. */
  private readonly carrierPre = new Float64Array(2);
  /**
   * Per-corner effective spin inertia of this step's semi-implicit update
   * [kg·m²]: `iw + dt·∂(Fx·R)/∂ω` (wheel inertia plus the tyre's implicit
   * stiffness). Written for every car, read only by the kinematic open diff.
   */
  private readonly spinInertiaEff = new Float64Array(4);
  /** Bit i set when corner i took the static-friction lock this step (read by the kinematic open diff only). */
  private staticLockMask = 0;
  /** A/T per-surface grip (`CarSpec.tire.surfaceGrip`): baked flag and factors. */
  private hasSurfaceGrip = false;
  private gripDirt = 1;
  private trailMudGrip = 1;
  private gripGrass = 1;
  /** `CarSpec.chassis.translationalMass === 'total'` (E2-S8 design §3.7). */
  private translationalTotal = false;
  /** Total and unsprung mass [kg] of the active car (translational split only). */
  private totalMass = CAR_MASS;
  private unsprungTotal = 2 * UNSPRUNG_FRONT + 2 * UNSPRUNG_REAR;
  /** Part-time transfer case of the active car (E2-S8 design §4.2); null = fixed `driveBias` split. */
  private transferSpec: TransferSpec | null = null;
  /** Engaged transfer mode (0 = 2H, 1 = 4H, 2 = 4L); 0 for cars without a transfer case. */
  transferMode: TransferMode = 0;
  /** Rigid-axle data per axle [front, rear] (E2-S8 design §3); null = independent corners. */
  private readonly rigidSpecs: Array<RigidAxleSpec | null> = [null, null];
  /** Baked: any axle of the active car is rigid. */
  private hasRigid = false;
  /** Axle state [z, ż, φ, φ̇] × [front, rear] (heave along body up, roll vs the body). */
  readonly axleState = new Float64Array(8);
  /** Pre-pass results per corner for the rigid branch of the corner loop. */
  private readonly rigidFTz = new Float64Array(4);
  private readonly rigidFSus = new Float64Array(4);
  private readonly rigidGroundY = new Float64Array(4);
  /** Housing contact normal force along body up, per axle (telemetry/tests). */
  readonly housingLoad = new Float64Array(2);
  /** Body roll over the ground normal (rigid-axle cars only), per step [rad]. */
  private groundRoll = 0;
  private readonly nGround = new THREE.Vector3(0, 1, 0);
  private readonly pHousing = new THREE.Vector3();
  private readonly vHousing = new THREE.Vector3();

  // --- acumuladores ---
  private readonly forceAccum = new THREE.Vector3();
  private readonly torqueAccum = new THREE.Vector3();
  private readonly forceApp = new THREE.Vector3(); // sin gravedad, para telemetría

  // --- temporales reutilizados (evitan asignaciones en el bucle de física) ---
  private readonly omegaWorld = new THREE.Vector3();
  private readonly upWorld = new THREE.Vector3();
  private readonly fwdWorld = new THREE.Vector3();
  private readonly pWheel = new THREE.Vector3();
  private readonly pAttach = new THREE.Vector3();
  private readonly pBody = new THREE.Vector3();
  private readonly vBody = new THREE.Vector3();
  private readonly nBody = new THREE.Vector3(0, 1, 0);
  private readonly vAttach = new THREE.Vector3();
  private readonly vWheel = new THREE.Vector3();
  private readonly fwdWheel = new THREE.Vector3();
  private readonly rightWheel = new THREE.Vector3();
  private readonly fLat = new THREE.Vector3();
  private readonly fLong = new THREE.Vector3();
  private readonly appPoint = new THREE.Vector3();
  private readonly armVec = new THREE.Vector3();
  private readonly fVec = new THREE.Vector3();
  private readonly tauBody = new THREE.Vector3();
  private readonly iOmega = new THREE.Vector3();
  private readonly gyro = new THREE.Vector3();
  private readonly dragVec = new THREE.Vector3();
  private readonly downVec = new THREE.Vector3();
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly qInv = new THREE.Quaternion();
  private readonly qDelta = new THREE.Quaternion();
  private readonly driveTorques: number[] = [0, 0, 0, 0];
  /** Par de freno motor por rueda [N·m, ≤0], repartido como el par motriz. */
  private readonly engineBrakeTorques: number[] = [0, 0, 0, 0];
  /** Resultado del tren motriz: única instancia propiedad del Vehicle (vía updateInto, sin asignar). */
  private readonly drivetrainState: WheelTorques = {
    rpm: 0,
    gearIndex: 0,
    driveTorque: 0,
    engineBrakeTorque: 0,
    reflectedInertia: 0,
    driveCut: 1,
    engineLoad: 0,
  };
  /** Configuración del tren motriz reutilizada (evita un literal por substep). */
  private readonly drivetrainCfg: DrivetrainConfig = {
    frontTorqueShare: 0,
    powerScale: 1,
    reverse: false,
    brake: 0,
    sinGrade: 0,
    idleGovernor: false,
  };
  /** Per-substep surface memo (E3-S2): 4 wheel slots + center slot, allocated once here (D6 idiom). */
  private readonly surfaceMemo: SurfaceMemoEntry[] = [
    { step: -1, kind: 'asphalt', mu: 1, trail: null },
    { step: -1, kind: 'asphalt', mu: 1, trail: null },
    { step: -1, kind: 'asphalt', mu: 1, trail: null },
    { step: -1, kind: 'asphalt', mu: 1, trail: null },
    { step: -1, kind: 'asphalt', mu: 1, trail: null },
  ];
  private readonly trailMemo = Array.from({ length: SURFACE_SLOT_COUNT }, makeTrailInfo);
  private readonly trailSamples = Array.from({ length: 4 }, makeTrailWheelSample);
  /** Stable read-only view. A null kind invalidates the sample (reset or inactive trail). */
  readonly trailWheels: readonly Readonly<TrailWheelSample>[] = this.trailSamples;
  private readonly trailWheelBottom = new Float64Array(4);
  private readonly trailResistance = new TrailResistance();
  /** Monotonic substep counter: memo entries stamped with it go stale next substep. */
  private surfaceStepId = 0;
  /** Búfer sin asignaciones para las consultas al campo de obstáculos. */
  private readonly nearObstacles: Obstacle[] = new Array(24);
  private readonly solidContacts = new SolidContacts();

  constructor(
    private readonly params: ParamStore,
    private readonly terrain: TerrainSampler,
    private readonly obstacles?: ObstacleSampler,
    carId: CarId = 'sport',
  ) {
    this.telemetry = {
      speed: 0,
      speedKph: 0,
      rpm: 900,
      gear: 1,
      gLat: 0,
      gLong: 0,
      roll: 0,
      pitch: 0,
      surface: 'asphalt',
      driveCut: 1,
      engineLoad: 0,
      aidAbs: Infinity,
      aidTcs: Infinity,
      aidEsp: Infinity,
      aidHsa: Infinity,
      hdcActive: Infinity,
      espSuspended: false,
      transferMode: 0,
      wheels: [],
    };

    this.setCar(carId);
  }

  /**
   * Test-only gear hold (R12, cold): pins the forward gear to index `i`
   * (0 = 1st) and bypasses the auto-shift; `-1` restores automatic shifting.
   * Nothing in `src/main.ts` calls it.
   */
  setGearHold(i: number): void {
    this.drivetrain.holdGear = i;
  }

  /**
   * Transfer-case request (cold: key, touch, panel; E2-S8 design §4.2,
   * R15/R16). 2H↔4H below `onTheFlyMaxSpeed`; any change touching 4L only
   * below `lowShiftMaxSpeed`. A refusal leaves the mode unchanged.
   */
  requestTransfer(mode: TransferMode): TransferResult {
    const tr = this.transferSpec;
    if (tr === null) return 'unavailable';
    if (mode === this.transferMode) return 'ok';
    const speed = this.velocity.length();
    if (mode === 2 || this.transferMode === 2) {
      if (!(speed < tr.lowShiftMaxSpeed)) return 'refused-speed-low';
    } else if (!(speed < tr.onTheFlyMaxSpeed)) {
      return 'refused-speed-4wd';
    }
    this.transferMode = mode;
    if (this.aids !== null) this.aids.transferMode = mode;
    const range = mode === 2 ? tr.low : tr.high;
    this.drivetrain.setTransfer(range.ratio, range.efficiency);
    return 'ok';
  }

  /** Active transfer-case data (null = none). */
  get transfer(): TransferSpec | null {
    return this.transferSpec;
  }

  /** Effective final drive of the running drivetrain (transfer ratio included). */
  get effectiveFinalDrive(): number {
    return this.drivetrain.effectiveFinalDrive;
  }

  /** Cambia de coche: reconstruye esquinas con la nueva geometría y reaparece. */
  setCar(carId: CarId): void {
    const spec = CARS[carId];
    this.carId = carId;
    this.comHeight = spec.comHeight;
    this.wheelRadius = spec.wheelRadius;
    this.trackWidth = spec.track;
    this.wheelbase = spec.wheelbase;
    this.frontAxleZ = spec.wheelbase * (1 - spec.frontShare);
    this.rearAxleZ = -spec.wheelbase * spec.frontShare;
    this.sprungMass = spec.mass - 2 * spec.unsprungFront - 2 * spec.unsprungRear;
    this.sprungMassFront = (this.sprungMass * spec.frontShare) / 2;
    this.sprungMassRear = (this.sprungMass * (1 - spec.frontShare)) / 2;
    this.inertia.set(spec.inertia[0], spec.inertia[1], spec.inertia[2]);
    this.dragArea = spec.dragArea;
    this.rollingDrag = spec.tire.rollingDrag ?? 0;
    this.liftArea = spec.liftArea;
    this.chassisContacts = chassisVectors(spec);
    this.solidContacts.setCar(spec.outline);
    this.hoodY = spec.hoodY;
    this.framing = spec.framing;
    this.brakeMaxTorque = spec.brakes.maxTorque;
    this.brakeShareFront = spec.brakes.shareFront;
    this.brakeShareRear = spec.brakes.shareRear;
    this.handbrakeTorque = spec.brakes.handbrakeTorque;
    this.tireMuLongScale = spec.tire.muLongScale;
    this.diffFront = spec.differential.front;
    this.diffRear = spec.differential.rear;
    this.kinematicOpenDiff = spec.differential.kinematicOpen;
    const grip = spec.tire.surfaceGrip;
    this.hasSurfaceGrip = grip !== null;
    this.gripDirt = grip !== null ? grip.dirt : 1;
    this.gripGrass = grip !== null ? grip.grass : 1;
    this.trailMudGrip = spec.tire.trailMudGrip ?? 1;
    this.translationalTotal = spec.chassis.translationalMass === 'total';
    this.totalMass = spec.mass;
    this.unsprungTotal = 2 * spec.unsprungFront + 2 * spec.unsprungRear;
    this.rigidSpecs[0] = spec.suspension.rigid.front;
    this.rigidSpecs[1] = spec.suspension.rigid.rear;
    this.hasRigid = this.rigidSpecs[0] !== null || this.rigidSpecs[1] !== null;
    this.drivetrain.configure(spec.engine, spec.gearbox, spec.wheelRadius, spec.mass);
    // Transfer case (R19): a car selection starts in 2H; `reset()` keeps the mode.
    this.transferSpec = spec.transfer;
    this.transferMode = 0;
    if (spec.transfer !== null) this.drivetrain.setTransfer(spec.transfer.high.ratio, spec.transfer.high.efficiency);
    for (const cfg of this.cornerTireCfg) cfg.muLongScale = spec.tire.muLongScale;
    const defs: Array<Omit<Corner, 'vAttachPrev'>> = buildCornerDefs(spec, this.frontAxleZ, this.rearAxleZ);
    this.aids = spec.aids !== null
      ? new DriverAids(spec.aids, spec.mass, spec.wheelRadius, spec.wheelbase, defs.map((d) => d.x), Math.min(spec.wheelInertiaFront, spec.wheelInertiaRear))
      : null;
    if (this.aids !== null && spec.transfer !== null) {
      // Transfer-aware aids (E2-S8 §6.1–6.2): cold flags; the mode follows requestTransfer.
      this.aids.espOffInLow = spec.transfer.espOffInLow;
      this.aids.espOffLocked = spec.transfer.espOffLocked === true;
      this.aids.tcsTorqueCutInLow = spec.transfer.tcsTorqueCutInLow;
    }

    this.corners.length = 0;
    this.cornerStates.length = 0;
    for (const d of defs) {
      this.corners.push({ ...d, vAttachPrev: new THREE.Vector3() });
      this.cornerStates.push(makeCornerState());
    }
    this.telemetry.wheels = this.cornerStates.map(() => ({
      travel: 0,
      travelVel: 0,
      slipRatio: 0,
      slipAngle: 0,
      tireLoad: 0,
      steer: 0,
      camber: 0,
      contact: true,
    }));

    this.reset();
  }

  /** How much foliage the car is pushing through, 0..1. */
  get brush(): number {
    return this.solidContacts.brush;
  }

  /** Closing speed of a new hit against a solid [m/s], reported once; 0 = none. */
  takeImpact(): number {
    const speed = this.solidContacts.impact;
    this.solidContacts.impact = 0;
    return speed;
  }

  reset(): void {
    this.solidContacts.reset();
    // Every run starts with the fence posts standing.
    this.obstacles?.solids?.restore();
    const x = this.spawn.x;
    const z = this.spawn.z;

    // Se toma el terreno más alto bajo cualquier rueda o punto de carrocería:
    // si no, el coche aparecería enterrado al spawnear en pendiente.
    let ground = this.terrain.heightAt(x, z);
    for (let i = 0; i < this.corners.length; i++) {
      const c = this.corners[i];
      ground = Math.max(ground, this.terrain.heightAt(x + c.x, z + c.z));
    }
    for (let i = 0; i < this.chassisContacts.length; i++) {
      const p = this.chassisContacts[i];
      ground = Math.max(ground, this.terrain.heightAt(x + p.x, z + p.z) - p.y);
    }

    this.position.set(x, ground + this.comHeight + 0.02, z);
    this.quaternion.setFromAxisAngle(UP, this.spawnYaw);
    this.velocity.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    this.reversing = false;
    this.drivetrain.reset();
    if (this.aids !== null) this.aids.reset();
    this.publishAids();

    for (let i = 0; i < this.corners.length; i++) {
      const st = this.cornerStates[i];
      st.s = 0;
      st.sdot = 0;
      st.sddot = 0;
      st.wheelOmega = 0;
      st.kappa = 0;
      st.alpha = 0;
      st.steer = 0;
      st.tireLoad = 0;
      st.tireDeflection = 0;
      st.contact = true;
      this.corners[i].vAttachPrev.set(0, 0, 0);
    }
    this.axleState.fill(0);
    this.housingLoad.fill(0);
    // Surface memo invalidation (E3-S2): the teleport above moved the car,
    // so stamped entries are stale — the settle read below re-evaluates
    // fresh, and movement is always observed fresh next substep.
    for (let i = 0; i < SURFACE_SLOT_COUNT; i++) {
      this.surfaceMemo[i].step = -1;
    }
    for (let i = 0; i < 4; i++) this.trailSamples[i].kind = null;
    this.updateTelemetry();
    this.snapshotRender(); // teletransporte: el render no interpola el salto
  }

  /** Ajusta la posición (y rumbo) de aparición. `yaw` en radianes, 0 = +Z. */
  setSpawn(x: number, z: number, yaw = 0): void {
    this.spawn.set(x, 0, z);
    this.spawnYaw = yaw;
    this.reset();
  }

  /**
   * Surface memo slot (E3-S2): one evaluation per slot per substep. A stamped
   * entry for this substep is a hit and costs zero evaluations. Otherwise the
   * position is evaluated once — through the unified surfaceInfoAt when the
   * sampler offers it, else through the legacy kind+mu pair (identical
   * values, ring behavior unchanged) — stamped with the current substep, and
   * returned. Cold-path calls (for example from reset) always miss and
   * evaluate, so movement is observed fresh next substep. No allocations:
   * scalar stores into the preallocated entry only.
   */
  private surfaceSlot(slot: number, x: number, z: number): SurfaceMemoEntry {
    const entry = this.surfaceMemo[slot];
    if (entry.step === this.surfaceStepId) return entry;
    if (this.terrain.trailSurfaceInfoAt) {
      const trail = this.trailMemo[slot];
      this.terrain.trailSurfaceInfoAt(x, z, trail);
      entry.trail = trail;
    } else {
      if (entry.trail !== null) entry.trail = null;
      if (this.terrain.surfaceInfoAt) this.terrain.surfaceInfoAt(x, z, entry);
      else {
        const kind = this.terrain.surfaceKindAt ? this.terrain.surfaceKindAt(x, z) : 'asphalt';
        entry.kind = kind as SurfaceKind;
        entry.mu = this.terrain.surfaceMuAt ? this.terrain.surfaceMuAt(x, z) : 1;
      }
    }
    entry.step = this.surfaceStepId;
    return entry;
  }

  /**
   * Copia el estado visible al previo. Se llama al empezar cada subpaso y en
   * los teletransportes (`reset`): el render interpola entre ambos.
   */
  private snapshotRender(): void {
    this.prevPosition.copy(this.position);
    this.prevQuaternion.copy(this.quaternion);
    for (let i = 0; i < this.prevCorners.length; i++) {
      const st = this.cornerStates[i];
      const pv = this.prevCorners[i];
      pv.s = st.s;
      pv.steer = st.steer;
      pv.camber = st.camber;
      pv.tireDeflection = st.tireDeflection;
      pv.wheelOmega = st.wheelOmega;
    }
  }

  /**
   * Posición del cuerpo para dibujar, interpolada entre el penúltimo y el
   * último subpaso: la física corre a paso fijo (1/300 s) y el dibujo a dt de
   * frame, y sin interpolar, el render muestrea la fase del acumulador — el
   * coche "tiembla" varios cm por fotograma a alta velocidad (proporcional a
   * la velocidad · 1 paso). `alpha` = acumulador/dt ∈ [0, 1) en el frame.
   */
  renderPosition(alpha: number, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.prevPosition).lerp(this.position, alpha);
  }

  /** Orientación interpolada (ver `renderPosition`). */
  renderQuaternion(alpha: number, out: THREE.Quaternion): THREE.Quaternion {
    return out.copy(this.prevQuaternion).slerp(this.quaternion, alpha);
  }

  /** Estado visual de la esquina `i` interpolado (ver `renderPosition`). */
  renderCorner(i: number, alpha: number, out: RenderCornerState): RenderCornerState {
    const pv = this.prevCorners[i];
    const st = this.cornerStates[i];
    out.s = pv.s + (st.s - pv.s) * alpha;
    out.steer = pv.steer + (st.steer - pv.steer) * alpha;
    out.camber = pv.camber + (st.camber - pv.camber) * alpha;
    out.tireDeflection = pv.tireDeflection + (st.tireDeflection - pv.tireDeflection) * alpha;
    out.wheelOmega = pv.wheelOmega + (st.wheelOmega - pv.wheelOmega) * alpha;
    return out;
  }

  /** Avanza la simulación un paso fijo dt (segundos). */
  step(
    dt: number,
    input: { throttle: number; brake: number; steer: number; handbrake: boolean; testMode?: boolean },
  ): void {
    const P = this.params.values;
    const q = this.quaternion;

    this.snapshotRender();
    // Surface memo epoch (E3-S2): entries stamped below go stale next substep.
    this.surfaceStepId++;

    this.omegaWorld.copy(this.omega).applyQuaternion(q);
    this.upWorld.copy(UP).applyQuaternion(q);
    this.fwdWorld.copy(FORWARD).applyQuaternion(q);

    this.forceAccum.set(0, 0, 0);
    this.torqueAccum.set(0, 0, 0);
    this.forceApp.set(0, 0, 0);
    const onTrail = this.terrain.trailSurfaceInfoAt !== undefined;
    let inverseMass = 0;
    let upCompliance = 0;
    if (onTrail) {
      this.trailResistance.clear();
      this.qInv.copy(q).invert();
      inverseMass = 1 / (this.translationalTotal ? this.totalMass : this.sprungMass);
      upCompliance = 1 / this.sprungMass - inverseMass;
    }

    // ---------------- Dirección ----------------
    // Tope de giro dependiente de la velocidad Y del agarre (asistencia al
    // conductor, no física: ver `MAX_STEER_LAT_G`). El ángulo que a 5 m/s
    // aparca, a 30 m/s pediría varios g laterales. Se recorta al ángulo que
    // demanda como máximo el tope de G efectivo (modelo bicicleta:
    // δ = atan(a·L/v²)). Ese tope es el mínimo entre el absoluto (1,6 g) y
    // el agarre estimado (μ medio de las 4 ruedas del paso anterior, con
    // margen generoso ×2 y suelo de 0,9 g para que provocar y corregir un
    // derrape siga siendo posible, como haría un conductor real). En hierba
    // (μ≈0,4) el tope cae a ~0,9 g: no se piden 4× el agarre disponible.
    const lockRad = ((P.steerLock * Math.PI) / 180) * input.steer;
    const vMag = this.velocity.length();
    const vSteer = Math.max(vMag, STEER_FULL_LOCK_SPEED);
    const muEst =
      0.25 *
      (this.cornerTireCfg[0].mu +
        this.cornerTireCfg[1].mu +
        this.cornerTireCfg[2].mu +
        this.cornerTireCfg[3].mu);
    const gCap = Math.min(MAX_STEER_LAT_G, Math.max(0.9, muEst * 2));
    const maxByG = Math.atan((gCap * GRAVITY * this.wheelbase) / (vSteer * vSteer));
    // Deslizamiento con signo: σ = atan2(v·R̂, v·F̂), R̂ = −X del cuerpo (la
    // derecha del coche). En apoyo normal el morro apunta más adentro que la
    // velocidad (σ de signo contrario al volante); si coinciden, el conductor
    // está corrigiendo un deslizamiento (contravolante) y se amplía el tope
    // hasta la deriva actual + 4° de margen: es el ángulo necesario para
    // alinear las ruedas con la velocidad. Sin ampliación, un derrape grande
    // es irrecuperable (las ruedas no llegan a apuntar a donde va el coche);
    // con tope libre siempre, un volantazo en un derrape pequeño provoca el
    // latigazo contrario. La ampliación escala como unas manos reales.
    this.tmpA.set(-1, 0, 0).applyQuaternion(q);
    const sigma = Math.atan2(
      this.velocity.dot(this.tmpA),
      Math.abs(this.velocity.dot(this.fwdWorld)) + 1e-3,
    );
    const correcting =
      Math.abs(sigma) > (3 * Math.PI) / 180 &&
      lockRad !== 0 &&
      Math.sign(lockRad) === Math.sign(sigma);
    const rescue = Math.abs(sigma) + (4 * Math.PI) / 180;
    const rawMax = correcting
      ? Math.min(Math.abs(lockRad), Math.max(maxByG, rescue))
      : Math.min(Math.abs(lockRad), maxByG);
    // Modo prueba (Shift): libera un 25 % más de dirección, hasta el tope de
    // cremallera. Es la única limitación impuesta que se relaja: el resto
    // (saturación del neumático, transferencia de carga, vuelco) es física
    // emergente y responde igual; si el Kwid vuelca en modo prueba, vuelca.
    const steerMax = Math.min(Math.abs(lockRad), rawMax * (input.testMode === true ? 1.25 : 1));
    const steerInput = Math.sign(lockRad) * steerMax;

    // ---------------- Tren motriz ----------------
    // Transfer case (E2-S8 design §4.3): the car's split in mode 0, locked modes a 0.5 seed split
    // with the centre-lock projection below. Legacy cars read `driveBias`.
    const transfer = this.transferSpec;
    const frontShare = transfer === null ? P.driveBias : this.transferMode === 0 ? transfer.frontShare : 0.5;
    let drivenOmega = 0;
    let drivenCount = 0;
    for (let i = 0; i < 4; i++) {
      const isDriven = i < 2 ? frontShare > 0.02 : frontShare < 0.98;
      if (isDriven) {
        drivenOmega += this.cornerStates[i].wheelOmega;
        drivenCount++;
      }
    }
    drivenOmega = drivenCount > 0 ? drivenOmega / drivenCount : 0;

    // Selector automático: con el coche parado, seguir pisando el freno
    // engrana la marcha atrás (como un automático real al mover la palanca
    // a R); el acelerador la quita. En R el pedal S pasa a ser el gas.
    const fwdSpeed = this.velocity.dot(this.fwdWorld);
    const slowEnough = this.velocity.lengthSq() < 0.36 && Math.abs(fwdSpeed) < 0.4;
    if (!this.reversing && input.brake > 0.5 && input.throttle < 0.05 && slowEnough) {
      this.reversing = true;
    } else if (this.reversing && input.throttle > 0.05) {
      this.reversing = false;
    }
    let reverseThrottle = 0;
    if (this.reversing) {
      const backSpeed = Math.max(0, -fwdSpeed);
      reverseThrottle = input.brake * Math.max(0, 1 - backSpeed / MAX_REVERSE_SPEED);
    }

    this.drivetrainCfg.frontTorqueShare = frontShare;
    this.drivetrainCfg.powerScale = P.enginePower;
    this.drivetrainCfg.reverse = this.reversing;
    this.drivetrainCfg.groundOmega = Math.abs(fwdSpeed) / this.wheelRadius;
    // In R the brake pedal is the throttle: never a declutch request there.
    this.drivetrainCfg.brake = this.reversing ? 0 : input.brake;
    // Path grade from the velocity (the body pitch carries squat/dive too).
    this.drivetrainCfg.sinGrade = vMag > 1 ? this.velocity.y / vMag : this.fwdWorld.y;
    // 4L idle governor (E2-S8 design §4.5): enabled by the transfer in low range.
    this.drivetrainCfg.idleGovernor = transfer !== null && transfer.idleGovernorInLow && this.transferMode === 2;
    this.drivetrain.updateInto(dt, this.reversing ? reverseThrottle : input.throttle, drivenOmega, this.drivetrainCfg, this.drivetrainState);
    const dtv = this.drivetrainState;
    const aids = this.aids;
    // TCS / ESP engine-torque reduction (design §5.1 hook 1). Cars without
    // aids keep the raw drive torque (bit-exact legacy path).
    let driveTorque = dtv.driveTorque;
    if (aids !== null) {
      aids.preDrive(
        dt, P, input.brake, vMag, dtv.driveTorque, this.fwdWorld.y,
        fwdSpeed, sigma, this.omega.y, steerInput, P.tireMu > 0 ? muEst / P.tireMu : 1, frontShare,
        input.throttle, vMag > 0.1 ? this.velocity.y / vMag : 0,
      );
      driveTorque *= aids.torqueFactor;
    }

    splitAxleTorqueInto(
      driveTorque * frontShare,
      this.cornerStates[0].wheelOmega,
      this.cornerStates[1].wheelOmega,
      this.driveTorques,
      0,
      this.diffFront,
    );
    splitAxleTorqueInto(
      driveTorque * (1 - frontShare),
      this.cornerStates[2].wheelOmega,
      this.cornerStates[3].wheelOmega,
      this.driveTorques,
      2,
      this.diffRear,
    );

    // Freno motor por rueda: sigue el mismo camino que el par motriz (solo
    // llega a las ruedas motrices, repartido por el diferencial). Antes se
    // calculaba en el Drivetrain pero nunca se aplicaba: soltar el gas solo
    // dejaba aero + rodadura y el coche retenía menos que uno real.
    splitAxleTorqueInto(
      dtv.engineBrakeTorque * frontShare,
      this.cornerStates[0].wheelOmega,
      this.cornerStates[1].wheelOmega,
      this.engineBrakeTorques,
      0,
      this.diffFront,
    );
    splitAxleTorqueInto(
      dtv.engineBrakeTorque * (1 - frontShare),
      this.cornerStates[2].wheelOmega,
      this.cornerStates[3].wheelOmega,
      this.engineBrakeTorques,
      2,
      this.diffRear,
    );

    const pedal = this.reversing ? 0 : input.brake;
    const brakeBase = pedal * this.brakeMaxTorque * P.brakeStrength;
    // Keep HDC demand separate so its slip cap never cuts the driver's pedal torque.
    const hdc = aids?.hdcSpec ?? null;
    const hdcBase = aids !== null && hdc !== null ? aids.hdcPedal * this.brakeMaxTorque * P.brakeStrength : 0;
    const hdcFront = hdcBase * this.brakeShareFront;
    const hdcRear = hdcBase * this.brakeShareRear;
    const brakeFL = brakeBase * this.brakeShareFront;
    const brakeFR = brakeBase * this.brakeShareFront;
    const brakeRL = brakeBase * this.brakeShareRear + (input.handbrake ? this.handbrakeTorque : 0);
    const brakeRR = brakeBase * this.brakeShareRear + (input.handbrake ? this.handbrakeTorque : 0);
    // Aid path only: service-brake and handbrake parts kept apart (ABS
    // modulates the pedal, never the handbrake).
    const pedalRear = brakeBase * this.brakeShareRear;
    const handbrakeRear = input.handbrake ? this.handbrakeTorque : 0;

    // Hoisted axle params (zero-alloc: no per-corner key strings).
    const fSpringRate = P.fSpring * 1000; // N/mm -> N/m
    const rSpringRate = P.rSpring * 1000; // N/mm -> N/m
    const fPreload = P.fPreload / 1000; // mm -> m
    const rPreload = P.rPreload / 1000; // mm -> m
    const fBump = P.fBump;
    const rBump = P.rBump;
    const fRebound = P.fRebound;
    const rRebound = P.rRebound;
    const fArbRate = P.fArb * 1000;
    const rArbRate = P.rArb * 1000;

    // Rigid axles (E2-S8 design §3.2): vertical pre-pass before the corner loop.
    if (this.hasRigid) this.stepRigidAxles(dt, q);

    // Kinematic open differential (E2-S8 T13b, ADR D29): the reflected engine
    // inertia rides the axle carriers (coupling after the corner loop), so
    // each wheel integrates with its own inertia only, and the engine brake
    // acts on the carriers while the clutch is closed. Legacy cars keep the
    // per-wheel share (bit-exact).
    const kinOpen = this.kinematicOpenDiff;
    const reflWheel = kinOpen ? 0 : dtv.reflectedInertia;
    if (kinOpen) {
      const cs = this.cornerStates;
      this.carrierPre[0] = (cs[0].wheelOmega + cs[1].wheelOmega) * 0.5;
      this.carrierPre[1] = (cs[2].wheelOmega + cs[3].wheelOmega) * 0.5;
      this.staticLockMask = 0;
      if (dtv.reflectedInertia > 0) this.engineBrakeTorques.fill(0);
    }

    // ---------------- Esquinas ----------------
    for (let i = 0; i < 4; i++) {
      const c = this.corners[i];
      const st = this.cornerStates[i];
      const kin = c.kin;
      const front = c.front;

      // --- geometría ---
      this.pWheel.set(c.x, c.yStatic + st.s, c.z).applyQuaternion(q).add(this.position);
      this.pAttach.copy(c.hardpoint).applyQuaternion(q).add(this.position);
      // Surface memo (E3-S2): one evaluation per wheel position per substep.
      // The mu-site below reads the entry mu, the soft-ground site reads
      // the entry kind from this same slot (a hit, zero extra evaluations).
      const surf = this.surfaceSlot(i, this.pWheel.x, this.pWheel.z);
      const trail = surf.trail;
      // μ del neumático: compuesto (slider) × superficie bajo la rueda
      // (asfalto 1.0, tierra 0.6, hierba 0.4 — ver surface.ts). Cada rueda
      // lleva la suya: frenar pisando dos superficies genera guiñada real.
      {
        const cfg = this.cornerTireCfg[i];
        cfg.loadSens = P.tireLoadSens;
        if (trail !== null) {
          cfg.mu = P.tireMu * trail.mu * (trail.kind === 'mud' ? this.trailMudGrip : 1);
        } else if (this.hasSurfaceGrip) {
          // A/T tyres (E2-S8 design §5): per-surface grip on top of the shared table.
          const k = surf.kind;
          cfg.mu = P.tireMu * surf.mu * (k === 'dirt' ? this.gripDirt : k === 'grass' ? this.gripGrass : 1);
        } else {
          cfg.mu = P.tireMu * surf.mu;
        }
      }
      let fSus: number;
      let fTz: number;
      let groundY: number;
      let rrMul: number;
      if (!c.rigid) {
        this.vAttach
          .copy(this.velocity)
          .add(this.tmpA.copy(this.omegaWorld).cross(this.tmpB.copy(this.pAttach).sub(this.position)));

        // aceleración del punto de anclaje sobre el eje de suspensión (excitación de la masa no suspendida)
        const aBase = this.tmpA.copy(this.vAttach).sub(c.vAttachPrev).dot(this.upWorld) / dt;
        c.vAttachPrev.copy(this.vAttach);

        // --- fuerzas de la suspensión ---
        const springRate = front ? fSpringRate : rSpringRate;
        const preload = front ? fPreload : rPreload;
        const kWheel = wheelRateAt(springRate, kin, st.s);
        const fSpring = kWheel * (st.s + preload) + c.staticLoad;
        const fDamper = damperForce(st.sdot, front ? fBump : rBump, front ? fRebound : rRebound, kin, st.s);
        const fStop = stopForceFor(st.s, c.travel);
        const arbRate = front ? fArbRate : rArbRate;
        const fArb = arbRate * (st.s - this.cornerStates[i ^ 1].s); // FL<->FR, RL<->RR
        fSus = fSpring + fDamper + fStop + fArb;

        st.springForce = fSpring;
        st.damperForce = fDamper;
        st.arbForce = fArb;

        // --- velocidad del centro de la rueda ---
        // Starts from the chassis velocity: vAttach already contains
        // ω × (pAttach − pos), so starting from it double-counted the body
        // rotation and roughly doubled turning slip (D13).
        this.vWheel
          .copy(this.velocity)
          .add(this.tmpA.copy(this.omegaWorld).cross(this.tmpB.copy(this.pWheel).sub(this.position)))
          .addScaledVector(this.upWorld, st.sdot);

        // --- obstáculos bajo la rueda (rocas, troncos) ---
        this.applyObstacleContacts(this.pWheel, this.vWheel);

        // --- neumático vertical ---
        groundY = trail !== null ? trail.groundY : this.terrain.heightAt(this.pWheel.x, this.pWheel.z);
        const gap = this.pWheel.y - this.wheelRadius - groundY; // >0 = en el aire
        // Suelo blando: más resistencia a la rodadura y menos rigidez vertical.
        // Kind comes from the wheel slot above (memo hit, same substep).
        const surfKind = surf.kind;
        rrMul = SOFT_ROLLING[surfKind] ?? 1;
        const vertMul = SOFT_VERTICAL[surfKind] ?? 1;
        fTz = 0;
        if (gap < 0) {
          // La penetración se acota: sin ello, un aterrizaje fuerte dispara la
          // fuerza del muelle del neumático y el integrador se vuelve inestable.
          const pen = Math.min(-gap, MAX_TIRE_PEN);
          fTz = Math.min(
            MAX_TIRE_FZ,
            Math.max(0, P.tireVertStiff * vertMul * 1000 * pen - P.tireVertDamp * this.vWheel.y),
          );
        }
        st.tireLoad = fTz;
        st.contact = gap < 0;
        st.tireDeflection = gap < 0 ? -gap : 0;

        // --- dinámica de la masa no suspendida (1 DOF vertical) ---
        st.sddot = (fTz - fSus) / c.unsprungMass - GRAVITY + aBase;
        st.sdot += st.sddot * dt;
        st.s += st.sdot * dt;

        const travel = c.travel;
        if (st.s > travel.bump) {
          st.s = travel.bump;
          if (st.sdot > 0) st.sdot = 0;
        } else if (st.s < travel.droop) {
          st.s = travel.droop;
          if (st.sdot < 0) st.sdot = 0;
        }
      } else {
        // Rigid corner (E2-S8 design §3.2): the pre-pass already integrated the
        // axle; reuse its tyre load, suspension force and ground height.
        this.vWheel
          .copy(this.velocity)
          .add(this.tmpA.copy(this.omegaWorld).cross(this.tmpB.copy(this.pWheel).sub(this.position)))
          .addScaledVector(this.upWorld, st.sdot);
        this.applyObstacleContacts(this.pWheel, this.vWheel);
        fSus = this.rigidFSus[i];
        fTz = this.rigidFTz[i];
        groundY = this.rigidGroundY[i];
        rrMul = SOFT_ROLLING[surf.kind] ?? 1;
      }

      // --- dirección (Ackermann en el eje delantero) ---
      // Signo: la derecha del coche es −X (morro a +Z, Y arriba), así que con
      // steer>0 (tecla D, girar a la derecha) las ruedas deben apuntar hacia
      // −X, es decir, rotar en negativo sobre +Y. La rueda interior del giro a
      // la derecha es la de x<0.
      let steer = 0;
      if (c.front && Math.abs(steerInput) > 1e-5) {
        const radius = this.wheelbase / Math.tan(Math.abs(steerInput));
        const inner = Math.atan(this.wheelbase / Math.max(0.5, radius - this.trackWidth / 2));
        const outer = Math.atan(this.wheelbase / (radius + this.trackWidth / 2));
        const isInner = Math.sign(steerInput) !== Math.sign(c.x);
        steer = -Math.sign(steerInput) * (isInner ? inner : outer);
      }
      st.steer = steer;
      // Rigid corners (E2-S8 design §3.3): body-relative camber from the axle
      // roll (the pair stays parallel); the tyre gets it road-relative.
      let camberTire: number;
      if (!c.rigid) {
        st.camber = camberAt(kin, st.s);
        camberTire = st.camber;
      } else {
        const sOther = this.cornerStates[i ^ 1].s;
        st.camber = kin.camberStatic - Math.atan((st.s - sOther) / this.trackWidth);
        camberTire = st.camber + (c.x < 0 ? -1 : 1) * this.groundRoll;
      }

      // --- marco de la rueda y deslizamiento ---
      this.fwdWheel.copy(this.fwdWorld).applyAxisAngle(this.upWorld, steer);
      this.rightWheel.copy(this.upWorld).cross(this.fwdWheel).normalize();

      const vLong = this.vWheel.dot(this.fwdWheel);
      const vLat = this.vWheel.dot(this.rightWheel);
      const vRef = Math.max(Math.abs(vLong), 1.2);
      const kappaTarget = (st.wheelOmega * this.wheelRadius - vLong) / vRef;
      const alphaTarget = Math.atan2(vLat, vRef);

      const speed2d = Math.hypot(vLong, vLat);
      // Relajación del neumático: necesita distancia para generar fuerza (ver
      // `SLIP_RATE_MIN` para el piso de frecuencia a baja velocidad).
      const slipRate = Math.min(1, Math.max(speed2d / 0.35, SLIP_RATE_MIN) * dt);
      st.kappa += (kappaTarget - st.kappa) * slipRate;
      st.alpha += (alphaTarget - st.alpha) * slipRate;

      // --- fuerzas del neumático ---
      const f = tireForces(
        fTz,
        st.kappa,
        st.alpha,
        this.cornerTireCfg[i],
        this.tf,
        camberTire,
        c.x < 0 ? -1 : 1,
      );
      let fx = f.fx;
      // Resistencia a la rodadura también en parado: retiene en pendiente
      // suave. Acotada para no invertir la velocidad en un paso (antes
      // solo actuaba por encima de 0.3 m/s y el coche reptaba a 0.3 m/s
      // eternamente en cuanto se honestó el giro de rueda).
      if (trail === null) {
        const rrFull = ROLLING_RESISTANCE * rrMul * fTz;
        if (rrFull > 0) {
          const rrCap = (Math.abs(vLong) * (this.sprungMass / 4)) / dt;
          fx -= Math.min(rrFull, rrCap) * Math.sign(vLong);
        }
      } else {
        const sample = this.trailSamples[i];
        let bottom = this.trailWheelBottom[i];
        if (!c.rigid) {
          sample.x = this.pWheel.x;
          sample.z = this.pWheel.z;
          bottom = this.pWheel.y - this.wheelRadius;
        }
        sample.y = groundY;
        sample.kind = trail.kind;
        sample.slipSpeed = Math.abs(st.wheelOmega * this.wheelRadius - vLong);
        sample.normalLoad = fTz;
        sample.depth = trail.depth;
        sample.immersion = Math.min(MAX_IMMERSION, Math.max(0, trail.depth - Math.max(0, bottom - groundY)));
        sample.speed = this.trailResistance.addWheel(sample.x, groundY, sample.z, bottom, this.fwdWheel,
          fTz, trail.rolling, trail.waterDrag, sample.immersion,
          this.position, this.velocity, this.omegaWorld, this.upWorld, this.qInv,
          inverseMass, upCompliance, this.inertia, dt);
      }
      const fy = f.fy;

      // --- giro de la rueda ---
      // Semi-implícito en la rigidez longitudinal del neumático: la constante
      // de tiempo de ∂Fx/∂ω (~0,3 ms con vRef acotado a 1,2) queda muy por
      // debajo del paso (3,3 ms) y el Euler explícito entraba en ciclo límite:
      // ringing de 20-140 Hz al soltar el gas entre 0,5 y 6 m/s. Se integra
      // implícito el término rígido dividiendo el incremento por su
      // denominador: mismo punto fijo (par = Fx·R) y misma física resuelta,
      // solo desaparece el modo numérico. La sensibilidad efectiva de κ a ω
      // atraviesa el filtro de relajación (slipRate).
      const slopeOmega = (f.slopeFx ?? 0) * (this.wheelRadius / vRef) * slipRate;
      // Reflected engine inertia (E2-S2 §3.4): the driven axle pair shares
      // `refl` by its torque share. The `refl > 0` guard keeps the legacy
      // path free of even the add, so legacy data stays bit-exact.
      const refl = reflWheel;
      const iw = refl > 0 ? c.wheelInertia + refl * (i < 2 ? frontShare : 1 - frontShare) * 0.5 : c.wheelInertia;
      const denom = 1 + (dt * slopeOmega * this.wheelRadius) / iw;
      this.spinInertiaEff[i] = iw * denom;
      st.wheelOmega +=
        ((this.driveTorques[i] - fx * this.wheelRadius) / iw) * dt / denom;
      const engBrake = this.engineBrakeTorques[i];
      if (engBrake < 0 && Math.abs(st.wheelOmega) > 1e-3) {
        // Freno motor: se opone al giro sin invertirlo (como los frenos).
        const dOmega = (-engBrake * dt) / iw;
        st.wheelOmega -= Math.sign(st.wheelOmega) * Math.min(dOmega, Math.abs(st.wheelOmega));
      }
      // Tyre losses as a torque on the wheel (E2-S23). The term in `fx` above
      // cancels out on a rolling wheel, because the spin equation receives it too.
      if (this.rollingDrag > 0 && trail === null) {
        const dOmega = (this.rollingDrag * rrMul * fTz * this.wheelRadius * dt) / iw;
        st.wheelOmega -= Math.sign(st.wheelOmega) * Math.min(dOmega, Math.abs(st.wheelOmega));
      }
      let brakeTorque = i === 0 ? brakeFL : i === 1 ? brakeFR : i === 2 ? brakeRL : brakeRR;
      if (aids !== null) {
        // Bound HDC's one-step reduction in wheel speed when ABS cannot modulate it.
        let hdcLimit = Infinity;
        if (hdc !== null && hdcBase > 0) {
          const minOmega = Math.max(0, Math.abs(vLong) - hdc.slipCap * vRef) / this.wheelRadius;
          const alongPath = vLong >= 0 ? st.wheelOmega : -st.wheelOmega;
          if (alongPath >= 0) hdcLimit = Math.max(0, alongPath - minOmega) * iw / dt;
        }
        // ABS pressure on the service brake plus hill-hold, TCS and ESP torque (design §5.1 hook 2).
        brakeTorque = i < 2
          ? aids.wheelBrake(i, dt, brakeFL, kappaTarget, vLong, st.alpha, fTz, hdcFront, hdcLimit)
          : aids.wheelBrake(i, dt, pedalRear, kappaTarget, vLong, st.alpha, fTz, hdcRear, hdcLimit) + handbrakeRear;
      }
      if (brakeTorque > 0) {
        const dOmega = (brakeTorque * dt) / iw;
        if (Math.abs(st.wheelOmega) <= dOmega) st.wheelOmega = 0;
        else st.wheelOmega -= Math.sign(st.wheelOmega) * dOmega;
      }

      // Fricción estática: casi parado, sin gas ni freno, la goma no
      // patina — se impone la rodadura (omega = vLong/R). Sin esto, la
      // rigidez longitudinal explícita (vRef acotado a 1.2) es inestable
      // en parado y la rueda entra en ciclo límite: tiembla o gira sola
      // con el coche quieto. Con gas, freno o velocidad (>0.5 m/s) actúa
      // la dinámica normal: salidas, bloqueos y derrapes intactos.
      if (
        speed2d < STATIC_LOCK_SPEED &&
        Math.abs(this.driveTorques[i]) < 1e-3 &&
        brakeTorque < 1e-3
      ) {
        st.wheelOmega = vLong / this.wheelRadius;
        this.staticLockMask |= 1 << i;
      }

      // --- aplicación de fuerzas al chasis ---
      // Reacción de la suspensión en el punto de anclaje (empuja el chasis hacia arriba)
      this.forceAccum.addScaledVector(this.upWorld, fSus);
      this.forceApp.addScaledVector(this.upWorld, fSus);
      this.armVec.copy(this.pAttach).sub(this.position);
      this.fVec.copy(this.upWorld).multiplyScalar(fSus);
      this.torqueAccum.add(this.tmpA.copy(this.armVec).cross(this.fVec));

      if (Math.abs(fx) > 0.5 || Math.abs(fy) > 0.5) {
        // La fuerza lateral se aplica a la altura del centro de rollo (transferencia
        // de carga lateral); la longitudinal a la altura que fija la geometría
        // anti-dive/anti-squat.
        const hLateral = groundY + kin.rollCenter;
        const hLong = groundY + kin.rollCenter + kin.antiGeometry * (this.comHeight - kin.rollCenter);

        this.fLat.copy(this.rightWheel).multiplyScalar(fy);
        this.fLong.copy(this.fwdWheel).multiplyScalar(fx);

        this.forceAccum.add(this.fLat).add(this.fLong);
        this.forceApp.add(this.fLat).add(this.fLong);

        this.appPoint.set(this.pWheel.x, hLateral, this.pWheel.z);
        this.armVec.copy(this.appPoint).sub(this.position);
        this.torqueAccum.add(this.tmpA.copy(this.armVec).cross(this.fLat));

        this.appPoint.set(this.pWheel.x, hLong, this.pWheel.z);
        this.armVec.copy(this.appPoint).sub(this.position);
        this.torqueAccum.add(this.tmpA.copy(this.armVec).cross(this.fLong));
      }
    }

    if (onTrail) {
      this.trailResistance.apply(this.forceAccum, this.torqueAccum, this.forceApp, this.velocity,
        this.upWorld, inverseMass, upCompliance, dt);
    }

    // Kinematic open differentials first (they settle each carrier), then the
    // centre lock couples the two carriers.
    if (kinOpen) this.openDiffCarriers(dt, dtv.reflectedInertia, dtv.engineBrakeTorque, frontShare);

    // Centre lock (E2-S8 design §4.3): no centre differential in 4H/4L, so the
    // front and rear carrier speeds are projected onto their common,
    // momentum-conserving value; left/right differences are kept.
    if (transfer !== null && this.transferMode !== 0) this.centreLock(dtv.reflectedInertia, frontShare);

    // ---------------- Contacto de la carrocería con el terreno ----------------
    // La rueda muestrea el terreno bajo su eje, pero la carrocería es sólida:
    // sin estos puntos el chasis atraviesa el suelo en badenes, pendientes y
    // aterrizajes (el coche "se hunde" visualmente y se queda atascado).
    for (let i = 0; i < this.chassisContacts.length; i++) {
      this.pBody.copy(this.chassisContacts[i]).applyQuaternion(q).add(this.position);
      this.vBody
        .copy(this.velocity)
        .add(this.tmpA.copy(this.omegaWorld).cross(this.tmpB.copy(this.pBody).sub(this.position)));

      this.applyObstacleContacts(this.pBody, this.vBody);

      const pen = this.terrain.heightAt(this.pBody.x, this.pBody.z) - this.pBody.y;
      if (pen <= 0) continue;

      if (this.terrain.normalAt) this.terrain.normalAt(this.pBody.x, this.pBody.z, this.nBody);
      else this.nBody.copy(UP);

      const vn = this.vBody.dot(this.nBody);
      let fn = BODY_K * pen + BODY_C * Math.max(0, -vn);
      if (fn > BODY_FMAX) fn = BODY_FMAX;
      if (fn <= 0) continue;

      this.armVec.copy(this.pBody).sub(this.position);
      this.fVec.copy(this.nBody).multiplyScalar(fn);
      this.forceAccum.add(this.fVec);
      this.forceApp.add(this.fVec);
      this.torqueAccum.add(this.tmpA.copy(this.armVec).cross(this.fVec));

      // Rozamiento tangencial: la carrocería raspa el suelo en vez de patinar
      this.tmpA.copy(this.vBody).addScaledVector(this.nBody, -vn);
      const vTan = this.tmpA.length();
      if (vTan > 1e-4) {
        const ft = Math.min(BODY_MU * fn, BODY_CT * vTan);
        this.fVec.copy(this.tmpA).multiplyScalar(-ft / vTan);
        this.forceAccum.add(this.fVec);
        this.forceApp.add(this.fVec);
        this.torqueAccum.add(this.tmpB.copy(this.armVec).cross(this.fVec));
      }
    }

    // Trunks, boulders and shrubs against the whole outline (E2-S17).
    const solids = this.obstacles?.solids;
    if (solids !== undefined) {
      this.solidContacts.apply(dt, solids, this.position, q, this.velocity, this.omegaWorld,
        this.forceAccum, this.forceApp, this.torqueAccum);
    }

    // ---------------- Aerodinámica (por coche: ver `CarSpec`) ----------------
    const speed = this.velocity.length();
    if (speed > 0.05) {
      const qDyn = 0.5 * AIR_DENSITY * speed * speed;
      this.dragVec.copy(this.velocity).normalize().multiplyScalar(-qDyn * this.dragArea);
      this.downVec.copy(this.upWorld).multiplyScalar(-qDyn * this.liftArea);
      this.forceAccum.add(this.dragVec).add(this.downVec);
      this.forceApp.add(this.dragVec).add(this.downVec);
    }

    // ---------------- Gravedad + integración ----------------
    // La gravedad actúa sobre la masa suspendida; las masas no suspendidas
    // llevan la suya propia en su ecuación vertical.
    this.forceAccum.y -= this.sprungMass * GRAVITY;

    if (this.translationalTotal) {
      // Rigid-axle cars (E2-S8 design §3.7): the links carry the axles
      // horizontally with the body, so only the component along body up
      // (the axle heave is a separate DOF) moves the sprung mass alone; the
      // rest moves the total mass, together with the unsprung masses' weight
      // along those directions (the links carry it too, so a slope pulls the
      // whole car with g·sinθ).
      const up = this.upWorld;
      const fUp = this.forceAccum.dot(up);
      const muG = this.unsprungTotal * GRAVITY;
      const gUp = -up.y * muG; // unsprung weight along body up (not carried by the body)
      this.tmpA.copy(this.forceAccum).addScaledVector(up, -fUp);
      this.tmpA.y -= muG;
      this.tmpA.addScaledVector(up, -gUp);
      this.velocity.addScaledVector(up, (fUp * dt) / this.sprungMass);
      this.velocity.addScaledVector(this.tmpA, dt / this.totalMass);
    } else {
      this.velocity.addScaledVector(this.forceAccum, dt / this.sprungMass);
    }
    this.position.addScaledVector(this.velocity, dt);

    // Rotacional en el frame del cuerpo: I·ω̇ = τ - ω × (I·ω)
    this.qInv.copy(q).invert();
    this.tauBody.copy(this.torqueAccum).applyQuaternion(this.qInv);
    const I = this.inertia;
    this.iOmega.set(this.omega.x * I.x, this.omega.y * I.y, this.omega.z * I.z);
    this.gyro.copy(this.omega).cross(this.iOmega);
    this.omega.x += ((this.tauBody.x - this.gyro.x) / I.x) * dt;
    this.omega.y += ((this.tauBody.y - this.gyro.y) / I.y) * dt;
    this.omega.z += ((this.tauBody.z - this.gyro.z) / I.z) * dt;

    this.qDelta
      .set(this.omega.x * dt * 0.5, this.omega.y * dt * 0.5, this.omega.z * dt * 0.5, 1)
      .normalize();
    this.quaternion.multiply(this.qDelta).normalize();

    // Amortiguación numérica mínima para evitar deriva
    this.omega.multiplyScalar(1 - 0.12 * dt);
    if (this.velocity.lengthSq() < 0.0025 && input.throttle < 0.02) {
      this.velocity.multiplyScalar(0.92);
    }

    // ---------------- Corrección de penetración de la carrocería ----------------
    // Las fuerzas penales solas dejan penetración transitoria en los impactos
    // fuertes; se recupera el exceso para que el coche nunca se vea hundido.
    let maxPen = 0;
    let nX = 0;
    let nY = 1;
    let nZ = 0;
    for (let i = 0; i < this.chassisContacts.length; i++) {
      this.pBody.copy(this.chassisContacts[i]).applyQuaternion(q).add(this.position);
      const pen = this.terrain.heightAt(this.pBody.x, this.pBody.z) - this.pBody.y;
      if (pen > maxPen) {
        maxPen = pen;
        if (this.terrain.normalAt) {
          this.terrain.normalAt(this.pBody.x, this.pBody.z, this.nBody);
          nX = this.nBody.x;
          nY = this.nBody.y;
          nZ = this.nBody.z;
        } else {
          nX = 0;
          nY = 1;
          nZ = 0;
        }
      }
    }
    if (maxPen > BODY_MAX_PEN) {
      const lift = (maxPen - BODY_MAX_PEN) * 0.8;
      this.position.x += nX * lift;
      this.position.y += nY * lift;
      this.position.z += nZ * lift;
      // Se amortigua el avance hacia el suelo: la proyección no debe añadir energía
      const vn = this.velocity.x * nX + this.velocity.y * nY + this.velocity.z * nZ;
      if (vn < 0) {
        this.velocity.x -= nX * vn * 0.6;
        this.velocity.y -= nY * vn * 0.6;
        this.velocity.z -= nZ * vn * 0.6;
      }
    }

    if (solids !== undefined) this.solidContacts.correct(this.position, this.quaternion, this.velocity);

    if (!this.isFiniteState()) {
      // Red de seguridad: un choque numérico deja el coche colgado en NaN.
      this.resetCount++;
      this.reset();
      return;
    }

    if (aids !== null) aids.endStep(dt);
    this.updateTelemetry();
    this.publishAids();
    this.telemetry.rpm = dtv.rpm;
    this.telemetry.gear = this.reversing ? 0 : dtv.gearIndex + 1;
    this.telemetry.driveCut = dtv.driveCut;
    this.telemetry.engineLoad = dtv.engineLoad;
    this.telemetry.speed = speed;
    this.telemetry.speedKph = speed * 3.6;
  }

  /** Copies the aid activity timers into telemetry (Infinity without aids). */
  private publishAids(): void {
    const t = this.telemetry;
    const aids = this.aids;
    if (aids === null) {
      t.aidAbs = Infinity;
      t.aidTcs = Infinity;
      t.aidEsp = Infinity;
      t.aidHsa = Infinity;
      t.hdcActive = Infinity;
      t.espSuspended = false;
    } else {
      t.aidAbs = aids.absIdle;
      t.aidTcs = aids.tcsIdle;
      t.aidEsp = aids.espIdle;
      t.aidHsa = aids.hsaIdle;
      t.hdcActive = aids.hdcIdle;
      t.espSuspended = aids.espSuspended;
    }
    t.transferMode = this.transferMode;
  }

  /**
   * Kinematic open differential (E2-S8 T13b, ADR D29), after the spin
   * integration and before the centre lock. An open diff with massless spider
   * gears applies equal torque to both side shafts and ties the carrier speed
   * to their mean. The corner loop integrated each wheel with its own inertia
   * and the equal split (lock 0); here the axle's share of the reflected
   * engine inertia `iC`, still turning at the start-of-step carrier speed
   * `ωc⁰`, is coupled back through the spider gears. The coupling impulse `q`
   * is the same on both side shafts (equal torque) and `−2q` on the carrier;
   * each wheel responds with its effective spin inertia `J` (wheel inertia
   * plus the tyre's implicit stiffness), so the constraint
   * `ωc⁰ − 2q/iC = ω̄ + q·(1/J_L + 1/J_R)/2` gives `q`. A wheel that reacts
   * nothing (small `J`) takes the carrier's motion and spins up (≈ 2× the
   * carrier); the grip wheel gets ≈ the free wheel's reaction only, and a
   * brake on the spinning wheel (brake LSD) raises what the grip wheel gets.
   * The axle's engine-brake share `eb` (≤ 0) acts on the carrier before the
   * coupling, opposing its rotation without reversing it.
   * Axles without reflected inertia (undriven, declutched, shift cut) or with
   * a static-friction-locked wheel are left as integrated.
   */
  private openDiffCarriers(dt: number, refl: number, engineBrake: number, frontShare: number): void {
    if (refl <= 0) return;
    const cs = this.cornerStates;
    const jEff = this.spinInertiaEff;
    const mask = this.staticLockMask;
    for (let a = 0; a < 2; a++) {
      const l = 2 * a;
      const share = a === 0 ? frontShare : 1 - frontShare;
      const iC = refl * share;
      if (iC <= 0 || ((mask >> l) & 3) !== 0) continue;
      let wc = this.carrierPre[a];
      const eb = engineBrake * share;
      if (eb < 0 && Math.abs(wc) > 1e-3) {
        const dW = (-eb * dt) / iC;
        wc -= Math.sign(wc) * Math.min(dW, Math.abs(wc));
      }
      const invL = 1 / jEff[l];
      const invR = 1 / jEff[l + 1];
      const wMean = (cs[l].wheelOmega + cs[l + 1].wheelOmega) * 0.5;
      const q = (wc - wMean) / (2 / iC + (invL + invR) * 0.5);
      cs[l].wheelOmega += q * invL;
      cs[l + 1].wheelOmega += q * invR;
    }
  }

  /**
   * Centre-lock projection (E2-S8 design §4.3), after the spin integration.
   * Inertias as in the corner loop (reflected engine inertia by axle share).
   */
  private centreLock(refl: number, frontShare: number): void {
    const cs = this.cornerStates;
    const c = this.corners;
    const rf = refl > 0 ? refl * frontShare * 0.5 : 0;
    const rr = refl > 0 ? refl * (1 - frontShare) * 0.5 : 0;
    const iF = c[0].wheelInertia + rf + c[1].wheelInertia + rf;
    const iR = c[2].wheelInertia + rr + c[3].wheelInertia + rr;
    const wF = (cs[0].wheelOmega + cs[1].wheelOmega) * 0.5;
    const wR = (cs[2].wheelOmega + cs[3].wheelOmega) * 0.5;
    const wC = (iF * wF + iR * wR) / (iF + iR);
    const dF = wC - wF;
    const dR = wC - wR;
    cs[0].wheelOmega += dF;
    cs[1].wheelOmega += dF;
    cs[2].wheelOmega += dR;
    cs[3].wheelOmega += dR;
  }

  /**
   * Rigid-axle vertical pre-pass (E2-S8 design §3.1–3.6). Each rigid axle is
   * a 2-DOF unsprung body: heave `z` along body up and roll `φ` vs the body,
   * with wheel travel `s_i = z + x_i·φ` and coil/damper deflection at the
   * seat `z + x_s·φ` (x_s = ±springBase/2). Tyre loads use the pre-step
   * travel, like the legacy corner. Results go to per-corner scratch arrays
   * for the corner loop; `s`, `ṡ`, `s̈` are written back to `cornerStates`.
   * Allocation-free (class temporaries and typed arrays only).
   */
  private stepRigidAxles(dt: number, q: THREE.Quaternion): void {
    const P = this.params.values;
    const ax = this.axleState;
    // Body roll over the ground normal at the CoM (road-relative camber, §3.3).
    if (this.terrain.normalAt) this.terrain.normalAt(this.position.x, this.position.z, this.nGround);
    else this.nGround.copy(UP);
    this.tmpA.set(-1, 0, 0).applyQuaternion(q);
    const rn = this.tmpA.dot(this.nGround);
    this.groundRoll = Math.asin(rn > 1 ? 1 : rn < -1 ? -1 : rn);
    for (let a = 0; a < 2; a++) {
      const rigid = this.rigidSpecs[a];
      if (rigid === null) continue;
      const front = a === 0;
      const springRate = (front ? P.fSpring : P.rSpring) * 1000;
      const preload = (front ? P.fPreload : P.rPreload) / 1000;
      const bumpC = front ? P.fBump : P.rBump;
      const reboundC = front ? P.fRebound : P.rRebound;
      const arbRate = (front ? P.fArb : P.rArb) * 1000;
      const o = a * 4;
      const z = ax[o];
      const zd = ax[o + 1];
      const phi = ax[o + 2];
      const phid = ax[o + 3];
      const halfBase = rigid.springBase / 2;
      let sumF = 0;
      let sumM = 0;
      let sumA = 0;
      let sumXA = 0;
      let sumXX = 0;
      for (let k = 0; k < 2; k++) {
        const i = 2 * a + k;
        const c = this.corners[i];
        const st = this.cornerStates[i];
        const kin = c.kin;
        const xi = c.x;
        const xs = xi < 0 ? -halfBase : halfBase;

        this.pWheel.set(c.x, c.yStatic + st.s, c.z).applyQuaternion(q).add(this.position);
        this.pAttach.copy(c.hardpoint).applyQuaternion(q).add(this.position);
        const surf = this.surfaceSlot(i, this.pWheel.x, this.pWheel.z);
        this.vAttach
          .copy(this.velocity)
          .add(this.tmpA.copy(this.omegaWorld).cross(this.tmpB.copy(this.pAttach).sub(this.position)));
        const aBase = this.tmpA.copy(this.vAttach).sub(c.vAttachPrev).dot(this.upWorld) / dt;
        c.vAttachPrev.copy(this.vAttach);

        // Coil and damper at the seat; stop and ARB at the wheel.
        const sSeat = z + xs * phi;
        const sdSeat = zd + xs * phid;
        const fSpring = wheelRateAt(springRate, kin, sSeat) * (sSeat + preload) + c.staticLoad;
        const fDamper = damperForce(sdSeat, bumpC, reboundC, kin, sSeat);
        const fStop = stopForceFor(st.s, c.travel);
        const fArb = arbRate * (st.s - this.cornerStates[i ^ 1].s);
        const fSus = fSpring + fDamper + fStop + fArb;
        st.springForce = fSpring;
        st.damperForce = fDamper;
        st.arbForce = fArb;

        // Vertical tyre: the legacy expression.
        this.vWheel
          .copy(this.velocity)
          .add(this.tmpA.copy(this.omegaWorld).cross(this.tmpB.copy(this.pWheel).sub(this.position)))
          .addScaledVector(this.upWorld, st.sdot);
        const trail = surf.trail;
        const groundY = trail !== null ? trail.groundY : this.terrain.heightAt(this.pWheel.x, this.pWheel.z);
        if (trail !== null) {
          this.trailSamples[i].x = this.pWheel.x;
          this.trailSamples[i].z = this.pWheel.z;
          this.trailWheelBottom[i] = this.pWheel.y - this.wheelRadius;
        }
        const gap = this.pWheel.y - this.wheelRadius - groundY;
        const vertMul = SOFT_VERTICAL[surf.kind] ?? 1;
        let fTz = 0;
        if (gap < 0) {
          const pen = Math.min(-gap, MAX_TIRE_PEN);
          fTz = Math.min(MAX_TIRE_FZ, Math.max(0, P.tireVertStiff * vertMul * 1000 * pen - P.tireVertDamp * this.vWheel.y));
        }
        st.tireLoad = fTz;
        st.contact = gap < 0;
        st.tireDeflection = gap < 0 ? -gap : 0;
        this.rigidFTz[i] = fTz;
        this.rigidFSus[i] = fSus;
        this.rigidGroundY[i] = groundY;

        sumF += fTz - fSus;
        sumM += xi * (fTz - fStop - fArb) - xs * (fSpring + fDamper);
        sumA += aBase;
        sumXA += xi * aBase;
        sumXX += xi * xi;
      }

      // Axle-carried housing contact (§3.6).
      const c0 = this.corners[2 * a];
      const fHousing = this.housingContact(rigid, c0.yStatic, c0.z, z, zd, phi, phid, q);
      this.housingLoad[a] = fHousing;
      sumF += fHousing;
      sumM += rigid.housingX * fHousing;

      // Semi-implicit Euler (the legacy corner convention).
      const zdd = sumF / rigid.axleMass - GRAVITY + sumA * 0.5;
      const phidd = sumM / rigid.rollInertia + sumXA / sumXX;
      let zdN = zd + zdd * dt;
      let zN = z + zdN * dt;
      let phidN = phid + phidd * dt;
      let phiN = phi + phidN * dt;

      // Travel limits (§3.5): pivot about the other wheel; both out → shift z.
      const iA = 2 * a;
      const iB = iA + 1;
      const xA = this.corners[iA].x;
      const xB = this.corners[iB].x;
      const travel = this.corners[iA].travel;
      let sA = zN + xA * phiN;
      let sB = zN + xB * phiN;
      let sdA = zdN + xA * phidN;
      let sdB = zdN + xB * phidN;
      const outA = sA > travel.bump ? 1 : sA < travel.droop ? -1 : 0;
      const outB = sB > travel.bump ? 1 : sB < travel.droop ? -1 : 0;
      if (outA !== 0 || outB !== 0) {
        if (outA !== 0 && outA === outB) {
          const lim = outA > 0 ? travel.bump : travel.droop;
          const shift = outA > 0 ? Math.max(sA, sB) - lim : Math.min(sA, sB) - lim;
          zN -= shift;
          if (zdN * outA > 0) zdN = 0;
          sA = zN + xA * phiN;
          sB = zN + xB * phiN;
          sdA = zdN + xA * phidN;
          sdB = zdN + xB * phidN;
        } else {
          if (outA !== 0) {
            sA = outA > 0 ? travel.bump : travel.droop;
            if (sdA * outA > 0) sdA = 0;
          }
          if (outB !== 0) {
            sB = outB > 0 ? travel.bump : travel.droop;
            if (sdB * outB > 0) sdB = 0;
          }
          phiN = (sB - sA) / (xB - xA);
          zN = sA - xA * phiN;
          phidN = (sdB - sdA) / (xB - xA);
          zdN = sdA - xA * phidN;
        }
      }
      ax[o] = zN;
      ax[o + 1] = zdN;
      ax[o + 2] = phiN;
      ax[o + 3] = phidN;
      const stA = this.cornerStates[iA];
      const stB = this.cornerStates[iB];
      stA.s = sA;
      stA.sdot = sdA;
      stA.sddot = zdd + xA * phidd;
      stB.s = sB;
      stB.sdot = sdB;
      stB.sddot = zdd + xB * phidd;
    }
  }

  /**
   * Diff-housing penalty contact of one rigid axle (E2-S8 design §3.6): the
   * point rides with the axle (`housingX` lateral, `housingDrop` below the
   * axle centre). The normal force along body up loads the axle and is
   * returned; its remainder and the scraping friction go to the chassis (the
   * links carry them). Obstacles (rocks) hit the housing too.
   */
  private housingContact(
    rigid: RigidAxleSpec, yStatic: number, axleZ: number, z: number, zd: number, phi: number, phid: number,
    q: THREE.Quaternion,
  ): number {
    const hx = rigid.housingX;
    this.pHousing.set(hx, yStatic + z + hx * phi - rigid.housingDrop, axleZ).applyQuaternion(q).add(this.position);
    this.vHousing
      .copy(this.velocity)
      .add(this.tmpA.copy(this.omegaWorld).cross(this.tmpB.copy(this.pHousing).sub(this.position)))
      .addScaledVector(this.upWorld, zd + hx * phid);
    this.applyObstacleContacts(this.pHousing, this.vHousing);

    const pen = this.terrain.heightAt(this.pHousing.x, this.pHousing.z) - this.pHousing.y;
    if (pen <= 0) return 0;
    if (this.terrain.normalAt) this.terrain.normalAt(this.pHousing.x, this.pHousing.z, this.nBody);
    else this.nBody.copy(UP);
    const vn = this.vHousing.dot(this.nBody);
    let fn = BODY_K * pen + BODY_C * Math.max(0, -vn);
    if (fn > BODY_FMAX) fn = BODY_FMAX;
    if (fn <= 0) return 0;

    const nUp = this.nBody.dot(this.upWorld);
    const fUp = fn * nUp;
    // Normal remainder (perpendicular to body up) to the chassis.
    this.armVec.copy(this.pHousing).sub(this.position);
    this.fVec.copy(this.nBody).multiplyScalar(fn).addScaledVector(this.upWorld, -fUp);
    this.forceAccum.add(this.fVec);
    this.forceApp.add(this.fVec);
    this.torqueAccum.add(this.tmpA.copy(this.armVec).cross(this.fVec));
    // Scraping friction to the chassis, as body contacts do.
    this.tmpA.copy(this.vHousing).addScaledVector(this.nBody, -vn);
    const vTan = this.tmpA.length();
    if (vTan > 1e-4) {
      const ft = Math.min(BODY_MU * fn, BODY_CT * vTan);
      this.fVec.copy(this.tmpA).multiplyScalar(-ft / vTan);
      this.forceAccum.add(this.fVec);
      this.forceApp.add(this.fVec);
      this.torqueAccum.add(this.tmpB.copy(this.armVec).cross(this.fVec));
    }
    return fUp;
  }

  /** Empuja un punto del vehículo fuera de los obstáculos cilíndricos cercanos. */
  private applyObstacleContacts(p: THREE.Vector3, v: THREE.Vector3): void {
    const field = this.obstacles;
    if (!field) return;

    const count = field.near(p.x, p.z, this.nearObstacles);
    for (let i = 0; i < count; i++) {
      const o = this.nearObstacles[i];
      const dx = p.x - o.x;
      const dz = p.z - o.z;
      const r2 = dx * dx + dz * dz;
      if (r2 >= o.radius * o.radius || p.y > o.top) continue;

      const d = Math.sqrt(Math.max(r2, 1e-8));
      this.nBody.set(dx / d, 0, dz / d);

      const vn = v.x * this.nBody.x + v.z * this.nBody.z;
      let fn = OBST_K * (o.radius - d) + OBST_C * Math.max(0, -vn);
      if (fn > OBST_FMAX) fn = OBST_FMAX;
      if (fn <= 0) continue;

      this.armVec.copy(p).sub(this.position);
      this.fVec.copy(this.nBody).multiplyScalar(fn);
      this.forceAccum.add(this.fVec);
      this.forceApp.add(this.fVec);
      this.torqueAccum.add(this.tmpA.copy(this.armVec).cross(this.fVec));

      // Rozamiento tangencial: el coche no debe deslizar por la roca como si
      // estuviera engrasada.
      this.tmpA.set(v.x - this.nBody.x * vn, v.y, v.z - this.nBody.z * vn);
      const vTan = this.tmpA.length();
      if (vTan > 1e-4) {
        const ft = Math.min(OBST_MU * fn, OBST_CT * vTan);
        this.fVec.copy(this.tmpA).multiplyScalar(-ft / vTan);
        this.forceAccum.add(this.fVec);
        this.forceApp.add(this.fVec);
        this.torqueAccum.add(this.tmpA.copy(this.armVec).cross(this.fVec));
      }
    }
  }

  private isFiniteState(): boolean {
    const p = this.position;
    const v = this.velocity;
    const w = this.omega;
    const q = this.quaternion;
    return (
      Number.isFinite(p.x) &&
      Number.isFinite(p.y) &&
      Number.isFinite(p.z) &&
      Number.isFinite(v.x) &&
      Number.isFinite(v.y) &&
      Number.isFinite(v.z) &&
      Number.isFinite(w.x) &&
      Number.isFinite(w.y) &&
      Number.isFinite(w.z) &&
      Number.isFinite(q.x) &&
      Number.isFinite(q.y) &&
      Number.isFinite(q.z) &&
      Number.isFinite(q.w)
    );
  }

  private updateTelemetry(): void {
    const t = this.telemetry;

    // Ejes del cuerpo en el mundo: el cuaternión ya incluye cabeceo y alabeo,
    // así que la componente Y del eje derecho es exactamente el alabeo.
    const fwd = this.tmpA.copy(FORWARD).applyQuaternion(this.quaternion);
    const right = this.tmpB.copy(RIGHT).applyQuaternion(this.quaternion);

    // Aceleración sentida por el chasis (sin gravedad), en ejes del cuerpo
    t.gLong = this.forceApp.dot(fwd) / (this.sprungMass * GRAVITY);
    t.gLat = this.forceApp.dot(right) / (this.sprungMass * GRAVITY);

    // Cabeceo positivo = morro arriba · alabeo positivo = cae el lado derecho
    t.pitch = (Math.asin(Math.max(-1, Math.min(1, fwd.y))) * 180) / Math.PI;
    t.roll = (-Math.asin(Math.max(-1, Math.min(1, right.y))) * 180) / Math.PI;

    // Superficie bajo el centro del coche (para el HUD y la depuración):
    // center slot 4, evaluated once per substep (hits within this substep).
    const center = this.surfaceSlot(4, this.position.x, this.position.z);
    t.surface = center.trail !== null ? center.trail.kind : center.kind;

    for (let i = 0; i < this.cornerStates.length; i++) {
      const st = this.cornerStates[i];
      const w = t.wheels[i];
      w.travel = st.s * 1000;
      w.travelVel = st.sdot;
      w.slipRatio = st.kappa;
      w.slipAngle = (st.alpha * 180) / Math.PI;
      w.tireLoad = st.tireLoad;
      w.steer = (st.steer * 180) / Math.PI;
      w.camber = (st.camber * 180) / Math.PI;
      w.contact = st.contact;
    }
  }
}
