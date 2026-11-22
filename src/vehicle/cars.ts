/**
 * Los tres coches del garaje: cada uno con su geometría, masas y preset de
 * parámetros (el preset se aplica al ParamStore al cambiar de coche; el
 * usuario puede seguir ajustando después en el panel).
 *
 * - `sport`: Tesla Model 3 Long Range AWD (datos: 1847 kg, batalla 2,875 m,
 *   vías ~1,58 m, ~258 kW; el preset de potencia lo deja en ~250 kW).
 * - `offroad`: un 4x4 de estilo baja (alto, pesado, ruedas grandes, 4WD).
 * - `kwid`: Renault Kwid 1.0 (datos: ~775 kg + conductor ≈ 820 kg, 50 kW/68 CV,
 *   batalla 2,422 m, vía 1,39 m (cara externa a ras, como los 1,41 m
 *   reales sobre 1,58 m de ancho) —, ruedas 165/70 R13, CdM alto de
 *   crossover económico (0,58 m frente a los 0,50 m del sedán con batería
 *   en el piso), suspensiones blandas y estabilizadora trasera casi
 *   testimonial: en curva tumba visiblemente más que el Tesla).
 */
import * as THREE from 'three';
import { FRONT_KINEMATICS, REAR_KINEMATICS, type AxleKinematics } from './suspension';

export type CarId = 'sport' | 'offroad' | 'kwid';

