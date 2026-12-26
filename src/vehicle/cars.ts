/**
 * Los coches del garaje: cada uno con su geometría, masas y preset de
 * parámetros (el preset se aplica al ParamStore al cambiar de coche; el
 * usuario puede seguir ajustando después en el panel).
 *
 * - `sport`: Tesla Model 3 Long Range AWD (datos: 1847 kg, batalla 2,875 m,
 *   vías ~1,58 m, ~258 kW; el preset de potencia lo deja en ~250 kW).
 * - `offroad`: un 4x4 de estilo baja (alto, pesado, ruedas grandes, 4WD).
 * - `kwid`: Renault Kwid Outsider 1.0 SCe (E2-S2, research.md): 825 kg
 *   running weight, 61 % front, wheelbase 2.423 m, track 1.385 m, 165/70 R14
 *   (r 0.293 m unloaded), CoM 0.57 m; MacPherson front / twist-beam rear
 *   with soft springs (1.3 / 1.5 Hz), 77 % front brake bias (vented discs /
 *   drums), economy-tire grip (tireMu 0.70, longitudinal ×1.20), 34° lock
 *   for a 10 m kerb-to-kerb turning circle. Derivations: design §2.3, §4.
 * - `prado`: Toyota Land Cruiser Prado 250, 2.8 diesel TX-H (E2-S19): 2400 kg,
 *   wheelbase 2.850 m, independent double wishbones / live rear axle,
 *   8-speed automatic, permanent 4x4 with lockable centre differential and
 *   low range. Sources and estimates: docs/specs/e2-s19-prado/research.md.
 */
import * as THREE from 'three';
import {
  FRONT_KINEMATICS,
  REAR_KINEMATICS,
  KWID_MACPHERSON,
  KWID_TWIST_BEAM,
  BUMP_LIMIT,
  DROOP_LIMIT,
  BUMPSTOP_START,
  DROOPSTOP_START,
  STOP_STIFFNESS,
  type AxleKinematics,
} from './suspension';
import type { OutlineSpec } from './solidContacts';

export type CarId = 'sport' | 'offroad' | 'kwid' | 'jimny' | 'prado';

export interface CornerHardpoints {
  lateral: number; // |x| of the damper top mount [m]
  height: number; // y of the damper top mount, body frame [m]
  axleOffset: number; // z relative to the axle line [m] (− = fore, + = aft)
}
/**
 * Per-axle wheel travel (E2-S8 design §3.5). `s` is the compression from the
 * static position [m]; the legacy values are the `suspension.ts` constants.
 */
export interface TravelSpec {
  /** Hard limits of the wheel travel `s` [m]. */
  bump: number;
  droop: number;
  /** Where the progressive stops start [m]. */
  bumpStopStart: number;
  droopStopStart: number;
  /** Quadratic stop stiffness [N/m²]. */
  stopStiffness: number;
}
/** Rigid (solid) axle data (E2-S8 design §3.1); `null` = independent corners. */
export interface RigidAxleSpec {
  /** Whole unsprung assembly incl. wheels, brakes and housing [kg]. */
  axleMass: number;
  /** About the axle centre, longitudinal axis [kg·m²]. */
  rollInertia: number;
  /** Lateral spacing of the coil seats [m] (< track). */
  springBase: number;
  /** Diff-housing bottom below the axle centre [m]. */
  housingDrop: number;
  /** Lateral offset of the housing [m]. */
  housingX: number;
}
export interface CarSuspensionData {
  front: CornerHardpoints;
  rear: CornerHardpoints;
  /** Multiplier on the 0.1225 m base tire half-width. */
  tireWidthFactor: number;
  /** Per-axle kinematics (motion ratio, camber, roll centre, anti-geometry). */
  kinematics: { front: AxleKinematics; rear: AxleKinematics };
  /** Per-axle travel limits and stops (`LEGACY_TRAVEL` for the shared constants). */
  travel: { front: TravelSpec; rear: TravelSpec };
  /** Per-axle rigid-axle data (`LEGACY_RIGID` = both null: independent corners). */
  rigid: { front: RigidAxleSpec | null; rear: RigidAxleSpec | null };
}
/** Axle differential lock factor per axle (`splitAxleTorqueInto`); 0 = open. */
export interface DifferentialSpec {
  front: number;
  rear: number;
  /**
   * Kinematic open differential (E2-S8 T13b, ADR D29): the engine and
   * driveline inertia sits on each driven axle's carrier (the mean of its two
   * wheel speeds) instead of on each wheel, so the left/right difference mode
   * carries only the wheel inertia. Equal side-shaft torque then is limited by
   * what the lower-reaction wheel resists: a free wheel spins up and the grip
   * wheel gets ≈ 0 drive. Only meaningful with lock factors 0. Default false
   * (legacy split, bit-exact).
   */
  kinematicOpen: boolean;
}
export interface TransferRange {
  ratio: number;
  efficiency: number;
}
/** Transfer case with low range (E2-S8 design §4); `CarSpec.transfer` null = none. */
export interface TransferSpec {
  /** HUD and panel names of the three modes. */
  labels: readonly [string, string, string];
  /**
   * Share of the drive torque to the front axle in mode 0: 0 = rear drive
   * (part-time 2H), above 0 = an unlocked centre differential (full-time 4x4).
   * Modes 1 and 2 lock front to rear.
   */
  frontShare: number;
  /** Modes 0 and 1. */
  high: TransferRange;
  /** 4L. */
  low: TransferRange;
  /** Mode 0 ↔ 1 allowed below this speed [m/s]. */
  onTheFlyMaxSpeed: number;
  /** Into or out of 4L allowed below this speed [m/s]. */
  lowShiftMaxSpeed: number;
  /** ESP suspended in 4L (R42). */
  espOffInLow: boolean;
  /** ESP also suspended in mode 1: a locked centre passes its braking to both axles. */
  espOffLocked?: boolean;
  /** TCS may cut engine torque in 4L (false: brake-only, R41). */
  tcsTorqueCutInLow: boolean;
  /** Idle governor enabled in 4L (R21). */
  idleGovernorInLow: boolean;
}
/** Chassis integration data (E2-S8 design §3.7). */
export interface ChassisSpec {
  /**
   * 'sprung' (legacy): the chassis translates with the sprung mass only.
   * 'total': the component along body up uses the sprung mass, the rest the
   * total mass (the links carry the rigid axles horizontally with the body).
   */
  translationalMass: 'sprung' | 'total';
}
export type BodyBuilder = 'sport' | 'offroad' | 'boxy';
export type WheelStyle = 'spokes-lip' | 'steel-lugs';
/** `fitted`: body + wheels (+ rigid axles) shell (E2-S8 T10); `kwid` is its alias. */
export type ShellAttach = 'raw' | 'sport' | 'kwid' | 'fitted';
export interface ShellStep {
  loader: string;
  attach: ShellAttach;
}
export interface BoxyFallbackDimensions {
  bodyWidth: number;
  flareWidth: number;
  frontOverhang: number;
  rearOverhang: number;
  beltHeight: number;
  roofSkinHeight: number;
  /** Roof panel dimensions [m] and longitudinal center in the body frame. */
  roofPanel: { width: number; thickness: number; length: number; centerZ: number };
  windscreenBaseZ: number;
  windscreenTopZ: number;
  spareWidth: number;
}

interface CarVisualBase {
  wheelStyle: WheelStyle;
  paint: number; // hex
  rimColor: number; // hex
  springLen: number; // [m]
  suspHardY: number; // visual damper-top height, body frame [m]
  bodyShiftZ: number; // shell placement correction [m]
  shellChain: ShellStep[]; // external-asset attempts in order; [] = procedural-only
  /** Recolour the fitted shell's `Roof` material black (two-tone, E2-S8 §16). */
  blackRoof: boolean;
  /** Ink outline over the shell (stylised cars); false = realistic shading only. */
  outline: boolean;
}
export type CarVisualData = CarVisualBase & (
  | { bodyBuilder: Exclude<BodyBuilder, 'boxy'> }
  | { bodyBuilder: 'boxy'; fallback: BoxyFallbackDimensions }
);
export type EngineLoop = 'engine_offroad_loop' | 'engine_kwid_loop';

