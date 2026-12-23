import type { SolidSpec } from '../../vehicle/solidContacts';
import { lattice } from '../cocora/route';
import type { Occluder } from '../cocora/shadePainter';
import { ROCK_SHAPES } from '../cocora/solidShapes';
import { newHit } from './curve';
import { LOOSE_OBJECTS } from './features';
import { biomeAt, hillHeight } from './land';
import { drivePoint, trailHalfWidth, trailIndex, WIDEST_HALF, wrapDistance } from './route';
import { GRIDS, palmCrownSize, rockShape, SPECIES, speciesIndex, type Grid, type Plant, type Site } from './species';
import type { DriveTerrain } from './terrain';
import { opensView } from './views';
import { shoreDistance } from './water';

/**
 * The plants and stones of a square of land. Each comes from its place alone,
 * so a cell is the same whenever, wherever and at whatever level it is made.
 */

/** Side of a cell [m]: a whole number of sites of every lattice. */
export const CELL = 36;

/** Trees may reach over the trail, so it is looked for this far away [m]. */
const TRAIL_NEAR = 20;
const beside = trailIndex(WIDEST_HALF + TRAIL_NEAR, 12), hit = newHit();
const site: Site = { x: 0, z: 0, biome: { pasture: 0, palms: 0, forest: 0, moor: 0, stones: 0, rock: 0, wet: 0, floor: 0, mist: 0 }, height: 0, trail: 0, shore: 0 };
const GRID_LIST = Object.keys(GRIDS) as Grid[];
const byGrid = Object.fromEntries(GRID_LIST.map((grid) => [grid, SPECIES.map((s, i) => ({ s, i })).filter(({ s }) => s.grid === grid)])) as Record<Grid, { s: (typeof SPECIES)[number]; i: number }[]>;

/** Distance to the edge of the trail [m]. */
export function trailDistance(x: number, z: number): number {
  beside.nearest(x, z, hit);
  return hit.curve < 0 ? TRAIL_NEAR : hit.distance - trailHalfWidth(wrapDistance(hit.s));
}

/** The plant on a site of a lattice; returns whether there is one. */
export function plantAt(terrain: DriveTerrain, grid: Grid, i: number, j: number, out: Plant): boolean {
  const step = GRIDS[grid], salt = grid === 'canopy' ? 0 : grid === 'shrub' ? 7001 : 13007, draw = (k: number): number => lattice(i * 3 + salt + k * 911, j * 5 - k * 577);
  const x = site.x = (i + 0.08 + 0.84 * draw(1)) * step, z = site.z = (j + 0.08 + 0.84 * draw(2)) * step;
  biomeAt(x, z, site.biome);
  site.trail = trailDistance(x, z);
  if (site.trail < 0) return false;
  site.shore = shoreDistance(x, z);
  site.height = hillHeight(x, z);
  let roll = draw(3);
  for (const { s, i: index } of byGrid[grid]) {
    roll -= s.share(site);
    if (roll >= 0) continue;
    const size = s.size(draw(4), site);
    if (site.trail < s.clear[0] + s.clear[1] * size || site.shore < s.shore) return false;
    out.species = index;
    out.x = x;
    out.z = z;
    out.y = terrain.heightAt(x, z);
    out.size = size;
    out.yaw = draw(5) * 2 * Math.PI;
    out.u = draw(6);
    out.v = draw(7);
    return !opensView(x, out.y + s.tall * size, z, s.id === 'palm' ? 0.4 : 0.15 + s.wide * size);
  }
  return false;
}

/** Boulders and logs of the obstacles, by cell. */
const placed = new Map<string, Plant[]>();
{
  const boulder = speciesIndex('boulder'), at = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 };
  LOOSE_OBJECTS.forEach(({ s, o, size, kind }, k) => {
    if (kind !== 'boulder') return;
    drivePoint(s, o, at);
    const u = lattice(k, 5), [hx, hz] = ROCK_SHAPES[Math.floor(u * ROCK_SHAPES.length)];
    const plant: Plant = { species: boulder, x: at.x, y: NaN, z: at.z, size: size / Math.sqrt(hx * hz), yaw: lattice(k, 6) * 2 * Math.PI, u, v: lattice(k, 7) };
    const key = `${Math.floor(at.x / CELL)},${Math.floor(at.z / CELL)}`, list = placed.get(key);
    if (list) list.push(plant);
    else placed.set(key, [plant]);
  });
}

const spare = (): Plant => ({ species: 0, x: 0, y: 0, z: 0, size: 0, yaw: 0, u: 0, v: 0 });

/** Everything that stands in a cell. */
export function plantCell(terrain: DriveTerrain, ci: number, cj: number, grids: readonly Grid[] = GRID_LIST): Plant[] {
  const out: Plant[] = [];
  let plant = spare();
  for (const grid of grids) {
    const n = Math.round(CELL / GRIDS[grid]);
    for (let j = cj * n; j < (cj + 1) * n; j++) for (let i = ci * n; i < (ci + 1) * n; i++) {
      if (!plantAt(terrain, grid, i, j, plant)) continue;
      out.push(plant);
      plant = spare();
    }
  }
  if (grids.includes('shrub')) for (const p of placed.get(`${ci},${cj}`) ?? []) out.push({ ...p, y: terrain.heightAt(p.x, p.z) });
  return out;
}

export function plantSolids(plants: readonly Plant[]): SolidSpec[] {
  const out: SolidSpec[] = [];
  for (const p of plants) SPECIES[p.species].solids?.(out, p, p.y);
  return out;
}

/** How a plant darkens the ground, or null for the small ones. */
export function plantShade(p: Readonly<Plant>, out: Occluder): boolean {
  const s = SPECIES[p.species];
  if (s.shade === null || (s.shade === 'rock' && p.size < 0.2)) return false;
  out.x = p.x;
  out.z = p.z;
  out.kind = s.shade;
  out.height = s.shade === 'rock' ? p.size : s.tall * p.size;
  out.spread = s.shade === 'palm' ? palmCrownSize(p) : s.shade === 'rock' ? p.size * ROCK_SHAPES[rockShape(p)][0] : s.wide * p.size;
  return true;
}
