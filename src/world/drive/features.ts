import { MATERIALS } from '../cocora/materials';
import type { TrailSurfaceInfo } from '../surface';
import { BARK, Lumps, PIT, STONE } from './lumps';
import { OBSTACLES, RESTS, type Obstacle } from './obstacles';
import { DRIVE_LENGTH } from './route';
import { scatter, type LooseObject } from './scatter';
import { groundShape, groundSoil, tracksLeft, type FeatureSoil } from './shapes';

export { OBSTACLES, RESTS, type FeatureSoil, type LooseObject, type Obstacle };

/**
 * Obstacles of the trail, in trail coordinates: `s` metres along the lap and
 * `o` metres left of the centreline. Every function is pure and allocates
 * nothing, and its cost does not grow with the number of obstacles. Relief is
 * C1 and fades out before the shoulder ends.
 */

const METRES = Math.ceil(DRIVE_LENGTH);
const { lumps, loose } = scatter();
const field = new Lumps(lumps, METRES);
const cover = new Float64Array(4);

/** Obstacle over each metre, or -1. */
const over = new Int16Array(METRES).fill(-1);
OBSTACLES.forEach((ob, i) => over.fill(i, ob.start, ob.end));

/** Boulders and logs to draw and collide with. They leave every line open. */
export const LOOSE_OBJECTS: readonly LooseObject[] = loose;
/** Most stones, roots and holes one query compares. */
export const MOST_LUMPS = field.most;

/** Number of the obstacle over `s` in `OBSTACLES`, or -1. */
export const obstacleAt = (s: number): number => over[Math.floor(s)];

/** Share of the plain wheel tracks still there [0, 1]; stones, rock and mud break them up. */
export function featureTracks(s: number): number {
  const i = obstacleAt(s);
  return i >= 0 ? tracksLeft(OBSTACLES[i], s) : 1;
}

/** Relief on top of the plain trail bed [m]. */
export function featureRelief(s: number, o: number): number {
  const i = obstacleAt(s);
  return field.height(s, o) + (i >= 0 ? groundShape(OBSTACLES[i], s, o) : 0);
}

/**
 * Soil to draw at a place. Returns whether an obstacle, stone or hole covers
 * it; where not, `out` is all zero and the plain trail shows. Clay, stones,
 * rock, bark and mud add up to at most 1, and the rest is the plain trail;
 * `wet` comes on top of any of them.
 */
export function featureSoil(s: number, o: number, out: FeatureSoil): boolean {
  const i = obstacleAt(s);
  if (i >= 0) groundSoil(OBSTACLES[i], s, o, out);
  else out.clay = out.stones = out.rock = out.bark = out.wet = out.mud = 0;
  field.cover(s, o, cover);
  const bark = cover[BARK], rock = (1 - bark) * cover[STONE], pit = cover[PIT], left = 1 - rock - bark;
  const plain = 1 - out.clay - out.stones - out.mud - out.rock;
  // Holes keep clay and rain; what stands out of the ground stays drier.
  out.clay = left * (out.clay + 0.8 * pit * plain);
  out.stones *= left;
  out.mud *= left;
  out.rock = out.rock * left + rock;
  out.bark = bark;
  out.wet = Math.max(out.wet, 0.75 * pit) * (1 - 0.75 * rock) * (1 - 0.4 * bark);
  return i >= 0 || rock > 0 || bark > 0 || pit > 0;
}

/** Wet bark and dirty stone, and deep clay where water stands in it. */
const BARK_MU = 0.50, STONE_MU = 0.82, DEEP = { mu: 0.25, rolling: 0.085 };
const soil: FeatureSoil = { clay: 0, stones: 0, rock: 0, bark: 0, wet: 0, mud: 0 };

/** Changes `out` where an obstacle has its own material; returns whether it did. Depth and `groundY` belong to the terrain. */
export function featureSurface(s: number, o: number, out: TrailSurfaceInfo): boolean {
  if (!featureSoil(s, o, soil)) return false;
  if (soil.bark > 0.5) {
    out.kind = 'gravel';
    out.mu = BARK_MU;
    out.rolling = MATERIALS.gravel.rolling;
  } else if (soil.rock > 0.5) {
    out.kind = 'rock';
    out.mu = STONE_MU;
    out.rolling = MATERIALS.rock.rolling;
  } else if (soil.mud > 0.5) {
    out.kind = 'mud';
    out.mu = MATERIALS.mud.mu + (DEEP.mu - MATERIALS.mud.mu) * soil.wet;
    out.rolling = MATERIALS.mud.rolling + (DEEP.rolling - MATERIALS.mud.rolling) * soil.wet;
  } else return false;
  return true;
}
