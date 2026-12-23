import * as THREE from 'three';
import { rng } from '../../cocora/random';
import { GOLDEN, Weave, aim, dim, mix, type Detail, type Rgb } from './weave';

/**
 * Frailejón, Espeletia hartwegiana: a dome of thick woolly leaves on a column
 * wrapped in the dry ones of past years. The column grows about a centimetre
 * a year, so the tall ones are centuries old.
 */
export type Age = 'young' | 'adult' | 'old';

interface Build { column: readonly [number, number]; girth: number; leaf: number; leaves: number; hanging: number }
const BUILD: Record<Age, Build> = {
  young: { column: [0, 0.05], girth: 0.10, leaf: 0.44, leaves: 80, hanging: 14 },
  adult: { column: [0.70, 1.25], girth: 0.19, leaf: 0.55, leaves: 118, hanging: 34 },
  old: { column: [2.2, 3.2], girth: 0.21, leaf: 0.60, leaves: 118, hanging: 34 },
};
/** Side of the dry-leaf tile [m], and rings of the column in it. */
const COAT = 1.2;
/** Wool takes the green out of the full leaves. */
const SILVER: Rgb = [1.18, 1.10, 1.30];
/** Old leaves weather to grey. */
const DRY: Rgb = [0.90, 0.93, 0.95];

const at = new THREE.Vector3(), way = new THREE.Vector3(), face = new THREE.Vector3();
const lean = (turn: number, tilt: number): void => aim(turn, tilt, way, face);

/** Odd seeds flower. */
export function frailejon(seed: number, age: Age, detail: Detail, reduced = false): THREE.BufferGeometry {
  const rand = rng(seed ^ 0xe59e1), w = new Weave(), b = BUILD[age], near = detail === 'near';
  const height = b.column[0] + (b.column[1] - b.column[0]) * rand(), top = height + (age === 'young' ? 0.06 : 0.02);
  const share = near ? (reduced ? 0.55 : 1) : 0.44, wide = near ? (reduced ? 1.35 : 1) : 1.70;
  const live = Math.round(b.leaves * share), hanging = Math.round(b.hanging * share);
  const sway = (y: number): number => 0.018 * Math.max(0, y) ** 1.5 / 3;

  // The living dome, from the pale bud at the centre to the full leaves of the rim.
  for (let i = 0; i < live; i++) {
    const k = i / (live - 1), turn = i * GOLDEN + rand() * 0.25, tilt = 0.06 + 1.42 * k ** 0.92 + (rand() - 0.5) * 0.14;
    const length = b.leaf * (0.52 + 0.48 * Math.min(1, k * 2.6)) * (0.92 + 0.16 * rand());
    lean(turn, tilt);
    at.set(Math.cos(turn) * (0.018 + 0.05 * k), top + 0.08 - 0.13 * k, Math.sin(turn) * (0.018 + 0.05 * k));
    const light = 0.80 + 0.24 * rand(), full = mix([1.30, 1.22, 1.32], SILVER, Math.min(1, k * 1.7));
    w.leaf({
      cell: 'leaf', at, way, face, length, width: length * 0.34 * wide * (0.94 + 0.16 * rand()), segments: near ? (reduced ? 2 : 3) : 1,
      fold: near ? 0.15 - 0.05 * k : 0, curl: near ? -0.42 + 0.85 * k + (rand() - 0.5) * 0.35 : 0,
      root: dim(full, light * (0.46 + 0.10 * k)), tip: dim(full, light), sway: sway(top), flutter: 0.008, through: 0.08, twoSided: true,
    });
  }
  // Leaves past their time fold down over the column and dry.
  for (let i = 0; i < hanging; i++) {
    const k = i / hanging, turn = i * GOLDEN + 1 + rand() * 0.4, tilt = 1.42 + 1.28 * k ** 0.75 + (rand() - 0.5) * 0.18, dry = k > 0.80;
    const length = b.leaf * (0.86 + 0.2 * rand());
    lean(turn, tilt);
    at.set(Math.cos(turn) * 0.07, top - 0.05 - 0.09 * k, Math.sin(turn) * 0.07);
    const light = (0.86 - 0.26 * k) * (0.85 + 0.25 * rand());
    w.leaf({
      cell: dry ? 'dead' : 'grey', at, way, face, length, width: length * 0.25 * wide * (dry ? 1.05 : 1), segments: near ? (reduced ? 2 : 3) : 1,
      fold: near ? 0.10 : 0, curl: near ? 0.30 + 0.5 * rand() : 0,
      root: dim([1, 1, 1], light * 0.55), tip: dim([1, 1, 1], light), sway: sway(top), flutter: 0.006, through: 0.08, twoSided: true,
    });
  }
  if (height > 0.3) column(w, rand, height, b.girth, near, reduced, sway);
  if (seed & 1) flowers(w, rand, top, b.leaf, near, sway(top));
  return w.build();
}

