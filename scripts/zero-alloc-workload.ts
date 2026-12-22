/**
 * E3-S1 · Layer B — N/M workload tripwire + parity fixture + R13 coverage.
 *
 * Runs headless inside `scripts/physics-smoke.ts` (via `pnpm test`, node,
 * no browser) under `node --predictable --expose-gc --allow-natives-syntax`:
 * expose-gc (forced GC bracketing), predictable (deterministic JIT/GC timing
 * so heap deltas reproduce bit-for-bit run over run), allow-natives (pinning
 * API for per-cycle functions, see below). Fixed acceptance parameters from
 * design §1 (NOT tunable here): N = 9000 physics substeps (30 s @ 300 Hz),
 * M = 360 frames (6 s @ 60 fps), float tolerance 1.0e-6 m absolute on
 * positions / 1.0e-9 relative on scalar telemetry (ints/booleans exact).
 *
 * One context is built once and REUSED across warmup + 3 repetitions with
 * explicit resets (vehicle.setSpawn, RaceDirector.reset, camera scratch
 * reset). Reuse is structural, not just faster: fresh instances per
 * repetition would feed new hidden-classes to every hot call site during
 * the measured window (V8 feedback/code growth shows up as retained heap
 * and fails an exact-zero tripwire nondeterministically). With reuse, all
 * JIT/IC warmup settles in the unmeasured warmup and the 3 measured windows
 * see identical maps — delta == 0 deterministically. Rep-vs-rep EXACT
 * agreement additionally proves the resets are complete.
 *
 * Shape per repetition (setup unmeasured):
 *   N: launch → upshifts → cruise → [M interleaved, car fast] → lift-off /
 *      engine-brake → braking downshifts → teleport-settle on flat paddock
 *      → brake-held reverse engagement (vehicle.ts reversing gate, handbrake
 *      term exercised) → reverse drive → disengage → handbrake stop → settle.
 *   M: chase → hood → orbit (120 frames each); arms hidden 0–179 (early-out,
 *      zero updateArm calls) / visible 180–359 (direct updateArm on live arm
 *      visuals — the shipped SHOW_SUSPENSION flag is const-false, so the
 *      visible linkage math is driven explicitly: same body, same scratch);
 *      tiles on a pre-built loop; Minimap.update every frame (no-op 2D
 *      stub); race choreography (forward → sustained reverse >3 s →
 *      forward) forcing wrong-way trigger at 12 m and clear.
 *
 * Race-history note: at 60 fps the 3 s eviction caps the ring at ~181 live
 * samples, so the CAP-overwrite branch only fires above ~85 fps; the M run
 * exercises the eviction-driven head cycling instead (observed 254→3), plus
 * trigger + clear. The overwrite branch itself stays under the Layer A
 * static scan (whole update body is scanned) and under the direct GAP-3
 * unit test in scripts/physics-smoke.ts (~300 samples at small dt).
 *
 * Enforcement: warmup (JIT pinning for per-cycle functions + N/M megas so
 * every tier-up lands pre-measurement + tile build/release coverage), then a
 * settle-until-flat gate, then mirror reps -1–0 (same brackets and post-work
 * as measured, lines filtered) absorbing the settle→reps transition, then 3
 * measured repetitions with race-prime + forced `gc()`, asserting `heapUsed`
 * delta == 0. Reporting is buffered (tuples collected, printed at the very
 * end): console output between brackets would pollute the windows. The
 * measured loop path is pre-built (ensureAround) so no tile geometry churns
 * inside the window (builds/releases assert 0 there, >0 in warmup). Coverage
 * objects are reused (reset, never reallocated): a fresh object per cycle
 * would bias every delta by its own size.
 *
 * Parity: checkpoints every 900 substeps + final telemetry + wrong-way
 * decisions; repetitions must agree EXACTLY (determinism), and each must
 * match the GOLDEN fixture within tolerance. Golden provenance: captured
 * from this workload on the Wave A/B tree (op-order-preserving refactor,
 * full suite green) — it locks future behavior, R14. Re-captured once by
 * E2-S2 T7a after the wheel-centre velocity fix (ADR D13) from the
 * GOLDEN-PREVIEW output (GOLDEN_POS emptied; full-precision rpm/speed),
 * two runs identical. Re-captured by E2-S13 (ADR D51: launch clutch).
 */

import * as THREE from 'three';
import { ParamStore } from '../src/vehicle/params';
import { Vehicle, type TransferMode } from '../src/vehicle/vehicle';
import { Terrain } from '../src/world/terrain';
import { RingTerrain } from '../src/world/ring/ringTerrain';
import { GroundTiles } from '../src/world/ring/groundTiles';
import { Minimap } from '../src/render/minimap';
import { CameraRig, type CameraMode } from '../src/render/cameraRig';
import { CarVisual } from '../src/render/carMesh';
import { RaceDirector } from '../src/world/race';
import { CARS } from '../src/vehicle/cars';
import { TRACKS, trackCenterline, trackLength, trackSpawn } from '../src/world/track';

declare const process: { memoryUsage(): { heapUsed: number } };

const DT_PHYS = 1 / 300;
const DT_FRAME = 1 / 60;
const N_SUBSTEPS = 9000;
const M_FRAMES = 360;
const POS_TOL = 1e-6;
const REL_TOL = 1e-9;

/**
 * GOLDEN fixture (R14) — re-captured once by E2-S2 T7a on the corrected
 * physics (ADR D13), see provenance above.
 */
const GOLDEN_POS: number[] = [
  -136.32453725526022, 1.1514039016704398, -2.5896299013866035,
  -136.77411896037998, 0.936595516933767, -46.126326429900715,
  -137.3017346069298, 0.4394952659806294, -123.46227877934875,
  -137.53124804324213, 0.01837423360824088, -215.68531072750923,
  -136.5944359108004, 0.4024559898594702, -302.7787531064812,
  -0.0001273065102115224, 0.47002222210720007, 0.014622891547993335,
  -0.00028401137047808997, 0.47959803230411474, -5.77711158438101,
  -0.05294880962646185, 0.10113545922520834, -26.791170008842673,
  -0.0786573579044389, 0.0038672602088580753, -36.4600536638296,
  -0.08304063353267062, 0.0033669237082336544, -36.53917088461827,
];
const GOLDEN_SCALAR: number[] = [0, 900, 0.0012918155948400535];
const GOLDEN_INT: number[] = [0];

interface Ctx {
  vehicle: Vehicle;
  tiles: unknown;
  minimap: Minimap;
  rig: CameraRig;
  camera: THREE.PerspectiveCamera;
  car: unknown;
  director: RaceDirector;
  spawnX: number;
  spawnZ: number;
  spawnYaw: number;
}

