import { lattice } from '../cocora/route';
import { SUN_WAY } from '../cocora/weather';
import { plantAt } from './cells';
import type { Biome } from './contract';
import { biomeAt, hillHeight } from './land';
import { GRIDS, palmCrownSize, SPECIES, stretch, type Plant, type Tint } from './species';
import type { DriveTerrain } from './terrain';

/**
 * Trees too far away for their own shapes: the same plants as in `cells`, one
 * by one, and beyond them whole groves on the slopes.
 */

/** Plants most of a square can hold, and numbers for each. */
export const MOST_CARDS = 400, CARD_WORDS = 8;
/** Side of a square of single plants and of one of groves [m]. */
export const SINGLES = 108, GROVES = 512;
const GROVE_STEP = 25.6;

/** Species drawn as cards, in the order of the rows of their atlas. */
export const CARD_SPECIES: readonly number[] = SPECIES.map((_, i) => i).filter((i) => SPECIES[i].grid === 'canopy');

const plant: Plant = { species: 0, x: 0, y: 0, z: 0, size: 0, yaw: 0, u: 0, v: 0 }, tint: Tint = { r: 0, g: 0, b: 0 };
const byte = (v: number): number => Math.round(255 * Math.min(1, Math.max(0, v)));

/** x, y, z and height; row of the atlas with the turn as its fraction, tint, width, and the rank that thins them out. */
export function buildSingles(terrain: DriveTerrain, ci: number, cj: number, out: Float32Array): number {
  const n = SINGLES / GRIDS.canopy;
  let k = 0;
  for (let j = cj * n; j < (cj + 1) * n; j++) for (let i = ci * n; i < (ci + 1) * n; i++) {
    if (!plantAt(terrain, 'canopy', i, j, plant)) continue;
    const s = SPECIES[plant.species], palm = s.id === 'palm', row = CARD_SPECIES.indexOf(plant.species);
    s.tint(plant, tint);
    out[k] = plant.x;
    out[k + 1] = plant.y;
    out[k + 2] = plant.z;
    out[k + 3] = palm ? plant.size : plant.size * stretch(plant);
    out[k + 4] = row + Math.min(0.999, plant.yaw / (2 * Math.PI));
    out[k + 5] = byte(tint.r) + byte(tint.g) * 256 + byte(tint.b) * 65536;
    out[k + 6] = palm ? palmCrownSize(plant) : plant.size;
    out[k + 7] = lattice(i * 7 + 31, j * 11 - 5);
    k += CARD_WORDS;
  }
  return k / CARD_WORDS;
}

const biome: Biome = { pasture: 0, palms: 0, forest: 0, moor: 0, stones: 0, rock: 0, wet: 0, floor: 0, mist: 0 };

/** x, y, z and width; cell of the photographic atlas, sunlight, mirror. */
export function buildGroves(ci: number, cj: number, out: Float32Array): number {
  const n = Math.round(GROVES / GROVE_STEP);
  let k = 0;
  for (let j = cj * n; j < (cj + 1) * n; j++) for (let i = ci * n; i < (ci + 1) * n; i++) {
    const draw = (d: number): number => lattice(i * 5 + d * 613, j * 3 - d * 419);
    const x = (i + draw(1)) * GROVE_STEP, z = (j + draw(2)) * GROVE_STEP, u = draw(3);
    biomeAt(x, z, biome);
    if (draw(4) > biome.forest * 1.15 - 0.12) continue;
    const y = hillHeight(x, z), size = 22 + 13 * u, lit = 0.55 - 1.1 * (hillHeight(x + SUN_WAY.x * 24, z + SUN_WAY.z * 24) - y) / 24;
    out[k] = x;
    out[k + 1] = y - size * 0.03;
    out[k + 2] = z;
    out[k + 3] = size;
    out[k + 4] = Math.floor(u * 2);
    out[k + 5] = 0.75 * Math.min(1, Math.max(0, lit)) + 0.25 * draw(5);
    out[k + 6] = draw(6) < 0.5 ? 1 : -1;
    out[k + 7] = draw(7);
    k += CARD_WORDS;
  }
  return k / CARD_WORDS;
}