export interface EngineSpec {
  /** Full-load torque curve, [rpm, N·m] ascending; linear interpolation, clamped at ends. */
  torqueCurve: ReadonlyArray<readonly [number, number]>;
  idleRpm: number;
  /** Fuel cut: at/above it the throttle branch is skipped (legacy "redline"). */
  limiterRpm: number;
  /** Rpm clamp margin above the limiter (legacy 250). */
  overrevRpm: number;
  /** Closed-throttle drag, N·m per 1000 rpm (legacy 18). */
  engineBrakePerKrpm: number;
  /** Engine + flywheel + gearbox input [kg·m²], reflected through the gear (legacy 0). */
  inertia: number;
  /** brake > 0.3 && throttle < 0.05 → reflected inertia and engine brake off (legacy false). */
  declutchOnBrake: boolean;
  /**
   * Launch clutch: with the throttle applied and the wheels too slow, the
   * engine revs towards `idle + (rpm − idle)·throttle` at `rise` rpm/s and
   * drives through a slipping clutch. null = rpm tied to the wheels.
   */
  launch: { rpm: number; rise: number } | null;
  /** 4L idle governor (E2-S8 design §4.5); null = none (legacy). */
  idleGovernor: { maxThrottle: number; gain: number } | null;
}
export interface GearboxSpec {
  /** Forward gears, 1st first. */
  ratios: readonly number[];
  reverseRatio: number;
  finalDrive: number;
  /** Legacy 0.92. */
  efficiency: number;
  /** [throttle 0, throttle 1], linear in throttle. */
  shiftUpRpm: readonly [number, number];
  shiftDownRpm: readonly [number, number];
  /** Predicted-rpm guard (legacy 0). */
  hysteresisRpm: number;
  /** [s] (legacy 0.45). */
  cooldown: number;
  /** [s] of residual torque (legacy 0.15). */
  cutTime: number;
  /** Legacy 0.12. */
  cutResidual: number;
  /** [s] linear restore after the cut (legacy 0). */
  cutRamp: number;
  /** Cut on change of direction (legacy false). */
  reverseCut: boolean;
  /** Electronic top-speed limiter [m/s of the driven wheels]; absent = none. */
  speedLimit?: number;
  /** [m/s²]; 0 = off (legacy 0). */
  cruiseUpshiftAccel: number;
  /**
   * Load-aware upshift gate (legacy false): with throttle applied, an upshift
   * is only taken if the next gear, at the current throttle, still delivers
   * the estimated road load (no deceleration into a kickdown on a grade).
   */
  loadAwareUpshift: boolean;
}
export interface BrakeSpec {
  /** N·m total at full pedal (legacy 6400, × P.brakeStrength). */
  maxTorque: number;
  /** Share per front wheel (legacy 0.31). */
  shareFront: number;
  /** Share per rear wheel (legacy 0.19). */
  shareRear: number;
  /** N·m per rear wheel (legacy 4200). */
  handbrakeTorque: number;
}
export interface TireSpec {
  /** Longitudinal/lateral friction ratio (legacy 1). */
  muLongScale: number;
  /** Per-surface grip multiplier on the surface μ (A/T tyres); null = none (legacy). */
  surfaceGrip: { dirt: number; grass: number } | null;
  /** Relative mud grip in Cocora only; defaults to 1. */
  trailMudGrip?: number;
  /**
   * Rolling resistance [N per N of load] that really slows the car on the road
   * circuits (E2-S23). Absent = the shared term, which costs a rolling wheel
   * nothing; the trails of Cocora have their own.
   */
  rollingDrag?: number;
}
/** Hill descent control data (E2-S8 design §6.3). */
export interface HdcSpec {
  /** Target speeds in 4H / 4L [m/s]. */
  targetHigh: number;
  targetLow: number;
  /** Inactive at or above this speed [m/s]. */
  maxSpeed: number;
  /** Lowest transfer mode it works in (1 = not in rear drive). */
  minMode: 0 | 1;
  /** Engages only while descending steeper than this (sine of the grade). */
  minSinGrade: number;
  /** PI gains [pedal per m/s], [pedal per m] and integrator clamp [pedal]. */
  kp: number;
  ki: number;
  iMax: number;
  /** Pedal-equivalent brake cap. */
  brakeMax: number;
  /** Per-wheel braking slip cap below the ABS speed floor. */
  slipCap: number;
}
export interface AidsSpec {
  abs: { lockSlip: number; reapplySlip: number; releaseRate: number; applyRate: number; minSpeed: number };
  tcs: {
    /** Compare drive slip with the opposite wheel on the same axle. */
    brakeLsd?: boolean;
    slip: number;
    torqueGain: number;
    torqueDownRate: number;
    torqueUpRate: number;
    brakeGain: number;
    brakeMax: number;
    /** Electronic diff lock: fastest brake build-up on a free wheel [N·m/s]; absent = none. */
    brakeRate?: number;
    /** The engine cut stops at this share of the estimated tyre grip (default 0). */
    gripFloor?: number;
  };
  esp: {
    understeerGradient: number;
    muRef: number;
    minSpeed: number;
    osThr: number;
    osThrRel: number;
    betaMax: number;
    osGain: number;
    osBrakeMax: number;
    usThr: number;
    usThrRel: number;
    usGain: number;
    usBrakeMax: number;
    torqueFloor: number;
  };
  hsa: { minGrade: number; holdTime: number; holdTorque: number; releaseTime: number };
  /** Hill descent control; null = none. */
  hdc: HdcSpec | null;
}
/**
 * Engine synth layer (E2-S2 D18, generalised by E2-S8 design §7). The optional
 * fields default to the pre-E2-S8 constants in `gameAudio.ts`.
 */
export interface EngineSynthSpec {
  order: number;
  halfOrderMix: number;
  rockDepthIdle: number;
  gain: number;
  /** Harmonic amplitudes of the firing wave (default `FIRING_HARMONICS`). */
  harmonics?: readonly number[];
  /** Odd-harmonic emphasis (default 1.15). */
  oddEmphasis?: number;
  /** Sub-order oscillator at `fFire·subRatio` (default 1/3). */
  subRatio?: number;
  /** Low-pass cutoff `filterBase + filterPerRpm·rpm` [Hz] (default 600 + 0.6·rpm). */
  filterBase?: number;
  filterPerRpm?: number;
  /** Rpm where the idle rock fades out (default 3000). */
  rockFadeRpm?: number;
  /** Multiplier on the recorded loop's gain (default 1). */
  loopMix?: number;
}
export interface EngineAudioSpec {
  /** Legacy 900/6800/0.55/1.75. */
  rpmIdle: number;
  rpmMax: number;
  rateMin: number;
  rateSpan: number;
  /** 0 = no duck (legacy). */
  cutDuck: number;
  synth: EngineSynthSpec | null;
}
export interface HudSpec {
  tachMinRpm: number;
  tachMaxRpm: number;
  redZoneRpm: number | null;
}

// --- Legacy constants (design §2.2): exact transcription of the pre-E2-S2
// globals in drivetrain.ts, vehicle.ts, gameAudio.ts and panel.ts. Shared by
// reference wherever cars shared the globals. ---

export const LEGACY_ENGINE: EngineSpec = {
  torqueCurve: [
    [700, 130],
    [1200, 215],
    [2000, 285],
    [3000, 322],
    [4300, 340],
    [5200, 328],
    [6000, 298],
    [6800, 252],
    [7400, 190],
  ],
  idleRpm: 900,
  limiterRpm: 6800,
  overrevRpm: 250,
  engineBrakePerKrpm: 18,
  inertia: 0,
  declutchOnBrake: false,
  idleGovernor: null,
  launch: { rpm: 2600, rise: 9000 },
};

export const LEGACY_GEARBOX: GearboxSpec = {
  ratios: [3.55, 2.2, 1.6, 1.22, 1.0, 0.82],
  reverseRatio: 3.9,
  finalDrive: 3.62,
  efficiency: 0.92,
  shiftUpRpm: [6250, 6250],
  shiftDownRpm: [2350, 2350],
  hysteresisRpm: 0,
  cooldown: 0.45,
  cutTime: 0.15,
  cutResidual: 0.12,
  cutRamp: 0,
  reverseCut: false,
  cruiseUpshiftAccel: 0,
  loadAwareUpshift: false,
};

