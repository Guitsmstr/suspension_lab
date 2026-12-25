/**
 * Smoke test de la física, ejecutable sin navegador:
 *
 *   pnpm exec vite build --ssr scripts/physics-smoke.ts --outDir .smoke
 *   node --predictable --expose-gc --allow-natives-syntax .smoke/physics-smoke.js
 * (tal cual lo invoca `pnpm test`; Layer B exige esas flags de node).
 *
 * Comprueba que el modelo se estabiliza, acelera, frena, gira, absorbe los
 * badenes y sigue siendo estable con parámetros extremos.
 */
import * as THREE from 'three';
import { ParamStore } from '../src/vehicle/params';
import { CAR_ORDER, CARS, LEGACY_TRAVEL, LEGACY_RIGID, type CarSpec, type CarId, type EngineSpec, type GearboxSpec } from '../src/vehicle/cars';
import { E2S2_PARITY, E2S2_KWID_BASELINE } from './fixtures/e2s2-parity';
import { E2S8_KWID_PARITY, E2S8_KWID_K_SNAPSHOT } from './fixtures/e2s8-parity';
import { writeFileSync } from 'node:fs';
import { Vehicle, buildCornerDefs, type TerrainSampler } from '../src/vehicle/vehicle';
import { Terrain } from '../src/world/terrain';
import { ObstacleField } from '../src/world/obstacles';
import {
  TRACKS,
  SMALL_ROAD_IDS,
  TRACK_BOUND,
  buildTrack,
  enforceTrackBounds,
  LEGACY_ROADS,
  legacySharedRoads,
  makeTrackCarve,
  trackCenterline,
  trackLength,
  trackSpawn,
  trackSurfaceSamples,
  type TrackDef,
} from '../src/world/track';
import { rideMetrics, FRONT_KINEMATICS, REAR_KINEMATICS } from '../src/vehicle/suspension';
import { LOOP_LENGTH, RING_STEP, ROAD_HALF, curvatureAt, stationPos, tangentAt } from '../src/world/ring/centerline';
import { RingTerrain } from '../src/world/ring/ringTerrain';
import { buildRingRoad } from '../src/world/ring/roadChunks';
import { buildBackdropGeometry, RING_BACKDROP, backdropVertexY } from '../src/world/ring/groundTiles';
import { ringSpawn } from '../src/world/ring/ringDef';
import { tireForces, CAMBER_STIFFNESS } from '../src/vehicle/tire';
import { Drivetrain } from '../src/vehicle/drivetrain';
import { SPRUNG_MASS_FRONT, SPRUNG_MASS_REAR } from '../src/vehicle/vehicle';
import { CarVisual, VISUAL_TIRE_DEFLECTION, REGISTRY, ATTACH } from '../src/render/carMesh';
import { CameraRig } from '../src/render/cameraRig';
import { SmallSurfaceIndex, sharedSurfaceIndex } from '../src/world/surfaceIndex';
import { SURFACE_MU, WHOOPS_CENTER_Z, WHOOPS_HALF_WIDTH, surfaceAtLegacy, surfaceInfoAt, type SurfaceInfo } from '../src/world/surface';
import { runZeroAllocScan, ZERO_ALLOC_REGION_COUNT } from './zero-alloc-scan';
import { ENGINE_LOOPS } from '../src/audio/gameAudio';
import { runZeroAllocWorkload, runKwidAidsWorkload, runKwidGauntlet, makeKwidVehicle, newKwidCov } from './zero-alloc-workload';
import { makeJimnyVehicle, newJimnyCoverage, runJimnyGauntlet, runJimnyWorkload } from './zero-alloc-workload';
import { RaceDirector, tenthKey, fmtTime } from '../src/world/race';
import { RETAINED_WORLD } from './fixtures/e2s12-retained-world';
import { runRetainedWorldParity, type D9Workload } from './retained-world-parity';
import { runCocoraPhysics } from './cocora-physics';
import { runCocoraTrial } from './cocora-trial';
import { checkCocoraMesh } from './cocora-mesh';
import { runDriveLand } from './drive-land';
import { runDriveObstacles } from './drive-obstacles';
import { runDriveWorld } from './drive-world';
import { runDrivingRealism } from './driving-realism';
import { runPrado } from './prado-physics';
import { checkCocoraScenery } from './cocora-scenery';
import { runSolidScenery } from './solid-scenery';
import { routePoint } from '../src/world/cocora/route';

// El script se ejecuta con node, fuera del navegador
declare const process: { exit(code: number): never; cwd(): string; argv: string[] };

const DT = 1 / 300;
const NO_INPUT = { throttle: 0, brake: 0, steer: 0, handbrake: false };
/**
 * Sonda de hierba abierta para las pruebas de suelo blando: claro sin
 * calzadas con ≥12 m de hierba en un pasillo de 60 m hacia el sur
 * (las maniobras arrancan mirando al +z). Revisar si cambia el mapa.
 */
const GRASS_X = -104;
const GRASS_Z = -112;
/**
 * Sonda para el derrape grande: ese trompo deriva ~70 m al oeste (-x),
 * así que necesita un claro alargado este-oeste en vez del pasillo al sur.
 */
const DRIFT_X = -40;
const DRIFT_Z = -100;

interface Input {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  testMode?: boolean;
}

let failures = 0;

/**
 * E2-S8 T1 (R66, J26): every printed Kwid K-series line (`K1`…`K22`, checks,
 * bands and info) is recorded so the run can be compared with the story-start
 * snapshot in `fixtures/e2s8-parity.ts`.
 */
const K_LINES: string[] = [];
function print(line: string): void {
  console.log(line);
  if (/^\s*\[[^\]]+\] K\d/.test(line)) K_LINES.push(line.trim());
}

function check(name: string, ok: boolean, detail = ''): void {
  const mark = ok ? 'PASS' : 'FAIL';
  if (!ok) failures++;
  print(`  [${mark}] ${name}${detail ? ` — ${detail}` : ''}`);
}

function isFiniteVehicle(v: Vehicle): boolean {
  const nums = [
    v.position.x, v.position.y, v.position.z,
    v.velocity.x, v.velocity.y, v.velocity.z,
    v.omega.x, v.omega.y, v.omega.z,
    v.quaternion.x, v.quaternion.y, v.quaternion.z, v.quaternion.w,
  ];
  for (const st of v.cornerStates) {
    nums.push(st.s, st.sdot, st.wheelOmega, st.kappa, st.alpha, st.tireLoad);
  }
  return nums.every((n) => Number.isFinite(n));
}

function run(vehicle: Vehicle, seconds: number, input: Input | ((t: number) => Input)): void {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    const inp = typeof input === 'function' ? input(i * DT) : input;
    vehicle.step(DT, inp);
  }
}

/**
 * Holgura mínima entre la cara inferior de la carrocería y el terreno [m].
 * Negativa = la carrocería está enterrada (el coche "se hunde"). Usa los
 * contactos del coche activo (cada coche tiene los suyos).
 */
function chassisClearance(v: Vehicle, terrain: Terrain): number {
  const p = new THREE.Vector3();
  let min = Infinity;
  for (const c of v.chassisContacts) {
    p.copy(c).applyQuaternion(v.quaternion).add(v.position);
    min = Math.min(min, p.y - terrain.heightAt(p.x, p.z));
  }
  return min;
}

function scenario(name: string, fn: (params: ParamStore, terrain: Terrain, v: Vehicle) => void): void {
  console.log(`\n▶ ${name}`);
  const params = new ParamStore();
  const terrain = new Terrain(params);
  const v = new Vehicle(params, terrain);
  v.setSpawn(0, 0);
  fn(params, terrain, v);
}

// ---------------------------------------------------------------- E2-S2 T1: parity baseline (R41/R42)
// stateHash: FNV-1a over the raw IEEE-754 bits of the sim state, as two
// independent 32-bit lanes (Math.imul) printed as 16 hex digits. Runs outside
// Vehicle.step, so it is not subject to the zero-allocation rule.
const PARITY_F64 = new Float64Array(1);
const PARITY_U32 = new Uint32Array(PARITY_F64.buffer);

export function stateHash(v: Vehicle): string {
  let a = 0x811c9dc5 | 0;
  let b = 0x9e3779b1 | 0;
  const mix = (x: number): void => {
    PARITY_F64[0] = x;
    for (let k = 0; k < 2; k++) {
      const w = PARITY_U32[k];
      a = Math.imul(a ^ w, 0x01000193);
      b = Math.imul(b ^ w, 0x01000193);
    }
  };
  mix(v.position.x); mix(v.position.y); mix(v.position.z);
  mix(v.quaternion.x); mix(v.quaternion.y); mix(v.quaternion.z); mix(v.quaternion.w);
  mix(v.velocity.x); mix(v.velocity.y); mix(v.velocity.z);
  mix(v.omega.x); mix(v.omega.y); mix(v.omega.z);
  for (const st of v.cornerStates) {
    mix(st.s); mix(st.sdot); mix(st.wheelOmega); mix(st.kappa); mix(st.alpha); mix(st.tireLoad);
  }
  mix(v.telemetry.rpm);
  mix(v.telemetry.gear);
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

type ParityTerrainId = 'flat' | 'world';
const PARITY_SEQS = ['accel', 'brake', 'corner', 'balance', 'reverse', 'handbrake'] as const;
type ParitySeq = (typeof PARITY_SEQS)[number];
const PARITY_CARS = ['sport', 'offroad'] as const;

const FLAT_TERRAIN: TerrainSampler = { heightAt: () => 0 };

function parityRun(car: CarId, terr: ParityTerrainId, seq: ParitySeq): string[] {
  const params = new ParamStore();
  params.applyPreset(CARS[car].preset);
  const terrain: TerrainSampler = terr === 'flat' ? FLAT_TERRAIN : new Terrain(params);
  const v = new Vehicle(params, terrain, undefined, car);
  let yaw = 0;
  if (terr === 'flat') {
    v.setSpawn(0, 0, 0);
  } else {
    const s = trackSpawn(TRACKS.monaco);
    yaw = s.yaw;
    v.setSpawn(s.x, s.z, yaw);
  }
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const launch = (speed: number): void => {
    v.velocity.set(fx * speed, 0, fz * speed);
  };
  const out: string[] = [];
  const seconds = (n: number, inp: Input | ((t: number) => Input)): void => {
    const steps = Math.round(n / DT);
    for (let i = 0; i < steps; i++) {
      v.step(DT, typeof inp === 'function' ? inp(i * DT) : inp);
      if ((i + 1) % 300 === 0) out.push(stateHash(v));
    }
  };
  switch (seq) {
    case 'accel':
      seconds(12, { ...NO_INPUT, throttle: 1 });
      break;
    case 'brake':
      launch(30);
      seconds(8, { ...NO_INPUT, brake: 1 });
      break;
    case 'corner':
      launch(15);
      seconds(4, { throttle: 0.3, brake: 0, steer: 0.3, handbrake: false });
      break;
    case 'balance':
      launch(12);
      seconds(2, (t) => ({ throttle: 0.25, brake: 0, steer: t < 0.5 ? 0 : 0.25, handbrake: false }));
      break;
    case 'reverse':
      seconds(1, NO_INPUT);
      seconds(3, { ...NO_INPUT, brake: 1 });
      break;
    case 'handbrake':
      launch(15);
      seconds(3, (t) => ({ throttle: 0.5, brake: 0, steer: t < 0.5 ? 0 : 0.5, handbrake: t >= 0.5 && t < 1.5 }));
      break;
  }
  return out;
}

/** Pre-story Kwid metrics (flat ground, full throttle) — the R9 comparison baseline. */
function kwidBaseline(): { zeroTo100: number; rpmRiseFirst: number; wheelSpinUp: number[] } {
  const params = new ParamStore();
  params.applyPreset(CARS.kwid.preset);
  const v = new Vehicle(params, FLAT_TERRAIN, undefined, 'kwid');
  v.setSpawn(0, 0, 0);
  const inp = { ...NO_INPUT, throttle: 1 };
  const rpm0 = v.telemetry.rpm;
  let rpmAt: number | null = null;
  let spin: number[] = [];
  let zeroTo100 = -1;
  const steps = Math.round(60 / DT);
  for (let i = 0; i < steps; i++) {
    v.step(DT, inp);
    const t = (i + 1) * DT;
    if (rpmAt === null && i + 1 === Math.round(0.25 / DT)) rpmAt = v.telemetry.rpm;
    if (spin.length === 0 && i + 1 === Math.round(0.5 / DT)) spin = v.cornerStates.map((s) => s.wheelOmega);
    if (zeroTo100 < 0 && v.telemetry.speedKph >= 100) { zeroTo100 = t; break; }
  }
  return { zeroTo100, rpmRiseFirst: ((rpmAt ?? rpm0) - rpm0) / 0.25, wheelSpinUp: spin };
}

if (process.argv.includes('--capture-parity')) {
  const lines: string[] = [];
  lines.push('// GENERATED by `node --predictable ... .smoke/physics-smoke.js --capture-parity` on the');
  lines.push('// E2-S13 tree (ADR D51; first captured by E2-S2 T1). Do not hand-edit. Keys: car/terrain/sequence; one hash per 1 s.');
  lines.push('export const E2S2_PARITY: Record<string, readonly string[]> = {');
  for (const car of PARITY_CARS) {
    for (const terr of ['flat', 'world'] as const) {
      for (const seq of PARITY_SEQS) {
        lines.push(`  '${car}/${terr}/${seq}': ${JSON.stringify(parityRun(car, terr, seq))},`);
      }
    }
  }
  lines.push('};');
  const kb = kwidBaseline();
  lines.push('');
  lines.push('/** Pre-story Kwid metrics (flat, full throttle): R9 baseline, informational (not asserted). */');
  lines.push(`export const E2S2_KWID_BASELINE = ${JSON.stringify(kb)};`);
  console.log(lines.join('\n'));
  process.exit(0);
}

scenario('E2-S2 parity: Tesla/4x4 state hashes match the pre-story golden (R41)', () => {
  let total = 0;
  let bad = 0;
  const firstBad: string[] = [];
  for (const car of PARITY_CARS) {
    for (const terr of ['flat', 'world'] as const) {
      for (const seq of PARITY_SEQS) {
        const key = `${car}/${terr}/${seq}`;
        const got = parityRun(car, terr, seq);
        const want = E2S2_PARITY[key] ?? [];
        total += want.length;
        let ok = got.length === want.length;
        for (let i = 0; ok && i < want.length; i++) ok = got[i] === want[i];
        if (!ok) { bad++; firstBad.push(key); }
      }
    }
  }
  check('all 24 sequences hash bit-exactly', bad === 0 && total > 0, `${total} checkpoints, mismatches: ${firstBad.join(', ') || 'none'}`);
});

// ---------------------------------------------------------------- E2-S8 T1: Kwid golden (R66, J26)
// Captured on the unmodified src/ tree before any E2-S8 shared-code change:
//   --capture-e2s8 <file>  runs the whole suite and writes the Kwid hashes (the six
//   parity sequences on flat and world terrain plus the K20 gauntlet) and every
//   printed K1–K22 line to <file>. Without the flag both are asserted bit-exactly.
const E2S8_CAPTURE_AT = process.argv.indexOf('--capture-e2s8');
const E2S8_CAPTURE: string | null = E2S8_CAPTURE_AT >= 0 ? (process.argv[E2S8_CAPTURE_AT + 1] ?? null) : null;
if (E2S8_CAPTURE_AT >= 0 && E2S8_CAPTURE === null) {
  console.log('--capture-e2s8 needs an output path');
  process.exit(1);
}

function kwidParityHashes(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const terr of ['flat', 'world'] as const) {
    for (const seq of PARITY_SEQS) out[`kwid/${terr}/${seq}`] = parityRun('kwid', terr, seq);
  }
  const g: string[] = [];
  runKwidGauntlet(makeKwidVehicle(), newKwidCov(), (veh) => { g.push(stateHash(veh)); });
  out['kwid/gauntlet/k20'] = g;
  return out;
}

const E2S8_CAPTURED_HASHES: Record<string, string[]> | null = E2S8_CAPTURE !== null ? kwidParityHashes() : null;

if (E2S8_CAPTURE === null) {
  scenario('E2-S8 parity: Kwid state hashes match the story-start golden (R66, J26)', () => {
    const got = kwidParityHashes();
    const keys = Object.keys(E2S8_KWID_PARITY);
    let total = 0;
    const firstBad: string[] = [];
    for (const key of keys) {
      const want = E2S8_KWID_PARITY[key];
      const have = got[key] ?? [];
      total += want.length;
      let ok = have.length === want.length;
      for (let i = 0; ok && i < want.length; i++) ok = have[i] === want[i];
      if (!ok) firstBad.push(key);
    }
    const covered = keys.length === Object.keys(got).length && keys.length === 13;
    check('all 12 Kwid sequences and the K20 gauntlet hash bit-exactly', covered && firstBad.length === 0 && total > 0,
      `${keys.length} keys, ${total} checkpoints, mismatches: ${firstBad.join(', ') || 'none'}`);
  });
}

// ---------------------------------------------------------------- 1. reposo
scenario('Estabilización en reposo', (_p, terrain, v) => {
  run(v, 6, NO_INPUT);
  const ground = terrain.heightAt(0, 0);
  const heightErr = Math.abs(v.position.y - (ground + v.comHeight));
  const maxVel = Math.max(Math.abs(v.velocity.x), Math.abs(v.velocity.y), Math.abs(v.velocity.z));

  check('valores finitos', isFiniteVehicle(v));
  check('altura de rodaje correcta', heightErr < 0.03, `error ${heightErr.toFixed(4)} m`);
  check('velocidad residual nula', maxVel < 0.02, `${maxVel.toFixed(4)} m/s`);
  check('las 4 ruedas apoyan', v.cornerStates.every((s) => s.contact));
  check('recorrido cerca del estático', v.cornerStates.every((s) => Math.abs(s.s) < 0.015),
    v.cornerStates.map((s) => `${(s.s * 1000).toFixed(1)}mm`).join(' '));
  check('ruedas quietas en reposo (fricción estática)', v.cornerStates.every((s) => Math.abs(s.wheelOmega) < 0.05),
    v.cornerStates.map((s) => `${s.wheelOmega.toFixed(3)}rad/s`).join(' '));
  check('carga vertical razonable', v.cornerStates.every((s) => s.tireLoad > 2500 && s.tireLoad < 6500),
    v.cornerStates.map((s) => `${s.tireLoad.toFixed(0)}N`).join(' '));
});

// ------------------------------------------------------------- 2. aceleración
scenario('Aceleración en línea recta', (_p, _t, v) => {
  // En la recta de meta de Barranquilla (asfalto): medir el tren motriz exige
  // agarre bueno; en hierba (μ≈0.4) un trasera patina, como debe ser.
  const s = trackSpawn(TRACKS.monaco);
  v.setSpawn(s.x, s.z, s.yaw);
  run(v, 1, NO_INPUT);
  let peakGLong = 0;
  let peakKappa = 0;
  let slipSum = 0;
  let slipSamples = 0;
  // 10 s: la recta de meta sube 2 m en los primeros 60 m y eso cuesta ~1 m/s;
  // desde parado honesto (sin pre-giro numérico de las ruedas) el 3er cambio
  // necesita el segundo extra. Umbrales iguales, solo más ventana.
  const steps = Math.round(10 / DT);
  for (let i = 0; i < steps; i++) {
    v.step(DT, { ...NO_INPUT, throttle: 0.85 });
    peakGLong = Math.max(peakGLong, v.telemetry.gLong);
    // el patinaje de arranque es esperable; se mide una vez el coche va
    // rodando y solo sobre asfalto (en hierba patinar es lo correcto). La
    // media cubre todo el tramo rodado en asfalto: si la recta se acaba (el
    // coche gana más velocidad de la prevista y se sale), la muestra sigue
    // siendo válida en vez de quedarse vacía (0/0 = NaN).
    if (v.telemetry.speed > 12 && v.telemetry.surface === 'asphalt') {
      for (const st of v.cornerStates) {
        peakKappa = Math.max(peakKappa, Math.abs(st.kappa));
        slipSum += Math.abs(st.kappa);
        slipSamples += 1;
      }
    }
  }
  const t = v.telemetry;
  const meanSlip = slipSamples > 0 ? slipSum / slipSamples : 0;

  check('valores finitos', isFiniteVehicle(v));
  check('velocidad > 22 m/s', t.speed > 22, `${t.speed.toFixed(1)} m/s (${t.speedKph.toFixed(0)} km/h)`);
  check('ha cambiado de marcha', t.gear >= 3, `marcha ${t.gear}, ${t.rpm.toFixed(0)} rpm`);
  check('sin patinaje persistente', meanSlip < 0.15, `κ medio ${meanSlip.toFixed(3)}`);
  check('patinaje puntual acotado', peakKappa < 6, `κ pico ${peakKappa.toFixed(2)}`);
  check('G longitudinal positiva', peakGLong > 0.2, `pico ${peakGLong.toFixed(2)} g`);
});

// ----------------------------------- 2b. en hierba patina (como en la realidad)
scenario('En hierba el trasera patina al acelerar a fondo', (_p, terrain, v) => {
  // Fuera de pista (hierba, μ≈0.4) el mismo acelerón debe degradarse:
  // menos velocidad y más patinaje que en asfalto. Es física, no un bug.
  v.setSpawn(GRASS_X, GRASS_Z);
  const mu = terrain.surfaceMuAt ? terrain.surfaceMuAt(GRASS_X, GRASS_Z) : 1;
  run(v, 1, NO_INPUT);
  run(v, 6, { ...NO_INPUT, throttle: 1 });

  check('está sobre hierba', mu < 0.5, `μ=${mu.toFixed(2)}`);
  check('valores finitos', isFiniteVehicle(v));
  check('en hierba corre menos que en asfalto', v.telemetry.speed < 22,
    `${v.telemetry.speedKph.toFixed(0)} km/h`);
  check('en hierba patina más', v.cornerStates.some((st) => Math.abs(st.kappa) > 0.15),
    v.cornerStates.map((st) => `κ=${st.kappa.toFixed(2)}`).join(' '));
});

// ------------------------------------------------------------------ 3. frenada
scenario('Frenada desde alta velocidad', (_p, _t, v) => {
  const s = trackSpawn(TRACKS.monaco);
  v.setSpawn(s.x, s.z, s.yaw);
  run(v, 6, { ...NO_INPUT, throttle: 0.85 });
  const before = v.telemetry.speed;
  const fwdB = new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
  let minGLong = 0;
  let unstable = false;
  const brakeSteps = Math.round(3 / DT);
  for (let i = 0; i < brakeSteps; i++) {
    v.step(DT, { ...NO_INPUT, brake: 1 });
    minGLong = Math.min(minGLong, v.telemetry.gLong);
    // Solo rodando hacia delante: parado con S mantenido entra la R
    // (las traseras giran atrás a propósito).
    if (v.velocity.dot(fwdB) > 2) {
      for (const st of v.cornerStates) {
        if (Math.abs(st.kappa) >= 6) unstable = true;
      }
    }
  }
  const after = v.telemetry.speed;

  check('valores finitos', isFiniteVehicle(v));
  check('frena enérgicamente', after < before * 0.35, `${before.toFixed(1)} → ${after.toFixed(1)} m/s`);
  check('sin bloqueo inestable', !unstable,
    v.cornerStates.map((st) => `κ=${st.kappa.toFixed(2)}`).join(' '));
  check('pico de frenada ≈ μ (≈-1 g en asfalto)', minGLong < -0.7, `${minGLong.toFixed(2)} g`);
});

// --------------------------------------- 3c. marcha atrás
scenario('Marcha atrás al mantener el freno', (_p, _t, v) => {
  run(v, 1, NO_INPUT); // asentado, parado
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(v.quaternion);
  const z0 = v.position.clone();
  run(v, 1, { ...NO_INPUT, brake: 1 }); // asegura parado + engrana R
  check('parado y con freno engrana atrás', v.reversing, `reversing=${v.reversing}`);

  let maxBack = 0;
  // Reversa corta (2 s): basta para varios metros sin salir del paddock; los
  // trazados nuevos cruzan la zona y una reversa larga acaba en otra
  // superficie, que no es lo que aquí se comprueba.
  const steps = Math.round(2 / DT);
  for (let i = 0; i < steps; i++) {
    v.step(DT, { ...NO_INPUT, brake: 1 });
    maxBack = Math.max(maxBack, -v.velocity.dot(fwd));
  }
  const dist = v.position.clone().sub(z0).dot(fwd);

  check('valores finitos', isFiniteVehicle(v));
  check('retrocede varios metros', dist < -4, `${dist.toFixed(1)} m`);
  check('limitada a ~30 km/h', maxBack < 10, `${(maxBack * 3.6).toFixed(0)} km/h`);

  // W desengrana y vuelve a tirar hacia delante (desde marcha atrás
  // lanzada cuesta recuperar: lo que se comprueba es que vuelve a avanzar)
  run(v, 5, { ...NO_INPUT, throttle: 0.6 });
  const fwdEnd = v.velocity.dot(fwd);
  check('W desengrana la reversa', !v.reversing, `reversing=${v.reversing}`);
  check('W vuelve a avanzar', fwdEnd > 0.5, `${fwdEnd.toFixed(1)} m/s`);
});

scenario('No engrana atrás en marcha', (_p, _t, v) => {
  v.velocity.set(0, 0, 15);
  run(v, 2, { ...NO_INPUT, brake: 1 });
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(v.quaternion);
  const fwdSpeed = v.velocity.dot(fwd);

  check('valores finitos', isFiniteVehicle(v));
  check('frenando a 15 m/s no entra la reversa', !v.reversing && fwdSpeed > 0,
    `reversing=${v.reversing} v=${fwdSpeed.toFixed(1)} m/s`);
});

// --------------------------------------- 3b. sentido de la dirección
scenario('La dirección no está invertida (D = girar a la derecha)', (_p, _t, v) => {
  // Con el chasis en identidad el morro apunta a +Z y la derecha del coche es
  // −X: con steer=+1 (tecla D) el morro debe irse hacia −X.
  v.velocity.set(0, 0, 12);
  run(v, 2, { ...NO_INPUT, steer: 1 });
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(v.quaternion);

  check('valores finitos', isFiniteVehicle(v));
  check('D gira a la derecha (morro hacia −X)', fwd.x < -0.05, `fwd.x=${fwd.x.toFixed(3)}`);
  check('la trayectoria se curva a la derecha', v.position.x < -0.5, `x=${v.position.x.toFixed(2)} m`);
});

scenario('A gira a la izquierda (simetría)', (_p, _t, v) => {
  v.velocity.set(0, 0, 12);
  run(v, 2, { ...NO_INPUT, steer: -1 });
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(v.quaternion);

  check('valores finitos', isFiniteVehicle(v));
  check('A gira a la izquierda (morro hacia +X)', fwd.x > 0.05, `fwd.x=${fwd.x.toFixed(3)}`);
});

// ---------------------------------------------------------------- 4. curva
scenario('Curva sostenida (transferencia de carga)', (p, _t, v) => {
  p.set('roughness', 0); // plano: la transferencia de carga queda aislada de los baches
  // Velocidad fijada en 11 m/s: la curva se evalúa igual siempre, sin heredar
  // la historia de la arrancada (el corte de par del cambio la alarga, como
  // en un automático real).
  v.velocity.set(0, 0, 11);
  run(v, 1, NO_INPUT); // ruedas sincronizadas con la velocidad
  const speed0 = v.telemetry.speed;
  let maxTravel = 0;
  let maxRoll = 0;
  let peakGLat = 0;
  const steps = Math.round(1.2 / DT);
  for (let i = 0; i < steps; i++) {
    const t = i * DT;
    v.step(DT, { throttle: 0.45, brake: 0, steer: Math.min(0.3, t * 1.2), handbrake: false });
    for (const s of v.cornerStates) maxTravel = Math.max(maxTravel, Math.abs(s.s));
    peakGLat = Math.max(peakGLat, Math.abs(v.telemetry.gLat));
    // El alabeo se mide cuando de verdad hay aceleración lateral; sobre terreno
    // ondulado una muestra suelta no significa nada.
    if (Math.abs(v.telemetry.gLat) > 0.3) maxRoll = Math.max(maxRoll, Math.abs(v.telemetry.roll));
  }
  const t = v.telemetry;

  check('valores finitos', isFiniteVehicle(v));
  check('mantiene la velocidad', t.speed > speed0 * 0.6, `${speed0.toFixed(1)} → ${t.speed.toFixed(1)} m/s`);
  check('acelera lateralmente', peakGLat > 0.38, `pico ${peakGLat.toFixed(2)} g`);
  check('el cuerpo alabea', maxRoll > 0.8, `alabeo máx ${maxRoll.toFixed(2)}°`);
  check('alabeo en rango físico', maxRoll < 6, `alabeo máx ${maxRoll.toFixed(2)}°`);
  check('sin topes en curva normal', maxTravel < 0.085, `recorrido máx ${(maxTravel * 1000).toFixed(1)} mm`);
  // Con steer>0 el giro es a la derecha: el exterior es la izquierda del coche
  // (índice 1, x>0) y el interior la derecha (índice 0, x<0).
  check('carga exterior > interior', t.wheels[1].tireLoad > t.wheels[0].tireLoad * 1.3,
    `izq-ext ${t.wheels[1].tireLoad.toFixed(0)}N / der-int ${t.wheels[0].tireLoad.toFixed(0)}N`);
});

// ------------------------------------------------- 4b. maniobra de límite
scenario('Volante a tope a 22 m/s (límite)', (_p, _t, v) => {
  run(v, 6, { ...NO_INPUT, throttle: 0.55 });
  let maxLoad = 0;
  let maxSpeed = 0;
  const steps = Math.round(2.5 / DT);
  for (let i = 0; i < steps; i++) {
    const t = i * DT;
    v.step(DT, { throttle: 0.45, brake: 0, steer: Math.min(1, t * 2), handbrake: false });
    for (const s of v.cornerStates) maxLoad = Math.max(maxLoad, s.tireLoad);
    maxSpeed = Math.max(maxSpeed, v.telemetry.speed);
  }
  const t = v.telemetry;

  check('valores finitos', isFiniteVehicle(v));
  // En una maniobra de límite sobre terreno ondulado la carga puntual puede
  // superar 4× la estática; se comprueba que no hay divergencia.
  check('carga vertical acotada', maxLoad < 20000, `pico ${maxLoad.toFixed(0)} N`);
  check('sin vuelco', Math.abs(t.roll) < 15, `alabeo ${t.roll.toFixed(1)}°`);
  check('el coche sigue en el suelo', v.position.y > -3, `y=${v.position.y.toFixed(2)} m`);
  check('la velocidad se mantiene acotada', maxSpeed < 40, `pico ${maxSpeed.toFixed(1)} m/s`);
});

// ------------------------------------------------------ 5. badenes (whoops)
scenario('Paso por badenes a 22 m/s', (_p, _t, v) => {
  // El tramo de badenes está en z = -16 a lo largo del eje X: se conduce hacia +X
  v.setSpawn(-34, -16);
  v.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  v.velocity.set(22, 0, 0);

  let maxTravel = 0;
  let maxUnsprung = 0;
  const steps = Math.round(4.5 / DT);
  for (let i = 0; i < steps; i++) {
    v.step(DT, { throttle: 0.35, brake: 0, steer: 0, handbrake: false });
    for (const s of v.cornerStates) {
      maxTravel = Math.max(maxTravel, Math.abs(s.s));
      maxUnsprung = Math.max(maxUnsprung, Math.abs(s.sddot));
    }
  }

  check('valores finitos', isFiniteVehicle(v));
  check('la suspensión trabaja', maxTravel > 0.012, `recorrido máx ${(maxTravel * 1000).toFixed(1)} mm`);
  check('la masa no suspendida reacciona', maxUnsprung > 8, `sddot máx ${maxUnsprung.toFixed(1)} m/s²`);
  check('el coche no se desestabiliza', Math.abs(v.telemetry.roll) < 25, `alabeo ${v.telemetry.roll.toFixed(1)}°`);
  check('sigue sobre el terreno', v.position.y > -2, `y=${v.position.y.toFixed(2)} m`);
});

// ------------------------------- 5b. la carrocería no se hunde en el terreno
scenario('Sin hundimiento sobre terreno rugoso', (p, terrain, v) => {
  p.set('roughness', 1.6);
  let clearance = Infinity;
  const steps = Math.round(9 / DT);
  for (let i = 0; i < steps; i++) {
    const t = i * DT;
    // Recorrido con guiado suave: lo que se comprueba es que el coche circula
    // por terreno desigual sin hundirse ni perder el control.
    v.step(DT, { throttle: 0.75, brake: 0, steer: Math.sin(t * 0.35) * 0.12, handbrake: false });
    clearance = Math.min(clearance, chassisClearance(v, terrain));
  }

  const moved = Math.hypot(v.position.x, v.position.z);
  check('valores finitos', isFiniteVehicle(v));
  check('la carrocería no se hunde en las colinas', clearance > -0.03,
    `holgura mínima ${(clearance * 1000).toFixed(1)} mm`);
  check('el coche sigue avanzando', moved > 60 && v.telemetry.speed > 10,
    `${moved.toFixed(1)} m recorridos, ${v.telemetry.speedKph.toFixed(0)} km/h`);
});

scenario('Sin hundimiento en los badenes', (_p, terrain, v) => {
  v.setSpawn(-34, -16);
  v.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  v.velocity.set(22, 0, 0);

  let clearance = Infinity;
  const steps = Math.round(4.5 / DT);
  for (let i = 0; i < steps; i++) {
    v.step(DT, { throttle: 0.35, brake: 0, steer: 0, handbrake: false });
    clearance = Math.min(clearance, chassisClearance(v, terrain));
  }

  check('valores finitos', isFiniteVehicle(v));
  check('el chasis raspa sin hundirse en los badenes', clearance > -0.03,
    `holgura mínima ${(clearance * 1000).toFixed(1)} mm`);
  check('sigue en la carretera de pruebas', Math.abs(v.position.z + 16) < 12,
    `z=${v.position.z.toFixed(1)}`);
});

scenario('Aparición sobre la meseta sin enterrarse', (_p, terrain, v) => {
  v.setSpawn(-32, 28); // zona de meseta, con pendiente
  const clearance0 = chassisClearance(v, terrain);
  run(v, 3, NO_INPUT);
  const clearance = chassisClearance(v, terrain);

  check('aparece por encima del terreno', clearance0 > -0.005,
    `holgura inicial ${(clearance0 * 1000).toFixed(1)} mm`);
  check('se asienta sin hundirse', clearance > -0.02,
    `holgura ${(clearance * 1000).toFixed(1)} mm`);
  check('las ruedas apoyan', v.cornerStates.every((s) => s.contact));
});