export interface CornerHardpoints {
  lateral: number; // |x| of the damper top mount [m]
  height: number; // y of the damper top mount, body frame [m]
  axleOffset: number; // z relative to the axle line [m] (− = fore, + = aft)
}
export interface CarSuspensionData {
  front: CornerHardpoints;
  rear: CornerHardpoints;
  /** Multiplier on the 0.1225 m base tire half-width. */
  tireWidthFactor: number;
  /** Per-axle kinematics (motion ratio, camber, roll centre, anti-geometry). */
  kinematics: { front: AxleKinematics; rear: AxleKinematics };
}
export type BodyBuilder = 'sport' | 'offroad';
export type WheelStyle = 'spokes-lip' | 'steel-lugs';
export type ShellAttach = 'raw' | 'sport' | 'kwid';
export interface ShellStep {
  loader: string;
  attach: ShellAttach;
}
export interface CarVisualData {
  bodyBuilder: BodyBuilder;
  wheelStyle: WheelStyle;
  paint: number; // hex
  rimColor: number; // hex
  springLen: number; // [m]
  suspHardY: number; // visual damper-top height, body frame [m]
  bodyShiftZ: number; // shell placement correction [m]
  shellChain: ShellStep[]; // external-asset attempts in order; [] = procedural-only
}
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
  /** [m/s²]; 0 = off (legacy 0). */
  cruiseUpshiftAccel: number;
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
}
export interface AidsSpec {
  abs: { lockSlip: number; reapplySlip: number; releaseRate: number; applyRate: number; minSpeed: number };
  tcs: {
    slip: number;
    torqueGain: number;
    torqueDownRate: number;
    torqueUpRate: number;
    brakeGain: number;
    brakeMax: number;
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
}
export interface EngineAudioSpec {
  /** Legacy 900/6800/0.55/1.75. */
  rpmIdle: number;
  rpmMax: number;
  rateMin: number;
  rateSpan: number;
  /** 0 = no duck (legacy). */
  cutDuck: number;
  synth: { order: number; halfOrderMix: number; rockDepthIdle: number; gain: number } | null;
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
};

export const LEGACY_BRAKES: BrakeSpec = {
  maxTorque: 6400,
  shareFront: 0.31,
  shareRear: 0.19,
  handbrakeTorque: 4200,
};

export const LEGACY_TIRE: TireSpec = { muLongScale: 1 };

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
  /** Puntos bajos de la carrocería en el frame del cuerpo (anti-hundimiento). */
  chassisContacts: Array<[number, number, number]>;
  /** Altura del ojo del conductor para la cámara del capó [m, frame cuerpo]. */
  hoodY: number;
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
 * Kwid Outsider: crossover urbano de tracción delantera (medidas reales del
 * modelo Blender `public/assets/cars/kwid.glb`: batalla 2.42 m, vía 1.42 m,
 * rueda r=0.325 m, ejedelantero +1.02 / trasero -1.40 -> frontShare 0.578).
 * Los contactos cuelgan ~3 cm bajo la geometría (bajos -0.41).
 */
const KWID_CONTACTS: Array<[number, number, number]> = [
  [0, -0.45, 1.62],
  [-0.55, -0.42, 1.58],
  [0.55, -0.42, 1.58],
  [-0.79, -0.41, 0.5],
  [0.79, -0.41, 0.5],
  [-0.79, -0.41, -0.4],
  [0.79, -0.41, -0.4],
  [0, -0.44, -1.88],
  [-0.55, -0.42, -1.84],
  [0.55, -0.42, -1.84],
];

/**
 * Kwid 1.0 SCe (B4D, 3-cyl, gasoline) full-load curve [rpm, N·m] (design §2.3):
 * peak 92 N·m at 4250 rpm, 86.8 N·m at 5500 rpm → 49.99 kW peak power (R2/R3);
 * 4000–5500 rpm stays within 0.94 of the peak. Absolute N·m: `enginePower` 1.0.
 */
export const KWID_ENGINE: EngineSpec = {
  torqueCurve: [
    [850, 58],
    [1500, 66],
    [2000, 72],
    [2500, 77],
    [3000, 82],
    [3500, 86.5],
    [4000, 90.5],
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
  efficiency: 0.9, // FWD manual transaxle + CV joints (calibration lever, §4.7)
  shiftUpRpm: [2400, 5900],
  shiftDownRpm: [1300, 2600],
  hysteresisRpm: 500,
  cooldown: 0.6,
  cutTime: 0.2,
  cutResidual: 0,
  cutRamp: 0.1,
  reverseCut: true,
  cruiseUpshiftAccel: 0.25, // R11: take 5th once 4th stops pulling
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
    chassisContacts: SPORT_CONTACTS,
    hoodY: 1.05,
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
    },
    engineLoop: null,
    engine: LEGACY_ENGINE,
    gearbox: LEGACY_GEARBOX,
    brakes: LEGACY_BRAKES,
    tire: LEGACY_TIRE,
    aids: null,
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
    chassisContacts: OFFROAD_CONTACTS,
    hoodY: 1.45,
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
    },
    engineLoop: 'engine_offroad_loop',
    engine: LEGACY_ENGINE,
    gearbox: LEGACY_GEARBOX,
    brakes: LEGACY_BRAKES,
    tire: LEGACY_TIRE,
    aids: null,
    engineAudio: LEGACY_ENGINE_AUDIO,
    hud: LEGACY_HUD,
  },
  kwid: {
    id: 'kwid',
    name: 'Kwid Outsider',
    badge: '🚗 Kwid · delantera',
    blurb: 'Crossover urbano de tracción delantera. Ligero y ágil.',
    mass: 820,
    comHeight: 0.57, // asentado 5 cm respecto al Tripo (0,62): el paso quedaba
    // con ~10 cm de hueco frente a ~3 cm reales; sigue claramente por encima
    // del sedán (0,50) y mantiene el balanceo visible en curva
    wheelbase: 2.42,
    track: 1.39, // cara externa del neumático a ras de carrocería (±0,79),
    // como el Kwid real (vía 1,41 m, ancho 1,58 m)
    wheelRadius: 0.31,
    unsprungFront: 30,
    unsprungRear: 28,
    frontShare: 0.6,
    wheelInertiaFront: 0.55, // R9: 165/70 R14 on steel + cover, disc (design §4.1)
    wheelInertiaRear: 0.5, // drum
    inertia: [1300, 1600, 400],
    dragArea: 0.72, // carrocería alta y estrecha
    liftArea: 0.35, // sin fondo plano: a velocidad sustenta menos que el sedán
    chassisContacts: KWID_CONTACTS,
    hoodY: 1.17, // ojo 5 cm más bajo con el asentado
    preset: {
      fSpring: 20, // McPherson blando de utilitario: permite balanceo visible
      fBump: 2600,
      fRebound: 4000,
      fArb: 14, // estabilizadora modesta delante…
      fPreload: 0,
      rSpring: 17,
      rBump: 2500,
      rRebound: 3900,
      rArb: 8, // …casi testimonial detrás (barra de torsión): el Kwid tumba
      rPreload: 0,
      tireMu: 0.92,
      tireVertStiff: 200,
      tireVertDamp: 700,
      tireLoadSens: 0.15,
      enginePower: 1.0, // KWID_ENGINE is in absolute N·m
      driveBias: 1,
      brakeStrength: 0.9,
      steerLock: 36,
    },
    suspension: {
      front: { lateral: 0.52, height: 0.16, axleOffset: -0.1 },
      rear: { lateral: 0.54, height: 0.18, axleOffset: 0.1 },
      tireWidthFactor: 1.0,
      kinematics: LEGACY_KINEMATICS,
    },
    visual: {
      bodyBuilder: 'sport',
      wheelStyle: 'spokes-lip',
      paint: 0x2456d0,
      rimColor: 0xb9c2cc,
      springLen: 0.36,
      suspHardY: 0.17,
      bodyShiftZ: -0.053,
      // The design §2.2 `kwidBody‖kwidProcedural→sport` pair is two
      // consecutive same-attach steps so the exact fallback order holds.
      shellChain: [
        { loader: 'loadKwidShell', attach: 'kwid' },
        { loader: 'loadKwidRaw', attach: 'raw' },
        { loader: 'loadKwidBody', attach: 'sport' },
        { loader: 'loadKwidProceduralBody', attach: 'sport' },
      ],
    },
    engineLoop: 'engine_kwid_loop',
    engine: KWID_ENGINE,
    gearbox: KWID_GEARBOX,
    brakes: LEGACY_BRAKES,
    tire: LEGACY_TIRE,
    aids: null,
    engineAudio: {
      rpmIdle: 850,
      rpmMax: 6200,
      rateMin: 850 / 2400,
      rateSpan: 5350 / 2400,
      cutDuck: 0.55,
      synth: { order: 1.5, halfOrderMix: 0.35, rockDepthIdle: 0.5, gain: 0.5 },
    },
    hud: LEGACY_HUD,
  },
};

export const CAR_ORDER: CarId[] = ['sport', 'offroad', 'kwid'];

/** Contactos como vectores three.js (la física los necesita en ese formato). */
export function chassisVectors(spec: CarSpec): THREE.Vector3[] {
  return spec.chassisContacts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
}
