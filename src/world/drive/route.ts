import { unpack } from './codec';
import type { TrailPoint } from './contract';
import { Curve, CurveIndex, newHit } from './curve';
import { FORDS, ROUTE, ROUTE_COUNT } from './routeData';
import { ROUTE_STEP, ROUTE_UNITS } from './routeFormat';

/** The baked trail: a closed smooth line with height, width and crossfall along it. */

const [x, z, height, half, bank] = ROUTE.map((text, k) => Float64Array.from(unpack(text, ROUTE_COUNT, 0), (v) => v * ROUTE_UNITS[k]));

/** An invisible wall keeps the car this close to the origin along x and z [m]. The trail reaches 2931 m. */
export const DRIVE_BOUND = 3200;
export const trail = new Curve(x, z, ROUTE_STEP, true);
/** One lap [m]. */
export const DRIVE_LENGTH = trail.length;
/** `project` finds the trail within this distance [m]. */
export const TRAIL_REACH = 48;
export const WIDEST_HALF = half.reduce((a, b) => Math.max(a, b), 0);

/** Streams the trail fords, `s` metres along it. */
export const fords: readonly { readonly s: number; readonly stream: number }[] = FORDS.map(([s, stream]) => ({ s, stream }));

export const trailHalfWidth = (s: number): number => trail.value(half, s);
/** Height of the bed at the centreline, before ruts and obstacles [m]. */
export const trailLevel = (s: number): number => trail.value(height, s);
/** Climb in the direction of travel [m/m]. */
export const trailGrade = (s: number): number => trail.rate(height, s);
/** Rise towards the left edge [m/m]. */
export const trailBank = (s: number): number => trail.value(bank, s);

/** Distance along the lap, wrapped into [0, DRIVE_LENGTH). */
export function wrapDistance(s: number): number {
  const r = s % DRIVE_LENGTH;
  return r < 0 ? r + DRIVE_LENGTH : r;
}

/** Place on the trail `s` metres along and `o` to the left. Its height leaves ruts and obstacles out: ask the terrain for the ground. */
export function drivePoint(s: number, o: number, out: TrailPoint): TrailPoint {
  trail.point(s, o, out);
  out.y = trailLevel(s) + trailBank(s) * o;
  out.halfWidth = trailHalfWidth(s);
  return out;
}

const hit = newHit();

/** Distance along the trail nearest to any place. Looks at every knot: for respawns and menus, not for physics. */
export function nearestDistance(px: number, pz: number): number {
  let best = Infinity, knot = 0;
  for (let i = 0; i < ROUTE_COUNT; i++) {
    const d = (x[i] - px) ** 2 + (z[i] - pz) ** 2;
    if (d < best) { best = d; knot = i; }
  }
  trail.refine(px, pz, knot, hit);
  return hit.s;
}

export const trailIndex = (reach: number, cell: number): CurveIndex => new CurveIndex([trail], reach, cell);