// ------------------------------------------------ 5c. obstáculos sólidos
scenario('Las rocas y troncos son sólidos', (p, terrain, _v) => {
  void _v;
  const field = new ObstacleField();
  field.add({ x: 0, z: 14, radius: 1.3, top: terrain.heightAt(0, 14) + 2.5 });
  const solid = new Vehicle(p, terrain, field);
  solid.setSpawn(0, 0);

  run(solid, 6, { throttle: 1, brake: 0, steer: 0, handbrake: false });

  check('valores finitos', isFiniteVehicle(solid));
  check('el coche no atraviesa el obstáculo', solid.position.z < 13.4,
    `z=${solid.position.z.toFixed(2)} m`);
  check('no rebota con violencia', Math.abs(solid.velocity.z) < 12,
    `vz=${solid.velocity.z.toFixed(2)} m/s`);
  check('no se queda clavado', solid.position.y > terrain.heightAt(0, solid.position.z) + 0.3,
    `y=${solid.position.y.toFixed(2)} m`);

  // Sin obstáculo el mismo recorrido sí llega más allá (la colisión hace efecto)
  const free = new Vehicle(p, terrain);
  free.setSpawn(0, 0);
  run(free, 6, { throttle: 1, brake: 0, steer: 0, handbrake: false });
  check('el obstáculo frena el paso', free.position.z > solid.position.z + 4,
    `libre z=${free.position.z.toFixed(2)} vs bloqueado z=${solid.position.z.toFixed(2)}`);
});

// --------------------------------------- 5d. circuito y mapa cerrado
scenario('El mapa está cerrado (muro invisible)', (_p, _t, v) => {
  v.position.set(200, 5, 0);
  v.velocity.set(30, 0, -10);
  enforceTrackBounds(v);

  check('recorta fuera del límite', v.position.x === TRACK_BOUND, `x=${v.position.x}`);
  check('amortigua la salida sin rebotar', v.velocity.x <= 0 && v.velocity.x > -10,
    `vx=${v.velocity.x.toFixed(2)} m/s`);
  check('respeta el otro eje', v.position.z === 0 && v.velocity.z === -10);

  v.position.set(10, 1, -20);
  v.velocity.set(5, 0, 5);
  enforceTrackBounds(v);
  check('no toca a quien está dentro', v.position.x === 10 && v.position.z === -20 &&
    v.velocity.x === 5 && v.velocity.z === 5);
});

scenario('Las calzadas ciñen el terreno y caben en el mapa', (_p, terrain, _v) => {
  void _v;
  for (const id of SMALL_ROAD_IDS) {
    const def = TRACKS[id];
    const handle = buildTrack(def, terrain);
    let verts = 0;
    let badPos = 0;
    const wp = new THREE.Vector3();
    handle.group.updateMatrixWorld(true);
    const isInstanced = (o: THREE.Object3D): o is THREE.InstancedMesh =>
      (o as THREE.InstancedMesh).isInstancedMesh === true;
    handle.group.traverse((o) => {
      if (isInstanced(o)) return;
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const posAttr = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        verts++;
        wp.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
        if (!Number.isFinite(wp.x + wp.y + wp.z)) badPos++;
        if (Math.abs(wp.x) > 156 || Math.abs(wp.z) > 156) badPos++;
        if (wp.y < -8 || wp.y > 40) badPos++;
      }
    });
    let furniture = 0;
    handle.group.traverse((o) => {
      if (isInstanced(o)) furniture += o.count;
    });

    check(`trazado ${def.name}: malla válida`, verts > 800 && badPos === 0,
      `${verts} vértices en cinta + ${furniture} piezas de mobiliario`);

    // La calzada debe mirar al cielo: un devanado invertido la haría invisible
    // (backface culling) aunque los vértices sean correctos.
    const road = handle.group.children[0] as THREE.Mesh;
    const idx = road.geometry.getIndex();
    if (idx) {
      const pa = new THREE.Vector3().fromBufferAttribute(
        road.geometry.getAttribute('position') as THREE.BufferAttribute, idx.getX(0));
      const pb = new THREE.Vector3().fromBufferAttribute(
        road.geometry.getAttribute('position') as THREE.BufferAttribute, idx.getX(1));
      const pc = new THREE.Vector3().fromBufferAttribute(
        road.geometry.getAttribute('position') as THREE.BufferAttribute, idx.getX(2));
      const faceNy = new THREE.Vector3()
        .subVectors(pb, pa)
        .cross(new THREE.Vector3().subVectors(pc, pa)).normalize().y;
      check(`trazado ${def.name}: mira hacia arriba`, faceNy > 0.9, `ny=${faceNy.toFixed(3)}`);
    }

    // Trazado interesante y conducible: ni óvalo soso ni horquillas imposibles.
    // El tope (2500 m) cubre la Barranquilla de ~2 km por todo el mapa.
    const len = trackLength(def);
    check(`trazado ${def.name}: longitud de circuito`, len > 250 && len < 2500,
      `${len.toFixed(0)} m`);
    const s = trackSpawn(def);
    check(`trazado ${def.name}: salida dentro del mapa`,
      Math.abs(s.x) < 145 && Math.abs(s.z) < 145 && Number.isFinite(s.yaw),
      `(${s.x}, ${s.z}) yaw=${s.yaw.toFixed(2)}`);
  }
});

// --------------------------------------- 5d. rugosidad al mínimo y al máximo
scenario('Rugosidad 0 y 2: el coche sigue apoyado y nada se hunde', (p, _terrain, v) => {
  for (const r of [0, 2]) {
    p.set('roughness', r);
    const s = trackSpawn(TRACKS.monaco);
    v.setSpawn(s.x, s.z, s.yaw);
    run(v, 2, NO_INPUT);

    check(`rugosidad ${r}: valores finitos`, isFiniteVehicle(v));
    check(`rugosidad ${r}: las 4 ruedas apoyan`, v.cornerStates.every((st) => st.contact));
    check(`rugosidad ${r}: altura de rodaje sana`, v.position.y > -5 && v.position.y < 30,
      `y=${v.position.y.toFixed(2)} m`);
  }
  p.set('roughness', 1);

  p.set('roughness', 1);
});

// ------------------- 5d-ter. el terreno nunca asoma por las calzadas
/**
 * Superficie renderizada del terreno en (x, z): la malla es una rejilla de
 * paso 1 m cuyos vértices valen `carve(x, z)`, y entre ellos la GPU interpola
 * linealmente — esta función reproduce esa interpolación.
 */
function meshSurfaceAt(carve: (x: number, z: number) => number, x: number, z: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fz = z - z0;
  const h00 = carve(x0, z0);
  const h10 = carve(x0 + 1, z0);
  const h01 = carve(x0, z0 + 1);
  const h11 = carve(x0 + 1, z0 + 1);
  return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
}

scenario('El terreno esculpido nunca asoma por las calzadas', (p, terrain, _v) => {
  void _v;
  // La pista y la hierba son dos interpolaciones distintas de la misma función
  // de altura: sin esculpir el terreno bajo el corredor, la cuerda de la
  // hierba (paso 1 m) se cuela por encima de la cinta en valles y curvas —
  // "la hierba asoma por la pista". Aquí se mide la garantía real: malla del
  // terreno por debajo de la cinta en todo el corredor, y el borde bajando en
  // pendiente suave (sin peldaño de arcén).
  for (const r of [0, 1, 2]) {
    p.set('roughness', r);
    const carve = makeTrackCarve(terrain);
    // Ejes para detectar cruces entre calzadas (no dependen de la rugosidad).
    const legacyRoads = legacySharedRoads();
    const axes = new Map(legacyRoads.map((road) => [road.id, trackCenterline(road, 600)]));
    // ¿El punto cae dentro de la cinta de OTRO trazado? Ahí hay carretera
    // sobre carretera (sin puentes en el juego): la malla sirve a la más
    // alta y la garantía de "hierba por debajo" solo aplica a la cinta
    // superior, que sí tapa. Se excluyen esos puntos (+1 m por el paso del
    // muestreo del eje); fuera de los cruces la garantía sigue intacta.
    const underOtherRoad = (id: TrackDef['id'], x: number, z: number): boolean => {
      for (const other of legacyRoads) {
        if (other.id === id) continue;
        const hw2 = other.width / 2 + 1;
        const cl = axes.get(other.id)!;
        for (let k = 0; k < cl.length; k += 2) {
          const dx = x - cl[k].x;
          const dz = z - cl[k].z;
          if (dx * dx + dz * dz < hw2 * hw2) return true;
        }
      }
      return false;
    };
    let minGap = Infinity;
    let minGapAt = '';
    let maxLipNormal = 0;
    let maxLipWhoops = 0;
    for (const def of legacyRoads) {
      const id = def.id;
      const hw = def.width / 2;
      const center = trackCenterline(def, Math.round(trackLength(def) / 2));
      const n = center.length;
      for (let i = 0; i < n; i += 2) {
        const c = center[i];
        const nx = center[(i + 1) % n];
        const px = center[(i - 1 + n) % n];
        const tx = nx.x - px.x;
        const tz = nx.z - px.z;
        const len = Math.hypot(tx, tz) || 1;
        const sx = -tz / len;
        const sz = tx / len;
        for (const frac of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]) {
          const o = frac * hw;
          const x = c.x + sx * o;
          const z = c.z + sz * o;
          if (underOtherRoad(id, x, z)) continue;
          const road = carve.roadHeight(x, z);
          if (road === null) continue;
          const gap = road - meshSurfaceAt(carve, x, z);
          if (gap < minGap) {
            minGap = gap;
            minGapAt = `[${x.toFixed(1)}, ${z.toFixed(1)}] (eje ${def.id})`;
          }
          if (Math.abs(frac) > 0.9) {
            // Franja de badenes (coherente con terrain.ts): donde el terreno
            // ondula a propósito el hombro no se percibe.
            const inWhoops = Math.abs(z + 16) < 10 && Math.abs(x) < 55;
            if (inWhoops) maxLipWhoops = Math.max(maxLipWhoops, gap);
            else maxLipNormal = Math.max(maxLipNormal, gap);
          }
        }
      }
    }
    check(`rugosidad ${r}: la hierba no asoma por la pista`, minGap > 0.003,
      `holgura mín ${(minGap * 1000).toFixed(1)} mm en ${minGapAt}`);
    // El borde debe bajar en pendiente, no en peldaño: en llano la holgura es
    // la mínima (2 cm) y crece con la curvatura local (la cuerda de la malla
    // se levanta sobre la cinta en los valles). En la franja de badenes la
    // ondulación del terreno de tierra la absorbe.
    check(`rugosidad ${r}: el borde baja en pendiente en terreno normal`, maxLipNormal < 0.03 + 0.085 * r,
      `salto máx ${(maxLipNormal * 1000).toFixed(0)} mm (<${((0.03 + 0.085 * r) * 1000).toFixed(0)} mm)`);
    check(`rugosidad ${r}: en badenes el hombro se absorbe en la ondulación`, maxLipWhoops < 0.03 + 0.11 * r,
      `salto máx ${(maxLipWhoops * 1000).toFixed(0)} mm (<${((0.03 + 0.11 * r) * 1000).toFixed(0)} mm)`);
  }
  p.set('roughness', 1);
});

// --------------------------------------- 5e. la cámara no tiembla a velocidad
scenario('La cámara de persecución no mete tirones a 25 m/s', () => {
  const rig = new CameraRig();
  const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 1200);
  const fake = {
    position: new THREE.Vector3(0, 1, 0),
    quaternion: new THREE.Quaternion(),
    velocity: new THREE.Vector3(0, 0, 25),
    hoodY: 0.9,
    // API de pose interpolada (física a paso fijo → dibujo a dt de frame)
    renderPosition(_alpha: number, out: THREE.Vector3) {
      return out.copy(this.position);
    },
    renderQuaternion(_alpha: number, out: THREE.Quaternion) {
      return out.copy(this.quaternion);
    },
  };
  const internals = rig as unknown as { smoothPos: THREE.Vector3 };
  const dt = 1 / 60;
  let maxJump = 0;
  const prev = new THREE.Vector3();
  let first = true;
  for (let i = 0; i < 300; i++) {
    fake.position.z += 25 * dt; // el coche avanza a 90 km/h
    rig.apply(camera, fake as never, dt);
    if (i > 60) {
      maxJump = Math.max(maxJump, camera.position.distanceTo(prev));
    }
    prev.copy(camera.position);
    if (first) {
      first = false;
    }
  }
  const dx = camera.position.x - fake.position.x;
  const dz = camera.position.z - fake.position.z;
  const sep = Math.hypot(dx, dz);

  // La cámara es una copia del punto suavizado: ningún recorte posterior al
  // lerp (ese recorte era el tembleque a alta velocidad).
  check('la cámara sale del suavizado sin recortes', camera.position.distanceTo(internals.smoothPos) < 1e-9);
  check('a 90 km/h no hay saltos por fotograma', maxJump < 0.8, `${(maxJump * 100).toFixed(0)} cm/fotograma`);
  // La persecución se retrasa con la velocidad (speed*0.05, tope 4 m): a 90 km/h
  // el tope es la distancia efectiva, no la base.
  const speed = 25;
  check('la distancia converge al tope del 5 %', sep <= (rig.distance + Math.min(4, speed * 0.05)) * 1.05 + 0.05,
    `sep=${sep.toFixed(2)} m, tope=${((rig.distance + Math.min(4, speed * 0.05)) * 1.05).toFixed(2)} m`);
});

// ------------------------- 5e-bis. el render interpolado no tiembla
scenario('El render interpolado no tiembla con fotogramas irregulares a 25 m/s', (_p, _t, v) => {
  // La física corre a paso fijo (1/300 s) y el dibujo a dt de frame: sin
  // interpolar entre subpasos, el render muestrea la fase del acumulador y el
  // coche da vaivenes de varios cm por fotograma (proporcional a la
  // velocidad), que es la "vibración a alta velocidad". Con la interpolación
  // el movimiento es uniforme salvo ruido físico.
  let throttle = 0;
  for (let i = 0; i < 300 * 30 && v.velocity.z < 25; i++) {
    throttle = Math.max(0, Math.min(1, throttle + (25 - v.velocity.z) * 0.02));
    v.step(DT, { ...NO_INPUT, throttle });
  }
  const frameTimes = [1 / 60, 1.07 / 60, 0.91 / 60, 1 / 60, 1.11 / 60, 0.94 / 60];
  let acc = 0;
  let fi = 0;
  let t = 0;
  const zs: number[] = [];
  const raws: number[] = [];
  const vzs: number[] = [];
  const ts: number[] = [];
  const pos = new THREE.Vector3();
  for (let frame = 0; frame < 240; frame++) {
    const frameDt = frameTimes[fi++ % frameTimes.length];
    t += frameDt;
    acc += frameDt;
    while (acc >= DT) {
      acc -= DT;
      throttle = Math.max(0, Math.min(1, throttle + (25 - v.velocity.z) * 0.02));
      v.step(DT, { ...NO_INPUT, throttle });
    }
    v.renderPosition(acc / DT, pos);
    zs.push(pos.z);
    raws.push(v.position.z);
    vzs.push(v.velocity.z);
    ts.push(t);
  }
  let maxJit = 0;
  let maxRaw = 0;
  for (let i = 1; i < zs.length; i++) {
    const dtf = ts[i] - ts[i - 1];
    const vAvg = (vzs[i] + vzs[i - 1]) / 2;
    maxJit = Math.max(maxJit, Math.abs(zs[i] - zs[i - 1] - vAvg * dtf));
    maxRaw = Math.max(maxRaw, Math.abs(raws[i] - raws[i - 1] - vAvg * dtf));
  }
  check('valores finitos', isFiniteVehicle(v));
  check('el coche avanza a la velocidad de crucero', v.velocity.z > 20,
    `${v.velocity.z.toFixed(1)} m/s`);
  check('la pose interpolada es uniforme (<0,5 mm/fotograma)', maxJit < 0.0005,
    `${(maxJit * 1000).toFixed(3)} mm`);
  check('sin interpolar sí temblaba (la prueba mide lo que importa)', maxRaw > 0.01,
    `${(maxRaw * 1000).toFixed(1)} mm/fotograma`);
});

// ------------------------- 5e-ter. sin ringing del giro de rueda
scenario('Sin ringing del giro de rueda al rodar con freno motor', (p, _t, v) => {
  // Subir a 8 m/s y dejar rodar hasta casi pararse. Con κ instantánea (vRef
  // clampeado a 1,2 m/s) el integrador explícito del giro entraba en ciclo
  // límite: ringing de 120-150 Hz por debajo de 2 m/s con |κ| ~ 0,03 y
  // aceleraciones alternas de más de 1 g. Ahora la κ va amortiguada.
  // Terreno plano: aquí se mide el modo numérico, no la excitación del terreno.
  // Se rueda por la recta oeste de Barranquilla (asfalto, 190 m): el carril
  // de tierra/hierba mete su propia dinámica de suelo blando en la medida.
  p.set('roughness', 0);
  const ms = trackSpawn(TRACKS.monaco);
  v.setSpawn(ms.x, ms.z, ms.yaw);
  let throttle = 0;
  for (let i = 0; i < 300 * 20 && v.velocity.z < 7.8; i++) {
    throttle = Math.max(0, Math.min(1, throttle + (8 - v.velocity.z) * 0.02));
    v.step(DT, { ...NO_INPUT, throttle });
  }
  // Se suelta el gas en rampa (1,5 s) en vez de cortarlo de golpe: tras un
  // acelerón con patinaje, el volante motor guarda inercia y un corte
  // seco la descarga de golpe sobre el coche (empujón real, no ringing).
  // Aquí se mide la rodadura posterior, no el transitorio de soltar el gas.
  for (let i = 0; i < Math.round(1.5 / DT); i++) {
    throttle = Math.max(0, throttle - DT / 1.5);
    v.step(DT, { ...NO_INPUT, throttle });
  }
  run(v, 1, NO_INPUT); // transitorio de soltar el gas fuera de la medición
  let peakKappa = 0;
  let peakSlipV = 0;
  let maxDeltaV = 0;
  let prevVz = v.velocity.z;
  for (let i = 0; i < 300 * 30 && v.velocity.z > 0.3; i++) {
    v.step(DT, NO_INPUT);
    for (const st of v.cornerStates) {
      peakKappa = Math.max(peakKappa, Math.abs(st.kappa));
      // solo la banda baja: a más velocidad el freno motor genera un
      // deslizamiento negativo pequeño y físico (κ ~ 0,02).
      if (v.velocity.z < 3) {
        peakSlipV = Math.max(peakSlipV, Math.abs(st.wheelOmega * v.wheelRadius - v.velocity.z));
      }
    }
    maxDeltaV = Math.max(maxDeltaV, Math.abs(v.velocity.z - prevVz));
    prevVz = v.velocity.z;
  }
  check('valores finitos', isFiniteVehicle(v));
  check('ha rodado hasta casi pararse', v.velocity.z < 0.6, `${v.velocity.z.toFixed(2)} m/s`);
  check('κ sin ciclo límite', peakKappa < 0.02, `|κ| pico ${peakKappa.toFixed(4)}`);
  check('deslizamiento acotado a baja velocidad', peakSlipV < 0.02,
    `|ωR − v| pico ${peakSlipV.toFixed(4)} m/s`);
  check('sin tirones de velocidad por paso', maxDeltaV < 0.004,
    `|Δv| pico ${maxDeltaV.toFixed(4)} m/s`);
});

// --------------------------------------- 5f. el todoterreno también funciona
scenario('Todoterreno 4x4: se estabiliza con su altura', (p, terrain, _v) => {
  void _v;
  const spec = CARS.offroad;
  p.applyPreset(spec.preset);
  const v = new Vehicle(p, terrain, undefined, 'offroad');
  v.setSpawn(0, 0);
  run(v, 6, NO_INPUT);
  const ground = terrain.heightAt(0, 0);
  const heightErr = Math.abs(v.position.y - (ground + spec.comHeight));

  check('valores finitos', isFiniteVehicle(v));
  check('altura de rodaje del 4x4', heightErr < 0.04, `error ${heightErr.toFixed(4)} m`);
  check('las 4 ruedas apoyan', v.cornerStates.every((s) => s.contact));
  check('no se hunde en reposo', chassisClearance(v, terrain) > -0.02,
    `holgura ${(chassisClearance(v, terrain) * 1000).toFixed(1)} mm`);
});

scenario('Todoterreno: la tracción total acelera sin patinar', (p, terrain, _v) => {
  void _v;
  const spec = CARS.offroad;
  p.applyPreset(spec.preset);
  const v = new Vehicle(p, terrain, undefined, 'offroad');
  v.setSpawn(0, 0);
  run(v, 1, NO_INPUT);
  run(v, 8, { ...NO_INPUT, throttle: 1 });

  check('valores finitos', isFiniteVehicle(v));
  check('el 4x4 acelera', v.telemetry.speed > 20,
    `${v.telemetry.speed.toFixed(1)} m/s (${v.telemetry.speedKph.toFixed(0)} km/h)`);
  check('sin vuelco con el CdM alto', Math.abs(v.telemetry.roll) < 8,
    `alabeo ${v.telemetry.roll.toFixed(1)}°`);
});

scenario('Todoterreno: sin hundimiento en los badenes', (p, terrain, _v) => {
  void _v;
  const spec = CARS.offroad;
  p.applyPreset(spec.preset);
  const v = new Vehicle(p, terrain, undefined, 'offroad');
  v.setSpawn(-34, -16);
  v.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  v.velocity.set(22, 0, 0);

  let clearance = Infinity;
  const steps = Math.round(4.5 / DT);
  for (let i = 0; i < steps; i++) {
    v.step(DT, { throttle: 0.35, brake: 0, steer: 0, handbrake: false });
    clearance = Math.min(clearance, chassisClearance(v, terrain));
  }

  check('valores finitos', isFiniteVehicle(v));
  check('el 4x4 raspa sin hundirse', clearance > -0.03,
    `holgura mínima ${(clearance * 1000).toFixed(1)} mm`);
});

// -------------------------------------------------- 6. parámetros extremos
scenario('Estabilidad con parámetros extremos', (p, _t, v) => {  p.set('fSpring', 85);
  p.set('rSpring', 90);
  p.set('fBump', 400);
  p.set('rBump', 400);
  p.set('fRebound', 800);
  p.set('rRebound', 800);
  p.set('fArb', 70);
  p.set('rArb', 70);
  p.set('tireVertStiff', 520);
  p.set('tireVertDamp', 100);
  p.set('roughness', 2);
  p.set('enginePower', 2);
  p.set('steerLock', 50);

  run(v, 4, (t) => ({ throttle: 1, brake: 0, steer: Math.sin(t * 3), handbrake: false }));

  check('valores finitos', isFiniteVehicle(v));
  check('posición acotada', Math.abs(v.position.x) < 400 && Math.abs(v.position.z) < 400,
    `(${v.position.x.toFixed(1)}, ${v.position.z.toFixed(1)})`);
  check('recorrido dentro de límites físicos', v.cornerStates.every((s) => s.s > -0.09 && s.s < 0.11),
    v.cornerStates.map((s) => `${(s.s * 1000).toFixed(0)}mm`).join(' '));
});

// ------------------------------- 6b. visual sincronizado con la física
scenario('Visual del coche sincronizado con la física', (_p, _t, v) => {
  const car = new CarVisual();
  run(v, 2, { ...NO_INPUT, throttle: 0.8 });
  run(v, 1.5, (t) => ({ throttle: 0.5, brake: 0, steer: Math.sin(t * 2) * 0.5, handbrake: false }));
  car.update(v, 1 / 60);

  check('grupo del coche coincide con el chasis', car.group.position.distanceTo(v.position) < 1e-9);
  check('orientación del coche coincide', Math.abs(car.group.quaternion.dot(v.quaternion)) > 1 - 1e-9);

  let wheelsOk = true;
  const springScales: number[] = [];
  for (let i = 0; i < 4; i++) {
    const st = v.cornerStates[i];
    const c = v.corners[i];
    const expected = c.yStatic + st.s + Math.min(st.tireDeflection, VISUAL_TIRE_DEFLECTION);
    const w = car.wheels[i];
    if (Math.abs(w.pivot.position.y - expected) > 1e-6) wheelsOk = false;
    if (Math.abs(w.pivot.rotation.y - st.steer) > 1e-9) wheelsOk = false;
    springScales.push(w.spring.scale.y);
  }
  const spread = Math.max(...springScales) - Math.min(...springScales);
  check('las ruedas siguen el recorrido físico', wheelsOk);
  check('los muelles responden al recorrido', spread > 0.02, `dispersión ${(spread * 100).toFixed(1)}%`);

  let bad = 0;
  let count = 0;
  car.group.traverse((o) => {
    count++;
    const p = o.position;
    if (!Number.isFinite(p.x + p.y + p.z)) bad++;
    const q = o.quaternion;
    if (!Number.isFinite(q.x + q.y + q.z + q.w)) bad++;
  });
  check('todas las transformaciones son finitas', bad === 0 && count > 40, `${count} objetos, ${bad} inválidos`);
});

// --------------------------------------- 6c. ley de carga potencial
scenario('Ley de carga potencial del neumático', () => {
  // Milliken & Milliken (RCVD fig. 2.9): al duplicar la carga el μ cae
  // ~12 % (1.10 → 0.97), es decir F ∝ Fz^0.85, no lineal.
  const fz0 = 4000;
  const cfg = { mu: 1, loadSens: 0.15, fzNominal: fz0 };
  const f1 = tireForces(fz0, 0.05, 0.05, cfg, { fx: 0, fy: 0 });
  const f2 = tireForces(2 * fz0, 0.05, 0.05, cfg, { fx: 0, fy: 0 });
  const mu1 = Math.hypot(f1.fx, f1.fy) / fz0;
  const mu2 = Math.hypot(f2.fx, f2.fy) / (2 * fz0);
  const ratio = mu2 / mu1;

  check('a carga nominal el μ es el del compuesto', Math.abs(mu1 - 1) < 0.02, `μ=${mu1.toFixed(3)}`);
  check('duplicar la carga quita ~10 % de μ', ratio > 0.87 && ratio < 0.93, `×${ratio.toFixed(3)}`);
  check('la fuerza total sigue creciendo con la carga', Math.hypot(f2.fx, f2.fy) > Math.hypot(f1.fx, f1.fy));
});

// --------------------------------------- 6d. mapa de superficies
scenario('El agarre depende de la superficie', (_p, terrain, _v) => {
  void _v;
  const muAt = (x: number, z: number): number =>
    terrain.surfaceMuAt ? terrain.surfaceMuAt(x, z) : 1;
  const meta = trackSpawn(TRACKS.monaco);
  const baja = trackSpawn(LEGACY_ROADS.baja);

  check('la meta de Barranquilla es asfalto', muAt(meta.x, meta.z) > 0.95,
    `μ=${muAt(meta.x, meta.z).toFixed(2)}`);
  check('la salida de Baja es tierra', muAt(baja.x, baja.z) > 0.5 && muAt(baja.x, baja.z) < 0.7,
    `μ=${muAt(baja.x, baja.z).toFixed(2)}`);
  check('el paddock es asfalto', muAt(0, 0) > 0.95, `μ=${muAt(0, 0).toFixed(2)}`);
  check('el campo es hierba', muAt(GRASS_X, GRASS_Z) < 0.5, `μ=${muAt(GRASS_X, GRASS_Z).toFixed(2)}`);
  check('asfalto > tierra > hierba',
    muAt(meta.x, meta.z) > muAt(baja.x, baja.z) && muAt(baja.x, baja.z) > muAt(GRASS_X, GRASS_Z));
});

// --------------------------------------- 6e. pico de G = μ (alce)
scenario('El pico de G lateral iguala al agarre (asfalto vs hierba)', (p, terrain, v) => {
  // Maniobra del alce a 16 m/s: en asfalto el pico debe rozar μ (≈1 g con
  // el compuesto sport); en hierba (μ≈0.4) tiene que caer a menos de la mitad.
  const runMoose = (x: number, z: number, yaw: number): number => {
    v.setSpawn(x, z, yaw);
    v.velocity.set(Math.sin(yaw) * 16, 0, Math.cos(yaw) * 16);
    run(v, 0.5, NO_INPUT);
    let peak = 0;
    const steps = Math.round(2.2 / DT);
    for (let i = 0; i < steps; i++) {
      const t = i * DT;
      v.step(DT, {
        throttle: 0.25,
        brake: 0,
        steer: 0.6 * Math.sin(t * 2 * Math.PI * 0.45),
        handbrake: false,
      });
      peak = Math.max(peak, Math.abs(v.telemetry.gLat));
    }
    return peak;
  };
  const s = trackSpawn(TRACKS.monaco);
  const gAsphalt = runMoose(s.x, s.z, s.yaw);
  const gGrass = runMoose(GRASS_X, GRASS_Z, 0);

  check('en asfalto el pico roza μ (≈1 g)', gAsphalt > 0.8 && gAsphalt < 1.4,
    `pico ${gAsphalt.toFixed(2)} g (compuesto ${p.get('tireMu')})`);
  check('en hierba el pico cae (<0.65 g)', gGrass < 0.65, `pico ${gGrass.toFixed(2)} g`);
  check('el asfalto agarra más que la hierba', gAsphalt > gGrass + 0.25,
    `${gAsphalt.toFixed(2)}g vs ${gGrass.toFixed(2)}g`);
  void terrain;
});

// -------------------------------------------- 7. métricas de puesta a punto
scenario('Métricas de puesta a punto', (p, _t, _v) => {
  void _t;
  void _v;
  const base = rideMetrics(p.get('fSpring') * 1000, p.get('fBump'), p.get('fRebound'), FRONT_KINEMATICS, SPRUNG_MASS_FRONT);
  const stiff = rideMetrics(60_000, p.get('fBump'), p.get('fRebound'), FRONT_KINEMATICS, SPRUNG_MASS_FRONT);
  const rear = rideMetrics(p.get('rSpring') * 1000, p.get('rBump'), p.get('rRebound'), REAR_KINEMATICS, SPRUNG_MASS_REAR);

  check('frecuencia delantera en rango', base.frequency > 1 && base.frequency < 2.2, `${base.frequency.toFixed(2)} Hz`);
  check('frecuencia trasera en rango', rear.frequency > 1 && rear.frequency < 2.4, `${rear.frequency.toFixed(2)} Hz`);
  check('muelle más duro → más frecuencia', stiff.frequency > base.frequency * 1.35,
    `${base.frequency.toFixed(2)} → ${stiff.frequency.toFixed(2)} Hz`);
  check('amortiguamiento razonable', base.zetaBump > 0.15 && base.zetaRebound > base.zetaBump,
    `ζ comp=${base.zetaBump.toFixed(2)} reb=${base.zetaRebound.toFixed(2)}`);
});

// -------------------------------------------- 8. realismo (freno motor, dirección, camber, cambios, suelo)
scenario('El freno motor retiene al soltar el gas', (p, terrain, v) => {
  // En llano (rugosidad 0), soltando el gas a 25 m/s la deceleración debe
  // superar claramente la de aero + rodadura sola (~0,29 m/s² en el Tesla):
  // el freno motor aporta ~0,2 m/s² más en marcha larga.
  p.set('roughness', 0);
  v.setSpawn(0, 0, 0);
  v.velocity.set(0, 0, 25);
  run(v, 8, NO_INPUT); // la caja llega a marchas largas
  const v0 = v.telemetry.speed;
  run(v, 2, NO_INPUT);
  const v1 = v.telemetry.speed;
  const decel = (v0 - v1) / 2;

  check('valores finitos', isFiniteVehicle(v));
  check('retiene más que aero + rodadura', decel > 0.38, `${decel.toFixed(2)} m/s²`);
  check('no se clava (retención creíble)', decel < 1.2, `${decel.toFixed(2)} m/s²`);
  void terrain;
});

scenario('La dirección se recorta con la velocidad', (p, _t, v) => {
  // A 3 m/s el tope completo; a 30 m/s el ángulo debe quedar muy por debajo
  // del tope de parking (32°), aunque sin llegar a cero.
  const lockDeg = p.get('steerLock');
  v.setSpawn(0, 0, 0);
  v.velocity.set(0, 0, 3);
  run(v, 0.5, { ...NO_INPUT, steer: 1 });
  const slowSteer = Math.max(...v.cornerStates.map((s) => Math.abs(s.steer))) * 180 / Math.PI;

  v.setSpawn(0, 0, 0);
  v.velocity.set(0, 0, 30);
  run(v, 0.5, { ...NO_INPUT, steer: 1 });
  const fastSteer = Math.max(...v.cornerStates.map((s) => Math.abs(s.steer))) * 180 / Math.PI;

  // Modo prueba (Shift): 25 % más de volante a alta velocidad, sin pasar del
  // tope de cremallera.
  v.setSpawn(0, 0, 0);
  v.velocity.set(0, 0, 30);
  run(v, 0.5, { ...NO_INPUT, steer: 1, testMode: true });
  const boostSteer = Math.max(...v.cornerStates.map((s) => Math.abs(s.steer))) * 180 / Math.PI;

  check('valores finitos', isFiniteVehicle(v));
  check('en parado/casi parado hay tope completo', slowSteer > lockDeg - 2, `${slowSteer.toFixed(1)}°`);
  check('a 108 km/h se recorta (<12°)', fastSteer < 12, `${fastSteer.toFixed(1)}°`);
  check('a 108 km/h sigue habiendo dirección', fastSteer > 1, `${fastSteer.toFixed(1)}°`);
  check('Shift da un 25 % más de volante', boostSteer > fastSteer * 1.2 && boostSteer < fastSteer * 1.3,
    `${fastSteer.toFixed(1)}° → ${boostSteer.toFixed(1)}°`);
  check('ni con Shift se pasa del tope', boostSteer <= lockDeg + 1e-6, `${boostSteer.toFixed(1)}°`);
});

scenario('El camber empuja pero no tira en recta', () => {
  // Con el mismo camber en ambos lados la resultante lateral es nula
  // (simetría en espejo); y el empuje por rueda es apreciable (~100 N).
  const cfg = { mu: 1, loadSens: 0.15, fzNominal: 4000 };
  const left = tireForces(4000, 0, 0, cfg, { fx: 0, fy: 0 }, -0.03, -1);
  const right = tireForces(4000, 0, 0, cfg, { fx: 0, fy: 0 }, -0.03, 1);
  const plain = tireForces(4000, 0, 0, cfg, { fx: 0, fy: 0 });

  check('el camber genera empuje', Math.abs(left.fy) > 50, `${left.fy.toFixed(0)} N`);
  check('simétrico: no tira a ningún lado', Math.abs(left.fy + right.fy) < 1,
    `${(left.fy + right.fy).toFixed(2)} N`);
  check('orden de magnitud realista', Math.abs(left.fy) < CAMBER_STIFFNESS * 4000 * 0.05 + 200,
    `${left.fy.toFixed(0)} N`);
  void plain;
});

