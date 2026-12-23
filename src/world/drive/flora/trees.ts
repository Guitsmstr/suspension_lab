import * as THREE from 'three';
import { rng } from '../../cocora/random';
import { GOLDEN, Weave, aim, dim, type Detail, type Rgb, type Ring } from './weave';
import { bromeliadOn, fernOn } from './undergrowth';

/**
 * The bent trees of the cloud forest: mossy limbs loaded with bromeliads,
 * ferns and hanging moss under flat pads of leaves. Each reaches over to its
 * local +X, so two of them facing each other close over a trail.
 */
export interface TreeForm {
  height: number;
  /** Radius of the trunk over its roots [m]. */
  girth: number;
  /** How far the crown stands out towards +X [m]. */
  reach: number;
  limbs: number;
  /** Height kept free under the crown where it stands out over the trail [m]. */
  clear: number;
  leaf: 'small' | 'broad';
}
/** Encenillo, Weinmannia: small compound leaves, low and twisted. */
export const ENCENILLO: TreeForm = { height: 8.2, girth: 0.27, reach: 3.7, limbs: 6, clear: 3.9, leaf: 'small' };
/** A broad-leaved tree of the laurel kind: taller, darker, glossy. */
export const LAUREL: TreeForm = { height: 10.6, girth: 0.33, reach: 4.3, limbs: 7, clear: 4.2, leaf: 'broad' };

/** Trees that grew out over the trail for its light. */
export const ARCH: TreeForm = { height: 7.4, girth: 0.22, reach: 5.4, limbs: 6, clear: 5.0, leaf: 'small' };
export const BROAD_ARCH: TreeForm = { ...ARCH, height: 8.0, leaf: 'broad' };

/** Old man's beard in the shade of the wood: grey with a breath of green. */
const GREY: Rgb = [0.46, 0.53, 0.40];
/** Rings of bark in one tile, and their spacing [m]. */
const PER = 3, STEP = 1 / 3;
/** Trunks start this far below the ground, for steep banks [m]. */
const ROOTS = -1;
const UP = new THREE.Vector3(0, 1, 0);
const at = new THREE.Vector3(), way = new THREE.Vector3(), face = new THREE.Vector3(), normal = new THREE.Vector3(), along = new THREE.Vector3();

interface Limb { path: THREE.Vector3[]; from: number; to: number; sides: number }
const swing = (y: number): number => 0.0016 * Math.max(0, y) ** 1.9;

/** A path that wanders like old wood and bends towards `pull`. */
function grow(rand: () => number, start: THREE.Vector3, heading: THREE.Vector3, length: number, step: number, bent: number, pull: THREE.Vector3): THREE.Vector3[] {
  const path = [start.clone()], d = heading.clone().normalize(), count = Math.max(2, Math.round(length / step));
  const drift = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    if (i % 2 === 0) drift.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(bent);
    d.addScaledVector(drift, step).addScaledVector(pull, step).normalize();
    path.push(path[i].clone().addScaledVector(d, step));
  }
  return path;
}

/** Bends a path up to its free height as it leaves the foot of the tree. */
function lift(path: THREE.Vector3[], clear: number): void {
  for (const p of path) {
    const out = Math.min(1, Math.max(0, (Math.hypot(p.x, p.z) - 0.35) / 1.9));
    p.y += Math.max(0, clear - p.y) * out * out * (3 - 2 * out);
  }
}