export const LEGACY_BRAKES: BrakeSpec = {
  maxTorque: 6400,
  shareFront: 0.31,
  shareRear: 0.19,
  handbrakeTorque: 4200,
};

export const LEGACY_TIRE: TireSpec = { muLongScale: 1, surfaceGrip: null };

/** The shared travel constants of `suspension.ts`, by reference (E2-S8 design §3.5). */
const LEGACY_AXLE_TRAVEL: TravelSpec = {
  bump: BUMP_LIMIT,
  droop: DROOP_LIMIT,
  bumpStopStart: BUMPSTOP_START,
  droopStopStart: DROOPSTOP_START,
  stopStiffness: STOP_STIFFNESS,
};
export const LEGACY_TRAVEL: { front: TravelSpec; rear: TravelSpec } = {
  front: LEGACY_AXLE_TRAVEL,
  rear: LEGACY_AXLE_TRAVEL,
};

/** Independent corners on both axles. */
export const LEGACY_RIGID: { front: RigidAxleSpec | null; rear: RigidAxleSpec | null } = {
  front: null,
  rear: null,
};

/** The shared limited-slip lock factor (`splitAxleTorqueInto` default 0.35). */
export const LEGACY_DIFF: DifferentialSpec = { front: 0.35, rear: 0.35, kinematicOpen: false };

/** Sprung-mass-only chassis translation. */
export const LEGACY_CHASSIS: ChassisSpec = { translationalMass: 'sprung' };

export const LEGACY_ENGINE_AUDIO: EngineAudioSpec = {
  rpmIdle: 900,
  rpmMax: 6800,
  rateMin: 0.55,
  rateSpan: 1.75,
  cutDuck: 0,
  synth: null,
};

export const LEGACY_HUD: HudSpec = { tachMinRpm: 0, tachMaxRpm: 6800, redZoneRpm: null };

/** The shared double-wishbone kinematics, referenced by identity. */
export const LEGACY_KINEMATICS: { front: AxleKinematics; rear: AxleKinematics } = {
  front: FRONT_KINEMATICS,
  rear: REAR_KINEMATICS,
};

/** Camera placement [m]. */
export interface CameraFraming {
  /** Lens of the bonnet view along the body, ahead of the windscreen. */
  hoodZ: number;
  /** Added to the chase camera's distance and height. */
  chaseBack: number;
  chaseUp: number;
  /** Distance of the start screen view. */
  showcase: number;
}

export interface CarSpec {
  id: CarId;
  /** Nombre corto para el menú y la insignia. */
  name: string;
  badge: string;
  blurb: string;
  /** Masa total [kg] (incluye masas no suspendidas). */
  mass: number;
  /** Altura del CdM sobre el suelo [m]. */
  comHeight: number;
  wheelbase: number;
  track: number;
  wheelRadius: number;
  unsprungFront: number;
  unsprungRear: number;
  /** Reparto de peso estático al eje delantero. */
  frontShare: number;
  wheelInertiaFront: number;
  wheelInertiaRear: number;
  /** Inercia del chasis [Ixx cabeceo, Iyy guiñada, Izz alabeo]. */
  inertia: [number, number, number];
  /** Resistencia aerodinámica Cd·A [m²] (el sedán es mucho más fino que el crossover alto). */
  dragArea: number;
  /** Apoyo aerodinámico Cl·A [m²] como fuerza hacia abajo (fondo plano vs carrocería alta). */
  liftArea: number;
  /** Camera framing of a long car; absent = the rig's own. */
  framing?: CameraFraming;
  /** Body box that meets trunks and boulders (E2-S17), from the real dimensions. */
  outline: OutlineSpec;
  /** Puntos bajos de la carrocería en el frame del cuerpo (anti-hundimiento). */
  chassisContacts: Array<[number, number, number]>;
  /** Altura del ojo del conductor para la cámara del capó [m, frame cuerpo]. */
  hoodY: number;
  /** Driver's eye [m, body frame] of a car with a modelled cabin; null: the view on board is the bonnet's. */
  driverEye: readonly [number, number, number] | null;
  /** Preset de parámetros que se aplica al elegir el coche. */
  preset: Record<string, number>;
  suspension: CarSuspensionData;
  visual: CarVisualData;
  engineLoop: EngineLoop | null; // null = silent EV
  engine: EngineSpec;
  gearbox: GearboxSpec;
  brakes: BrakeSpec;
  tire: TireSpec;
  /** Driver aids; null = none (every aid call site is skipped). */
  aids: AidsSpec | null;
  /** Axle differential lock factors (`LEGACY_DIFF` = the shared 0.35). */
  differential: DifferentialSpec;
  /** Part-time transfer case; null = fixed `driveBias` split (legacy). */
  transfer: TransferSpec | null;
  /** Chassis integration data (`LEGACY_CHASSIS`). */
  chassis: ChassisSpec;
  engineAudio: EngineAudioSpec;
  hud: HudSpec;
}

export const SPORT_CONTACTS: Array<[number, number, number]> = [
  [0, -0.445, 2.4],
  [-0.7, -0.425, 2.32],
  [0.7, -0.425, 2.32],
  [-0.95, -0.415, 0.9],
  [0.95, -0.415, 0.9],
  [-0.95, -0.415, -0.5],
  [0.95, -0.415, -0.5],
  [0, -0.435, -2.36],
  [-0.7, -0.425, -2.3],
  [0.7, -0.425, -2.3],
];

// El 4x4 pisa 16 cm más alto: los contactos suben con la carrocería y se
// ensanchan con las protecciones de bajos.
const OFFROAD_CONTACTS: Array<[number, number, number]> = [
  [0, -0.5, 2.1],
  [-0.66, -0.455, 2.04],
  [0.66, -0.455, 2.04],
  [-0.9, -0.475, 0.85],
  [0.9, -0.475, 0.85],
  [-0.9, -0.475, -0.45],
  [0.9, -0.475, -0.45],
  [0, -0.465, -2.1],
  [-0.66, -0.455, -2.04],
  [0.66, -0.455, -2.04],
];

/**
 * Kwid Outsider low points, body frame from the CoM (design §4.3): settled
 * ground at y ≈ −0.557; sills give the 185 mm OEM clearance (R13); bumper
 * corners follow the 24.1° approach / 41.7° departure lines from the
 * 704 / 604 mm overhangs (front tip z +1.649, rear tip z −2.082).
 */
const KWID_CONTACTS: Array<[number, number, number]> = [
  [0, -0.29, 1.55],
  [-0.55, -0.31, 1.5],
  [0.55, -0.31, 1.5],
  [-0.72, -0.37, 0.45],
  [0.72, -0.37, 0.45],
  [-0.72, -0.37, -0.4],
  [0.72, -0.37, -0.4],
  [0, -0.26, -1.8],
  [-0.55, -0.14, -1.95],
  [0.55, -0.14, -1.95],
];

/** Kwid per-axle kinematics (R16): MacPherson front, twist-beam rear. */
export const KWID_KINEMATICS: { front: AxleKinematics; rear: AxleKinematics } = {
  front: KWID_MACPHERSON,
  rear: KWID_TWIST_BEAM,
};

/**
 * Kwid brakes (R21): ventilated front discs, rear drums; 77 % front bias
 * (2 × 0.385). Handbrake acts on the light rear drums.
 */
export const KWID_BRAKES: BrakeSpec = {
  maxTorque: 3600,
  shareFront: 0.385,
  shareRear: 0.115,
  handbrakeTorque: 1500,
};

/** Economy 165/70 R14: braking peaks above steady cornering (design §4.6, R19/R22). */
export const KWID_TIRE: TireSpec = { muLongScale: 1.15, surfaceGrip: null };

/**
 * Kwid driver aids (design §5): ABS and hill-start assist are standard on the
 * real car; TCS and ESP values are the design starting points (wired in T9),
 * calibrated in T17 (ESP `muRef` tied to the measured K12 limit).
 */
