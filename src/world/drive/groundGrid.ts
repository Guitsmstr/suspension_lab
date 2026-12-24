import { valueNoise } from '../cocora/route';
import type { Biome } from './contract';
import { biomeAt } from './land';
import { landSoil, newSoil } from './soil';
import { SHOULDER, type DriveTerrain } from './terrain';

/**
 * The land as square tiles of `QUADS` cells a side, in levels whose cells
 * double with distance. Every level is drawn out to its own range, and near
 * that range each odd vertex slides onto its even neighbour, so a tile ends
 * exactly as the next level begins: no cracks and no jumps.
 */

export const QUADS = 24, SIDE = QUADS + 1;
/** Cell of the finest level [m] and number of levels; the last one covers all the land. */
export const FINEST = 1 / 3, LEVELS = 9;
/** Share of its range where a level starts to slide into the next one, and where it has arrived. */
export const SLIDE = [0.74, 0.985] as const;
/** Range of a level in tiles of its own size, and how much sooner its tiles are fetched. Below 2.83 the finer levels would not fit inside the coarser ones, and vanish. */
const REACH = 3, SPARE = 0.75;
/** Tiles of each level kept in memory, per side: a tile's place is its index modulo this. */
export const KEPT = 10;
/** Numbers stored per vertex: height as a float, two packed normals, four shares and four more. */
export const WORDS = 4;

export const tileSize = (level: number): number => FINEST * QUADS * 2 ** level;
/** Distance to which a level is drawn, and to which its tiles are kept ready [m]. */
export const range = (level: number): number => level === LEVELS - 1 ? Infinity : REACH * tileSize(level);
export const readyRange = (level: number): number => (REACH + SPARE) * tileSize(level);
/** Tiles of the last level on each side of the origin. */
export const OUTER = 4;

/** Distance from (x, z) to the tile (i, j) of a level [m]. */
export function tileDistance(level: number, i: number, j: number, x: number, z: number): number {
  const size = tileSize(level), x0 = i * size, z0 = j * size;
  const dx = x < x0 ? x0 - x : x > x0 + size ? x - x0 - size : 0, dz = z < z0 ? z0 - z : z > z0 + size ? z - z0 - size : 0;
  return Math.sqrt(dx * dx + dz * dz);
}

/** The ground gives way under the trail, which has its own finer strip [m]. */
const SINK = 0.35;
/** The strip reaches this far beyond the edge of the trail, and dips under the ground from `SEAM` on [m]. */
export const VERGE = 2.2, SEAM = 1.5;

const smooth = (t: number): number => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
/** Grass holds the bank below the trail, which from there is only seen edge on: `below` its level and `edge` metres beside it. */
export const turf = (below: number, edge: number): number => below <= 0 ? 0 : smooth(below / 0.15) * smooth((SHOULDER - edge) / 0.6);
/** Height the ground mesh leaves free at `edge` metres beyond the trail. */
const sunk = (edge: number): number => edge >= SEAM ? 0 : SINK * (1 - smooth((edge - 0.25) / (SEAM - 0.25)));

const APRON = 2, WIDE = SIDE + 2 * APRON;
const heights = new Float64Array(WIDE * WIDE), real = new Float64Array(WIDE * WIDE);
const biome: Biome = { pasture: 0, palms: 0, forest: 0, moor: 0, stones: 0, rock: 0, wet: 0, floor: 0, mist: 0 };
const soil = newSoil();

const byte = (v: number): number => v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
const slope = (v: number): number => Math.round(127.5 + 127.5 * (v < -1 ? -1 : v > 1 ? 1 : v));
/** Horizontal part of a normal as two bytes. */
export function packNormal(dx: number, dz: number): number {
  const l = 1 / Math.sqrt(dx * dx + dz * dz + 1);
  return slope(-dx * l) | slope(-dz * l) << 8;
}
export const packShares = (a: number, b: number, c: number, d: number): number => (byte(a) | byte(b) << 8 | byte(c) << 16 | byte(d) << 24) >>> 0;

/**
 * Fills one tile: `out` holds `WORDS` numbers per vertex and `band` gets its
 * lowest and highest point.
 */
export function buildTile(terrain: DriveTerrain, level: number, i: number, j: number, out: Uint32Array, band: Float32Array): void {
  const size = tileSize(level), cell = size / QUADS, x0 = i * size, z0 = j * size, floats = new Float32Array(out.buffer, out.byteOffset, out.length);
  for (let q = 0, k = 0; q < WIDE; q++) for (let p = 0; p < WIDE; p++, k++) {
    const x = x0 + (p - APRON) * cell, z = z0 + (q - APRON) * cell, y = terrain.heightAt(x, z);
    real[k] = y;
    heights[k] = y - sunk(terrain.beyondEdge(x, z));
  }
  let low = Infinity, high = -Infinity;
  for (let q = 0, v = 0; q < SIDE; q++) for (let p = 0; p < SIDE; p++, v += WORDS) {
    const k = (q + APRON) * WIDE + p + APRON, x = x0 + p * cell, z = z0 + q * cell, y = heights[k];
    if (y < low) low = y;
    if (y > high) high = y;
    floats[v] = y;
    // The coarse normal is the one the next level has at this vertex.
    const near = packNormal((real[k + 1] - real[k - 1]) / (2 * cell), (real[k + WIDE] - real[k - WIDE]) / (2 * cell));
    const far = packNormal((real[k + 2] - real[k - 2]) / (4 * cell), (real[k + 2 * WIDE] - real[k - 2 * WIDE]) / (4 * cell));
    out[v + 1] = (near | far << 16) >>> 0;
    biomeAt(x, z, biome);
    landSoil(x, z, biome, soil, cell);
    out[v + 2] = packShares(soil.clay, soil.stones, soil.pebbles, soil.rock);
    // Colour wanders a little from place to place, so no two slopes match.
    out[v + 3] = packShares(soil.wet, soil.forest, turf(terrain.belowTrail(x, z, real[k]), terrain.beyondEdge(x, z)), soil.moor * (0.85 + 0.15 * valueNoise(x / 40, z / 40)));
  }
  band[0] = low;
  band[1] = high;
}
