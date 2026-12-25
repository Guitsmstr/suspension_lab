/**
 * Where everything stands in the Cocora valley (E2-S17): one deterministic list,
 * independent of the graphics level, read by the drawing and by the physics.
 */
import { rng } from './random';
import { addCardSolids, addRockSolids, palmSolid, shrubSolid, treeSolid, postSolid } from './solidShapes';
import { CASCADE, cascadeRocks, shoreReach } from './stream';
import { COCORA_BOUND, ROUTE_LENGTH, STREAM_X, approachDistance, forestAt, hillsHeight, routePoint, streamDistance, streamZ, woodAt, type RoutePoint } from './route';
import type { CocoraTerrain } from './terrain';
import { SUN_WAY } from './weather';
import type { SolidSpec } from '../../vehicle/solidContacts';

export const COCORA_SEED = 0xc0c0a;
/** The bound stops the car's centre; its outline reaches a little further [m]. */
const REACH = COCORA_BOUND + 3;

export interface PalmPlant {
  x: number; y: number; z: number; r: number;
  /** Order of planting: the low level keeps the first ones beyond reach. */
  order: number;
  height: number; girth: number; lean: number; yaw: number; shade: number; crown: number; hue: number; light: number;
}
/** `u` and `v` are the draws that size, turn and tint a tree or shrub. */
export interface TreePlant { x: number; y: number; z: number; u: number; v: number }
/** A scanned rock or fern: `shape` is the piece of its set, `tone` its shade. */
export interface ScanItem { x: number; y: number; z: number; size: number; shape: number; yaw: number; tone: number }
export interface FencePost {
  x: number; y: number; z: number; height: number;
  tiltX: number; yaw: number; tiltZ: number; shade: number;
  /** A wire runs from the previous post. */
  joined: boolean;
}
/** A billboard tree; `d` is its distance to the middle of the valley. */
export interface Card { x: number; y: number; z: number; d: number; size: number; card: number; tint: number; mirror: number }

export interface CocoraPlacement {
  /** Nearest first. */
  palms: PalmPlant[];
  /** Round trees, tall trees, shrubs. */
  trees: [TreePlant[], TreePlant[], TreePlant[]];
  rocks: ScanItem[];
  ferns: ScanItem[];
  posts: FencePost[];
}

export function reachable(x: number, z: number, radius = 0): boolean {
  return Math.abs(x) - radius <= REACH && Math.abs(z) - radius <= REACH;
}

export const treeSize = (kind: number, t: TreePlant): number => kind === 2 ? 0.7 + t.u * 0.9 : 0.75 + t.u * 0.6;
export const treeStretch = (t: TreePlant): number => 0.85 + t.v * 0.35;

/** Cold placement only. Include both ends; the 0.2 m guard below covers
 * the largest centerline and width variation between adjacent samples. */
function routeSamples(): RoutePoint[] {
  return Array.from({ length: Math.ceil(ROUTE_LENGTH * 4) + 1 }, (_, i) =>
    routePoint(i * 0.25, 0, { x: 0, z: 0, yaw: 0, halfWidth: 0 }));
}

function clearance(x: number, z: number, route: RoutePoint[]): number {
  let best = Infinity;
  for (const p of route) {
    const d = Math.hypot(x - p.x, z - p.z) - p.halfWidth;
    if (d < best) best = d;
  }
  return best - 0.2;
}

