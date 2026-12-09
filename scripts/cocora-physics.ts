import { Quaternion, Vector3 } from 'three';
import { CARS } from '../src/vehicle/cars';
import { ParamStore } from '../src/vehicle/params';
import { TrailResistance } from '../src/vehicle/trailResistance';
import { Vehicle } from '../src/vehicle/vehicle';
import { MATERIALS } from '../src/world/cocora/materials';
import {
  CELL_SIZE, COCORA_BOUND, COCORA_SPAWN, GRADE, MAX_CANDIDATES, PATCHES, ROUTE_LENGTH,
  SHOULDER, SPANS, WATER_Y, corridorHeight, gradeHeight, hillsHeight, projectSpan, routePoint,
  type Projection, type RoutePoint,
} from '../src/world/cocora/route';
import { CocoraTerrain } from '../src/world/cocora/terrain';
import { ObstacleField } from '../src/world/obstacles';
import { SwitchableObstacles, SwitchableTerrain } from '../src/world/ring/ringWorld';
import type { TrailKind, TrailSurfaceInfo } from '../src/world/surface';

declare const process: { memoryUsage(): { heapUsed: number } };
type Report = (name: string, pass: boolean, details: string) => void;
const DT = 1 / 300;
const IDLE = { throttle: 0, brake: 0, steer: 0, handbrake: false };
// Full service brake at rest requests reverse, not a parking hold.
const BRAKE = { ...IDLE, brake: 0.45, handbrake: true };
const KINDS: readonly TrailKind[] = ['mud', 'rock', 'gravel', 'shallowWater'];
const newSurface = (): TrailSurfaceInfo => ({ kind: 'mud', mu: NaN, rolling: NaN, waterDrag: NaN, depth: NaN, groundY: NaN });
const newPoint = (): RoutePoint => ({ x: 0, z: 0, yaw: 0, halfWidth: 0 });

function checkIndex(trail: CocoraTerrain, report: Report): void {
  const out = newSurface();
  const p: Projection = { s: 0, o: 0, distanceSq: Infinity, halfWidth: 0, span: -1 };
  const point = newPoint();
  let probes = 0;
  let mismatches = 0;
  let maxDepth = 0;
  let visited = 0;
  const probe = (x: number, z: number): void => {
    p.distanceSq = Infinity;
    p.span = -1;
    // Exhaustive geometry, no grid or candidate bounds. Material footprints
    // are tested in world coordinates on their straight authored spans.
    for (let i = 0; i < SPANS.length; i++) projectSpan(i, x, z, point, p);
    const d = Math.sqrt(p.distanceSq);
    const hill = hillsHeight(x, z);
    const t = Math.max(0, Math.min(1, (p.halfWidth + SHOULDER - d) / SHOULDER));
    const h = d <= p.halfWidth ? corridorHeight(p.s, p.o)
      : t === 0 ? hill : hill + (corridorHeight(p.s, p.o) - hill) * (t * t * (3 - 2 * t));
    let kind: TrailKind = 'gravel';
    let depth = 0;
    for (const patch of PATCHES) {
      const a = routePoint(patch.start, 0, newPoint());
      const b = routePoint(patch.end, 0, newPoint());
      if (Math.abs(x - a.x) > patch.halfWidth || z < a.z || z >= b.z) continue;
      if (patch.kind === 'shallowWater') {
        depth = Math.max(0, WATER_Y - h);
        if (depth > 0) kind = patch.kind;
      } else if (kind === 'gravel') kind = patch.kind;
    }
    trail.surfaceInfoAt(x, z, out);
    const m = MATERIALS[kind];
    if (out.kind !== kind || out.mu !== m.mu || out.rolling !== m.rolling || out.waterDrag !== m.waterDrag
      || Math.abs(out.depth - depth) > 1e-12 || Math.abs(out.groundY - h) > 1e-12 || out.groundY !== trail.heightAt(x, z)) mismatches++;
    visited |= 1 << KINDS.indexOf(out.kind);
    maxDepth = Math.max(maxDepth, out.depth);
    probes++;
  };
  for (let z = -COCORA_BOUND; z <= COCORA_BOUND; z += 1) {
    for (let x = -COCORA_BOUND; x <= COCORA_BOUND; x += 1) probe(x, z);
  }
  for (let s = 0; s <= ROUTE_LENGTH; s += 0.125) {
    for (let o = -4.125; o <= 4.125; o += 0.125) {
      routePoint(s, o, point);
      probe(point.x, point.z);
    }
  }
  for (let m = -13; m <= 13; m++) {
    for (let z = -100; z <= 100; z += 0.5) {
      probe(m * CELL_SIZE - 1e-7, z);
      probe(m * CELL_SIZE + 1e-7, z);
      probe(z, m * CELL_SIZE - 1e-7);
      probe(z, m * CELL_SIZE + 1e-7);
    }
  }
  for (const patch of PATCHES) {
    for (const s of [patch.start - 1e-6, patch.start, patch.start + 1e-6, patch.end - 1e-6, patch.end, patch.end + 1e-6, (patch.start + patch.end) / 2]) {
      for (const o of [0, ...[-1, 1].flatMap((sign) => [-1e-6, 0, 1e-6].map((e) => sign * (patch.halfWidth + e)))]) {
        routePoint(s, o, point);
        probe(point.x, point.z);
      }
    }
  }
  report('Cocora indexed terrain and material match exhaustive authored oracle', mismatches === 0 && visited === 15
    && trail.maxCandidates <= MAX_CANDIDATES && maxDepth <= 0.30,
  `${probes} probes, ${mismatches} mismatches, all materials mask=${visited}, ${trail.maxCandidates}/${MAX_CANDIDATES} candidates/cell, maximum water depth=${maxDepth.toFixed(3)} m`);
}

