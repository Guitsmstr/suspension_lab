import { drivePoint, trailIndex } from './route';
import { newHit } from './curve';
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

/** Sight lines to the falls: from the eye to the foot, and half the width of what is seen. */
const falls = (() => {
  const beside = trailIndex(FALL_BESIDE, 32), hit = newHit(), foot = { x: 0, z: 0, yaw: 0 };
  return streams.flatMap((stream) => stream.falls.flatMap((f) => {
    stream.curve.point(f.s + FALL_RUN, 0, foot);
    beside.nearest(foot.x, foot.z, hit);
    if (hit.curve < 0) return [];
    const wide = stream.curve.value(stream.half, f.s) + 1.5, low = streamLevel(stream, f.s + FALL_RUN + 1);
    // From before it on either way, and from right beside it.
    return [-FALL_AHEAD, 0, FALL_AHEAD].map((d) => {
      const { x, y, z } = drivePoint(hit.s + d, 0, point), length = Math.hypot(foot.x - x, foot.z - z);
      return { x, z, eye: y + EYE, low, wide, length, fx: (foot.x - x) / length, fz: (foot.z - z) / length };
    });
  }));
})();

/** Whether something with its top at height `top` and half width `wide` would stand in a view. */
export function opensView(x: number, top: number, z: number, wide: number): boolean {
  for (const w of wedges) {
    const dx = x - w.x, dz = z - w.z, ahead = dx * w.fx + dz * w.fz;
    if (ahead < -6 || ahead > REACH) continue;
    if (Math.abs(dx * w.fz - dz * w.fx) - wide > 7 + Math.max(0, ahead) * w.spread) continue;
    // What stays below the line of sight frames the view from under it.
    if (top > w.y - 0.035 * Math.max(0, ahead)) return true;
  }
  for (const f of falls) {
    const dx = x - f.x, dz = z - f.z, ahead = dx * f.fx + dz * f.fz;
    if (ahead < 0 || ahead > f.length + 2) continue;
    if (Math.abs(dx * f.fz - dz * f.fx) - wide < f.wide * ahead / f.length + 0.6 && top > f.eye + (f.low - f.eye) * ahead / f.length + 0.4) return true;
  }
  return false;
}
