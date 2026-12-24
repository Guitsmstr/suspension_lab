import { CARS, type CarId } from '../src/vehicle/cars';
import { CRUISE_MIN, CruiseControl } from '../src/vehicle/cruise';
import { ParamStore } from '../src/vehicle/params';
import { Vehicle, type TransferMode } from '../src/vehicle/vehicle';
import type { Projection, TrailPoint } from '../src/world/drive/contract';
import { OBSTACLES, obstacleAt, type Obstacle } from '../src/world/drive/features';
import { CELL, plantCell, plantSolids } from '../src/world/drive/cells';
import { SPAN, SPANS, fenceSpan, postSolids } from '../src/world/drive/fences';
import { LANDMARKS, landmarkSolids } from '../src/world/drive/landmarks';
import { DRIVE_BOUND, drivePoint, wrapDistance } from '../src/world/drive/route';
import { LINE } from '../src/world/drive/shapes';
import type { DriveTerrain } from '../src/world/drive/terrain';
import { ObstacleField } from '../src/world/obstacles';
import { SwitchableObstacles, SwitchableTerrain } from '../src/world/ring/ringWorld';
import { SolidStore } from '../src/world/solids';
import { enforceTrackBounds } from '../src/world/track';

/** A sensible driver for the Paseo del Cocora: follows the trail, slows for bends and obstacles, backs up when stuck. */

export const DT = 1 / 300;
const HOLD = { throttle: 0, brake: 0.45, steer: 0, handbrake: true };
/** Speed over a full-size obstacle [m/s]. */
const CRAWL: Record<Obstacle['kind'], number> = {
  crossed: 1.7, gully: 2.2, stones: 2.0, ledges: 1.6, slabs: 1.8, mud: 3.6, roots: 2.6, logs: 1.5,
  sideslope: 3, ditch: 2, potholes: 2.8, ripples: 3.6, cobbles: 2.4, moor: 3.4,
};
/**
 * Sideways acceleration a car's driver allows in a bend [m/s²], 2.4 unless
 * listed. The Prado is long and heavy: on a gravel descent braking takes most
 * of the grip of its tyres, and faster it runs wide of the 7 m hairpin.
 */
const BEND_PACE: Partial<Record<CarId, number>> = { prado: 1.4 };
/** A wheel hangs when it carries less than this [N]. */
const HANGING = 60;

export const place = (): TrailPoint => ({ x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 });
export const spot = (): Projection => ({ s: 0, o: 0, distanceSq: Infinity, halfWidth: 0, span: -1 });
export const turn = (a: number, b: number): number => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** One pass over an obstacle. */
export interface Crossing { obstacle: Obstacle; slowest: number; /** Where it was slowest, as `s` and `o`. */ worst: [number, number]; time: number; /** Most wheels in the air at once, and seconds with any. */ hanging: number; aloft: number; pitch: number; roll: number; /** Seconds with the underbody or an axle on the ground. */ scrape: number }
export interface Trip { /** Reached metre, seconds, largest offset beyond the edge [m]. */ s: number; time: number; out: number; resets: number; mean: number; wet: boolean; /** Times it had to back up. */ backed: number; /** Vertical acceleration of the body off the obstacles: root mean square and peak [m/s²]. */ shake: number; jolt: number; /** Where it struck something solid, and how fast [m/s]. */ knocks: { s: number; o: number; speed: number }[]; crossings: Crossing[]; end: number[] }
export interface Plan { /** The car driven; the Jimny by default. */ car?: CarId; mode?: TransferMode; /** Speed on a clear trail [m/s]. */ pace?: number; /** Which of two lines to take. */ line?: 'easy' | 'hard'; /** Offset to hold instead [m]. */ offset?: number; /** Most throttle it gives, for a driver who does not press on when the car slows. */ effort?: number; /** Whether it may back up; without, it gives up when stuck. */ retry?: boolean; /** What stands beside the trail. */ solids?: SolidStore; /** The pace goes to the cruise mode, as a player would choose it, instead of the pedals. */ cruise?: boolean }

/** Cells that a car on the trail between two metres may touch. */
export function cellsAlong(from: number, length: number): readonly (readonly [number, number])[] {
  const out = new Map<string, readonly [number, number]>(), p = place();
  for (let d = 0; d <= length; d += CELL / 3) {
    drivePoint(wrapDistance(from + d), 0, p);
    for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) {
      const cell = [Math.floor(p.x / CELL) + i, Math.floor(p.z / CELL) + j] as const;
      out.set(cell.join(), cell);
    }
  }
  return [...out.values()];
}

