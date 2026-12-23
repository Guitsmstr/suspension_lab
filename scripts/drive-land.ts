import { createHash } from 'node:crypto';
import { Vector3 } from 'three';
import { CARS } from '../src/vehicle/cars';
import { ParamStore } from '../src/vehicle/params';
import { Vehicle } from '../src/vehicle/vehicle';
import { ObstacleField } from '../src/world/obstacles';
import { SwitchableObstacles, SwitchableTerrain } from '../src/world/ring/ringWorld';
import type { TrailSurfaceInfo } from '../src/world/surface';
import { CHAPTERS, chapterAt } from '../src/world/drive/chapters';
import type { Biome, Projection, TrailPoint } from '../src/world/drive/contract';
import { LAND_BOUND, biomeAt, hillHeight, landHeight } from '../src/world/drive/land';
import { DRIVE_LENGTH, TRAIL_REACH, drivePoint, fords, nearestDistance, trailGrade, trailHalfWidth, wrapDistance } from '../src/world/drive/route';
import { DriveTerrain, SHOULDER } from '../src/world/drive/terrain';
import { streamLevel, streams, waterAt } from '../src/world/drive/water';

declare const process: { memoryUsage(): { heapUsed: number } };
declare const gc: (() => void) | undefined;
type Report = (name: string, pass: boolean, details: string) => void;

const DT = 1 / 300;
const HOLD = { throttle: 0, brake: 0.45, steer: 0, handbrake: true };
/** The land and the bare route as baked; a new bake needs a new value. */
const LAND_HASH = 'f65d14f50dd6017b';
/** Chapters whose slopes need hairpins. */
const TIGHT = ['niebla', 'bajada'];

const place = (): TrailPoint => ({ x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 });
const spot = (): Projection => ({ s: 0, o: 0, distanceSq: Infinity, halfWidth: 0, span: -1 });
const answer = (): TrailSurfaceInfo => ({ kind: 'mud', mu: 0, rolling: 0, waterDrag: 0, depth: 0, groundY: 0 });
const turn = (a: number, b: number): number => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;

interface Shape { /** Metre with the tightest bend, by radius, and with the steepest climb. */ hairpin: number; climb: number }

