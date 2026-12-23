import * as THREE from 'three';
import type { SolidKind, SolidSpec } from '../../vehicle/solidContacts';
import type { Occluder } from '../cocora/shade';
import type { Card } from './flora/cards';
import { frailejon, type Age } from './flora/frailejon';
import { floraMaterial, type FloraShade } from './flora/material';
import { chite, cushion, tussock } from './flora/moor';
import { ENCENILLO, LAUREL, forestTree, type TreeForm } from './flora/trees';
import { LOG, bromeliad, ferns, mossyLog, treeFern, yarumo } from './flora/undergrowth';
import type { Detail } from './flora/weave';

export { FloraCards, type Card, type CardPlant } from './flora/cards';
export { valleyShade, type FloraShade } from './flora/material';
export type { Detail } from './flora/weave';

/** The plants that give the páramo and the cloud forest of the Paseo del Cocora their identity. */
export type FloraId = 'frailejon-young' | 'frailejon-adult' | 'frailejon-old' | 'tussock' | 'cushion' | 'chite'
  | 'encenillo' | 'laurel' | 'yarumo' | 'tree-fern' | 'bromeliad' | 'ferns' | 'mossy-log';

export interface FloraSpecies {
  readonly id: FloraId;
  /** Share of `Biome` it grows by. */
  readonly home: 'moor' | 'forest';
  /** Steepest ground it stands on [m/m]; steeper, its foot would show. */
  readonly steepest: number;
  /** Plants per square metre where that share is 1. */
  readonly density: number;
  /** Individuals: seeds for `build`, each with its far picture if it has one. */
  readonly variants: readonly { readonly seed: number; readonly card: Card | null }[];
  readonly build: (seed: number, detail: Detail, reduced: boolean) => THREE.BufferGeometry;
  /** Distances where near gives way to mid, mid to the card, and the plant ends [m]. */
  readonly reach: readonly [near: number, mid: number, far: number];
  /** Range of instance scale, and of height once scaled [m]. */
  readonly scale: readonly [number, number];
  readonly height: readonly [number, number];
  /** Trunk radius at bumper height at scale 1 [m]; null where nothing stands that high. */
  readonly trunk: number | null;
  readonly solid: SolidKind | null;
  /** Footprint for the still shade, at scale 1; null when too small to darken the ground. */
  readonly shade: Pick<Occluder, 'height' | 'spread' | 'kind'> | null;
  /** Grows under the trees and takes their shade. */
  readonly under: boolean;
  /** How far the crown stands out towards local +X at its top [m]: turn it to the trail and it arches over. */
  readonly lean: number;
}

const frail = (age: Age, density: number, height: FloraSpecies['height'], trunk: number | null, shade: FloraSpecies['shade'], cards: readonly [Card, Card]): FloraSpecies => ({
  id: `frailejon-${age}`, home: 'moor', steepest: 0.7, density, variants: cards.map((card, i) => ({ seed: 20 + i, card })), build: (seed, detail, reduced) => frailejon(seed, age, detail, reduced),
  reach: [24, 78, 340], scale: [0.82, 1.18], height, trunk, solid: trunk ? 'rigid' : 'brush', shade, under: false, lean: 0,
});
const tree = (id: 'encenillo' | 'laurel', form: TreeForm, seed: number, density: number): FloraSpecies => ({
  id, home: 'forest', steepest: 0.8, density, variants: [0, 1].map((i) => ({ seed: seed + i, card: `${id}${i as 0 | 1}` as const })), build: (s, detail, reduced) => forestTree(s, form, detail, reduced),
  reach: [30, 85, 620], scale: [0.85, 1.25], height: [form.height * 0.76, form.height * 1.18], trunk: form.girth, solid: 'rigid',
  shade: { height: form.height * 0.85, spread: form.height * 0.42, kind: 'tree' }, under: false, lean: form.reach * 0.75,
});

