/**
 * The solid part of each thing Cocora draws (E2-S17): pure, per item, so any
 * stretch of valley can publish its own. Sizes follow the drawn shapes.
 */
import type { SolidSpec } from '../../vehicle/solidContacts';

/** Footprint half-axes (local x, z) and height of each scanned rock per unit of size. */
export const ROCK_SHAPES: readonly (readonly [number, number, number])[] = [
  [0.607, 0.493, 0.517], [0.811, 0.507, 0.603], [0.785, 0.710, 0.740], [1.052, 0.585, 1.257],
  [1.101, 0.778, 0.760], [0.987, 0.772, 1.285], [0.850, 0.607, 0.747],
];
/** Share of its size a rock is sunk into the ground. */
export const ROCK_SINK = 0.12;
/** Height of a rock above the ground it is sunk into, per unit of size. */
export const rockStands = (shape: number): number => ROCK_SHAPES[shape][2] * 0.92 - ROCK_SINK;
/** A rock that stands lower than this is not solid [m]. */
export const ROCK_MIN_HEIGHT = 0.25;
/** The cylinder stays a little inside the drawn footprint. */
const ROCK_INSET = 0.9;
/** A longer rock takes two cylinders along its long axis. */
const ROCK_ELONGATED = 1.35;

/** Wax palm: trunk radius at bumper height of a 0.235 → 0.155 shaft scaled by `girth`. */
export function palmSolid(x: number, ground: number, z: number, girth: number, height: number): SolidSpec {
  return { x, z, radius: 0.23 * girth, base: ground - 0.5, top: ground - 0.3 + height, kind: 'rigid' };
}

/** Native tree: its 0.26 → 0.10 stem at bumper height. */
export function treeSolid(x: number, ground: number, z: number, size: number, stretch: number): SolidSpec {
  return { x, z, radius: 0.24 * size, base: ground - 0.5, top: ground + 5 * size * stretch, kind: 'rigid' };
}

export function shrubSolid(x: number, ground: number, z: number, size: number, stretch: number): SolidSpec {
  return { x, z, radius: size, base: ground - 0.5, top: ground + 1.5 * size * stretch, kind: 'brush' };
}

export function postSolid(x: number, ground: number, z: number, height: number): SolidSpec {
  return { x, z, radius: 0.09, base: ground - 0.3, top: ground + height - 0.1, kind: 'post' };
}

/** Appends the solids of a scanned rock whose origin sits at (x, y, z); `ground` is the terrain there. */
export function addRockSolids(
  out: SolidSpec[], x: number, y: number, z: number, ground: number, size: number, shape: number, yaw: number,
): void {
  const [hx, hz, height] = ROCK_SHAPES[shape];
  const base = y - size * ROCK_SINK, top = base + size * height * 0.92;
  if (top - ground < ROCK_MIN_HEIGHT) return;
  if (hx / hz < ROCK_ELONGATED) {
    out.push({ x, z, radius: size * ROCK_INSET * Math.sqrt(hx * hz), base, top, kind: 'rigid' });
    return;
  }
  const radius = size * ROCK_INSET * hz, off = size * ROCK_INSET * hx - radius;
  for (const side of [-off, off]) {
    out.push({ x: x + Math.cos(yaw) * side, z: z - Math.sin(yaw) * side, radius, base, top, kind: 'rigid' });
  }
}

/** A billboard tree inside the driving bound: its trunk, or for low growth and groves, foliage. */
export function addCardSolids(out: SolidSpec[], x: number, ground: number, z: number, size: number, card: number): void {
  const base = ground - 0.5;
  // Atlas cells 0–1 are groves, 2–4 single trees, 5 a low bush.
  if (card === 5) {
    out.push({ x, z, radius: 0.22 * size, base, top: ground + 0.5 * size, kind: 'brush' });
    return;
  }
  const grove = card < 2;
  out.push({ x, z, radius: grove ? 0.45 : 0.035 * size, base, top: ground + 0.4 * size, kind: 'rigid' });
  if (grove) out.push({ x, z, radius: 0.22 * size, base, top: ground + 0.2 * size, kind: 'brush' });
}