function checkGeometry(trail: CocoraTerrain, report: Report): void {
  const p = newPoint();
  const a = newPoint();
  const b = newPoint();
  const out = newSurface();
  const normal = new Vector3();
  const nextNormal = new Vector3();
  let worstSeam = 0;
  let worstNormalJump = 0;
  let minNormalY = 1;
  let minNormalStation = 0;
  let minNormalOffset = 0;
  let wetTicks = 0;
  let wetRuns = 0;
  let wet = false;
  const water = PATCHES[2];
  for (let i = 0; i <= (water.end - water.start) * 100; i++) {
    routePoint(water.start + i / 100, 0, p);
    trail.surfaceInfoAt(p.x, p.z, out);
    if (out.depth > 0) {
      wetTicks++;
      if (!wet) wetRuns++;
    }
    wet = out.depth > 0;
  }
  // The plane/bed intersection is dry, with positive depth immediately inside.
  let dryS = water.start;
  let wetS = water.start + 1.5;
  while (wetS - dryS > 1e-8) {
    routePoint((dryS + wetS) / 2, 0, p);
    trail.surfaceInfoAt(p.x, p.z, out);
    if (out.depth > 0) wetS = (dryS + wetS) / 2;
    else dryS = (dryS + wetS) / 2;
  }
  routePoint(dryS, 0, p);
  trail.surfaceInfoAt(p.x, p.z, out);
  const dry = out.kind === 'gravel' && out.depth === 0 && out.waterDrag === 0;
  routePoint(wetS, 0, p);
  trail.surfaceInfoAt(p.x, p.z, out);
  const wetEdge = out.kind === 'shallowWater' && out.depth > 0 && out.depth < 1e-8;
  for (const s of [...SPANS.slice(1).map((span) => span.s), ...GRADE.flatMap((g) => [g.toe, g.start, g.end, g.apron])]) {
    for (let o = -4; o <= 4; o += 0.1) {
      routePoint(s - 1e-5, o, a);
      routePoint(s + 1e-5, o, b);
      worstSeam = Math.max(worstSeam, Math.abs(trail.heightAt(a.x, a.z) - trail.heightAt(b.x, b.z)));
      trail.normalAt(a.x, a.z, normal);
      trail.normalAt(b.x, b.z, nextNormal);
      const ny = Math.min(normal.y, nextNormal.y);
      worstNormalJump = Math.max(worstNormalJump, normal.distanceTo(nextNormal));
      if (ny < minNormalY) {
        minNormalY = ny;
        minNormalStation = s;
        minNormalOffset = o;
      }
    }
  }
  const grade = GRADE.every((g) => Math.abs((gradeHeight(g.end) - gradeHeight(g.start)) / (g.end - g.start) - g.slope) < 1e-12);
  const flat = [-2, 0, 2].every((x) => [-3, 0, 3].every((z) => trail.heightAt(COCORA_SPAWN.x + x, COCORA_SPAWN.z + z) === 0));
  report('Cocora analytic grades, apron, seams and dry shore', grade && flat && worstSeam < 1e-4 && minNormalY > 0.25
    && worstNormalJump < 1e-3 && wetTicks >= 400 && wetRuns === 1 && dry && wetEdge && ROUTE_LENGTH >= 150 && ROUTE_LENGTH <= 220,
  `route ${ROUTE_LENGTH.toFixed(2)} m; 40% × 9 m, −30% × 13 m; seam Δ≤${(worstSeam * 1000).toFixed(3)} mm, normal Δ≤${worstNormalJump.toExponential(2)}, min seam normal y=${minNormalY.toFixed(3)} at ${minNormalStation.toFixed(2)}/${minNormalOffset.toFixed(2)}, wet centerline ${(wetTicks / 100).toFixed(2)} m`);

  // Every centerline point is within 0.05 m of a probe. Subtract twice
  // that uncertainty and two maximum widths including the shoulders.
  const spacing = 0.10;
  const samples = SPANS.map((span) => {
    const divisions = Math.ceil(span.length / spacing);
    return Array.from({ length: divisions + 1 }, (_, i) => routePoint(span.s + span.length * i / divisions, 0, newPoint()));
  });
  let gap = Infinity;
  const maxWidth = Math.max(...SPANS.map((span) => span.halfWidth));
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 2; j < samples.length; j++) {
      for (const a of samples[i]) {
        for (const b of samples[j]) gap = Math.min(gap, Math.hypot(a.x - b.x, a.z - b.z));
      }
    }
  }
  gap -= spacing + 2 * (maxWidth + SHOULDER);
  report('Cocora non-neighboring shoulders are disjoint', gap > 0, `conservative separation ≥${gap.toFixed(3)} m`);
}

