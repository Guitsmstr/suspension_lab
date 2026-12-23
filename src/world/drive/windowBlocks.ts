import { smooth, valueNoise } from '../cocora/route';
import { ShadePainter } from '../cocora/shadePainter';
import { newHit } from './curve';
import { hillHeight } from './land';
import { trailHalfWidth, trailIndex, WIDEST_HALF, wrapDistance } from './route';
import { driveSoil, newSoil } from './soil';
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
    out[k + 3] = soil.forest - soil.moor;
  }
}

/** Sun and sky that reach the ground of a block past everything that stands around it. */
export function buildShade(bx: number, bz: number, out: Uint8Array): void {
  const painter = new ShadePainter(bx * SHADE_BLOCK, bz * SHADE_BLOCK, SHADE_BLOCK, SHADE_TEXELS, hillHeight);
  painter.castRidges();
  painter.write(out);
}
