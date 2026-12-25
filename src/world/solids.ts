/**
 * Spatially hashed store of the solids of a world (E2-S17).
 *
 * Solids are added and removed by area, so a long drive can stream cells in
 * and out. Queries run inside the physics loop: they allocate nothing and
 * only visit the cells around the car, however many solids exist.
 */
import type { ObstacleSampler } from '../vehicle/vehicle';
import type { Solid, SolidField, SolidSpec } from '../vehicle/solidContacts';

const CELL = 8; // m
/** Keeps cell keys small non-negative integers for ±16 km. */
const OFFSET = 2048;
const STRIDE = 4096;
/** A post holds this much force; the impulse above it adds up [N]. */
export const POST_HOLD = 4_000;
/** Impulse above the hold that breaks a post [N·s]. */
export const POST_BREAK = 600;

export type AreaKey = string | number;

export class SolidStore implements SolidField, ObstacleSampler {
  private readonly cells = new Map<number, Solid[]>();
  private readonly areas = new Map<AreaKey, readonly Solid[]>();
  /** Largest radius ever added: how far beyond `reach` a solid's centre may be. */
  private margin = 0;
  /** Changes whenever a post falls or stands up, for the visuals. */
  version = 0;
  readonly solids: SolidField = this;

  /** No point obstacles: the car meets these solids with its outline. */
  near(): number {
    return 0;
  }

  /** Adds (or replaces) an area; the returned solids are in the order of `specs`. */
  add(area: AreaKey, specs: readonly SolidSpec[]): readonly Solid[] {
    this.remove(area);
    const added = specs.map((spec): Solid => ({ ...spec, broken: false, strain: 0, fallX: 0, fallZ: 0 }));
    for (const solid of added) {
      const key = cellKey(solid.x, solid.z);
      const cell = this.cells.get(key);
      if (cell) cell.push(solid);
      else this.cells.set(key, [solid]);
      this.margin = Math.max(this.margin, solid.radius);
    }
    this.areas.set(area, added);
    return added;
  }

  remove(area: AreaKey): void {
    for (const solid of this.areas.get(area) ?? []) {
      const key = cellKey(solid.x, solid.z);
      const cell = this.cells.get(key)!;
      cell.splice(cell.indexOf(solid), 1);
      if (cell.length === 0) this.cells.delete(key);
    }
    this.areas.delete(area);
  }

  get size(): number {
    let n = 0;
    for (const list of this.areas.values()) n += list.length;
    return n;
  }

  query(x: number, z: number, reach: number, out: Solid[]): number {
    const span = reach + this.margin;
    const x1 = Math.floor((x + span) / CELL), z1 = Math.floor((z + span) / CELL);
    let n = 0;
    // A non-finite position skips both loops; the step then resets the car.
    for (let iz = Math.floor((z - span) / CELL); iz <= z1; iz++) {
      for (let ix = Math.floor((x - span) / CELL); ix <= x1; ix++) {
        const cell = this.cells.get((ix + OFFSET) * STRIDE + iz + OFFSET);
        if (cell === undefined) continue;
        for (let i = 0; i < cell.length; i++) {
          const s = cell[i];
          const dx = s.x - x, dz = s.z - z, r = reach + s.radius;
          if (s.broken || dx * dx + dz * dz > r * r || n === out.length) continue;
          out[n++] = s;
        }
      }
    }
    return n;
  }

  knock(solid: Solid, force: number, dt: number, dirX: number, dirZ: number): void {
    if (solid.broken || force <= POST_HOLD) return;
    solid.strain += (force - POST_HOLD) * dt;
    if (solid.strain < POST_BREAK) return;
    solid.broken = true;
    solid.fallX = dirX;
    solid.fallZ = dirZ;
    this.version++;
  }

  restore(): void {
    this.areas.forEach(this.stand);
  }

  private readonly stand = (list: readonly Solid[]): void => {
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.broken) this.version++;
      s.broken = false;
      s.strain = 0;
    }
  };
}

function cellKey(x: number, z: number): number {
  return (Math.floor(x / CELL) + OFFSET) * STRIDE + Math.floor(z / CELL) + OFFSET;
}