interface Cov {
  maxGear: number;
  minFwdGearAfterMax: number;
  sawReverseGear: boolean;
  sawReversing: boolean;
  revStartZ: number;
  revEndZ: number;
  finalSpeed: number;
  chaseInitSeen: boolean;
  modeFrames0: number;
  modeFrames1: number;
  modeFrames2: number;
  hiddenArmCalls: number;
  visibleArmCalls: number;
  expectedVisibleArmCalls: number;
  tileBuilds: number;
  tileReleases: number;
  minimapDraws: number;
  headCycled: boolean;
  histBounded: boolean;
  wrongWayOn: boolean;
  wrongWayOff: boolean;
  tenthFormats: number;
  steps: number;
}

function newCov(): Cov {
  return {
    maxGear: -99, minFwdGearAfterMax: 99, sawReverseGear: false, sawReversing: false,
    revStartZ: 0, revEndZ: 0, finalSpeed: 0, chaseInitSeen: false,
    modeFrames0: 0, modeFrames1: 0, modeFrames2: 0,
    hiddenArmCalls: 0, visibleArmCalls: 0, expectedVisibleArmCalls: 0,
    tileBuilds: 0, tileReleases: 0, minimapDraws: 0,
    headCycled: false, histBounded: true,
    wrongWayOn: false, wrongWayOff: false,
    tenthFormats: 0, steps: 0,
  };
}

/**
 * Reuses one coverage object across cycles (plain stores, zero allocation):
 * a fresh object per cycle would be live at the pre-window reading and dead
 * at the post-window one, biasing every heap delta by its own size.
 */
function resetCov(c: Cov): void {
  c.maxGear = -99;
  c.minFwdGearAfterMax = 99;
  c.sawReverseGear = false;
  c.sawReversing = false;
  c.revStartZ = 0;
  c.revEndZ = 0;
  c.finalSpeed = 0;
  c.chaseInitSeen = false;
  c.modeFrames0 = 0;
  c.modeFrames1 = 0;
  c.modeFrames2 = 0;
  c.hiddenArmCalls = 0;
  c.visibleArmCalls = 0;
  c.tileBuilds = 0;
  c.tileReleases = 0;
  c.minimapDraws = 0;
  c.headCycled = false;
  c.histBounded = true;
  c.wrongWayOn = false;
  c.wrongWayOff = false;
  c.tenthFormats = 0;
  c.steps = 0;
}

// ---------------------------------------------------------------- choreography
// Precomputed once (setup, unmeasured) and read-only afterwards.
const LOOP_R = 100;
const tileLoopX = new Float64Array(M_FRAMES);
const tileLoopZ = new Float64Array(M_FRAMES);
const travX = new Float64Array(M_FRAMES);
const travZ = new Float64Array(M_FRAMES);
const raceX = new Float64Array(M_FRAMES);
const raceZ = new Float64Array(M_FRAMES);
const miniHx = new Float64Array(M_FRAMES);
const miniHz = new Float64Array(M_FRAMES);

function buildChoreography(): void {
  for (let f = 0; f < M_FRAMES; f++) {
    const a = (f / M_FRAMES) * Math.PI * 2;
    tileLoopX[f] = LOOP_R * Math.cos(a);
    tileLoopZ[f] = LOOP_R * Math.sin(a);
    travX[f] = f * 20;
    travZ[f] = 0;
    miniHx[f] = -Math.sin(a);
    miniHz[f] = Math.cos(a);
  }
  const cl = trackCenterline(TRACKS.monaco, 400);
  const spacing = trackLength(TRACKS.monaco) / 400;
  let dist = 0;
  for (let f = 0; f < M_FRAMES; f++) {
    if (f > 0) dist += (f < 60 || f > 240 ? 12 : -12) / 60;
    const idx = 50 + dist / spacing;
    const i0 = Math.floor(idx);
    const frac = idx - i0;
    const n = cl.length;
    const a = cl[((i0 % n) + n) % n];
    const b = cl[(((i0 + 1) % n) + n) % n];
    raceX[f] = a.x + (b.x - a.x) * frac;
    raceZ[f] = a.z + (b.z - a.z) * frac;
  }
}

// ---------------------------------------------------------------- drivers
// Module-scope scratch: created once, mutated in the window (never allocated).
const inp = { throttle: 0, brake: 0, steer: 0, handbrake: false, testMode: false };
const checkpoints = new Float64Array(30);
const checkpointsView = new DataView(checkpoints.buffer);
let firstHash1 = 0;
let firstHash2 = 0;
let firstG = 0;
let firstR = 0;
let firstS = 0;
let armCalls = 0;
let tileBuildEvents = 0;
let tileReleaseEvents = 0;

function readGear(v: Vehicle): number {
  return (v as unknown as { drivetrainState: { gearIndex: number } }).drivetrainState.gearIndex;
}

function runSteps(v: Vehicle, n: number, thr: number, brk: number, hb: boolean, cov: Cov | null): void {
  inp.throttle = thr;
  inp.brake = brk;
  inp.handbrake = hb;
  for (let i = 0; i < n; i++) {
    v.step(DT_PHYS, inp);
    if (cov !== null) {
      cov.steps++;
      const g = readGear(v);
      if (g > cov.maxGear) cov.maxGear = g;
      if (cov.maxGear >= 2 && g >= 0 && g < cov.minFwdGearAfterMax) cov.minFwdGearAfterMax = g;
      if (g === -1) cov.sawReverseGear = true;
      if (v.reversing) cov.sawReversing = true;
      if (cov.steps % 900 === 0) {
        const ci = cov.steps / 900 - 1;
        checkpoints[ci * 3] = v.position.x;
        checkpoints[ci * 3 + 1] = v.position.y;
        checkpoints[ci * 3 + 2] = v.position.z;
      }
    }
  }
}

/** N phases (9000 steps). M interleaves after P2 via the callback. */
function runN(v: Vehicle, cov: Cov | null, mid: (() => void) | null): void {
  runSteps(v, 2400, 1, 0, false, cov); // P1 launch, upshifts
  runSteps(v, 900, 0.55, 0, false, cov); // P2 cruise (fast: chase fast-branch)
  if (mid !== null) mid();
  runSteps(v, 1200, 0, 0, false, cov); // P3 lift-off, engine brake
  runSteps(v, 600, 0, 1, false, cov); // P3b braking downshifts from speed
  v.setSpawn(0, 0, 0); // teleport-settle on the flat paddock (deterministic reset)
  runSteps(v, 300, 0, 0, false, cov); // S settle
  runSteps(v, 300, 0, 1, true, cov); // P4a brake-held + handbrake term
  if (cov !== null) cov.revStartZ = v.position.z;
  runSteps(v, 300, 0, 1, false, cov); // P4b brake-held engagement (reversing gate)
  runSteps(v, 900, 0, 0.8, false, cov); // P5 reverse drive
  if (cov !== null) cov.revEndZ = v.position.z;
  runSteps(v, 120, 0.1, 0, false, cov); // P6a disengage (throttle blip)
  runSteps(v, 1500, 0, 0, true, cov); // P6b handbrake stop (no brake input: no re-engage)
  runSteps(v, 480, 0, 0, false, cov); // P6c settle at standstill
  if (cov !== null) cov.finalSpeed = v.telemetry.speed;
}