scenario('Los cambios cortan el par', () => {
  // Caja directa: al subir de marcha el par de la siguiente ventana debe
  // caer (corte) y recuperarse después.
  const dt = new Drivetrain();
  const cfg = { frontTorqueShare: 0, powerScale: 1, reverse: false };
  let omega = 20;
  let prevGear = 0;
  let dip = 1;
  let recovered = 0;
  for (let i = 0; i < 4000; i++) {
    omega += 0.02;
    const out = dt.update(DT, 1, omega, cfg);
    if (out.gearIndex !== prevGear) {
      prevGear = out.gearIndex;
      // Ventana de corte: los 0,22 s siguientes (~66 pasos)
      let minT = Infinity;
      for (let j = 0; j < 70; j++) {
        omega += 0.02;
        const o2 = dt.update(DT, 1, omega, cfg);
        minT = Math.min(minT, o2.driveTorque);
      }
      // Tras el corte el par vuelve (misma marcha, más rpm)
      for (let j = 0; j < 200; j++) {
        omega += 0.005;
        const o3 = dt.update(DT, 1, omega, cfg);
        recovered = Math.max(recovered, o3.driveTorque);
      }
      dip = minT;
      break;
    }
  }
  check('hubo cambio de marcha', prevGear > 0, `marcha ${prevGear + 1}`);
  check('el par cae durante el cambio', dip < recovered * 0.5,
    `corte ${dip.toFixed(0)} N·m vs ${recovered.toFixed(0)} N·m`);
});

/**
 * Balance run shared by the per-car balance scenario and K13 (E2-S2): on the
 * Barranquilla straight at 12 m/s with a fixed 0.25 steer, returns the mean
 * front-minus-rear slip angle [°] over the last 0.5 s, the peak body slip β [rad]
 * and whether ESP intervened at any point (always false for cars without aids).
 */
function balanceRun(p: ParamStore, terrain: Terrain, car: CarId): { meanDiff: number; peakBeta: number; espActive: boolean } {
  const s = trackSpawn(TRACKS.monaco);
  const fwdX = Math.sin(s.yaw);
  const fwdZ = Math.cos(s.yaw);
  p.applyPreset(CARS[car].preset);
  const v = new Vehicle(p, terrain, undefined, car);
  v.setSpawn(s.x, s.z, s.yaw);
  v.velocity.set(fwdX * 12, 0, fwdZ * 12);
  for (let i = 0; i < Math.round(0.5 / DT); i++) {
    v.step(DT, { throttle: 0.25, brake: 0, steer: 0, handbrake: false });
  }
  let dSum = 0;
  let n = 0;
  let peakBeta = 0;
  let espActive = v.telemetry.aidEsp === 0;
  for (let i = 0; i < Math.round(1.5 / DT); i++) {
    v.step(DT, { throttle: 0.25, brake: 0, steer: 0.25, handbrake: false });
    if (v.telemetry.aidEsp === 0) espActive = true;
    if (i > Math.round(1 / DT)) {
      const aF = (Math.abs(v.cornerStates[0].alpha) + Math.abs(v.cornerStates[1].alpha)) / 2;
      const aR = (Math.abs(v.cornerStates[2].alpha) + Math.abs(v.cornerStates[3].alpha)) / 2;
      dSum += aF - aR;
      n++;
      const q = v.quaternion;
      const fx = 2 * (q.x * q.z + q.w * q.y);
      const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
      const sp = Math.hypot(v.velocity.x, v.velocity.z);
      if (sp > 0.5) {
        peakBeta = Math.max(
          peakBeta,
          Math.acos(Math.max(-1, Math.min(1, (v.velocity.x * fx + v.velocity.z * fz) / sp))),
        );
      }
    }
  }
  return { meanDiff: (dSum / Math.max(1, n)) * 180 / Math.PI, peakBeta, espActive };
}

scenario('Balance en curva: subviraje en régimen medio', (p, _t, _v) => {
  void _v;
  // En la recta de Barranquilla a 12 m/s con volante fijo (demanda ≈0,7 g), los
  // tres coches deben ir de morro (alpha delantero > trasero) y sin
  // insinuar el trompo: es el balance seguro de un turismo de calle.
  for (const car of ['sport', 'offroad', 'kwid'] as const) {
    const { meanDiff, peakBeta } = balanceRun(p, _t, car);
    check(`${car} va de morro en apoyo (aF>aR)`, meanDiff > 0.15, `${car} Δ=${meanDiff.toFixed(2)}°`);
    check(`${car} estable (sin amago de trompo)`, peakBeta < 0.17, `${car} β=${(peakBeta * 180 / Math.PI).toFixed(1)}°`);
  }
});

scenario('Recuperación de derrape con contravolante', (p, terrain, _v) => {
  // En hierba lisa: derrape de potencia y recuperación. Con control
  // proporcional (manos que modulan) un derrape moderado se endereza; con
  // contravolante a tope un derrape grande también (el tope de dirección se
  // amplía a la deriva + 4° al corregir). Sin esa ampliación, el derrape
  // grande sería irrecuperable.
  p.set('roughness', 0);
  const betaAbs = (v: Vehicle): number => {
    const q = v.quaternion;
    const fx = 2 * (q.x * q.z + q.w * q.y);
    const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const sp = Math.hypot(v.velocity.x, v.velocity.z);
    if (sp < 0.5) return 0;
    return Math.acos(Math.max(-1, Math.min(1, (v.velocity.x * fx + v.velocity.z * fz) / sp)));
  };
  const sigma = (v: Vehicle): number => {
    const q = v.quaternion;
    const rx = -(1 - 2 * (q.y * q.y + q.z * q.z));
    const ry = -(2 * (q.x * q.y + q.w * q.z));
    const rz = -(2 * (q.x * q.z - q.w * q.y));
    const fx = 2 * (q.x * q.z + q.w * q.y);
    const fy = 2 * (q.y * q.z - q.w * q.x);
    const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const vl = v.velocity.x * rx + v.velocity.y * ry + v.velocity.z * rz;
    const vo = Math.abs(v.velocity.x * fx + v.velocity.y * fy + v.velocity.z * fz);
    return Math.atan2(vl, vo + 1e-3);
  };
  const attempt = (
    powerTime: number,
    proportional: boolean,
    slide = 0,
    speed = 10,
  ): { b0: number; b1: number; peak: number } => {
    p.applyPreset(CARS.sport.preset);
    const v = new Vehicle(p, terrain, undefined, 'sport');
    v.setSpawn(DRIFT_X, DRIFT_Z, 0);
    v.velocity.set(0, 0, speed);
    if (slide === 0) run(v, 0.5, { ...NO_INPUT, throttle: 0.3 });
    else {
      // Already sideways: nose to the right of the travel direction, wheels rolling.
      v.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -slide);
      for (const st of v.cornerStates) st.wheelOmega = speed / CARS.sport.wheelRadius;
    }
    run(v, powerTime, { throttle: 1, brake: 0, steer: 0.25, handbrake: false });
    const b0 = betaAbs(v);
    let peak = b0;
    const steps = Math.round(3 / DT);
    let modulating = proportional;
    for (let i = 0; i < steps; i++) {
      // Full countersteer until the car is nearly straight, then the hands follow it.
      if (Math.abs(sigma(v)) < 0.09) modulating = true;
      const st = modulating
        ? Math.max(-1, Math.min(1, ((sigma(v) * 180) / Math.PI) * 0.06))
        : -0.6;
      v.step(DT, { throttle: 0.3, brake: 0, steer: st, handbrake: false });
      peak = Math.max(peak, betaAbs(v));
    }
    return { b0, b1: betaAbs(v), peak };
  };
  const deg = (r: number): string => `${((r * 180) / Math.PI).toFixed(1)}°`;

  const mod = attempt(4.5, true);
  check('derrape moderado: hay deslizamiento', mod.b0 > 0.05, `β=${deg(mod.b0)}`);
  check(
    'derrape moderado se recupera modulando',
    mod.b1 < 0.11 && mod.peak < mod.b0 + 0.21,
    `${deg(mod.b0)} → ${deg(mod.b1)} (pico ${deg(mod.peak)})`,
  );
  const big = attempt(0, false, 0.35, 14);
  check('derrape grande: hay deslizamiento', big.b0 > 0.21, `β=${deg(big.b0)}`);
  check(
    'derrape grande se recupera con contravolante',
    big.b1 < 0.11 && big.peak < big.b0 + 0.21,
    `${deg(big.b0)} → ${deg(big.b1)} (pico ${deg(big.peak)})`,
  );
  void _v;
});

scenario('El suelo blando frena y hunde', (p, _t, v) => {
  // En llano (rugosidad 0): soltado a 15 m/s, en hierba debe perder más
  // velocidad que en asfalto; y parado, la rueda debe hundirse más.
  p.set('roughness', 0);
  const coast = (x: number, z: number): number => {
    v.setSpawn(x, z, 0);
    v.velocity.set(0, 0, 15);
    run(v, 1, NO_INPUT);
    const a = v.telemetry.speed;
    run(v, 3, NO_INPUT);
    return a - v.telemetry.speed;
  };
  const dropAsphalt = coast(0, 0);
  const dropGrass = coast(GRASS_X, GRASS_Z);

  const settle = (x: number, z: number): number => {
    v.setSpawn(x, z, 0);
    run(v, 4, NO_INPUT);
    return Math.max(...v.cornerStates.map((s) => s.tireDeflection));
  };
  const deflAsphalt = settle(0, 0);
  const deflGrass = settle(GRASS_X, GRASS_Z);

  check('valores finitos', isFiniteVehicle(v));
  check('en hierba retiene ~el doble que en asfalto', dropGrass > dropAsphalt * 1.8,
    `asfalto -${dropAsphalt.toFixed(2)} m/s vs hierba -${dropGrass.toFixed(2)} m/s`);
  check('en hierba la rueda se hunde más', deflGrass > deflAsphalt + 0.003,
    `${(deflAsphalt * 1000).toFixed(0)} → ${(deflGrass * 1000).toFixed(0)} mm`);
});

// --------------------------------------- 9. Nürburgring Nordschleife 1:1
scenario('Nordschleife 1:1: geometría, cotas y calzada', () => {
  // Longitud oficial del bucle sin GP: 20832 m (traza Touristenfahrten).
  check('longitud 1:1 (≈20,8 km)', Math.abs(LOOP_LENGTH - 20758) < 400, `${LOOP_LENGTH.toFixed(0)} m`);
  // Desnivel oficial: ~320 m (Breidscheid) a ~627 m (Hohe Acht).
  let mn = Infinity, mx = -Infinity;
  const probe = { x: 0, z: 0, y: 0 };
  for (let i = 0; i < 6919; i += 7) {
    stationPos(i, probe);
    if (probe.y < mn) mn = probe.y;
    if (probe.y > mx) mx = probe.y;
  }
  check('desnivel 1:1 (~300 m)', mn > 300 && mn < 360 && mx > 600 && mx < 660,
    `${mn.toFixed(0)} → ${mx.toFixed(0)} m`);
  // La física pisa la cota exacta de la pista en todo el anillo.
  const rt = new RingTerrain();
  let maxErr = 0;
  for (let s = 0; s < LOOP_LENGTH; s += 211) {
    const i = Math.round(s / 3.0002) % 6919;
    stationPos(i, probe);
    maxErr = Math.max(maxErr, Math.abs(rt.heightAt(probe.x, probe.z) - probe.y));
  }
  check('la física coincide con la cota (≤1 mm)', maxErr < 0.001, `err máx ${(maxErr * 1000).toFixed(2)} mm`);
  // Perfil vial: sin rampas imposibles ni rasantes que lancen el coche.
  let gmax = 0;
  let kMin = Infinity;
  const pa = { x: 0, z: 0, y: 0 };
  const pb = { x: 0, z: 0, y: 0 };
  const pc = { x: 0, z: 0, y: 0 };
  for (let i = 0; i < 6919; i++) {
    stationPos(i, pa);
    stationPos((i + 1) % 6919, pb);
    stationPos((i + 2) % 6919, pc);
    const d = Math.hypot(pb.x - pa.x, pb.z - pa.z) || 1;
    gmax = Math.max(gmax, Math.abs(pb.y - pa.y) / d);
    const k = Math.abs(pa.y - 2 * pb.y + pc.y) / (d * d);
    if (k > 1e-9) kMin = Math.min(kMin, 1 / k);
  }
  check('pendiente máxima de carretera (<15 %)', gmax < 0.15, `${(gmax * 100).toFixed(1)} %`);
  check('rasantes suaves (Rmin > 100 m)', kMin > 100, `Rmin ${kMin.toFixed(0)} m`);
  // Esculpido: bajo la cinta la hierba queda por debajo (4 cm en recta,
  // más en curva: la cinta curva dentro de la celda y el plano la cortaría).
  stationPos(100, probe);
  const wantCarve = Math.min(0.25, 0.04 + 3 * Math.abs(curvatureAt(100 * RING_STEP)));
  const onRoad = rt.meshHeightAt(probe.x, probe.z);
  check('esculpido bajo la cinta (regla adaptativa)', Math.abs(onRoad - (probe.y - wantCarve)) < 0.002,
    `${((probe.y - onRoad) * 100).toFixed(1)} cm (regla ${(wantCarve * 100).toFixed(1)} cm)`);
  const far = rt.heightAt(probe.x + 400, probe.z + 400);
  check('lejos de la pista no hay esculpido', Math.abs(rt.meshHeightAt(probe.x + 400, probe.z + 400) - far) < 1e-9);
  // La salida es asfalto y la malla de la calzada es válida.
  const sp = ringSpawn();
  check('la salida pisa asfalto', (rt.surfaceMuAt?.(sp.x, sp.z) ?? 0) > 0.95);
  check('la salida mira en el sentido de marcha', Number.isFinite(sp.yaw));
  const road = buildRingRoad();
  const posAttr = road.geometry.getAttribute('position') as THREE.BufferAttribute;
  let bad = 0;
  for (let i = 0; i < posAttr.count; i += 13) {
    const x = posAttr.getX(i), y = posAttr.getY(i), z = posAttr.getZ(i);
    if (!Number.isFinite(x + y + z) || y < 300 || y > 660) bad++;
  }
  check('malla de 20,8 km válida', posAttr.count > 50000 && bad === 0, `${posAttr.count} vértices`);
  // El fondo (paso 32 m) no puede tapar la cinta: sus cuerdas se levantarían
  // hasta 1 m en las hondonadas, así que sus vértices del corredor van 2 m
  // por debajo de la cota (antes, con paso 64 m y sin clavado, la hierba
  // enterraba la pista a lo lejos).
  const backGeo = buildBackdropGeometry(rt);
  const backPos = backGeo.getAttribute('position') as THREE.BufferAttribute;
  let backBad = 0;
  let backCorr = 0;
  for (let i = 0; i < backPos.count; i += 3) {
    const x = backPos.getX(i), y = backPos.getY(i), z = backPos.getZ(i);
    if (!Number.isFinite(x + y + z) || y < 100 || y > 900) {
      backBad++;
      continue;
    }
    const p = rt.trackProximity(x, z);
    if (p && p.dist < ROAD_HALF + 40) {
      backCorr++;
      if (y > p.elev - 2.9) backBad++;
    }
  }
  check('el fondo no tapa la cinta', backBad === 0 && backCorr > 100,
    `${backCorr} vértices de corredor clavados`);
  backGeo.dispose();
});

// --------------------------------------- 9c. barrido anti-hierba del anillo
/**
 * Detección exacta de hierba sobre la cinta en los 20,8 km: reproduce la
 * interpolación de la GPU (los dos triángulos de cada quad de PlaneGeometry)
 * sobre la rejilla de teselas (4 m, alineada global) y la del fondo (32 m),
 * y la compara con la cota de la calzada en cada estación × carril. Donde la
 * hierba interpolada supera la cinta >3 mm el píxel se ve verde: el barrido
 * informa `s` (distancia recorrida) para teletransportarse al punto y verlo.
 */
scenario('Nordschleife 1:1: barrido anti-hierba por interpolación exacta', () => {
  const rt = new RingTerrain();
  // Superficie GPU en (x, z) sobre una rejilla de paso `step` con esquina
  // (ox, ozTop) = mundo del vértice (ix=0, iy=0). `yAt` = altura de vértice.
  const triSurfaceAt = (
    ox: number, ozTop: number, step: number,
    x: number, z: number, yAt: (vx: number, vz: number) => number,
  ): number => {
    const fx = (x - ox) / step;
    const fy = (ozTop - z) / step;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const u = fx - ix;
    const v = fy - iy;
    const x0 = ox + ix * step;
    const z0 = ozTop - iy * step;
    if (u + v <= 1) {
      const ha = yAt(x0, z0);
      const hb = yAt(x0, z0 - step);
      const hd = yAt(x0 + step, z0);
      return ha + u * (hd - ha) + v * (hb - ha);
    }
    const hb = yAt(x0, z0 - step);
    const hc = yAt(x0 + step, z0 - step);
    const hd = yAt(x0 + step, z0);
    return hc + (1 - u) * (hb - hc) + (1 - v) * (hd - hc);
  };
  const tileYAt = (x: number, z: number): number => rt.meshHeightAt(x, z);
  // Misma regla que la geometría real (sin derivas): ver `backdropVertexY`.
  const backYAt = (x: number, z: number): number => backdropVertexY(rt, x, z);
  const probe = { x: 0, z: 0, y: 0 };
  const tan = { x: 0, z: 0 };
  const pokes: Array<{ s: number; o: number; depth: number; layer: string; x: number; z: number }> = [];
  const N = 6919;
  for (let i = 0; i < N; i++) {
    stationPos(i, probe);
    tangentAt(i * RING_STEP, tan);
    const sx = -tan.z;
    const sz = tan.x;
    for (let o = -5; o <= 5; o++) {
      const x = probe.x + sx * o;
      const z = probe.z + sz * o;
      const roadY = probe.y;
      const tileH = triSurfaceAt(0, 0, 4, x, z, tileYAt);
      if (tileH > roadY + 0.003) {
        pokes.push({ s: i * RING_STEP, o, depth: tileH - roadY, layer: 'tesela', x, z });
      }
      const backH = triSurfaceAt(RING_BACKDROP.ox, RING_BACKDROP.ozTop, RING_BACKDROP.step, x, z, backYAt);
      if (backH > roadY + 0.003) {
        pokes.push({ s: i * RING_STEP, o, depth: backH - roadY, layer: 'fondo', x, z });
      }
    }
  }
  pokes.sort((a, b) => b.depth - a.depth);
  const tilePokes = pokes.filter((p) => p.layer === 'tesela');
  const backPokes = pokes.filter((p) => p.layer === 'fondo');
  console.log(`    barrido: ${N * 11} muestras · ${tilePokes.length} tesela · ${backPokes.length} fondo`);
  for (const p of tilePokes.slice(0, 10)) {
    console.log(`    tesela s=${p.s.toFixed(0)}m lat=${p.o}m +${(p.depth * 1000).toFixed(0)}mm @(${p.x.toFixed(1)},${p.z.toFixed(1)})`);
  }
  for (const p of backPokes.slice(0, 5)) {
    console.log(`    fondo s=${p.s.toFixed(0)}m lat=${p.o}m +${(p.depth * 1000).toFixed(0)}mm @(${p.x.toFixed(1)},${p.z.toFixed(1)})`);
  }
  check('las teselas no asoman por la cinta', tilePokes.length === 0,
    tilePokes.length ? `peor +${(tilePokes[0].depth * 1000).toFixed(0)}mm en s=${tilePokes[0].s.toFixed(0)}m` : 'limpio');
  check('el fondo no asoma por la cinta', backPokes.length === 0,
    backPokes.length ? `${backPokes.length} puntos (ver arriba)` : 'limpio');
});

scenario('Nordschleife 1:1: el coche se asienta y rueda en la pista real', (p, _t, _v) => {
  void _t;
  void _v;
  const rt = new RingTerrain();
  rt.setRoughness(p.get('roughness'));
  const v = new Vehicle(p, rt, undefined, 'sport');
  const sp = ringSpawn();
  v.setSpawn(sp.x, sp.z, sp.yaw);
  run(v, 3, NO_INPUT);
  check('valores finitos en la cota real', isFiniteVehicle(v));
  check('las 4 ruedas apoyan en el asfalto real', v.cornerStates.every((s) => s.contact));
  check('superficie bajo el coche: asfalto', v.telemetry.surface === 'asphalt', v.telemetry.surface);
  // Rodar 6 s a medio gas por Döttinger Höhe sin divergir ni hundirse.
  run(v, 6, { ...NO_INPUT, throttle: 0.6 });
  check('rueda por el anillo sin divergir', isFiniteVehicle(v) && v.telemetry.speed > 15,
    `${v.telemetry.speedKph.toFixed(0)} km/h`);
  check('sigue sobre la pista (cota coherente)',
    Math.abs(v.position.y - rt.heightAt(v.position.x, v.position.z) - v.comHeight) < 0.5,
    `y=${v.position.y.toFixed(1)} m`);
});

// ---------------- E3-S1 · Layer A: static hot-path allocation scan ----------------
// Estático y autoritativo: los literales no consultan los globales parcheados,
// así que los espías en tiempo de ejecución no pueden atrapar regresiones
// P2/P3; solo el nivel fuente es hermético (ver scripts/zero-alloc-scan.ts).
console.log('\n▶ Barrido estático de asignaciones en la vía caliente (Layer A)');
{
  let scanRoot: string;
  try {
    // .smoke/physics-smoke.js → raíz del repo (independiente del cwd).
    scanRoot = decodeURIComponent(new URL('.', import.meta.url).pathname).replace(/\/\.smoke\/?$/, '');
  } catch {
    scanRoot = process.cwd();
  }
  if (!scanRoot) scanRoot = process.cwd();
  const scanProblems = runZeroAllocScan(scanRoot, (name, ok, detail) => check(name, ok, detail));
  check('barrido estático sin hallazgos', scanProblems === 0, scanProblems === 0 ? `${ZERO_ALLOC_REGION_COUNT} regiones limpias` : `${scanProblems} hallazgo(s)`);
}

// ---------------- E3-S1 · Layer B: N/M workload tripwire + parity fixture ----------------
// N = 9000 subpasos / M = 360 frames, tolerancia 1e-6 m abs / 1e-9 rel.
// Requiere `node --predictable --expose-gc --allow-natives-syntax` (ver `pnpm test`).
console.log('\n▶ Carga N/M con trampa de asignaciones + paridad (Layer B)');
runZeroAllocWorkload((name, ok, detail) => check(name, ok, detail));

// ---------------- E2-S2 T18: Kwid determinism (K20) + aids allocation tripwire (K22) ----------------
// K20 (R42): the Kwid aids gauntlet (0-100 shifts, ABS stop, grass launch, sine-with-dwell
// ESP, hill hold) run twice on fresh vehicles gives identical per-second state hashes.
// K22 (R43): the same gauntlet as a 9000-substep zero-heapUsed workload (needs --expose-gc).
console.log('\n▶ E2-S2 T18: Kwid determinism (K20) and aids allocation tripwire (K22)');
{
  const gauntletHashes = (): string[] => {
    const out: string[] = [];
    runKwidGauntlet(makeKwidVehicle(), newKwidCov(), (veh) => { out.push(stateHash(veh)); });
    return out;
  };
  const a = gauntletHashes();
  const b = gauntletHashes();
  const same = a.length === 30 && a.length === b.length && a.every((h, i) => h === b[i]);
  check('K20 Kwid aids gauntlet twice: 30 per-second state hashes identical (R42)', same,
    `${a.length} hashes, final ${a[a.length - 1]} / ${b[b.length - 1]}`);
  check('K20 teeth: hashes differ along the run (not a constant)', new Set(a).size > 20, `${new Set(a).size} distinct`);
}
runKwidAidsWorkload((name, ok, detail) => check(name, ok, detail));

// ---------------- E3-S1 · GAP-3: historial con sobrescritura de la más antigua ----------------
// El run M=360 retiene ~181 muestras vivas (evicción a 3 s) y nunca ejecuta
// la rama de sobrescritura (CAP=256): este test la fuerza con dt pequeño
// (300 muestras en 3.0 s de ventana → sin evicción, con 44 sobrescrituras).
console.log('\n▶ Historial de carrera: anillo con sobrescritura (R10)');
{
  const director = new RaceDirector();
  director.setTrack(TRACKS.monaco);
  const s = trackSpawn(TRACKS.monaco);
  const hist = director as unknown as {
    histHead: number; histSize: number;
    historyT: Float64Array; historyP: Float64Array;
  };
  const DT_HIST = 0.01;
  for (let i = 0; i < 300; i++) director.update(DT_HIST, s.x, s.z, 30);
  check('historial acotado a CAP=256', hist.histSize === 256, `size=${hist.histSize}`);
  check('sobrescribe la más antigua (44 avances)', hist.histHead === 44, `head=${hist.histHead}`);
  const newest = (hist.histHead + hist.histSize - 1) % 256;
  check(
    'la más antigua precede a la más nueva',
    hist.historyT[hist.histHead] < hist.historyT[newest],
    `t_old=${hist.historyT[hist.histHead].toFixed(2)} t_new=${hist.historyT[newest].toFixed(2)}`,
  );
  for (let i = 0; i < 200; i++) director.update(DT_HIST, s.x, s.z, 30);
  check('nunca crece más allá de CAP', hist.histSize === 256, `size=${hist.histSize}`);
  check('la cabeza sigue avanzando', hist.histHead === (44 + 200) % 256, `head=${hist.histHead}`);
}

// ---------------- E3-S1 · GAP-4: paint guard bit-identity ----------------
// La guarda numérica (`tenthKey`) debe cambiar si y solo si cambia el texto
// de `fmtTime`: un cambio de más pinta de más (asigna por frame), uno de
// menos deja la décima obsoleta. Barrido: rejilla uniforme 0–125 s (cubre
// rollover 60/120 y flip de relleno 10/70/110) más vecindad a ±2 ulp de cada
// empate decimal .x5 hasta 120 s (donde el redondeo binario diverge del
// decimal); se camina ordenado y cada paso exige Δclave ⟺ Δtexto.
console.log('\n▶ Guardia de pintado: identidad de bits clave↔texto (R10/R14)');
{
  const buf = new ArrayBuffer(8);
  const f64 = new Float64Array(buf);
  const u64 = new BigUint64Array(buf);
  const up = (t: number): number => {
    f64[0] = t;
    u64[0] += 1n;
    return f64[0];
  };
  const down = (t: number): number => {
    f64[0] = t;
    u64[0] -= 1n;
    return f64[0];
  };
  const pts: number[] = [];
  for (let i = 0; i <= 125000; i++) pts.push(i * 0.001);
  for (let j = 0; j < 2400; j++) {
    const b = (2 * j + 1) / 20; // empate decimal .x5 más cercano en binario
    pts.push(down(down(b)), down(b), b, up(b), up(up(b)));
  }
  pts.sort((a, b2) => a - b2);
  let prevKey = tenthKey(pts[0]);
  let prevText = fmtTime(pts[0]);
  let transitions = 0;
  let mismatches = 0;
  let firstMismatch = '';
  let sawRollover = false;
  let sawPad = false;
  let sawTie = false;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b2 = pts[i];
    const k = tenthKey(b2);
    const t = fmtTime(b2);
    const dk = k !== prevKey;
    const dt2 = t !== prevText;
    if (dk !== dt2) {
      mismatches++;
      if (firstMismatch === '') firstMismatch = `t=${b2} clave=${k}/${prevKey} texto=${t}/${prevText}`;
    }
    if (dk) transitions++;
    if (a < 60 && b2 >= 60) sawRollover = true;
    if (a < 10 && b2 >= 10) sawPad = true;
    if (b2 - a < 1e-9) sawTie = true;
    prevKey = k;
    prevText = t;
  }
  check('clave cambia ⟺ texto cambia (identidad de bits)', mismatches === 0,
    `${transitions} transiciones, ${mismatches} desacuerdos${firstMismatch ? ` — ${firstMismatch}` : ''}`);
  check('cubre rollover de minuto (60 s)', sawRollover, 'par 59.999/60.0');
  check('cubre flip de relleno rest<10 (10 s)', sawPad, 'par 9.999/10.0');
  check('cubre bordes de empate .x5 (±2 ulp)', sawTie, '2400 empates × 5 vecinos');
}

// ---------------- E3-S2 T1: SmallSurfaceIndex min-array-index parity ----------------
// Structure-only: the index answers over trackSurfaceSamples() with no
// production callers yet. Tie probes prove the 3x3 scan reduces to the
// smallest covering array index regardless of cell visit order, and a coarse
// map sweep proves parity with the legacy linear loop (the full 1 m
// differential sweep lands in T7).
console.log('\n▶ Surface spatial index: first match by array order (T1)');
{
  const samples = trackSurfaceSamples();
  const index = new SmallSurfaceIndex(samples);
  // Synthetic tie: sample 0 covers the probe but lives only in
  // later-visited cells, while sample 1 covers it from the first-visited
  // cell (-1,-1) — a first-found scan would answer 1, the min-index
  // reduction must answer 0. Probe (7.9, 0), CELL = 8 m, r = 6.9 m.
  const tie = new SmallSurfaceIndex([
    { x: 12, z: 0, r: 6.9, surface: 'asfalto' },
    { x: 2, z: 0, r: 6.9, surface: 'tierra' },
  ]);
  check('tie resolves to smallest array index', tie.queryFirstCover(7.9, 0) === 0,
    `got=${tie.queryFirstCover(7.9, 0)} want=0`);
  check('sole cover returns its own index', tie.queryFirstCover(-2, 0) === 1,
    `got=${tie.queryFirstCover(-2, 0)} want=1`);
  check('empty block returns -1', tie.queryFirstCover(60, 0) === -1,
    `got=${tie.queryFirstCover(60, 0)} want=-1`);
  // Coarse parity sweep (4 m grid over ±150 m) against the legacy loop.
  let probes = 0;
  let mismatches = 0;
  let firstMismatch = '';
  for (let gz = -150; gz <= 150; gz += 4) {
    for (let gx = -150; gx <= 150; gx += 4) {
      probes++;
      let want = -1;
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const dx = gx - s.x;
        const dz = gz - s.z;
        if (dx * dx + dz * dz < s.r * s.r) {
          want = i;
          break;
        }
      }
      const got = index.queryFirstCover(gx, gz);
      if (got !== want) {
        mismatches++;
        if (firstMismatch === '') firstMismatch = `@(${gx},${gz}) got=${got} want=${want}`;
      }
    }
  }
  check('coarse sweep matches legacy loop', mismatches === 0,
    `${probes} probes, ${mismatches} mismatches${firstMismatch ? ` — ${firstMismatch}` : ''}`);
}

// ---------------- E3-S2 T6: strict per-substep budget (240 = 5 slots x 48) ----------------
// Representative driving workload across every surface zone. The shared
// production index counts each disc-overlap test, so per-substep deltas prove
// the wired path (memo + index) stays within budget; the legacy full-scan
// bound (9 queries x N samples) is reported as the before-number. Sequential
// after T1+T4+T5: it needs the wired path to count.
console.log('\n▶ Surface budget: bounded evaluations per substep (T6)');
{
  const params = new ParamStore();
  const terrain = new Terrain(params);
  const v = new Vehicle(params, terrain);
  const samples = trackSurfaceSamples();
  const index = sharedSurfaceIndex(samples);
  const budget = 240; // 5 slot evaluations x 48 candidates/query (design 1)
  const before = 9 * samples.length; // legacy: 9 sampler calls x full N scan
  let maxStep = 0;
  let maxQueries = 0;
  let minQueries = 0;
  let totalEvals = 0;
  let measured = 0;
  let breaches = 0;
  const drive = (x: number, z: number, yaw: number, seconds: number, input: Input | ((t: number) => Input)): D9Workload => {
    v.setSpawn(x, z, yaw);
    const n = Math.round(seconds / DT);
    const startEvals = index.evals;
    const startQueries = index.queries;
    let peak = 0;
    for (let i = 0; i < n; i++) {
      const e0 = index.evals;
      const q0 = index.queries;
      const inp = typeof input === 'function' ? input(i * DT) : input;
      v.step(DT, inp);
      const used = index.evals - e0;
      const slots = index.queries - q0;
      measured++;
      totalEvals += used;
      if (measured === 1) minQueries = slots;
      if (used > maxStep) maxStep = used;
      if (slots > maxQueries) maxQueries = slots;
      if (slots < minQueries) minQueries = slots;
      if (used > budget) breaches++;
      if (used > peak) peak = used;
    }
    return { spawn: { x, z, yaw }, steps: n, evals: index.evals - startEvals, queries: index.queries - startQueries, peak };
  };
  const monaco = trackSpawn(TRACKS.monaco);
  const baja = trackSpawn(LEGACY_ROADS.baja);
  const interlagos = trackSpawn(LEGACY_ROADS.interlagos);
  const want = RETAINED_WORLD.d9;
  const stadium = want.spawn;
  drive(monaco.x, monaco.z, monaco.yaw, 3, { ...NO_INPUT, throttle: 0.6 });
  drive(baja.x, baja.z, baja.yaw, 3, { ...NO_INPUT, throttle: 0.6 });
  drive(interlagos.x, interlagos.z, interlagos.yaw, 3, (t) => ({ ...NO_INPUT, throttle: 0.5, steer: Math.sin(t * 0.8) * 0.3 }));
  const stadiumD9 = drive(stadium.x, stadium.z, stadium.yaw, 2, { ...NO_INPUT, throttle: 0.5 });
  drive(GRASS_X, GRASS_Z, 0, 3, { ...NO_INPUT, throttle: 0.7 });
  drive(0, 0, 0, 2, { ...NO_INPUT, throttle: 0.5 });
  drive(-34, -16, Math.PI / 2, 2, { ...NO_INPUT, throttle: 0.35 });
  const mean = measured > 0 ? totalEvals / measured : 0;
  check('no substep exceeds the 240 budget', breaches === 0,
    `max=${maxStep}/substep mean=${mean.toFixed(1)}/substep over ${measured} substeps; legacy before=${before} (9x${samples.length})`);
  check('exactly 5 slot queries per substep (memo shape holds)', minQueries === 5 && maxQueries === 5,
    `min=${minQueries} max=${maxQueries} slot queries/substep; 0 means the index is bypassed, 9+ a wiring revert`);
  check('legacy baseline exceeds budget (test has teeth)', before > budget,
    `before=${before} vs budget=${budget}`);
  check('E2-S12 pinned legacy Stadium D9 workload matches original counters',
    JSON.stringify(stadiumD9) === JSON.stringify(want),
    `${stadiumD9.steps} substeps, ${stadiumD9.evals} candidate visits, ${stadiumD9.queries} queries, peak ${stadiumD9.peak}/substep`);
  // R5: a moved car observes the new surface next substep (no stale memo).
  v.setSpawn(monaco.x, monaco.z, monaco.yaw);
  run(v, 1, NO_INPUT);
  const wasAsphalt = v.telemetry.surface;
  v.setSpawn(GRASS_X, GRASS_Z, 0);
  v.step(DT, NO_INPUT);
  check('moved car observes the new surface next substep', wasAsphalt === 'asphalt' && v.telemetry.surface === 'grass',
    `asphalt then ${v.telemetry.surface} (was ${wasAsphalt})`);
}

