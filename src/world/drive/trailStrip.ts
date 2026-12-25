import { biomeAt } from './land';
import type { Biome } from './contract';
import { WORDS, SEAM, VERGE, packNormal, packShares, turf } from './groundGrid';
import { DRIVE_LENGTH, trail, trailHalfWidth, trailLevel, wrapDistance } from './route';
import { landSoil, newSoil, trailShare, trailSoil } from './soil';
import type { DriveTerrain } from './terrain';

/**
 * The trail near the car: a fine strip in pieces of a few metres, and a map
 * of its relief and soil that is sharper still. Beyond them the whole lap is
 * a light ribbon, so bends show from across the valley.
 */

/** Length of a piece [m]; the lap holds a whole number of rings of `RING` pieces. */
export const PIECE = 8, RING = 21, PIECES = DRIVE_LENGTH / PIECE;
/** Rows and columns of cells of a piece. */
export const ROWS = 128, COLUMNS = 88;
/** Columns of the verge on each side; the rest share the width that is driven. */
const VERGE_COLUMNS = 8;
/** Texels of the map along a piece and across the trail, and the width they cover [m]. */
export const MAP_ALONG = 80, MAP_ACROSS = 160, MAP_WIDTH = 12.8;

const point = { x: 0, z: 0, yaw: 0 };
const soil = newSoil();
const biome: Biome = { pasture: 0, palms: 0, forest: 0, moor: 0, stones: 0, rock: 0, wet: 0, floor: 0, mist: 0 };

/** Offset of a column for a trail of half width `half`; `VERGE` metres of ground come with it. */
export function columnOffset(column: number, half: number): number {
  const inner = half + 0.4, outer = half + VERGE, fine = COLUMNS - 2 * VERGE_COLUMNS;
  if (column < VERGE_COLUMNS) return -outer + (outer - inner) * column / VERGE_COLUMNS;
  if (column > COLUMNS - VERGE_COLUMNS) return outer - (outer - inner) * (COLUMNS - column) / VERGE_COLUMNS;
  return -inner + 2 * inner * (column - VERGE_COLUMNS) / fine;
}

/** The strip slips under the ground around it at its outer edge [m]. */
const dip = (edge: number): number => edge <= SEAM ? 0 : 0.07 * (edge - SEAM) / (VERGE - SEAM);

/** Corner that the vertices of a piece are measured from. */
export function pieceOrigin(piece: number, out: { x: number; z: number }): void {
  trail.point(piece * PIECE, 0, point);
  out.x = Math.round(point.x);
  out.z = Math.round(point.z);
}

const origin = { x: 0, z: 0 };

/** Half the span of a packed position around the origin of its piece [m]. */
export const SPREAD = 24;
const spread = (v: number): number => Math.round((v / SPREAD * 0.5 + 0.5) * 65535);

/** Vertices of a piece: place from its origin, height, normal with offset, and what the map leaves out: forest, moor, and turf over the step beside the trail. */
export function buildPiece(terrain: DriveTerrain, piece: number, out: Uint32Array): void {
  const floats = new Float32Array(out.buffer, out.byteOffset, out.length), n = COLUMNS + 1;
  pieceOrigin(piece, origin);
  for (let row = 0, v = 0; row <= ROWS; row++) {
    const s = wrapDistance(piece * PIECE + row * PIECE / ROWS), half = trailHalfWidth(s);
    trail.point(s, 0, point);
    const lx = Math.cos(point.yaw), lz = -Math.sin(point.yaw);
    for (let c = 0; c < n; c++, v += WORDS) {
      const o = columnOffset(c, half), x = point.x + o * lx, z = point.z + o * lz, d = 0.06;
      out[v] = (spread(x - origin.x) | spread(z - origin.z) << 16) >>> 0;
      floats[v + 1] = terrain.heightAt(x, z) - dip(Math.abs(o) - half);
      const nx = (terrain.heightAt(x + d, z) - terrain.heightAt(x - d, z)) / (2 * d), nz = (terrain.heightAt(x, z + d) - terrain.heightAt(x, z - d)) / (2 * d);
      out[v + 2] = (packNormal(nx, nz) | Math.round((o / 16 + 0.5) * 65535) << 16) >>> 0;
      biomeAt(x, z, biome);
      landSoil(x, z, biome, soil);
      out[v + 3] = packShares(soil.wet, soil.forest * (1 - trailShare(s, o, x, z)), turf(trailLevel(s) - floats[v + 1], Math.abs(o) - half), soil.moor);
    }
  }
}

const rim = MAP_ACROSS + 2, relief = new Float64Array(rim * (MAP_ALONG + 2));

/**
 * Texels of a piece, a row for each step along the trail. `ground` holds the
 * normal (x, z), bark and damp; `cover` holds clay, stones, pebbles and rock.
 */
