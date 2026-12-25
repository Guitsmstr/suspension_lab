import type { SolidKind, SolidSpec } from '../../vehicle/solidContacts';
import { smooth, valueNoise } from '../cocora/route';
import { newHit } from './curve';
import { landHeight } from './land';
import { drivePoint, trailHalfWidth, trailIndex, trailLevel, WIDEST_HALF } from './route';
import type { Plant, Site, Species, Tint } from './species';

/**
 * Rows of the páramo and the cloud forest for `SPECIES`. They come first in
 * their lattices and leave the rest of each site to the plants of the valley.
 * Their shapes are in `flora.ts`.
 */

/** Fallen trunk along its local X at size 1 [m]. */
export const LOG = { length: 5.4, radius: 0.36 } as const;

/** Forest that stands in the clouds: 0 in the ravines below, 1 on the high slopes. */
const cloud = ({ biome, height }: Readonly<Site>): number => biome.forest * smooth((height - 250) / 110);
/** Frailejones stand in companies, with open tussock between them. */
const company = ({ biome, x, z }: Readonly<Site>): number => biome.moor * (0.70 + 0.45 * smooth((valueNoise(x / 19 + 7, z / 19) - 0.3) / 0.35));

const pale = (from: number, warm: number) => (p: Readonly<Plant>, out: Tint): void => {
  const v = from + (1 - from) * p.v;
  out.r = v * (1 - warm + warm * p.u);
  out.g = v;
  out.b = v * (1 - warm * p.u);
};
const trunk = (radius: number, top: number, kind: SolidKind = 'rigid') => (out: SolidSpec[], p: Readonly<Plant>, ground: number): void => {
  out.push({ x: p.x, z: p.z, radius: radius * p.size, base: ground - 0.5, top: ground + top * p.size, kind });
};

/** Which of `pieces` shapes a plant takes. */
export const shapeOf = (p: Readonly<Plant>, pieces: number): number => Math.min(pieces - 1, Math.floor(p.u * pieces));
/** Shapes of the lower frailejones: rosettes on the ground first, then those with a short column; odd ones flower. */
export const LOW_FRAILEJONES = 4;

/** Rise of the ground along a log [m/m]; right beside the trail it lies along it, on the shoulder. */
export function logTilt({ x, z, size, yaw }: Readonly<Plant>): number {
  const half = LOG.length * 0.4 * size;
  beside.nearest(x, z, hit);
  if (hit.curve >= 0 && hit.distance < trailHalfWidth(hit.s) + SHOULDER_LOG) return (trailLevel(hit.s + half) - trailLevel(hit.s - half)) / (2 * half);
  const dx = Math.cos(yaw) * half, dz = -Math.sin(yaw) * half;
  return (landHeight(x + dx, z + dz) - landHeight(x - dx, z - dz)) / (2 * half);
}

function logSolids(out: SolidSpec[], p: Readonly<Plant>, ground: number): void {
  // A row of cylinders, close enough to leave no gap.
  const radius = LOG.radius * p.size, half = LOG.length / 2 * p.size - radius, tilt = logTilt(p);
  for (let i = -3; i <= 3; i++) {
    const d = half * i / 3, y = ground + d * tilt;
    out.push({ x: p.x + Math.cos(p.yaw) * d, z: p.z - Math.sin(p.yaw) * d, radius, base: y - 0.5, top: y + radius * 1.75, kind: 'rigid' });
  }
}

/** The trail runs through tunnels of trees for a stretch, then the wood opens again. */
const tunnel = ({ x, z, trail }: Readonly<Site>): number => smooth((ARCH_REACH - trail) / 1.2) * smooth((valueNoise(x / 46, z / 46 + 3) - 0.30) / 0.14);

/** Bent trees this close to the trail lean by it [m]. */
const OVER = 9;
const beside = trailIndex(WIDEST_HALF + OVER, 12), hit = newHit(), middle = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 };

/** Only the loose logs of the obstacles lie this close to the edge of the trail [m]. */
const SHOULDER_LOG = 1.9;