// ---------------- E3-S2 T7: map-wide differential parity sweep ----------------
// 1 m grid over ±150 m (~90k probes): indexed kinds must match the legacy
// linear scan 100% — first match in array order everywhere, including overlap
// zones and exact ties (nearest-sample semantics forbidden). The legacy loop
// encodes the road (array order) → paddock → whoops → grass fallback order,
// so a 100% kind match proves the order is preserved. Every mu must equal
// SURFACE_MU[kind], and no single query may exceed 48 candidate evaluations.
// Same harness as T6 (sequential); no production changes: this only observes.
console.log('\n▶ Surface parity: indexed vs legacy over the full map (T7)');
{
  const samples = trackSurfaceSamples();
  const sweep = new SmallSurfaceIndex(samples);
  const out: SurfaceInfo = { kind: 'grass', mu: SURFACE_MU.grass };
  let probes = 0;
  let mismatches = 0;
  let firstMismatch = '';
  let muBad = 0;
  let maxCands = 0;
  let overCeiling = 0;
  for (let gz = -150; gz <= 150; gz++) {
    for (let gx = -150; gx <= 150; gx++) {
      probes++;
      const want = surfaceAtLegacy(gx, gz);
      const got = surfaceInfoAt(gx, gz, out);
      if (got.kind !== want) {
        mismatches++;
        if (firstMismatch === '') firstMismatch = `@(${gx},${gz}) got=${got.kind} want=${want}`;
      }
      if (got.mu !== SURFACE_MU[got.kind]) muBad++;
      const e0 = sweep.evals;
      sweep.queryFirstCover(gx, gz);
      const cands = sweep.evals - e0;
      if (cands > maxCands) maxCands = cands;
      if (cands > 48) overCeiling++;
    }
  }
  const rate = ((probes - mismatches) / probes * 100).toFixed(2);
  check('indexed kinds match legacy 100%', mismatches === 0,
    `${probes - mismatches}/${probes} match (${rate}%)${firstMismatch ? ` — ${firstMismatch}` : ''}`);
  check('mu equals SURFACE_MU[kind] on every probe', muBad === 0,
    `${probes - muBad}/${probes} consistent`);
  check('no query exceeds 48 candidate evaluations', overCeiling === 0,
    `max=${maxCands}/query over ${probes} probes; ${overCeiling} over ceiling`);
}

// ---------------- E3-S3 T7: synthetic fourth car — data-drivenness proof ----------------
// Test-only entry transcribed from design §7: sentinels outside every shipped
// range, never added to CARS/CAR_ORDER (R11). Each dimension resolves through
// the same production path (exported pure resolvers / registry maps / roster
// data) and FAILs on any hardcoded car-identity branch (R10). The visual walk
// is deliberately NOT executed: `create()` loads assets (async); the proof
// resolves builder/chain/scalars from data + REGISTRY/ATTACH mapping
// presence instead.
console.log('\n▶ Synthetic fourth car: one data entry suffices (T7)');
{
  const SYNTH = {
    id: '__synth__',
    mass: 1200,
    comHeight: 0.5,
    wheelbase: 2.6,
    track: 1.5,
    wheelRadius: 0.33,
    unsprungFront: 40,
    unsprungRear: 45,
    frontShare: 0.55,
    wheelInertiaFront: 1500,
    wheelInertiaRear: 1500,
    suspension: {
      front: { lateral: 0.99, height: 0.77, axleOffset: -0.07 },
      rear: { lateral: 0.98, height: 0.76, axleOffset: 0.07 },
      tireWidthFactor: 1.37,
      kinematics: { front: FRONT_KINEMATICS, rear: REAR_KINEMATICS },
      travel: LEGACY_TRAVEL,
      rigid: LEGACY_RIGID,
    },
    visual: {
      bodyBuilder: 'offroad',
      wheelStyle: 'steel-lugs',
      paint: 0x123456,
      rimColor: 0x654321,
      springLen: 0.99,
      suspHardY: 0.99,
      bodyShiftZ: 0.011,
      shellChain: [],
    },
    engineLoop: 'engine_kwid_loop',
  } as unknown as CarSpec;

  // (1) Physics — corner defs from spec data via the production resolver.
  const axleF = SYNTH.wheelbase * (1 - SYNTH.frontShare);
  const axleR = -SYNTH.wheelbase * SYNTH.frontShare;
  const defs = buildCornerDefs(SYNTH, axleF, axleR);
  check('synth defs: four corners', defs.length === 4, `${defs.length} defs`);
  const hp = defs.map((d) => d.hardpoint);
  check('synth front hardpoints exactly ±0.99/0.77/axle−0.07',
    hp[0].x === -0.99 && hp[1].x === 0.99 &&
    hp[0].y === 0.77 && hp[1].y === 0.77 &&
    hp[0].z === axleF + SYNTH.suspension.front.axleOffset &&
    hp[1].z === axleF + SYNTH.suspension.front.axleOffset,
    `FL(${hp[0].x}, ${hp[0].y}, ${hp[0].z}) FR(${hp[1].x}, ${hp[1].y}, ${hp[1].z})`);
  check('synth rear hardpoints exactly ±0.98/0.76/axle+0.07',
    hp[2].x === -0.98 && hp[3].x === 0.98 &&
    hp[2].y === 0.76 && hp[3].y === 0.76 &&
    hp[2].z === axleR + SYNTH.suspension.rear.axleOffset &&
    hp[3].z === axleR + SYNTH.suspension.rear.axleOffset,
    `RL(${hp[2].x}, ${hp[2].y}, ${hp[2].z}) RR(${hp[3].x}, ${hp[3].y}, ${hp[3].z})`);
  check('synth hardpoints outside every shipped value',
    hp.every((p) => Math.abs(Math.abs(p.x) - 0.52) > 1e-12 && Math.abs(Math.abs(p.x) - 0.54) > 1e-12 &&
      Math.abs(p.y - 0.16) > 1e-12 && Math.abs(p.y - 0.18) > 1e-12));
  const synthTireHalfW = 0.1225 * SYNTH.suspension.tireWidthFactor;
  check('synth tire factor 1.37 (not a shipped width)',
    synthTireHalfW === 0.1225 * 1.37 &&
    Math.abs(synthTireHalfW - 0.1225 * 1) > 1e-12 &&
    Math.abs(synthTireHalfW - 0.1225 * 1.22) > 1e-12,
    `tireHalfW=${synthTireHalfW.toFixed(6)} m`);

  // (2) Visual — resolution from data + registry mapping presence (no assets).
  check("synth builder resolves 'offroad' (procedural path)",
    SYNTH.visual.bodyBuilder === 'offroad', SYNTH.visual.bodyBuilder);
  check('synth chain empty → zero registry steps (procedural-only)',
    SYNTH.visual.shellChain.length === 0, `${SYNTH.visual.shellChain.length} steps`);
  let shippedChainsResolve = true;
  for (const id of CAR_ORDER) {
    for (const step of CARS[id].visual.shellChain) {
      if (!(step.loader in REGISTRY) || !(step.attach in ATTACH)) shippedChainsResolve = false;
    }
  }
  check('every shipped chain step resolves via REGISTRY/ATTACH', shippedChainsResolve);
  check('synth registry maps cover all attach kinds',
    'raw' in ATTACH && 'sport' in ATTACH && 'kwid' in ATTACH && 'fitted' in ATTACH);
  check('synth sentinel scalars read back',
    SYNTH.visual.springLen === 0.99 && SYNTH.visual.suspHardY === 0.99 &&
    SYNTH.visual.paint === 0x123456 && SYNTH.visual.rimColor === 0x654321 &&
    SYNTH.visual.bodyShiftZ === 0.011 && SYNTH.visual.wheelStyle === 'steel-lugs',
    `springLen=${SYNTH.visual.springLen} suspHardY=${SYNTH.visual.suspHardY}`);

  // (3) Audio — per-entry loop resolution (same field path as setCar) + roster set.
  check("synth engine resolves 'engine_kwid_loop'",
    SYNTH.engineLoop === 'engine_kwid_loop', String(SYNTH.engineLoop));
  check('derived ENGINE_LOOPS from roster data (sport silent)',
    ENGINE_LOOPS.length === 2 &&
    ENGINE_LOOPS[0] === 'engine_offroad_loop' && ENGINE_LOOPS[1] === 'engine_kwid_loop' &&
    CARS.sport.engineLoop === null,
    `[${ENGINE_LOOPS.join(', ')}]`);

  // (4) Roster counting — shared pure helper over a roster array (mirrors E2E).
  check('shipped roster: the four cars of E2-S8 R61 in order, then the Prado (E2-S19)',
    CAR_ORDER.length === 5 && CAR_ORDER[4] === 'prado' &&
    CAR_ORDER[0] === 'sport' && CAR_ORDER[1] === 'offroad' && CAR_ORDER[2] === 'kwid' && CAR_ORDER[3] === 'jimny',
    `[${CAR_ORDER.join(', ')}]`);
  check('shipped CARS holds exactly the 5 cars (synth not added)',
    Object.keys(CARS).length === 5 && !(SYNTH.id in CARS));
  check('extended roster counts 6 via the shared helper',
    countRoster(CAR_ORDER) === 5 && countRoster([...CAR_ORDER, SYNTH.id]) === 6,
    `5 → ${countRoster([...CAR_ORDER, SYNTH.id])}`);
}

// ---------------- E2-S2 T4: drivetrain mechanics on a cold synthetic spec ----------------
// Design §3.2–3.4. The Tesla/4x4 carry the legacy box (parity block above);
// the new mechanics are unit-tested here on a test-only Kwid-like spec (the
// shipped Kwid data is exercised end to end by the T6 K-scenarios below): throttle-scheduled shift map, predicted-rpm hysteresis, cruise
// upshift, residual-plus-ramp cut, reverse-change cut, reflected inertia,
// declutch on brake, per-car engine brake and the test-only gear hold.
console.log('\n▶ E2-S2 T4: drivetrain mechanics (synthetic spec)');
{
  const T4_ENGINE: EngineSpec = {
    torqueCurve: [[850, 58], [2000, 72], [3000, 82], [4250, 92], [5500, 86.8], [6200, 74], [6700, 55]],
    idleRpm: 850,
    limiterRpm: 6200,
    overrevRpm: 150,
    engineBrakePerKrpm: 3.5,
    inertia: 0.15,
    declutchOnBrake: true,
    launch: null,
    idleGovernor: null,
  };
  const T4_GEARBOX: GearboxSpec = {
    ratios: [3.769, 2.048, 1.29, 0.949, 0.791],
    reverseRatio: 3.09,
    finalDrive: 4.214,
    efficiency: 0.9,
    shiftUpRpm: [2400, 5900],
    // Kickdown 2600 (not design §2.3's 3000): with hysteresis 500 the guard
    // needs the post-upshift rpm (5900 · 2.048/3.769 = 3206) above 3100.
    shiftDownRpm: [1300, 2600],
    hysteresisRpm: 500,
    cooldown: 0.6,
    cutTime: 0.2,
    cutResidual: 0,
    cutRamp: 0.1,
    reverseCut: true,
    cruiseUpshiftAccel: 0.25,
    loadAwareUpshift: false,
  };
  const R = 0.293;
  const RPM_PER_OMEGA = 60 / (2 * Math.PI);
  const omegaFor = (kph: number): number => kph / 3.6 / R;
  const fwd = { frontTorqueShare: 1, powerScale: 1, reverse: false, brake: 0 };
  const rev = { frontTorqueShare: 1, powerScale: 1, reverse: true, brake: 0 };
  const out = new Drivetrain(T4_ENGINE, T4_GEARBOX, R).update(DT, 0, 0, fwd);

  // (1) Cut duration (R7): full throttle, wheels accelerating at ~3 m/s².
  {
    const d = new Drivetrain(T4_ENGINE, T4_GEARBOX, R);
    let omega = omegaFor(10);
    let shifted = false;
    let below = 0;
    let restoreSteps = 0;
    let maxRpm = 0;
    let monotonic = true;
    let prevK = 0;
    for (let i = 0; i < 6000 && !shifted; i++) {
      omega += (3 / R) * DT;
      d.updateInto(DT, 1, omega, fwd, out);
      if (out.gearIndex === 1) shifted = true;
    }
    for (let i = 0; i < 300; i++) {
      omega += (3 / R) * DT;
      d.updateInto(DT, 1, omega, fwd, out);
      if (out.driveCut < 0.5) below++;
      if (out.driveCut < 1) restoreSteps = i + 1;
      if (out.driveCut < prevK - 1e-12) monotonic = false;
      prevK = out.driveCut;
      maxRpm = Math.max(maxRpm, out.rpm);
    }
    const tBelow = below * DT;
    check('T4 cut: upshift 1→2 happened', shifted);
    check('T4 cut: driveCut < 0.5 lasts 0.25 ± 0.01 s (cutTime + cutRamp/2)',
      Math.abs(tBelow - 0.25) <= 0.01, `${tBelow.toFixed(4)} s`);
    check('T4 cut: torque fully restored within cutTime + cutRamp + 1 step',
      restoreSteps * DT <= 0.3 + DT + 1e-9, `${(restoreSteps * DT).toFixed(4)} s`);
    check('T4 cut: restore is monotonic (no torque overshoot)', monotonic);
    check('T4 cut: rpm never exceeds limiter + overrev', maxRpm <= 6350, `${maxRpm.toFixed(0)} rpm`);
  }

  // (2) Throttle-scheduled map (R6): upshift rpm follows the throttle.
  const firstUpshiftRpm = (throttle: number): number => {
    // From rest at 1 m/s²: the acceleration filter warms up long before
    // the cruise rule could apply, so only the throttle map shifts.
    const d = new Drivetrain(T4_ENGINE, T4_GEARBOX, R);
    let omega = 0;
    let prevRpm = 0;
    for (let i = 0; i < 6000; i++) {
      omega += (1 / R) * DT;
      d.updateInto(DT, throttle, omega, fwd, out);
      if (out.gearIndex === 1) return prevRpm;
      prevRpm = out.rpm;
    }
    return NaN;
  };
  const upLight = firstUpshiftRpm(0.1);
  const upFull = firstUpshiftRpm(1);
  // shiftUp(0.1) = 2750, but the guard wants 2nd above shiftDown(0.1) + 500 =
  // 1930 rpm, i.e. 1930 · 3.769/2.048 = 3552 rpm in 1st: the later one wins.
  const wantLight = Math.max(2400 + 3500 * 0.1, (1300 + 1300 * 0.1 + 500) * (3.769 / 2.048));
  check('T4 map: light-throttle upshift at max(shiftUp(0.1), hysteresis guard) ≈ 3552 rpm',
    Math.abs(upLight - wantLight) < 20 && upLight < upFull - 1000, `${upLight.toFixed(0)} rpm`);
  check('T4 map: full-throttle upshift near shiftUp(1) = 5900 rpm, below the limiter',
    Math.abs(upFull - 5900) < 20 && upFull < 6200, `${upFull.toFixed(0)} rpm`);

  // (3) No hunting (R6): constant speed, light throttle, 60 s.
  const steady = (kph: number, throttle: number): { changes: number; gear: number } => {
    const d = new Drivetrain(T4_ENGINE, T4_GEARBOX, R);
    const omega = omegaFor(kph);
    let changes = 0;
    let prev = -2;
    for (let i = 0; i < 60 * 300; i++) {
      // ±0.05 throttle wobble at 0.5 Hz, as a P speed controller would do.
      const t = throttle + 0.05 * Math.sin(i * DT * Math.PI);
      d.updateInto(DT, t, omega, fwd, out);
      if (i * DT >= 10 && prev !== -2 && out.gearIndex !== prev) changes++;
      prev = out.gearIndex;
    }
    return { changes, gear: out.gearIndex + 1 };
  };
  for (const [kph, thr] of [[30, 0.15], [60, 0.2], [90, 0.3]] as const) {
    const r = steady(kph, thr);
    check(`T4 no hunting at ${kph} km/h: no gear change after 10 s`, r.changes === 0,
      `gear ${r.gear}, ${r.changes} change(s)`);
  }
  check('T4 no hunting: 60 km/h at throttle 0.2 holds 4th (5th blocked by hysteresis)',
    steady(60, 0.2).gear === 4);

  // (4) Kickdown and cruise upshift (R6, R11).
  {
    const d = new Drivetrain(T4_ENGINE, T4_GEARBOX, R);
    d.holdGear = 4;
    for (let i = 0; i < 300; i++) d.updateInto(DT, 0.1, omegaFor(80), fwd, out);
    d.holdGear = -1;
    for (let i = 0; i < 900; i++) d.updateInto(DT, 1, omegaFor(80), fwd, out);
    check('T4 kickdown: 80 km/h full throttle drops 5th → 4th', out.gearIndex === 3, `gear ${out.gearIndex + 1}`);

    const c = new Drivetrain(T4_ENGINE, T4_GEARBOX, R);
    c.holdGear = 3;
    // 4th at ~5000 rpm, not accelerating: predicted 5th rpm 4168 > 2600 + 500 + 500.
    // 10 s warm-up lets the filter forget the start-from-rest step.
    const omega4 = 5000 / (0.949 * 4.214 * RPM_PER_OMEGA);
    for (let i = 0; i < 3000; i++) c.updateInto(DT, 1, omega4, fwd, out);
    c.holdGear = -1;
    let upAt = -1;
    for (let i = 0; i < 300 && upAt < 0; i++) {
      c.updateInto(DT, 1, omega4, fwd, out);
      if (out.gearIndex === 4) upAt = i;
    }
    check('T4 cruise upshift: 4th → 5th once 4th stops pulling (below shiftUp)', upAt >= 0,
      `after ${upAt} step(s)`);

    const legacy = new Drivetrain();
    legacy.holdGear = 3;
    const omegaL = 5000 / (1.22 * 3.62 * RPM_PER_OMEGA);
    for (let i = 0; i < 3000; i++) legacy.updateInto(DT, 1, omegaL, fwd, out);
    legacy.holdGear = -1;
    for (let i = 0; i < 300; i++) legacy.updateInto(DT, 1, omegaL, fwd, out);
    check('T4 cruise upshift: off for the legacy box (accel 0 at 5000 rpm stays in 4th)',
      out.gearIndex === 3, `gear ${out.gearIndex + 1}`);
  }

  // (5) Reverse (R8): ratio read-back and the direction-change cut.
  {
    const d = new Drivetrain(T4_ENGINE, T4_GEARBOX, R);
    for (let i = 0; i < 30; i++) d.updateInto(DT, 0, 0, fwd, out);
    d.updateInto(DT, 0.5, -20, rev, out);
    const firstK = out.driveCut;
    let restored = -1;
    for (let i = 0; i < 200; i++) {
      d.updateInto(DT, 0.5, -20, rev, out);
      if (restored < 0 && out.driveCut === 1) restored = i + 1;
    }
    const ratio = out.rpm / (20 * RPM_PER_OMEGA);
    check('T4 reverse: rpm / wheel rpm = 3.090 · 4.214 (± 1e-9)', Math.abs(ratio - 3.09 * 4.214) < 1e-9,
      `${ratio.toFixed(9)}, gear index ${out.gearIndex}`);
    check('T4 reverse: drive torque is negative', out.driveTorque < 0, `${out.driveTorque.toFixed(1)} N·m`);
    check('T4 reverse: driveCut dips on the direction change and restores',
      firstK === 0 && restored > 0 && (restored + 1) * DT <= 0.3 + 2 * DT + 1e-9,
      `first ${firstK}, restored after ${((restored + 1) * DT).toFixed(3)} s`);
    d.updateInto(DT, 0.5, 20, fwd, out);
    check('T4 reverse: back to drive also cuts', out.driveCut === 0 && out.gearIndex === 0);

    const legacy = new Drivetrain();
    legacy.updateInto(DT, 0, 0, fwd, out);
    legacy.updateInto(DT, 0.5, -5, rev, out);
    check('T4 reverse: legacy box never cuts on the direction change', out.driveCut === 1);
  }

  // (6) Reflected inertia, declutch and per-car engine brake (R9, §3.4).
  {
    const d = new Drivetrain(T4_ENGINE, T4_GEARBOX, R);
    d.holdGear = 1;
    const omega = omegaFor(40);
    for (let i = 0; i < 300; i++) d.updateInto(DT, 0.5, omega, fwd, out);
    const gr = 2.048 * 4.214;
    check('T4 inertia: reflected = inertia · (ratio · final)²', out.reflectedInertia === 0.15 * gr * gr,
      `${out.reflectedInertia.toFixed(4)} kg·m²`);
    check('T4 load: engineLoad = throttle outside a cut', out.engineLoad === 0.5, `${out.engineLoad}`);
    d.updateInto(DT, 0, omega, fwd, out);
    const ebWant = -3.5 * (out.rpm / 1000) * gr;
    check('T4 engine brake: −engineBrakePerKrpm · rpm/1000 through the gear',
      Math.abs(out.engineBrakeTorque - ebWant) < 1e-9 && out.engineLoad === 0,
      `${out.engineBrakeTorque.toFixed(2)} N·m`);
    fwd.brake = 0.6;
    d.updateInto(DT, 0, omega, fwd, out);
    fwd.brake = 0;
    check('T4 declutch: brake + closed throttle → no engine brake, no reflected inertia',
      out.engineBrakeTorque === 0 && out.reflectedInertia === 0);
    check('T4 gear hold: pinned gear survives high rpm', out.gearIndex === 1);
    d.holdGear = 99;
    d.updateInto(DT, 0.5, omega, fwd, out);
    check('T4 gear hold: out-of-range hold clamps to top gear', out.gearIndex === 4);

    const c = new Drivetrain(T4_ENGINE, T4_GEARBOX, R);
    let omegaC = omegaFor(10);
    let inCut = false;
    let reflDuringOpen = -1;
    for (let i = 0; i < 6000; i++) {
      omegaC += (3 / R) * DT;
      c.updateInto(DT, 1, omegaC, fwd, out);
      if (out.gearIndex === 1) {
        inCut = true;
        reflDuringOpen = out.reflectedInertia;
        break;
      }
    }
    check('T4 inertia: 0 while the clutch is open (cut phase)', inCut && reflDuringOpen === 0);

    const legacy = new Drivetrain();
    legacy.updateInto(DT, 0.5, omega, fwd, out);
    check('T4 inertia: legacy data reflects nothing', out.reflectedInertia === 0);
  }

  // (7) Vehicle wiring: test-only setGearHold and the new telemetry fields.
  {
    const params = new ParamStore();
    const veh = new Vehicle(params, FLAT_TERRAIN, undefined, 'sport');
    veh.setSpawn(0, 0);
    veh.setGearHold(1);
    let gearOk = true;
    for (let i = 0; i < 900; i++) {
      veh.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
      if (i > 10 && veh.telemetry.gear !== 2) gearOk = false;
    }
    check('T4 setGearHold(1): telemetry gear stays 2 under full throttle', gearOk, `gear ${veh.telemetry.gear}`);
    check('T4 telemetry: engineLoad 1 and driveCut 1 in a held gear',
      veh.telemetry.engineLoad === 1 && veh.telemetry.driveCut === 1,
      `load ${veh.telemetry.engineLoad}, cut ${veh.telemetry.driveCut}`);
    veh.setGearHold(-1);
    let minCut = 1;
    for (let i = 0; i < 1500; i++) {
      veh.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
      minCut = Math.min(minCut, veh.telemetry.driveCut);
    }
    check('T4 telemetry: legacy shift reports driveCut = cutResidual 0.12', minCut === 0.12, `${minCut}`);
  }
}

// ---------------- E2-S2 T6: Kwid powertrain (K1 ratios, K2–K9) ----------------
// Design §9 on the shipped Kwid data, flat dry road (FLAT_TERRAIN → asphalt
// μ 1), default preset (R47). K3/K6/K7 bands are T17 calibration targets:
// they print and flag `[T17]` when outside, but do not fail here. The chassis
// (mass, radius, grip, drag) is still pre-T7, so those numbers are first pass.
console.log('\n▶ E2-S2 T6: Kwid powertrain (K1 ratios, K2–K9)');
{
  const KW = CARS.kwid;
  const ENG = KW.engine;
  const BOX = KW.gearbox;
  const RPM_PER_OMEGA = 60 / (2 * Math.PI);
  const FULL = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  const band = (name: string, value: number, lo: number, hi: number, unit: string): void => {
    const ok = value >= lo && value <= hi;
    print(`  [${ok ? 'IN  ' : 'T17 '}] ${name}: ${value.toFixed(2)} ${unit} (band ${lo}–${hi})`);
  };
  const kwid = (): Vehicle => {
    const params = new ParamStore();
    params.applyPreset(KW.preset);
    const v = new Vehicle(params, FLAT_TERRAIN, undefined, 'kwid');
    v.setSpawn(0, 0, 0);
    return v;
  };
  /** Sets body and wheel speeds to `mps` straight ahead (+z). */
  const launchAt = (v: Vehicle, mps: number): void => {
    v.velocity.set(0, 0, mps);
    for (const st of v.cornerStates) st.wheelOmega = mps / KW.wheelRadius;
  };

  // K1 (ratios part, R1/R5): OEM box, read back through the running drivetrain.
  {
    check('K1 Kwid has its own engine and gearbox (not the legacy objects)',
      ENG !== CARS.sport.engine && BOX !== CARS.sport.gearbox && KW.preset.enginePower === 1);
    const want = [3.769, 2.048, 1.29, 0.949, 0.791];
    check('K1 5 forward ratios, reverse 3.090, final 4.214 (exact data)',
      BOX.ratios.length === 5 && want.every((r, i) => BOX.ratios[i] === r) &&
        BOX.reverseRatio === 3.09 && BOX.finalDrive === 4.214);
    const d = new Drivetrain(ENG, BOX, KW.wheelRadius);
    const o = d.update(DT, 0, 0, { frontTorqueShare: 1, powerScale: 1 });
    let worst = 0;
    for (let g = 0; g < 5; g++) {
      d.holdGear = g;
      const omega = 3000 / (want[g] * 4.214 * RPM_PER_OMEGA);
      d.updateInto(DT, 0.3, omega, { frontTorqueShare: 1, powerScale: 1 }, o);
      worst = Math.max(worst, Math.abs(o.rpm / (omega * RPM_PER_OMEGA) - want[g] * 4.214));
    }
    check('K1 read-back: rpm / wheel rpm = ratio · final in every gear (± 1e-9)', worst < 1e-9,
      `max error ${worst.toExponential(2)}`);
  }

  // K2 (R1–R4): full-load sweep 850 → limiter through the drivetrain (1st, held).
  {
    const d = new Drivetrain(ENG, BOX, KW.wheelRadius);
    d.holdGear = 0;
    const cfg = { frontTorqueShare: 1, powerScale: 1 };
    const o = d.update(DT, 0, 0, cfg);
    const k = BOX.ratios[0] * BOX.finalDrive * BOX.efficiency;
    let pMax = 0, pRpm = 0, tMax = 0, tRpm = 0, flatMin = Infinity, flatMax = 0, p5500 = 0;
    for (let rpm = ENG.idleRpm; rpm < ENG.limiterRpm; rpm++) {
      d.updateInto(DT, 1, rpm / (BOX.ratios[0] * BOX.finalDrive * RPM_PER_OMEGA), cfg, o);
      const tq = o.driveTorque / k;
      const pw = (tq * rpm) / RPM_PER_OMEGA / 1000;
      if (pw > pMax) { pMax = pw; pRpm = rpm; }
      if (tq > tMax) { tMax = tq; tRpm = rpm; }
      if (rpm >= 4000 && rpm <= 5500) { flatMin = Math.min(flatMin, tq); flatMax = Math.max(flatMax, tq); }
      if (rpm === 5500) p5500 = pw;
    }
    check('K2 peak power 47.5–52.5 kW at 5250–5750 rpm',
      pMax >= 47.5 && pMax <= 52.5 && pRpm >= 5250 && pRpm <= 5750, `${pMax.toFixed(2)} kW @ ${pRpm} rpm`);
    check('K2 peak torque 87.4–96.6 N·m at 4000–4500 rpm',
      tMax >= 87.4 && tMax <= 96.6 && tRpm >= 4000 && tRpm <= 4500, `${tMax.toFixed(2)} N·m @ ${tRpm} rpm`);
    check('K2 torque nearly flat 4000–5500 (min/max ≥ 0.94)', flatMin / flatMax >= 0.94,
      `${(flatMin / flatMax).toFixed(4)}`);
    check('K2 P(5500) ≤ 52.5 kW', p5500 <= 52.5, `${p5500.toFixed(2)} kW`);
    check('K2 idle 750–1000 rpm, limiter in (5500, 6500]',
      ENG.idleRpm >= 750 && ENG.idleRpm <= 1000 && ENG.limiterRpm > 5500 && ENG.limiterRpm <= 6500,
      `idle ${ENG.idleRpm}, limiter ${ENG.limiterRpm}`);
  }

  // K3 / K4 / K6 / K9: one 180 s full-throttle run from rest on flat ground.
  {
    const v = kwid();
    const steps = Math.round(180 / DT);
    let t100 = -1;
    let maxRpm = 0;
    let maxRpmTo100 = 0;
    const gears: number[] = [v.telemetry.gear];
    const shiftKph: number[] = [];
    const cutLens: number[] = [];
    let cutRun = 0;
    let cutPeakRpm = 0;
    let downshifts = 0;
    const settle: number[] = [];
    let settleFrom = -1;
    let settlePrev = 0;
    let riseRun = 0;
    const speeds: number[] = [];
    let rpm025 = 0;
    let spin05: number[] = [];
    // R24/R25: TCS and ESP must stay idle once the car is on its wheels. The
    // run starts from the spawn drop (the car lands and bounces for ≈ 1 s with
    // the driven wheels unloaded); that phase ends at the first 0.5 s with all
    // four tires loaded, and activity before it is reported, not asserted.
    let aidHits = 0;
    let dropHits = 0;
    let groundRun = 0;
    let settledAt = -1;
    for (let i = 0; i < steps; i++) {
      const prevGear = v.telemetry.gear;
      v.step(DT, FULL);
      const tm = v.telemetry;
      if (settledAt < 0) {
        groundRun = v.cornerStates.every((st) => st.tireLoad > 0) ? groundRun + DT : 0;
        if (groundRun >= 0.5) settledAt = (i + 1) * DT;
      }
      if (tm.aidTcs === 0 || tm.aidEsp === 0) {
        if (settledAt < 0) dropHits++;
        // E2-S13: traction control may trim the clutch launch, nothing after it.
        else if (tm.aidEsp === 0 || (i + 1) * DT > settledAt + 1.5) aidHits++;
      }
      const t = (i + 1) * DT;
      maxRpm = Math.max(maxRpm, tm.rpm);
      if (t100 < 0) maxRpmTo100 = Math.max(maxRpmTo100, tm.rpm);
      if (t100 < 0 && tm.speedKph >= 100) t100 = t;
      if (i + 1 === Math.round(0.25 / DT)) rpm025 = tm.rpm;
      if (i + 1 === Math.round(0.5 / DT)) spin05 = v.cornerStates.map((st) => st.wheelOmega);
      if (tm.gear !== prevGear) {
        if (tm.gear > prevGear) { gears.push(tm.gear); shiftKph.push(tm.speedKph); settleFrom = i; settlePrev = tm.rpm; }
        else downshifts++;
      }
      if (settleFrom >= 0 && i > settleFrom) {
        // Settled = torque fully restored and rpm rising steadily for 0.05 s
        // (time stamped at the start of that rising window).
        if (tm.driveCut === 1 && tm.rpm > settlePrev) riseRun++;
        else riseRun = 0;
        if (riseRun === 15) { settle.push((i - 14 - settleFrom) * DT); settleFrom = -1; riseRun = 0; }
        settlePrev = tm.rpm;
      }
      if (tm.driveCut < 0.5) { cutRun++; cutPeakRpm = Math.max(cutPeakRpm, tm.rpm); }
      else if (cutRun > 0) { cutLens.push(cutRun * DT); cutRun = 0; }
      speeds.push(tm.speedKph);
    }
    const upshiftsTo100 = shiftKph.filter((k) => k < 100).length;
    // Terminal speed: first 5 s window with Δv < 0.05 km/h.
    const win = Math.round(5 / DT);
    let vTerm = NaN;
    for (let i = win; i < speeds.length; i++) {
      if (Math.abs(speeds[i] - speeds[i - win]) < 0.05) { vTerm = speeds[i]; break; }
    }
    console.log(`  gears ${gears.join('→')}, upshifts at ${shiftKph.map((k) => k.toFixed(1)).join(' / ')} km/h`);
    band('K3 0–100 km/h', t100 < 0 ? Infinity : t100, 12.5, 15.5, 's');
    check('K3 max rpm below the limiter up to 100 km/h, ≥ 2 upshifts',
      maxRpmTo100 < ENG.limiterRpm && upshiftsTo100 >= 2, `${maxRpmTo100.toFixed(0)} rpm, ${upshiftsTo100} upshifts`);
    check('K3 ESP/TCS never active on the wheels over the 180 s full-throttle run, launch excepted (R24, R25)',
      settledAt > 0 && aidHits === 0 && v.telemetry.aidEsp === Infinity,
      `${aidHits} active substeps after settling at ${settledAt.toFixed(2)} s ` +
        `(spawn drop: ${dropHits} TCS substeps), ESP idle ${v.telemetry.aidEsp}`);
    check('R6 full throttle climbs 1→2→3→4→5 with no downshift',
      gears.join('') === '12345' && downshifts === 0, `${gears.join('→')}, ${downshifts} downshift(s)`);
    check('K4 each upshift cut (driveCut < 0.5) within 0.25 ± 0.03 s',
      cutLens.length === 4 && cutLens.every((c) => Math.abs(c - 0.25) <= 0.03),
      cutLens.map((c) => c.toFixed(3)).join(' / ') + ' s');
    check('K4 rpm ≤ limiter during cuts (R7: no spike above the limiter)', cutPeakRpm <= ENG.limiterRpm,
      `${cutPeakRpm.toFixed(0)} rpm`);
    band('K6 terminal speed (Δv < 0.05 km/h over 5 s)', vTerm, 145, 160, 'km/h');
    check('K6 terminal speed in 5th, below the limiter', v.telemetry.gear === 5 && maxRpm < ENG.limiterRpm && Number.isFinite(vTerm),
      `gear ${v.telemetry.gear}, ${v.telemetry.rpm.toFixed(0)} rpm at the end, max ${maxRpm.toFixed(0)}`);
    // K9 (R9): lighter wheels and a quick rpm settle after each upshift.
    check('K9 wheel inertia lighter than pre-story (0.70 / 0.65 kg·m²)',
      KW.wheelInertiaFront < 0.7 && KW.wheelInertiaRear < 0.65, `${KW.wheelInertiaFront} / ${KW.wheelInertiaRear}`);
    const settleMax = BOX.cutTime + BOX.cutRamp + 0.05;
    check(`K9 post-upshift rpm settle ≤ cut + ramp + 0.05 = ${settleMax.toFixed(2)} s`,
      settle.length === 4 && settle.every((s) => s <= settleMax + 1e-9), settle.map((s) => s.toFixed(3)).join(' / ') + ' s');
    const kb = E2S2_KWID_BASELINE;
    print(`  [info] K9 rpm rise in 1st (0–0.25 s): ${((rpm025 - ENG.idleRpm) / 0.25).toFixed(0)} rpm/s (pre-story ${kb.rpmRiseFirst.toFixed(0)}); ` +
      `wheel ω @0.5 s ${spin05.map((w) => w.toFixed(2)).join('/')} (pre-story ${kb.wheelSpinUp.map((w) => w.toFixed(2)).join('/')}); ` +
      `0–100 pre-story ${kb.zeroTo100} s`);
  }

  // K5 (R6): no hunting, P speed controller on throttle, 70 s; count after 10 s.
  for (const kph of [30, 60, 90]) {
    const v = kwid();
    const target = kph / 3.6;
    launchAt(v, target);
    let changes = 0;
    let prev = v.telemetry.gear;
    const steps = Math.round(70 / DT);
    for (let i = 0; i < steps; i++) {
      const err = target - v.telemetry.speed;
      const thr = Math.max(0, Math.min(1, 0.25 + 0.4 * err));
      v.step(DT, { throttle: thr, brake: 0, steer: 0, handbrake: false });
      if ((i + 1) * DT > 10 && v.telemetry.gear !== prev) changes++;
      prev = v.telemetry.gear;
    }
    check(`K5 no hunting at ${kph} km/h: ≤ 1 gear change after 10 s`, changes <= 1,
      `gear ${v.telemetry.gear}, ${changes} change(s), ${v.telemetry.speedKph.toFixed(1)} km/h`);
  }

  // K7 (R12): 80 → 120 km/h held in 5th.
  {
    const v = kwid();
    v.setGearHold(4);
    launchAt(v, 78 / 3.6);
    let t80 = -1;
    let t120 = -1;
    const steps = Math.round(90 / DT);
    for (let i = 0; i < steps && t120 < 0; i++) {
      v.step(DT, FULL);
      const k = v.telemetry.speedKph;
      if (t80 < 0 && k >= 80) t80 = (i + 1) * DT;
      if (t80 >= 0 && k >= 120) t120 = (i + 1) * DT;
    }
    check('K7 gear held in 5th', v.telemetry.gear === 5, `gear ${v.telemetry.gear}`);
    band('K7 80–120 km/h in 5th', t120 < 0 ? Infinity : t120 - t80, 20, 32, 's');
  }

  // K5b (R6, post-validation): no upshift hunting on grades at a fixed pedal.
  // 150 s up a constant grade from rest; settle 60 s, then count the gear
  // changes over the remaining 90 s (≤ 1). Teeth: a cold clone of the Kwid
  // with the load-aware gate off must hunt (pre-fix: 10 % @ 0.6 → 5 changes
  // 2↔3, 12 % @ 1.0 → 3 changes 3↔4 after 60 s).
  {
    const slope = (grade: number): TerrainSampler => ({ heightAt: (_x: number, z: number) => grade * z });
    const climb = (grade: number, thr: number, gate: boolean): { changes: number; seq: string; v: Vehicle } => {
      const orig = CARS.kwid;
      if (!gate) CARS.kwid = { ...orig, gearbox: { ...orig.gearbox, loadAwareUpshift: false } };
      const params = new ParamStore();
      params.applyPreset(orig.preset);
      let v: Vehicle;
      try {
        v = new Vehicle(params, slope(grade), undefined, 'kwid');
      } finally {
        CARS.kwid = orig;
      }
      v.setSpawn(0, 0, 0);
      let changes = 0;
      let prev = v.telemetry.gear;
      const seq: number[] = [prev];
      const steps = Math.round(150 / DT);
      for (let i = 0; i < steps; i++) {
        v.step(DT, { throttle: thr, brake: 0, steer: 0, handbrake: false });
        const g = v.telemetry.gear;
        if (g !== prev) {
          if ((i + 1) * DT > 60) changes++;
          seq.push(g);
          prev = g;
        }
      }
      return { changes, seq: seq.join('→'), v };
    };
    for (const [grade, thr] of [[0.1, 0.6], [0.12, 1]] as const) {
      const on = climb(grade, thr, true);
      const off = climb(grade, thr, false);
      const label = `${(grade * 100).toFixed(0)} % grade @ throttle ${thr.toFixed(1)}`;
      check(`K5b no hunting on a ${label}: ≤ 1 gear change in 60–150 s`,
        on.changes <= 1 && on.v.telemetry.rpm <= ENG.limiterRpm,
        `${on.changes} change(s), gears ${on.seq}, gear ${on.v.telemetry.gear} at ${on.v.telemetry.speedKph.toFixed(1)} km/h, ${on.v.telemetry.rpm.toFixed(0)} rpm`);
      check(`K5b teeth: load-aware gate off hunts on the ${label} (≥ 2 changes in 60–150 s)`, off.changes >= 2,
        `${off.changes} change(s), gears ${off.seq.length > 60 ? off.seq.slice(0, 60) + '…' : off.seq}`);
    }
  }

  // K8 (R8, R39): reverse ratio, telemetry "R" and the direction-change cut.
  {
    const v = kwid();
    run(v, 0.5, NO_INPUT);
    let minCut = 1;
    let worst = 0;
    let gearR = true;
    let samples = 0;
    const steps = Math.round(4 / DT);
    for (let i = 0; i < steps; i++) {
      const w = (v.cornerStates[0].wheelOmega + v.cornerStates[1].wheelOmega) / 2;
      v.step(DT, { throttle: 0, brake: 1, steer: 0, handbrake: false });
      if (!v.reversing) continue;
      minCut = Math.min(minCut, v.telemetry.driveCut);
      if (v.telemetry.gear !== 0) gearR = false;
      const wheelRpm = (Math.abs(w) * 60) / (2 * Math.PI);
      if (wheelRpm * 3.09 * 4.214 > ENG.launch!.rpm + 50) {
        worst = Math.max(worst, Math.abs(v.telemetry.rpm / wheelRpm - 3.09 * 4.214));
        samples++;
      }
    }
    check('K8 reverse: rpm / wheel rpm = 3.090 · 4.214 (± 1e-9)', samples > 0 && worst < 1e-9,
      `${samples} samples, max error ${worst.toExponential(2)}, ${(-v.velocity.z * 3.6).toFixed(1)} km/h back`);
    check('K8 reverse: gear telemetry 0 (HUD "R") and driveCut dips on the direction change',
      gearR && minCut === 0, `min driveCut ${minCut}`);
  }
}

