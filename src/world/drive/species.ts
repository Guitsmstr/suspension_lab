import type { SolidSpec } from '../../vehicle/solidContacts';
import { smooth, valueNoise } from '../cocora/route';
import type { Occluder } from '../cocora/shadePainter';
import { addRockSolids, palmSolid, ROCK_SHAPES, shrubSolid, treeSolid } from '../cocora/solidShapes';
import type { Biome } from './contract';
import { FLORA_SPECIES } from './floraSpecies';

/**
 * What grows and lies along the drive: how much of it, how large, and what the
 * car hits. A new kind needs a row here and its shapes in `looks.ts`. Pure
 * data and arithmetic: the main thread and the workers read the same table.
 */

/** Spacing of the three lattices plants stand on [m]: a site holds one plant at most. */
export const GRIDS = { canopy: 6, shrub: 3, floor: 1.5 } as const;
export type Grid = keyof typeof GRIDS;

/** A place where something may stand. */
export interface Site {
  x: number;
  z: number;
  biome: Biome;
  /** Height of the hills there [m]. */
  height: number;
  /** Metres beyond the edge of the trail, and beyond the stones of the nearest stream; large when far from either. */
  trail: number;
  shore: number;
}

export interface Plant {
  /** Index in `SPECIES`. */
  species: number;
  x: number;
  y: number;
  z: number;
  /** Scale of its shape; for a palm its height [m]. */
  size: number;
  yaw: number;
  /** Two draws in [0, 1) that shape and tint it. */
  u: number;
  v: number;
}

export interface Species {
  readonly id: string;
  readonly grid: Grid;
  /** Chance of taking a site [0, 1]; the shares of a lattice add up. */
  share(site: Readonly<Site>): number;
  /** Scale from a draw in [0, 1). */
  size(u: number, site: Readonly<Site>): number;
  /** Room kept from the edge of the trail [m]: a fixed part, and one that grows with the size. */
  readonly clear: readonly [number, number];
  /** Room kept from the stones of a stream [m]; negative where it may stand among them. */
  readonly shore: number;
  /** Height and half width of a plant of size 1, and how it shades the ground. */
  readonly tall: number;
  readonly wide: number;
  readonly shade: Occluder['kind'] | null;
  /** Multiplies the tint of its texture; hue, saturation and light. */
  tint(p: Readonly<Plant>, out: Tint): void;
  solids?(out: SolidSpec[], p: Readonly<Plant>, ground: number): void;
}
export interface Tint { r: number; g: number; b: number }


export function hsl(h: number, s: number, l: number, out: Tint): void {
  const q = l <= 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const channel = (t: number): number => {
    const k = t - Math.floor(t);
    return k < 1 / 6 ? p + (q - p) * 6 * k : k < 1 / 2 ? q : k < 2 / 3 ? p + (q - p) * 6 * (2 / 3 - k) : p;
  };
  out.r = channel(h + 1 / 3);
  out.g = channel(h);
  out.b = channel(h - 1 / 3);
}
const grey = (v: number, out: Tint): void => { out.r = out.g = out.b = v; };

/** Trees gather along the banks of the streams. */
/** Where cattle leave rank clumps standing [0, 1]; they graze the rest short. */
export const rank = (x: number, z: number): number => smooth((valueNoise(x / 26, z / 26 + 11) - 0.40) / 0.25);
/** Fields where stones lie strewn over the pasture. */
const strewn = ({ x, z }: Readonly<Site>): number => smooth((valueNoise(x / 31 + 9, z / 31) - 0.62) / 0.14);
const bank = (s: Readonly<Site>): number => smooth((s.shore - 0.5) / 2) * smooth((12 - s.shore) / 7) * (1 - s.biome.moor);
const leafTint = (p: Readonly<Plant>, out: Tint): void => hsl(0.13 + p.v * 0.10, 0.22, 0.52 + p.u * 0.36, out);
/** Taller or squatter crowns of the same tree. */
export const stretch = (p: Readonly<Plant>): number => 0.85 + p.v * 0.35;
export const palmGirth = (p: Readonly<Plant>): number => 0.8 + p.v * 0.45;
export const palmCrownSize = (p: Readonly<Plant>): number => 0.85 + p.u * 0.35;
export const rockShape = (p: Readonly<Plant>): number => Math.floor(p.u * ROCK_SHAPES.length);
const rockSolids = (out: SolidSpec[], p: Readonly<Plant>, ground: number): void => addRockSolids(out, p.x, p.y, p.z, ground, p.size, rockShape(p), p.yaw);
const rockTint = (p: Readonly<Plant>, out: Tint): void => grey(1.05 * (0.8 + p.v * 0.4), out);
/** Yellow guayacanes and purple sietecueros. */
const petals = ({ u, v }: Readonly<Plant>, out: Tint): void => {
  const light = 0.88 + 0.12 * u;
  if (v < 0.5) { out.r = light; out.g = 0.60 * light; out.b = 0.03; } else { out.r = 0.56 * light; out.g = 0.21 * light; out.b = 0.57 * light; }
};