function runMFrame(ctx: Ctx, f: number, px: Float64Array, pz: Float64Array, cov: Cov | null): void {
  const v = ctx.vehicle;
  (ctx.tiles as unknown as { update(x: number, z: number): void }).update(px[f], pz[f]);
  ctx.minimap.update(px[f], pz[f], miniHx[f], miniHz[f]);
  const mode: CameraMode = f < 120 ? 'chase' : f < 240 ? 'hood' : 'orbit';
  ctx.rig.mode = mode;
  ctx.rig.apply(ctx.camera, v, DT_FRAME, (f % 6) / 6);
  (ctx.car as unknown as { update(v: Vehicle, dt: number): void }).update(v, DT_FRAME);
  if (f === 180 && cov !== null) {
    cov.hiddenArmCalls = armCalls;
    armCalls = 0;
  }
  if (f >= 180) {
    // Visible linkage: same updateArm body/scratch the loop would run (the
    // shipped SHOW_SUSPENSION flag is const-false; see module doc).
    const carAny = ctx.car as unknown as {
      wheels: Array<{ arms: unknown[]; pivot: { position: { y: number } }; hubY: number }>;
      updateArm(arm: unknown, dy: number): void;
    };
    for (let w = 0; w < carAny.wheels.length; w++) {
      const wheel = carAny.wheels[w];
      const dy = wheel.pivot.position.y - wheel.hubY;
      for (let a = 0; a < wheel.arms.length; a++) carAny.updateArm(wheel.arms[a], dy);
    }
  }
  if (cov !== null) {
    if (f < 120) cov.modeFrames0++;
    else if (f < 240) cov.modeFrames1++;
    else cov.modeFrames2++;
    if ((ctx.rig as unknown as { chaseInit: boolean }).chaseInit) cov.chaseInitSeen = true;
    cov.minimapDraws++;
    const d = ctx.director as unknown as {
      shownTenth: number; wrongWay: boolean; histHead: number; histSize: number;
    };
    const tenthBefore = d.shownTenth;
    const wrongBefore = d.wrongWay;
    const headBefore = d.histHead;
    ctx.director.update(DT_FRAME, raceX[f], raceZ[f], 30);
    if (d.shownTenth !== tenthBefore) cov.tenthFormats++;
    if (d.wrongWay && !wrongBefore) cov.wrongWayOn = true;
    if (!d.wrongWay && wrongBefore) cov.wrongWayOff = true;
    if (d.histHead !== headBefore) cov.headCycled = true;
    if (d.histSize > 256) cov.histBounded = false;
  } else {
    ctx.director.update(DT_FRAME, raceX[f], raceZ[f], 30);
  }
}

function runM(ctx: Ctx, px: Float64Array, pz: Float64Array, cov: Cov | null): void {
  for (let f = 0; f < M_FRAMES; f++) runMFrame(ctx, f, px, pz, cov);
  if (cov !== null) cov.visibleArmCalls = armCalls;
}

function runRaceOnly(ctx: Ctx): void {
  for (let f = 0; f < M_FRAMES; f++) ctx.director.update(DT_FRAME, raceX[f], raceZ[f], 30);
}

/** Forced GC ×3: drains concurrent sweeping so post-GC heap reads repeat exactly. */
function gc3(gc: () => void): void {
  gc();
  gc();
  gc();
}

/**
 * Pins per-cycle-called functions to the interpreter (harness-side only, no
 * production change): runN/runM-family drivers would otherwise Maglev/TF at
 * cycle ~50–100 — inside a measured window. High-count functions are
 * deliberately left to tier (fast windows); runSteps/runMFrame tier early
 * via the megas (360+/cycle) AND run hot in-window (register temps instead
 * of interpreter boxing, which would churn thousands of dead HeapNumbers
 * per cycle and show up as GC-timing residue).
 * Needs `node --allow-natives-syntax`; loud fail without it.
 */
function pinHot(report: (name: string, ok: boolean, detail?: string) => void): boolean {
  const fns: Array<{ name: string; fn: (...args: never[]) => unknown }> = [
    { name: 'runN', fn: runN as (...args: never[]) => unknown },
    { name: 'runM', fn: runM as (...args: never[]) => unknown },
    { name: 'runRaceOnly', fn: runRaceOnly as (...args: never[]) => unknown },
    { name: 'resetCtx', fn: resetCtx as (...args: never[]) => unknown },
    { name: 'resetCov', fn: resetCov as (...args: never[]) => unknown },
    { name: 'gc3', fn: gc3 as (...args: never[]) => unknown },
    { name: 'Vehicle.setSpawn', fn: Vehicle.prototype.setSpawn as (...args: never[]) => unknown },
    { name: 'Vehicle.reset', fn: (Vehicle.prototype as unknown as { reset: (...args: never[]) => unknown }).reset },
    { name: 'RaceDirector.reset', fn: RaceDirector.prototype.reset as (...args: never[]) => unknown },
  ];
  try {
    const pin = new Function('fn', '%NeverOptimizeFunction(fn)') as (fn: (...args: never[]) => unknown) => void;
    for (let i = 0; i < fns.length; i++) pin(fns[i].fn);
  } catch {
    report('e3-s1 warmup: JIT fijado', false, 'falta node --allow-natives-syntax');
    return false;
  }
  report('e3-s1 warmup: JIT fijado', true, `${fns.length} funciones calientes sin optimizar`);
  return true;
}

// ---------------------------------------------------------------- contexts
function stub2d(): Record<string, unknown> {
  const noop = (): void => undefined;
  return {
    clearRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop,
    arc: noop, fill: noop, save: noop, translate: noop, rotate: noop, restore: noop,
    stroke: noop,
  };
}

function makeCtx(): Ctx {
  const params = new ParamStore();
  const vehicle = new Vehicle(params, new Terrain(params));
  const s = trackSpawn(TRACKS.monaco);
  vehicle.setSpawn(s.x, s.z, s.yaw);
  const ringParams = new ParamStore();
  const ring = new RingTerrain();
  ring.setRoughness(ringParams.get('roughness'));
  const tiles = new GroundTiles(ring);
  tiles.ensureAround(0, 0);
  const anyTiles = tiles as unknown as {
    placeTile(tx: number, tz: number): void;
    tiles: Map<number, unknown>;
  };
  const origPlace = anyTiles.placeTile.bind(anyTiles);
  anyTiles.placeTile = (tx: number, tz: number): void => {
    tileBuildEvents++;
    origPlace(tx, tz);
  };
  const map = anyTiles.tiles;
  const origDel = map.delete.bind(map);
  map.delete = (k: number): boolean => {
    tileReleaseEvents++;
    return origDel(k);
  };
  const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 1200);
  const rig = new CameraRig();
  const car = new CarVisual();
  const canvas = { getContext: (): unknown => stub2d() };
  const minimap = new Minimap(canvas as unknown as HTMLCanvasElement);
  minimap.setTrack(TRACKS.monaco);
  const director = new RaceDirector();
  director.setTrack(TRACKS.monaco);
  return { vehicle, tiles, minimap, rig, camera, car, director, spawnX: s.x, spawnZ: s.z, spawnYaw: s.yaw };
}