export function forestTree(seed: number, form: TreeForm, detail: Detail, reduced = false): THREE.BufferGeometry {
  const rand = rng(seed ^ 0xf07e57), w = new Weave(), near = detail === 'near', { height, girth, reach, leaf } = form;
  // Both levels grow the same tree; mid only skips rings.
  const thin = (path: THREE.Vector3[]): THREE.Vector3[] => (near ? path : path.filter((_, i) => i % 3 === 0 || i === path.length - 1));
  const trunk = grow(rand, new THREE.Vector3(0.12, ROOTS, 0), way.set(-0.25 + 0.2 * rand(), 1, (rand() - 0.5) * 0.4).clone(), height * 0.60 - ROOTS, STEP, 1.15, new THREE.Vector3(reach * 0.055, 0.10, 0));
  lift(trunk, form.clear);
  const limbs: Limb[] = [{ path: thin(trunk), from: girth, to: girth * 0.42, sides: near ? (reduced ? 7 : 11) : 5 }];
  const tips: { at: THREE.Vector3; way: THREE.Vector3; size: number }[] = [];

  // Main limbs fan out of the upper trunk, most of them over the trail.
  for (let i = 0; i < form.limbs; i++) {
    const k = i / (form.limbs - 1), node = Math.round((0.46 + 0.54 * k) * (trunk.length - 1)), a = (i % 2 ? 1 : -1) * (0.25 + 1.15 * rand()) + (i % 3 === 2 ? Math.PI : 0);
    const out = i % 3 === 2 ? reach * 0.62 : reach, rise = 0.35 + 0.75 * k;
    const path = grow(rand, trunk[node], way.set(Math.cos(a), rise, Math.sin(a)).clone(), out * (0.82 + 0.3 * rand()), STEP, 1.9, new THREE.Vector3(0.06, 0.02 + 0.10 * k, 0));
    lift(path, form.clear);
    const thick = girth * (0.42 - 0.10 * k);
    limbs.push({ path: thin(path), from: thick, to: thick * 0.34, sides: near ? (reduced ? 4 : 6) : 3 });
    // Boughs carry the pads of leaves.
    for (let j = 0; j < 3; j++) {
      const t = 0.42 + 0.29 * j, from = path[Math.min(path.length - 1, Math.round(t * (path.length - 1)))], side = (j % 2 ? 1 : -1) * (0.6 + 0.6 * rand());
      const b = Math.atan2(path[path.length - 1].z - path[0].z, path[path.length - 1].x - path[0].x) + side;
      const bough = grow(rand, from, way.set(Math.cos(b), 0.45 + 0.4 * rand(), Math.sin(b)).clone(), 1.0 + 0.5 * rand(), 0.5, 1.6, new THREE.Vector3(0, 0.12, 0));
      lift(bough, form.clear);
      if (near) limbs.push({ path: bough, from: thick * 0.40, to: 0.012, sides: 3 });
      tips.push({ at: bough[bough.length - 1], way: bough[bough.length - 1].clone().sub(from).normalize(), size: 1.0 + 0.35 * rand() });
    }
    tips.push({ at: path[path.length - 1], way: path[path.length - 1].clone().sub(path[Math.max(0, path.length - 3)]).normalize(), size: 1.15 + 0.3 * rand() });
  }

  for (const [n, limb] of limbs.entries()) wood(w, rand, limb, n === 0 ? girth : 0, near);
  crown(w, rand, tips, leaf, near, reduced);
  w.unshadowed();
  moss(w, rand, limbs, form.clear, near, reduced);
  if (near) guests(w, rand, limbs, reduced);
  return w.build();
}

function wood(w: Weave, rand: () => number, { path, from, to, sides }: Limb, roots: number, near: boolean): void {
  const turn = rand() * 6.28;
  const rings = path.map((p, i): Ring => {
    const t = i / (path.length - 1), y = Math.max(0, p.y), foot = roots ? Math.exp(-y / 0.30) : 0;
    // Damp and dark at the foot, and in the shade of the crown.
    const lit = roots ? 0.70 + 0.3 * Math.min(1, y / 1.5) : 0.95;
    return { at: p, radius: (from + (to - from) * t ** 0.8) * (1 + 0.50 * foot), tone: dim([1.36, 1.38, 1.24], lit), sway: swing(p.y) };
  });
  const lumps = Array.from({ length: rings.length * 12 }, () => 0.86 + 0.30 * rand());
  // Roots run out from the foot as ribs; moss swells the rest unevenly.
  w.tube('bark', rings, sides, from > 0.2 ? 2 : 1, near ? PER : 1, (a, i) => {
    const foot = roots ? Math.exp(-Math.max(0, path[i].y) / 0.5) : 0;
    return (near ? lumps[i * 12 + Math.round(a / (Math.PI * 2) * sides) % 12] : 1) * (1 + foot * 0.5 * Math.max(-0.15, Math.cos(a * 4 + turn)));
  });
}

/** Pads of leafy shoots at the ends of the boughs, flat above and dark below. */
function crown(w: Weave, rand: () => number, tips: readonly { at: THREE.Vector3; way: THREE.Vector3; size: number }[], leaf: TreeForm['leaf'], near: boolean, reduced: boolean): void {
  const shoots = near ? (reduced ? 7 : 16) : 7, out = new THREE.Vector3();
  const top = Math.max(...tips.map((t) => t.at.y)), low = Math.min(...tips.map((t) => t.at.y));
  for (const tip of tips) {
    const high = 0.62 + 0.38 * (tip.at.y - low) / Math.max(0.1, top - low);
    for (let i = 0; i < shoots + 1; i++) {
      const inner = i === shoots, turn = i * GOLDEN + rand(), spread = 0.35 + 1.0 * Math.sqrt(i / shoots);
      aim(turn, spread, way, face);
      out.copy(way);
      way.addScaledVector(tip.way, 0.7).normalize();
      const size = tip.size * (inner ? 1.15 : near ? 0.70 + 0.28 * rand() : 1.02 + 0.25 * rand());
      at.copy(tip.at).addScaledVector(out, inner ? 0 : (0.06 + 0.40 * rand()) * tip.size);
      if (inner) {
        // A dense ball of leaves in the shade closes the pad.
        way.set(Math.cos(turn), 0.15, Math.sin(turn));
        face.set(-Math.sin(turn), 0.5, Math.cos(turn));
        at.addScaledVector(way, -size * 0.45).setY(at.y + 0.05);
      } else face.applyAxisAngle(way, (rand() - 0.5) * 1.4);
      normal.copy(out).multiplyScalar(0.7).addScaledVector(UP, 0.55).normalize();
      const light = high * (0.82 + 0.36 * rand()) * (inner ? 0.74 : 1), tone: Rgb = leaf === 'small' ? [1.05, 1, 0.92] : [0.98, 1, 0.98];
      const cell = `${leaf}${inner ? 0 : 1 + Math.floor(rand() * 2)}` as const;
      w.leaf({
        cell: cell as 'small0', at, way, face, length: size, width: size, segments: 1, fold: !near ? 0 : inner ? 0.26 : 0.18,
        root: dim(tone, light * 0.58), tip: dim(tone, light * 1.12), normal, sway: swing(tip.at.y), flutter: 0.045, through: 0.75,
      });
    }
  }
}

