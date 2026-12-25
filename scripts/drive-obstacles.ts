import { CHAPTERS } from '../src/world/drive/chapters';
import type { CarId } from '../src/vehicle/cars';
import { LOOSE_OBJECTS, MOST_LUMPS, OBSTACLES, RESTS, featureRelief, obstacleAt, type Obstacle } from '../src/world/drive/features';
import { DRIVE_LENGTH, drivePoint, fords, trailHalfWidth, wrapDistance } from '../src/world/drive/route';
import { DriveTerrain, SHOULDER } from '../src/world/drive/terrain';
import { DT, driveTrail, park, place, turn, type Plan, type Trip } from './drive-driver';

type Report = (name: string, pass: boolean, details: string) => void;
type Kind = Obstacle['kind'];

/** Least number of each group on the lap (spec R2). */
const WANTED: readonly (readonly [string, readonly Kind[], number])[] = [
  ['crossed ruts', ['crossed'], 4], ['stony climbs', ['stones'], 3], ['mud', ['mud'], 5], ['logs and roots', ['logs', 'roots'], 3],
  ['side slopes', ['sideslope'], 2], ['rock steps and slabs', ['ledges', 'slabs'], 2],
];
/** Clear width a car needs beside the centreline [m]: on a single line, and where it may choose between two. */
export const CLEAR = 1.4;
const CLEAR_TWO = 1.9;

/** Drives over one obstacle from a few metres before it; gives up when stuck. */
export function cross(terrain: DriveTerrain, ob: Obstacle, plan: Plan): Trip & { passed: boolean } {
  const length = ob.end - ob.start + 16, trip = driveTrail(terrain, ob.start - 9, length, { retry: false, ...plan });
  return { ...trip, passed: trip.s >= length && trip.resets === 0 };
}

/** Whether a car stopped at (s, o) gets 3 m away in 4L: forwards, else backwards, straight or with the wheel turned. */
export function escapes(terrain: DriveTerrain, s: number, o: number, car: CarId = 'jimny'): 'forward' | 'back' | null {
  for (const steer of [0, 0.6, -0.6]) for (const way of ['forward', 'back'] as const) {
    const v = park(terrain, s, o, 2, undefined, undefined, car), from = v.position.clone();
    const input = { throttle: way === 'forward' ? 1 : 0, brake: way === 'back' ? 1 : 0, steer, handbrake: false };
    for (let i = 0; i < 8 / DT; i++) {
      v.step(DT, input);
      if (i % 60 === 0 && v.position.distanceTo(from) > 3) return way;
    }
  }
  return null;
}

/** Drives a rest stretch at touring speed, clear of the obstacles at both ends. */
export const tour = (terrain: DriveTerrain, rest: (typeof RESTS)[number], car?: CarId): Trip => driveTrail(terrain, rest.start + 6, rest.end - rest.start - 36, { car });

function checkPlan(report: Report): void {
  const counts = WANTED.map(([, kinds]) => OBSTACLES.filter((o) => kinds.includes(o.kind) && (o.kind !== 'stones' || o.climb > 0)).length);
  report('Drive: enough obstacles of every kind', counts.every((n, i) => n >= WANTED[i][2]) && fords.length >= 6,
    `${OBSTACLES.length} obstacles: ${WANTED.map(([name], i) => `${counts[i]} ${name}`).join(', ')}, ${fords.length} fords; ${OBSTACLES.filter((o) => o.side !== 0).length} offer two lines`);

  const views = CHAPTERS.map((c, i) => RESTS.filter((r) => Math.min(r.end, CHAPTERS[i + 1]?.start ?? DRIVE_LENGTH) - Math.max(r.start, c.start) >= 490).length);
  report('Drive: every chapter leaves time to look around', views.every((n) => n >= 2), `stretches of 500 m and more per chapter: ${views.join(' ')}; ${(RESTS.reduce((n, r) => n + r.end - r.start, 0) / 1000).toFixed(1)} km in all`);

  const a = place(), b = place(), wrong: string[] = [];
  OBSTACLES.forEach((ob, i) => {
    if (i > 0 && ob.start < OBSTACLES[i - 1].end + 8) wrong.push(`${ob.start} touches the one before`);
    if (ob.start < 20 || ob.end > DRIVE_LENGTH - 20) wrong.push(`${ob.start} crosses the start`);
    if (ob.kind !== 'cobbles' && fords.some((f) => f.s > ob.start - 15 && f.s < ob.end + 15)) wrong.push(`${ob.start} near a ford`);
    if (CHAPTERS.some((c) => c.spawns.some((s) => s > ob.start - 8 && s < ob.end + 8))) wrong.push(`${ob.start} on a starting place`);
    for (let s = ob.start; s < ob.end; s += 2) if (Math.abs(turn(drivePoint(s, 0, a).yaw, drivePoint(s + 2, 0, b).yaw)) > 2 / 8) { wrong.push(`${ob.start} in a tight bend`); break; }
  });
  // A loose object may stand between lines or beside them, never in the way of the wheels.
  for (const l of LOOSE_OBJECTS) if (Math.abs(l.o) - (l.kind === 'log' ? 0.3 : l.size) < (OBSTACLES[obstacleAt(l.s)].side === 0 ? CLEAR : CLEAR_TWO)) wrong.push(`${l.kind} at ${l.s.toFixed(0)} blocks the trail`);
  report('Drive: obstacles keep off bends, fords, starting places and each other', wrong.length === 0, wrong.length > 0 ? wrong.join('; ') : `${LOOSE_OBJECTS.length} loose boulders and logs beside the lines`);
}

