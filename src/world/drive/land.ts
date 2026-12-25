import { smooth, valueNoise } from '../cocora/route';
import { unpack } from './codec';
import type { Biome } from './contract';
import { FAR_HEIGHTS, FAR_MASKS, MASKS, NEAR_HEIGHTS } from './landData';
import { CHANNELS, FAR, FAR_MASK, LEVELS, MASK, NEAR } from './landFormat';
import { cutWater, stonesAt } from './water';

/**
 * The land: an eroded relief baked by `scripts/bake-drive.mjs`, plus fine
 * ground added from world position. One height for physics and meshes.
 */

/** The land is defined to this distance from the origin on both axes [m]; the drive stays within 2.6 km. */
export const LAND_BOUND = 8000;
/** The fine relief hands over to the coarse one between these distances [m]. */
const HANDOVER = [3700, 4050] as const;

const near = Float32Array.from(unpack(NEAR_HEIGHTS, NEAR.n * NEAR.n, NEAR.n), (v) => v * NEAR.unit);
const far = Float32Array.from(unpack(FAR_HEIGHTS, FAR.n * FAR.n, FAR.n), (v) => v * FAR.unit);
/** Forest, moor, floor, wet and rock side by side for each place. */
function layers(texts: readonly string[], n: number): Float32Array {
  const all = new Float32Array(n * n * CHANNELS);
  texts.forEach((text, c) => unpack(text, n * n, n).forEach((v, i) => { all[i * CHANNELS + c] = v / LEVELS; }));
  return all;
}
const masks = layers(MASKS, MASK.n), farMasks = layers(FAR_MASKS, FAR_MASK.n);
const FOREST = 0, MOOR = 1, FLOOR = 2, WET = 3, ROCK = 4;

/** Uniform cubic B-spline over a height grid: C2, so no facet or terrace of the bake shows. */
function relief(d: Float32Array, n: number, cell: number, x: number, z: number): number {
  const mid = (n - 1) / 2, top = n - 2.0001;
  let u = x / cell + mid, v = z / cell + mid;
  u = u < 1 ? 1 : u > top ? top : u;
  v = v < 1 ? 1 : v > top ? top : v;
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, a2 = a * a, a3 = a2 * a, b2 = b * b, b3 = b2 * b, r = 1 - a, q = 1 - b;
  const p0 = r * r * r, p1 = 3 * a3 - 6 * a2 + 4, p2 = 3 * (a + a2 - a3) + 1;
  let k = (j - 1) * n + i - 1;
  let sum = q * q * q * (p0 * d[k] + p1 * d[k + 1] + p2 * d[k + 2] + a3 * d[k + 3]);
  k += n;
  sum += (3 * b3 - 6 * b2 + 4) * (p0 * d[k] + p1 * d[k + 1] + p2 * d[k + 2] + a3 * d[k + 3]);
  k += n;
  sum += (3 * (b + b2 - b3) + 1) * (p0 * d[k] + p1 * d[k + 1] + p2 * d[k + 2] + a3 * d[k + 3]);
  k += n;
  sum += b3 * (p0 * d[k] + p1 * d[k + 1] + p2 * d[k + 2] + a3 * d[k + 3]);
  return sum / 36;
}

/** One channel of a mask grid as a quadratic B-spline (C1). */
function layer(d: Float32Array, n: number, cell: number, c: number, x: number, z: number): number {
  const mid = (n - 1) / 2, top = n - 1.5001;
  let u = x / cell + mid, v = z / cell + mid;
  u = u < 1 ? 1 : u > top ? top : u;
  v = v < 1 ? 1 : v > top ? top : v;
  const i = Math.round(u), j = Math.round(v), a = u - i, b = v - j, row = n * CHANNELS;
  const p0 = 0.5 * (0.5 - a) * (0.5 - a), p1 = 0.75 - a * a, p2 = 0.5 * (0.5 + a) * (0.5 + a);
  let k = ((j - 1) * n + i - 1) * CHANNELS + c;
  let sum = 0.5 * (0.5 - b) * (0.5 - b) * (p0 * d[k] + p1 * d[k + CHANNELS] + p2 * d[k + 2 * CHANNELS]);
  k += row;
  sum += (0.75 - b * b) * (p0 * d[k] + p1 * d[k + CHANNELS] + p2 * d[k + 2 * CHANNELS]);
  k += row;
  return sum + 0.5 * (0.5 + b) * (0.5 + b) * (p0 * d[k] + p1 * d[k + CHANNELS] + p2 * d[k + 2 * CHANNELS]);
}