function checkRoute(report: Report): Shape {
  const n = Math.floor(DRIVE_LENGTH), x = new Float64Array(n), z = new Float64Array(n), yaw = new Float64Array(n), p = place();
  for (let i = 0; i < n; i++) { drivePoint(i, 0, p); x[i] = p.x; z[i] = p.z; yaw[i] = p.yaw; }
  report('Drive: one closed lap of 27.5 to 28.5 km', DRIVE_LENGTH >= 27_500 && DRIVE_LENGTH <= 28_500
    && Math.hypot(x[0] - x[n - 1], z[0] - z[n - 1]) < 2 && Math.abs(turn(yaw[n - 1], yaw[0])) < 0.05, `${DRIVE_LENGTH} m`);

  const tightest = [Infinity, Infinity], shape: Shape = { hairpin: 0, climb: 0 };
  let steepest = 0, steepUp = 0, gentle = 0, jump = 0, before = 0;
  for (let i = 0; i < n; i++) {
    const bend = turn(yaw[(i + n - 1) % n], yaw[(i + 1) % n]) / 2, tight = TIGHT.includes(CHAPTERS[chapterAt(i)].id) ? 1 : 0, r = 1 / Math.max(1e-9, Math.abs(bend));
    if (i > 0) jump = Math.max(jump, Math.abs(bend - before));
    before = bend;
    if (r < tightest[tight]) { tightest[tight] = r; if (tight && r < tightest[0]) shape.hairpin = i; }
    const g = trailGrade(i);
    steepest = Math.max(steepest, Math.abs(g));
    if (g > steepUp) { steepUp = g; shape.climb = i; }
    if (Math.abs(g) < 0.12) gentle++;
  }
  report('Drive: bends open enough to drive, tight ones only in the forest and the descent', tightest[1] > 5.9 && tightest[0] > 9.5 && jump < 0.06,
    `radius ${tightest[1].toFixed(1)} m in ${TIGHT.join(' and ')}, ${tightest[0].toFixed(1)} m elsewhere; curvature changes at most ${jump.toFixed(3)} per metre`);
  report('Drive: grades', steepest < 0.35 && gentle / n > 0.7, `steepest ${pct(steepest)}, steepest climb ${pct(steepUp)}, below 12% on ${pct(gentle / n)} of the lap`);

  // Every pair of stretches, through a coarse grid.
  const cell = 40, cells = new Map<number, number[]>(), id = (a: number, b: number): number => a * 4096 + b;
  for (let i = 0; i < n; i += 2) {
    const k = id(Math.floor(x[i] / cell) + 2048, Math.floor(z[i] / cell) + 2048), list = cells.get(k);
    if (list) list.push(i); else cells.set(k, [i]);
  }
  let apart = Infinity, stacked = Infinity;
  for (let i = 0; i < n; i += 2) for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) {
    for (const j of cells.get(id(Math.floor(x[i] / cell) + 2048 + u, Math.floor(z[i] / cell) + 2048 + v)) ?? []) {
      const along = Math.min(j - i, n - j + i);
      if (j <= i || along < 40) continue;
      const d = Math.hypot(x[j] - x[i], z[j] - z[i]), c = chapterAt(i);
      if (c === chapterAt(j) && TIGHT.includes(CHAPTERS[c].id) && along < 900) stacked = Math.min(stacked, d);
      else if (along > 220) apart = Math.min(apart, d);
    }
  }
  report('Drive: stretches keep apart', apart >= 38 && stacked >= 12, `closest ${apart === Infinity ? `over ${cell}` : apart.toFixed(1)} m; hairpin legs ${stacked.toFixed(1)} m`);

  let lost = 0;
  const q = spot(), terrain = new DriveTerrain();
  for (let s = 3; s < DRIVE_LENGTH; s += 37) for (const o of [-4, 0, 3]) {
    drivePoint(s, o, p);
    terrain.project(p.x, p.z, q);
    if (q.span < 0 || Math.abs(q.s - s) > 0.02 || Math.abs(q.o - o) > 0.02 || Math.abs(nearestDistance(p.x, p.z) - s) > 0.02) lost++;
  }
  terrain.project(LAND_BOUND, 0, q);
  report('Drive: projection inverts the trail and lets go beyond its reach', lost === 0 && q.span === -1 && q.distanceSq === Infinity, `${lost} misses; reach ${TRAIL_REACH} m`);
  report('Drive: eight chapters with level places to start', CHAPTERS.length === 8 && CHAPTERS.every((c, i) =>
    c.start < (CHAPTERS[i + 1]?.start ?? DRIVE_LENGTH) && c.spawns.every((s) => chapterAt(s) === i && Math.abs(trailGrade(s)) < (s === c.spawns[0] ? 0.055 : 0.085) && waterAt(drivePoint(s, 0, p).x, p.z) === -Infinity)),
    CHAPTERS.map((c) => `${c.id} ${(c.start / 1000).toFixed(1)}`).join(', '));
  return shape;
}

/** Largest change of slope between neighbouring centimetres on a straight walk. */
function kink(t: DriveTerrain, x: number, z: number, dx: number, dz: number, steps: number): number {
  let a = t.heightAt(x, z), b = t.heightAt(x + dx, z + dz), worst = 0;
  for (let i = 2; i <= steps; i++) {
    const c = t.heightAt(x + i * dx, z + i * dz);
    worst = Math.max(worst, Math.abs(c - 2 * b + a) / 0.01);
    a = b; b = c;
  }
  return worst;
}

