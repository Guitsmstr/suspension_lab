import { drivePoint, trailIndex } from './route';
import { newHit } from './curve';
import { landmarkSights } from './landmarks';
import { FALL_RUN, streamLevel, streams } from './water';

/** Places where the land opens up: nothing may grow into the sight line. Distance along the lap [m], heading [degrees] and half angle. */
const VIEWS: readonly (readonly [number, number | 'ahead', number])[] = [
  [1620, 0, 20], [2840, 330, 20], [3520, 0, 16], [5192, 'ahead', 12], [8340, 330, 22], [9140, 255, 22], [12360, 165, 18], [13320, 90, 24], [14040, 165, 24],
  [15880, 'ahead', 24], [17280, 0, 22], [18920, 15, 22], [20420, 330, 18], [22000, 30, 18], [27440, 'ahead', 16], [27780, 240, 20],
];
/** From this far before a fall the driver sees it, if it is not further than that from the trail [m]. */
const FALL_AHEAD = 34, FALL_BESIDE = 40;

/** Eye over the trail [m], and how far a view is kept open. */
const EYE = 1.6, REACH = 280;

const point = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 };
const wedges = VIEWS.map(([s, heading, half]) => {
  const { x, y, z, yaw } = drivePoint(s, 0, point), a = heading === 'ahead' ? yaw : heading * Math.PI / 180;
  return { x, y: y + EYE, z, fx: Math.sin(a), fz: Math.cos(a), spread: Math.tan(half * Math.PI / 180) };
});

/** Line of sight from the driver's eye to something beside the trail: to the height that must stay in sight, and half the width of it. */
interface Sight { readonly x: number; readonly z: number; readonly eye: number; readonly low: number; readonly wide: number; readonly length: number; readonly fx: number; readonly fz: number }
const sight = (x: number, z: number, eye: number, tx: number, tz: number, low: number, wide: number): Sight => {
  const length = Math.hypot(tx - x, tz - z);
  return { x, z, eye, low, wide, length, fx: (tx - x) / length, fz: (tz - z) / length };
};

/** To the feet of the falls, from before each on either way and from right beside it, and to the landmarks. */
const sights = (() => {
  const beside = trailIndex(FALL_BESIDE, 32), hit = newHit(), foot = { x: 0, z: 0, yaw: 0 };
  return streams.flatMap((stream) => stream.falls.flatMap((f) => {
    stream.curve.point(f.s + FALL_RUN, 0, foot);
    beside.nearest(foot.x, foot.z, hit);
    if (hit.curve < 0) return [];
    const wide = stream.curve.value(stream.half, f.s) + 1.5, low = streamLevel(stream, f.s + FALL_RUN + 1);
    return [-FALL_AHEAD, 0, FALL_AHEAD].map((d) => {
      const { x, y, z } = drivePoint(hit.s + d, 0, point);
      return sight(x, z, y + EYE, foot.x, foot.z, low, wide);
    });
  })).concat(landmarkSights().map((l) => sight(l.x, l.z, l.eye, l.tx, l.tz, l.low, l.wide)));
})();

/** Sight lines by the squares they cross, so that most places ask none [m]. */
const SQUARE = 48, squares = new Map<number, Sight[]>();
const square = (x: number, z: number): number => (Math.floor(x / SQUARE) + 512) * 1024 + Math.floor(z / SQUARE) + 512;
for (const s of sights) {
  const keys = new Set<number>(), room = s.wide + 7;
  for (let d = -room; d <= s.length + room; d += SQUARE / 4) for (let o = -room; o <= room; o += room / 2) keys.add(square(s.x + s.fx * d - s.fz * o, s.z + s.fz * d + s.fx * o));
  for (const key of keys) {
    const list = squares.get(key);
    if (list) list.push(s);
    else squares.set(key, [s]);
  }
}

/** Whether something with its top at height `top` and half width `wide` would stand in one of `VIEWS`. */
export function blocksView(x: number, top: number, z: number, wide: number): boolean {
  for (const w of wedges) {
    const dx = x - w.x, dz = z - w.z, ahead = dx * w.fx + dz * w.fz;
    if (ahead < -6 || ahead > REACH) continue;
    if (Math.abs(dx * w.fz - dz * w.fx) - wide > 7 + Math.max(0, ahead) * w.spread) continue;
    // What stays below the line of sight frames the view from under it.
    if (top > w.y - 0.035 * Math.max(0, ahead)) return true;
  }
  return false;
}

/** Whether a plant that size has to leave the place free: for a view, a fall or a landmark. */
export function opensView(x: number, top: number, z: number, wide: number): boolean {
  if (blocksView(x, top, z, wide)) return true;
  for (const f of squares.get(square(x, z)) ?? []) {
    const dx = x - f.x, dz = z - f.z, ahead = dx * f.fx + dz * f.fz;
    if (ahead < 0 || ahead > f.length + 2) continue;
    if (Math.abs(dx * f.fz - dz * f.fx) - wide < f.wide * ahead / f.length + 0.6 && top > f.eye + (f.low - f.eye) * ahead / f.length + 0.4) return true;
  }
  return false;
}
