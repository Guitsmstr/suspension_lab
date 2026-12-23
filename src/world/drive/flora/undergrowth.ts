import * as THREE from 'three';
import { rng } from '../../cocora/foliage';
import { GOLDEN, Weave, aim, dim, type Detail, type Rgb } from './weave';

/** Plants of the cloud-forest floor and of its trunks: bromeliads, ferns, tree ferns, yarumos and mossy logs. */

const at = new THREE.Vector3(), way = new THREE.Vector3(), face = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** A rosette of stiff strap leaves; `red` ones are the sun-burnt species. */
export function bromeliadOn(w: Weave, rand: () => number, root: THREE.Vector3, size: number, leaves: number, red: boolean, sway: number, light: number, segments = 2): void {
  for (let i = 0; i < leaves; i++) {
    const k = i / (leaves - 1), turn = i * GOLDEN + rand() * 0.3, length = size * (0.72 + 0.34 * k) * (0.88 + 0.24 * rand());
    aim(turn, 0.22 + 1.05 * k, way, face);
    at.copy(root).addScaledVector(way, 0.02).setY(root.y - 0.03 * k);
    const shade = (0.75 + 0.35 * rand()) * light / 0.7;
    w.leaf({
      cell: red ? 'bract1' : 'bract0', at, way, face, length, width: length * 0.21, segments, fold: 0.10, curl: 0.35 + 0.75 * k,
      root: dim([1, 1, 1], shade * 0.55), tip: dim([1, 1, 1], shade), sway, flutter: 0.004, through: 0.55, twoSided: true,
    });
  }
}

/** Both halves of a fern frond, folded along the midrib. */
function frond(w: Weave, cell: 'fern' | 'frond', length: number, width: number, segments: number, curl: number, root: Rgb, tip: Rgb, sway: number, flutter: number, through: number): void {
  w.leaf({ cell, half: true, at, way, face, length, width, segments, fold: 0.07, curl, root, tip, sway, flutter, through, twoSided: true });
}

/** A tuft of simple ferns that grows out along `axis`. */
export function fernOn(w: Weave, rand: () => number, root: THREE.Vector3, axis: THREE.Vector3, size: number, fronds: number, sway: number, segments = 2): void {
  const turnTo = new THREE.Quaternion().setFromUnitVectors(UP, axis.clone().normalize());
  for (let i = 0; i < fronds; i++) {
    const length = size * (0.75 + 0.45 * rand());
    aim(i * GOLDEN + rand() * 0.6, 0.35 + 0.75 * Math.sqrt((i + 0.5) / fronds), way, face);
    way.applyQuaternion(turnTo); face.applyQuaternion(turnTo);
    if (face.y < 0) face.negate();
    at.copy(root);
    const light = 0.75 + 0.4 * rand();
    frond(w, 'fern', length, length * 0.42, segments, 0.9 + 0.7 * rand(), dim([1, 1, 1], light * 0.55), dim([1, 1, 1], light), sway, 0.03, 0.8);
  }
}

/** Bromeliad for banks and rocks, 0.7 m across; odd seeds are the red species. */
export function bromeliad(seed: number, detail: Detail, reduced = false): THREE.BufferGeometry {
  const rand = rng(seed ^ 0xb703), w = new Weave(), near = detail === 'near';
  bromeliadOn(w, rand, new THREE.Vector3(0, 0.02, 0), 0.52, near ? (reduced ? 14 : 24) : 9, !!(seed & 1), 0.004, 0.7, near ? 3 : 1);
  return w.build();
}

/** Clump of ferns for banks, 0.6 m high. */
export function ferns(seed: number, detail: Detail, reduced = false): THREE.BufferGeometry {
  const rand = rng(seed ^ 0xfe27), w = new Weave(), near = detail === 'near';
  fernOn(w, rand, new THREE.Vector3(0, -0.03, 0), UP, 0.82, near ? (reduced ? 8 : 14) : 6, 0.006, near ? 3 : 1);
  return w.build();
}