function checkResistance(report: Report): void {
  const resistance = new TrailResistance();
  const force = new Vector3();
  const torque = new Vector3();
  const forceApp = new Vector3();
  const position = new Vector3(0, 0.6, 0);
  const velocity = new Vector3();
  const omega = new Vector3();
  const up = new Vector3(0, 1, 0);
  const heading = new Vector3(0, 0, 1);
  const qInv = new Quaternion();
  const mass = 1050;
  const inertia = new Vector3(650, 800, 290);
  const solve = (speed: number, rolling: number, depth: number, load: number, count = 1): number => {
    velocity.set(0, 0, speed);
    force.set(0, 0, 0);
    torque.set(0, 0, 0);
    forceApp.set(0, 0, 0);
    resistance.clear();
    for (let i = 0; i < count; i++) {
      resistance.addWheel(i % 2 === 0 ? -0.7 : 0.7, 0, i < 2 ? 1.1 : -1.1, 0, heading,
        load, rolling, MATERIALS.shallowWater.waterDrag, depth, position, velocity, omega, up, qInv, 1 / mass, 0, inertia, DT);
    }
    resistance.apply(force, torque, forceApp, velocity, up, 1 / mass, 0, DT);
    return force.z;
  };
  const dry = solve(4, 0.028, 0, 2500);
  const wet = solve(4, 0.028, 0.2, 2500);
  const deep = solve(4, 0.028, 0.27, 2500);
  const faster = solve(6, 0.028, 0.2, 2500);
  const reverse = solve(-4, 0.028, 0.2, 2500);
  const near = 1e-7;
  const cappedForward = solve(near, 0.1, 0.25, 9000, 4);
  const cappedReverse = solve(-near, 0.1, 0.25, 9000, 4);
  report('Cocora resistance magnitude, direction, no load and impulse bounds', Math.abs(dry + 70) < 1e-9
    && Math.abs(wet + 902) < 1e-9 && reverse === -wet && deep < wet && faster < wet && solve(4, 0.04, 0, 0) === 0
    && cappedForward < 0 && cappedReverse > 0 && near + cappedForward * DT / mass >= 0 && -near + cappedReverse * DT / mass <= 0,
  `dry=${dry.toFixed(1)} N, wet=${wet.toFixed(1)} N, reverse=${reverse.toFixed(1)} N, deeper=${deep.toFixed(1)} N, faster=${faster.toFixed(1)} N`);
}