// ---------------- E2-S2 T7: Kwid chassis (K1 rest, K10–K13) ----------------
// Design §9 on the shipped Kwid chassis data, flat dry road, default preset (R47).
console.log('\n▶ E2-S2 T7: Kwid chassis (K1 OEM read-back, K10–K13)');
{
  const KW = CARS.kwid;
  const settled = (car: CarId): Vehicle => {
    const params = new ParamStore();
    params.applyPreset(CARS[car].preset);
    const v = new Vehicle(params, FLAT_TERRAIN, undefined, car);
    v.setSpawn(0, 0, 0);
    run(v, 3, NO_INPUT);
    return v;
  };
  const within = (x: number, ref: number, rel: number): boolean => Math.abs(x - ref) <= ref * rel;

  // K1 (rest; R13–R16, R21, R40): OEM table, settled loads, clearance, radii, own data.
  {
    check('K1 mass 825 ±3 %, wheelbase 2.423 ±1 %, track within ±3 % of 1.387 / 1.382',
      within(KW.mass, 825, 0.03) && within(KW.wheelbase, 2.423, 0.01) &&
        within(KW.track, 1.387, 0.03) && within(KW.track, 1.382, 0.03),
      `${KW.mass} kg, L ${KW.wheelbase} m, t ${KW.track} m`);
    const axleF = KW.wheelbase * (1 - KW.frontShare);
    const axleR = -KW.wheelbase * KW.frontShare;
    const tipF = axleF + 0.704;
    const tipR = axleR - 0.604;
    const zs = KW.chassisContacts.map((c) => c[2]);
    check('K1 contacts inside the 704 / 604 mm overhangs',
      Math.max(...zs) <= tipF && Math.min(...zs) >= tipR,
      `z ${Math.min(...zs)}…${Math.max(...zs)} in [${tipR.toFixed(3)}, ${tipF.toFixed(3)}]`);
    const v = settled('kwid');
    const loads = v.cornerStates.map((st) => st.tireLoad);
    const share = (loads[0] + loads[1]) / loads.reduce((a, b) => a + b, 0);
    check('K1 front axle load 58–63 % (settled tire loads)', share >= 0.58 && share <= 0.63,
      `${(share * 100).toFixed(1)} % (${loads.map((l) => l.toFixed(0)).join('/')} N)`);
    // Sill and centre points (bumper corners sit on the approach/departure lines).
    let clr = Infinity;
    const p = new THREE.Vector3();
    for (const i of [0, 3, 4, 5, 6, 7]) {
      p.copy(v.chassisContacts[i]).applyQuaternion(v.quaternion).add(v.position);
      clr = Math.min(clr, p.y);
    }
    check('K1 settled ground clearance 0.185 ± 0.005 m', Math.abs(clr - 0.185) <= 0.005, `${clr.toFixed(4)} m`);
    const defl = (v.cornerStates[0].tireDeflection + v.cornerStates[1].tireDeflection) / 2;
    const loaded = KW.wheelRadius - defl;
    check('K1 loaded radius 0.27–0.29 m, unloaded 0.293 ± 0.005 m',
      loaded >= 0.27 && loaded <= 0.29 && Math.abs(KW.wheelRadius - 0.293) <= 0.005,
      `loaded ${loaded.toFixed(4)} m (front deflection ${(defl * 1000).toFixed(1)} mm), unloaded ${KW.wheelRadius}`);
    const kin = KW.suspension.kinematics;
    check('K1 Kwid kinematics, hardpoints, brakes and tire are its own data (not the Tesla objects)',
      kin.front !== FRONT_KINEMATICS && kin.rear !== REAR_KINEMATICS && kin !== CARS.sport.suspension.kinematics &&
        KW.suspension.front.lateral < KW.track / 2 && KW.suspension.front.lateral !== CARS.sport.suspension.front.lateral &&
        KW.brakes !== CARS.sport.brakes && KW.tire !== CARS.sport.tire &&
        v.corners[0].kin === kin.front && v.corners[3].kin === kin.rear);
    const bias = 2 * KW.brakes.shareFront / (2 * KW.brakes.shareFront + 2 * KW.brakes.shareRear);
    check('K1 brakes: front bias > 60 % (R21)', bias > 0.6,
      `${(bias * 100).toFixed(1)} % front, ${KW.brakes.maxTorque} N·m, handbrake ${KW.brakes.handbrakeTorque} N·m`);
  }

  // Steady-state circle tracker (right turn about (−R, 0)): PI on radial error
  // plus a radial-velocity damping term; throttle P on a speed target.
  const circle = (
    car: CarId, R: number, vAt: (t: number) => number, seconds: number,
    onStep: (v: Vehicle, t: number, err: number) => boolean | void,
  ): Vehicle => {
    const params = new ParamStore();
    params.applyPreset(CARS[car].preset);
    const v = new Vehicle(params, FLAT_TERRAIN, undefined, car);
    v.setSpawn(0, 0, 0);
    const v0 = vAt(0);
    v.velocity.set(0, 0, v0);
    for (const st of v.cornerStates) st.wheelOmega = v0 / CARS[car].wheelRadius;
    const lock = (params.get('steerLock') * Math.PI) / 180;
    const ff = Math.atan(CARS[car].wheelbase / R) / lock;
    let integ = 0;
    const steps = Math.round(seconds / DT);
    for (let i = 0; i < steps; i++) {
      const t = i * DT;
      const dx = v.position.x + R;
      const dz = v.position.z;
      const r = Math.hypot(dx, dz);
      const err = r - R;
      const vr = (v.velocity.x * dx + v.velocity.z * dz) / r;
      integ = Math.max(-2, Math.min(2, integ + err * DT * 0.05));
      const steer = Math.max(-1, Math.min(1, ff + 0.04 * err + 0.08 * vr + integ));
      const thr = Math.max(0, Math.min(1, 0.3 + 0.6 * (vAt(t) - v.telemetry.speed)));
      v.step(DT, { throttle: thr, brake: 0, steer, handbrake: false });
      if (onStep(v, t + DT, err) === true) break;
    }
    return v;
  };

  // K10 (R17): ride frequencies with the Kwid kinematics; roll at 0.5 g vs the Tesla.
  {
    const params = new ParamStore();
    params.applyPreset(KW.preset);
    const v = settled('kwid');
    const kin = KW.suspension.kinematics;
    const f = rideMetrics(params.get('fSpring') * 1000, params.get('fBump'), params.get('fRebound'), kin.front, v.sprungMassFront);
    const r = rideMetrics(params.get('rSpring') * 1000, params.get('rBump'), params.get('rRebound'), kin.rear, v.sprungMassRear);
    check('K10 ride frequency front 1.0–1.6 Hz, rear 1.1–1.8 Hz',
      f.frequency >= 1 && f.frequency <= 1.6 && r.frequency >= 1.1 && r.frequency <= 1.8,
      `${f.frequency.toFixed(2)} / ${r.frequency.toFixed(2)} Hz; ζ bump ${f.zetaBump.toFixed(2)}/${r.zetaBump.toFixed(2)}, ` +
        `rebound ${f.zetaRebound.toFixed(2)}/${r.zetaRebound.toFixed(2)}`);
    const R = 30;
    const vHalfG = Math.sqrt(0.5 * 9.81 * R);
    const rollAt = (car: CarId): { roll: number; g: number } => {
      let roll = 0, g = 0, n = 0;
      circle(car, R, () => vHalfG, 12, (veh, t) => {
        if (t > 8) { roll += Math.abs(veh.telemetry.roll); g += (veh.telemetry.speed * Math.abs(veh.omega.y)) / 9.81; n++; }
      });
      return { roll: roll / n, g: g / n };
    };
    const k = rollAt('kwid');
    const t = rollAt('sport');
    check('K10 steady 0.5 g roll > 1.4 × the Tesla’s', k.roll > 1.4 * t.roll,
      `Kwid ${k.roll.toFixed(2)}° @ ${k.g.toFixed(3)} g, Tesla ${t.roll.toFixed(2)}° @ ${t.g.toFixed(3)} g ` +
        `(×${(k.roll / t.roll).toFixed(2)})`);
  }

  // K11 (R18): 2 m/s at full lock; kerb-to-kerb = outer edge of the outer front tire.
  {
    const params = new ParamStore();
    params.applyPreset(KW.preset);
    const v = new Vehicle(params, FLAT_TERRAIN, undefined, 'kwid');
    v.setSpawn(0, 0, 0);
    v.velocity.set(0, 0, 2);
    for (const st of v.cornerStates) st.wheelOmega = 2 / KW.wheelRadius;
    const half = 0.165 / 2; // 165 mm section
    const pts: Array<[number, number]> = [];
    const e = new THREE.Vector3();
    const steps = Math.round(24 / DT);
    for (let i = 0; i < steps; i++) {
      const thr = Math.max(0, Math.min(1, 0.15 + 0.5 * (2 - v.telemetry.speed)));
      v.step(DT, { throttle: thr, brake: 0, steer: 1, handbrake: false });
      if (i * DT > 8 && i % 15 === 0) {
        // Right turn: the outer front is the left wheel (index 1, x > 0); its
        // outer edge lies along the steered axle, outwards (+X rotated by steer).
        const c = v.corners[1];
        const st = v.cornerStates[1];
        e.set(c.x + half * Math.cos(st.steer), c.yStatic + st.s, c.z - half * Math.sin(st.steer))
          .applyQuaternion(v.quaternion).add(v.position);
        pts.push([e.x, e.z]);
      }
    }
    let dMax = 0;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        dMax = Math.max(dMax, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]));
      }
    }
    check('K11 turning circle (kerb-to-kerb) 10 ± 0.5 m', Math.abs(dMax - 10) <= 0.5,
      `${dMax.toFixed(2)} m at ${v.telemetry.speed.toFixed(2)} m/s, steerLock ${params.get('steerLock')}°`);
  }

  // K12 (R19): 30 m skidpad, speed ramped 0.05 m/s²; max 0.5 s mean of v·r.
  {
    const R = 30;
    const win = Math.round(0.5 / DT);
    const buf: number[] = [];
    let sum = 0;
    let best = 0;
    let bestV = 0;
    let wide = 0;
    circle('kwid', R, (t) => 10 + 0.05 * t, 200, (veh, _t, err) => {
      const a = (veh.telemetry.speed * Math.abs(veh.omega.y)) / 9.81;
      buf.push(a);
      sum += a;
      if (buf.length > win) sum -= buf.shift() as number;
      if (buf.length === win && sum / win > best) { best = sum / win; bestV = veh.telemetry.speed; }
      if (err > 6) { wide = _t; return true; }
    });
    check('K12 skidpad max lateral 0.70–0.90 g (30 m radius)', best >= 0.7 && best <= 0.9,
      `${best.toFixed(3)} g at ${bestV.toFixed(2)} m/s${wide ? `, ran wide (+6 m) at ${wide.toFixed(1)} s` : ''}`);
  }

  // K13 (R20, R25): the per-car balance run, Kwid default preset (aids ON).
  // ESP must leave the Kwid's mild limit understeer alone (front-saturation gate).
  {
    const params = new ParamStore();
    const terrain = new Terrain(params);
    const { meanDiff, peakBeta, espActive } = balanceRun(params, terrain, 'kwid');
    check('K13 Kwid balance: understeer (aF − aR > 0.15°) and stable (β < 0.17 rad)',
      meanDiff > 0.15 && peakBeta < 0.17, `Δ=${meanDiff.toFixed(3)}°, β=${(peakBeta * 180 / Math.PI).toFixed(1)}°`);
    check('K13 Kwid balance with aids ON: ESP stays idle (R25)', params.values.aidEsp === 1 && !espActive,
      `aidEsp ${params.values.aidEsp}, ESP ${espActive ? 'intervened' : 'idle'}`);
  }
}

// ---------------- E2-S2 T8: driver aids — ABS and hill-start assist (K14, K15, K18, K19) ----------------
// Design §5.1–5.2, §5.5, §9. Kwid default preset (aids ON) unless a scenario
// switches one off; every aid scenario also runs with the aid disabled and
// must show the failure the aid prevents ("teeth").
console.log('\n▶ E2-S2 T8: driver aids (K14 ABS 100–0, K15 ABS on grass, K18 hill start, K19 no aids on others)');
{
  const KW = CARS.kwid;
  const GRASS_FLAT: TerrainSampler = { heightAt: () => 0, surfaceMuAt: () => 0.4, surfaceKindAt: () => 'grass' };
  const slopeTerrain = (grade: number): TerrainSampler => ({ heightAt: (_x: number, z: number) => grade * z });
  const LOCK_KAPPA = 0.3; // R23 lock threshold on the tire slip ratio
  const LOCK_WINDOW = 0.05; // s: sustained lock = LOCK_WINDOW above LOCK_KAPPA
  const ABS_FLOOR = 5 / 3.6; // R23: lock-up allowed below 5 km/h

  interface BrakeStop {
    dist: number; time: number; longestLock: number; maxKappa: number; minFrontKappa: number;
    absActive: boolean; meanYaw: number; aidsInf: boolean; espTcsActive: boolean;
  }
  // Straight full-brake stop from v0 (optionally steering after 0.5 s).
  const brakeStop = (car: CarId, terrain: TerrainSampler, v0: number, abs: number, steer: number): BrakeStop => {
    const params = new ParamStore();
    params.applyPreset(CARS[car].preset);
    params.set('aidAbs', abs);
    const v = new Vehicle(params, terrain, undefined, car);
    v.setSpawn(0, 0, 0);
    run(v, 2, NO_INPUT);
    v.velocity.set(0, 0, v0);
    for (const st of v.cornerStates) st.wheelOmega = v0 / CARS[car].wheelRadius;
    const z0 = v.position.z;
    const x0 = v.position.x;
    let t = 0, lockRun = 0, longestLock = 0, maxKappa = 0, minFrontKappa = 0, yawSum = 0, yawN = 0;
    let absActive = false;
    let aidsInf = true;
    let espTcsActive = false;
    while (t < 12) {
      v.step(DT, { throttle: 0, brake: 1, steer: t < 0.5 ? 0 : steer, handbrake: false });
      t += DT;
      const sp = v.velocity.length();
      if (sp > ABS_FLOOR) {
        let k = 0;
        for (const st of v.cornerStates) k = Math.max(k, Math.abs(st.kappa));
        maxKappa = Math.max(maxKappa, k);
        lockRun = k > LOCK_KAPPA ? lockRun + DT : 0;
        longestLock = Math.max(longestLock, lockRun);
        minFrontKappa = Math.min(minFrontKappa, v.cornerStates[0].kappa, v.cornerStates[1].kappa);
        if (t > 1 && sp > 5) { yawSum += Math.abs(v.omega.y); yawN++; }
      }
      if (v.telemetry.aidAbs === 0) absActive = true;
      const tel = v.telemetry;
      if (tel.aidEsp === 0 || tel.aidTcs === 0) espTcsActive = true;
      if (tel.aidAbs !== Infinity || tel.aidTcs !== Infinity || tel.aidEsp !== Infinity || tel.aidHsa !== Infinity) aidsInf = false;
      // Stopped (or the auto selector took R): the stop is over.
      if (sp < 0.05 || v.reversing) break;
    }
    return {
      dist: Math.hypot(v.position.x - x0, v.position.z - z0), time: t, longestLock, maxKappa, minFrontKappa,
      absActive, meanYaw: yawN > 0 ? yawSum / yawN : 0, aidsInf, espTcsActive,
    };
  };
  const fmtStop = (r: BrakeStop): string =>
    `${r.dist.toFixed(2)} m in ${r.time.toFixed(2)} s, max |κ| ${r.maxKappa.toFixed(3)}, ` +
    `longest |κ|>0.3 ${(r.longestLock * 1000).toFixed(0)} ms, min front κ ${r.minFrontKappa.toFixed(3)}`;

  check('K14 Kwid ships aids data; the Tesla and the 4x4 have none (R29)',
    KW.aids !== null && CARS.sport.aids === null && CARS.offroad.aids === null &&
      KW.preset.aidAbs === 1 && KW.preset.aidTcs === 1 && KW.preset.aidEsp === 1);

  // K14 (R22, R23): 100→0 km/h, flat dry, full brake, straight.
  {
    const on = brakeStop('kwid', FLAT_TERRAIN, 100 / 3.6, 1, 0);
    const off = brakeStop('kwid', FLAT_TERRAIN, 100 / 3.6, 0, 0);
    check('K14 ABS on: 100–0 km/h in 38–45 m (R22)', on.dist >= 38 && on.dist <= 45, fmtStop(on));
    check('K14 ABS on: no 50 ms window with |κ| > 0.30 above 5 km/h, ABS active (R23)',
      on.longestLock < LOCK_WINDOW && on.absActive, `${fmtStop(on)}, active ${on.absActive}`);
    check('K14 / R25: ESP and TCS stay idle through the straight 100–0 stop', !on.espTcsActive,
      `ESP/TCS ${on.espTcsActive ? 'intervened' : 'idle'}`);
    check('K14 teeth: ABS off locks the fronts (κ < −0.9) for > 50 ms and stops longer',
      off.minFrontKappa < -0.9 && off.longestLock > LOCK_WINDOW && off.dist > on.dist && !off.absActive,
      fmtStop(off));
  }

  // K15 (R23): grass (μ 0.4), 20 m/s, full brake, steer 0.3 after 0.5 s.
  {
    const on = brakeStop('kwid', GRASS_FLAT, 20, 1, 0.3);
    const off = brakeStop('kwid', GRASS_FLAT, 20, 0, 0.3);
    check('K15 ABS on (grass + steer): no sustained lock, ABS active, car turns (|r| > 0.05 rad/s)',
      on.longestLock < LOCK_WINDOW && on.absActive && on.meanYaw > 0.05,
      `${fmtStop(on)}, mean |r| ${on.meanYaw.toFixed(3)} rad/s`);
    check('K15 teeth: ABS off locks the fronts on grass (κ < −0.9, > 50 ms)',
      off.minFrontKappa < -0.9 && off.longestLock > LOCK_WINDOW,
      `${fmtStop(off)}, mean |r| ${off.meanYaw.toFixed(3)} rad/s`);
  }

  // K18 (R26): hill-start assist. Settle on the slope holding the brake at 0.4
  // (below the 0.5 auto-R threshold), release, then watch the roll-back.
  {
    interface HillRun { at: (s: number) => number; held: (s: number) => boolean; everHeld: boolean }
    const hill = (grade: number, holdTime: number | null, throttleAt: number | null): HillRun => {
      const orig = CARS.kwid;
      // Teeth: a cold test-only clone of the Kwid spec with a zero hold time.
      if (holdTime !== null && orig.aids !== null) {
        CARS.kwid = { ...orig, aids: { ...orig.aids, hsa: { ...orig.aids.hsa, holdTime } } };
      }
      const params = new ParamStore();
      params.applyPreset(orig.preset);
      let v: Vehicle;
      try {
        v = new Vehicle(params, slopeTerrain(grade), undefined, 'kwid');
      } finally {
        CARS.kwid = orig;
      }
      v.setSpawn(0, 0, 0);
      run(v, 3, { throttle: 0, brake: 0.4, steer: 0, handbrake: false });
      const z0 = v.position.z;
      const disp: number[] = [];
      const held: boolean[] = [];
      let everHeld = false;
      const n = Math.round(4 / DT);
      for (let i = 1; i <= n; i++) {
        const t = i * DT;
        const thr = throttleAt !== null && t >= throttleAt ? 0.5 : 0;
        v.step(DT, { throttle: thr, brake: 0, steer: 0, handbrake: false });
        disp.push(v.position.z - z0);
        held.push(v.telemetry.aidHsa === 0);
        if (v.telemetry.aidHsa === 0) everHeld = true;
      }
      const idx = (sec: number): number => Math.min(n, Math.max(1, Math.round(sec / DT))) - 1;
      return { at: (sec) => disp[idx(sec)], held: (sec) => held[idx(sec)], everHeld };
    };
    const mm = (x: number): string => `${(x * 1000).toFixed(1)} mm`;
    const on = hill(0.08, null, null);
    const off = hill(0.08, 0, null);
    const flat3 = hill(0.03, null, null);
    const go = hill(0.08, null, 0.5);
    const holdRate = (on.at(1.9) - on.at(1.2)) / 0.7;
    const rollRate = (on.at(3.0) - on.at(2.3)) / 0.7;
    check('K18 8 % grade: held 1.9 s after release (displacement < 15 mm, hold active)',
      Math.abs(on.at(1.9)) < 0.015 && on.held(1.9), `${mm(on.at(1.9))} at 1.9 s`);
    check('K18 8 % grade: hold ends by 2.3 s and the car rolls back (rate > 3× the held creep)',
      !on.held(2.3) && rollRate < 0 && Math.abs(rollRate) > 3 * Math.abs(holdRate),
      `held creep ${mm(holdRate)}/s, roll-back ${mm(rollRate)}/s after release`);
    check('K18 3 % grade: no hold (below minGrade 5 %)', !flat3.everHeld, `${mm(flat3.at(1.9))} at 1.9 s`);
    check('K18 teeth: holdTime 0 clone rolls back > 3× further by 1.9 s',
      !off.everHeld && off.at(1.9) < 0 && Math.abs(off.at(1.9)) > 3 * Math.abs(on.at(1.9)),
      `no HSA ${mm(off.at(1.9))} vs HSA ${mm(on.at(1.9))}`);
    let minGo = 0;
    for (let s = 0.1; s <= 4; s += 0.1) minGo = Math.min(minGo, go.at(s));
    check('K18 throttle (0.5 at 0.5 s) releases the hold without roll-back and climbs',
      minGo > -0.01 && go.at(4) > 1 && !go.held(1.5), `min ${mm(minGo)}, +${go.at(4).toFixed(2)} m at 4 s`);
  }

  // K19 (R29): no aids on the Tesla or the 4x4, even with the aid toggles left at 1.
  {
    for (const car of ['sport', 'offroad'] as const) {
      const r = brakeStop(car, FLAT_TERRAIN, 100 / 3.6, 1, 0);
      const g = brakeStop(car, GRASS_FLAT, 20, 1, 0.3);
      // Same car, toggles 0 vs 1: bit-identical state (the toggles reach nothing).
      const hashFor = (flag: number): string => {
        const params = new ParamStore();
        params.applyPreset(CARS[car].preset);
        params.set('aidAbs', flag);
        params.set('aidTcs', flag);
        params.set('aidEsp', flag);
        const v = new Vehicle(params, slopeTerrain(0.08), undefined, car);
        v.setSpawn(0, 0, 0);
        run(v, 2, { throttle: 0, brake: 0.4, steer: 0, handbrake: false });
        run(v, 2, NO_INPUT);
        run(v, 2, { throttle: 1, brake: 0, steer: 0.2, handbrake: false });
        run(v, 2, { throttle: 0, brake: 1, steer: 0.3, handbrake: false });
        return stateHash(v);
      };
      const h0 = hashFor(0);
      const h1 = hashFor(1);
      check(`K19 ${car}: aids null, aid telemetry stays Infinity, toggles change nothing`,
        CARS[car].aids === null && r.aidsInf && g.aidsInf && !r.absActive && h0 === h1,
        `100–0 ${r.dist.toFixed(1)} m, hash ${h0} / ${h1}`);
    }
  }
}