function column(w: Weave, rand: () => number, height: number, girth: number, near: boolean, reduced: boolean, sway: (y: number) => number): void {
  const per = near ? 4 : 2, step = COAT / per, count = Math.ceil((height + 0.35) / step), sides = near ? (reduced ? 7 : 10) : 6;
  const bow = (rand() - 0.5) * 0.10, turn = rand() * 6.28;
  // Broad under the leaves; near the ground the coat has weathered away.
  const radius = (y: number): number => girth * (0.66 + 0.40 * Math.min(1, Math.max(0, y) / Math.min(1.6, height * 0.85)) ** 0.8);
  const middle = (y: number, out: THREE.Vector3): THREE.Vector3 => {
    const k = Math.sin(Math.PI * Math.min(1, Math.max(0, y / height))) * bow * height * 0.35;
    return out.set(Math.cos(turn) * k, y, Math.sin(turn) * k);
  };
  const rings = Array.from({ length: count + 1 }, (_, i) => {
    // The coat hangs from the top, so its first tile starts there; the foot goes into the ground.
    const y = height - (i === count ? 0 : 0.06) - (count - i) * step;
    const lit = 0.72 + 0.34 * Math.min(1, Math.max(0, y) / 0.6) - (height - y < 0.3 ? 0.22 : 0);
    return { at: middle(y, new THREE.Vector3()), radius: radius(y) * (i === count ? 0.30 : 1), tone: dim(near ? [0.88, 0.90, 0.91] : [1.12, 1.14, 1.12], lit), sway: sway(y) };
  });
  const lumps = Array.from({ length: (count + 1) * 16 }, () => 0.90 + 0.22 * rand());
  w.tube('thatch', rings, sides, 1, per, (a, i) => lumps[i * 16 + Math.round(a / (Math.PI * 2) * sides) % sides]);
  w.unshadowed();
  if (!near) return;
  // Layers of dry leaves that stand off the coat, each over the one below, give it depth and a ragged outline.
  const layers = Math.floor((height - 0.10) / (reduced ? 0.30 : 0.17)), panels = reduced ? 5 : 7;
  for (let j = 0; j < layers; j++) for (let i = 0; i < panels; i++) {
    const y = height - 0.05 - (height - 0.24) * (j + 0.4 * rand()) / layers, a = (i + 0.5 * (j % 2) + 0.3 * rand()) / panels * Math.PI * 2, r = radius(y);
    lean(a, 2.74 + 0.22 * rand());
    middle(y, at);
    at.x += Math.cos(a) * r * 0.90; at.z += Math.sin(a) * r * 0.90;
    const shade = 0.72 + 0.36 * rand();
    const width = r * 2.35 * Math.PI / panels * 1.25;
    w.leaf({
      cell: 'skirt', hang: true, at, way, face, length: 0.21 + 0.08 * rand(), width, fold: -0.32 * r / width, segments: 1,
      root: dim(DRY, shade * 0.5), tip: dim(DRY, shade), sway: sway(y), flutter: 0.003, through: 0.05, twoSided: true,
    });
  }
}

/** Woolly stalks that rise between the leaves and bow outwards, each with a few yellow heads. */
function flowers(w: Weave, rand: () => number, top: number, leaf: number, near: boolean, sway: number): void {
  const count = near ? 8 : 5;
  for (let i = 0; i < count; i++) {
    const a = i / count * Math.PI * 2 + rand() * 0.6, tilt = 0.55 + 0.35 * rand(), length = leaf * (0.86 + 0.22 * rand()), spent = rand() < 0.3;
    lean(a, tilt);
    at.set(Math.cos(a) * 0.05, top, Math.sin(a) * 0.05);
    if (near) {
      w.leaf({ cell: 'stalk', at, way, face, length, width: 0.042, segments: 2, curl: 0.5, root: [0.7, 0.7, 0.7], tip: [1, 1, 1], sway, flutter: 0.010, through: 0.1, twoSided: true });
    }
    const x = Math.cos(a), z = Math.sin(a), reach = 0.05 + Math.sin(tilt + 0.22) * length, y = top + Math.cos(tilt + 0.22) * length;
    const heads = near ? 4 : 1, size = near ? 0.085 : 0.17;
    for (let h = 0; h < heads; h++) {
      const b = h * 2.1 + rand(), off = near ? 0.055 : 0;
      way.set(-x * 0.55 + Math.cos(b) * 0.3, 0.8, -z * 0.55 + Math.sin(b) * 0.3);
      face.set(x * 0.9 + Math.cos(b) * 0.6, 0.35 + 0.4 * rand(), z * 0.9 + Math.sin(b) * 0.6);
      at.set(x * reach + Math.cos(b) * off, y + Math.sin(b * 1.7) * off * 0.7, z * reach + Math.sin(b) * off).addScaledVector(way.normalize(), -size / 2);
      w.leaf({ cell: spent || h === 3 ? 'flower1' : 'flower0', at, way, face, length: size, width: size, segments: 1, root: [0.95, 0.95, 0.95], tip: [1, 1, 1], sway, flutter: 0.012, through: 0.35, twoSided: true });
    }
  }
}