export const SPECIES: readonly Species[] = [
  ...FLORA_SPECIES,
  {
    id: 'palm', grid: 'canopy', clear: [2.1, 0], shore: 2, tall: 1, wide: 3.6, shade: 'palm',
    share: ({ biome: b, height }) => 0.21 * b.palms * (1 - 0.8 * b.forest) + (0.012 * b.pasture + 0.035 * b.forest) * smooth((470 - height) / 90),
    size: (u) => u < 0.14 ? 5 + 57 * u : 17 + 26 * (u - 0.14),
    tint: (p, out) => hsl(0.17 + p.v * 0.06, 0.16, 0.62 + p.u * 0.25, out),
    solids: (out, p) => out.push(palmSolid(p.x, p.y, p.z, palmGirth(p), p.size)),
  },
  {
    id: 'round', grid: 'canopy', clear: [1.5, 0.9], shore: 0.6, tall: 9, wide: 3.9, shade: 'tree',
    share: (s) => 0.52 * s.biome.forest + 0.42 * bank(s) * (1 - s.biome.forest) + 0.006 * s.biome.pasture,
    size: (u) => 0.75 + u * 0.6, tint: leafTint,
    solids: (out, p) => out.push(treeSolid(p.x, p.y, p.z, p.size, stretch(p))),
  },
  {
    // Only where `landmarks.ts` puts one.
    id: 'bloom', grid: 'canopy', clear: [1.5, 0.9], shore: 0.6, tall: 9, wide: 3.9, shade: 'tree', share: () => 0, size: () => 1.2, tint: petals,
    solids: (out, p) => out.push(treeSolid(p.x, p.y, p.z, p.size, stretch(p))),
  },
  {
    id: 'tall', grid: 'canopy', clear: [1.3, 0.8], shore: 0.6, tall: 11, wide: 2.6, shade: 'tree',
    share: (s) => 0.34 * s.biome.forest + 0.10 * bank(s) * (1 - s.biome.forest),
    size: (u) => 0.75 + u * 0.7, tint: leafTint,
    solids: (out, p) => out.push(treeSolid(p.x, p.y, p.z, p.size, stretch(p))),
  },
  {
    id: 'shrub', grid: 'shrub', clear: [0.35, 1.1], shore: -0.4, tall: 1.5, wide: 1.4, shade: 'bush',
    share: (s) => 0.14 * s.biome.forest + 0.55 * s.biome.forest * (1 - s.biome.forest) + 0.16 * bank(s) + 0.008 * s.biome.pasture,
    size: (u) => 0.55 + u * u * 1.1, tint: leafTint,
    solids: (out, p) => out.push(shrubSolid(p.x, p.y, p.z, p.size, stretch(p))),
  },
  {
    id: 'boulder', grid: 'shrub', clear: [0.25, 1.15], shore: -20, tall: 0.8, wide: 0.9, shade: 'rock',
    share: (s) => 0.16 * s.biome.rock + 0.14 * s.biome.stones + (0.003 + 0.030 * strewn(s)) * s.biome.pasture + 0.012 * s.biome.moor + 0.006 * s.biome.forest,
    size: (u, s) => (s.biome.stones > 0.5 ? 0.22 + u ** 2.2 * 1.1 : 0.35 + u * u * (1.1 + 1.2 * s.biome.rock)), tint: rockTint, solids: rockSolids,
  },
  {
    id: 'stone', grid: 'floor', clear: [0.05, 1.2], shore: -20, tall: 0.8, wide: 0.9, shade: null,
    share: (s) => 0.34 * s.biome.stones + 0.05 * s.biome.rock + 0.11 * strewn(s) * s.biome.pasture + 0.03 * smooth((1.6 - s.trail) / 1.2),
    size: (u) => 0.08 + u * u * 0.26, tint: rockTint, solids: rockSolids,
  },
  {
    id: 'fern', grid: 'floor', clear: [0.25, 0.5], shore: 0.1, tall: 0.7, wide: 0.7, shade: null,
    share: (s) => (0.07 + 0.20 * smooth((3.5 - s.trail) / 3)) * s.biome.forest + 0.05 * bank(s) + 0.004 * s.biome.pasture,
    size: (u) => 0.7 + u * 0.8, tint: (p, out) => grey(0.95 * (0.8 + p.v * 0.4), out),
  },
  {
    // Rank grass that cattle leave standing: the same patches as in `windowBlocks`.
    id: 'clump', grid: 'floor', clear: [0.05, 0.35], shore: 0.1, tall: 0.95, wide: 0.75, shade: null,
    share: ({ x, z, biome: b }) => 0.17 * b.pasture * (1 - b.stones) * (1 - b.moor) * rank(x, z),
    size: (u) => 0.50 + 0.55 * u, tint: (p, out) => { out.r = 0.60 + 0.14 * p.v; out.g = 0.70 + 0.12 * p.v; out.b = 0.44; },
  },
];

export const speciesIndex = (id: string): number => SPECIES.findIndex((s) => s.id === id);