export const FLORA: readonly FloraSpecies[] = [
  frail('young', 0.022, [0.40, 0.62], null, { height: 0.45, spread: 0.42, kind: 'bush' }, ['young0', 'young1']),
  frail('adult', 0.032, [1.20, 2.10], 0.17, { height: 1.5, spread: 0.42, kind: 'bush' }, ['adult0', 'adult1']),
  frail('old', 0.015, [2.60, 4.80], 0.16, { height: 3.5, spread: 0.42, kind: 'bush' }, ['old0', 'old1']),
  { id: 'tussock', home: 'moor', steepest: 1.0, density: 0.55, variants: [{ seed: 40, card: 'tussock0' }, { seed: 41, card: 'tussock1' }], build: tussock, reach: [13, 42, 170],
    scale: [0.65, 1.3], height: [0.5, 1.05], trunk: null, solid: null, shade: null, under: true, lean: 0 },
  { id: 'cushion', home: 'moor', steepest: 0.6, density: 0.030, variants: [{ seed: 50, card: null }, { seed: 51, card: null }], build: cushion, reach: [22, 60, 60],
    scale: [0.6, 1.6], height: [0.15, 0.42], trunk: null, solid: null, shade: null, under: true, lean: 0 },
  { id: 'chite', home: 'moor', steepest: 1.0, density: 0.018, variants: [{ seed: 60, card: 'chite0' }, { seed: 61, card: 'chite1' }], build: chite, reach: [24, 60, 220],
    scale: [0.7, 1.4], height: [0.75, 1.7], trunk: null, solid: 'brush', shade: { height: 1.0, spread: 0.55, kind: 'bush' }, under: false, lean: 0 },
  tree('encenillo', ENCENILLO, 70, 0.018),
  tree('laurel', LAUREL, 80, 0.010),
  { id: 'yarumo', home: 'forest', steepest: 0.8, density: 0.0022, variants: [{ seed: 90, card: 'yarumo0' }], build: yarumo, reach: [34, 95, 620],
    scale: [0.85, 1.3], height: [7.5, 13.5], trunk: 0.13, solid: 'rigid', shade: { height: 9.5, spread: 2.6, kind: 'tree' }, under: false, lean: 0 },
  { id: 'tree-fern', home: 'forest', steepest: 1.0, density: 0.012, variants: [{ seed: 100, card: 'fern0' }, { seed: 101, card: 'fern1' }], build: treeFern, reach: [26, 75, 260],
    scale: [0.75, 1.3], height: [2.6, 6.2], trunk: 0.12, solid: 'rigid', shade: { height: 3.4, spread: 1.7, kind: 'tree' }, under: true, lean: 0 },
  { id: 'bromeliad', home: 'forest', steepest: 1.4, density: 0.035, variants: [{ seed: 110, card: null }, { seed: 111, card: null }], build: bromeliad, reach: [16, 45, 45],
    scale: [0.7, 1.5], height: [0.25, 0.65], trunk: null, solid: null, shade: null, under: true, lean: 0 },
  { id: 'ferns', home: 'forest', steepest: 1.4, density: 0.16, variants: [{ seed: 120, card: null }, { seed: 121, card: null }], build: ferns, reach: [16, 45, 45],
    scale: [0.7, 1.7], height: [0.35, 1.0], trunk: null, solid: null, shade: null, under: true, lean: 0 },
  { id: 'mossy-log', home: 'forest', steepest: 0.4, density: 0.0016, variants: [{ seed: 130, card: null }, { seed: 131, card: null }], build: mossyLog, reach: [26, 80, 80],
    scale: [0.75, 1.25], height: [0.55, 1.15], trunk: LOG.radius, solid: 'rigid', shade: { height: 0.6, spread: 0.7, kind: 'rock' }, under: true, lean: 0 },
];

/** Height of the ground at (x, z) [m]. */
type Ground = (x: number, z: number) => number;