/** Tree fern, Cyathea: a dark fibrous trunk under a parasol of fronds 2.4 m long. */
export function treeFern(seed: number, detail: Detail, reduced = false): THREE.BufferGeometry {
  const rand = rng(seed ^ 0xc7a7), w = new Weave(), near = detail === 'near', height = 2.6 + 1.5 * rand(), bow = (rand() - 0.5) * 0.7, turn = rand() * 6.28;
  const per = near ? 2 : 1, count = Math.ceil((height + 0.8) * per), foot = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn));
  const middle = (y: number): THREE.Vector3 => foot.clone().multiplyScalar(bow * (1 - Math.min(1, Math.max(0, y) / height)) ** 2).setY(y);
  const sway = (y: number): number => 0.012 * Math.max(0, y);
  w.tube('fibre', Array.from({ length: count + 1 }, (_, i) => {
    const y = height + 0.05 - (count - i) / per;
    return { at: middle(y), radius: 0.085 + 0.09 * Math.exp(-Math.max(0, y) / 0.5) + 0.03 * Math.exp(-(height - y) / 0.25), tone: [1.25, 1.2, 1.15] as Rgb, sway: sway(y) };
  }), near ? 8 : 4, 1, per, () => 0.92 + 0.16 * rand());
  const live = near ? (reduced ? 13 : 20) : 11, dead = near ? 4 : 2;
  for (let i = 0; i < live + dead; i++) {
    const old = i >= live, k = i / live, length = (old ? 1.7 : 2.0 + 0.55 * rand()) * (k < 0.12 ? 0.8 : 1), light = 0.80 + 0.3 * rand();
    aim(i * GOLDEN + rand() * 0.3, old ? 2.5 + 0.3 * rand() : 0.30 + 0.90 * k, way, face);
    at.set(Math.cos(i * GOLDEN) * 0.05, height + 0.02 - 0.10 * k, Math.sin(i * GOLDEN) * 0.05);
    const tone: Rgb = old ? [1.5, 0.80, 0.55] : k < 0.3 ? [1.18, 1.10, 0.9] : [0.95, 1, 0.95];
    frond(w, 'frond', length, length * (old ? 0.20 : 0.40), near ? (reduced ? 4 : 6) : 2, old ? 0.3 : 0.95 + 0.55 * k, dim(tone, light * (old ? 0.4 : 0.6)), dim(tone, light * (old ? 0.6 : 1)), sway(height), 0.05, old ? 0.2 : 0.85);
  }
  return w.build();
}

/** White yarumo, Cecropia telenitida: a pale ringed trunk and a few boughs that end in silver parasols. */
export function yarumo(seed: number, detail: Detail, reduced = false): THREE.BufferGeometry {
  const rand = rng(seed ^ 0xce07), twigs = rng(seed ^ 0x7719), w = new Weave(), near = detail === 'near', height = 8.5 + 2 * rand(), per = near ? 2 : 1, step = 0.8 / per * (near ? 1 : 2);
  const sway = (y: number): number => 0.0014 * Math.max(0, y) ** 1.9, lean = (rand() - 0.5) * 0.10, turn = rand() * 6.28;
  const stem = (from: THREE.Vector3, heading: THREE.Vector3, length: number, thick: number, thin: number, sides: number): THREE.Vector3 => {
    const n = Math.max(1, Math.round(length / step)), p = from.clone(), d = heading.clone().normalize();
    const rings = Array.from({ length: n + 1 }, (_, i) => {
      const ring = { at: p.clone(), radius: thick + (thin - thick) * i / n + (thick > 0.1 && i === 0 ? 0.08 : 0), tone: dim([1, 1, 1], 0.72 + 0.3 * Math.min(1, Math.max(0, p.y) / 2)), sway: sway(p.y) };
      p.addScaledVector(d, length / n);
      d.y += 0.35 / n * (1 - d.y);
      d.normalize();
      return ring;
    });
    w.tube('smooth', rings, sides, 1, per);
    return rings[n].at;
  };
  const fork = stem(new THREE.Vector3(0, -0.8, 0), way.set(Math.cos(turn) * lean, 1, Math.sin(turn) * lean).clone(), height * 0.70 + 0.5, 0.135, 0.085, near ? (reduced ? 6 : 9) : 4);
  // The boughs draw from a source of their own, so both levels grow the same tree.
  const boughs = 8;
  for (let i = 0; i < boughs; i++) {
    const a = i / boughs * 6.28 + twigs() * 0.5, rise = i === 0 ? 2.2 : 0.55 + 0.5 * twigs();
    const end = stem(fork.clone().setY(fork.y - 0.25 * twigs() * i), way.set(Math.cos(a), rise, Math.sin(a)).clone(), height * (0.24 + 0.08 * twigs()), 0.055, 0.028, near ? 5 : 3);
    const leaves = near ? (reduced ? 7 : 13) : 4;
    for (let j = 0; j < leaves; j++) {
      const k = j / leaves, b = j * GOLDEN + i, stalk = 0.42 + 0.22 * rand(), size = (near ? 0.86 : 1.35) * (0.85 + 0.3 * rand());
      aim(b, 0.35 + 1.05 * k, way, face);
      const hub = end.clone().addScaledVector(way, stalk);
      if (near && !reduced) w.leaf({ cell: 'stalk', at: at.copy(end), way, face, length: stalk, width: 0.035, segments: 1, root: [0.6, 0.6, 0.5], tip: [0.7, 0.8, 0.6], sway: sway(end.y), flutter: 0.02, twoSided: true });
      parasol(w, hub, way.clone().multiplyScalar(0.75).addScaledVector(UP, 0.65).normalize(), size, b, (near ? 0.72 : 0.60) + 0.24 * rand(), sway(end.y), near);
    }
  }
  return w.build();
}