export function cocoraPlacement(terrain: CocoraTerrain, seed = COCORA_SEED): CocoraPlacement {
  const route = routeSamples();
  const lim = COCORA_BOUND - 4;

  // --- Wax palms: loose groves in the pasture, thinning into the mist. ---
  let rand = rng(seed ^ 0x995f);
  const spots: [number, number, number, number][] = [];
  for (let tries = 0; spots.length < 400 && tries < 24000; tries++) {
    const r = 8 + 640 * rand() ** 1.15, a = rand() * Math.PI * 2;
    const x = 9 + Math.cos(a) * r, z = -28 + Math.sin(a) * r * 1.15;
    const grove = (Math.sin(x * 0.045 + 1.3) * Math.cos(z * 0.038) + 1) / 2;
    if (rand() > 0.10 + grove ** 2 || forestAt(x, z) > 0.45) continue;
    if (Math.max(Math.abs(x), Math.abs(z)) < 100 && clearance(x, z, route) < 4.6) continue;
    if (x > STREAM_X[0] && x < STREAM_X[1] && streamDistance(x, z) < 6 || hidesCascade(x, z)) continue;
    spots.push([x, hillsHeight(x, z), z, r]);
  }
  rand = rng(seed ^ 0x51d2);
  // Nearest first, so distant palms can use the light crown.
  const palms = spots.map((spot, order) => ({ spot, order })).sort((a, b) => a.spot[3] - b.spot[3])
    .map(({ spot: [x, y, z, r], order }): PalmPlant => ({
      x, y, z, r, order,
      height: rand() < 0.16 ? 5 + rand() * 8 : 17 + rand() * 23, girth: 0.8 + rand() * 0.45, lean: (rand() - 0.5) * 0.07,
      yaw: rand() * 6.28, shade: 0.72 + rand() * 0.38, crown: 0.85 + rand() * 0.35, hue: 0.17 + rand() * 0.06, light: 0.62 + rand() * 0.25,
    }));

  // --- Native trees and shrubs: ravines, stream banks, forest edge. ---
  const trees: CocoraPlacement['trees'] = [[], [], []];
  rand = rng(seed ^ 0x7e1);
  for (let tries = 0; tries < 12000; tries++) {
    const x = 10 + (rand() * 2 - 1) * TREE_REACH, z = -20 + (rand() * 2 - 1) * TREE_REACH;
    const inside = Math.max(Math.abs(x), Math.abs(z)) < 104;
    const c = inside ? clearance(x, z, route) : 99;
    const sd = x > STREAM_X[0] - 40 && x < STREAM_X[1] + 8 ? streamDistance(x, z) : 99;
    const want = Math.max(forestAt(x, z) * 0.9, sd > 6.5 && sd < 17 ? 0.75 : 0, 0.016);
    const roll = rand();
    if (c < 5.5 || sd < 6 || rand() > want) continue;
    const kind = c < 10 || roll < 0.45 ? 2 : roll < 0.8 ? 0 : 1;
    if (approachDistance(x, z) < 2.4 || hidesCascade(x, z) && (kind !== 2 || x < CASCADE.x + 9)) continue;
    if (trees[kind].length < [130, 60, 300][kind]) trees[kind].push({ x, y: hillsHeight(x, z), z, u: rand(), v: rand() });
  }

  // --- Scanned boulders and ferns. ---
  rand = rng(seed ^ 0xb3d0);
  const place = (count: number, minClear: number, maxClear: number): [number, number, number][] => {
    const pts: [number, number, number][] = [];
    for (let tries = 0; pts.length < count && tries < count * 40; tries++) {
      const x = (rand() * 2 - 1) * lim;
      const z = (rand() * 2 - 1) * lim;
      const c = clearance(x, z, route);
      if (c < minClear || c > maxClear) continue;
      pts.push([x, terrain.heightAt(x, z), z]);
    }
    return pts;
  };
  const rocks: [number, number, number, number][] = place(80, 2.2, 40)
    .map(([x, y, z]): [number, number, number, number] => [x, y, z, 0.35 + rand() ** 2 * 1.1]).filter(([x, , z, s]) => approachDistance(x, z) > s * 1.35);
  for (let i = 0; i < 190; i++) {
    const x = STREAM_X[0] + rand() * (STREAM_X[1] - STREAM_X[0]), side = rand() < 0.5 ? -1 : 1, z = streamZ(x) + side * (rand() < 0.3 ? rand() * 3 : 3 + rand() * 2.6);
    const size = 0.16 + rand() ** 2.2 * 0.95;
    if (clearance(x, z, route) < size * 1.35 + 0.1 || Math.abs(z) > 105) continue;
    rocks.push([x, terrain.heightAt(x, z), z, size]);
  }
  // Cobbles along both shores and both sides of the ford, where water meets land.
  for (let i = 0; i < 260; i++) {
    const x = i % 3 ? CASCADE.x + 8 + rand() * (STREAM_X[1] - CASCADE.x - 8) : 16.8 + (rand() < 0.5 ? -1 : 1) * (2.1 + rand() ** 2 * 1.4);
    const z = i % 3 ? streamZ(x) + (rand() < 0.5 ? -1 : 1) * (shoreReach(x, streamZ(x) + 4) - 0.6 + rand() * 1.3) : 15.4 + rand() * 14.5, size = 0.08 + rand() ** 2 * 0.26;
    if (clearance(x, z, route) < size * 1.35 + 0.1) continue;
    rocks.push([x, terrain.heightAt(x, z), z, size]);
  }
  rocks.push(...cascadeRocks());
  const ferns: [number, number, number, number][] = place(260, 1.1, 14)
    .filter(([x, , z]) => x < STREAM_X[0] || x > STREAM_X[1] || streamDistance(x, z) > 5.4).map(([x, y, z]) => [x, y, z, 0.7 + rand() * 0.8]);

  // --- Fences along the trail. ---
  const posts: FencePost[] = [];
  const p: RoutePoint = { x: 0, z: 0, yaw: 0, halfWidth: 0 };
  rand = rng(seed ^ 0xcb70);
  for (const [start, end, side] of [[2, 30, 1], [30, 60, -1], [62, 88, 1], [132, 157, 1], [172, 185, -1]]) {
    let joined = false;
    for (let s = start; s < end; s += 2.6) {
      routePoint(s + rand() * 0.24, side * (3.75 + rand() * 0.2), p);
      if (clearance(p.x, p.z, route) < 0.42) { joined = false; continue; }
      posts.push({
        x: p.x, y: terrain.heightAt(p.x, p.z), z: p.z, height: 1.25 + rand() * 0.25,
        tiltX: (rand() - 0.5) * 0.14, yaw: rand() * Math.PI, tiltZ: (rand() - 0.5) * 0.14, shade: 0.56 + rand() * 0.44, joined,
      });
      joined = true;
    }
  }

  return { palms, trees, rocks: scanSet(rocks, 7), ferns: scanSet(ferns, 4), posts };
}