/** Pre-window reset: restores the exact setup state (rep-vs-rep EXACT proves it). */
function resetCtx(ctx: Ctx): void {
  ctx.vehicle.setSpawn(ctx.spawnX, ctx.spawnZ, ctx.spawnYaw);
  ctx.director.reset();
  const rig = ctx.rig as unknown as {
    smoothPos: THREE.Vector3; smoothTarget: THREE.Vector3; dir: THREE.Vector3;
    prevCar: THREE.Vector3; yaw: number; chaseInit: boolean;
  };
  rig.smoothPos.set(0, 3, -8);
  rig.smoothTarget.set(0, 0, 0);
  rig.dir.set(0, 0, 1);
  rig.prevCar.set(0, 0, 0);
  rig.yaw = 0;
  rig.chaseInit = false;
  ctx.rig.mode = 'chase';
}

// ---------------------------------------------------------------- entry
export function runZeroAllocWorkload(
  report: (name: string, ok: boolean, detail?: string) => void,
): void {
  // Buffered reporting: every line is collected as a tuple and replayed at
  // the very end. Printing (console.log machinery compiles + retains
  // buffers) between heap brackets would pollute the tripwire windows, so
  // NOTHING prints until all measurement is done. Buffer growth happens
  // strictly outside windows, so it cancels out of every delta. Pre-sized so
  // the backing store never reallocates mid-run (another lag source gone).
  const pending: Array<[string, boolean, string | undefined]> = [];
  for (let i = 0; i < 70; i++) pending.push(['', false, '']);
  let pendingCount = 0;
  const emit = (name: string, ok: boolean, detail?: string): void => {
    pending[pendingCount++] = [name, ok, detail];
  };
  const flush = (): void => {
    for (let i = 0; i < pendingCount; i++) {
      const p = pending[i];
      if (p[0].startsWith('e3-s1 rep 0:') || p[0].startsWith('e3-s1 rep -1:')) continue; // mirrors are silent
      report(p[0], p[1], p[2]);
    }
  };
  const gcFn = (globalThis as unknown as { gc?: () => void }).gc;
  if (typeof gcFn !== 'function') {
    emit('e3-s1 workload: GC expuesto (--expose-gc)', false, 'heap tripwire needs forced gc()');
    return;
  }
  emit('e3-s1 workload: GC expuesto (--expose-gc)', true, 'forced gc() disponible');
  const gc = gcFn as () => void;

  buildChoreography();
  const ctx = makeCtx();

  // UpdateArm call counting (prototype wrap, harness-side, restored at end).
  const proto = CarVisual.prototype as unknown as { updateArm(arm: unknown, dy: number): void };
  const origUpdateArm = proto.updateArm;
  proto.updateArm = function (arm: unknown, dy: number): void {
    armCalls++;
    origUpdateArm.call(this, arm, dy);
  };

  // Shared settle/rep state (declared once, reset per cycle): allocated HERE
  // (not just before the reps) so every object is tenured long before the
  // first bracket — fresh young-gen objects reshape collection dynamics and
  // show up as phantom heap deltas. Set up here so settle cycles already
  // execute and touch everything reps 1–3 will use.
  const wheels = (ctx.car as unknown as { wheels: Array<{ arms: unknown[] }> }).wheels;
  let armsTotal = 0;
  for (let w = 0; w < wheels.length; w++) armsTotal += wheels[w].arms.length;
  const cov = newCov();
  cov.expectedVisibleArmCalls = armsTotal * 180;
  const midR = (): void => runM(ctx, tileLoopX, tileLoopZ, cov);

  try {
    // Pin per-cycle functions FIRST (before any hot execution): with reuse,
    // high-count functions tier during mega below; these would tier at
    // cycle ~50–100 instead — inside a measured window.
    if (!pinHot(emit)) { flush(); return; }

    // ---- warmup A: tile build/release coverage on the traverse (once, unmeasured)
    runN(ctx.vehicle, null, null);
    const buildsBefore = tileBuildEvents;
    const releasesBefore = tileReleaseEvents;
    runM(ctx, travX, travZ, null);
    emit('e3-s1 warmup: tiles construyen', tileBuildEvents - buildsBefore > 0, `${tileBuildEvents - buildsBefore} teselas`);
    emit('e3-s1 warmup: tiles liberan', tileReleaseEvents - releasesBefore > 0, `${tileReleaseEvents - releasesBefore} liberaciones`);
    // Re-prime the measured loop path and flush traverse leftovers (unmeasured):
    // tiles beyond release range would otherwise retire inside rep 1's window.
    const tilesApi = ctx.tiles as unknown as {
      ensureAround(x: number, z: number): void;
      update(x: number, z: number): void;
    };
    tilesApi.ensureAround(0, 0);
    for (let f = 0; f < 12; f++) tilesApi.update(tileLoopX[f * 30], tileLoopZ[f * 30]);

    // ---- warmup N-mega: N-path functions see 9k–45k calls per N run, so
    // 10 N-only passes front-load every N-path tier-up pre-measurement.
    // No resets needed (same instance, same maps — JIT only, unmeasured).
    for (let mega = 0; mega < 10; mega++) runN(ctx.vehicle, null, null);

    // Drive the vehicle fast once (unmeasured): mega-M below must exercise
    // the chase fast-branch, exactly like the measured mid-N interleaved M
    // (frozen pose — no physics runs during M, so it stays fast throughout).
    runSteps(ctx.vehicle, 3000, 1, 0, false, null);

    // ---- warmup M-mega: M-path functions tier on call counts (360/cycle is
    // slow to cross TurboFan thresholds), so 150 M-only passes front-load
    // every late tier-up pre-measurement. Same functions, same maps, same
    // loop path — warmup, unmeasured.
    const scov = newCov();
    for (let mega = 0; mega < 150; mega++) runM(ctx, tileLoopX, tileLoopZ, scov);

    // ---- warmup R-mega: the paint/format path (fmtTime + Number builtins)
    // runs only ~60 calls per M-run, far below TurboFan thresholds at
    // mega-M scale — and fmtTime is module-private (unpinnable). 250 extra
    // race-only runs front-load the whole path pre-measurement. Cheap
    // (~10 µs per update) and unmeasured.
    for (let mega = 0; mega < 250; mega++) runRaceOnly(ctx);

    // ---- warmup B: settle cycles until a full N+M cycle is heap-flat.
    // Minimum 6; loud fail if 10 cycles never settle (precondition of an
    // exact tripwire — with pinning + megas above, convergence is early).
    // (cov/midR live above so they tenure pre-brackets.)
    let settled = false;
    let settledAt = 0;
    for (let cycle = 0; cycle < 10; cycle++) {
      resetCov(cov);
      const c = cov;
      resetCtx(ctx);
      runRaceOnly(ctx);
      armCalls = 0;
      gc3(gc);
      const ha = process.memoryUsage().heapUsed;
      runN(ctx.vehicle, c, midR);
      gc3(gc);
      const hb = process.memoryUsage().heapUsed;
      if (cycle >= 5 && hb === ha) {
        settled = true;
        settledAt = cycle;
        break;
      }
    }
    emit('e3-s1 warmup: heap estable', settled, settled ? `plano en ciclo ${settledAt}` : 'sin asentar en 10 ciclos');
    if (!settled) { flush(); return; }

    // ---- repetitions -1–3: reps -1 and 0 are unmeasured mirrors (same
    // brackets, same post-window numeric work and buffered lines) absorbing
    // the settle→reps transition (two post-window cycles to stabilize) so
    // reps 1–3 start with identical heap history. Mirror lines are filtered
    // at flush.
    for (let rep = -1; rep <= 3; rep++) {
      resetCov(cov);
      resetCtx(ctx);
      runRaceOnly(ctx); // prime: sectors Set + history ring (unmeasured)
      armCalls = 0;
      const ev0b = tileBuildEvents;
      const ev0r = tileReleaseEvents;
      gc3(gc);
      const h0 = process.memoryUsage().heapUsed;
      const t0 = Date.now();
      runN(ctx.vehicle, cov, midR);
      const wallMs = Date.now() - t0;
      gc3(gc);
      const h1 = process.memoryUsage().heapUsed;
      cov.tileBuilds = tileBuildEvents - ev0b;
      cov.tileReleases = tileReleaseEvents - ev0r;
      emit(`e3-s1 rep ${rep}: heap delta cero`, h1 - h0 === 0,
        `Δ=${h1 - h0} B, ${N_SUBSTEPS}+${M_FRAMES} en ${wallMs} ms`);

      // determinism: bitwise agreement across repetitions (also proves resets).
      // A dual 20-bit FNV-style hash over the raw checkpoint bytes: every op
      // stays SMI (zero heap temps — boxed temporaries here would be the only
      // post-window allocations and bias the next delta via sweep lag), and
      // 2^-40 collision beats float-compare edge cases (-0/NaN). Scalars
      // compare exactly (SMI/pointer equality, no boxing).
      let hh1 = 0;
      let hh2 = 0;
      for (let b = 0; b < 240; b += 2) {
        const u = checkpointsView.getUint16(b, true);
        hh1 = (hh1 * 31 + u) % 1048576;
        hh2 = (hh2 * 37 + u) % 1048576;
      }
      const g0 = readGear(ctx.vehicle);
      // Truncated integers on purpose: retaining HeapNumber refs across
      // brackets would bias the next delta via sweep lag; SMI compares need
      // no heap at all. Truncation preserves equality (deterministic input).
      const r0 = Math.trunc(ctx.vehicle.telemetry.rpm);
      const s0 = Math.trunc(ctx.vehicle.telemetry.speed * 1000);
      const agree = hh1 === firstHash1 && hh2 === firstHash2 && g0 === firstG && r0 === firstR && s0 === firstS;
      if (rep <= 0) {
        // Mirror-rep first touches (expected mismatch vs zeros on -1, lines
        // filtered): identical temps so rep 1 starts with identical history.
        firstHash1 = hh1;
        firstHash2 = hh2;
        firstG = g0;
        firstR = r0;
        firstS = s0;
      }
      emit(`e3-s1 rep ${rep}: trayectoria determinista`, agree,
        `hash=${hh1.toString(16)}:${hh2.toString(16)} marcha=${g0}`);

      // parity fixture vs GOLDEN
      if (GOLDEN_POS.length === 30) {
        let worstPos = 0;
        for (let i = 0; i < 30; i++) {
          const d = Math.abs(checkpoints[i] - GOLDEN_POS[i]);
          if (d > worstPos) worstPos = d;
        }
        let worstRel = 0;
        {
          const rpmFull = ctx.vehicle.telemetry.rpm;
          const spdFull = ctx.vehicle.telemetry.speed;
          const b1 = GOLDEN_SCALAR[1];
          const r1 = b1 === 0 ? Math.abs(rpmFull) : Math.abs(rpmFull - b1) / Math.abs(b1);
          if (r1 > worstRel) worstRel = r1;
          const b2 = GOLDEN_SCALAR[2];
          const r2 = b2 === 0 ? Math.abs(spdFull) : Math.abs(spdFull - b2) / Math.abs(b2);
          if (r2 > worstRel) worstRel = r2;
        }
        emit(`e3-s1 rep ${rep}: paridad dorada`, worstPos <= POS_TOL && worstRel <= REL_TOL && g0 === GOLDEN_INT[0],
          `peorΔpos=${worstPos.toExponential(2)} m, peorΔrel=${worstRel.toExponential(2)}, marcha=${g0}`);
      } else {
        emit(`e3-s1 rep ${rep}: GOLDEN-PREVIEW pos=[${checkpoints.join(',')}]`, true, '');
        emit(`e3-s1 rep ${rep}: GOLDEN-PREVIEW scal=[${g0},${ctx.vehicle.telemetry.rpm},${ctx.vehicle.telemetry.speed}]`, true, '');
      }

      // R13 coverage matrix (measured run)
      emit(`e3-s1 rep ${rep}: cambios suben`, cov.maxGear >= 2, `marcha máx idx=${cov.maxGear}`);
      emit(`e3-s1 rep ${rep}: cambios bajan`, cov.minFwdGearAfterMax <= 1,
        `mín avante tras máx idx=${cov.minFwdGearAfterMax}`);
      emit(`e3-s1 rep ${rep}: reversa (gear -1 + R)`, cov.sawReverseGear && cov.sawReversing, 'gearIndex=-1, reversing=true');
      emit(`e3-s1 rep ${rep}: reversa recorre y para`, cov.revStartZ - cov.revEndZ > 3 && cov.finalSpeed < 0.6,
        `${(cov.revStartZ - cov.revEndZ).toFixed(1)} m atrás, para en ${cov.finalSpeed.toFixed(2)} m/s`);
      emit(`e3-s1 rep ${rep}: cámaras 120/120/120 + init`, cov.modeFrames0 === 120 && cov.modeFrames1 === 120 && cov.modeFrames2 === 120 && cov.chaseInitSeen,
        `chase/hood/orbit, chaseInit=${cov.chaseInitSeen}`);
      emit(`e3-s1 rep ${rep}: brazos ocultos sin trabajo`, cov.hiddenArmCalls === 0, '0 updateArm en 0–179');
      emit(`e3-s1 rep ${rep}: brazos visibles enlazan`, cov.visibleArmCalls === cov.expectedVisibleArmCalls,
        `${cov.visibleArmCalls}/${cov.expectedVisibleArmCalls} updateArm en 180–359`);
      emit(`e3-s1 rep ${rep}: tiles sin churn medido`, cov.tileBuilds === 0 && cov.tileReleases === 0,
        '0 construye + 0 libera (pre-construidas)');
      emit(`e3-s1 rep ${rep}: minimapa dibuja`, cov.minimapDraws === M_FRAMES, `${cov.minimapDraws} draws`);
      emit(`e3-s1 rep ${rep}: historial gira+avisa+limpia`,
        cov.headCycled && cov.histBounded && cov.wrongWayOn && cov.wrongWayOff, 'head-cycle + cota + trigger 12 m + clear');
      emit(`e3-s1 rep ${rep}: fmtTime con guarda`, cov.tenthFormats > 0 && cov.tenthFormats < M_FRAMES,
        `${cov.tenthFormats} formatos en ${M_FRAMES} frames`);
      emit(`e3-s1 rep ${rep}: N+M completos`, cov.steps === N_SUBSTEPS, `${cov.steps} subpasos`);
    }
    flush();
  } finally {
    proto.updateArm = origUpdateArm;
  }
}

