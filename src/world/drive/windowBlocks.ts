import { smooth, valueNoise } from '../cocora/route';
import { LONGEST_SHADOW, ShadePainter, type Occluder } from '../cocora/shadePainter';
import { CELL, plantCell, plantShade } from './cells';
import { newHit } from './curve';
import { hillHeight } from './land';
import { LANDMARKS, landmarkShade } from './landmarks';
import { trailHalfWidth, trailIndex, WIDEST_HALF, wrapDistance } from './route';
import { driveSoil, newSoil } from './soil';
import { rank } from './species';
import type { DriveTerrain } from './terrain';

/** Blocks of the maps that travel with the car: where grass grows, and the still shade. */

/** Side of a block of the plant map [m] and in texels. */
export const PLANT_BLOCK = 16, PLANT_TEXELS = 32;
/** Side of a block of the shade map [m] and in texels. */
export const SHADE_BLOCK = 32, SHADE_TEXELS = 128;

const soil = newSoil(), hit = newHit(), trailside = trailIndex(WIDEST_HALF + 4, 8);

/** Height, density, tallness and forest (moor below zero) for the grass. */
export function buildPlants(terrain: DriveTerrain, bx: number, bz: number, out: Float32Array): void {
  const cell = PLANT_BLOCK / PLANT_TEXELS;
  for (let j = 0, k = 0; j < PLANT_TEXELS; j++) for (let i = 0; i < PLANT_TEXELS; i++, k += 4) {
    const x = bx * PLANT_BLOCK + (i + 0.5) * cell, z = bz * PLANT_BLOCK + (j + 0.5) * cell;
    driveSoil(x, z, soil);
    trailside.nearest(x, z, hit);
    const edge = hit.curve < 0 ? 9 : hit.distance - trailHalfWidth(wrapDistance(hit.s));
    const free = 1 - soil.clay - soil.stones - soil.pebbles - soil.rock - soil.bark;
    out[k] = terrain.heightAt(x, z);
    out[k + 1] = smooth((free - 0.15) / 0.6);
    out[k + 2] = edge < 0 ? 0.35 : 0.55 + 0.9 * valueNoise(x / 6, z / 6) ** 2 + 0.55 * smooth(1 - Math.abs(edge - 1.3) / 1.2);
    out[k + 2] += 0.85 * smooth((valueNoise(x / 1.6, z / 1.6 + 80) - 0.66) / 0.12) * rank(x, z);
    out[k + 3] = soil.forest - soil.moor;
  }
  // Blades do not stand on a bare face, but hang long over its edge.
  for (let j = 0, k = 0; j < PLANT_TEXELS; j++) for (let i = 0; i < PLANT_TEXELS; i++, k += 4) {
    const a = i < PLANT_TEXELS - 1 ? 4 : -4, b = (j < PLANT_TEXELS - 1 ? 4 : -4) * PLANT_TEXELS;
    const steep = Math.hypot(out[k + a] - out[k], out[k + b] - out[k]) / cell;
    out[k + 1] *= 1 - smooth((steep - 0.78) / 0.25);
    out[k + 2] += 0.6 * smooth((steep - 0.45) / 0.3);
  }
}

/** Those of the landmarks, which stand in no cell. */
const built = LANDMARKS.flatMap(landmarkShade);

/** Shadow casters of the cells made last, so blocks side by side share them. */
const casters = new Map<number, Occluder[]>();
const KEPT_CELLS = 300;

function castersOf(terrain: DriveTerrain, i: number, j: number): readonly Occluder[] {
  const key = (i + 512) * 1024 + j + 512;
  let list = casters.get(key);
  if (!list) {
    list = [];
    for (const plant of plantCell(terrain, i, j, ['canopy', 'shrub'])) {
      const o: Occluder = { x: 0, z: 0, height: 0, spread: 0, kind: 'rock' };
      if (plantShade(plant, o)) list.push(o);
    }
    for (const o of built) if (Math.floor(o.x / CELL) === i && Math.floor(o.z / CELL) === j) list.push(o);
    if (casters.size >= KEPT_CELLS) casters.delete(casters.keys().next().value!);
    casters.set(key, list);
  }
  return list;
}

/** Shadow casters in the cell at (x, z). */
export const castersNear = (terrain: DriveTerrain, x: number, z: number): readonly Occluder[] => castersOf(terrain, Math.floor(x / CELL), Math.floor(z / CELL));

/** Hills under the shadows of a block, on a grid of this step that all blocks share: a shadow then falls in the same place for each [m]. */
const HILL_STEP = 3, HILL_MARGIN = LONGEST_SHADOW + 9;
const HILLS = Math.ceil((SHADE_BLOCK + 2 * HILL_MARGIN) / HILL_STEP) + 2;
const hills = new Float64Array(HILLS * HILLS);

/** Sun and sky that reach the ground of a block past everything that stands around it. */
export function buildShade(terrain: DriveTerrain, bx: number, bz: number, out: Uint8Array): void {
  const x0 = bx * SHADE_BLOCK, z0 = bz * SHADE_BLOCK, hx = Math.floor((x0 - HILL_MARGIN) / HILL_STEP) * HILL_STEP, hz = Math.floor((z0 - HILL_MARGIN) / HILL_STEP) * HILL_STEP;
  for (let j = 0, k = 0; j < HILLS; j++) for (let i = 0; i < HILLS; i++) hills[k++] = hillHeight(hx + i * HILL_STEP, hz + j * HILL_STEP);
  const ground = (x: number, z: number): number => {
    const u = (x - hx) / HILL_STEP, v = (z - hz) / HILL_STEP, i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= HILLS - 1 || j >= HILLS - 1) return hillHeight(x, z);
    const a = u - i, b = v - j, k = j * HILLS + i;
    return (hills[k] * (1 - a) + hills[k + 1] * a) * (1 - b) + (hills[k + HILLS] * (1 - a) + hills[k + HILLS + 1] * a) * b;
  };
  const painter = new ShadePainter(x0, z0, SHADE_BLOCK, SHADE_TEXELS, ground), reach = LONGEST_SHADOW;
  painter.castRidges();
  for (let j = Math.floor((z0 - reach) / CELL); j <= Math.floor((z0 + SHADE_BLOCK + reach) / CELL); j++) for (let i = Math.floor((x0 - reach) / CELL); i <= Math.floor((x0 + SHADE_BLOCK + reach) / CELL); i++) {
    for (const o of castersOf(terrain, i, j)) if (painter.reaches(o)) painter.cast(o);
  }
  painter.write(out);
}