function checkRelief(report: Report): void {
  // Millimetre walks: at a crease the change of slope does not shrink with the step.
  const h = 0.001, slope = (s: number, o: number, ds: number, dq: number): number => Math.abs(featureRelief(s + ds, o + dq) - 2 * featureRelief(s, o) + featureRelief(s - ds, o - dq)) / Math.hypot(ds, dq);
  let creases = 0, left = 0, high = 0, low = 0;
  const walk = (s: number, o: number, ds: number, dq: number, steps: number): void => {
    let a = featureRelief(s, o), b = featureRelief(s + ds, o + dq);
    for (let i = 2; i <= steps; i++) {
      const c = featureRelief(s + i * ds, o + i * dq);
      if (Math.abs(c - 2 * b + a) / h > 0.05 && slope(s + (i - 1) * ds, o + (i - 1) * dq, ds / 8, dq / 8) > 0.04) creases++;
      high = Math.max(high, c); low = Math.min(low, c);
      a = b; b = c;
    }
  };
  for (const ob of OBSTACLES) {
    const s = ob.start + (ob.seed % 7) / 7 * (ob.end - ob.start);
    walk(s, -4, 0, h, 8000);
    walk(ob.start - 0.5, ob.seed % 2 === 0 ? 0.7 : -0.7, h, 0, 3000);
  }
  for (let s = 0; s < DRIVE_LENGTH; s += 0.9) for (const side of [-1, 1]) left = Math.max(left, Math.abs(featureRelief(s, side * (trailHalfWidth(s) + SHOULDER))));
  report('Drive: obstacle relief is smooth and ends on the shoulder', creases === 0 && left === 0 && high < 0.55 && low > -0.75,
    `${creases} creases, ${low.toFixed(2)} to ${high.toFixed(2)} m, ${left} m left at the edge; at most ${MOST_LUMPS} stones per query`);
}

const at = (start: number): Obstacle => {
  const ob = OBSTACLES.find((o) => o.start === start);
  if (ob === undefined) throw new Error(`Drive: no obstacle at ${start}`);
  return ob;
};

/** Places where two driven wheels are not enough. */
export const NEEDS_4WD = [6230, 6345, 11870];

/** Set pieces where a careless driver, in 4H at half throttle on the hard line, gets stuck; and whether 4L carries him over. */
const SET_PIECES: readonly (readonly [number, boolean])[] = [[7970, true], [8690, true], [10225, false], [15650, true]];

function checkLines(terrain: DriveTerrain, report: Report): void {
  const runs = SET_PIECES.map(([s, low]) => {
    const ob = at(s), effort = 0.5;
    return { ob, careless: cross(terrain, ob, { line: 'hard', effort }), line: cross(terrain, ob, { effort }), low: low ? cross(terrain, ob, { line: 'hard', mode: 2, effort }) : null };
  });
  report('Drive: at the set pieces the line and the range matter', runs.every((r) => !r.careless.passed && r.line.passed && (r.low === null || r.low.passed)),
    runs.map((r) => `${r.ob.kind} at ${r.ob.start}: stuck after ${r.careless.s.toFixed(0)} m, good line${r.low === null ? '' : ' or 4L'} passes`).join('; '));

  const tours = [RESTS[0], RESTS[Math.floor(RESTS.length / 2)], RESTS[RESTS.length - 1]].map((r) => tour(terrain, r));
  report('Drive: rest stretches are smooth at touring speed', tours.every((t) => t.mean > 30 / 3.6 && t.shake < 1.3 && t.resets === 0),
    tours.map((t) => `${(t.mean * 3.6).toFixed(0)} km/h, ${t.shake.toFixed(2)} m/s² rms`).join('; '));
}

function checkCrossings(terrain: DriveTerrain, report: Report): void {
  const lifts = [2230, 14320, 18290].map((s) => cross(terrain, at(s), {}));
  report('Drive: crossed ruts leave wheels in the air and let the Jimny through', lifts.every((t) => t.passed && t.crossings[0].hanging >= 2 && t.crossings[0].aloft > 2),
    lifts.map((t) => `${t.crossings[0].hanging} wheels, ${t.crossings[0].aloft.toFixed(1)} s aloft of ${t.crossings[0].time.toFixed(1)} s`).join('; '));

  const two = NEEDS_4WD.map((s) => cross(terrain, at(s), { mode: 0 })), four = NEEDS_4WD.map((s) => cross(terrain, at(s), {}));
  report('Drive: rear drive gets stuck where four-wheel drive passes', two.every((t) => !t.passed) && four.every((t) => t.passed),
    NEEDS_4WD.map((s, i) => `${at(s).kind} at ${s}: 2H stops after ${two[i].s.toFixed(0)} m`).join('; '));

  const worst = four.map((t) => t.crossings[0].worst), ways = worst.map(([s, o]) => escapes(terrain, s, o));
  report('Drive: a car stopped in the worst place gets out', ways.every((w) => w !== null), worst.map(([s], i) => `${s.toFixed(0)} ${ways[i] ?? 'trapped'}`).join(', '));

  const [a, b] = [0, 1].map(() => driveTrail(new DriveTerrain(), wrapDistance(7050), 60));
  report('Drive: the same drive twice ends in the same state', a.end.every((v, i) => v === b.end[i]) && a.time === b.time, `${a.s.toFixed(2)} m in ${a.time.toFixed(2)} s`);
}

export function runDriveObstacles(report: Report): void {
  checkPlan(report);
  checkRelief(report);
  const terrain = new DriveTerrain();
  checkCrossings(terrain, report);
  checkLines(terrain, report);
}