// ---------------------------------------------------------------- E2-S2 T18: Kwid aids workload (K20, K22)
// The Kwid "aids gauntlet" (design §8.5): one 9000-substep run exercising the
// shift logic and every driver aid on a single reused vehicle. The terrain is a
// module-level mutable sampler (grade and grip are switched between phases,
// never allocated). Used twice: K20 hashes it (determinism, via `onSecond`),
// K22 brackets it with forced GCs (zero heapUsed delta).
const KW_SUBSTEPS = 9000;
const kwTerrain = {
  grade: 0,
  mu: 1,
  kind: 'asphalt',
  heightAt(_x: number, z: number): number { return this.grade * z; },
  surfaceMuAt(): number { return this.mu; },
  surfaceKindAt(): string { return this.kind; },
};

export interface KwidCov {
  steps: number;
  shifts: number;
  abs: number;
  tcs: number;
  esp: number;
  hsa: number;
  lastGear: number;
}

export function newKwidCov(): KwidCov {
  return { steps: 0, shifts: 0, abs: 0, tcs: 0, esp: 0, hsa: 0, lastGear: -9 };
}

export function resetKwidCov(c: KwidCov): void {
  c.steps = 0; c.shifts = 0; c.abs = 0; c.tcs = 0; c.esp = 0; c.hsa = 0; c.lastGear = -9;
}