/** Shield leaf: held at its centre, its lobes hang. The pale underside is the cell below in the atlas. */
function parasol(w: Weave, hub: THREE.Vector3, axis: THREE.Vector3, size: number, turn: number, light: number, sway: number, near: boolean): void {
  const x = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn)), out = new THREE.Vector3(), p = new THREE.Vector3(), n = new THREE.Vector3();
  x.addScaledVector(axis, -x.dot(axis)).normalize();
  const z = new THREE.Vector3().crossVectors(x, axis);
  w.disc(near ? 'yarumo0' : 'yarumo1', hub, axis, near ? 8 : 4, (a, corner) => {
    out.copy(x).multiplyScalar(Math.cos(a)).addScaledVector(z, Math.sin(a));
    p.copy(hub).addScaledVector(out, size * 0.5 * corner).addScaledVector(axis, -size * 0.20 * corner * corner);
    n.copy(axis).multiplyScalar(0.8).addScaledVector(out, 0.6).normalize();
    return { p, n };
  }, dim([1, 1, 1], light), { sway, flutter: 0.05, through: 0.45, twoSided: true, lined: near });
}

/** Fallen trunk along local X, deep in moss, with ferns and a bromeliad on it. */
export function mossyLog(seed: number, detail: Detail, reduced = false): THREE.BufferGeometry {
  const rand = rng(seed ^ 0x106), w = new Weave(), near = detail === 'near', per = near ? 2 : 1, step = 0.6 / per, count = Math.round(LOG.length / step);
  const path = Array.from({ length: count + 1 }, (_, i) => new THREE.Vector3((i / count - 0.5) * LOG.length, LOG.radius * 0.72 + 0.10 * Math.sin(i / count * 3 + seed), 0.18 * Math.sin(i / count * 2.4 + 1)));
  const lumps = Array.from({ length: (count + 1) * 12 }, () => 0.88 + 0.26 * rand()), sides = near ? (reduced ? 7 : 10) : 5;
  w.tube('moss', path.map((p, i) => {
    const end = i === 0 || i === count;
    return { at: p, radius: LOG.radius * (1.06 - 0.22 * i / count) * (end ? 0.55 : 1), tone: dim([1.1, 1.1, 1.05], end ? 0.35 : 0.95), sway: 0 };
  }), sides, 3, per, (a, i) => lumps[i * 12 + Math.round(a / (Math.PI * 2) * sides) % 12]);
  if (!near) return w.build();
  for (let i = 0; i < count; i++) for (const side of [-1, 1]) {
    if (reduced && (i + side) % 2) continue;
    at.copy(path[i]).lerp(path[i + 1], 0.5);
    at.y += LOG.radius * 0.1; at.z += side * LOG.radius * 0.90;
    w.leaf({ cell: 'fringe', hang: true, at, way: way.set(0, -1, side * 0.15), face: face.set(0, 0.15, side), length: 0.20 + 0.14 * rand(), width: step * 1.25, segments: 1, root: [0.85, 0.85, 0.8], tip: [0.95, 0.95, 0.85], through: 0.3, twoSided: true });
  }
  for (let i = 0; i < 3; i++) {
    const p = path[1 + Math.floor(rand() * (count - 1))];
    fernOn(w, rand, new THREE.Vector3(p.x, p.y + LOG.radius * 0.75, p.z + (rand() - 0.5) * 0.3), way.set(rand() - 0.5, 1, rand() - 0.5).clone(), 0.42 + 0.2 * rand(), reduced ? 4 : 7, 0);
  }
  const p = path[Math.floor(count * 0.7)];
  bromeliadOn(w, rand, new THREE.Vector3(p.x, p.y + LOG.radius * 0.85, p.z), 0.34, reduced ? 9 : 14, !!(seed & 1), 0, 0.65);
  return w.build();
}
export const LOG = { length: 5.4, radius: 0.36 } as const;