function checkCoasts(report: Report): void {
  // Match grip and geometry. Vary only one resistance input at a time.
  const delegate = new SwitchableTerrain();
  const params = new ParamStore();
  let rolling = 0;
  let depth = 0;
  delegate.selectCocora({
    heightAt: () => 0,
    normalAt: (_x, _z, out) => out.set(0, 1, 0),
    surfaceInfoAt: (_x, _z, out) => {
      out.kind = depth > 0 ? 'shallowWater' : 'gravel';
      out.mu = MATERIALS.gravel.mu;
      out.rolling = rolling;
      out.waterDrag = depth > 0 ? MATERIALS.shallowWater.waterDrag : 0;
      out.depth = depth;
      out.groundY = 0;
    },
  });
  const v = new Vehicle(params, delegate, undefined, 'sport');
  const coast = (sign: number, rr: number, water: number): number => {
    rolling = rr;
    depth = water;
    v.setSpawn(0, 0);
    for (let i = 0; i < 600; i++) v.step(DT, IDLE);
    v.velocity.z = 5 * sign;
    for (const c of v.cornerStates) c.wheelOmega = v.velocity.z / v.wheelRadius;
    const start = v.position.z;
    for (let i = 0; i < 600; i++) v.step(DT, IDLE);
    return sign * (v.position.z - start);
  };
  const coastBand = (sign: number): number[] => [coast(sign, 0.018, 0), coast(sign, 0.045, 0),
    coast(sign, 0.018, 0.10), coast(sign, 0.018, 0.23)];
  const forward = coastBand(1);
  const reverse = coastBand(-1);
  report('Cocora matched unpowered coast shortens with rolling resistance and depth in both directions',
    [forward, reverse].every(([low, high, shallow, deep]) => deep > 0 && low > high && low > shallow && shallow > deep),
    `forward ${forward.map((n) => n.toFixed(3)).join('/')} m; reverse ${reverse.map((n) => n.toFixed(3)).join('/')} m (low/high rolling, shallow/deep)`);
}