export function makeKwidVehicle(): Vehicle {
  const params = new ParamStore();
  params.applyPreset(CARS.kwid.preset);
  return new Vehicle(params, kwTerrain, undefined, 'kwid');
}

/** Phase driver: `sine` > 0 applies the FMVSS-126-shaped sine-with-dwell steer. */
function kwSteps(v: Vehicle, c: KwidCov, n: number, thr: number, brk: number, sine: boolean,
  onSecond: ((v: Vehicle) => void) | null): void {
  inp.throttle = thr;
  inp.brake = brk;
  inp.handbrake = false;
  for (let i = 0; i < n; i++) {
    if (sine) {
      const tt = i * DT_PHYS - 0.5;
      const t34 = 0.75 / 0.7;
      let st = 0;
      if (tt > 0 && tt < t34) st = 0.8 * Math.sin(2 * Math.PI * 0.7 * tt);
      else if (tt >= t34 && tt < t34 + 0.5) st = -0.8;
      else if (tt >= t34 + 0.5 && tt < 1 / 0.7 + 0.5) st = 0.8 * Math.sin(2 * Math.PI * 0.7 * (tt - 0.5));
      inp.steer = st;
    } else {
      inp.steer = 0;
    }
    v.step(DT_PHYS, inp);
    c.steps++;
    const g = readGear(v);
    if (g !== c.lastGear) { if (c.lastGear !== -9) c.shifts++; c.lastGear = g; }
    const t = v.telemetry;
    if (t.aidAbs === 0) c.abs++;
    if (t.aidTcs === 0) c.tcs++;
    if (t.aidEsp === 0) c.esp++;
    if (t.aidHsa === 0) c.hsa++;
    if (onSecond !== null && c.steps % 300 === 0) onSecond(v);
  }
}

/** Launches the Kwid straight ahead at `mps` (body and wheels), no allocation. */
function kwLaunchAt(v: Vehicle, mps: number): void {
  v.velocity.set(0, 0, mps);
  const w = CARS.kwid.wheelRadius;
  for (let i = 0; i < v.cornerStates.length; i++) v.cornerStates[i].wheelOmega = mps / w;
}

/** 9000 substeps: 0-100 with shifts, ABS stop, grass launch (TCS), sine-with-dwell (ESP), hill hold (HSA). */
export function runKwidGauntlet(v: Vehicle, c: KwidCov, onSecond: ((v: Vehicle) => void) | null): void {
  kwTerrain.grade = 0; kwTerrain.mu = 1; kwTerrain.kind = 'asphalt';
  v.setSpawn(0, 0, 0);
  kwSteps(v, c, 300, 0, 0, false, onSecond); // settle the spawn drop
  kwSteps(v, c, 2700, 1, 0, false, onSecond); // 0-100 style launch, upshifts
  kwSteps(v, c, 900, 0, 1, false, onSecond); // full-brake stop (ABS)
  kwTerrain.mu = 0.4; kwTerrain.kind = 'grass';
  v.setSpawn(0, 0, 0);
  kwSteps(v, c, 300, 0, 0, false, onSecond);
  kwSteps(v, c, 900, 1, 0, false, onSecond); // grass launch (TCS)
  kwTerrain.mu = 1; kwTerrain.kind = 'asphalt';
  v.setSpawn(0, 0, 0);
  kwSteps(v, c, 300, 0, 0, false, onSecond);
  kwLaunchAt(v, 80 / 3.6);
  kwSteps(v, c, 1800, 0, 0, true, onSecond); // sine-with-dwell at 80 km/h (ESP)
  kwSteps(v, c, 300, 0, 1, false, onSecond); // brake
  kwTerrain.grade = 0.08;
  v.setSpawn(0, 0, 0);
  kwSteps(v, c, 900, 0, 0.4, false, onSecond); // settle on the slope holding the brake
  kwSteps(v, c, 600, 0, 0, false, onSecond); // release: hill-start hold (HSA)
  kwTerrain.grade = 0;
}