export function buildPieceMap(terrain: DriveTerrain, piece: number, ground: Uint32Array, cover: Uint32Array): void {
  const ds = PIECE / MAP_ALONG, d = MAP_WIDTH / MAP_ACROSS;
  for (let row = 0, k = 0; row < MAP_ALONG + 2; row++) {
    trail.point(wrapDistance(piece * PIECE + (row - 0.5) * ds), 0, point);
    const lx = Math.cos(point.yaw), lz = -Math.sin(point.yaw);
    for (let c = 0; c < rim; c++, k++) {
      const o = (c - 0.5) * d - MAP_WIDTH / 2;
      relief[k] = terrain.heightAt(point.x + o * lx, point.z + o * lz);
    }
  }
  for (let row = 0, t = 0; row < MAP_ALONG; row++) {
    const s = wrapDistance(piece * PIECE + (row + 0.5) * ds);
    trail.point(s, 0, point);
    const lx = Math.cos(point.yaw), lz = -Math.sin(point.yaw), bend = curvature(s);
    for (let c = 0; c < MAP_ACROSS; c++, t++) {
      const o = (c + 0.5) * d - MAP_WIDTH / 2, k = (row + 1) * rim + c + 1;
      // On the outside of a bend a metre along the centreline is more than a metre of ground.
      const along = (relief[k + rim] - relief[k - rim]) / (2 * ds * Math.max(0.2, 1 - bend * o)), across = (relief[k + 1] - relief[k - 1]) / (2 * d);
      const x = point.x + o * lx, z = point.z + o * lz;
      trailSoil(s, o, x, z, soil);
      const n = packNormal(-lz * along + lx * across, lx * along + lz * across);
      ground[t] = (n | Math.round(255 * soil.bark) << 16 | Math.round(255 * Math.min(1, soil.wet)) << 24) >>> 0;
      cover[t] = packShares(soil.clay, soil.stones, soil.pebbles, soil.rock);
    }
  }
}

const before = { x: 0, z: 0, yaw: 0 }, after = { x: 0, z: 0, yaw: 0 };
/** Change of heading per metre, positive to the left. */
function curvature(s: number): number {
  trail.point(wrapDistance(s - 0.5), 0, before);
  trail.point(wrapDistance(s + 0.5), 0, after);
  return Math.atan2(Math.sin(after.yaw - before.yaw), Math.cos(after.yaw - before.yaw));
}

/** The ribbon: `LENGTHS` pieces for the lap, a row every two metres, seven vertices a row. */
export const LENGTHS = 28, LENGTH = DRIVE_LENGTH / LENGTHS, LENGTH_ROWS = LENGTH / 2, RIBBON = 7;
/** Numbers per ribbon vertex: x, y, z, distance along the lap, normal and offset, shares, more shares. */
export const RIBBON_WORDS = 7;

export function buildLength(terrain: DriveTerrain, index: number, out: Uint32Array): void {
  const floats = new Float32Array(out.buffer, out.byteOffset, out.length);
  const first = index * LENGTH;
  trail.point(first, 0, point);
  const x0 = Math.round(point.x), z0 = Math.round(point.z);
  for (let row = 0, v = 0; row <= LENGTH_ROWS; row++) {
    const s = wrapDistance(first + row * 2), half = trailHalfWidth(s);
    trail.point(s, 0, point);
    const lx = Math.cos(point.yaw), lz = -Math.sin(point.yaw);
    for (let c = 0; c < RIBBON; c++, v += RIBBON_WORDS) {
      const o = [-half - 1.7, -half - 0.3, -0.72, 0, 0.72, half + 0.3, half + 1.7][c], x = point.x + o * lx, z = point.z + o * lz, d = 0.5;
      floats[v] = x - x0;
      floats[v + 1] = terrain.heightAt(x, z) - (c === 0 || c === RIBBON - 1 ? 0.12 : 0);
      floats[v + 2] = z - z0;
      floats[v + 3] = first + row * 2;
      out[v + 4] = packNormal((terrain.heightAt(x + d, z) - terrain.heightAt(x - d, z)) / (2 * d), (terrain.heightAt(x, z + d) - terrain.heightAt(x, z - d)) / (2 * d));
      trailSoil(s, o, x, z, soil);
      out[v + 5] = packShares(soil.clay, soil.stones, soil.pebbles, soil.rock);
      out[v + 6] = packShares(soil.wet, soil.forest, soil.bark, soil.moor);
    }
  }
}
export function lengthOrigin(index: number, out: { x: number; z: number }): void {
  trail.point(index * LENGTH, 0, point);
  out.x = Math.round(point.x);
  out.z = Math.round(point.z);
}
