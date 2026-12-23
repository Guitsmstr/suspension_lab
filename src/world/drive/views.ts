import { drivePoint } from './route';

/** Places where the land opens up: nothing may grow into the sight line. Distance along the lap [m], heading [degrees] and half angle. */
const VIEWS: readonly (readonly [number, number | 'ahead', number])[] = [
  [1620, 0, 20], [2840, 330, 20], [3520, 0, 16], [5192, 'ahead', 12], [8340, 330, 22], [9140, 255, 22], [12360, 165, 18], [13320, 90, 24], [14040, 165, 24],
  [15880, 'ahead', 24], [17280, 0, 22], [18920, 15, 22], [20420, 330, 18], [22000, 30, 18], [27440, 'ahead', 16], [27780, 240, 20],
];
/** Eye over the trail [m], and how far a view is kept open. */
const EYE = 1.6, REACH = 280;

const point = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 };
const wedges = VIEWS.map(([s, heading, half]) => {
  const { x, y, z, yaw } = drivePoint(s, 0, point), a = heading === 'ahead' ? yaw : heading * Math.PI / 180;
  return { x, y: y + EYE, z, fx: Math.sin(a), fz: Math.cos(a), spread: Math.tan(half * Math.PI / 180) };
});

/** Whether something with its top at height `top` and half width `wide` would stand in a view. */
export function opensView(x: number, top: number, z: number, wide: number): boolean {
  for (const w of wedges) {
    const dx = x - w.x, dz = z - w.z, ahead = dx * w.fx + dz * w.fz;
    if (ahead < -6 || ahead > REACH) continue;
    if (Math.abs(dx * w.fz - dz * w.fx) - wide > 7 + Math.max(0, ahead) * w.spread) continue;
    // What stays below the line of sight frames the view from under it.
    if (top > w.y - 0.035 * Math.max(0, ahead)) return true;
  }
  return false;
}