// ---------------- E2-S2 T9: driver aids — traction control and ESP (K16, K17) ----------------
// Design §5.3–5.4, §9. Kwid default preset (aids ON); each aid is also run
// switched off and must show the failure it prevents ("teeth").
console.log('\n▶ E2-S2 T9: driver aids (K16 traction control, K17 ESP)');
{
  const KW = CARS.kwid;
  const GRASS_FLAT: TerrainSampler = { heightAt: () => 0, surfaceMuAt: () => 0.4, surfaceKindAt: () => 'grass' };
  const kwidWith = (terrain: TerrainSampler, tcs: number, esp: number): Vehicle => {
    const params = new ParamStore();
    params.applyPreset(KW.preset);
    params.set('aidTcs', tcs);
    params.set('aidEsp', esp);
    const v = new Vehicle(params, terrain, undefined, 'kwid');
    v.setSpawn(0, 0, 0);
    return v;
  };
  /** Sets body and wheel speeds to `mps` straight ahead (+z), keeping the settled vertical state. */
  const launchAt = (v: Vehicle, mps: number): void => {
    v.velocity.z = mps;
    for (const st of v.cornerStates) st.wheelOmega = mps / KW.wheelRadius;
  };

  // K16 (R24): full throttle from rest for 10 s. Excess wheel speed of the
  // driven (front) wheels: (ωR − v) / max(v, 1.2); R24 allows ≤ 0.15 except
  // for windows shorter than 0.5 s.
  interface Launch { maxExcess: number; longest: number; tcsActive: boolean; dist: number }
  const launch = (terrain: TerrainSampler, tcs: number): Launch => {
    const v = kwidWith(terrain, tcs, 1);
    run(v, 1, NO_INPUT);
    const z0 = v.position.z;
    let maxExcess = 0, overRun = 0, longest = 0, tcsActive = false;
    for (let i = 0; i < Math.round(10 / DT); i++) {
      v.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
      const sp = v.velocity.length();
      let ex = 0;
      for (let w = 0; w < 2; w++) ex = Math.max(ex, (v.cornerStates[w].wheelOmega * KW.wheelRadius - sp) / Math.max(sp, 1.2));
      maxExcess = Math.max(maxExcess, ex);
      overRun = ex > 0.15 ? overRun + DT : 0;
      longest = Math.max(longest, overRun);
      if (v.telemetry.aidTcs === 0) tcsActive = true;
    }
    return { maxExcess, longest, tcsActive, dist: v.position.z - z0 };
  };
  const fmtLaunch = (r: Launch): string =>
    `max excess ${r.maxExcess.toFixed(3)}, longest > 0.15 ${r.longest.toFixed(2)} s, ` +
    `TCS ${r.tcsActive ? 'active' : 'idle'}, ${r.dist.toFixed(1)} m in 10 s`;
  {
    const dry = launch(FLAT_TERRAIN, 1);
    const grassOn = launch(GRASS_FLAT, 1);
    const grassOff = launch(GRASS_FLAT, 0);
    check('K16 dry, TCS on: excess ≤ 0.15 except windows < 0.5 s (R24)', dry.longest < 0.5, fmtLaunch(dry));
    check('K16 grass, TCS on: excess ≤ 0.15 except windows < 0.5 s, TCS active (R24)',
      grassOn.longest < 0.5 && grassOn.tcsActive, fmtLaunch(grassOn));
    check('K16 teeth: grass, TCS off exceeds 0.15 for ≥ 0.5 s and covers less ground',
      grassOff.longest >= 0.5 && !grassOff.tcsActive && grassOff.dist < grassOn.dist, fmtLaunch(grassOff));
  }

  // K17 (R25): sine with dwell (FMVSS 126 shape) at 80 km/h, no throttle:
  // 0.7 Hz sine of amplitude 0.8, dwell 0.5 s at the second peak, then back
  // to centre. ESP on must cut the peak |β| by > 3° against ESP off and bring
  // |r| under 35 % of its peak (taken after the first reversal) 1 s after the
  // steer input ends; ESP off must miss that (teeth). The design's handbrake
  // yank does not provoke oversteer in this model (locked wheels keep their
  // lateral force), so the stability test uses the regulatory manoeuvre.
  interface Swd {
    peakBeta: number; peakR: number; rAfter: number; espActive: boolean; espBefore: boolean;
    /** `switchOff` only: ESP state one substep after it was switched off mid-intervention. */
    off: { at: number; torqueBefore: number; telemetry: number; torque: number; brake: number } | null;
  }
  // Test-only peek at the vehicle's private aids / params (cold, read-only use).
  type AidsPeek = { aids: { espTorque: number; espBrake: Float64Array | number[] }; params: ParamStore };
  const sineWithDwell = (esp: number, switchOff = false): Swd => {
    const v = kwidWith(FLAT_TERRAIN, 1, esp);
    const peek = v as unknown as AidsPeek;
    let off: Swd['off'] = null;
    run(v, 1, NO_INPUT); // settle the spawn drop first
    launchAt(v, 80 / 3.6);
    const A = 0.8, f = 0.7, w = 2 * Math.PI * f, t0 = 0.5, t34 = 0.75 / f, dwell = 0.5;
    const tEnd = t0 + 1 / f + dwell;
    let peakBeta = 0, peakR = 0, rAfter = NaN, espActive = false, espBefore = false;
    const n = Math.round((tEnd + 1.5) / DT);
    for (let i = 0; i < n; i++) {
      const t = i * DT;
      const tt = t - t0;
      let steer = 0;
      if (tt > 0 && tt < t34) steer = A * Math.sin(w * tt);
      else if (tt >= t34 && tt < t34 + dwell) steer = -A;
      else if (tt >= t34 + dwell && tt < 1 / f + dwell) steer = A * Math.sin(w * (tt - dwell));
      v.step(DT, { throttle: 0, brake: 0, steer, handbrake: false });
      const q = v.quaternion;
      const fx = 2 * (q.x * q.z + q.w * q.y);
      const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
      const sp = Math.hypot(v.velocity.x, v.velocity.z);
      if (sp > 0.5) peakBeta = Math.max(peakBeta, Math.acos(Math.max(-1, Math.min(1, (v.velocity.x * fx + v.velocity.z * fz) / sp))));
      if (t > t0 + 0.5 / f) peakR = Math.max(peakR, Math.abs(v.omega.y));
      if (i === Math.round((tEnd + 1) / DT)) rAfter = Math.abs(v.omega.y);
      if (v.telemetry.aidEsp === 0) { espActive = true; if (t < t0) espBefore = true; }
      // R25 / R27: the driver switches ESP off while it is cutting torque.
      if (switchOff && off === null && v.telemetry.aidEsp === 0 && peek.aids.espTorque < 0.9) {
        const torqueBefore = peek.aids.espTorque;
        peek.params.set('aidEsp', 0);
        v.step(DT, { throttle: 0, brake: 0, steer, handbrake: false });
        let brake = 0;
        for (let k = 0; k < 4; k++) brake = Math.max(brake, peek.aids.espBrake[k]);
        off = { at: t, torqueBefore, telemetry: v.telemetry.aidEsp, torque: peek.aids.espTorque, brake };
        break;
      }
    }
    return { peakBeta, peakR, rAfter, espActive, espBefore, off };
  };
  const deg = (r: number): string => `${(r * 180 / Math.PI).toFixed(1)}°`;
  const fmtSwd = (r: Swd): string =>
    `peak |β| ${deg(r.peakBeta)}, peak |r| ${r.peakR.toFixed(3)} rad/s, |r| 1 s after ${r.rAfter.toFixed(3)} rad/s ` +
    `(${(r.rAfter / r.peakR * 100).toFixed(0)} %), ESP ${r.espActive ? 'active' : 'idle'}`;
  {
    const on = sineWithDwell(1);
    const off = sineWithDwell(0);
    check('K17 ESP on: peak |β| > 3° below ESP off, |r| 1 s after < 35 % of peak, ESP active (R25)',
      on.peakBeta < off.peakBeta - (3 * Math.PI) / 180 && on.rAfter < 0.35 * on.peakR && on.espActive && !on.espBefore,
      fmtSwd(on));
    check('K17 teeth: ESP off still yaws ≥ 35 % of peak 1 s after the input', off.rAfter >= 0.35 * off.peakR && !off.espActive,
      fmtSwd(off));
    // Switched off mid-intervention: torque, brake and telemetry released
    // within one substep (pre-fix the torque kept ramping and the HUD stayed lit).
    const mid = sineWithDwell(1, true).off;
    check('K17 ESP switched off mid-intervention: inactive within one substep (torque 1, no brake, telemetry idle)',
      mid !== null && mid.torque === 1 && mid.brake === 0 && mid.telemetry > 0,
      mid === null ? 'never caught ESP cutting torque'
        : `at ${mid.at.toFixed(3)} s: torque ${mid.torqueBefore.toFixed(3)} → ${mid.torque.toFixed(3)}, ` +
          `max ESP brake ${mid.brake.toFixed(0)} N·m, telemetry ${mid.telemetry.toFixed(4)}`);
  }

  // K17 (R25): no intervention in a gentle 0.3 g corner at 40–100 km/h
  // (steer stepped in after 0.5 s and held 5.5 s, P speed control on throttle).
  {
    const P0 = new ParamStore();
    P0.applyPreset(KW.preset);
    const lock = (P0.values.steerLock * Math.PI) / 180;
    const Kus = KW.aids !== null ? KW.aids.esp.understeerGradient : 0;
    const hits: string[] = [];
    let latMin = Infinity, latMax = 0;
    for (const kph of [40, 60, 80, 100]) {
      const v0 = kph / 3.6;
      const steer = ((KW.wheelbase + Kus * v0 * v0) * 0.3 * 9.81) / (v0 * v0) / lock;
      const v = kwidWith(FLAT_TERRAIN, 1, 1);
      run(v, 1, NO_INPUT);
      launchAt(v, v0);
      let active = false;
      for (let i = 0; i < Math.round(6 / DT); i++) {
        const sp = v.velocity.length();
        v.step(DT, { throttle: Math.max(0, Math.min(1, 0.3 + 0.5 * (v0 - sp))), brake: 0, steer: i * DT >= 0.5 ? steer : 0, handbrake: false });
        if (v.telemetry.aidEsp === 0 || v.telemetry.aidTcs === 0) active = true;
      }
      const lat = (v.telemetry.speed * Math.abs(v.omega.y)) / 9.81;
      latMin = Math.min(latMin, lat);
      latMax = Math.max(latMax, lat);
      if (active) hits.push(`${kph} km/h`);
    }
    check('K17 gentle 0.3 g corner (40/60/80/100 km/h): ESP and TCS stay idle (R25)',
      hits.length === 0 && latMin > 0.25 && latMax < 0.35,
      `lateral ${latMin.toFixed(2)}–${latMax.toFixed(2)} g, active at ${hits.join(', ') || 'none'}`);
  }
}

// ---------------- E2-S8 T7: Jimny roster entry (J1 read-back, J2 sweep, J3/J5 measured) ----------------
// Design §2.2, §4.1 on the shipped Jimny data, flat dry road, default preset
// (R71), 2H. J3/J5 are asserted since the T15 calibration.
console.log('\n▶ E2-S8 T7: Jimny roster entry (J1 read-back, J2 sweep, J3, J5)');
{
  const JM = CARS.jimny;
  const ENG = JM.engine;
  const BOX = JM.gearbox;
  const RPM_PER_OMEGA = 60 / (2 * Math.PI);
  const within = (x: number, ref: number, rel: number): boolean => Math.abs(x - ref) <= ref * rel;
  const jimny = (): Vehicle => {
    const params = new ParamStore();
    params.applyPreset(JM.preset);
    const v = new Vehicle(params, FLAT_TERRAIN, undefined, 'jimny');
    v.setSpawn(0, 0, 0);
    return v;
  };

  // J1 (R1, R5, R24–R26, R62): cold data read-back and own objects.
  {
    check('J1 Jimny is the 4th garage entry with the R61 copy',
      CAR_ORDER.indexOf('jimny') === 3 && JM.id === 'jimny' && JM.name === 'Jimny' && JM.badge === '🚙 Jimny · 4x4' &&
        JM.blurb === 'Todoterreno compacto con chasis de largueros, ejes rígidos y reductora. Lento en asfalto, imparable en el monte.');
    const want = [4.425, 2.304, 1.674, 1.19, 1.0];
    check('J1 5 forward ratios, reverse 5.151, final 4.090 (exact data)',
      BOX.ratios.length === 5 && want.every((r, i) => BOX.ratios[i] === r) &&
        BOX.reverseRatio === 5.151 && BOX.finalDrive === 4.09);
    const d = new Drivetrain(ENG, BOX, JM.wheelRadius);
    const cfg = { frontTorqueShare: 0, powerScale: 1 };
    const o = d.update(DT, 0, 0, cfg);
    let worst = 0;
    for (let g = 0; g < 5; g++) {
      d.holdGear = g;
      const omega = 3000 / (want[g] * 4.09 * RPM_PER_OMEGA);
      d.updateInto(DT, 0.3, omega, cfg, o);
      worst = Math.max(worst, Math.abs(o.rpm / (omega * RPM_PER_OMEGA) / (want[g] * 4.09) - 1));
    }
    check('J1 read-back: rpm ÷ wheel rpm = ratio · final in every gear (± 0.1 %)', worst <= 1e-3,
      `max relative error ${worst.toExponential(2)}`);
    check('J1 mass 1095 ±3 %, wheelbase 2.250 ±1 %, track within ±2 % of 1.395 / 1.405',
      within(JM.mass, 1095, 0.03) && within(JM.wheelbase, 2.25, 0.01) &&
        within(JM.track, 1.395, 0.02) && within(JM.track, 1.405, 0.02),
      `${JM.mass} kg, L ${JM.wheelbase} m, t ${JM.track} m`);
    const v = jimny();
    run(v, 3, NO_INPUT);
    const loads = v.cornerStates.map((st) => st.tireLoad);
    const share = (loads[0] + loads[1]) / loads.reduce((a, b) => a + b, 0);
    check('J1 settled front axle share 0.52–0.58 (settled tire loads)', share >= 0.52 && share <= 0.58,
      `${(share * 100).toFixed(1)} % (${loads.map((l) => l.toFixed(0)).join('/')} N)`);
    const comY = v.position.y - FLAT_TERRAIN.heightAt(v.position.x, v.position.z);
    check('J1 settled CoM height 0.60–0.70 m', comY >= 0.6 && comY <= 0.7, `${comY.toFixed(4)} m`);
    const defl = v.cornerStates.reduce((a, st) => a + st.tireDeflection, 0) / 4;
    const loaded = JM.wheelRadius - defl;
    check('J1 radius 0.3465 ± 0.005 m unloaded, 0.33–0.34 m loaded',
      Math.abs(JM.wheelRadius - 0.3465) <= 0.005 && loaded >= 0.33 && loaded <= 0.34,
      `unloaded ${JM.wheelRadius}, loaded ${loaded.toFixed(4)} m (mean deflection ${(defl * 1000).toFixed(1)} mm)`);
    const own = (k: keyof CarSpec): boolean =>
      CAR_ORDER.every((id) => id === 'jimny' || CARS[id][k] !== JM[k]);
    const keys: Array<keyof CarSpec> = [
      'engine', 'gearbox', 'brakes', 'tire', 'aids', 'differential', 'chassis', 'preset', 'suspension',
      'chassisContacts', 'visual', 'engineAudio', 'hud',
    ];
    const shared = keys.filter((k) => !own(k));
    const aids = JM.aids;
    const aidsOwn = aids !== null && CAR_ORDER.every((id) => {
      const a = CARS[id].aids;
      return id === 'jimny' || a === null || (a.abs !== aids.abs && a.tcs !== aids.tcs && a.esp !== aids.esp && a.hsa !== aids.hsa);
    });
    check('J1 per-car objects are not shared with the other cars (R62)', shared.length === 0 && aidsOwn,
      shared.length === 0 ? `${keys.length} blocks own` : `shared: ${shared.join(', ')}`);
    check('J1 open differentials front/rear 0 (R23); rigid axles front and rear (R27)',
      JM.differential.front === 0 && JM.differential.rear === 0 &&
        JM.suspension.rigid.front !== null && JM.suspension.rigid.rear !== null &&
        v.corners.every((c) => c.rigid) && CAR_ORDER.every((id) => id === 'jimny' || v.corners.length === 4));
    const bias = 2 * JM.brakes.shareFront / (2 * JM.brakes.shareFront + 2 * JM.brakes.shareRear);
    check('J1 brakes: 68 % front, 5000 N·m, handbrake 1800 N·m (R38)',
      Math.abs(bias - 0.68) < 1e-9 && JM.brakes.maxTorque === 5000 && JM.brakes.handbrakeTorque === 1800,
      `${(bias * 100).toFixed(1)} % front`);
    check('J1 HUD tach 800–6400, red zone 6000 (R59)',
      JM.hud.tachMinRpm === 800 && JM.hud.tachMaxRpm === 6400 && JM.hud.redZoneRpm === 6000);
  }

  // J2 (R2–R4): full-load sweep idle → limiter through the drivetrain (1st, held).
  {
    const d = new Drivetrain(ENG, BOX, JM.wheelRadius);
    d.holdGear = 0;
    const cfg = { frontTorqueShare: 0, powerScale: 1 };
    const o = d.update(DT, 0, 0, cfg);
    const k = BOX.ratios[0] * BOX.finalDrive * BOX.efficiency;
    let pMax = 0, pRpm = 0, tMax = 0, tRpm = 0, t2000 = 0, t6000 = 0;
    for (let rpm = ENG.idleRpm; rpm < ENG.limiterRpm; rpm++) {
      d.updateInto(DT, 1, rpm / (BOX.ratios[0] * BOX.finalDrive * RPM_PER_OMEGA), cfg, o);
      const tq = o.driveTorque / k;
      const pw = (tq * rpm) / RPM_PER_OMEGA / 1000;
      if (pw > pMax) { pMax = pw; pRpm = rpm; }
      if (tq > tMax) { tMax = tq; tRpm = rpm; }
      if (rpm === 2000) t2000 = tq;
      if (rpm === 6000) t6000 = tq;
    }
    check('J2 peak power 71.25–78.75 kW at 5750–6250 rpm',
      pMax >= 71.25 && pMax <= 78.75 && pRpm >= 5750 && pRpm <= 6250, `${pMax.toFixed(2)} kW @ ${pRpm} rpm`);
    check('J2 peak torque 123.5–136.5 N·m at 3750–4250 rpm',
      tMax >= 123.5 && tMax <= 136.5 && tRpm >= 3750 && tRpm <= 4250, `${tMax.toFixed(2)} N·m @ ${tRpm} rpm`);
    check('J2 T(6000)/T_peak 0.88–0.96', t6000 / tMax >= 0.88 && t6000 / tMax <= 0.96,
      `${(t6000 / tMax).toFixed(4)} (${t6000.toFixed(2)} N·m)`);
    check('J2 T(2000)/T_peak 0.75–0.90', t2000 / tMax >= 0.75 && t2000 / tMax <= 0.9,
      `${(t2000 / tMax).toFixed(4)} (${t2000.toFixed(2)} N·m)`);
    check('J2 idle 700–900 rpm, limiter in (6000, 6600]',
      ENG.idleRpm >= 700 && ENG.idleRpm <= 900 && ENG.limiterRpm > 6000 && ENG.limiterRpm <= 6600,
      `idle ${ENG.idleRpm}, limiter ${ENG.limiterRpm}`);
  }

  // J3 / J5 (R6, R7, R10, R11): one 180 s full-throttle run from rest in 2H,
  // timed from the spawn drop like the Kwid K3. TC/ESP activity during the
  // drop (driven wheels unloaded) is reported, not asserted (K3 rule): the
  // run counts as on its wheels after the first 0.5 s with four tyres loaded.
  {
    const v = jimny();
    const steps = Math.round(180 / DT);
    let t100 = -1;
    let maxRpm = 0;
    const gears: number[] = [v.telemetry.gear];
    const shiftKph: number[] = [];
    const cutLens: number[] = [];
    let cutRun = 0;
    const speeds: number[] = [];
    let aidHits = 0;
    let dropHits = 0;
    let groundRun = 0;
    let settledAt = -1;
    for (let i = 0; i < steps; i++) {
      const prevGear = v.telemetry.gear;
      v.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
      const tm = v.telemetry;
      if (settledAt < 0) {
        groundRun = v.cornerStates.every((st) => st.tireLoad > 0) ? groundRun + DT : 0;
        if (groundRun >= 0.5) settledAt = (i + 1) * DT;
      }
      if (tm.aidTcs === 0 || tm.aidEsp === 0) {
        if (settledAt < 0) dropHits++;
        // E2-S13: traction control may trim the clutch launch, nothing after it.
        else if (tm.aidEsp === 0 || (i + 1) * DT > settledAt + 1.5) aidHits++;
      }
      maxRpm = Math.max(maxRpm, tm.rpm);
      if (t100 < 0 && tm.speedKph >= 100) t100 = (i + 1) * DT;
      if (tm.gear > prevGear) { gears.push(tm.gear); shiftKph.push(tm.speedKph); }
      if (tm.driveCut < 0.5) cutRun++;
      else if (cutRun > 0) { cutLens.push(cutRun * DT); cutRun = 0; }
      speeds.push(tm.speedKph);
    }
    const win = Math.round(5 / DT);
    let vTerm = NaN;
    for (let i = win; i < speeds.length; i++) {
      if (Math.abs(speeds[i] - speeds[i - win]) < 0.05) { vTerm = speeds[i]; break; }
    }
    console.log(`  gears ${gears.join('→')}, upshifts at ${shiftKph.map((x) => x.toFixed(1)).join(' / ')} km/h, ` +
      `cuts ${cutLens.map((c) => c.toFixed(3)).join(' / ')} s, max rpm ${maxRpm.toFixed(0)}`);
    const upshiftsTo100 = shiftKph.filter((k) => k < 100).length;
    check('J3 0–100 km/h in 2H: 11.5–14.0 s (R10, centred on 12.8 s)', t100 >= 11.5 && t100 <= 14,
      `${t100 < 0 ? 'never' : t100.toFixed(2)} s`);
    check('J3 ≥ 2 upshifts below 100 km/h, each cut 0.15–0.40 s, rpm ≤ limiter (R6, R7)',
      upshiftsTo100 >= 2 && cutLens.length >= 2 && cutLens.every((c) => c >= 0.15 && c <= 0.4) && maxRpm <= ENG.limiterRpm,
      `${upshiftsTo100} upshifts, cuts ${cutLens.map((c) => c.toFixed(3)).join(' / ')} s, max ${maxRpm.toFixed(0)} rpm`);
    check('J3 ESP and TC idle on the wheels over the 180 s full-throttle run, launch excepted (R10)',
      settledAt > 0 && aidHits === 0 && v.telemetry.aidEsp === Infinity,
      `${aidHits} active substeps after settling at ${settledAt.toFixed(2)} s (spawn drop: ${dropHits} TC substeps)`);
    check('J5 terminal speed (Δv < 0.05 km/h over 5 s) 138–150 km/h (R11, centred on 145)', vTerm >= 138 && vTerm <= 150,
      `${vTerm.toFixed(2)} km/h`);
    check('J5 terminal speed in 5th, below the limiter (drag-limited, R11)',
      v.telemetry.gear === 5 && v.telemetry.rpm < ENG.limiterRpm,
      `gear ${v.telemetry.gear}, ${v.telemetry.rpm.toFixed(0)} rpm (limiter ${ENG.limiterRpm})`);
  }
}

// ---------------- E2-S8 T8: rigid axles (J11–J14, J18, visual sync) ----------------
// Design §3 on the shipped Jimny data, default preset (R71). Test terrains are
// analytic samplers (test-only, RNF-03 unaffected).
/** A 20° ramp strip under one wheel track: rises from `z0` along `dir` (±1), capped at `top`. */
function RampSampler(deg: number, xc: number, halfW: number, z0: number, dir: 1 | -1, top: number): TerrainSampler {
  const k = Math.tan((deg * Math.PI) / 180);
  return {
    heightAt: (x: number, z: number): number => {
      if (Math.abs(x - xc) > halfW) return 0;
      const d = (z - z0) * dir;
      return d <= 0 ? 0 : Math.min(top, d * k);
    },
  };
}
console.log('\n▶ E2-S8 T8: rigid axles (J11–J14, J18, visual sync)');
{
  const JM = CARS.jimny;
  const RIG = JM.suspension.rigid;
  const jimnyOn = (terrain: TerrainSampler, field?: ObstacleField, preset?: Record<string, number>): Vehicle => {
    const params = new ParamStore();
    params.applyPreset(JM.preset);
    if (preset) params.applyPreset(preset);
    const v = new Vehicle(params, terrain, field, 'jimny');
    v.setSpawn(0, 0, 0);
    return v;
  };
  /** Housing bottom (world) of axle `a` from the published axle state. */
  const housingY = (v: Vehicle, a: 0 | 1, out: THREE.Vector3): THREE.Vector3 => {
    const r = a === 0 ? RIG.front! : RIG.rear!;
    const c = v.corners[2 * a];
    const z = v.axleState[a * 4];
    const phi = v.axleState[a * 4 + 2];
    return out.set(r.housingX, c.yStatic + z + r.housingX * phi - r.housingDrop, c.z)
      .applyQuaternion(v.quaternion).add(v.position);
  };
  /** Steady circle (right turn about (−R, 0)), the K-section tracker. */
  const circle = (car: CarId, R: number, vAt: (t: number) => number, seconds: number,
    onStep: (v: Vehicle, t: number) => boolean | void): Vehicle => {
    const params = new ParamStore();
    params.applyPreset(CARS[car].preset);
    const v = new Vehicle(params, FLAT_TERRAIN, undefined, car);
    v.setSpawn(0, 0, 0);
    run(v, 2, NO_INPUT);
    v.position.x = 0;
    v.position.z = 0;
    const v0 = vAt(0);
    v.velocity.set(0, 0, v0);
    for (const st of v.cornerStates) st.wheelOmega = v0 / CARS[car].wheelRadius;
    const lock = (params.get('steerLock') * Math.PI) / 180;
    const ff = Math.atan(CARS[car].wheelbase / R) / lock;
    let integ = 0;
    const steps = Math.round(seconds / DT);
    for (let i = 0; i < steps; i++) {
      const t = i * DT;
      const dx = v.position.x + R;
      const dz = v.position.z;
      const r = Math.hypot(dx, dz);
      const err = r - R;
      const vr = (v.velocity.x * dx + v.velocity.z * dz) / r;
      integ = Math.max(-2, Math.min(2, integ + err * DT * 0.05));
      const steer = Math.max(-1, Math.min(1, ff + 0.04 * err + 0.08 * vr + integ));
      const thr = Math.max(0, Math.min(1, 0.3 + 0.6 * (vAt(t) - v.telemetry.speed)));
      v.step(DT, { throttle: thr, brake: 0, steer, handbrake: false });
      if (onStep(v, t + DT) === true) break;
    }
    return v;
  };
  const R = 30;
  const v04 = Math.sqrt(0.4 * 9.81 * R);
  const DEG = 180 / Math.PI;

  // J11 (R27a–c): 0.4 g steady corner; road-relative camber; parallel pairs.
  // Sign convention (negative = top toward the car): parallel wheels on one
  // axle have opposite body-relative camber, so the pair sum is 0.
  let jimnyRoll04: number;
  let jimnyG04: number;
  {
    let roll = 0, g = 0, n = 0, roadMax = 0, pairMax = 0;
    const right = new THREE.Vector3();
    circle('jimny', R, () => v04, 14, (v, t) => {
      if (t <= 9) return;
      roll += Math.abs(v.telemetry.roll);
      g += (v.telemetry.speed * Math.abs(v.omega.y)) / 9.81;
      n++;
      right.set(-1, 0, 0).applyQuaternion(v.quaternion);
      const rho = Math.asin(right.y);
      for (let i = 0; i < 4; i++) {
        const st = v.cornerStates[i];
        const road = st.camber + (v.corners[i].x < 0 ? -1 : 1) * rho;
        roadMax = Math.max(roadMax, Math.abs(road));
      }
      pairMax = Math.max(pairMax, Math.abs(v.cornerStates[0].camber + v.cornerStates[1].camber),
        Math.abs(v.cornerStates[2].camber + v.cornerStates[3].camber));
    });
    jimnyRoll04 = roll / n;
    jimnyG04 = g / n;
    check('J11 0.4 g steady corner: body roll ≥ 2°', jimnyRoll04 >= 2,
      `${jimnyRoll04.toFixed(2)}° @ ${jimnyG04.toFixed(3)} g`);
    check('J11 |road-relative camber| ≤ 0.5°', roadMax * DEG <= 0.5, `max ${(roadMax * DEG).toFixed(3)}°`);
    check('J11 each axle pair stays parallel (Δcamber ≤ 1e-6 rad)', pairMax <= 1e-6, `${pairMax.toExponential(2)} rad`);
  }

  // J12 (R30, R31): 20° ramp under FL (forward) then RL (reverse). Lift =
  // ground height under the ramp wheel when any tyre first drops below 5 %
  // of its static load; the opposite same-axle wheel must droop vs the body.
  // In 4H so the climb is not traction-limited.
  const rampLift = (wheel: 0 | 2): { lift: number; opp: number; who: number; v: Vehicle } => {
    const probe = jimnyOn(FLAT_TERRAIN);
    run(probe, 2, NO_INPUT);
    const xc = probe.corners[wheel].x;
    const front = wheel === 0;
    const zWheel = probe.corners[wheel].z;
    const ramp = RampSampler(20, xc, 0.22, front ? zWheel + 0.6 : zWheel - 0.6, front ? 1 : -1, 0.8);
    const v = jimnyOn(ramp);
    run(v, 2, NO_INPUT);
    v.requestTransfer(1);
    const statics = v.cornerStates.map((st) => st.tireLoad);
    const p = new THREE.Vector3();
    let lift = NaN, opp = NaN, who = -1;
    const steps = Math.round(25 / DT);
    for (let i = 0; i < steps; i++) {
      const sp = v.velocity.dot(p.set(0, 0, 1).applyQuaternion(v.quaternion));
      const want = 0.6;
      const err = want - (front ? sp : -sp);
      const pedal = Math.max(0, Math.min(1, 0.25 + 0.8 * err));
      v.step(DT, front ? { throttle: pedal, brake: 0, steer: 0, handbrake: false }
        : { throttle: 0, brake: i < 60 ? 1 : pedal, steer: 0, handbrake: false });
      if (i < 90) continue;
      const low = v.cornerStates.findIndex((st, k) => st.tireLoad < 0.05 * statics[k]);
      if (low >= 0) {
        p.set(v.corners[wheel].x, v.corners[wheel].yStatic + v.cornerStates[wheel].s, v.corners[wheel].z)
          .applyQuaternion(v.quaternion).add(v.position);
        lift = ramp.heightAt(p.x, p.z);
        opp = v.cornerStates[wheel + 1].s;
        who = low;
        break;
      }
    }
    return { lift, opp, who, v };
  };
  {
    const f = rampLift(0);
    const r = rampLift(2);
    const names = ['FL', 'FR', 'RL', 'RR'];
    check('J12 front ramp lift 300–420 mm before any tyre < 5 % static load',
      f.lift >= 0.3 && f.lift <= 0.42, `${(f.lift * 1000).toFixed(0)} mm (first unloaded ${names[f.who] ?? 'none'})`);
    check('J12 rear ramp lift 380–500 mm before any tyre < 5 % static load',
      r.lift >= 0.38 && r.lift <= 0.5, `${(r.lift * 1000).toFixed(0)} mm (first unloaded ${names[r.who] ?? 'none'})`);
    check('J12 the opposite same-axle wheel droops vs the body', f.opp < -0.02 && r.opp < -0.02,
      `FR s ${(f.opp * 1000).toFixed(0)} mm, RR s ${(r.opp * 1000).toFixed(0)} mm`);

    // Visual sync (T10, design §9.5): at the J12 full-articulation poses the
    // posed axle's hub stations (±track/2 on its local axis) stay on the wheel
    // pivots ± 5 mm; render only (the physics state is just read).
    let endErr = 0, maxRoll = 0, upError = 0, axlesBuilt = true;
    const tip = new THREE.Vector3();
    const axleUp = new THREE.Vector3();
    const wheelUp = new THREE.Vector3();
    for (const pose of [f.v, r.v]) {
      const car = new CarVisual('jimny');
      car.update(pose, 0, 1);
      for (const a of [0, 1] as const) {
        const g = car.axleVisuals[a];
        if (!g) { axlesBuilt = false; continue; }
        g.updateMatrix();
        maxRoll = Math.max(maxRoll, Math.abs(g.rotation.z));
        axleUp.set(0, 1, 0).applyQuaternion(g.quaternion);
        for (const k of [0, 1] as const) {
          const w = car.wheels[2 * a + k].pivot;
          tip.set(k === 0 ? -JM.track / 2 : JM.track / 2, 0, 0).applyMatrix4(g.matrix);
          endErr = Math.max(endErr, tip.distanceTo(w.position));
          wheelUp.set(0, 1, 0).applyQuaternion(w.quaternion);
          upError = Math.max(upError, wheelUp.distanceTo(axleUp));
        }
      }
    }
    check('Jimny visual sync: rigid axle tubes meet the hubs within 5 mm in the J12 pose',
      axlesBuilt && endErr <= 0.005,
      `max error ${(endErr * 1000).toFixed(3)} mm at axle roll up to ${(maxRoll * 180 / Math.PI).toFixed(1)}°`);
    check('J12 visual camber: all wheel up vectors follow their rolled axles (R27a, R52)',
      axlesBuilt && maxRoll > 0.05 && upError < 1e-6,
      `max direction error ${upError.toExponential(2)} at up to ${(maxRoll * 180 / Math.PI).toFixed(1)}° axle roll`);
    const noAxles = (['sport', 'offroad', 'kwid'] as const).every((id) => {
      const cv = new CarVisual(id);
      return cv.axleVisuals[0] === null && cv.axleVisuals[1] === null;
    });
    check('Tesla, 4x4 and Kwid build no axle visuals (D10 gating)', noAxles);
  }

  // J13 (R24, R29): settled housing clearance (and at ≈ 4° roll); approach,
  // breakover and departure lines from the settled contact patches.
  {
    const v = jimnyOn(FLAT_TERRAIN);
    run(v, 3, NO_INPUT);
    const h = new THREE.Vector3();
    const clr0 = [housingY(v, 0, h).y, housingY(v, 1, h).y];
    check('J13 settled housing clearance 210 ± 5 mm front and rear',
      clr0.every((y) => Math.abs(y - 0.21) <= 0.005), clr0.map((y) => `${(y * 1000).toFixed(1)} mm`).join(' / '));
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(v.quaternion);
    fwd.y = 0;
    fwd.normalize();
    const patch = (i: number): THREE.Vector3 =>
      new THREE.Vector3(v.corners[i].x, v.corners[i].yStatic + v.cornerStates[i].s, v.corners[i].z)
        .applyQuaternion(v.quaternion).add(v.position);
    const pF = patch(0);
    const pR = patch(2);
    let approach = Infinity, departure = Infinity, breakover = Infinity;
    for (const c of v.chassisContacts) {
      const p = c.clone().applyQuaternion(v.quaternion).add(v.position);
      const dF = p.clone().sub(pF).dot(fwd);
      const dR = p.clone().sub(pR).dot(fwd);
      if (dF > 0) approach = Math.min(approach, Math.atan2(p.y, dF) * DEG);
      else if (dR < 0) departure = Math.min(departure, Math.atan2(p.y, -dR) * DEG);
      else breakover = Math.min(breakover, (Math.atan2(p.y, -dF) + Math.atan2(p.y, dR)) * DEG);
    }
    check('J13 approach / breakover / departure 37 / 28 / 49 ± 1.5°',
      Math.abs(approach - 37) <= 1.5 && Math.abs(breakover - 28) <= 1.5 && Math.abs(departure - 49) <= 1.5,
      `${approach.toFixed(1)}° / ${breakover.toFixed(1)}° / ${departure.toFixed(1)}°`);
    // Roll: tighten the circle until the body rolls ≈ 4°.
    let at4 = [NaN, NaN];
    let rollSeen = 0;
    circle('jimny', 20, (t) => Math.min(13, 6 + 0.35 * t), 22, (veh) => {
      rollSeen = Math.max(rollSeen, Math.abs(veh.telemetry.roll));
      if (Math.abs(veh.telemetry.roll) >= 4) {
        at4 = [housingY(veh, 0, h).y, housingY(veh, 1, h).y];
        return true;
      }
    });
    check('J13 housing clearance unchanged ± 5 mm at 4° roll',
      at4.every((y, k) => Math.abs(y - clr0[k]) <= 0.005),
      `${at4.map((y) => `${(y * 1000).toFixed(1)} mm`).join(' / ')} (max roll seen ${rollSeen.toFixed(2)}°)`);
  }

  // J14 (R32, R33): ride frequencies with the coil on the axle; roll gradient vs the Kwid.
  {
    const params = new ParamStore();
    params.applyPreset(JM.preset);
    const v = jimnyOn(FLAT_TERRAIN);
    const kin = JM.suspension.kinematics;
    const f = rideMetrics(params.get('fSpring') * 1000, params.get('fBump'), params.get('fRebound'), kin.front, v.sprungMassFront);
    const r = rideMetrics(params.get('rSpring') * 1000, params.get('rBump'), params.get('rRebound'), kin.rear, v.sprungMassRear);
    check('J14 ride frequency front 1.1–1.5 Hz, rear 1.2–1.7 Hz',
      f.frequency >= 1.1 && f.frequency <= 1.5 && r.frequency >= 1.2 && r.frequency <= 1.7,
      `${f.frequency.toFixed(2)} / ${r.frequency.toFixed(2)} Hz; ζ bump ${f.zetaBump.toFixed(2)}/${r.zetaBump.toFixed(2)}, ` +
        `rebound ${f.zetaRebound.toFixed(2)}/${r.zetaRebound.toFixed(2)}`);
    let kr = 0, kg = 0, n = 0;
    circle('kwid', R, () => v04, 14, (veh, t) => {
      if (t > 9) { kr += Math.abs(veh.telemetry.roll); kg += (veh.telemetry.speed * Math.abs(veh.omega.y)) / 9.81; n++; }
    });
    const kGrad = kr / n / (kg / n);
    const jGrad = jimnyRoll04 / jimnyG04;
    check('J14 roll gradient at 0.4 g ≥ 1.2 × the Kwid’s', jGrad >= 1.2 * kGrad,
      `Jimny ${jGrad.toFixed(2)}°/g, Kwid ${kGrad.toFixed(2)}°/g (×${(jGrad / kGrad).toFixed(2)})`);
  }

  // J18 (R37): whoops plus rocks, 60 s at 60 km/h: finite, travel overshoot ≤ 1 mm.
  {
    const whoops: TerrainSampler = {
      heightAt: (x: number, z: number): number => (z > 8 ? 0.14 * (1 - Math.cos((2 * Math.PI * (z - 8)) / 6)) * 0.5 : 0) +
        0.04 * Math.sin(0.9 * x + 0.37 * z),
    };
    const field = new ObstacleField();
    for (let k = 0; k < 50; k++) {
      const z = 30 + k * 20;
      field.add({ x: k % 2 === 0 ? -0.7 : 0.7, z, radius: 0.22, top: whoops.heightAt(0, z) + 0.18 });
    }
    const v = jimnyOn(whoops, field);
    run(v, 1, NO_INPUT);
    v.velocity.set(0, 0, 60 / 3.6);
    for (const st of v.cornerStates) st.wheelOmega = 60 / 3.6 / JM.wheelRadius;
    let over = 0, finite = true, minClr = Infinity, maxS = 0;
    const fwdJ = new THREE.Vector3();
    const h = new THREE.Vector3();
    const steps = Math.round(60 / DT);
    for (let i = 0; i < steps; i++) {
      const err = 60 / 3.6 - v.telemetry.speed;
      fwdJ.set(0, 0, 1).applyQuaternion(v.quaternion);
      const steer = Math.max(-0.4, Math.min(0.4, 0.08 * v.position.x + 1.2 * Math.atan2(fwdJ.x, fwdJ.z)));
      v.step(DT, { throttle: Math.max(0, Math.min(1, 0.4 + 0.3 * err)), brake: 0, steer, handbrake: false });
      if (!isFiniteVehicle(v)) { finite = false; break; }
      for (let k = 0; k < 4; k++) {
        const st = v.cornerStates[k];
        const tr = v.corners[k].travel;
        over = Math.max(over, st.s - tr.bump, tr.droop - st.s);
        maxS = Math.max(maxS, Math.abs(st.s));
      }
      for (const a of [0, 1] as const) {
        housingY(v, a, h);
        minClr = Math.min(minClr, h.y - whoops.heightAt(h.x, h.z));
      }
    }
    check('J18 rough terrain 60 s at 60 km/h: finite, no NaN reset, travel overshoot ≤ 1 mm, > 900 m driven',
      finite && v.resetCount === 0 && over <= 0.001 && v.position.z > 900,
      `overshoot ${(Math.max(0, over) * 1000).toFixed(3)} mm, max |s| ${(maxS * 1000).toFixed(0)} mm, ` +
        `${v.position.z.toFixed(0)} m driven, min housing clearance ${(minClr * 1000).toFixed(0)} mm`);
  }

  // J18 also runs the actual Baja centerline and height geometry continuously.
  {
    const def = LEGACY_ROADS.baja;
    const line = trackCenterline(def);
    const terrain = new Terrain(new ParamStore());
    const v = jimnyOn({
      heightAt: (x, z) => terrain.heightAt(x, z),
      // The shared surface lookup scans all four playground roads; crossing
      // another track must not give this Baja run asphalt grip.
      surfaceKindAt: () => 'dirt',
      surfaceMuAt: () => SURFACE_MU.dirt,
    });
    const spawn = trackSpawn(def);
    v.setSpawn(spawn.x, spawn.z, spawn.yaw);
    run(v, 1, NO_INPUT);
    const target = 60 / 3.6;
    v.velocity.set(Math.sin(spawn.yaw) * target, 0, Math.cos(spawn.yaw) * target);
    for (const st of v.cornerStates) st.wheelOmega = target / JM.wheelRadius;
    const fwd = new THREE.Vector3();
    let station = 0, over = 0, whoopsAtSpeed = 0, maxError = 0;
    const steps = Math.round(60 / DT);
    let i = 0;
    for (; i < steps; i++) {
      const { x, z } = v.position;
      const dist = (k: number) => {
        const p = line[k % line.length];
        return Math.hypot(p.x - x, p.z - z);
      };
      while (dist(station + 1) < dist(station)) station++;
      maxError = Math.max(maxError, dist(station));
      const goal = line[(station + 11) % line.length];
      fwd.set(0, 0, 1).applyQuaternion(v.quaternion);
      const dx = goal.x - x, dz = goal.z - z;
      const steer = THREE.MathUtils.clamp(1.8 * Math.atan2(fwd.x * dz - fwd.z * dx, fwd.x * dx + fwd.z * dz), -1, 1);
      const a = line[(station + 2) % line.length];
      const b = line[(station + 10) % line.length];
      const c = line[(station + 18) % line.length];
      const turn = Math.abs(Math.atan2((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x),
        (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)));
      // Hold 60 km/h on the whoops straight, but slow for the dirt bends.
      const bendTarget = Math.min(target, Math.sqrt(4 * b.distanceTo(a) / Math.max(turn, 0.01)));
      const pedal = 0.14 + 0.6 * (bendTarget - v.telemetry.speed);
      v.step(DT, { ...NO_INPUT, steer, throttle: Math.max(0, Math.min(1, pedal)), brake: Math.max(0, Math.min(1, -pedal)) });
      if (!isFiniteVehicle(v)) break;
      if (Math.abs(x) < 40 && Math.abs(z - WHOOPS_CENTER_Z) < WHOOPS_HALF_WIDTH
        && Math.abs(v.telemetry.speedKph - 60) <= 3) whoopsAtSpeed++;
      for (let k = 0; k < 4; k++) {
        const { s } = v.cornerStates[k];
        const { bump, droop } = v.corners[k].travel;
        over = Math.max(over, s - bump, droop - s);
      }
    }
    check('J18 Baja 60 s, whoops at 60 km/h: finite, no reset, travel overshoot ≤ 1 mm (R37)',
      i === steps && v.resetCount === 0 && over <= 0.001
        && station >= line.length && maxError <= def.width / 2 && whoopsAtSpeed * DT >= 7,
      `${(station / line.length).toFixed(2)} laps, max error ${maxError.toFixed(1)} m, ` +
        `${(whoopsAtSpeed * DT).toFixed(1)} s in whoops at 57–63 km/h, ${(over * 1000).toFixed(3)} mm overshoot`);
  }

  // Exercise the real shell chain with the GLB loader reporting failure.
  {
    const visual = JM.visual;
    if (visual.bodyBuilder !== 'boxy') throw new Error('Jimny fallback data missing');
    const original = REGISTRY.loadJimnyShell;
    let attempts = 0;
    Object.assign(REGISTRY, { loadJimnyShell: async () => { attempts++; return null; } });
    try {
      const car = await CarVisual.create('jimny');
      const roof = car.group.getObjectByName('JimnyFallbackRoof');
      const box = roof ? new THREE.Box3().setFromObject(roof, true) : new THREE.Box3();
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const { width, thickness, length, centerZ } = visual.fallback.roofPanel;
      check('Jimny fallback roof bounds match CarSpec after GLB failure (R55/R62)',
        attempts === 1 && roof !== undefined
          && size.distanceTo(new THREE.Vector3(width, thickness, length)) < 1e-6
          && center.distanceTo(new THREE.Vector3(0, visual.fallback.roofSkinHeight - JM.comHeight, centerZ)) < 1e-6,
        `${size.toArray().map((m) => m.toFixed(3)).join(' × ')} m`);
    } finally {
      Object.assign(REGISTRY, { loadJimnyShell: original });
    }
  }

  // Visual sync (the scenario above, on the Jimny): wheels follow the axle travel.
  {
    const v = jimnyOn(FLAT_TERRAIN);
    const car = new CarVisual('jimny');
    run(v, 2, { ...NO_INPUT, throttle: 0.8 });
    run(v, 1.5, (t) => ({ throttle: 0.5, brake: 0, steer: Math.sin(t * 2) * 0.5, handbrake: false }));
    car.update(v, 1 / 60);
    let ok = true;
    for (let i = 0; i < 4; i++) {
      const st = v.cornerStates[i];
      const expected = v.corners[i].yStatic + st.s + Math.min(st.tireDeflection, VISUAL_TIRE_DEFLECTION);
      if (Math.abs(car.wheels[i].pivot.position.y - expected) > 1e-6) ok = false;
      if (Math.abs(car.wheels[i].pivot.rotation.y - st.steer) > 1e-9) ok = false;
    }
    check('Jimny visual sync: wheels follow rigid axle travel', ok);
  }
}