/** Share of the outer grids at a place: 0 on the inner land, 1 beyond it. */
function outer(x: number, z: number): number {
  const ax = x < 0 ? -x : x, az = z < 0 ? -z : z, edge = ax > az ? ax : az;
  return edge <= HANDOVER[0] ? 0 : smooth((edge - HANDOVER[0]) / (HANDOVER[1] - HANDOVER[0]));
}

function mask(c: number, x: number, z: number): number {
  const t = outer(x, z);
  if (t <= 0) return layer(masks, MASK.n, MASK.cell, c, x, z);
  const out = layer(farMasks, FAR_MASK.n, FAR_MASK.cell, c, x, z);
  return t >= 1 ? out : out * t + layer(masks, MASK.n, MASK.cell, c, x, z) * (1 - t);
}

/** The bare hills, without fine ground or water. */
export function hillHeight(x: number, z: number): number {
  const t = outer(x, z);
  if (t <= 0) return relief(near, NEAR.n, NEAR.cell, x, z);
  const out = relief(far, FAR.n, FAR.cell, x, z);
  return t >= 1 ? out : out * t + relief(near, NEAR.n, NEAR.cell, x, z) * (1 - t);
}

/** Bare ledges stand in patches where the hills are rocky. */
function outcrop(rock: number, x: number, z: number): number {
  return rock < 0.05 ? 0 : smooth((rock * 1.35 + 0.75 * valueNoise(x / 17 + 31, z / 17) + 0.25 * valueNoise(x / 5, z / 5 + 12) - 1) / 0.24);
}

/** Natural ground at (x, z), before the trail is cut into it. */
export function landHeight(x: number, z: number): number {
  const base = hillHeight(x, z), level = mask(FLOOR, x, z), bare = outcrop(mask(ROCK, x, z), x, z);
  // Two turned layers of hummocks; valley floors are nearly even.
  let h = base + (valueNoise((0.8 * x - 0.6 * z) / 29, (0.6 * x + 0.8 * z) / 29) - 0.5) * (2.0 - 1.4 * level)
    + (valueNoise((0.6 * x - 0.8 * z) / 10.5 + 9, (0.8 * x + 0.6 * z) / 10.5) - 0.5) * (0.62 - 0.36 * level);
  if (bare > 0) {
    const u = base / 1.6, f = u - Math.floor(u);
    h += bare * (0.8 + 1.6 * (smooth((f - 0.45) / 0.55) - f) + 0.7 * (valueNoise(x / 4.3, z / 4.3) - 0.5));
  }
  return cutWater(x, z, h);
}

/** What grows and lies at (x, z). The moor keeps to the heights, wherever its mask strays. */
export function biomeAt(x: number, z: number, out: Biome): void {
  const y = hillHeight(x, z), moor = mask(MOOR, x, z) * smooth((y - 300) / 60), floor = mask(FLOOR, x, z), stones = stonesAt(x, z);
  const rock = outcrop(mask(ROCK, x, z), x, z) * (1 - stones);
  const forest = mask(FOREST, x, z) * (1 - stones) * (1 - 0.8 * rock);
  const pasture = Math.max(0, 1 - forest - moor) * (1 - stones) * (1 - rock);
  const groves = valueNoise(x / 130 + 17, z / 130) * 0.7 + valueNoise(x / 37, z / 37 + 5) * 0.3;
  out.stones = stones;
  out.rock = rock;
  out.forest = forest;
  out.moor = moor * (1 - stones) * (1 - rock);
  out.pasture = pasture;
  out.palms = pasture * smooth((groves - 0.34) / 0.22) * smooth((400 - y) / 90) * (1 - 0.45 * floor);
  out.wet = Math.max(mask(WET, x, z), stones * 0.8);
  out.floor = floor;
  out.mist = Math.min(1, 0.85 * forest * smooth((y - 260) / 160) + 0.35 * moor + 0.25 * out.wet);
}