/** Everything solid beside a stretch of the trail. */
export function solidsAlong(terrain: DriveTerrain, from: number, length: number): SolidStore {
  const store = new SolidStore();
  for (const [i, j] of cellsAlong(from, length)) store.add(`${i},${j}`, plantSolids(plantCell(terrain, i, j)));
  LANDMARKS.forEach((m, i) => store.add(`landmark-${i}`, landmarkSolids(m)));
  for (let k = Math.floor(from / SPAN); k <= Math.floor((from + length) / SPAN); k++) store.add(`fence-${k}`, postSolids(fenceSpan(terrain, (k + SPANS) % SPANS)));
  return store;
}

/** A car at rest on the trail, headed along it or at `aim`. */
export function park(terrain: DriveTerrain, s: number, o: number, mode: TransferMode, solids: SolidStore | ObstacleField = new ObstacleField(), aim?: { x: number; z: number }, car: CarId = 'jimny'): Vehicle {
  const world = new SwitchableTerrain(), obstacles = new SwitchableObstacles(), params = new ParamStore();
  world.selectCocora(terrain);
  obstacles.cocora = solids;
  params.applyPreset(CARS[car].preset);
  const v = new Vehicle(params, world, obstacles, car), p = drivePoint(wrapDistance(s), o, place());
  v.setSpawn(p.x, p.z, aim === undefined ? p.yaw : Math.atan2(aim.x - p.x, aim.z - p.z));
  if (v.requestTransfer(mode) !== 'ok') throw new Error('Drive: transfer refused');
  for (let i = 0; i < 300; i++) v.step(DT, HOLD);
  return v;
}

/** Offset of the wanted line, reached gently before the obstacle. */
function lineAt(s: number, line: 'easy' | 'hard'): number {
  let o = 0;
  for (const ahead of [0, 5, 10, -4]) {
    const i = obstacleAt(wrapDistance(s + ahead));
    if (i < 0) continue;
    // The hard line of a washout has one pair of wheels in its bed.
    const ob = OBSTACLES[i], hard = line === 'hard', width = ob.kind === 'sideslope' ? 0.3 : ob.kind === 'gully' ? (hard ? 0.65 : 0.75) : LINE;
    o = (hard ? ob.side : -ob.side) * width * (ahead === 0 || ahead === -4 ? 1 : ahead === 5 ? 0.9 : 0.5);
    if (o !== 0) return o;
  }
  return o;
}