// ---------------- E2-S8 T9: transfer case (J1 transfer, J6, J7, J8, J9 climb) ----------------
/** Analytic slope `y = grade·z` with one surface kind (test-only, design §14). */
function SlopeSampler(grade: number, kind: 'asphalt' | 'dirt' | 'grass'): TerrainSampler {
  const n = new THREE.Vector3(0, 1, -grade).normalize();
  return {
    heightAt: (_x: number, z: number): number => grade * z,
    normalAt: (_x: number, _z: number, out: THREE.Vector3): THREE.Vector3 => out.copy(n),
    surfaceKindAt: (): string => kind,
    surfaceMuAt: (): number => SURFACE_MU[kind],
  };
}
/** Flat asphalt with near-zero μ (`mu`) inside the given rectangles (test-only, design §14). */
function MuPatchSampler(patches: ReadonlyArray<{ x0: number; x1: number; z0: number; z1: number }>, mu = 0.02): TerrainSampler {
  const inPatch = (x: number, z: number): boolean => patches.some((p) => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1);
  return {
    heightAt: (): number => 0,
    surfaceKindAt: (): string => 'asphalt',
    surfaceMuAt: (x: number, z: number): number => (inPatch(x, z) ? mu : 1),
  };
}
console.log('\n▶ E2-S8 T9: transfer case (J1 transfer, J6, J7, J8, J9 climb)');
{
  const JM = CARS.jimny;
  const TR = JM.transfer!;
  const BOX = JM.gearbox;
  const RPM_PER_OMEGA = 60 / (2 * Math.PI);
  const jimnyOn = (terrain: TerrainSampler): Vehicle => {
    const params = new ParamStore();
    params.applyPreset(JM.preset);
    const v = new Vehicle(params, terrain, undefined, 'jimny');
    v.setSpawn(0, 0, 0);
    return v;
  };
  const meanOmega = (v: Vehicle, a: 0 | 1): number => (v.cornerStates[2 * a].wheelOmega + v.cornerStates[2 * a + 1].wheelOmega) / 2;

  // J1 transfer read-back (R12, R20): 36.23 / 42.18 through the running drivetrain.
  {
    const d = new Drivetrain(JM.engine, BOX, JM.wheelRadius);
    d.setTransfer(TR.low.ratio, TR.low.efficiency);
    const cfg = { frontTorqueShare: 0.5, powerScale: 1, reverse: false };
    const o = d.update(DT, 0, 0, cfg);
    d.holdGear = 0;
    const omega = 3000 / (36.23 * RPM_PER_OMEGA);
    d.updateInto(DT, 0.3, omega, cfg, o);
    const crawl = o.rpm / (omega * RPM_PER_OMEGA);
    cfg.reverse = true;
    const omegaR = 3000 / (42.18 * RPM_PER_OMEGA);
    d.updateInto(DT, 0.3, -omegaR, cfg, o);
    const revLow = o.rpm / (omegaR * RPM_PER_OMEGA);
    check('J1 transfer data: high 1.000, low 2.002 (R12)',
      TR.high.ratio === 1 && TR.low.ratio === 2.002 && TR.onTheFlyMaxSpeed === 100 / 3.6 && TR.lowShiftMaxSpeed === 1 / 3.6);
    check('J1 4L read-back: 1st 36.23:1 and reverse 42.18:1 (± 0.1 %, R20)',
      Math.abs(crawl / 36.23 - 1) <= 1e-3 && Math.abs(revLow / 42.18 - 1) <= 1e-3,
      `1st ${crawl.toFixed(3)}:1, reverse ${revLow.toFixed(3)}:1`);
    const v = jimnyOn(FLAT_TERRAIN);
    const fd2H = v.effectiveFinalDrive;
    v.requestTransfer(1);
    const fd4H = v.effectiveFinalDrive;
    v.requestTransfer(2);
    const fd4L = v.effectiveFinalDrive;
    check('J1 effective final drive 2H / 4H / 4L = 4.090 / 4.090 / 8.188',
      fd2H === BOX.finalDrive && fd4H === BOX.finalDrive && Math.abs(fd4L - BOX.finalDrive * 2.002) < 1e-12,
      `${fd2H} / ${fd4H} / ${fd4L.toFixed(4)}`);
  }

  // J6 (R8): reverse in 2H and 4L — ratio read-back and the cut on the change of direction.
  for (const mode of [0, 2] as const) {
    const v = jimnyOn(FLAT_TERRAIN);
    run(v, 2, NO_INPUT);
    check(`J6 ${mode === 0 ? '2H' : '4L'} engaged at rest`, v.requestTransfer(mode) === 'ok' && v.transferMode === mode);
    let minCut = 1;
    let ratio = NaN;
    for (let i = 0; i < Math.round(6 / DT); i++) {
      v.step(DT, { throttle: 0, brake: 1, steer: 0, handbrake: false });
      if (v.reversing) minCut = Math.min(minCut, v.telemetry.driveCut);
      const w = Math.abs(meanOmega(v, 1));
      if (v.telemetry.rpm > JM.engine.idleRpm + 200 && w > 0.5) ratio = v.telemetry.rpm / (w * RPM_PER_OMEGA);
    }
    const want = BOX.reverseRatio * BOX.finalDrive * (mode === 2 ? TR.low.ratio : 1);
    check(`J6 reverse ${mode === 0 ? '2H' : '4L'}: rpm ÷ wheel rpm = ${want.toFixed(2)} (± 0.1 %), driveCut dips`,
      v.reversing && Math.abs(ratio / want - 1) <= 1e-3 && minCut < 0.5,
      `${ratio.toFixed(3)}:1, min driveCut ${minCut.toFixed(2)}, ${v.telemetry.speedKph.toFixed(1)} km/h`);
  }

  // J7 (R13): split-μ in 4H — rear axle on μ 0.02, front on dry asphalt.
  {
    const probe = jimnyOn(FLAT_TERRAIN);
    const zb = (probe.corners[0].z + probe.corners[2].z) / 2;
    const terrain = MuPatchSampler([{ x0: -5, x1: 5, z0: -10, z1: zb }]);
    const go = (mode: 0 | 1): { dist: number; carrier: number; t: number } => {
      const v = jimnyOn(terrain);
      run(v, 1.5, NO_INPUT);
      v.requestTransfer(mode);
      const z0 = v.position.z;
      let carrier = 0;
      const steps = Math.round(4 / DT);
      let t = 0;
      for (let i = 0; i < steps; i++) {
        v.step(DT, { throttle: 0.5, brake: 0, steer: 0, handbrake: false });
        t = (i + 1) * DT;
        const wF = meanOmega(v, 0);
        const wR = meanOmega(v, 1);
        if (Math.abs(wR) * JM.wheelRadius > 0.3) carrier = Math.max(carrier, Math.abs(wF - wR) / Math.abs(wR));
        // Stop while the rear axle is still on the patch.
        if (v.corners[2].z + v.position.z - z0 > zb - 0.3 + 1e-9 && v.position.z - z0 > 1.2) break;
      }
      return { dist: v.position.z - z0, carrier, t };
    };
    const h4 = go(1);
    const h2 = go(0);
    check('J7 split-μ 4H: front/rear carrier speeds within 1 %, the car moves (R13)',
      h4.carrier <= 0.01 && h4.dist > 1, `Δω ${(h4.carrier * 100).toFixed(3)} %, ${h4.dist.toFixed(2)} m in ${h4.t.toFixed(2)} s`);
    check('J7 split-μ 2H: stuck (rear on the patch)', h2.dist < 0.3, `${h2.dist.toFixed(2)} m in ${h2.t.toFixed(2)} s`);
  }

  // J8 (R15–R19): transfer state machine.
  {
    const v = jimnyOn(FLAT_TERRAIN);
    const at = (kph: number): void => { v.velocity.set(0, 0, kph / 3.6); };
    const log: string[] = [];
    const expect = (want: string, got: string, mode: number): boolean => {
      log.push(got);
      return got === want && v.transferMode === mode;
    };
    let ok = v.transferMode === 0;
    at(0); ok = expect('ok', v.requestTransfer(1), 1) && ok;
    at(0); ok = expect('ok', v.requestTransfer(0), 0) && ok;
    at(90); ok = expect('ok', v.requestTransfer(1), 1) && ok;
    at(90); ok = expect('ok', v.requestTransfer(0), 0) && ok;
    at(110); ok = expect('refused-speed-4wd', v.requestTransfer(1), 0) && ok;
    at(5); ok = expect('refused-speed-low', v.requestTransfer(2), 0) && ok;
    at(0.9); ok = expect('ok', v.requestTransfer(2), 2) && ok;
    at(5); ok = expect('refused-speed-low', v.requestTransfer(1), 2) && ok;
    at(5); ok = expect('refused-speed-low', v.requestTransfer(0), 2) && ok;
    v.reset();
    const keep = v.transferMode === 2 && Math.abs(v.effectiveFinalDrive - BOX.finalDrive * 2.002) < 1e-12;
    v.setCar('jimny');
    const fresh = v.transferMode === 0 && v.effectiveFinalDrive === BOX.finalDrive;
    v.setCar('kwid');
    const none = v.requestTransfer(1) === 'unavailable' && v.transferMode === 0;
    check('J8 2H↔4H at 0/90 km/h, refused at 110; 4L only < 1 km/h; refusals keep the mode',
      ok, log.join(', '));
    check('J8 reset keeps the mode; car selection starts in 2H; cars without a transfer: unavailable',
      keep && fresh && none);
  }

  // J9 climb (R22): 40 % dirt slope from rest at full throttle, 20 m along the slope.
  {
    const grade = 0.4;
    const climb = (mode: 0 | 1 | 2): { along: number; t: number } => {
      const v = jimnyOn(SlopeSampler(grade, 'dirt'));
      v.requestTransfer(mode);
      const z0 = v.position.z;
      let t = 0;
      let along = 0;
      for (let i = 0; i < Math.round(40 / DT); i++) {
        v.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
        t = (i + 1) * DT;
        along = (v.position.z - z0) * Math.sqrt(1 + grade * grade);
        if (along >= 20) break;
      }
      return { along, t };
    };
    const c4L = climb(2);
    const c4H = climb(1);
    const c2H = climb(0);
    check('J9 40 % dirt: 4L climbs 20 m from rest (R22)', c4L.along >= 20,
      `4L ${c4L.along.toFixed(1)} m in ${c4L.t.toFixed(1)} s`);
    // 4H 1st from rest launches at idle torque (no clutch-slip launch model,
    // E2-S7), so reaching the top in 4H remains informational (D30).
    // D40 guards the measured post-LSD baseline, not the 20 m target.
    print(`  [MEAS] J9 40 % dirt, 4H from rest (informational, D30): ` +
      `${c4H.along.toFixed(1)} m after ${c4H.t.toFixed(1)} s`);
    check('J9 4H measurement regression floor: ≥ 9.0 m (D40; not the R22 climb target)', c4H.along >= 9);
    check('J9 40 % dirt: 2H fails (R22)', c2H.along < 20, `2H ${c2H.along.toFixed(1)} m after ${c2H.t.toFixed(1)} s`);
  }
}

// ---------------- E2-S8 T11: 4L idle governor (J9 crawl / brake stop / descent, J4 4L) ----------------
/** Downhill analytic slope along +z: `y = −grade·z` (test-only, design §14). */
function DescentSampler(grade: number, kind: 'asphalt' | 'dirt' | 'grass'): TerrainSampler {
  return SlopeSampler(-grade, kind);
}
console.log('\n▶ E2-S8 T11: 4L idle governor (J9 crawl / brake stop / descent, J4 4L)');
{
  const JM = CARS.jimny;
  const jimnyOn = (terrain: TerrainSampler, mode: 0 | 1 | 2): Vehicle => {
    const params = new ParamStore();
    params.applyPreset(JM.preset);
    const v = new Vehicle(params, terrain, undefined, 'jimny');
    v.setSpawn(0, 0, 0);
    // Engage at rest before settling (on a grade the car starts rolling).
    if (v.requestTransfer(mode) !== 'ok') throw new Error(`T11: transfer ${mode} refused at spawn`);
    run(v, 1.5, NO_INPUT);
    return v;
  };
  const drive = (v: Vehicle, secs: number, throttle: number, brake: number): void => {
    for (let i = 0; i < Math.round(secs / DT); i++) v.step(DT, { throttle, brake, steer: 0, handbrake: false });
  };
  const meanKph = (v: Vehicle, secs: number): number => {
    let sum = 0;
    const n = Math.round(secs / DT);
    for (let i = 0; i < n; i++) {
      v.step(DT, NO_INPUT);
      sum += v.telemetry.speedKph;
    }
    return sum / n;
  };

  // J9 crawl (R21): 4L 1st on flat ground, throttle blip, then no pedals.
  {
    const v = jimnyOn(FLAT_TERRAIN, 2);
    drive(v, 0.5, 0.3, 0);
    drive(v, 15, 0, 0);
    const crawl = meanKph(v, 5);
    check('J9 4L 1st idle crawl after a throttle blip, no pedals: 2.4–3.2 km/h (R21)',
      crawl >= 2.4 && crawl <= 3.2 && v.telemetry.gear === 1,
      `${crawl.toFixed(2)} km/h, gear ${v.telemetry.gear}, ${v.telemetry.rpm.toFixed(0)} rpm`);
    // Brake stop (below the reverse-selector threshold), then release.
    drive(v, 3, 0, 0.4);
    const z0 = v.position.z;
    const x0 = v.position.x;
    drive(v, 5, 0, 0);
    const moved = Math.hypot(v.position.z - z0, v.position.x - x0);
    check('J9 4L after a brake stop: stays still (< 0.05 m in 5 s, R21)', moved < 0.05 && !v.reversing,
      `${(moved * 1000).toFixed(1)} mm`);
    // Holding the brake at standstill still selects reverse (design §4.5).
    drive(v, 1, 0, 1);
    check('J9 4L: holding the brake at standstill still selects reverse', v.reversing);
  }
  // No creep in 2H / 4H after the same blip (governor only in 4L).
  for (const mode of [0, 1] as const) {
    const v = jimnyOn(FLAT_TERRAIN, mode);
    drive(v, 0.5, 0.3, 0);
    drive(v, 25, 0, 0);
    const kph = meanKph(v, 5);
    check(`J9 ${mode === 0 ? '2H' : '4H'}: no idle creep after a throttle blip (< 0.1 km/h)`, kph < 0.1,
      `${kph.toFixed(3)} km/h`);
  }
  // Reverse in 4L: select R with the brake at standstill, release, no creep.
  {
    const v = jimnyOn(FLAT_TERRAIN, 2);
    for (let i = 0; i < Math.round(2 / DT) && !v.reversing; i++) v.step(DT, { throttle: 0, brake: 1, steer: 0, handbrake: false });
    const z0 = v.position.z;
    drive(v, 5, 0, 0);
    const moved = Math.abs(v.position.z - z0);
    check('J9 4L reverse selected, pedals released: no idle creep (< 0.05 m in 5 s)', v.reversing && moved < 0.05,
      `${(moved * 1000).toFixed(1)} mm`);
  }

  // J9 descent (R21): 30 % dirt, 4L 1st, no pedals, HDC off (HDC lands in T13).
  {
    const v = jimnyOn(DescentSampler(0.3, 'dirt'), 2);
    let peak = 0;
    let gearMax = 0;
    for (let i = 0; i < Math.round(30 / DT); i++) {
      v.step(DT, NO_INPUT);
      if (i * DT > 2) peak = Math.max(peak, v.telemetry.speedKph);
      gearMax = Math.max(gearMax, v.telemetry.gear);
    }
    check('J9 30 % dirt descent in 4L 1st, no pedals: < 8 km/h (R21)', peak < 8 && gearMax === 1,
      `peak ${peak.toFixed(2)} km/h, ${v.telemetry.rpm.toFixed(0)} rpm, highest gear ${gearMax}`);
  }

  // J4 (R6) in 4L: P speed controller at 15 km/h on flat ground, ≤ 1 gear change after 10 s.
  {
    const v = jimnyOn(FLAT_TERRAIN, 2);
    const target = 15 / 3.6;
    let changes = 0;
    let prev = v.telemetry.gear;
    for (let i = 0; i < Math.round(70 / DT); i++) {
      const thr = Math.max(0, Math.min(1, 0.25 + 0.4 * (target - v.telemetry.speed)));
      v.step(DT, { throttle: thr, brake: 0, steer: 0, handbrake: false });
      if ((i + 1) * DT > 10 && v.telemetry.gear !== prev) changes++;
      prev = v.telemetry.gear;
    }
    check('J4 4L no hunting at 15 km/h: ≤ 1 gear change after 10 s', changes <= 1,
      `gear ${v.telemetry.gear}, ${changes} change(s), ${v.telemetry.speedKph.toFixed(1)} km/h`);
  }
}

// ---------------- E2-S8 T13: aids (J10, J17, J19–J23) ----------------
/**
 * Cross-axle "twist" (test-only, design §14): flat asphalt where the left and
 * right wheel tracks alternate μ `mu` / 1 in cells of `cell` metres along z,
 * out of phase. With `cell` = the wheelbase a diagonal pair always sits on μ
 * ≈ 0 (front and rear of one track straddle opposite cells).
 */