export function floraSpecies(id: FloraId): FloraSpecies {
  const found = FLORA.find((s) => s.id === id);
  if (!found) throw new Error(`No plant ${id}`);
  return found;
}

const place = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);

/** Matrix of one plant on the ground: upright, or, for a log, resting on both ends. */
export function floraPose(s: FloraSpecies, x: number, z: number, scale: number, yaw: number, ground: Ground, out: THREE.Matrix4): THREE.Matrix4 {
  if (s.id === 'mossy-log') {
    const dx = Math.cos(yaw) * LOG.length * 0.4 * scale, dz = -Math.sin(yaw) * LOG.length * 0.4 * scale;
    const a = ground(x - dx, z - dz), b = ground(x + dx, z + dz);
    turn.setFromUnitVectors(X, place.set(2 * dx, b - a, 2 * dz).normalize());
    place.set(x, (a + b) / 2, z);
  } else {
    turn.setFromAxisAngle(UP, yaw);
    place.set(x, ground(x, z), z);
  }
  return out.compose(place, turn, size.setScalar(scale));
}

/** Adds the solid part of one plant: a cylinder, or a row of them along a log. */
export function addFloraSolids(s: FloraSpecies, x: number, z: number, scale: number, yaw: number, ground: Ground, out: SolidSpec[]): void {
  if (!s.solid) return;
  if (s.id === 'mossy-log') {
    const radius = LOG.radius * scale, half = LOG.length / 2 * scale - radius;
    for (let i = -3; i <= 3; i++) {
      const px = x + Math.cos(yaw) * half * i / 3, pz = z - Math.sin(yaw) * half * i / 3, y = ground(px, pz);
      out.push({ x: px, z: pz, radius, base: y - 0.5, top: y + radius * 1.75, kind: s.solid });
    }
    return;
  }
  const [low, high] = s.height, [small, large] = s.scale, y = ground(x, z);
  const tall = low + (high - low) * (scale - small) / (large - small);
  // Leaves above a trunk do not stop a car; a bush is soft all over.
  out.push({ x, z, radius: (s.trunk ?? s.shade?.spread ?? 0.4) * scale, base: y - 0.5, top: y + tall * (s.solid === 'rigid' ? 0.7 : 0.9), kind: s.solid });
}

export interface FloraLevel { readonly geometry: THREE.BufferGeometry; readonly material: THREE.MeshLambertMaterial }

/**
 * Shapes and materials for one graphics level, built on first use and shared
 * by every cell of the world. The owner makes the instanced meshes.
 */
export class Flora {
  private readonly levels = new Map<string, FloraLevel>();
  private readonly materials = new Map<string, THREE.MeshLambertMaterial>();

  constructor(private readonly shade: FloraShade, readonly reduced: boolean) {}

  /** Reach of a species at this graphics level. */
  reach(s: FloraSpecies): readonly [number, number, number] {
    return this.reduced ? [s.reach[0] * 0.55, s.reach[1] * 0.6, s.reach[2]] : s.reach;
  }

  level(s: FloraSpecies, variant: number, detail: Detail): FloraLevel {
    const key = `${s.id} ${variant} ${detail}`, known = this.levels.get(key);
    if (known) return known;
    const [near, mid] = this.reach(s), level = {
      geometry: s.build(s.variants[variant].seed, detail, this.reduced),
      material: detail === 'near' ? this.material(-100, near, s.under) : this.material(near, mid, s.under),
    };
    this.levels.set(key, level);
    return level;
  }

  private material(from: number, to: number, under: boolean): THREE.MeshLambertMaterial {
    const key = `${from} ${to} ${under}`;
    let m = this.materials.get(key);
    if (!m) this.materials.set(key, m = floraMaterial({ from, to, shade: this.shade, under }));
    return m;
  }

  dispose(): void {
    for (const { geometry } of this.levels.values()) geometry.dispose();
    for (const m of this.materials.values()) m.dispose();
    this.levels.clear();
    this.materials.clear();
  }
}
