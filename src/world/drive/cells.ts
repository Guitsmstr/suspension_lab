import type { SolidSpec } from '../../vehicle/solidContacts';
import { lattice } from '../cocora/route';
import type { Occluder } from '../cocora/shadePainter';
import { ROCK_SHAPES, rockStands } from '../cocora/solidShapes';
import { newHit } from './curve';
import { floorDistance, LONE_PLANTS } from './landmarks';
import { LOOSE_OBJECTS } from './features';
import { LOG } from './floraSpecies';
import { biomeAt, hillHeight } from './land';
import { drivePoint, trailHalfWidth, trailIndex, trailLevel, WIDEST_HALF, wrapDistance } from './route';
import { GRIDS, palmCrownSize, rockShape, SPECIES, speciesIndex, type Grid, type Plant, type Site } from './species';
import { trailHeight, type DriveTerrain } from './terrain';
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

/** Lowest ground around the foot of a tree or under a rock: on a steep face it would hang in the air on the lower side. */
const footing = (t: DriveTerrain, x: number, z: number, r: number): number => Math.min(t.heightAt(x, z), t.heightAt(x - r, z), t.heightAt(x + r, z), t.heightAt(x, z - r), t.heightAt(x, z + r));
/** Reach of the foot of a trunk [m], and of a rock for its size. */
const TRUNK_FOOT = 0.35, ROCK_FOOT = 0.6;

/** The plant on a site of a lattice; returns whether there is one. */
export function plantAt(terrain: DriveTerrain, grid: Grid, i: number, j: number, out: Plant): boolean {
  const step = GRIDS[grid], salt = grid === 'canopy' ? 0 : grid === 'shrub' ? 7001 : 13007, draw = (k: number): number => lattice(i * 3 + salt + k * 911, j * 5 - k * 577);
  const x = site.x = (i + 0.08 + 0.84 * draw(1)) * step, z = site.z = (j + 0.08 + 0.84 * draw(2)) * step;
  biomeAt(x, z, site.biome);
  site.trail = trailDistance(x, z);
  if (site.trail < 0) return false;
  for (const p of LONE_PLANTS) if (Math.abs(x - p.x) < p.room && Math.abs(z - p.z) < p.room && Math.hypot(x - p.x, z - p.z) < (grid === 'canopy' ? p.room : 0.35 * p.room)) return false;
  const floor = floorDistance(x, z);
  if (floor < 0.4) return false;
  site.shore = shoreDistance(x, z);
  site.height = hillHeight(x, z);
  let roll = draw(3);
  for (const { s, i: index } of byGrid[grid]) {
    roll -= s.share(site);
    if (roll >= 0) continue;
    const size = s.size(draw(4), site);
    if (site.trail < s.clear[0] + s.clear[1] * size || site.shore < s.shore || floor < Math.min(4.5, 0.5 * s.wide * (s.id === 'palm' ? 1 : size))) return false;
    out.species = index;
    out.x = x;
    out.z = z;
    out.y = s.shade === 'rock' ? footing(terrain, x, z, ROCK_FOOT * size) : s.tall > 2 ? footing(terrain, x, z, TRUNK_FOOT) : terrain.heightAt(x, z);
    out.size = size;
    out.yaw = draw(5) * 2 * Math.PI;
    out.u = draw(6);
    out.v = draw(7);
    return !opensView(x, out.y + s.tall * size, z, s.id === 'palm' ? 0.4 : 0.15 + s.wide * size);
  }
  return false;
}

/** Loose objects stand this high, seen from the trail: a car passes over what is lower than its underside [m]. */
const STANDS = 0.45;
/** Least size of a log for that. */
const STOUT = STANDS / (LOG.radius * 1.75);
/** Size of a rock of a shape whose footprint has this radius. */
const rockSize = (radius: number, shape: number): number => radius / Math.sqrt(ROCK_SHAPES[shape][0] * ROCK_SHAPES[shape][1]);

/** Plants and stones put down one by one, by cell: boulders and logs of the obstacles, and lone trees. */
const placed = new Map<string, Plant[]>();
const put = (plant: Plant): void => {
  const key = `${Math.floor(plant.x / CELL)},${Math.floor(plant.z / CELL)}`, list = placed.get(key);
  if (list) list.push(plant);
  else placed.set(key, [plant]);
};
LONE_PLANTS.forEach(({ id, x, z, size, v }, k) => put({ species: speciesIndex(id), x, y: NaN, z, size, yaw: lattice(k, 11) * 2 * Math.PI, u: id === 'boulder' ? v : lattice(k, 13), v }));
{
  const boulder = speciesIndex('boulder'), log = speciesIndex('mossy-log'), at = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 };
  LOOSE_OBJECTS.forEach(({ s, o, size, kind }, k) => {
    drivePoint(s, o, at);
    const v = lattice(k, 7), wanted = STANDS + Math.max(0, trailLevel(s) - trailHeight(s, o)), top = (shape: number): number => rockSize(size, shape) * rockStands(shape);
    const shapes = ROCK_SHAPES.map((_, shape) => shape), tallest = Math.max(...shapes.map(top)), high = shapes.filter((shape) => top(shape) >= Math.min(wanted, tallest));
    const shape = high[Math.floor(lattice(k, 5) * high.length)], u = (shape + 0.5) / ROCK_SHAPES.length;
    // A log lies along the trail.
    const plant: Plant = kind === 'log' ? { species: log, x: at.x, y: NaN, z: at.z, size: Math.max(STOUT, size / LOG.length), yaw: at.yaw - Math.PI / 2, u, v }
      : { species: boulder, x: at.x, y: NaN, z: at.z, size: rockSize(size, shape), yaw: lattice(k, 6) * 2 * Math.PI, u, v };
    put(plant);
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
  out.push(...placedPlants(terrain, ci, cj).filter(({ species }) => grids.includes(SPECIES[species].grid)));
  return out;
}

/** What was put down one by one in a cell. */
export const placedPlants = (terrain: DriveTerrain, ci: number, cj: number): Plant[] => (placed.get(`${ci},${cj}`) ?? []).map((p) => {
  const { tall, shade } = SPECIES[p.species];
  return { ...p, y: tall > 2 ? footing(terrain, p.x, p.z, TRUNK_FOOT) : shade === 'rock' && p.size > 1.5 ? footing(terrain, p.x, p.z, ROCK_FOOT * p.size) : terrain.heightAt(p.x, p.z) };
});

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