/** Whether the ground lies level with the trail or above it: from below, a crown would hang in the way of the cars. */
const above = (x: number, z: number, s: number): boolean => landHeight(x, z) > trailLevel(s) - 0.6;

/** Way along the trail that a crown covers to each side, and how much the trail may climb under it [m]. */
const CROWN = 7, CLIMB = 0.9;

/** Whether a large crown may stand here: anywhere in the wood, but not just below the trail, nor where it climbs into the crown. */
function overhangs({ x, z, trail }: Readonly<Site>): boolean {
  if (trail > 7) return true;
  beside.nearest(x, z, hit);
  return hit.curve < 0 || (above(x, z, hit.s) && landHeight(x, z) > Math.max(trailLevel(hit.s - CROWN), trailLevel(hit.s + CROWN)) - CLIMB);
}

/** Bent trees of the tunnels stand this close to the trail, and up to this far below it [m]. */
const ARCH_REACH = 4.2, ARCH_DROP = 2.6;

/** How far below the trail the ground of a site lies [m]. */
function drop(x: number, z: number): number {
  beside.nearest(x, z, hit);
  return hit.curve < 0 ? 0 : Math.max(0, trailLevel(hit.s) - landHeight(x, z));
}

/** Whether a bent tree may close over the trail: from below only if it can grow past the cars, and never where the trail climbs into it. */
function arches({ x, z, trail }: Readonly<Site>): boolean {
  if (trail >= ARCH_REACH || drop(x, z) > ARCH_DROP || hit.curve < 0) return false;
  return Math.max(trailLevel(hit.s - CROWN), trailLevel(hit.s + CROWN)) - trailLevel(hit.s) < CLIMB + 0.6;
}

/** Turn of a bent tree: any way in the wood, but next to the trail its crown closes over it, or from further below it leans out to the valley. */
export function reachYaw({ x, z, yaw }: Readonly<Plant>): number {
  beside.nearest(x, z, hit);
  if (hit.curve < 0) return yaw;
  drivePoint(hit.s, 0, middle);
  const inward = hit.distance - trailHalfWidth(hit.s) < ARCH_REACH || above(x, z, hit.s);
  return Math.atan2(z - middle.z, middle.x - x) + (inward ? 0 : Math.PI) + (yaw / Math.PI - 1) * 0.5;
}