export function runKwidAidsWorkload(
  report: (name: string, ok: boolean, detail?: string) => void,
): void {
  const pending: Array<[string, boolean, string]> = [];
  for (let i = 0; i < 24; i++) pending.push(['', false, '']);
  let pc = 0;
  const gcFn = (globalThis as unknown as { gc?: () => void }).gc;
  if (typeof gcFn !== 'function') {
    report('e2-s2 kwid workload: GC expuesto (--expose-gc)', false, 'heap tripwire needs forced gc()');
    return;
  }
  const gc = gcFn as () => void;
  const v = makeKwidVehicle();
  const c = newKwidCov();
  let ok = true;
  try {
    const pin = new Function('fn', '%NeverOptimizeFunction(fn)') as (fn: (...a: never[]) => unknown) => void;
    pin(runKwidGauntlet as (...a: never[]) => unknown);
    pin(resetKwidCov as (...a: never[]) => unknown);
    pin(gc3 as (...a: never[]) => unknown);
  } catch {
    ok = false;
  }
  if (!ok) { report('e2-s2 kwid workload: JIT fijado', false, 'falta node --allow-natives-syntax'); return; }

  // Unmeasured warmup (same instance, same maps), then settle until one full
  // gauntlet is heap-flat, then 3 measured reps (the D8 method).
  for (let i = 0; i < 12; i++) { resetKwidCov(c); runKwidGauntlet(v, c, null); }
  let settled = false;
  let settledAt = 0;
  for (let cycle = 0; cycle < 10; cycle++) {
    resetKwidCov(c);
    gc3(gc);
    const ha = process.memoryUsage().heapUsed;
    runKwidGauntlet(v, c, null);
    gc3(gc);
    const hb = process.memoryUsage().heapUsed;
    if (cycle >= 2 && hb === ha) { settled = true; settledAt = cycle; break; }
  }
  pending[pc++] = ['e2-s2 kwid warmup: heap estable', settled, settled ? `plano en ciclo ${settledAt}` : 'sin asentar en 10 ciclos'];
  // rep 0 is an unmeasured mirror (same brackets and post-window string work as
  // the D8 reps) so rep 1 starts with the same heap history as reps 2-3.
  for (let rep = 0; rep <= 3; rep++) {
    resetKwidCov(c);
    gc3(gc);
    const h0 = process.memoryUsage().heapUsed;
    runKwidGauntlet(v, c, null);
    gc3(gc);
    const h1 = process.memoryUsage().heapUsed;
    if (rep === 0) { pc = 1; continue; }
    pending[pc++] = [`K22 kwid rep ${rep}: heap delta cero`, h1 - h0 === 0, `Δ=${h1 - h0} B, ${c.steps} subpasos`];
    pending[pc++] = [`K22 kwid rep ${rep}: ayudas y cambios activos`,
      c.steps === KW_SUBSTEPS && c.shifts > 0 && c.abs > 0 && c.tcs > 0 && c.esp > 0 && c.hsa > 0,
      `shifts=${c.shifts}, ABS=${c.abs}, TCS=${c.tcs}, ESP=${c.esp}, HSA=${c.hsa} substeps`];
  }
  for (let i = 0; i < pc; i++) report(pending[i][0], pending[i][1], pending[i][2]);
}

// ---------------------------------------------------------------- E2-S8 T16: Jimny gauntlet (J24, J25)
const JIMNY = CARS.jimny;
const JIMNY_SUBSTEPS = 9000;
const FL_X = -JIMNY.track / 2;
const RAMP_Z = JIMNY.wheelbase * (1 - JIMNY.frontShare) + 0.15;
const RAMP_SLOPE = Math.tan(20 * Math.PI / 180);
const jimnyTerrain = {
  grade: 0,
  dirt: false,
  twist: false,
  ramp: false,
  heightAt(x: number, z: number): number {
    if (this.ramp && Math.abs(x - FL_X) < 0.22) {
      return Math.min(0.48, Math.max(0, (z - RAMP_Z) * RAMP_SLOPE));
    }
    return this.grade * z;
  },
  surfaceMuAt(x: number, z: number): number {
    if (this.twist && (x > 0) !== ((Math.floor(z / JIMNY.wheelbase) & 1) === 1)) return 0;
    return this.dirt ? 0.65 : 1;
  },
  surfaceKindAt(): string { return this.dirt ? 'dirt' : 'asphalt'; },
};
const jiInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const rampHub = new THREE.Vector3();
const RAMP_UNLOAD = 0.05 * JIMNY.mass * 9.81 * (1 - JIMNY.frontShare) / 2;

export function makeJimnyVehicle(): Vehicle {
  const params = new ParamStore();
  params.applyPreset(JIMNY.preset);
  params.set('aidHdc', 1); // armed for the low-range downhill phase
  return new Vehicle(params, jimnyTerrain, undefined, 'jimny');
}

export function newJimnyCoverage() {
  return {
    steps: 0, shifts: 0, gear: 0, launchKph: 0, shiftKph: 0, stopKph: 0, climbM: 0,
    abs: 0, esp: 0, lsd: 0, governor: 0, hdc: 0, hold: 0, rampLift: 0,
  };
}
type JimnyCoverage = ReturnType<typeof newJimnyCoverage>;

function resetJimnyCoverage(c: JimnyCoverage): void {
  c.steps = c.shifts = c.gear = c.launchKph = c.shiftKph = c.stopKph = c.climbM = 0;
  c.abs = c.esp = c.lsd = c.governor = c.hdc = c.hold = c.rampLift = 0;
}

function shiftJimny(v: Vehicle, mode: TransferMode): void {
  if (v.requestTransfer(mode) !== 'ok') {
    throw new Error(`Jimny gauntlet: ${v.transferMode} → ${mode} refused at ${v.velocity.length()} m/s`);
  }
}

function launchJimny(v: Vehicle, kph: number): void {
  const speed = kph / 3.6;
  v.velocity.set(0, 0, speed);
  for (let i = 0; i < 4; i++) v.cornerStates[i].wheelOmega = speed / JIMNY.wheelRadius;
}