function checkGround(t: DriveTerrain, shape: Shape, report: Report): void {
  const p = place(), side = TRAIL_REACH / 6;
  let across = 0, along = 0;
  for (let s = 5; s < DRIVE_LENGTH; s += 233) {
    drivePoint(s, 0, p);
    const c = Math.cos(p.yaw), d = Math.sin(p.yaw);
    across = Math.max(across, kink(t, p.x - side * c, p.z + side * d, 0.01 * c, -0.01 * d, 1600));
    // Along the shoulder, over the borders between knots.
    drivePoint(s, p.halfWidth + SHOULDER / 2, p);
    along = Math.max(along, kink(t, p.x, p.z, 0.01 * d, 0.01 * c, 900));
  }
  // Inside the tightest bend, where the shoulders of its two legs meet.
  drivePoint(shape.hairpin, 0, p);
  let bend = 0;
  for (let k = 0; k < 12; k++) {
    const a = k * Math.PI / 12;
    bend = Math.max(bend, kink(t, p.x - 14 * Math.cos(a), p.z - 14 * Math.sin(a), 0.01 * Math.cos(a), 0.01 * Math.sin(a), 2800));
  }
  report('Drive: ground and normals are continuous over shoulders, knots and hairpins', across < 0.12 && along < 0.12 && bend < 0.12,
    `slope changes per centimetre: across ${across.toFixed(3)}, along ${along.toFixed(3)}, hairpin ${bend.toFixed(3)}`);
}

function checkWater(t: DriveTerrain, report: Report): void {
  let climbs = 0, dry = 0, spills = 0, places = 0;
  const p = place();
  for (const stream of streams) {
    let level = Infinity;
    for (let s = 0; s <= stream.curve.length; s += 1) {
      const y = streamLevel(stream, s);
      if (y > level + 1e-9) climbs++;
      level = y;
      if (s % 12 !== 0) continue;
      places++;
      stream.curve.point(s, 0, p);
      if (Math.max(Math.abs(p.x), Math.abs(p.z)) > 3600) continue;
      if (landHeight(p.x, p.z) >= y) dry++;
      const reach = stream.curve.value(stream.half, s) + stream.curve.value(stream.stones, s) + 0.6;
      for (const o of [-reach, reach]) { stream.curve.point(s, o, p); if (waterAt(p.x, p.z) === -Infinity && landHeight(p.x, p.z) < y) spills++; }
    }
  }
  report('Drive: every stream runs downhill in its bed', climbs === 0 && dry === 0 && spills / places < 0.01, `${streams.length} streams, ${places} places: ${climbs} climb, ${dry} dry, ${spills} without a bank`);

  const out = answer(), depths = fords.map(() => 0);
  let stray = 0;
  for (let s = 0; s < DRIVE_LENGTH; s += 1) for (const o of [-0.8, 0, 0.8]) {
    drivePoint(s, o * trailHalfWidth(s), p);
    t.surfaceInfoAt(p.x, p.z, out);
    if (out.depth <= 0) continue;
    const i = fords.findIndex((f) => Math.abs(f.s - s) < 24);
    if (i < 0) stray++; else depths[i] = Math.max(depths[i], out.depth);
  }
  report('Drive: water crosses the trail only at shallow fords', stray === 0 && depths.every((d) => d > 0.06 && d <= 0.30), `${fords.length} fords, ${depths.map((d) => d.toFixed(2)).join(' ')} m; ${stray} stray`);
}

/** Lowest angle of the skyline seen from the trail [rad]. */
function checkSkyline(t: DriveTerrain, report: Report): void {
  const p = place();
  let lowest = Infinity, where = 0;
  for (let s = 0; s < DRIVE_LENGTH; s += 400) {
    drivePoint(s, 0, p);
    const eye = t.heightAt(p.x, p.z) + 1.6;
    for (let k = 0; k < 72; k++) {
      let high = -1;
      const dx = Math.sin(k * Math.PI / 36), dz = Math.cos(k * Math.PI / 36);
      for (let d = 20; Math.max(Math.abs(p.x + d * dx), Math.abs(p.z + d * dz)) < LAND_BOUND; d += Math.max(20, d * 0.03)) high = Math.max(high, (landHeight(p.x + d * dx, p.z + d * dz) - eye) / d);
      if (high < lowest) { lowest = high; where = s; }
    }
  }
  report('Drive: mountains close the horizon from everywhere on the trail', lowest > 0, `lowest skyline ${(Math.atan(lowest) * 180 / Math.PI).toFixed(1)}° at ${where} m`);
}