export const FLORA_SPECIES: readonly Species[] = [
  {
    id: 'frailejon-old', grid: 'canopy', clear: [0.4, 0.75], shore: 0.5, tall: 3.7, wide: 0.7, shade: 'bush',
    share: (s) => 0.40 * company(s), size: (u) => 0.72 + 0.46 * u, tint: pale(0.80, 0.05), solids: trunk(0.20, 2.2),
  },
  {
    id: 'frailejon-adult', grid: 'canopy', clear: [0.3, 0.7], shore: 0.5, tall: 1.75, wide: 0.6, shade: 'bush',
    share: (s) => 0.48 * company(s), size: (u) => 0.80 + 0.42 * u, tint: pale(0.80, 0.05), solids: trunk(0.19, 1.0),
  },
  {
    id: 'encenillo', grid: 'canopy', clear: [1.0, 0.5], shore: 0.6, tall: 8.8, wide: 4.8, shade: 'tree',
    share: (s) => (overhangs(s) ? 0.44 * cloud(s) : 0), size: (u) => 0.85 + 0.40 * u, tint: pale(0.72, 0.10), solids: trunk(0.27, 3.4),
  },
  {
    id: 'laurel', grid: 'canopy', clear: [1.1, 0.6], shore: 0.6, tall: 11, wide: 5, shade: 'tree',
    share: (s) => (overhangs(s) ? 0.27 * cloud(s) : 0), size: (u) => 0.80 + 0.40 * u, tint: pale(0.72, 0.10), solids: trunk(0.33, 4.4),
  },
  {
    id: 'yarumo', grid: 'canopy', clear: [0.9, 0.5], shore: 0.6, tall: 10, wide: 2.7, shade: 'tree',
    share: (s) => 0.05 * cloud(s) + 0.016 * s.biome.forest, size: (u) => 0.80 + 0.45 * u, tint: pale(0.80, 0.05), solids: trunk(0.13, 6.5),
  },
  {
    id: 'tree-fern', grid: 'canopy', clear: [0.4, 2.2], shore: 0.3, tall: 4.7, wide: 2.0, shade: 'tree',
    share: (s) => 0.15 * cloud(s), size: (u) => 0.65 + 0.55 * u, tint: pale(0.72, 0.10), solids: trunk(0.12, 3.2),
  },
  {
    id: 'frailejon-low', grid: 'shrub', clear: [0.2, 0.7], shore: 0.3, tall: 1.75, wide: 0.6, shade: 'bush',
    share: (s) => 0.60 * company(s), size: (u) => 0.72 + 0.42 * u, tint: pale(0.80, 0.05),
    solids: (out, p, ground) => (shapeOf(p, LOW_FRAILEJONES) < 2 ? trunk(0.40, 0.45, 'brush') : trunk(0.19, 1.0))(out, p, ground),
  },
  {
    id: 'arch', grid: 'shrub', clear: [1.0, 0.2], shore: 0.8, tall: 10.4, wide: 5.2, shade: 'tree',
    share: (s) => (s.biome.forest > 0 && arches(s) ? 0.50 * cloud(s) * tunnel(s) : 0),
    // A tree that starts below the trail grows as much taller, so its crown clears the cars.
    size: (u, { x, z }) => 0.92 + 0.24 * u + 0.21 * drop(x, z), tint: pale(0.72, 0.10), solids: trunk(0.22, 2.8),
  },
  {
    id: 'chite', grid: 'shrub', clear: [0.3, 0.6], shore: 0.2, tall: 1.2, wide: 0.65, shade: 'bush',
    share: ({ biome }) => 0.10 * biome.moor, size: (u) => 0.65 + 0.70 * u, tint: pale(0.76, 0.12), solids: trunk(0.55, 1.1, 'brush'),
  },
  {
    id: 'cushion', grid: 'shrub', clear: [0.1, 0.6], shore: 0, tall: 0.3, wide: 0.72, shade: null,
    share: ({ biome }) => 0.09 * biome.moor, size: (u) => 0.55 + 1.0 * u, tint: pale(0.72, 0.12),
  },
  {
    id: 'mossy-log', grid: 'shrub', clear: [0.3, LOG.length / 2], shore: 1.5, tall: 1, wide: LOG.length / 2, shade: null,
    share: (s) => { const c = cloud(s); return c > 0 ? 0.022 * c * smooth((0.55 - steepness(s.x, s.z)) / 0.2) : 0; },
    size: (u) => 0.75 + 0.45 * u, tint: pale(0.80, 0.05), solids: logSolids,
  },
  {
    id: 'bromeliad', grid: 'shrub', clear: [0.15, 0.4], shore: 0.2, tall: 0.45, wide: 0.55, shade: null,
    share: (s) => 0.16 * cloud(s), size: (u) => 0.70 + 0.80 * u, tint: pale(0.76, 0.06),
  },
  {
    id: 'tussock', grid: 'floor', clear: [0.05, 0.35], shore: 0.1, tall: 0.95, wide: 0.75, shade: null,
    share: ({ biome }) => 0.78 * biome.moor, size: (u) => 0.60 + 0.60 * u, tint: pale(0.72, 0.10),
  },
  {
    id: 'fern-clump', grid: 'floor', clear: [0.15, 0.5], shore: 0.1, tall: 0.6, wide: 0.75, shade: null,
    share: (s) => cloud(s) * (0.12 + 0.16 * smooth((4 - s.trail) / 3)), size: (u) => 0.65 + 0.85 * u, tint: pale(0.72, 0.10),
  },
];

/** Slope of the natural ground [m/m]. */
function steepness(x: number, z: number): number {
  return Math.hypot(landHeight(x + 1.5, z) - landHeight(x - 1.5, z), landHeight(x, z + 1.5) - landHeight(x, z - 1.5)) / 3;
}
