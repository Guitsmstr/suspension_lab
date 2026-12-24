import { lattice, valueNoise } from '../cocora/route';
import { SUN_WAY } from '../cocora/weather';
import { CELL, placedPlants, plantAt } from './cells';
import type { Biome } from './contract';
import { biomeAt, hillHeight } from './land';
import { GRIDS, palmCrownSize, SPECIES, stretch, type Plant, type Tint } from './species';
import type { DriveTerrain } from './terrain';

/**
 * Trees too far away for their own shapes: the same plants as in `cells`, one
 * by one, and beyond them whole groves on the slopes.
 */

/** Numbers for each plant. */
export const CARD_WORDS = 8;
/** Side of a square of single plants, of palms far away and of groves [m], and the most each holds. */
export const SINGLES = 108, PALMS = 324, GROVES = 512;
export const MOST_SINGLES = 400, MOST_PALMS = 512, MOST_GROVES = 1024;
const GROVE_STEP = 16;
/** Share of the trees that stay as they thin out with distance. */
export const KEPT_FAR = 0.42;

/** Species drawn as cards, in the order of the rows of their atlas. */
export const CARD_SPECIES: readonly number[] = SPECIES.map((_, i) => i).filter((i) => SPECIES[i].grid === 'canopy');

const plant: Plant = { species: 0, x: 0, y: 0, z: 0, size: 0, yaw: 0, u: 0, v: 0 }, tint: Tint = { r: 0, g: 0, b: 0 };
const byte = (v: number): number => Math.round(255 * Math.min(1, Math.max(0, v)));

/** x, y, z and height; row of the atlas with the turn as its fraction, tint, width, and the rank that thins them out. */
export function buildSingles(terrain: DriveTerrain, ci: number, cj: number, out: Float32Array, far = false): number {
  const n = (far ? PALMS : SINGLES) / GRIDS.canopy;
  let k = 0;
  const add = (p: Readonly<Plant>, rank: number): void => {
    const s = SPECIES[p.species], palm = s.id === 'palm', row = CARD_SPECIES.indexOf(p.species);
    if (row < 0 || k === out.length || (far && !palm)) return;
    s.tint(p, tint);
    out[k] = p.x;
    out[k + 1] = p.y;
    out[k + 2] = p.z;
    out[k + 3] = palm ? p.size : p.size * stretch(p);
    out[k + 4] = row + Math.min(0.999, p.yaw / (2 * Math.PI));
    out[k + 5] = byte(tint.r) + byte(tint.g) * 256 + byte(tint.b) * 65536;
    out[k + 6] = palm ? palmCrownSize(p) : p.size;
    out[k + 7] = rank;
    k += CARD_WORDS;
  };
  for (let j = cj * n; j < (cj + 1) * n; j++) for (let i = ci * n; i < (ci + 1) * n; i++) {
    const rank = lattice(i * 7 + 31, j * 11 - 5);
    if (far && rank >= KEPT_FAR) continue;
    if (plantAt(terrain, 'canopy', i, j, plant)) add(plant, rank);
  }
  if (!far) {
    const cells = SINGLES / CELL;
    for (let j = cj * cells; j < (cj + 1) * cells; j++) for (let i = ci * cells; i < (ci + 1) * cells; i++) for (const p of placedPlants(terrain, i, j)) add(p, 0);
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
    if (draw(4) > biome.forest * 1.25 - 0.1) continue;
    // Lone trees at the edge of a wood, and a few that stand over it.
    const lone = draw(8) > 1.35 * biome.forest - 0.1;
    const y = hillHeight(x, z), size = lone ? 9 + 7 * u : 15 + 13 * u * u, lit = 0.5 - 1.1 * (hillHeight(x + SUN_WAY.x * 24, z + SUN_WAY.z * 24) - y) / 24;
    // Kinds of tree keep together, so the wood changes tone in patches as well as from crown to crown.
    const kind = valueNoise(x / 74 + 3, z / 74 - 8);
    out[k] = x;
    out[k + 1] = y - size * 0.05;
    out[k + 2] = z;
    out[k + 3] = size;
    out[k + 4] = lone ? 2 + Math.floor(draw(9) * 3) : Math.floor(draw(9) * 2);
    out[k + 5] = 0.5 * Math.min(1, Math.max(0, lit)) + 0.55 * kind + 0.55 * (draw(5) - 0.5);
    out[k + 6] = draw(6) < 0.5 ? 1 : -1;
    out[k + 7] = draw(7);
    k += CARD_WORDS;
  }
  return k / CARD_WORDS;
}