export const KWID_AIDS: AidsSpec = {
  // Two-threshold pressure modulator around the Pacejka peak (KAPPA_PEAK 0.115).
  abs: { lockSlip: 0.14, reapplySlip: 0.07, releaseRate: 60, applyRate: 3, minSpeed: 1.39 },
  tcs: { slip: 0.1, torqueGain: 4, torqueDownRate: 20, torqueUpRate: 2.5, brakeGain: 4000, brakeMax: 600, gripFloor: 0.85 },
  esp: {
    // Measured (T9): ESP-off ramp-steer at 60 km/h, 0.26–0.39 g → 0.00089–0.00096
    // rad/(m/s²); the design's 0.0015 estimate read the near-neutral car as oversteer.
    understeerGradient: 0.0009,
    // T17: the model's measured dry limit (K12 0.75 g at tireMu 0.74). At 1.0 the
    // reference asked for more yaw than the tires give, so understeer braking
    // on the inner rear (not ABS-modulated) locked it on grass (K15).
    muRef: 0.75,
    minSpeed: 4.17,
    osThr: 0.06,
    osThrRel: 0.12,
    betaMax: 0.1,
    osGain: 6000,
    osBrakeMax: 1800,
    usThr: 0.1,
    usThrRel: 0.3,
    usGain: 3000,
    usBrakeMax: 700,
    torqueFloor: 0.3,
  },
  // Holds up to ≈ 45 % grade (825·g·0.2·0.293 = 474 N·m at 20 %), 2 s (R26).
  hsa: { minGrade: 0.05, holdTime: 2.0, holdTorque: 1200, releaseTime: 0.2 },
  hdc: null,
};

/**
 * Kwid 1.0 SCe (B4D, 3-cyl, gasoline) full-load curve [rpm, N·m] (design §2.3):
 * peak 92 N·m at 4250 rpm, 86.8 N·m at 5500 rpm → 49.99 kW peak power (R2/R3);
 * 4000–5500 rpm stays within 0.94 of the peak. Absolute N·m: `enginePower` 1.0.
 * Below 4000 rpm the curve is a port-injected NA 3-cyl shape (≈ 77 % of peak
 * at 2500, 83 % at 3000; T17 calibration against K7, R12).
 */
export const KWID_ENGINE: EngineSpec = {
  torqueCurve: [
    [850, 55],
    [1500, 61],
    [2000, 66],
    [2500, 71],
    [3000, 76.5],
    [3500, 83],
    [4000, 89.5],
    [4250, 92],
    [4500, 91.5],
    [5000, 89.5],
    [5500, 86.8],
    [6000, 78],
    [6200, 74],
    [6700, 55],
  ],
  idleRpm: 850, // R4 estimate (not published)
  limiterRpm: 6200, // R4 estimate (not published)
  overrevRpm: 150,
  engineBrakePerKrpm: 3.5, // ~20 N·m closed-throttle drag at 6000 rpm (1.0 L)
  inertia: 0.15, // flywheel + clutch 0.11, crank/pistons 0.02, gearbox input 0.02
  declutchOnBrake: true,
  idleGovernor: null,
  launch: { rpm: 2200, rise: 9000 },
};

/**
 * Kwid 5-speed manual transaxle (OEM ratios, R5), shifted automatically with a
 * manual-style torque cut (R7: 0.20 s open + 0.10 s ramp → 0.25 s below 50 %).
 * Shift map (R6): full-throttle upshift at 5900 rpm (300 under the limiter);
 * full-throttle kickdown at 2600 rpm, not design §2.3's 3000: with the 500 rpm
 * hysteresis guard the post-upshift rpm into 2nd (5900 · 2.048/3.769 = 3206)
 * must clear 2600 + 500, otherwise 1st sits on the limiter. The 500 rpm guard
 * keeps 4th↔5th from hunting at 60 km/h.
 */
export const KWID_GEARBOX: GearboxSpec = {
  ratios: [3.769, 2.048, 1.29, 0.949, 0.791],
  reverseRatio: 3.09,
  finalDrive: 4.214,
  efficiency: 0.88, // FWD manual transaxle + CV joints (T17: §4.7 range floor)
  shiftUpRpm: [2400, 5900],
  shiftDownRpm: [1300, 2600],
  hysteresisRpm: 500,
  cooldown: 0.6,
  cutTime: 0.2,
  cutResidual: 0,
  cutRamp: 0.1,
  reverseCut: true,
  cruiseUpshiftAccel: 0.25, // R11: take 5th once 4th stops pulling
  loadAwareUpshift: true, // R6: no upshift hunting on grades
};

/**
 * Jimny body/frame low points, body frame from the CoM (design §3.6). First
 * estimate with the settled ground at y ≈ −0.64: bumper corners on the 37° /
 * 49° approach / departure lines from the contact patches (overhangs 0.60 /
 * 0.63 m from the axles at z +1.0125 / −1.2375), frame rails at the 28°
 * breakover clearance (L/2)·tan 14° = 0.28 m at mid-wheelbase. Verified by
 * J13 once the rigid axles land (T8).
 */
const JIMNY_CONTACTS: Array<[number, number, number]> = [
  [0, -0.19, 1.61],
  [-0.55, -0.19, 1.58],
  [0.55, -0.19, 1.58],
  [-0.45, -0.36, 0.3],
  [0.45, -0.36, 0.3],
  [-0.45, -0.36, -0.1125],
  [0.45, -0.36, -0.1125],
  [-0.45, -0.36, -0.55],
  [0.45, -0.36, -0.55],
  [0, 0.08, -1.86],
  [-0.55, 0.08, -1.83],
  [0.55, 0.08, -1.83],
];

/**
 * Jimny rigid-axle link kinematics (design §2.2): coil directly on the axle
 * (motion ratio 1, no camber curve), roll centre at the Panhard / lateral-link
 * height (0.43 / 0.46, 2 cm under the §2.2 start for the J14 roll gradient),
 * trailing-link anti-dive / anti-squat.
 */
const JIMNY_KINEMATICS: { front: AxleKinematics; rear: AxleKinematics } = {
  front: { motionRatio: 1, motionRatioSlope: 0, camberStatic: 0, camberGain: 0, rollCenter: 0.43, antiGeometry: 0.25 },
  rear: { motionRatio: 1, motionRatioSlope: 0, camberStatic: 0, camberGain: 0, rollCenter: 0.46, antiGeometry: 0.35 },
};

/**
 * Jimny travel (design §3.5, R30). T8 first pass against J12 (front lift
 * 300–420 mm, rear 380–500 mm): front +0.10/−0.11 and rear droop −0.13 gave
 * 451 mm at the front, so front +0.09/−0.085 and rear droop −0.115. Stops
 * engage 30 mm before each hard limit. Final tuning in T15.
 */
const JIMNY_TRAVEL: { front: TravelSpec; rear: TravelSpec } = {
  front: { bump: 0.09, droop: -0.085, bumpStopStart: 0.06, droopStopStart: -0.055, stopStiffness: 3.2e6 },
  rear: { bump: 0.11, droop: -0.115, bumpStopStart: 0.08, droopStopStart: -0.085, stopStiffness: 3.2e6 },
};

/**
 * Jimny rigid axles (design §2.2, R27–R29): whole unsprung assembly (wheels
 * 2 × 22 kg, hubs/brakes, housing, shafts); diff housing 0.125 m below the
 * axle centre (0.335 − 0.21, R29), offset 0.12 m on the front axle.
 * springBase 0.90 (design §3.8 lever; 0.95 gave a J14 roll gradient of only
 * 1.13 × the Kwid's).
 */
const JIMNY_RIGID: { front: RigidAxleSpec | null; rear: RigidAxleSpec | null } = {
  front: { axleMass: 97, rollInertia: 38, springBase: 0.9, housingDrop: 0.125, housingX: 0.12 },
  rear: { axleMass: 88, rollInertia: 34, springBase: 0.9, housingDrop: 0.125, housingX: 0 },
};

/**
 * Jimny K15B 1.5 L NA inline-4 full-load curve [rpm, N·m] (design §4.1, R2–R4):
 * peak 130 N·m @ 4000 rpm, 75.0 kW @ 6000 rpm. T15 (J3): the points below
 * 3000 rpm sit +5 % over the §4.1 start (2500 rpm +3 % to keep the curve
 * monotonic into 3000), the long-stroke VVT mid-range; T(2000)/T_peak 0.856.
 */