function checkWheels(trail: CocoraTerrain, report: Report): void {
  const delegate = new SwitchableTerrain();
  delegate.selectCocora(trail);
  const params = new ParamStore();
  params.applyPreset(CARS.jimny.preset);
  const v = new Vehicle(params, delegate, undefined, 'jimny');
  const p = newPoint();
  const cfg = (v as unknown as { cornerTireCfg: readonly { mu: number }[] }).cornerTireCfg;
  const matchingGrip = (): boolean => v.trailWheels.every((w, i) => w.kind !== null && cfg[i].mu
    === params.values.tireMu * MATERIALS[w.kind].mu * (w.kind === 'mud' ? 1.60 : 1));
  // Park at the patch's lateral edge: opposite wheels of each axle must not
  // share a material. Then cross a longitudinal edge under motion.
  routePoint(53, 1.9, p);
  v.setSpawn(p.x, p.z, p.yaw);
  v.step(DT, IDLE);
  const kinds = v.trailWheels.map((w) => w.kind);
  let grip = matchingGrip();
  const mixed = kinds[0] !== kinds[1] && kinds[2] !== kinds[3] && kinds.includes('rock') && kinds.includes('gravel');
  const reuse = v.trailWheels[0];
  routePoint(49.1, 0, p);
  v.setSpawn(p.x, p.z, p.yaw);
  v.step(DT, IDLE);
  const frontRear = v.trailWheels.slice(0, 2).every((w) => w.kind === 'rock') && v.trailWheels.slice(2).every((w) => w.kind === 'gravel');
  v.velocity.z = 4;
  for (const c of v.cornerStates) c.wheelOmega = v.velocity.z / v.wheelRadius;
  let crossings = 0;
  let immediate = true;
  const out = newSurface();
  const previous = v.trailWheels.map((w) => w.kind);
  for (let tick = 0; tick < 180; tick++) {
    v.step(DT, IDLE);
    grip &&= matchingGrip();
    for (let i = 0; i < 4; i++) {
      const w = v.trailWheels[i];
      trail.surfaceInfoAt(w.x, w.z, out);
      immediate &&= out.kind === w.kind;
      if (previous[i] !== w.kind) crossings++;
      previous[i] = w.kind;
    }
  }
  routePoint(165, 0, p);
  v.setSpawn(p.x, p.z, p.yaw);
  v.position.y += 1;
  v.step(DT, IDLE);
  const airborne = v.trailWheels.every((w) => w.kind === 'shallowWater' && w.depth > 0 && w.immersion === 0 && w.normalLoad === 0);
  for (let i = 0; i < 600; i++) v.step(DT, BRAKE);
  const submerged = v.trailWheels.every((w) => w.depth > 0 && w.immersion > 0 && w.immersion <= w.depth);
  v.setSpawn(COCORA_SPAWN.x, COCORA_SPAWN.z);
  v.step(DT, IDLE);
  const dry = v.trailWheels.every((w) => w.kind === 'gravel' && w.depth === 0 && w.immersion === 0);
  routePoint(20, 0, p);
  v.setSpawn(p.x, p.z, p.yaw);
  v.step(DT, IDLE);
  grip &&= v.trailWheels.every((w) => w.kind === 'mud') && matchingGrip();
  report('Cocora wheel memo isolates mixed axles, ford immersion and dry transitions',
    mixed && frontRear && immediate && crossings >= 2 && airborne && submerged && dry && grip && reuse === v.trailWheels[0],
    `mixed axle ${kinds.join('/')}; ${crossings} crossings, step-local=${immediate}, per-wheel grip=${grip}, airborne dry=${airborne}, all four immersed=${submerged}, dry after ford=${dry}`);
}

interface Workload {
  vehicles: Vehicle[];
  start: RoutePoint[];
  coverage: Int32Array;
  trail: CocoraTerrain;
  input: typeof IDLE;
  peak: number;
  minQueries: number;
  maxQueries: number;
  wetMask: number;
}

function prepare(w: Workload): void {
  w.coverage.fill(0);
  w.peak = w.maxQueries = w.wetMask = 0;
  w.minQueries = Infinity;
  for (let i = 0; i < w.vehicles.length; i++) {
    const v = w.vehicles[i];
    const p = w.start[i];
    v.setSpawn(p.x, p.z, p.yaw);
    for (let j = 0; j < 600; j++) v.step(DT, BRAKE);
  }
}

function measureSteps(w: Workload): void {
  for (let i = 0; i < w.vehicles.length; i++) {
    const v = w.vehicles[i];
    for (let j = 0; j < 2250; j++) {
      const before = w.trail.evals;
      const queries = w.trail.queries;
      const speed = v.velocity.z;
      w.input.throttle = speed < 0.24 ? 0.20 : 0;
      w.input.brake = speed > 0.34 ? 0.35 : 0;
      v.step(DT, w.input);
      w.peak = Math.max(w.peak, w.trail.evals - before);
      w.minQueries = Math.min(w.minQueries, w.trail.queries - queries);
      w.maxQueries = Math.max(w.maxQueries, w.trail.queries - queries);
      for (let k = 0; k < 4; k++) {
        const sample = v.trailWheels[k];
        if (sample.normalLoad > 0 && sample.speed > 0.01 && sample.kind !== null) w.coverage[KINDS.indexOf(sample.kind)]++;
        if (sample.immersion > 0 && sample.speed > 0.01) w.wetMask |= 1 << k;
      }
    }
  }
}

function gc3(gc: () => void): void {
  gc();
  gc();
  gc();
}