/** Beyond the inner land the cover comes from its own grid: it must still follow the relief there. */
function checkFarCover(report: Report): void {
  const b: Biome = { pasture: 0, palms: 0, forest: 0, moor: 0, stones: 0, rock: 0, wet: 0, floor: 0, mist: 0 }, high = [0, 0], low = [0, 0];
  let wrong = 0;
  for (let x = -LAND_BOUND; x <= LAND_BOUND; x += 250) for (let z = -LAND_BOUND; z <= LAND_BOUND; z += 250) {
    biomeAt(x, z, b);
    if (Object.values(b).some((v) => !(v >= 0 && v <= 1))) wrong++;
    if (Math.max(Math.abs(x), Math.abs(z)) < 4100) continue;
    const y = hillHeight(x, z), band = y > 1000 ? high : y < 600 ? low : null;
    if (band) { band[0] += b.moor + b.rock; band[1]++; }
  }
  report('Drive: moor and rock crown the far mountains and leave their valleys', wrong === 0 && high[0] / high[1] > 0.8 && low[0] / low[1] < 0.1, `share ${pct(high[0] / high[1])} above 1000 m, ${pct(low[0] / low[1])} below 600 m; ${wrong} out of range`);
}

function checkCost(t: DriveTerrain, report: Report): void {
  const n = 4096, xs = new Float64Array(n), zs = new Float64Array(n), p = place(), out = answer(), normal = new Vector3();
  // On the trail, on its shoulder and out on the land.
  for (let i = 0; i < n; i++) { drivePoint(i * DRIVE_LENGTH / n, [0, 1.4, -3.2, 5, 20][i % 5], p); xs[i] = p.x; zs[i] = p.z; }
  const run = (): void => { for (let i = 0; i < n; i++) t.surfaceInfoAt(xs[i], zs[i], out); };
  const walk = (): void => { for (let i = 0; i < n; i++) t.normalAt(xs[i], zs[i], normal); };
  for (let i = 0; i < 12; i++) { run(); walk(); }
  let query = Infinity, slope = Infinity;
  for (let i = 0; i < 8; i++) {
    let a = performance.now(); run(); query = Math.min(query, performance.now() - a);
    a = performance.now(); walk(); slope = Math.min(slope, performance.now() - a);
  }
  let heap = Infinity;
  for (let i = 0; i < 6 && heap !== 0; i++) {
    gc?.(); gc?.();
    const before = process.memoryUsage().heapUsed;
    run(); walk();
    gc?.(); gc?.();
    heap = process.memoryUsage().heapUsed - before;
  }
  report('Drive: ground queries are cheap, bounded and allocate nothing', query / n * 1e6 < 2000 && t.maxCandidates <= 16 && (gc === undefined || heap === 0),
    `surface ${(query / n * 1e6).toFixed(0)} ns, normal ${(slope / n * 1e6).toFixed(0)} ns, at most ${t.maxCandidates} knots, heap ${heap} B`);
}

function checkRepeats(t: DriveTerrain, report: Report): void {
  const bytes = new DataView(new ArrayBuffer(8)), binary = new Uint8Array(bytes.buffer), p = place(), other = new DriveTerrain();
  const land = createHash('sha256'), ground = [createHash('sha256'), createHash('sha256')];
  const add = (h: { update(b: Uint8Array): unknown }, v: number): void => { bytes.setFloat64(0, v, true); h.update(binary); };
  for (let i = 0; i < 20_000; i++) add(land, landHeight((i * 137.31) % 7000 - 3500, (i * 91.77) % 7000 - 3500));
  for (let s = 0; s < DRIVE_LENGTH; s += 7) {
    drivePoint(s, 1, p);
    add(land, p.x); add(land, p.y); add(land, p.z);
    [t, other].forEach((g, i) => add(ground[i], g.heightAt(p.x, p.z)));
  }
  const baked = land.digest('hex').slice(0, 16), [a, b] = ground.map((h) => h.digest('hex'));
  report('Drive: the same land and trail on every build', baked === LAND_HASH && a === b, `${baked}, ground ${a === b ? 'equal' : 'differs'} on two builds`);
}

export interface Trip { /** Reached metre, seconds, largest offset beyond the edge [m]. */ s: number; time: number; out: number; resets: number; mean: number; wet: boolean }