/** Moss fringes under every limb, and beards that hang from them. */
function moss(w: Weave, rand: () => number, limbs: readonly Limb[], clear: number, near: boolean, reduced: boolean): void {
  for (const [n, { path, from, to }] of limbs.entries()) {
    const last = path.length - 1;
    for (let i = n ? 0 : 5; i < last; i++) {
      const a = path[i], b = path[i + 1], length = a.distanceTo(b), radius = from + (to - from) * (i / last) ** 0.8;
      way.copy(b).sub(a).normalize();
      const level = Math.sqrt(1 - way.y * way.y);
      if (near && (n > 0 || i % 2) && level > 0.35 && radius > 0.02) {
        // The fringe runs along the limb and hangs across it.
        along.copy(way);
        face.set(way.z, 0, -way.x).normalize();
        at.copy(a).add(b).multiplyScalar(0.5).addScaledVector(face, (rand() - 0.5) * radius).setY(at.y - radius * 0.45);
        const tone = 0.75 + 0.4 * rand();
        w.leaf({ cell: 'fringe', hang: true, at, way: way.set(0, -1, 0), along, face, length: 0.14 + 0.16 * rand(), width: length * 1.12, segments: 1, root: dim([0.8, 0.8, 0.8], tone), tip: dim([1.1, 1.1, 1.0], tone), sway: swing(a.y), flutter: 0.015, through: 0.4, twoSided: true });
      }
      const chance = (n === 0 ? 0.10 : 0.44) * level * (reduced ? 0.6 : 1) * (near ? 1 : 0.6);
      if (rand() > chance || a.y < 2.6) continue;
      // Over the trail it ends well above the cars.
      const free = Math.hypot(a.x, a.z) > 1.4 ? clear - 0.75 : 2.2;
      const pale = rand() < 0.55, long = Math.min(a.y - free, (pale ? 0.62 : 0.78) * (0.45 + 0.9 * rand())), turn = rand() * 3.14, tone = 0.80 + 0.35 * rand();
      for (let c = 0; c < (near ? 3 : 1); c++) {
        face.set(Math.cos(turn + c * 1.05), 0, Math.sin(turn + c * 1.05));
        w.leaf({ cell: pale ? 'beard0' : 'beard1', hang: true, at: at.copy(a).setY(a.y - radius * 0.5), way: way.set((rand() - 0.5) * 0.1, -1, (rand() - 0.5) * 0.1), face, length: long, width: long * (near ? 0.22 : 0.30), segments: near ? 2 : 1, root: dim(pale ? GREY : [0.75, 0.75, 0.75], tone * (pale ? 0.8 : 1)), tip: dim(pale ? GREY : [1, 1, 1], tone), sway: swing(a.y), flutter: 0.14, through: 0.45, twoSided: true });
      }
    }
  }
}

/** Bromeliads that sit on the limbs, and ferns that climb the trunk. */
function guests(w: Weave, rand: () => number, limbs: readonly Limb[], reduced: boolean): void {
  const main = limbs.filter((l) => l.sides > 3 && l.path.length > 4).slice(1);
  for (const [i, { path, from }] of main.entries()) {
    if (reduced && i % 2) continue;
    const node = 1 + Math.floor(rand() * (path.length - 3));
    bromeliadOn(w, rand, at.copy(path[node]).setY(path[node].y + from * 0.5).clone(), 0.30 + 0.16 * rand(), reduced ? 8 : 12, i % 3 === 1, swing(path[node].y), 0.55);
  }
  const { path, from } = limbs[0];
  for (let i = 0; i < (reduced ? 1 : 3); i++) {
    const node = 6 + i * 2 + Math.floor(rand() * 2), a = rand() * 6.28;
    if (node >= path.length) break;
    way.set(Math.cos(a), 0.35, Math.sin(a));
    fernOn(w, rand, path[node].clone().addScaledVector(way, from * 0.7), way.clone(), 0.55 + 0.2 * rand(), 6, swing(path[node].y));
  }
}