function checkHeap(trail: CocoraTerrain, report: Report): void {
  const gc = (globalThis as { gc?: () => void }).gc;
  if (typeof gc !== 'function') {
    report('Cocora exposed GC', false, 'requires --expose-gc');
    return;
  }
  try {
    const pin = new Function('fn', '%NeverOptimizeFunction(fn)');
    pin(prepare);
    pin(measureSteps);
    pin(checkHeap);
    pin(gc3);
  } catch {
    report('Cocora harness JIT control', false, 'requires --allow-natives-syntax');
    return;
  }
  const delegate = new SwitchableTerrain();
  const obstacles = new SwitchableObstacles();
  delegate.selectCocora(trail);
  obstacles.cocora = new ObstacleField();
  const params = new ParamStore();
  params.applyPreset(CARS.jimny.preset);
  const w: Workload = {
    vehicles: Array.from({ length: 4 }, () => new Vehicle(params, delegate, obstacles, 'jimny')),
    start: [6, 15.6, 52, 165].map((s) => routePoint(s, 0, newPoint())),
    trail, coverage: new Int32Array(KINDS.length), input: { ...IDLE }, peak: 0, minQueries: 0, maxQueries: 0, wetMask: 0,
  };
  for (const v of w.vehicles) {
    if (v.requestTransfer(2) !== 'ok') throw new Error('Cocora heap fixture could not engage 4L');
  }
  const deltas = new Float64Array(3);
  const coverage = new Int32Array(3 * KINDS.length);
  const peak = new Int32Array(3);
  const queryMin = new Int32Array(3);
  const queryMax = new Int32Array(3);
  const water = new Int32Array(3);
  const resets = new Int32Array(3);
  for (let i = 0; i < 12; i++) {
    prepare(w);
    measureSteps(w);
  }
  let settled = false;
  for (let i = 0; i < 10; i++) {
    prepare(w);
    gc3(gc);
    const before = process.memoryUsage().heapUsed;
    measureSteps(w);
    gc3(gc);
    const delta = process.memoryUsage().heapUsed - before;
    if (i >= 2 && delta === 0) { settled = true; break; }
  }
  for (let rep = -1; rep < deltas.length; rep++) {
    prepare(w);
    const r = w.vehicles.reduce((n, v) => n + v.resetCount, 0);
    gc3(gc);
    const before = process.memoryUsage().heapUsed;
    measureSteps(w);
    gc3(gc);
    const delta = process.memoryUsage().heapUsed - before;
    if (rep < 0) continue;
    deltas[rep] = delta;
    coverage.set(w.coverage, rep * KINDS.length);
    peak[rep] = w.peak;
    queryMin[rep] = w.minQueries;
    queryMax[rep] = w.maxQueries;
    water[rep] = w.wetMask;
    resets[rep] = w.vehicles.reduce((n, v) => n + v.resetCount, 0) - r;
  }
  report('Cocora D8 heap warmup settled', settled, 'production terrain through SwitchableTerrain, staging outside windows');
  for (let rep = 0; rep < deltas.length; rep++) {
    const counts = coverage.subarray(rep * KINDS.length, (rep + 1) * KINDS.length);
    report(`Cocora heap rep ${rep + 1}: 9,000 substeps through the delegate`, deltas[rep] === 0 && counts.every((n) => n > 0)
      && peak[rep] <= 60 && queryMin[rep] === 5 && queryMax[rep] === 5 && water[rep] === 15 && resets[rep] === 0,
    `Δ=${deltas[rep]} B; peak ${peak[rep]}/60 candidates/substep, ${queryMin[rep]}–${queryMax[rep]} queries; moving loaded mud/rock/gravel/water=${counts.join('/')}; moving wet-wheel mask=${water[rep]}; resets=${resets[rep]}`);
  }
}

export function runCocoraPhysics(report: Report): CocoraTerrain {
  const trail = new CocoraTerrain();
  checkIndex(trail, report);
  checkGeometry(trail, report);
  checkResistance(report);
  checkCoasts(report);
  checkWheels(trail, report);
  checkHeap(trail, report);
  return trail;
}