const JIMNY_ENGINE: EngineSpec = {
  torqueCurve: [
    [800, 92.4],
    [1500, 102.9],
    [2000, 111.3],
    [2500, 116.4],
    [3000, 120],
    [3500, 126],
    [4000, 130],
    [4500, 129],
    [5000, 127],
    [5500, 124],
    [6000, 119.4],
    [6400, 108],
    [6800, 80],
  ],
  idleRpm: 800, // R4 estimate (not published)
  limiterRpm: 6400, // R4 estimate (not published)
  overrevRpm: 150,
  engineBrakePerKrpm: 15, // ≈ 30 N·m at 2000 rpm: 30 % 4L descent < 8 km/h (design §4.5, calibrated by J9)
  inertia: 0.19, // 1.5 L flywheel + clutch, crank/pistons, gearbox input (R9)
  declutchOnBrake: true,
  // 4L idle governor (R21, design §4.5): ≈ 2.8 km/h crawl in 1L with no pedals.
  idleGovernor: { maxThrottle: 0.5, gain: 2.0 },
  launch: { rpm: 2400, rise: 9000 },
};

/**
 * Jimny 5-speed manual (OEM ratios, R5) shifted automatically with the Kwid's
 * manual-style cut (R7). Full-throttle upshift at 6100 rpm (300 under the
 * limiter); post-upshift rpm into 2nd 6100 · 2.304/4.425 = 3176 clears the
 * 2600 kickdown + 500 hysteresis guard (Kwid map pattern).
 */
const JIMNY_GEARBOX: GearboxSpec = {
  ratios: [4.425, 2.304, 1.674, 1.19, 1.0],
  reverseRatio: 5.151,
  finalDrive: 4.09,
  efficiency: 0.88, // ladder-frame driveline with a transfer case (T15: research top-speed check ≈ 0.88)
  shiftUpRpm: [2200, 6100],
  shiftDownRpm: [1200, 2600],
  hysteresisRpm: 500,
  cooldown: 0.6,
  cutTime: 0.2,
  cutResidual: 0,
  cutRamp: 0.1,
  reverseCut: true,
  cruiseUpshiftAccel: 0.25,
  loadAwareUpshift: true,
};

/**
 * Prado underbody and bumpers, body frame from the CoM with the ground at
 * y = −0.74, read off `prado_body.glb`: 32° approach and 22° departure from
 * the tyre contacts (Toyota UK), 25° breakover at the frame, side steps.
 */
const PRADO_CONTACTS: Array<[number, number, number]> = [
  [0, -0.27, 2.12],
  [-0.6, -0.26, 2.1],
  [0.6, -0.26, 2.1],
  [-0.4, -0.42, 1.55],
  [0.4, -0.42, 1.55],
  [-0.9, -0.38, 0.45],
  [0.9, -0.38, 0.45],
  [-0.45, -0.42, 0.1],
  [0.45, -0.42, 0.1],
  [-0.45, -0.42, -0.45],
  [0.45, -0.42, -0.45],
  [-0.9, -0.38, -0.95],
  [0.9, -0.38, -0.95],
  [0, -0.4, -2.35],
  [-0.55, -0.4, -2.35],
  [0.55, -0.4, -2.35],
  [-0.85, -0.3, -2.6],
  [0.85, -0.3, -2.6],
];

/** Prado kinematics: coil-over double wishbones in front, coils on the live rear axle. */
const PRADO_KINEMATICS: { front: AxleKinematics; rear: AxleKinematics } = {
  front: { motionRatio: 0.7, motionRatioSlope: -0.04, camberStatic: -0.004, camberGain: -0.35, rollCenter: 0.1, antiGeometry: 0.25 },
  rear: { motionRatio: 1, motionRatioSlope: 0, camberStatic: 0, camberGain: 0, rollCenter: 0.42, antiGeometry: 0.3 },
};

const PRADO_TRAVEL: { front: TravelSpec; rear: TravelSpec } = {
  front: { bump: 0.1, droop: -0.1, bumpStopStart: 0.065, droopStopStart: -0.07, stopStiffness: 6e6 },
  rear: { bump: 0.12, droop: -0.14, bumpStopStart: 0.085, droopStopStart: -0.11, stopStiffness: 5e6 },
};

/**
 * Live rear axle with wheels, brakes and differential; the housing bottom sits
 * 0.175 m below the axle centre, which leaves the published 215 mm.
 */
const PRADO_RIGID: { front: RigidAxleSpec | null; rear: RigidAxleSpec | null } = {
  front: null,
  rear: { axleMass: 200, rollInertia: 78, springBase: 1.05, housingDrop: 0.175, housingX: 0 },
};

/**
 * 1GD-FTV 2.8 turbo diesel [rpm, N·m]: 500 N·m from 1600 to 2800 rpm and
 * 150 kW from 3000 to 3400 rpm (Toyota). Off-peak points are estimates.
 */
const PRADO_ENGINE: EngineSpec = {
  torqueCurve: [
    [750, 250],
    [1000, 310],
    [1300, 420],
    [1600, 500],
    [2800, 500],
    [3000, 477],
    [3400, 421],
    [3800, 355],
    [4200, 270],
    [4500, 180],
  ],
  idleRpm: 750,
  limiterRpm: 4200,
  overrevRpm: 150,
  engineBrakePerKrpm: 24,
  inertia: 0.35,
  declutchOnBrake: true,
  // Creep in low range, about 4 km/h in 1st with no pedals.
  idleGovernor: { maxThrottle: 0.3, gain: 1.6 },
  // Stands in for the torque converter at full throttle.
  launch: { rpm: 2100, rise: 6000 },
};

/** Direct Shift 8AT ratios and final drive (Toyota Japan / UK specifications). */
const PRADO_GEARBOX: GearboxSpec = {
  ratios: [4.413, 2.808, 1.95, 1.511, 1.274, 1.0, 0.793, 0.651],
  reverseRatio: 3.645,
  finalDrive: 3.583,
  efficiency: 0.83, // converter and permanent four-wheel drive losses
  shiftUpRpm: [1700, 3700],
  shiftDownRpm: [1050, 1900],
  hysteresisRpm: 200,
  cooldown: 0.45,
  cutTime: 0.08,
  cutResidual: 0.4,
  cutRamp: 0.12,
  reverseCut: true,
  speedLimit: 173 / 3.6, // at the wheels: the car settles at 169 km/h
  cruiseUpshiftAccel: 0.25,
  loadAwareUpshift: true,
};

