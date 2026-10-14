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
      driveBias: 0.5,
      brakeStrength: 1.15,
      steerLock: 32,
    },
    suspension: {
      front: { lateral: 0.52, height: 0.16, axleOffset: -0.1 },
      rear: { lateral: 0.54, height: 0.18, axleOffset: 0.1 },
      tireWidthFactor: 1.0,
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
      fArb: 8,
      fPreload: 12,
      rSpring: 27,
      rBump: 2700,
      rRebound: 4100,
      rArb: 8,
      rPreload: 12,
      tireMu: 0.95,
      tireVertStiff: 170,
      tireVertDamp: 900,
      tireLoadSens: 0.15,
      enginePower: 1.15,
      driveBias: 0.5,
      brakeStrength: 1.1,
      steerLock: 38,
    },
    suspension: {
      front: { lateral: 0.52, height: 0.16, axleOffset: -0.1 },
      rear: { lateral: 0.54, height: 0.18, axleOffset: 0.1 },
      tireWidthFactor: 1.22,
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
    wheelInertiaFront: 0.7,
    wheelInertiaRear: 0.65,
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
      enginePower: 0.35,
      driveBias: 1,
      brakeStrength: 0.9,
      steerLock: 36,
    },
    suspension: {
      front: { lateral: 0.52, height: 0.16, axleOffset: -0.1 },
      rear: { lateral: 0.54, height: 0.18, axleOffset: 0.1 },
      tireWidthFactor: 1.0,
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
  },
};

export const CAR_ORDER: CarId[] = ['sport', 'offroad', 'kwid'];

/** Contactos como vectores three.js (la física los necesita en ese formato). */
export function chassisVectors(spec: CarSpec): THREE.Vector3[] {
  return spec.chassisContacts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
}