/** Drives from metre `from` for `length` metres. */
export function driveTrail(terrain: DriveTerrain, from: number, length: number, plan: Plan = {}): Trip {
  const { car = 'jimny', mode = 1, pace = 11, line = 'easy', offset, effort, retry = true } = plan;
  const v = park(terrain, from, offset ?? 0, mode, plan.solids, undefined, car), q = spot(), p = place();
  const input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  const trip: Trip = { s: 0, time: 0, out: -Infinity, resets: 0, mean: 0, wet: false, backed: 0, shake: 0, jolt: 0, knocks: [], crossings: [], end: [] };
  const lock = CARS[car].preset.steerLock * Math.PI / 180, patience = length / 0.8 + 30, tick = 4 * DT;
  const cruise = new CruiseControl();
  if (plan.cruise) cruise.toggle(0);
  let rides = 0, push = 0, still = 0, back = 0, dodge = 0, open: Crossing | null = null;
  while (trip.s < length && trip.time < patience) {
    terrain.project(v.position.x, v.position.z, q);
    if (q.span < 0) break;
    const gone = wrapDistance(q.s - from);
    if (gone < length + 50) trip.s = gone;
    trip.out = Math.max(trip.out, Math.sqrt(q.distanceSq) - q.halfWidth);
    const r = v.quaternion, yaw = Math.atan2(2 * (r.w * r.y + r.x * r.z), 1 - 2 * (r.y * r.y + r.x * r.x)), speed = v.velocity.x * Math.sin(yaw) + v.velocity.z * Math.cos(yaw);
    // The way ahead decides the pace; the near point decides the wheel.
    let target = pace;
    for (let d = -2; d < 22; d += 3) {
      const near = wrapDistance(q.s + d), room = Math.max(0, d - 2.5), i = obstacleAt(near);
      const bend = Math.abs(turn(drivePoint(near, 0, p).yaw, drivePoint(wrapDistance(near + 3), 0, p).yaw)) / 3;
      let safe = Math.sqrt((BEND_PACE[car] ?? 2.4) / Math.max(0.01, bend));
      if (i >= 0) safe = Math.min(safe, CRAWL[OBSTACLES[i].kind] / OBSTACLES[i].size);
      target = Math.min(target, Math.sqrt(safe * safe + 2 * 1.8 * room));
    }
    const reach = back > 0 ? -4 : 2.6 + 0.45 * Math.max(0, speed), ahead = wrapDistance(q.s + reach);
    drivePoint(ahead, (offset ?? lineAt(ahead, line)) + dodge, p);
    const dx = p.x - v.position.x, dz = p.z - v.position.z;
    input.steer = Math.max(-1, Math.min(1, -Math.atan2(2 * v.wheelbase * (dx * Math.cos(yaw) - dz * Math.sin(yaw)), dx * dx + dz * dz) / lock));
    if (back > 0) {
      input.throttle = 0;
      input.brake = speed < -1.5 ? 0 : 0.6;
      back -= tick;
      if (back <= 0) { push = 0; still = 0; }
    } else {
      push = Math.max(0, Math.min(0.6, push + 0.25 * (target - speed) * tick));
      input.throttle = Math.min(effort ?? (still > 1.5 ? 1 : 0.75), Math.max(0, push + 0.4 * (target - speed)));
      input.brake = Math.min(0.6, Math.max(0, 0.4 * (speed - target - 0.25)));
      if (input.brake > 0) push = 0;
      still = speed < 0.25 ? still + tick : 0;
      if (still > 6) {
        if (!retry || trip.backed === 12) break;
        trip.backed++;
        back = 3;
        dodge = [0.5, -0.5, 0.9, -0.9, 0][trip.backed % 5];
      } else if (dodge !== 0 && obstacleAt(q.s) < 0) dodge = 0;
    }
    // Input holds for four steps, near the frame rate of the game.
    const rise = v.velocity.y;
    if (cruise.active) cruise.target = Math.max(CRUISE_MIN, Math.round(target * 3.6));
    const pedals = cruise.active && back <= 0;
    if (pedals) input.throttle = input.brake = 0;
    for (let i = 0; i < 4; i++) {
      v.step(DT, pedals ? cruise.step(DT, input, speed) : input);
      enforceTrackBounds(v, DRIVE_BOUND);
    }
    trip.time += tick;
    const knock = v.takeImpact();
    if (knock > 0) trip.knocks.push({ s: q.s, o: q.o, speed: knock });
    let hanging = 0;
    for (const w of v.trailWheels) { trip.wet ||= w.immersion > 0; if (w.normalLoad < HANGING) hanging++; }
    const i = obstacleAt(q.s);
    if (i < 0) {
      open = null;
      const jolt = Math.abs(v.velocity.y - rise) / tick;
      trip.shake += jolt * jolt;
      trip.jolt = Math.max(trip.jolt, jolt);
      rides++;
      continue;
    }
    if (open === null || open.obstacle !== OBSTACLES[i]) trip.crossings.push(open = { obstacle: OBSTACLES[i], slowest: Infinity, worst: [0, 0], time: 0, hanging: 0, aloft: 0, pitch: 0, roll: 0, scrape: 0 });
    open.time += tick;
    if (Math.abs(speed) < open.slowest) { open.slowest = Math.abs(speed); open.worst = [q.s, q.o]; }
    open.hanging = Math.max(open.hanging, hanging);
    if (hanging > 0) open.aloft += tick;
    // Against the horizon, so the grade counts.
    const lean = (x: number, y: number, z: number): number => Math.abs(Math.asin(2 * (x * y + z * r.w))) * 180 / Math.PI;
    open.pitch = Math.max(open.pitch, lean(-r.y, r.z, r.x));
    open.roll = Math.max(open.roll, lean(r.x, r.y, r.z));
    if (touches(terrain, v)) open.scrape += tick;
  }
  trip.shake = Math.sqrt(trip.shake / Math.max(1, rides));
  trip.resets = v.resetCount;
  trip.mean = trip.s / trip.time;
  trip.end = [...v.position.toArray(), ...v.quaternion.toArray(), ...v.velocity.toArray()];
  return trip;
}

function touches(terrain: DriveTerrain, v: Vehicle): boolean {
  if (v.housingLoad[0] > 0 || v.housingLoad[1] > 0) return true;
  return v.chassisContacts.some((c) => { const p = c.clone().applyQuaternion(v.quaternion).add(v.position); return terrain.heightAt(p.x, p.z) > p.y; });
}
