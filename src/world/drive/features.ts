import type { TrailSurfaceInfo } from '../surface';

/**
 * Obstacles of the trail, in trail coordinates: `s` metres along the lap and
 * `o` metres left of the centreline. The terrain adds the relief to its
 * trail bed and lets the surface answer override the plain trail.
 *
 * Rules for both: pure, allocation-free, and defined for |o| up to the half
 * width plus `SHOULDER`. Relief must be C1 and fade out before the shoulder ends.
 */

/** Relief on top of the plain trail bed [m]. */
export const featureRelief: (s: number, o: number) => number = () => 0;

/** Changes `out` where an obstacle has its own material; returns whether it did. Depth and `groundY` belong to the terrain. */
export const featureSurface: (s: number, o: number, out: TrailSurfaceInfo) => boolean = () => false;
