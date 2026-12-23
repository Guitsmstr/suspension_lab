import type { SolidSpec } from '../../vehicle/solidContacts';
import type { FencePost } from '../cocora/placement';
import { lattice } from '../cocora/route';
import { postSolid } from '../cocora/solidShapes';
import type { Biome } from './contract';
import { obstacleAt } from './features';
import { biomeAt } from './land';
import { DRIVE_LENGTH, drivePoint, trailHalfWidth, trailLevel, wrapDistance } from './route';
import type { DriveTerrain } from './terrain';
import { shoreDistance } from './water';

/**
 * Fences where the trail crosses pasture. A post comes from its number alone:
 * a farm fences a side of the trail or leaves it open for `FARM` metres, and
 * wood, water, steep banks and obstacles interrupt it.
 */

/** Length that is put up and taken down at once [m], and its posts on a side. */
export const SPAN = 42, SPANS = DRIVE_LENGTH / SPAN, SPAN_POSTS = 16;
const STEP = SPAN / SPAN_POSTS, FARM = DRIVE_LENGTH / 200, FENCED = 0.62;
/** Distance beyond the edge of the trail [m]. */
const BESIDE = 1.75;

export interface DrivePost extends FencePost { readonly number: number }

const at = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 };
const biome: Biome = { pasture: 0, palms: 0, forest: 0, moor: 0, stones: 0, rock: 0, wet: 0, floor: 0, mist: 0 };

function postAt(terrain: DriveTerrain, number: number, side: 1 | -1): DrivePost | null {
  const draw = (k: number): number => lattice(number * 3 + side + k * 911, 401 - k * 577), s = wrapDistance((number + 0.09 * draw(1)) * STEP);
  if (lattice(Math.floor(s / FARM) * 5 + side, 83) > FENCED || obstacleAt(s) >= 0) return null;
  drivePoint(s, side * (trailHalfWidth(s) + BESIDE + 0.2 * draw(2)), at);
  const { x, z, yaw } = at;
  biomeAt(x, z, biome);
  if (biome.pasture < 0.6 || biome.forest > 0.25 || biome.moor > 0.2 || biome.stones > 0.2 || biome.rock > 0.4 || shoreDistance(x, z) < 1.5) return null;
  const y = terrain.heightAt(x, z), dx = 0.6 * Math.cos(yaw), dz = -0.6 * Math.sin(yaw);
  if (Math.abs(y - trailLevel(s)) > 1.1 || Math.abs(terrain.heightAt(x + dx, z + dz) - terrain.heightAt(x - dx, z - dz)) > 0.75) return null;
  return { number, x, y, z, height: 1.25 + draw(3) * 0.25, tiltX: (draw(4) - 0.5) * 0.10, tiltZ: (draw(5) - 0.5) * 0.14, yaw: yaw + (draw(6) - 0.5) * 0.6, shade: 0.75 + draw(7) * 0.45, joined: false };
}

/** Posts of a span, one side after the other. */
export function fenceSpan(terrain: DriveTerrain, span: number): DrivePost[] {
  const out: DrivePost[] = [];
  for (const side of [1, -1] as const) for (let k = 0; k < SPAN_POSTS; k++) {
    const post = postAt(terrain, span * SPAN_POSTS + k, side);
    // The number tells the sides apart, so a wire never crosses the trail.
    if (post) out.push(side > 0 ? post : { ...post, number: -post.number - 2 });
  }
  return out;
}

export const postSolids = (posts: readonly DrivePost[]): SolidSpec[] => posts.map((p) => postSolid(p.x, p.y, p.z, p.height));