function TwistMuSampler(cell: number, mu = 0.02): TerrainSampler {
  return {
    heightAt: (): number => 0,
    surfaceKindAt: (): string => 'asphalt',
    surfaceMuAt: (x: number, z: number): number => {
      const odd = (Math.floor(z / cell) & 1) === 1;
      return (x > 0) !== odd ? mu : 1;
    },
  };
}
console.log('\n▶ E2-S8 T13: aids (J10, J17, J19–J23)');
{
  const JM = CARS.jimny;
  const deg = (r: number): string => `${((r * 180) / Math.PI).toFixed(1)}°`;
  const jimnyAt = (terrain: TerrainSampler, mode: 0 | 1 | 2, set: Record<string, number> = {}): Vehicle => {
    const params = new ParamStore();
    params.applyPreset(JM.preset);
    params.applyPreset(set);
    const v = new Vehicle(params, terrain, undefined, 'jimny');
    v.setSpawn(0, 0, 0);
    if (v.requestTransfer(mode) !== 'ok') throw new Error(`T13: transfer ${mode} refused at spawn`);
    run(v, 1.5, NO_INPUT);
    return v;
  };
  const tilt = (v: Vehicle): number => {
    const q = v.quaternion;
    return Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (q.x * q.x + q.z * q.z))));
  };
  const finite = (v: Vehicle): boolean =>
    Number.isFinite(v.position.x + v.position.y + v.position.z + v.velocity.x + v.velocity.y + v.velocity.z);
  const allLoaded = (v: Vehicle): boolean => v.cornerStates.every((c) => c.tireLoad > 0);
  /** Full throttle straight until `kph`, then the caller's manoeuvre. */
  const accelTo = (v: Vehicle, kph: number): void => {
    for (let i = 0; i < Math.round(40 / DT) && v.telemetry.speedKph < kph; i++) {
      v.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    }
  };

  // J10 (R41): cross-axle, 4L, partial throttle; TC on ≥ 3 m in 10 s, TC off < 0.3 m.
  {
    const cross = (tc: number, reverse = false): { dist: number; tcs: boolean } => {
      // Diagonal wheels at μ 0: truly lifted wheels (ADR D31).
      const v = jimnyAt(TwistMuSampler(JM.wheelbase, 0), 2, { aidTcs: tc });
      const z0 = v.position.z;
      let tcs = false;
      const pedals = { ...NO_INPUT, throttle: reverse ? 0 : 0.4, brake: reverse ? 0.4 : 0 };
      if (reverse) v.step(DT, { ...NO_INPUT, brake: 0.51 }); // Engage R from rest.
      for (let i = 0; i < Math.round(10 / DT); i++) {
        v.step(DT, pedals);
        if (v.telemetry.aidTcs === 0) tcs = true;
      }
      return { dist: v.position.z - z0, tcs };
    };
    const on = cross(1);
    const off = cross(0);
    check('J10 cross-axle 4L, TC on (brake LSD): ≥ 3 m in 10 s (R41)', on.dist >= 3 && on.tcs,
      `${on.dist.toFixed(2)} m, TC ${on.tcs ? 'active' : 'idle'}`);
    // Teeth (T13b, ADR D29): kinematic open differentials send the grip
    // wheels only what the lifted wheels react, so with TC off the car sits.
    check('J10 teeth: TC off with open differentials < 0.3 m in 10 s (R41)', Math.abs(off.dist) < 0.3,
      `${off.dist.toFixed(3)} m`);
    const revOn = cross(1, true);
    const revOff = cross(0, true);
    check('J10 reverse 4L: same-axle brake LSD restores cross-axle traction (R41)',
      revOn.dist <= -3 && revOn.tcs && Math.abs(revOff.dist) < 0.3 && !revOff.tcs,
      `TC on ${revOn.dist.toFixed(2)} m, off ${revOff.dist.toFixed(3)} m`);
    const probe = jimnyAt(FLAT_TERRAIN, 2);
    const aids = probe['aids']!;
    const sample = (peerSlip: number) => {
      for (let i = 0; i < 4; i++) aids.wheelBrake(i, DT, 0, i === 1 ? peerSlip : 0.4, 2, 0, 1000);
      aids.preDrive(DT, probe['params'].values, 0, 2, 300, 0, 2, 0, 0, 0, 1, 0.5, 0.4, 0);
      return aids['tcsBrake'][0];
    };
    const equal = sample(0.4);
    const unequal = sample(0);
    check('J10 brake LSD ignores equal slip and brakes the faster wheel (R41)', equal === 0 && unequal > 0,
      `equal ${equal.toFixed(0)} N·m, unequal ${unequal.toFixed(0)} N·m`);
  }

  // J17 (R36): rollover guard with ESP on (skidpad, turning circle, sine with dwell).
  const swd = (mode: 0 | 1 | 2, esp: number, kph: number) => {
    const v = jimnyAt(FLAT_TERRAIN, mode, { aidEsp: esp });
    accelTo(v, kph);
    const A = 0.8, f = 0.7, w = 2 * Math.PI * f, t0 = 0.5, t34 = 0.75 / f, dwell = 0.5;
    const tEnd = t0 + 1 / f + dwell;
    let peakBeta = 0, maxTilt = 0, espActive = false, suspended = true;
    for (let i = 0; i < Math.round((tEnd + 2) / DT); i++) {
      const tt = i * DT - t0;
      let steer = 0;
      if (tt > 0 && tt < t34) steer = A * Math.sin(w * tt);
      else if (tt >= t34 && tt < t34 + dwell) steer = -A;
      else if (tt >= t34 + dwell && tt < 1 / f + dwell) steer = A * Math.sin(w * (tt - dwell));
      v.step(DT, { throttle: 0, brake: 0, steer, handbrake: false });
      const q = v.quaternion;
      const fx = 2 * (q.x * q.z + q.w * q.y);
      const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
      const sp = Math.hypot(v.velocity.x, v.velocity.z);
      if (sp > 0.5) peakBeta = Math.max(peakBeta, Math.acos(Math.max(-1, Math.min(1, (v.velocity.x * fx + v.velocity.z * fz) / sp))));
      maxTilt = Math.max(maxTilt, tilt(v));
      if (v.telemetry.aidEsp === 0) espActive = true;
      if (!v.telemetry.espSuspended) suspended = false;
    }
    run(v, 3, { throttle: 0, brake: 0.4, steer: 0, handbrake: false });
    return { peakBeta, maxTilt, espActive, suspended, loaded: allLoaded(v), finite: finite(v) };
  };
  {
    // Skidpad: 30 m radius, speed ramped 0.05 m/s² until it runs 6 m wide.
    const skid = (mode: 0 | 1, esp: number): { maxTilt: number; loaded: boolean; finite: boolean; best: number } => {
      const v = jimnyAt(FLAT_TERRAIN, mode, { aidEsp: esp });
      const R = 30;
      const lock = (JM.preset.steerLock * Math.PI) / 180;
      const ff = Math.atan(JM.wheelbase / R) / lock;
      v.position.x = 0;
      let integ = 0, maxTilt = 0, best = 0;
      const cx = v.position.x - R;
      for (let i = 0; i < Math.round(200 / DT); i++) {
        const dx = v.position.x - cx;
        const dz = v.position.z;
        const r = Math.hypot(dx, dz);
        const err = r - R;
        const vr = (v.velocity.x * dx + v.velocity.z * dz) / r;
        integ = Math.max(-2, Math.min(2, integ + err * DT * 0.05));
        const steer = Math.max(-1, Math.min(1, ff + 0.04 * err + 0.08 * vr + integ));
        const thr = Math.max(0, Math.min(1, 0.3 + 0.6 * (5 + 0.05 * i * DT - v.telemetry.speed)));
        v.step(DT, { throttle: thr, brake: 0, steer, handbrake: false });
        maxTilt = Math.max(maxTilt, tilt(v));
        best = Math.max(best, (v.telemetry.speed * Math.abs(v.omega.y)) / 9.81);
        if (err > 6 || !finite(v)) break;
      }
      run(v, 3, { throttle: 0, brake: 0.4, steer: 0, handbrake: false });
      return { maxTilt, loaded: allLoaded(v), finite: finite(v), best };
    };
    const turn = (mode: 0 | 1): { maxTilt: number; loaded: boolean } => {
      const v = jimnyAt(FLAT_TERRAIN, mode);
      let maxTilt = 0;
      for (let i = 0; i < Math.round(20 / DT); i++) {
        const thr = Math.max(0, Math.min(1, 0.3 + 0.6 * (2 - v.telemetry.speed)));
        v.step(DT, { throttle: thr, brake: 0, steer: 1, handbrake: false });
        maxTilt = Math.max(maxTilt, tilt(v));
      }
      run(v, 3, { throttle: 0, brake: 0.4, steer: 0, handbrake: false });
      return { maxTilt, loaded: allLoaded(v) };
    };
    for (const mode of [0, 1] as const) {
      const sk = skid(mode, 1);
      const tc = turn(mode);
      const sw = swd(mode, 1, 80);
      check(`J17 ${mode === 0 ? '2H' : '4H'} ESP on: all three manoeuvres stay below 45° and recover four contacts (R36)`,
        [sk, tc, sw].every((r) => r.maxTilt < Math.PI / 4 && r.loaded),
        `skidpad max tilt ${deg(sk.maxTilt)} @ ≤ ${sk.best.toFixed(2)} g, turning circle ${deg(tc.maxTilt)}, ` +
          `sine with dwell ${deg(sw.maxTilt)}`);
    }
    const skOff = skid(0, 0);
    const swOff = swd(0, 0, 80);
    check('J17 ESP off: skidpad and sine with dwell stay finite', skOff.finite && swOff.finite,
      `skidpad max tilt ${deg(skOff.maxTilt)}, sine with dwell ${deg(swOff.maxTilt)}`);
  }

  // J19 (R38–R40): 100 → 0 km/h with ABS in 2H and 4H; ABS off locks the fronts.
  {
    const stop = (mode: 0 | 1, abs: number) => {
      const v = jimnyAt(FLAT_TERRAIN, mode, { aidAbs: abs });
      const v0 = 100 / 3.6;
      v.velocity.set(0, 0, v0);
      for (const st of v.cornerStates) st.wheelOmega = v0 / JM.wheelRadius;
      const z0 = v.position.z;
      let t = 0, run50 = 0, longest = 0, minFront = 0;
      while (t < 15) {
        v.step(DT, { throttle: 0, brake: 1, steer: 0, handbrake: false });
        t += DT;
        if (v.velocity.length() > 5 / 3.6) {
          let k = 0;
          for (const st of v.cornerStates) k = Math.max(k, Math.abs(st.kappa));
          run50 = k > 0.3 ? run50 + DT : 0;
          longest = Math.max(longest, run50);
          minFront = Math.min(minFront, v.cornerStates[0].kappa, v.cornerStates[1].kappa);
        }
        if (v.velocity.length() < 0.05 || v.reversing) break;
      }
      return { dist: v.position.z - z0, longest, minFront };
    };
    for (const mode of [0, 1] as const) {
      const on = stop(mode, 1);
      const name = mode === 0 ? '2H' : '4H';
      check(`J19 ${name} ABS 100–0 km/h: 38–48 m (R39)`, on.dist >= 38 && on.dist <= 48, `${on.dist.toFixed(2)} m`);
      check(`J19 ${name} ABS on: no 50 ms window with |κ| > 0.30 above 5 km/h (R40)`, on.longest < 0.05,
        `longest ${(on.longest * 1000).toFixed(0)} ms`);
      const off = stop(mode, 0);
      check(`J19 ${name} teeth: ABS off locks the fronts (κ < −0.9 for > 50 ms)`, off.minFront < -0.9 && off.longest > 0.05,
        `${off.dist.toFixed(2)} m, min front κ ${off.minFront.toFixed(3)}, longest ${(off.longest * 1000).toFixed(0)} ms`);
    }
  }

  // R40: steer while braking, using the Kwid K15 grass manoeuvre in every range.
  {
    const grass = { heightAt: () => 0, surfaceMuAt: () => SURFACE_MU.grass, surfaceKindAt: () => 'grass' };
    for (const mode of [0, 1, 2] as const) {
      const v = jimnyAt(grass, mode);
      const speed = 20;
      v.velocity.set(0, 0, speed);
      for (const st of v.cornerStates) st.wheelOmega = speed / JM.wheelRadius;
      let absActive = false, lockRun = 0, longestLock = 0, yawSum = 0, samples = 0;
      const input = { ...NO_INPUT, brake: 1 };
      for (let i = 0; i < Math.round(12 / DT); i++) {
        input.steer = i * DT < 0.5 ? 0 : 0.3;
        v.step(DT, input);
        if (v.telemetry.speedKph <= 5) break;
        if (v.telemetry.aidAbs === 0) absActive = true;
        lockRun = v.cornerStates.some((st) => Math.abs(st.kappa) > 0.3) ? lockRun + DT : 0;
        longestLock = Math.max(longestLock, lockRun);
        if (input.steer !== 0 && v.telemetry.speed > 5) { yawSum -= v.omega.y; samples++; }
      }
      const yaw = yawSum / samples;
      check(`J19 ${['2H', '4H', '4L'][mode]} ABS active on grass: no sustained lock and turns as commanded (R40)`,
        absActive && longestLock < 0.05 && yaw > 0.05,
        `mean commanded yaw ${yaw.toFixed(3)} rad/s, longest lock ${(longestLock * 1000).toFixed(0)} ms`);
    }
  }

  // J20 (R42): sine with dwell at 60 km/h — ESP in 2H and 4H; suspended in 4L.
  {
    for (const mode of [0, 1] as const) {
      const on = swd(mode, 1, 60);
      const off = swd(mode, 0, 60);
      check(`J20 ${mode === 0 ? '2H' : '4H'} 60 km/h sine with dwell: ESP on cuts peak |β| by ≥ 3° vs off (R42)`,
        on.peakBeta <= off.peakBeta - (3 * Math.PI) / 180 && on.espActive,
        `on ${deg(on.peakBeta)}, off ${deg(off.peakBeta)}, ESP ${on.espActive ? 'active' : 'idle'}`);
    }
    const normal = jimnyAt(FLAT_TERRAIN, 1);
    accelTo(normal, 60);
    const target = 60 / 3.6;
    const lock = JM.preset.steerLock * Math.PI / 180;
    const steer = (JM.wheelbase + JM.aids!.esp.understeerGradient * target * target)
      * 0.25 * 9.81 / (target * target * lock);
    let acted = false;
    for (let i = 0; i < Math.round(6 / DT); i++) {
      const throttle = THREE.MathUtils.clamp(0.15 + 0.5 * (target - normal.telemetry.speed), 0, 1);
      normal.step(DT, { ...NO_INPUT, throttle, steer: i * DT >= 0.5 ? steer : 0 });
      if (normal.telemetry.aidEsp === 0) acted = true;
    }
    const latG = normal.telemetry.speed * Math.abs(normal.omega.y) / 9.81;
    check('J20 4H ESP stays idle in a gentle asphalt corner (R42)',
      !acted && latG > 0.15 && latG < 0.35, `${latG.toFixed(2)} g`);
    // Calibration note (T15): with ESP suspended in 4L the 60 km/h sine with
    // dwell spins the car (peak |β| ≈ 60°: 61° at T13, 62° after T13b, 58°
    // after T15). R36 allows a loss of control in 4L as emergent physics; J20
    // asserts only that ESP never acts and the flag stays set.
    const low = swd(2, 1, 60);
    check('J20 4L: ESP never active and the "ESP OFF" flag set throughout (R42)', !low.espActive && low.suspended,
      `peak |β| ${deg(low.peakBeta)}, ESP ${low.espActive ? 'active' : 'idle'}`);
  }

  // J21 (R43): hill hold on 8 % (held 1.9 s, rolling at 2.3 s), none on 3 %, in 2H / 4H / 4L.
  for (const mode of [0, 1, 2] as const) {
    const hill = (grade: number) => {
      const params = new ParamStore();
      params.applyPreset(JM.preset);
      const v = new Vehicle(params, SlopeSampler(grade, 'asphalt'), undefined, 'jimny');
      v.setSpawn(0, 0, 0);
      v.requestTransfer(mode);
      run(v, 3, { throttle: 0, brake: 0.4, steer: 0, handbrake: false });
      const z0 = v.position.z;
      const disp: number[] = [];
      const held: boolean[] = [];
      let ever = false;
      const n = Math.round(4 / DT);
      for (let i = 1; i <= n; i++) {
        v.step(DT, NO_INPUT);
        disp.push(v.position.z - z0);
        held.push(v.telemetry.aidHsa === 0);
        if (v.telemetry.aidHsa === 0) ever = true;
      }
      const idx = (sec: number): number => Math.min(n, Math.max(1, Math.round(sec / DT))) - 1;
      return { at: (sec: number) => disp[idx(sec)], held: (sec: number) => held[idx(sec)], ever };
    };
    const name = ['2H', '4H', '4L'][mode];
    const on = hill(0.08);
    const flat3 = hill(0.03);
    const holdRate = (on.at(1.9) - on.at(1.2)) / 0.7;
    const rollRate = (on.at(3.0) - on.at(2.3)) / 0.7;
    check(`J21 ${name} 8 %: held 1.9 s, released and rolling back by 2.3 s; no hold on 3 % (R43)`,
      Math.abs(on.at(1.9)) < 0.015 && on.held(1.9) && !on.held(2.3) && rollRate < 0 &&
        Math.abs(rollRate) > 3 * Math.abs(holdRate) && !flat3.ever,
      `${(on.at(1.9) * 1000).toFixed(1)} mm at 1.9 s, roll-back ${(rollRate * 1000).toFixed(1)} mm/s ` +
        `(held creep ${(holdRate * 1000).toFixed(1)} mm/s), 3 % ${flat3.ever ? 'held' : 'no hold'}`);
  }

  // J22 (R44): 30 % dirt descent with HDC armed.
  {
    const descent = (mode: 0 | 1 | 2, opts: { v0?: number; pedal?: 'brake' | 'throttle'; abs?: 0 | 1 } = {}) => {
      const v = jimnyAt(DescentSampler(0.3, 'dirt'), mode, { aidHdc: 1, aidAbs: opts.abs ?? 1 });
      const overrideStep = Math.round(20 / DT);
      const aids = v['aids']!;
      if (opts.v0 !== undefined) {
        v.velocity.set(0, 0, opts.v0).applyQuaternion(v.quaternion);
        for (const st of v.cornerStates) st.wheelOmega = opts.v0 / JM.wheelRadius;
      }
      let sum = 0, n = 0, maxLockRun = 0, lockRun = 0, hdcSeen = false, overridden = false;
      let fastSteps = 0, fastActive = 0, peakSlip = 0;
      for (let i = 0; i < Math.round(30 / DT); i++) {
        const t = i * DT;
        const pedal = i === overrideStep - 1 ? 0.049 : i === overrideStep ? 0.05 : 0;
        const wasActive = v.telemetry.hdcActive === 0;
        // HDC decides using the speed at the start of the substep.
        const aboveCutoff = v.velocity.length() > 25 / 3.6;
        v.step(DT, {
          throttle: opts.pedal === 'throttle' ? pedal : 0,
          brake: opts.pedal === 'brake' ? pedal : 0,
          steer: 0,
          handbrake: false,
        });
        const active = v.telemetry.hdcActive === 0;
        if (active) hdcSeen = true;
        if (aboveCutoff) {
          fastSteps++;
          if (active) fastActive++;
        }
        if (i === overrideStep) overridden = wasActive && !active;
        let locked = false;
        for (let wheel = 0; wheel < 4; wheel++) {
          const st = v.cornerStates[wheel];
          if (active) peakSlip = Math.max(peakSlip, Math.abs(st.kappa), Math.abs(aids.slipPrev[wheel]));
          if (st.kappa < -0.9 && v.velocity.length() > 0.3) locked = true;
        }
        lockRun = locked ? lockRun + DT : 0;
        maxLockRun = Math.max(maxLockRun, lockRun);
        if (t > 15 && t < 20) { sum += v.telemetry.speedKph; n++; }
      }
      return { kph: sum / n, maxLockRun, hdcSeen, overridden, fastSteps, fastActive, peakSlip };
    };
    const h4 = descent(1);
    const l4 = descent(2);
    check('J22 HDC 4H 30 % dirt descent settles at 7–13 km/h (R44)', h4.kph >= 7 && h4.kph <= 13,
      `${h4.kph.toFixed(2)} km/h (15–20 s mean)`);
    check('J22 HDC 4L 30 % dirt descent settles at 3–7 km/h (R44)', l4.kph >= 3 && l4.kph <= 7,
      `${l4.kph.toFixed(2)} km/h (15–20 s mean)`);
    check('J22 HDC engages in 4H and 4L with no wheel lock (> 50 ms at κ < −0.9)',
      h4.hdcSeen && l4.hdcSeen && h4.maxLockRun < 0.05 && l4.maxLockRun < 0.05,
      `longest lock 4H ${(h4.maxLockRun * 1000).toFixed(0)} ms, 4L ${(l4.maxLockRun * 1000).toFixed(0)} ms`);
    const br = descent(2, { pedal: 'brake' });
    const th = descent(2, { pedal: 'throttle' });
    check('J22 4.9% pedal keeps HDC; 5% brake or throttle cancels within one substep (R44)',
      br.overridden && th.overridden);
    // Start above the ABS floor and target to exercise the cap during initial braking.
    // Allow 0.02 for chassis speed changes and carrier coupling after brake integration.
    const slipLimit = JM.aids!.hdc!.slipCap + 0.02;
    for (const [mode, label, v0, lo, hi] of [[1, '4H', 5.8, 7, 13], [2, '4L', 4, 3, 7]] as const) {
      const off = descent(mode, { abs: 0, v0 });
      check(`J22 ${label} ABS off: HDC holds speed and caps |κ| (R44)`,
        off.hdcSeen && off.kph >= lo && off.kph <= hi && off.peakSlip <= slipLimit,
        `${off.kph.toFixed(2)} km/h (15–20 s mean), peak |κ| ${off.peakSlip.toFixed(3)} (limit ${slipLimit.toFixed(3)})`);
    }
    const probe = jimnyAt(FLAT_TERRAIN, 2, { aidAbs: 0 });
    const driverTorque = 100;
    const brakeTorque = probe['aids']!.wheelBrake(0, DT, driverTorque, -0.2, 3, 0, 1000, 200, 0);
    check('J22 ABS off: HDC cap leaves driver brake torque unmodulated (R44)', brakeTorque === driverTorque);
    const h2 = descent(0);
    check('J22 2H: HDC inactive even when armed (R44)', !h2.hdcSeen, `${h2.kph.toFixed(1)} km/h`);
    const fastH = descent(1, { v0: 30 / 3.6 });
    const fastL = descent(2, { v0: 30 / 3.6 });
    check('J22 above 25 km/h: HDC inactive on every substep in 4H and 4L (R44)',
      fastH.fastSteps > 0 && fastL.fastSteps > 0 && fastH.fastActive === 0 && fastL.fastActive === 0,
      `active substeps: 4H ${fastH.fastActive}/${fastH.fastSteps}, 4L ${fastL.fastActive}/${fastL.fastSteps}`);
  }

  // J23 (R45–R47): defaults and isolation.
  {
    const params = new ParamStore();
    params.applyPreset(JM.preset);
    const d = ['aidAbs', 'aidTcs', 'aidEsp', 'aidHdc'].map((k) => params.get(k));
    check('J23 Jimny defaults ABS / TC / ESP on, HDC off (R45)', d.join(',') === '1,1,1,0', d.join(','));
    check('J23 Tesla and 4x4 have no aids; the Kwid has no HDC and no transfer case (R47)',
      CARS.sport.aids === null && CARS.offroad.aids === null && CARS.kwid.aids !== null &&
        CARS.kwid.aids.hdc === null && CARS.kwid.transfer === null && CARS.sport.transfer === null &&
        CARS.offroad.transfer === null && JM.aids !== null && JM.aids.hdc !== null);
  }
}

// ---------------- E2-S8 T15: calibration bands (J4 flat/grade, J15, J16) ----------------
// Design §14 on the calibrated Jimny data, default preset (R71), 2H.
console.log('\n▶ E2-S8 T15: calibration (J4, J15, J16)');
{
  const JM = CARS.jimny;
  const onTerrain = (car: CarId, terrain: TerrainSampler, set: Record<string, number> = {}): Vehicle => {
    const params = new ParamStore();
    params.applyPreset(CARS[car].preset);
    params.applyPreset(set);
    const v = new Vehicle(params, terrain, undefined, car);
    v.setSpawn(0, 0, 0);
    return v;
  };
  const launch = (v: Vehicle, car: CarId, mps: number): void => {
    v.velocity.set(0, 0, mps);
    for (const st of v.cornerStates) st.wheelOmega = mps / CARS[car].wheelRadius;
  };

  // R6: full-throttle high-range upshifts, with the center locked on flat asphalt.
  {
    const v = onTerrain('jimny', FLAT_TERRAIN);
    const engaged = v.requestTransfer(1) === 'ok';
    const gears = [v.telemetry.gear];
    let peakRpm = 0;
    for (let i = 0; i < Math.round(30 / DT) && v.telemetry.speedKph < 100; i++) {
      v.step(DT, { ...NO_INPUT, throttle: 1 });
      if (v.telemetry.gear !== gears[gears.length - 1]) gears.push(v.telemetry.gear);
      peakRpm = Math.max(peakRpm, v.telemetry.rpm);
    }
    check('4H full throttle: reaches 100 km/h through 1→2→3 without downshift or limiter (R6)',
      engaged && v.transferMode === 1 && v.telemetry.speedKph >= 100 && gears.join(',') === '1,2,3'
        && peakRpm < JM.engine.limiterRpm, `${gears.join('→')}, peak ${peakRpm.toFixed(0)} rpm`);
  }

  // J4 (R6): no hunting with the K5 P speed controller, 70 s, counted after
  // 10 s, on flat ground and on a steady 8 % asphalt grade.
  for (const grade of [0, 0.08]) {
    const res: string[] = [];
    let worst = 0;
    for (const kph of [30, 60, 90]) {
      const v = onTerrain('jimny', grade === 0 ? FLAT_TERRAIN : SlopeSampler(grade, 'asphalt'));
      const target = kph / 3.6;
      launch(v, 'jimny', target);
      let changes = 0;
      let prev = v.telemetry.gear;
      for (let i = 0; i < Math.round(70 / DT); i++) {
        const thr = Math.max(0, Math.min(1, 0.25 + 0.4 * (target - v.telemetry.speed)));
        v.step(DT, { throttle: thr, brake: 0, steer: 0, handbrake: false });
        if ((i + 1) * DT > 10 && v.telemetry.gear !== prev) changes++;
        prev = v.telemetry.gear;
      }
      worst = Math.max(worst, changes);
      res.push(`${kph}: gear ${v.telemetry.gear}, ${changes} change(s), ${v.telemetry.speedKph.toFixed(1)} km/h`);
    }
    check(`J4 no hunting at 30/60/90 km/h on ${grade === 0 ? 'flat ground' : 'an 8 % grade'}: ≤ 1 gear change after 10 s (R6)`,
      worst <= 1, res.join('; '));
  }

  // J15 (R33): turning circle at 2 m/s, full lock, kerb-to-kerb (K11 method:
  // outer edge of the outer front tyre, 195 mm section).
  for (const holdSpeed of [false, true]) {
    const params = new ParamStore();
    params.applyPreset(JM.preset);
    const v = new Vehicle(params, FLAT_TERRAIN, undefined, 'jimny');
    v.setSpawn(0, 0, 0);
    launch(v, 'jimny', 2);
    const half = 0.195 / 2;
    const pts: Array<[number, number]> = [];
    const e = new THREE.Vector3();
    let trim = 0.15, maxSpeedError = 0, speedSum = 0;
    for (let i = 0; i < Math.round(24 / DT); i++) {
      const error = 2 - v.telemetry.speed;
      if (holdSpeed) trim = THREE.MathUtils.clamp(trim + error * DT * 0.5, 0, 1);
      const thr = THREE.MathUtils.clamp(trim + 0.5 * error, 0, 1);
      v.step(DT, { throttle: thr, brake: 0, steer: 1, handbrake: false });
      if (i * DT > 8) maxSpeedError = Math.max(maxSpeedError, Math.abs(v.telemetry.speed - 2));
      if (i * DT > 8 && i % 15 === 0) {
        speedSum += v.telemetry.speed;
        const c = v.corners[1];
        const st = v.cornerStates[1];
        e.set(c.x + half * Math.cos(st.steer), c.yStatic + st.s, c.z - half * Math.sin(st.steer))
          .applyQuaternion(v.quaternion).add(v.position);
        pts.push([e.x, e.z]);
      }
    }
    let dMax = 0;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) dMax = Math.max(dMax, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]));
    }
    const detail = `${dMax.toFixed(2)} m at ${v.telemetry.speed.toFixed(2)} m/s, steerLock ${params.get('steerLock')}°`;
    if (holdSpeed) {
      const meanSpeed = speedSum / pts.length;
      check('J15 turning circle at 2.00 m/s: 10.0 ± 0.5 m kerb-to-kerb (R33)',
        Math.abs(dMax - 10) <= 0.5 && Math.abs(meanSpeed - 2) < 0.005 && maxSpeedError < 0.01,
        `${dMax.toFixed(2)} m at ${meanSpeed.toFixed(2)} m/s mean, max speed error ${maxSpeedError.toFixed(4)} m/s`);
    } else {
      check('J15 turning circle (kerb-to-kerb) 10.0 ± 0.5 m (R33)', Math.abs(dMax - 10) <= 0.5, detail);
    }
  }

  // J16 (R34, R35): lateral grip.
  {
    const flatOf = (kind: 'asphalt' | 'dirt' | 'grass'): TerrainSampler => ({
      heightAt: (): number => 0,
      surfaceKindAt: (): string => kind,
      surfaceMuAt: (): number => SURFACE_MU[kind],
    });
    const win = Math.round(0.5 / DT);
    // Asphalt skidpad, K12 method: 30 m radius, speed ramped 0.05 m/s² from
    // 5 m/s, max 0.5 s mean of v·r until the car runs 6 m wide.
    const skidpad = (): { best: number; v: number } => {
      const v = onTerrain('jimny', flatOf('asphalt'));
      run(v, 2, NO_INPUT);
      v.position.x = 0;
      v.position.z = 0;
      launch(v, 'jimny', 5);
      const R = 30;
      const ff = Math.atan(JM.wheelbase / R) / ((JM.preset.steerLock * Math.PI) / 180);
      const buf: number[] = [];
      let integ = 0, sum = 0, best = 0, bestV = 0;
      for (let i = 0; i < Math.round(250 / DT); i++) {
        const dx = v.position.x + R;
        const dz = v.position.z;
        const r = Math.hypot(dx, dz);
        const err = r - R;
        const vr = (v.velocity.x * dx + v.velocity.z * dz) / r;
        integ = Math.max(-2, Math.min(2, integ + err * DT * 0.05));
        const steer = Math.max(-1, Math.min(1, ff + 0.04 * err + 0.08 * vr + integ));
        const thr = Math.max(0, Math.min(1, 0.3 + 0.6 * (5 + 0.05 * i * DT - v.telemetry.speed)));
        v.step(DT, { throttle: thr, brake: 0, steer, handbrake: false });
        const a = (v.telemetry.speed * Math.abs(v.omega.y)) / 9.81;
        buf.push(a);
        sum += a;
        if (buf.length > win) sum -= buf.shift() as number;
        if (buf.length === win && sum / win > best) { best = sum / win; bestV = v.telemetry.speed; }
        if (err > 6) break;
      }
      return { best, v: bestV };
    };
    const sk = skidpad();
    check('J16 asphalt skidpad 0.65–0.80 g (R34; 30 m, K12 method)', sk.best >= 0.65 && sk.best <= 0.8,
      `${sk.best.toFixed(3)} g at ${sk.v.toFixed(2)} m/s`);

    // Surface ratios: constant-steer ramp (ISO 4138 style) on each surface.
    // The 30 m radius tracker does not hold its line on dirt or grass (its slow
    // integral mode diverges at low cornering stiffness), so the ratio uses a
    // fixed steer for a 30 m circle and a 0.08 m/s² speed ramp from 4 m/s; the
    // limit is the max 0.5 s mean of v·r, stopping at 15° of body slip.
    const constSteer = (car: CarId, kind: 'asphalt' | 'dirt' | 'grass'): number => {
      const v = onTerrain(car, flatOf(kind));
      run(v, 2, NO_INPUT);
      launch(v, car, 4);
      const steer = Math.atan(CARS[car].wheelbase / 30) / ((CARS[car].preset.steerLock * Math.PI) / 180);
      const buf: number[] = [];
      let sum = 0, best = 0;
      for (let i = 0; i < Math.round(250 / DT); i++) {
        const thr = Math.max(0, Math.min(1, 0.3 + 0.6 * (4 + 0.08 * i * DT - v.telemetry.speed)));
        v.step(DT, { throttle: thr, brake: 0, steer, handbrake: false });
        const q = v.quaternion;
        const fx = 2 * (q.x * q.z + q.w * q.y);
        const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
        const sp = Math.hypot(v.velocity.x, v.velocity.z);
        if (Math.acos(Math.max(-1, Math.min(1, (v.velocity.x * fx + v.velocity.z * fz) / sp))) > 0.26) break;
        const a = (v.telemetry.speed * Math.abs(v.omega.y)) / 9.81;
        buf.push(a);
        sum += a;
        if (buf.length > win) sum -= buf.shift() as number;
        if (buf.length === win) best = Math.max(best, sum / win);
        if (v.telemetry.speed > 30) break;
      }
      return best;
    };
    const g: Record<string, number> = {};
    for (const car of ['jimny', 'kwid'] as const) {
      for (const kind of ['asphalt', 'dirt', 'grass'] as const) g[`${car}.${kind}`] = constSteer(car, kind);
    }
    for (const kind of ['dirt', 'grass'] as const) {
      const j = g[`jimny.${kind}`] / g['jimny.asphalt'];
      const k = g[`kwid.${kind}`] / g['kwid.asphalt'];
      check(`J16 ${kind} grip ratio ≥ 1.10 × the Kwid’s (R34, constant steer)`, j >= 1.1 * k,
        `Jimny ${g[`jimny.${kind}`].toFixed(3)}/${g['jimny.asphalt'].toFixed(3)} g = ${j.toFixed(3)}, ` +
          `Kwid ${g[`kwid.${kind}`].toFixed(3)}/${g['kwid.asphalt'].toFixed(3)} g = ${k.toFixed(3)} (×${(j / k).toFixed(3)})`);
    }

    // R35: the shared per-car balance run (Barranquilla straight, 12 m/s,
    // steer 0.25), the same pass condition as the balance scenario and K13.
    const params = new ParamStore();
    const { meanDiff, peakBeta } = balanceRun(params, new Terrain(params), 'jimny');
    check('J16 balance run: understeer (aF − aR > 0.15°) and stable (β < 0.17 rad) (R35)',
      meanDiff > 0.15 && peakBeta < 0.17, `Δ=${meanDiff.toFixed(3)}°, β=${((peakBeta * 180) / Math.PI).toFixed(1)}°`);
  }
}

// ---------------- E2-S8 T16: Jimny determinism and physics budgets (J24–J27) ----------------
console.log('\n▶ E2-S8 T16: Jimny determinism, allocations and substep cost');
{
  const gauntletHashes = (): string[] => {
    const hashes: string[] = [];
    runJimnyGauntlet(makeJimnyVehicle(), newJimnyCoverage(), (v) => hashes.push(stateHash(v)));
    return hashes;
  };
  const a = gauntletHashes();
  const b = gauntletHashes();
  check('J24 Jimny gauntlet twice: 30 per-second state hashes identical',
    a.length === 30 && a.length === b.length && a.every((hash, i) => hash === b[i]),
    `final ${a.at(-1)} / ${b.at(-1)}`);
  print(`  [INFO] J24 hashes: ${a.join(' ')}`);
  const distinct = new Set(a).size;
  check('J24 teeth: hashes vary along the run', distinct > 20, `${distinct}/30 distinct`);
}
runJimnyWorkload(check);

// J26 is enforced by the unmodified legacy, Kwid and D8 goldens above, and
// the exact comparison of all K-series output below. No fixtures re-captured.
{
  const benchmarkVehicle = (id: 'jimny' | 'kwid'): Vehicle => {
    const params = new ParamStore();
    params.applyPreset(CARS[id].preset);
    return new Vehicle(params, FLAT_TERRAIN, undefined, id);
  };
  const jimny = benchmarkVehicle('jimny');
  const kwid = benchmarkVehicle('kwid');
  const input = { ...NO_INPUT };
  const steps = 9000;
  const sample = (v: Vehicle): number => {
    v.setSpawn(0, 0);
    if (v.transfer !== null) v.requestTransfer(1); // include centre-lock cost
    const start = performance.now();
    for (let i = 0; i < steps; i++) {
      input.throttle = i < 4500 ? 1 : i < 6900 ? 0.5 : 0;
      input.steer = i >= 4500 && i < 6900 ? 0.15 : 0;
      input.brake = i >= 6900 ? 0.8 : 0;
      v.step(DT, input);
    }
    return (performance.now() - start) * 1000 / steps;
  };
  for (let i = 0; i < 6; i++) { sample(jimny); sample(kwid); }
  const j: number[] = [];
  const k: number[] = [];
  for (let i = 0; i < 9; i++) {
    // Alternate order to balance time-dependent host load.
    if (i % 2 === 0) { j.push(sample(jimny)); k.push(sample(kwid)); }
    else { k.push(sample(kwid)); j.push(sample(jimny)); }
  }
  const jMedian = j.sort((a, b) => a - b)[4];
  const kMedian = k.sort((a, b) => a - b)[4];
  const ratio = jMedian / kMedian;
  check('J27 Jimny median substep cost ≤ 1.25× Kwid (9000 substeps per sample)', ratio <= 1.25,
    `Jimny ${jMedian.toFixed(3)} µs, Kwid ${kMedian.toFixed(3)} µs, ${ratio.toFixed(3)}× vs 1.25× budget`);
}

// Run the test-only method overrides after the heap and timing measurements.
console.log('\n▶ E2-S8 J7: shaft dynamometer');
{
  const jimnyOn = (): Vehicle => {
    const params = new ParamStore();
    params.applyPreset(CARS.jimny.preset);
    const v = new Vehicle(params, FLAT_TERRAIN, undefined, 'jimny');
    v.setSpawn(0, 0, 0);
    return v;
  };
  // J7 (R14): measure the torque demand with a virtual shaft dynamometer.
  // With the stock engine saturated in 4H, a throttle controller cannot
  // hold 2 m/s. Drive the shaft directly, downstream of the engine torque
  // cut. Keep the default brake aids, axle differentials, centre lock and
  // tyres; vehicle speed is measured, never imposed.
  {
    const hold = (mode: 0 | 1) => {
      const v = jimnyOn();
      run(v, 1, NO_INPUT);
      if (v.requestTransfer(mode) !== 'ok') throw new Error('J7: transfer mode refused at rest');
      v.setGearHold(0);
      let command = 0, integral = 0;
      const aids = v['aids']!;
      const preDrive = aids.preDrive.bind(aids);
      aids.preDrive = (...args) => {
        preDrive(...args);
        aids.torqueFactor = 1;
      };
      const dyno = v['drivetrain'];
      const update = dyno.updateInto.bind(dyno);
      dyno.updateInto = (dt, throttle, omega, cfg, out) => {
        update(dt, throttle, omega, cfg, out);
        out.driveTorque = command;
        out.engineBrakeTorque = 0;
      };
      let torque = 0, maxSpeedError = 0, n = 0;
      for (let i = 0; i < Math.round(45 / DT); i++) {
        const error = 2 - v.telemetry.speed;
        integral = Math.max(0, integral + 250 * error * DT);
        command = Math.max(0, 500 * error + integral);
        v.step(DT, { ...NO_INPUT, throttle: 1, steer: Math.min(1, Math.max(0, (i * DT - 5) / 5)) });
        if (i * DT > 35) {
          torque += command;
          maxSpeedError = Math.max(maxSpeedError, Math.abs(v.telemetry.speed - 2));
          n++;
        }
      }
      return { torque: torque / n, maxSpeedError };
    };
    const w4 = hold(1);
    const w2 = hold(0);
    check('J7 wind-up: drive torque at 2 m/s full lock, 4H ≥ 1.10 × 2H (R14)',
      Math.max(w4.maxSpeedError, w2.maxSpeedError) <= 0.02 && w2.torque > 0 && w4.torque >= 1.1 * w2.torque,
      `4H ${w4.torque.toFixed(1)} vs 2H ${w2.torque.toFixed(1)} N·m (×${(w4.torque / w2.torque).toFixed(2)}), ` +
      `max speed error ${w4.maxSpeedError.toFixed(3)} / ${w2.maxSpeedError.toFixed(3)} m/s`);
  }
}

/**
 * Shared pure roster-counting helper (E3-S3 T7): counts a roster array with
 * no literals, so adding a roster entry flows through without code edits —
 * the same shape the launch suite uses over `__sim.roster()`.
 */
export function countRoster(roster: readonly unknown[]): number {
  return roster.length;
}

// ---------------- E2-S8 T1: Kwid K1–K22 printed values vs the story-start snapshot (R66, J26) ----------------
if (E2S8_CAPTURE !== null && E2S8_CAPTURED_HASHES !== null) {
  const lines: string[] = [];
  lines.push('// GENERATED by `pnpm exec vite build --ssr scripts/physics-smoke.ts --outDir .smoke &&');
  lines.push('// node --predictable --expose-gc --allow-natives-syntax .smoke/physics-smoke.js --capture-e2s8 <file>`.');
  lines.push('// Do not hand-edit. Re-captured once by E2-S13 (ADR D51: every car changed).');
  lines.push('// Provenance: E2-S13, 2026-12-22, launch clutch and grip-aware traction control. Two captures were');
  lines.push('// byte-identical. Originally captured by E2-S8 T1 on bc1f1f3.');
  lines.push('// E2S8_KWID_PARITY keys: kwid/<flat|world>/<sequence> (one hash per 1 s, the E2S2_PARITY');
  lines.push('// sequences) and kwid/gauntlet/k20 (the K20 aids gauntlet, one hash per 1 s).');
  lines.push('export const E2S8_KWID_PARITY: Record<string, readonly string[]> = {');
  for (const [key, hashes] of Object.entries(E2S8_CAPTURED_HASHES)) lines.push(`  '${key}': ${JSON.stringify(hashes)},`);
  lines.push('};');
  lines.push('');
  lines.push('/** Every printed Kwid K1–K22 line of the story-start run (J26: identical reported values). */');
  lines.push('export const E2S8_KWID_K_SNAPSHOT: readonly string[] = [');
  for (const l of K_LINES) lines.push(`  ${JSON.stringify(l)},`);
  lines.push('];');
  writeFileSync(E2S8_CAPTURE, lines.join('\n') + '\n');
  console.log(`\n▶ E2-S8 capture written to ${E2S8_CAPTURE}: ${Object.keys(E2S8_CAPTURED_HASHES).length} hash lists, ${K_LINES.length} K lines`);
} else {
  console.log('\n▶ E2-S8: Kwid K1–K22 printed values equal the story-start snapshot (R66, J26)');
  const want = E2S8_KWID_K_SNAPSHOT;
  const n = Math.max(want.length, K_LINES.length);
  const diffs: string[] = [];
  for (let i = 0; i < n; i++) {
    if (want[i] !== K_LINES[i]) diffs.push(`#${i}: got ${JSON.stringify(K_LINES[i] ?? null)} want ${JSON.stringify(want[i] ?? null)}`);
  }
  check('every K line identical to the snapshot', want.length > 0 && diffs.length === 0,
    `${K_LINES.length}/${want.length} lines${diffs.length > 0 ? `; first diff ${diffs[0]}` : ''}`);
}

// Run after the legacy heap and timing checks; scenery loading is cold and asynchronous.
console.log('\n▶ E2-S12: isolated Cocora materials and terrain');
const cocora = runCocoraPhysics(check);
console.log('\n▶ E2-S12: fixed-step Cocora trial');
runCocoraTrial(cocora, check);
console.log('\n▶ E2-S13: launch clutch, road-speed shifting and traction');
runDrivingRealism(cocora, check);
console.log('\n▶ E2-S19: the Prado');
runPrado(check);
checkCocoraMesh(cocora, check);
checkCocoraScenery(cocora, check);
console.log('\n▶ E2-S15: land, route and fords of the Paseo del Cocora');
runDriveLand(check);
console.log('\n▶ E2-S15: obstacles of the Paseo del Cocora');
runDriveObstacles(check);
console.log('\n▶ E2-S15: solids of the Paseo del Cocora');
runDriveWorld(check);
console.log('\n▶ E2-S17: solid scenery');
runSolidScenery(cocora, check);
const trailObstacles = new ObstacleField();
const ford = routePoint(165, 0, { x: 0, z: 0, yaw: 0, halfWidth: 0 });
console.log('\n▶ E2-S12: retained-world compatibility');
await runRetainedWorldParity(check, (v, terrain, obstacles) => {
  terrain.selectCocora(cocora);
  obstacles.cocora = trailObstacles;
  v.setSpawn(ford.x, ford.z, ford.yaw);
  const queries = cocora.queries;
  for (let i = 0; i < 240; i++) v.step(DT, NO_INPUT);
  const visited = cocora.queries - queries === 240 * 5 && v.trailWheels.some((w) => w.immersion > 0);
  terrain.selectCocora(null);
  obstacles.cocora = undefined;
  return visited;
});

console.log(`\n${failures === 0 ? '✅ TODAS LAS PRUEBAS PASAN' : `❌ ${failures} PRUEBA(S) FALLAN`}`);
process.exit(failures === 0 ? 0 : 1);