/** Fixed 30 s. The resets join short fixtures; no setup steps are skipped in reporting. */
export function runJimnyGauntlet(v: Vehicle, c: JimnyCoverage, onSecond: ((v: Vehicle) => void) | null): void {
  jimnyTerrain.grade = 0;
  jimnyTerrain.dirt = jimnyTerrain.twist = jimnyTerrain.ramp = false;
  v.setSpawn(0, 0);
  shiftJimny(v, 0);

  for (let i = 0; i < JIMNY_SUBSTEPS; i++) {
    let throttle = 0, brake = 0, steer = 0;
    if (i < 4500) {
      if (i >= 300) throttle = 1;
    } else if (i < 5550) {
      // 100–0 ABS stop, engaging 4H once below the on-the-move shift limit.
      if (i === 4500) c.launchKph = v.telemetry.speedKph;
      if (v.transferMode === 0 && v.telemetry.speedKph < 95) {
        c.shiftKph = v.telemetry.speedKph;
        shiftJimny(v, 1);
      }
      if (v.transferMode === 1 && v.telemetry.speedKph < 0.8) {
        c.stopKph = v.telemetry.speedKph;
        shiftJimny(v, 2);
      }
      // Ease off at walking pace: a full pedal there would select reverse.
      if (v.transferMode !== 2) brake = v.telemetry.speedKph > 4 ? 1 : 0.45;
    } else if (i < 5850) {
      if (i === 5550) {
        shiftJimny(v, 0);
        launchJimny(v, 80);
      }
      steer = 0.8 * Math.sin(2 * Math.PI * 0.7 * (i - 5550) * DT_PHYS);
    } else if (i < 6630) {
      if (i === 5850) {
        jimnyTerrain.grade = 0.4;
        jimnyTerrain.dirt = true;
        v.setSpawn(0, 0);
        shiftJimny(v, 2);
      }
      throttle = 1;
    } else if (i < 6900) {
      if (i === 6630) {
        c.climbM = v.position.z;
        jimnyTerrain.grade = 0;
        jimnyTerrain.dirt = false;
        jimnyTerrain.twist = true;
        v.setSpawn(0, 0);
      }
      throttle = i < 6700 ? 0.4 : 0;
    } else if (i < 7500) {
      if (i === 6900) {
        jimnyTerrain.twist = false;
        jimnyTerrain.grade = -0.3;
        jimnyTerrain.dirt = true;
        v.setSpawn(0, 0);
        launchJimny(v, 10);
      }
    } else if (i < 8100) {
      if (i === 7500) {
        jimnyTerrain.grade = 0.08;
        jimnyTerrain.dirt = false;
        v.setSpawn(0, 0);
      }
      brake = i < 7950 ? 0.4 : 0;
    } else {
      if (i === 8100) {
        jimnyTerrain.grade = 0;
        jimnyTerrain.ramp = true;
        v.setSpawn(0, 0);
        shiftJimny(v, 1);
      }
      if (i >= 8250) throttle = Math.max(0, Math.min(1, 0.25 + 0.8 * (1.2 - v.velocity.z)));
    }
    jiInput.throttle = throttle;
    jiInput.brake = brake;
    jiInput.steer = steer;
    v.step(DT_PHYS, jiInput);
    c.steps++;
    const t = v.telemetry;
    if (i < 4500 && t.gear > c.gear) { if (c.gear > 0) c.shifts++; c.gear = t.gear; }
    if (i >= 4500 && i < 5550 && t.aidAbs === 0) c.abs++;
    if (i >= 5550 && i < 5850 && t.aidEsp === 0) c.esp++;
    if (i >= 6630 && i < 6900 && t.aidTcs === 0) c.lsd++;
    if (i >= 6840 && i < 6900 && (v as unknown as { drivetrainState: { driveTorque: number } }).drivetrainState.driveTorque > 0) c.governor++;
    if (i >= 6900 && i < 7500 && t.hdcActive === 0) c.hdc++;
    if (i >= 7950 && i < 8100 && t.aidHsa === 0) c.hold++;
    if (i >= 8250 && v.cornerStates[1].tireLoad < RAMP_UNLOAD) {
      const fl = v.corners[0];
      rampHub.set(fl.x, fl.yStatic + v.cornerStates[0].s, fl.z).applyQuaternion(v.quaternion).add(v.position);
      c.rampLift = Math.max(c.rampLift, jimnyTerrain.heightAt(rampHub.x, rampHub.z));
    }
    if (onSecond !== null && c.steps % 300 === 0) onSecond(v);
  }
}

export function runJimnyWorkload(report: (name: string, ok: boolean, detail?: string) => void): void {
  const gc = (globalThis as { gc?: () => void }).gc;
  if (typeof gc !== 'function') {
    report('J25 Jimny exposed GC', false, 'requires --expose-gc');
    return;
  }
  try {
    const pin = new Function('fn', '%NeverOptimizeFunction(fn)');
    pin(runJimnyGauntlet);
    pin(resetJimnyCoverage);
    pin(runJimnyWorkload);
  } catch {
    report('J25 Jimny JIT pinning', false, 'requires --allow-natives-syntax');
    return;
  }

  const v = makeJimnyVehicle();
  const c = newJimnyCoverage();
  const deltas = new Float64Array(3);
  for (let i = 0; i < 12; i++) {
    resetJimnyCoverage(c);
    runJimnyGauntlet(v, c, null);
  }
  let settled = false;
  for (let cycle = 0; cycle < 10; cycle++) {
    resetJimnyCoverage(c);
    gc3(gc);
    const before = process.memoryUsage().heapUsed;
    runJimnyGauntlet(v, c, null);
    gc3(gc);
    const delta = process.memoryUsage().heapUsed - before;
    if (cycle >= 2 && delta === 0) { settled = true; break; }
  }

  // First repetition is an unmeasured mirror. Keep reporting out of all windows.
  for (let rep = -1; rep < deltas.length; rep++) {
    resetJimnyCoverage(c);
    gc3(gc);
    const before = process.memoryUsage().heapUsed;
    runJimnyGauntlet(v, c, null);
    gc3(gc);
    const delta = process.memoryUsage().heapUsed - before;
    if (rep >= 0) deltas[rep] = delta;
  }
  report('J25 Jimny warmup: steady heap', settled);
  for (let rep = 0; rep < deltas.length; rep++) {
    report(`J25 Jimny rep ${rep + 1}: zero heap delta`, deltas[rep] === 0,
      `Δ=${deltas[rep]} B, ${c.steps} substeps`);
  }
  report('J25 Jimny gauntlet exercises the intended paths',
    c.steps === JIMNY_SUBSTEPS && c.launchKph >= 100 && c.shifts >= 2 &&
      c.shiftKph > 1 && c.stopKph > 0 && c.stopKph < 1 && c.climbM > 1 &&
      c.abs > 0 && c.esp > 0 && c.lsd > 0 && c.governor > 0 && c.hdc > 0 && c.hold > 0 && c.rampLift >= 0.3,
    `0–${c.launchKph.toFixed(2)} km/h, shifts=${c.shifts}, 4H@ ${c.shiftKph.toFixed(2)} km/h, ` +
      `4L@ ${c.stopKph.toFixed(2)} km/h, climb=${c.climbM.toFixed(2)} m, ` +
      `ABS=${c.abs}, ESP=${c.esp}, LSD=${c.lsd}, governor=${c.governor}, HDC=${c.hdc}, hold=${c.hold} substeps, ` +
      `ramp lift with opposite tyre unloaded=${(c.rampLift * 1000).toFixed(0)} mm`);
}