/** Deals the pieces of a scanned set in turn; within a piece the largest come first and set the turns. */
function scanSet(items: readonly [number, number, number, number][], pieces: number): ScanItem[] {
  return Array.from({ length: pieces }, (_, shape) => items.filter((__, i) => i % pieces === shape).sort((a, b) => b[3] - a[3])
    .map(([x, y, z, size], i): ScanItem => ({ x, y, z, size, shape, yaw: (i * 2.399 + shape) % 6.28, tone: 0.8 + ((i * 0.37) % 1) * 0.4 }))).flat();
}

/** Every solid of the valley except the fence posts, which fall and are published apart. */
export function cocoraSolids(terrain: CocoraTerrain, placement: CocoraPlacement, seed = COCORA_SEED): SolidSpec[] {
  const out: SolidSpec[] = [];
  const add = (s: SolidSpec): void => { if (reachable(s.x, s.z, s.radius)) out.push(s); };
  for (const p of placement.palms) add(palmSolid(p.x, p.y, p.z, p.girth, p.height));
  placement.trees.forEach((list, kind) => {
    for (const t of list) add((kind === 2 ? shrubSolid : treeSolid)(t.x, t.y, t.z, treeSize(kind, t), treeStretch(t)));
  });
  const more: SolidSpec[] = [];
  for (const r of placement.rocks) {
    if (reachable(r.x, r.z, r.size * 1.2)) addRockSolids(more, r.x, r.y, r.z, terrain.heightAt(r.x, r.z), r.size, r.shape, r.yaw);
  }
  for (const c of forestCards(false, seed)) {
    if (reachable(c.x, c.z)) addCardSolids(more, c.x, hillsHeight(c.x, c.z), c.z, c.size, c.card);
  }
  more.forEach(add);
  return out;
}