export const CARS: Record<CarId, CarSpec> = {
  sport: {
    id: 'sport',
    name: 'Tesla Model 3',
    badge: '⚡ Tesla · total',
    blurb: 'Berlina eléctrica de tracción total. Pesada, baja y con patada instantánea.',
    mass: 1840,
    comHeight: 0.5,
    wheelbase: 2.87,
    track: 1.6,
    wheelRadius: 0.34,
    unsprungFront: 50,
    unsprungRear: 52,
    frontShare: 0.48,
    wheelInertiaFront: 1.6,
    wheelInertiaRear: 1.7,
    inertia: [2800, 3400, 800],
    dragArea: 0.52, // Cd 0,219 × ~2,35 m² frontales
    liftArea: 0.55, // fondo plano + difusor: apoyo estable a velocidad
    outline: { halfWidth: 0.93, front: 2.42, rear: -2.38, bottom: -0.36, top: 0.94 },
    chassisContacts: SPORT_CONTACTS,
    hoodY: 1.05,
    driverEye: null,
    preset: {
      fSpring: 40,
      fBump: 3600,
      fRebound: 5550,
      fArb: 20,
      fPreload: 0,
      rSpring: 52,
      rBump: 3350,
      rRebound: 5250,
      rArb: 15,
      rPreload: 0,
      tireMu: 1.05,
      tireVertStiff: 240,
      tireVertDamp: 700,
      tireLoadSens: 0.15,
      enginePower: 1.65,
      // D13 retune: 0.5 → 0.57. With the rotation term counted once the
      // big grass power drift recovered only by artificial yaw damping; a
      // touch more front drive keeps the counter-steer recovery (T7a).
      driveBias: 0.57,
      brakeStrength: 1.15,
      steerLock: 32,
    },
    suspension: {
      front: { lateral: 0.52, height: 0.16, axleOffset: -0.1 },
      rear: { lateral: 0.54, height: 0.18, axleOffset: 0.1 },
      tireWidthFactor: 1.0,
      kinematics: LEGACY_KINEMATICS,
      travel: LEGACY_TRAVEL,
      rigid: LEGACY_RIGID,
    },
    visual: {
      bodyBuilder: 'sport',
      wheelStyle: 'spokes-lip',
      paint: 0x2456d0,
      rimColor: 0xb9c2cc,
      springLen: 0.36,
      suspHardY: 0.17,
      bodyShiftZ: 0,
      shellChain: [
        { loader: 'loadTeslaBody', attach: 'raw' },
        { loader: 'loadSportBody', attach: 'sport' },
      ],
      blackRoof: false,
      outline: true,
    },
    engineLoop: null,
    engine: LEGACY_ENGINE,
    gearbox: LEGACY_GEARBOX,
    brakes: LEGACY_BRAKES,
    tire: LEGACY_TIRE,
    aids: null,
    differential: LEGACY_DIFF,
    transfer: null,
    chassis: LEGACY_CHASSIS,
    engineAudio: LEGACY_ENGINE_AUDIO,
    hud: LEGACY_HUD,
  },
  offroad: {
    id: 'offroad',
    name: 'Todoterreno 4x4',
    badge: '🛻 Todoterreno · 4x4',
    blurb: 'Pick-up de rally-raid. Alto, blando y con tracción total.',
    mass: 1850,
    comHeight: 0.68,
    wheelbase: 2.9,
    track: 1.78,
    wheelRadius: 0.42,
    unsprungFront: 58,
    unsprungRear: 62,
    frontShare: 0.5,
    wheelInertiaFront: 2.4,
    wheelInertiaRear: 2.6,
    inertia: [2900, 3500, 850],
    dragArea: 0.95, // pick-up alta de rally-raid: un ladrillo
    liftArea: 0.4,
    outline: { halfWidth: 1.02, front: 2.14, rear: -2.24, bottom: -0.45, top: 1.1 },
    chassisContacts: OFFROAD_CONTACTS,
    hoodY: 1.45,
    driverEye: null,
    preset: {
      fSpring: 24,
      fBump: 2800,
      fRebound: 4300,
      fArb: 6, // D13 retune (T7a): 8 → 6, total roll stiffness kept (6 + 10)
      fPreload: 12,
      rSpring: 27,
      rBump: 2700,
      rRebound: 4100,
      rArb: 10, // D13 retune (T7a): 8 → 10, restores mid-corner understeer
      rPreload: 12,
      tireMu: 0.95,
      tireVertStiff: 170,
      tireVertDamp: 900,
      tireLoadSens: 0.15,
      enginePower: 1.15,
      driveBias: 0.5,
      brakeStrength: 1.1,
      steerLock: 30, // D13 retune (T7a): 38 → 30, pickup-like lock; was 38 to
      // compensate the doubled turning slip
    },
    suspension: {
      front: { lateral: 0.52, height: 0.16, axleOffset: -0.1 },
      rear: { lateral: 0.54, height: 0.18, axleOffset: 0.1 },
      tireWidthFactor: 1.22,
      kinematics: LEGACY_KINEMATICS,
      travel: LEGACY_TRAVEL,
      rigid: LEGACY_RIGID,
    },
    visual: {
      bodyBuilder: 'offroad',
      wheelStyle: 'steel-lugs',
      paint: 0xc96a1e,
      rimColor: 0x3a3f45,
      springLen: 0.44,
      suspHardY: 0.3,
      bodyShiftZ: 0,
      shellChain: [],
      blackRoof: false,
      outline: true,
    },
    engineLoop: 'engine_offroad_loop',
    engine: LEGACY_ENGINE,
    gearbox: LEGACY_GEARBOX,
    brakes: LEGACY_BRAKES,
    tire: LEGACY_TIRE,
    aids: null,
    differential: LEGACY_DIFF,
    transfer: null,
    chassis: LEGACY_CHASSIS,
    engineAudio: LEGACY_ENGINE_AUDIO,
    hud: LEGACY_HUD,
  },
  kwid: {
    id: 'kwid',
    name: 'Kwid Outsider',
    badge: '🚗 Kwid · delantera',
    blurb: 'Crossover urbano de tracción delantera. Ligero y ágil.',
    mass: 825, // OEM running weight, Outsider (R13)
    comHeight: 0.57, // settles to ≈ 0.557 m on the tires (≈ 0.38 × 1.481 m height)
    wheelbase: 2.423,
    track: 1.385, // one value for 1387 / 1382 mm (R13 ±3 %)
    wheelRadius: 0.293, // 165/70 R14 unloaded; loaded ≈ 0.280 m via tireVertStiff (R15)
    unsprungFront: 28, // wheel+tire 14, knuckle/hub/disc/caliper 9, strut/arm/shaft 5
    unsprungRear: 25, // wheel+tire 14, drum/hub 6, beam share 5
    frontShare: 0.61, // transverse engine ahead of a short wheelbase (R14)
    wheelInertiaFront: 0.55, // R9: 165/70 R14 on steel + cover, disc (design §4.1)
    wheelInertiaRear: 0.5, // drum
    inertia: [850, 1000, 270], // pitch / yaw / roll scaled from the Tesla (design §4.2)
    // Cd ≈ 0.40 × ≈ 2.0 m² (R11, T17). Above the 0.74 estimate because the
    // shared rolling-resistance term dissipates nothing on rolling wheels, so
    // drag alone sets vmax (K6).
    dragArea: 0.8,
    liftArea: -0.1, // tall body, no flat floor: slight lift
    outline: { halfWidth: 0.79, front: 1.65, rear: -2.08, bottom: -0.37, top: 0.92 },
    chassisContacts: KWID_CONTACTS,
    hoodY: 1.17,
    driverEye: null,
    preset: {
      // Ride 1.31 / 1.50 Hz, ζ ≈ 0.35 bump / 0.55 rebound, roll ≈ 5.3°/g (design §4.4)
      fSpring: 17.5,
      fBump: 1500,
      fRebound: 2350,
      fArb: 3.5,
      fPreload: 0,
      rSpring: 16,
      rBump: 1200,
      rRebound: 1850,
      rArb: 2.5, // twist-beam torsion
      rPreload: 0,
      tireMu: 0.74, // economy 165 tire: 0.70–0.90 g lateral limit (R19)
      tireVertStiff: 185,
      tireVertDamp: 600,
      tireLoadSens: 0.15,
      enginePower: 1.0, // KWID_ENGINE is in absolute N·m
      driveBias: 1,
      brakeStrength: 1.0,
      steerLock: 34, // 10 m kerb-to-kerb turning circle (design §4.5, R18)
      aidAbs: 1, // ABS, TCS and ESP default ON, as on the real car (R27)
      aidTcs: 1,
      aidEsp: 1,
    },
    suspension: {
      // Derived from track/2 = 0.6925 m (design §4.4), not copied from the Tesla.
      front: { lateral: 0.59, height: 0.27, axleOffset: -0.04 },
      rear: { lateral: 0.55, height: 0.14, axleOffset: -0.05 },
      tireWidthFactor: 1.0,
      kinematics: KWID_KINEMATICS,
      travel: LEGACY_TRAVEL,
      rigid: LEGACY_RIGID,
    },
    visual: {
      bodyBuilder: 'sport',
      wheelStyle: 'spokes-lip',
      paint: 0xa8161c, // Vermelho Fogo, same sRGB as the GLB `Paint` material (R32)
      rimColor: 0xb9c2cc,
      springLen: 0.36,
      suspHardY: 0.17,
      bodyShiftZ: 0, // fitted body is aligned to the physics hubs
      shellChain: [
        { loader: 'loadKwidShell', attach: 'kwid' },
        { loader: 'loadKwidProceduralBody', attach: 'sport' },
      ],
      blackRoof: false,
      outline: true,
    },
    engineLoop: 'engine_kwid_loop',
    engine: KWID_ENGINE,
    gearbox: KWID_GEARBOX,
    brakes: KWID_BRAKES,
    tire: KWID_TIRE,
    aids: KWID_AIDS,
    differential: LEGACY_DIFF,
    transfer: null,
    chassis: LEGACY_CHASSIS,
    engineAudio: {
      rpmIdle: 850,
      rpmMax: 6200,
      rateMin: 850 / 2400,
      rateSpan: 5350 / 2400,
      cutDuck: 0.55,
      synth: { order: 1.5, halfOrderMix: 0.35, rockDepthIdle: 0.5, gain: 0.5 },
    },
    hud: { tachMinRpm: 850, tachMaxRpm: 6200, redZoneRpm: 5600 },
  },
  jimny: {
    id: 'jimny',
    name: 'Jimny',
    badge: '🚙 Jimny · 4x4',
    blurb: 'Todoterreno compacto con chasis de largueros, ejes rígidos y reductora. Lento en asfalto, imparable en el monte.',
    mass: 1095, // OEM kerb weight (R24)
    comHeight: 0.65, // tall ladder-frame body (R25)
    wheelbase: 2.25,
    track: 1.4, // within ±2 % of both 1395 / 1405 mm (R24)
    wheelRadius: 0.3465, // 195/80 R15 unloaded; loaded ≈ 0.335 m via tireVertStiff 190 (R26)
    unsprungFront: 48.5, // half the 97 kg front axle assembly (design §2.2)
    unsprungRear: 44, // half the 88 kg rear axle assembly
    frontShare: 0.55, // R25
    wheelInertiaFront: 1.2, // R9: 195/80 R15 on steel (≈ 22 kg) plus disc, heavier than the Kwid's 0.55
    wheelInertiaRear: 1.15, // drum
    inertia: [880, 950, 330], // sprung box estimate × 0.75, engine and frame long and low (design §3.8)
    dragArea: 1.3, // Cd·A (R11): top of the research 1.15–1.30 envelope; J5 ≈ 146.8 km/h (T15)
    liftArea: -0.15, // tall, boxy body: slight lift
    outline: { halfWidth: 0.82, front: 1.61, rear: -1.9, bottom: -0.34, top: 1.07 },
    chassisContacts: JIMNY_CONTACTS,
    hoodY: 1.4,
    driverEye: [0.335, 0.81, -0.46], // 1.46 m above the ground, over the left seat (E2-S18)
    preset: {
      // Ride ≈ 1.42 / 1.50 Hz with the coil on the axle (design §3.8)
      fSpring: 20,
      fBump: 1900,
      fRebound: 3000,
      fArb: 0, // none published (design §2.2)
      fPreload: 0,
      rSpring: 18,
      rBump: 1600,
      rRebound: 2550,
      rArb: 0,
      rPreload: 0,
      tireMu: 0.82, // 195/80 R15 A/T: ≈ 0.70 g on the asphalt skidpad (R34 0.65–0.80, J16, T15)
      tireVertStiff: 190,
      tireVertDamp: 750,
      tireLoadSens: 0.15,
      enginePower: 1.0, // JIMNY_ENGINE is in absolute N·m
      driveBias: 0, // unused: the transfer case sets the split (hidden in the panel, R63)
      brakeStrength: 1.0,
      steerLock: 32, // ≈ 9.9 m kerb-to-kerb (R33 10.0 ± 0.5, J15; geometry 31.6°, T15)
      aidAbs: 1,
      aidTcs: 1,
      aidEsp: 1,
      aidHdc: 0, // the real HDC is a push-button that starts off (R45)
    },
    suspension: {
      // Coil seats at ±springBase/2 on the axles (design §3.2).
      front: { lateral: 0.475, height: 0.2, axleOffset: 0 },
      rear: { lateral: 0.475, height: 0.2, axleOffset: 0 },
      tireWidthFactor: 1.1, // 195/80 R15 A/T: chunky sidewall (visual only)
      kinematics: JIMNY_KINEMATICS,
      travel: JIMNY_TRAVEL,
      rigid: JIMNY_RIGID,
    },
    visual: {
      // Procedural Jimny (R55 fallback) until the fitted shell attaches (T10).
      bodyBuilder: 'boxy',
      fallback: {
        bodyWidth: 1.475, flareWidth: 1.645,
        frontOverhang: 0.60, rearOverhang: 0.63, // from axles to bumper faces
        beltHeight: 1.13, roofSkinHeight: 1.695, // above ground
        roofPanel: { width: 1.38, thickness: 0.045, length: 1.98, centerZ: -0.83 },
        windscreenBaseZ: 0.36, windscreenTopZ: 0.16, // body frame
        spareWidth: 0.195,
      },
      wheelStyle: 'steel-lugs',
      paint: 0x33442b, // Jungle Green, the model's `Paint` sRGB (scripts/jimny_build.py, R51)
      rimColor: 0x3a3f45,
      springLen: 0.44,
      suspHardY: 0.3,
      bodyShiftZ: 0, // the shell's arches already sit on the physical hubs
      shellChain: [{ loader: 'loadJimnyShell', attach: 'fitted' }],
      blackRoof: false, // two-tone roof decided at the functional review (R51)
      outline: false, // realistic shell (D47)
    },
    engineLoop: 'engine_kwid_loop', // CC0 4-cylinder recording (design §7, D21)
    engine: JIMNY_ENGINE,
    gearbox: JIMNY_GEARBOX,
    brakes: { maxTorque: 5000, shareFront: 0.34, shareRear: 0.16, handbrakeTorque: 1800 }, // 68 % front (R38)
    // A/T (R34). Dirt 1.18 → 1.22 in T15: at vehicle level the RWD, tall Jimny
    // keeps less of its tyre μ on dirt than the Kwid (factor 1.0 would give
    // ×0.93 of the Kwid's dirt ratio), so 1.18 measured ×1.097 < the J16 ×1.10.
    tire: { muLongScale: 1.1, surfaceGrip: { dirt: 1.22, grass: 1.22 }, trailMudGrip: 1.60 },
    // Kwid aids for now (own objects); the Jimny block lands in T13.
    aids: {
      abs: { ...KWID_AIDS.abs }, // Kwid R23 behaviour in every mode (R40)
      // Brake LSD (R41, design §6.1): 1L wheel torque reaches ≈ 1 kN·m per wheel.
      // brakeGain 2400 (ADR D32): with the kinematic open diff the spinning
      // wheel's difference mode carries only its own inertia, so the explicit
      // per-step loop gain brakeGain·dt·R/(I_w·vRef) must stay < 2 (6000 gave ≈ 4.8).
      tcs: { ...KWID_AIDS.tcs, brakeLsd: true, slip: 0.12, brakeGain: 2400, brakeMax: 1500, brakeRate: 12000, gripFloor: 0.85 },
      esp: { ...KWID_AIDS.esp, muRef: 0.72 }, // measured asphalt limit 0.70–0.72 g (J16, T15)
      // Hold scaled to mass: 1095·g·0.45·0.3465 ≈ 1680 N·m (R43, design §6.4).
      hsa: { ...KWID_AIDS.hsa, holdTorque: 1700 },
      // Hill descent control (R44, design §6.3): 10 km/h in 4H, 5 km/h in 4L.
      hdc: {
        targetHigh: 10 / 3.6,
        targetLow: 5 / 3.6,
        maxSpeed: 25 / 3.6,
        minMode: 1,
        minSinGrade: 0.03,
        kp: 0.35,
        ki: 0.25,
        iMax: 0.4,
        brakeMax: 0.6,
        slipCap: 0.1,
      },
    },
    // Open axle differentials (R23), modelled kinematically (T13b, ADR D29).
    differential: { front: 0, rear: 0, kinematicOpen: true },
    // Part-time transfer case (R12–R21): 2H / 4H 1.000 / 4L 2.002; 2H↔4H on the
    // fly below 100 km/h, 4L only stopped (< 1 km/h).
    transfer: {
      labels: ['2H', '4H', '4L'],
      frontShare: 0,
      high: { ratio: 1.0, efficiency: 1.0 },
      low: { ratio: 2.002, efficiency: 0.97 },
      onTheFlyMaxSpeed: 100 / 3.6,
      lowShiftMaxSpeed: 1 / 3.6,
      espOffInLow: true,
      tcsTorqueCutInLow: true, // E2-S13: the cut now stops at the tyre grip, so it helps on a muddy climb
      idleGovernorInLow: true,
    },
    chassis: { translationalMass: 'total' }, // links carry the axles with the body (design §3.7, D24)
    // Inline-4 synthesis (R56–R58, design §7): 2nd-order fundamental (100 Hz
    // at 3000 rpm vs the Kwid's 75 Hz), no half-orders, even firing, smooth
    // idle, a filter that opens hard near the limiter, synth-dominant mix.
    // The CC0 4-cylinder loop is re-mapped to the 2nd order (rate = rpm/1800).
    engineAudio: {
      rpmIdle: 800,
      rpmMax: 6400,
      rateMin: 800 / 1800,
      rateSpan: 5600 / 1800,
      cutDuck: 0.55,
      synth: {
        order: 2,
        halfOrderMix: 0,
        rockDepthIdle: 0.08,
        gain: 0.8,
        harmonics: [1, 0.6, 0.3, 0.45, 0.15],
        oddEmphasis: 1.0,
        filterBase: 450,
        filterPerRpm: 0.75,
        loopMix: 0.55,
      },
    },
    hud: { tachMinRpm: 800, tachMaxRpm: 6400, redZoneRpm: 6000 },
  },
  prado: {
    id: 'prado',
    name: 'Prado',
    badge: '🚙 Prado · 4x4',
    blurb: 'Todoterreno grande con chasis de largueros, diésel 2.8, 4x4 permanente con bloqueo central y reductora.',
    mass: 2400, // kerb weight, mid grade on 18" wheels (Toyota JP / UK)
    comHeight: 0.751, // the model's hubs are 0.35 m below the CoM, its tyres 0.401 m
    wheelbase: 2.85,
    track: 1.666, // 1664 / 1668 mm
    wheelRadius: 0.4009, // 265/65 R18
    unsprungFront: 62,
    unsprungRear: 100, // half the live axle
    frontShare: 0.53, // estimate; the model's hubs sit at 53 % (not published)
    wheelInertiaFront: 2.5,
    wheelInertiaRear: 2.5,
    inertia: [4400, 4700, 1150],
    dragArea: 1.3, // Cd ≈ 0.40 × 3.3 m²
    liftArea: -0.15,
    outline: { halfWidth: 0.99, front: 2.27, rear: -2.67, bottom: -0.45, top: 1.18 },
    chassisContacts: PRADO_CONTACTS,
    hoodY: 0.86,
    framing: { hoodZ: 0.72, chaseBack: 0.9, chaseUp: 0.35, showcase: 7.9 },
    driverEye: [0.395, 0.812, -0.196], // 1.52 m above the road, over the left seat (E2-S20)
    preset: {
      // Ride ≈ 1.3 / 1.45 Hz; rates at the spring (front motion ratio 0.7)
      fSpring: 75,
      fBump: 5600,
      fRebound: 9800,
      fArb: 12,
      fPreload: 0,
      rSpring: 41,
      rBump: 2900,
      rRebound: 4900,
      rArb: 11,
      rPreload: 0,
      tireMu: 0.94, // highway-terrain 265/65 R18, on 6 kN corners
      tireVertStiff: 370,
      tireVertDamp: 1200,
      tireLoadSens: 0.15,
      enginePower: 1.0, // PRADO_ENGINE is in absolute N·m
      driveBias: 0.4, // unused: the transfer case sets the split
      brakeStrength: 1.0,
      steerLock: 33, // 12.0 m turning circle at the outer tyre
      aidAbs: 1,
      aidTcs: 1,
      aidEsp: 1,
      aidHdc: 0,
    },
    suspension: {
      // The front mounts are far out: the body takes the spring forces there.
      front: { lateral: 0.75, height: 0.25, axleOffset: 0 },
      rear: { lateral: 0.525, height: 0.22, axleOffset: 0 },
      tireWidthFactor: 1.08,
      kinematics: PRADO_KINEMATICS,
      travel: PRADO_TRAVEL,
      rigid: PRADO_RIGID,
    },
    visual: {
      bodyBuilder: 'boxy', // stands in only if the shell fails to load
      fallback: {
        bodyWidth: 1.86, flareWidth: 1.98,
        frontOverhang: 0.935, rearOverhang: 1.14,
        beltHeight: 1.3, roofSkinHeight: 1.87,
        roofPanel: { width: 1.66, thickness: 0.05, length: 2.7, centerZ: -1.1 },
        windscreenBaseZ: 0.62, windscreenTopZ: 0.28,
        spareWidth: 0.265,
      },
      wheelStyle: 'spokes-lip',
      paint: 0xf1f3f2, // Super White II
      rimColor: 0x383a3d,
      springLen: 0.44,
      suspHardY: 0.3,
      bodyShiftZ: 0,
      shellChain: [{ loader: 'loadPradoShell', attach: 'fitted' }],
      blackRoof: false,
      outline: false,
    },
    engineLoop: 'engine_offroad_loop',
    engine: PRADO_ENGINE,
    gearbox: PRADO_GEARBOX,
    // 340 / 335 mm ventilated discs, 64 % front.
    brakes: { maxTorque: 11000, shareFront: 0.32, shareRear: 0.18, handbrakeTorque: 2800 },
    tire: { muLongScale: 1.14, surfaceGrip: { dirt: 1.1, grass: 1.1 }, trailMudGrip: 1.45, rollingDrag: 0.012 },
    aids: {
      abs: { ...KWID_AIDS.abs },
      // Active traction control: the brakes hold a spinning wheel to its peer.
      tcs: { ...KWID_AIDS.tcs, brakeLsd: true, slip: 0.12, brakeGain: 3500, brakeMax: 3200, brakeRate: 24000, gripFloor: 0.85 },
      esp: {
        ...KWID_AIDS.esp,
        understeerGradient: 0.0016,
        muRef: 0.72,
        osGain: 16000,
        osBrakeMax: 4500,
        usGain: 7000,
        usBrakeMax: 1500,
      },
      hsa: { ...KWID_AIDS.hsa, holdTorque: 3600 },
      // Downhill assist: 4–30 km/h, with the centre differential open too.
      hdc: {
        targetHigh: 10 / 3.6,
        targetLow: 5 / 3.6,
        maxSpeed: 30 / 3.6,
        minMode: 0,
        minSinGrade: 0.03,
        kp: 0.35,
        ki: 0.25,
        iMax: 0.4,
        brakeMax: 0.6,
        slipCap: 0.1,
      },
    },
    // Open axle differentials, held by the traction brakes.
    differential: { front: 0, rear: 0, kinematicOpen: true },
    // Torsen centre differential (40:60) with lock; low range 2.566.
    transfer: {
      labels: ['4H', '4H BLOQ', '4L'],
      frontShare: 0.4,
      high: { ratio: 1.0, efficiency: 1.0 },
      low: { ratio: 2.566, efficiency: 0.97 },
      onTheFlyMaxSpeed: 100 / 3.6,
      lowShiftMaxSpeed: 1 / 3.6,
      espOffInLow: true,
      espOffLocked: true, // as on the car: locking the centre switches VSC off
      tcsTorqueCutInLow: true,
      idleGovernorInLow: true,
    },
    chassis: { translationalMass: 'total' },
    // Four-cylinder diesel: 100 Hz at 3000 rpm with a strong crank order,
    // a lumpy idle and a dull top end, over the low recorded loop.
    engineAudio: {
      rpmIdle: 750,
      rpmMax: 4200,
      rateMin: 0.5,
      rateSpan: 0.8,
      cutDuck: 0.8,
      synth: {
        order: 2,
        halfOrderMix: 0.35,
        rockDepthIdle: 0.3,
        gain: 0.75,
        harmonics: [1, 0.85, 0.55, 0.4, 0.3],
        oddEmphasis: 1.0,
        subRatio: 0.25,
        filterBase: 260,
        filterPerRpm: 0.38,
        rockFadeRpm: 2200,
        loopMix: 0.7,
      },
    },
    hud: { tachMinRpm: 750, tachMaxRpm: 4500, redZoneRpm: 4200 },
  },
};

export const CAR_ORDER: CarId[] = ['sport', 'offroad', 'kwid', 'jimny', 'prado'];

/** Contactos como vectores three.js (la física los necesita en ese formato). */
export function chassisVectors(spec: CarSpec): THREE.Vector3[] {
  return spec.chassisContacts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
}