/** Drives the Jimny along the centreline from metre `from` for `length` metres, slower in bends. */
export function driveTrail(terrain: DriveTerrain, from: number, length: number, pace = 9): Trip {
  const world = new SwitchableTerrain(), obstacles = new SwitchableObstacles(), params = new ParamStore();
  world.selectCocora(terrain);
  obstacles.cocora = new ObstacleField();
  params.applyPreset(CARS.jimny.preset);
  const v = new Vehicle(params, world, obstacles, 'jimny'), p = drivePoint(wrapDistance(from), 0, place()), q = spot();
  v.setSpawn(p.x, p.z, p.yaw);
  if (v.requestTransfer(1) !== 'ok') throw new Error('Drive: 4H refused');
  for (let i = 0; i < 300; i++) v.step(DT, HOLD);
  const input = { throttle: 0, brake: 0, steer: 0, handbrake: false }, trip: Trip = { s: 0, time: 0, out: -Infinity, resets: 0, mean: 0, wet: false };
  const lock = CARS.jimny.preset.steerLock * Math.PI / 180, patience = length / 1.5 + 10;
  while (trip.s < length && trip.time < patience) {
    terrain.project(v.position.x, v.position.z, q);
    if (q.span < 0) break;
    const gone = wrapDistance(q.s - from);
    if (gone < length + 50) trip.s = gone;
    trip.out = Math.max(trip.out, Math.sqrt(q.distanceSq) - q.halfWidth);
    const r = v.quaternion, yaw = Math.atan2(2 * (r.w * r.y + r.x * r.z), 1 - 2 * (r.y * r.y + r.x * r.x)), speed = v.velocity.x * Math.sin(yaw) + v.velocity.z * Math.cos(yaw);
    // The way ahead decides the pace; the near point decides the wheel.
    let sharp = 0;
    for (let d = 2; d < 18; d += 4) {
      const a = drivePoint(wrapDistance(q.s + d), 0, p).yaw;
      sharp = Math.max(sharp, Math.abs(turn(a, drivePoint(wrapDistance(q.s + d + 4), 0, p).yaw)) / 4);
    }
    const target = Math.min(pace, Math.sqrt(2.4 / Math.max(0.01, sharp)));
    drivePoint(wrapDistance(q.s + 3 + 0.35 * Math.max(0, speed)), 0, p);
    const dx = p.x - v.position.x, dz = p.z - v.position.z;
    input.steer = Math.max(-1, Math.min(1, -Math.atan2(2 * v.wheelbase * (dx * Math.cos(yaw) - dz * Math.sin(yaw)), dx * dx + dz * dz) / lock));
    input.throttle = Math.min(1, Math.max(0, 0.5 * (target - speed)));
    input.brake = Math.min(0.6, Math.max(0, 0.35 * (speed - target - 0.3)));
    // Input holds for four steps, near the frame rate of the game.
    for (let i = 0; i < 4; i++) v.step(DT, input);
    trip.time += 4 * DT;
    trip.wet ||= v.trailWheels.some((w) => w.immersion > 0);
  }
  trip.resets = v.resetCount;
  trip.mean = trip.s / trip.time;
  return trip;
}

function checkDrive(t: DriveTerrain, shape: Shape, report: Report): void {
  const legs: [string, number, number][] = [...CHAPTERS.map((c): [string, number, number] => [c.id, c.spawns[0], 130]),
    ['steepest climb', shape.climb - 60, 120], ['tightest hairpin', shape.hairpin - 40, 80], ['deepest ford', fords[fords.length - 1].s - 40, 80]];
  const trips = legs.map(([, from, length]) => driveTrail(t, from, length));
  report('Drive: the Jimny drives every chapter, the steepest climb, the tightest hairpin and a ford', trips.every((r, i) => r.s >= legs[i][2] && r.out < 0 && r.resets === 0) && trips[trips.length - 1].wet,
    trips.map((r, i) => `${legs[i][0]} ${r.s.toFixed(0)} m at ${(r.mean * 3.6).toFixed(0)} km/h`).join(', '));
}

export function runDriveLand(report: Report): void {
  const terrain = new DriveTerrain(), shape = checkRoute(report);
  checkGround(terrain, shape, report);
  checkWater(terrain, report);
  checkSkyline(terrain, report);
  checkFarCover(report);
  checkCost(terrain, report);
  checkRepeats(terrain, report);
  checkDrive(terrain, shape, report);
}