export function fenceSolids(placement: CocoraPlacement): SolidSpec[] {
  return placement.posts.map((p) => postSolid(p.x, p.y, p.z, p.height));
}

/** Keeps the cascade, its chute and the view of both from the ford open. */
function hidesCascade(x: number, z: number): boolean {
  if (x < CASCADE.x) return x > CASCADE.x - 32 && streamDistance(x, z) < 4.5;
  // A wedge that opens from the cascade to the stretch of trail around the ford.
  const t = (x - CASCADE.x) / (14 - CASCADE.x);
  return t < 1 && z > CASCADE.z - 4.5 + (15 - CASCADE.z) * t && z < CASCADE.z + 4.5 + (22 - CASCADE.z) * t;
}

/** Half side of the area with 3D trees [m]; billboards take over outside it. */
const TREE_REACH = 118;

/**
 * Forest over the hills: one jittered spot per cell, so it covers any length.
 * Dense woods use whole groves; edges and pasture get single trees. A second
 * ring dresses the mountains with larger groves, only where they face the valley.
 */
function plantCards(reduced: boolean, seed: number): Card[] {
  const plants: Card[] = [], rand = rng(seed ^ 0xf0e57);
  const add = (x: number, y: number, z: number, d: number, size: number, card: number): void => {
    // Slopes that face the sun are lighter, so spurs and ravines read from across the valley.
    const lit = 0.55 - 1.1 * (hillsHeight(x + SUN_WAY.x * 24, z + SUN_WAY.z * 24) - y) / 24;
    plants.push({ x, y: y - size * 0.02, z, d, size, card, tint: 0.75 * Math.min(1, Math.max(0, lit)) + 0.25 * rand(), mirror: rand() < 0.5 ? 1 : -1 });
  };
  const cell = reduced ? 17 : 11;
  for (let j = Math.floor(-1000 / cell); j * cell < 1000; j++) for (let i = Math.floor(-760 / cell); i * cell < 780; i++) {
    const x = (i + rand()) * cell, z = (j + rand()) * cell, roll = rand(), u = rand(), v = rand();
    if (Math.abs(x - 10) < TREE_REACH && Math.abs(z + 20) < TREE_REACH) continue;
    const d = Math.hypot(x - 10, z + 20), y = hillsHeight(x, z), wood = woodAt(x, y, z);
    if (roll > Math.max(wood * (d > 520 ? 0.55 : 0.9), 0.035)) continue;
    const grove = wood > 0.55 && v < 0.75;
    add(x, y, z, d, grove ? 17 + 9 * u : v < 0.35 ? 5 + 3 * u : 9 + 5 * u, grove ? Math.floor(u * 2) : v < 0.35 ? 5 : 2 + Math.floor(u * 3));
  }
  const far = reduced ? 40 : 24;
  for (let z = -1500; z < 2100; z += far) for (let x = -1300; x < 1300; x += far) {
    if (Math.abs(z) < 990 && Math.abs(x - 10) < 760) continue;
    const px = x + rand() * far, pz = z + rand() * far, u = rand(), d = Math.hypot(px - 10, pz + 20), y = hillsHeight(px, pz);
    if (y < 90 || y - hillsHeight(px * (1 - 25 / d), pz * (1 - 25 / d)) < 2) continue;
    add(px, y, pz, d, (reduced ? 44 : 27) + 12 * u, Math.floor(u * 2));
  }
  return plants;
}

/**
 * The billboard forest of a level, nearest first: far ones are then mostly
 * hidden before they are shaded. Trees the car can reach are the full level's
 * in both, so they stand where their trunks collide.
 */
export function forestCards(reduced: boolean, seed = COCORA_SEED): Card[] {
  const full = plantCards(false, seed);
  const cards = reduced ? [...full.filter((c) => reachable(c.x, c.z)), ...plantCards(true, seed).filter((c) => !reachable(c.x, c.z))] : full;
  return cards.sort((a, b) => a.d - b.d);
}
