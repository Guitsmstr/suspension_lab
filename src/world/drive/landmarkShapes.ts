import * as THREE from 'three';
import { lattice } from '../cocora/route';
import { herd, type Landmark } from './landmarks';

/**
 * Shapes of the landmarks around the middle of their floor: X to the right,
 * Z out of the front. What covers a face is drawn by `landmarkMaterial.ts`
 * from its `skin`: the kind, and metres across and along it.
 */

export const SKIN = { plaster: 0, tile: 1, wood: 2, stone: 3, tin: 4, paint: 5, glow: 6, hide: 7, planks: 8 } as const;
export type Skin = keyof typeof SKIN;
type V3 = readonly [number, number, number];

const tone = new THREE.Color();
/** Colours are named as they look in this light; what reflects it is darker. */
const WORN: Record<Skin, number> = { plaster: 0.86, tile: 0.44, wood: 0.72, stone: 0.62, tin: 0.50, paint: 0.46, glow: 1, hide: 0.7, planks: 0.72 };
const colour = (skin: Skin, hex: number): void => { tone.setHex(hex).multiplyScalar(WORN[skin]); };

/** Collects faces into one mesh. */
class Shape {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly skin: number[] = [];
  private readonly index: number[] = [];
  /** Half extents and height of the roof that shades what is built, or 0. */
  readonly roof = new THREE.Vector3();
  /** Moves what is added next, for parts that repeat at another place. */
  readonly frame = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  private put(at: V3, normal: V3, skin: Skin, u: number, v: number, sway = 0): number {
    this.p.set(...at).applyMatrix4(this.frame);
    this.n.set(...normal).transformDirection(this.frame);
    this.position.push(this.p.x, this.p.y, this.p.z);
    this.normal.push(this.n.x, this.n.y, this.n.z);
    this.color.push(tone.r, tone.g, tone.b);
    this.skin.push(SKIN[skin], u, v, sway);
    return this.position.length / 3 - 1;
  }

  /** A flat face; its corners go round against the clock, the first two along its lower edge. A triangle repeats the last. */
  face(a: V3, b: V3, c: V3, d: V3, skin: Skin, color: number): this {
    const across = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), along = new THREE.Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const n = across.clone().cross(along).normalize(), up = n.clone().cross(across.normalize()), normal: V3 = [n.x, n.y, n.z];
    colour(skin, color);
    const [i, j, k, l] = [a, b, c, d].map((p) => {
      const q = new THREE.Vector3(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
      return this.put(p, normal, skin, q.dot(across), q.dot(up));
    });
    this.index.push(i, j, k, i, k, l);
    return this;
  }

  /** A box from its middle and half sides. */
  box([x, y, z]: V3, [w, h, d]: V3, skin: Skin, color: number): this {
    const P = (i: number, j: number, k: number): V3 => [x + i * w, y + j * h, z + k * d];
    this.face(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), skin, color).face(P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), skin, color);
    this.face(P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), skin, color).face(P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), skin, color);
    return this.face(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), skin, color).face(P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1), skin, color);
  }

  /** A round bar between two points. */
  bar(a: V3, b: V3, from: number, to: number, sides: number, skin: Skin, color: number, sway: readonly [number, number] = [0, 0]): this {
    const axis = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), length = axis.length();
    const e = new THREE.Vector3(Math.abs(axis.y) > 0.9 * length ? 1 : 0, Math.abs(axis.y) > 0.9 * length ? 0 : 1, 0).cross(axis).normalize(), f = axis.clone().normalize().cross(e);
    colour(skin, color);
    let last = -1;
    for (let k = 0; k <= sides; k++) {
      const t = k / sides * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t), n: V3 = [e.x * c + f.x * s, e.y * c + f.y * s, e.z * c + f.z * s];
      const i = this.put([a[0] + n[0] * from, a[1] + n[1] * from, a[2] + n[2] * from], n, skin, t * from, 0, sway[0]);
      this.put([b[0] + n[0] * to, b[1] + n[1] * to, b[2] + n[2] * to], n, skin, t * from, length, sway[1]);
      if (last >= 0) this.index.push(last, i, i + 1, last, i + 1, last + 1);
      last = i;
    }
    return this;
  }

  /** An egg, with `rough` a stone; the larger `full` over 2, the more it fills its box. */
  egg(at: V3, half: V3, sides: number, skin: Skin, color: number, { rough = 0, sway = 0, tilt = 0, full = 2 } = {}): this {
    const rows = Math.max(3, Math.round(sides * 0.6)), first: number[] = [], turn = new THREE.Matrix4().makeRotationX(tilt), q = new THREE.Vector3(), n = new THREE.Vector3();
    colour(skin, color);
    for (let j = 0; j <= rows; j++) for (let k = 0; k <= sides; k++) {
      const a = k % sides / sides * 2 * Math.PI, b = j / rows * Math.PI, seed = Math.round((at[0] + at[2]) * 100);
      const r = 1 + rough * (lattice(seed + k % sides * 7 * (j % rows ? 1 : 0), j * 13 + seed) - 0.5);
      n.set(Math.sin(b) * Math.sin(a), Math.cos(b), Math.sin(b) * Math.cos(a));
      n.multiplyScalar((Math.abs(n.x) ** full + Math.abs(n.y) ** full + Math.abs(n.z) ** full) ** (-1 / full));
      q.set(n.x * half[0] * r, n.y * half[1] * r, n.z * half[2] * r).applyMatrix4(turn);
      n.set(...([0, 1, 2] as const).map((c) => Math.sign(n.getComponent(c)) * Math.abs(n.getComponent(c)) ** (full - 1) / half[c]) as [number, number, number]).normalize().applyMatrix4(turn);
      const i = this.put([at[0] + q.x, at[1] + q.y, at[2] + q.z], [n.x, n.y, n.z], skin, at[0] + q.x + at[1], at[2] + q.z + q.y, sway);
      if (j === 0 && k === 0) first.push(i);
      if (j > 0 && k > 0) this.index.push(i - sides - 2, i - 1, i, i - sides - 2, i, i - sides - 1);
    }
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), n = this.position.length / 3, float = (list: number[], size: number): THREE.BufferAttribute => new THREE.BufferAttribute(new Float32Array(list), size);
    g.setAttribute('position', float(this.position, 3));
    g.setAttribute('normal', float(this.normal, 3));
    g.setAttribute('color', float(this.color, 3));
    g.setAttribute('skin', float(this.skin, 4));
    g.setAttribute('roof', float(Array.from({ length: n * 3 }, (_, i) => this.roof.getComponent(i % 3)), 3));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

/** Slopes of a roof around (0, z) with its eaves at `low`; the ridge runs along X and is `ridge` long to each side: as long as the eaves, it ends in gables. */
function roof(shape: Shape, z: number, w: number, d: number, low: number, high: number, ridge: number, skin: Skin, color: number, under: number): void {
  const E = (i: number, k: number): V3 => [i * w, low, z + k * d], R = (i: number): V3 => [i * ridge, high, z];
  shape.face(E(-1, 1), E(1, 1), R(1), R(-1), skin, color).face(E(1, -1), E(-1, -1), R(-1), R(1), skin, color);
  if (ridge < w) shape.face(E(1, 1), E(1, -1), R(1), R(1), skin, color).face(E(-1, -1), E(-1, 1), R(-1), R(-1), skin, color);
  // Boards under it, and its edge.
  const U = ([x, y, q]: V3): V3 => [x * 0.99, y - 0.12, z + (q - z) * 0.99];
  shape.face(U(E(1, 1)), U(E(-1, 1)), U(R(-1)), U(R(1)), 'wood', under).face(U(E(-1, -1)), U(E(1, -1)), U(R(1)), U(R(-1)), 'wood', under);
  if (ridge < w) shape.face(U(E(1, -1)), U(E(1, 1)), U(R(1)), U(R(1)), 'wood', under).face(U(E(-1, 1)), U(E(-1, -1)), U(R(-1)), U(R(-1)), 'wood', under);
  for (const k of [-1, 1]) shape.box([0, low - 0.07, z + k * d * 0.985], [w * 0.985, 0.06, 0.03], 'paint', under);
  if (ridge < w) for (const i of [-1, 1]) shape.box([i * w * 0.985, low - 0.07, z], [0.03, 0.06, d * 0.985], 'paint', under);
  shape.roof.set(w, d, low);
}

/** A row of half round tiles along an eave gives the roof its edge; the ridge gets a cap. */
function tileEnds(shape: Shape, w: number, d: number, low: number, high: number, ridge: number): void {
  const pitch = (high - low) / d, hip = (high - low) / (w - ridge), CLAY = 0xb0654a;
  for (let x = -w + 0.12; x < w; x += 0.24) for (const k of [-1, 1]) shape.bar([x, low + 0.02, k * (d + 0.05)], [x, low + 0.02 + 0.30 * pitch, k * (d - 0.25)], 0.085, 0.085, 5, 'paint', CLAY);
  for (let z = -d + 0.12; z < d; z += 0.24) for (const k of [-1, 1]) shape.bar([k * (w + 0.05), low + 0.02, z], [k * (w - 0.25), low + 0.02 + 0.30 * hip, z], 0.085, 0.085, 5, 'paint', CLAY);
  shape.bar([-ridge, high + 0.02, 0], [ridge, high + 0.02, 0], 0.13, 0.13, 6, 'tile', 0xb56a4e);
  for (const i of [-1, 1]) for (const k of [-1, 1]) shape.bar([i * w, low + 0.03, k * d], [i * ridge, high + 0.02, 0], 0.11, 0.11, 6, 'tile', 0xb56a4e);
}

/** A window or door with its frame and two leaves, on a wall that looks along Z (`side` 0) or X. */
function opening(shape: Shape, [x, y, z]: V3, w: number, h: number, side: number, frame: number, leaf: number): void {
  const keep = shape.frame.clone();
  shape.frame.multiply(new THREE.Matrix4().makeTranslation(x, y, z)).multiply(new THREE.Matrix4().makeRotationY(side * Math.PI / 2));
  shape.box([0, 0, 0.01], [w + 0.09, h + 0.09, 0.05], 'paint', frame);
  for (const e of [-1, 1]) {
    shape.box([e * w / 2, 0, 0.05], [w / 2 - 0.015, h - 0.01, 0.035], 'planks', leaf);
    for (const v of [-0.48, 0.48]) shape.box([e * w / 2, v * h, 0.075], [w / 2 - 0.09, h * 0.36, 0.022], 'paint', frame);
  }
  shape.frame.copy(keep);
}

/** Woodwork of the farmhouses: posts, doors, the band along the wall. */
const FARMS = [[0xa52a22, 0x1f4f8c, 0x9c3a30], [0x2c6b3c, 0xd2702a, 0x2f6d40], [0xd9a520, 0x21518f, 0x2a5c96], [0x1d5a86, 0xc9452f, 0x3a86a8]] as const;
const FLOWERS = [0xd8324a, 0xe86a9a, 0xe9b52c, 0xf0ece0] as const;

/** Flowers in a pot under the eaves, spilling over its rim. */
function hangingPot(shape: Shape, x: number, y: number, z: number, flower: number, seed: number): void {
  shape.bar([x, y - 0.13, z], [x, y + 0.02, z], 0.07, 0.11, 7, 'paint', 0xa85a3e).bar([x, y, z], [x, 2.75, z], 0.006, 0.006, 3, 'paint', 0x3c3a37);
  for (let i = 0; i < 26; i++) {
    const a = lattice(seed, i * 3) * 2 * Math.PI, r = 0.21 * Math.sqrt(lattice(seed + 5, i * 5)), drop = 0.12 - 5.2 * r * r - 0.05 * lattice(seed + 9, i), leaf = i % 5 < 3, size = leaf ? 0.055 : 0.032;
    shape.egg([x + Math.sin(a) * r, y + drop + (leaf ? 0 : 0.035), z + Math.cos(a) * r], [size, size * 0.8, size], 5, 'paint', leaf ? 0x4f8a3c : flower, { rough: 0.6 });
  }
}

/** Farmhouse of the coffee country: whitewashed mud walls, a gallery with painted posts, and a tiled roof. */
function farm({ tone: k }: Landmark): Shape {
  const shape = new Shape(), [posts, leaves, band] = FARMS[k % FARMS.length], WHITE = 0xf1ece0, H = 2.75;
  roof(shape, 0, 6.5, 5.2, H, 5.15, 2.3, 'tile', 0xb0634a, 0x6d5140);
  tileEnds(shape, 6.5, 5.2, H, 5.15, 2.3);
  shape.box([0, -1.45, 0], [5.95, 1.5, 4.75], 'stone', 0x9d968a);
  shape.box([0, 0.08, 0], [6.0, 0.05, 4.8], 'planks', 0x8a5b3c);
  shape.box([0, 1.45, -1.25], [5.3, 1.38, 3.2], 'plaster', WHITE).box([0, 2.77, 0], [6.0, 0.02, 4.75], 'planks', 0x8a6b50);
  shape.box([0, 0.55, -1.25], [5.325, 0.45, 3.225], 'paint', band);
  for (let i = 0; i < 6; i++) {
    const x = -5.6 + i * 2.24;
    shape.box([x, 1.43, 4.45], [0.075, 1.32, 0.075], 'paint', posts).box([x, 2.52, 4.45], [0.30, 0.05, 0.06], 'paint', leaves);
    if (i === 5) break;
    // The rail leaves the way in open.
    if (i !== 2) {
      shape.box([x + 1.12, 1.02, 4.45], [1.05, 0.04, 0.05], 'paint', posts).box([x + 1.12, 0.28, 4.45], [1.05, 0.03, 0.04], 'paint', posts);
      for (let b = 0; b < 11; b++) shape.box([x + 0.17 + b * 0.19, 0.65, 4.45], [0.022, 0.35, 0.022], 'paint', b % 2 ? leaves : posts);
      const flower = FLOWERS[(k + i) % 4];
      hangingPot(shape, x + 1.12, 2.02, 4.5, flower, k * 7 + i);
    }
  }
  for (const side of [-1, 1]) shape.box([side * 5.6, 1.02, 3.2], [0.05, 0.04, 1.2], 'paint', posts).box([side * 5.6, 0.62, 3.2], [0.03, 0.03, 1.2], 'paint', leaves);
  opening(shape, [0, 1.15, 1.96], 0.52, 1.02, 0, posts, leaves);
  for (const x of [-3.6, 3.6]) opening(shape, [x, 1.5, 1.96], 0.5, 0.62, 0, posts, leaves);
  for (const e of [-1, 1]) for (const z of [-2.9, 0.2]) opening(shape, [e * 5.32, 1.5, z], 0.45, 0.6, e, posts, leaves);
  for (let i = 0; i < 4; i++) shape.box([0, -0.12 - i * 0.2, 5.0 + i * 0.28], [0.85, 0.1, 0.16 + i * 0.02], 'stone', 0xa39c90);
  // A bench by the door, and firewood at the side.
  shape.box([1.75, 0.52, 2.35], [0.75, 0.035, 0.18], 'planks', 0x7b5a40);
  for (const e of [-0.6, 0.6]) shape.box([1.75 + e, 0.3, 2.35], [0.04, 0.2, 0.15], 'wood', 0x7b5a40);
  return shape;
}

const CABINS = [[0x7a624c, 0x2f6b4a, 0x9a4a38], [0x86735c, 0x2d5c80, 0x7f8b8c]] as const;
/** Plank house on short legs, with a sheet metal roof and a stove pipe. */
function cabin({ tone: k }: Landmark): Shape {
  const shape = new Shape(), [wall, trim, sheet] = CABINS[k % CABINS.length], H = 2.55;
  shape.frame.makeTranslation(0, 0, -0.3);
  roof(shape, 0.3, 3.55, 3.15, H, 4.1, 3.55, 'tin', sheet, 0x5b4a3c);
  shape.box([0, 0.12, 0.3], [3.1, 0.08, 2.75], 'planks', 0x6d5846);
  shape.box([0, 2.58, 0.3], [2.95, 0.02, 2.85], 'planks', 0x7c6853);
  for (const x of [-2.9, 0, 2.9]) for (const z of [-2.2, 0.3, 2.85]) shape.bar([x, -2.5, z], [x, 0.08, z], 0.11, 0.1, 6, 'wood', 0x5e4e40);
  shape.box([0, 1.4, -0.45], [2.9, 1.22, 1.95], 'planks', wall);
  for (const e of [-1, 1]) {
    // Gable, corner boards and the posts of the porch.
    shape.face([e * 2.9, 2.6, 0.3 + 2.95 * e], [e * 2.9, 2.6, 0.3 - 2.95 * e], [e * 2.9, 4.02, 0.3], [e * 2.9, 4.02, 0.3], 'planks', wall);
    for (const z of [-2.4, 1.5]) shape.box([e * 2.9, 1.4, z], [0.06, 1.24, 0.06], 'paint', trim);
    shape.box([e * 2.85, 1.35, 2.85], [0.06, 1.2, 0.06], 'paint', trim).box([e * 1.95, 0.98, 2.85], [0.9, 0.035, 0.045], 'paint', trim).box([e * 1.95, 0.55, 2.85], [0.9, 0.025, 0.035], 'paint', trim);
    opening(shape, [e * 1.75, 1.55, 1.51], 0.42, 0.45, 0, trim, 0xc9bfa6);
    opening(shape, [e * 2.91, 1.55, -0.5], 0.42, 0.45, e, trim, 0xc9bfa6);
  }
  opening(shape, [0, 1.17, 1.51], 0.42, 0.95, 0, trim, trim);
  for (let i = 0; i < 4; i++) shape.box([0, -0.05 - i * 0.22, 3.2 + i * 0.27], [0.55, 0.03, 0.14], 'wood', 0x6d5846);
  shape.bar([1.6, 2.9, -1.1], [1.6, 4.55, -1.1], 0.09, 0.09, 7, 'tin', 0x55524e).egg([1.6, 4.6, -1.1], [0.17, 0.06, 0.17], 7, 'tin', 0x55524e);
  return shape;
}

/** Stone hut of the moor: thick walls, a low roof held down with stones. */
function refuge(): Shape {
  const shape = new Shape(), H = 2.15;
  roof(shape, 0, 3.9, 2.95, H, 3.45, 3.9, 'tin', 0x8a4436, 0x5b4a3c);
  shape.box([0, -0.225, 0], [3.45, 2.575, 2.45], 'stone', 0xa7a196);
  for (const e of [-1, 1]) shape.face([e * 3.45, 2.33, 2.45 * e], [e * 3.45, 2.33, -2.45 * e], [e * 3.45, 3.4, 0], [e * 3.45, 3.4, 0], 'stone', 0xa7a196);
  opening(shape, [-0.9, 1.0, 2.46], 0.42, 0.95, 0, 0x6a4a35, 0x3f6f8a);
  opening(shape, [1.45, 1.25, 2.46], 0.4, 0.36, 0, 0x6a4a35, 0xc9bfa6);
  for (const [x, z, r] of [[-3, 2.1, 0.17], [-1.1, 2.3, 0.14], [1.2, 2.2, 0.19], [3.1, 2.0, 0.15], [-2.2, -2.1, 0.18], [2.4, -2.2, 0.16]]) shape.egg([x, H + (2.95 - Math.abs(z)) * 0.44 + 0.09, z], [r * 1.3, r, r], 7, 'stone', 0x9c978d, { rough: 0.35 });
  shape.box([1.5, 0.42, 2.95], [0.95, 0.04, 0.2], 'planks', 0x7b6450);
  for (const e of [-0.75, 0.75]) shape.box([1.5 + e, 0.0, 2.95], [0.05, 0.4, 0.16], 'wood', 0x6b5644);
  // Firewood against the wall.
  for (let j = 0; j < 4; j++) for (let i = 0; i < 9 - j; i++) shape.bar([3.75, 0.1 + j * 0.16, -1.5 + i * 0.19 + j * 0.09], [4.45, 0.1 + j * 0.16, -1.5 + i * 0.19 + j * 0.09], 0.085, 0.085, 5, 'wood', 0x8a6b4e);
  return shape;
}

/** Wayside shrine: a whitewashed niche with a saint, flowers, and candles that burn. */
function shrine({ tone: k }: Landmark): Shape {
  const shape = new Shape(), WHITE = 0xece8de, BLUE = [0x4c86b4, 0x3f7f73, 0xc98a3c][k % 3], R = 0.42, D = 0.42;
  shape.box([0, -0.7, 0], [0.85, 1.05, 0.7], 'stone', 0x989287);
  // Cheeks, and an arch of short stones over them.
  for (const e of [-1, 1]) shape.box([e * 0.54, 0.75, 0], [0.12, 0.42, D], 'plaster', WHITE);
  shape.box([0, 0.95, -D + 0.05], [0.44, 0.62, 0.05], 'paint', BLUE).box([0, 0.37, 0], [0.44, 0.025, D], 'paint', WHITE);
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI, b = (i + 1) / 10 * Math.PI, P = (t: number, r: number, z: number): V3 => [Math.cos(t) * r, 1.15 + Math.sin(t) * r, z];
    shape.face(P(a, 0.66, D), P(b, 0.66, D), P(b, R, D), P(a, R, D), 'plaster', WHITE).face(P(a, 0.66, -D), P(b, 0.66, -D), P(b, 0.66, D), P(a, 0.66, D), 'plaster', WHITE);
    shape.face(P(a, R, D), P(b, R, D), P(b, R, -D), P(a, R, -D), 'paint', BLUE).face(P(b, 0.66, -D), P(a, 0.66, -D), P(a, 0, -D), P(b, 0, -D), 'plaster', WHITE);
  }
  shape.box([0, 2.05, 0], [0.035, 0.26, 0.035], 'paint', WHITE).box([0, 2.12, 0], [0.15, 0.035, 0.034], 'paint', WHITE);
  // The Virgin of the road: robe, veil, face and hands.
  shape.bar([0, 0.39, -0.08], [0, 0.98, -0.1], 0.15, 0.075, 9, 'paint', 0xf0ede6).bar([0, 0.42, -0.12], [0, 1.1, -0.13], 0.17, 0.085, 9, 'paint', 0x3d6fae);
  shape.egg([0, 1.08, -0.09], [0.062, 0.078, 0.062], 8, 'paint', 0xc99a7c).egg([0, 1.1, -0.125], [0.085, 0.1, 0.075], 8, 'paint', 0x3d6fae).egg([0, 0.84, 0.0], [0.045, 0.05, 0.05], 6, 'paint', 0xc99a7c);
  for (let i = 0; i < 9; i++) shape.egg([-0.36 + i * 0.09, 0.44 + 0.03 * (i % 3), 0.24 + 0.05 * (i % 2)], [0.05, 0.05, 0.05], 6, 'paint', FLOWERS[i % 4], { rough: 0.4 });
  for (const x of [-0.28, 0.02, 0.27]) shape.bar([x, 0.39, 0.12], [x, 0.51, 0.12], 0.022, 0.022, 6, 'paint', 0xf4efdf).egg([x, 0.55, 0.12], [0.017, 0.042, 0.017], 6, 'glow', 0xffb24a);
  return shape;
}

/** The cross on the ridge, in a heap of stones that travellers add to. */
function cross(): Shape {
  const shape = new Shape(), WOOD = 0x6f6459;
  shape.box([0, 2.1, 0], [0.11, 2.5, 0.10], 'wood', WOOD).box([0, 3.65, 0], [1.05, 0.10, 0.095], 'wood', WOOD);
  for (let j = 0, n = 0; j < 5; j++) for (let i = 0; i < 15 - j * 3; i++, n++) {
    const a = i / (15 - j * 3) * 2 * Math.PI + j, r = 1.25 - j * 0.24 + 0.12 * lattice(n, 3), size = 0.20 + 0.12 * lattice(n, 5);
    shape.egg([Math.cos(a) * r, -0.05 + j * 0.20, Math.sin(a) * r], [size * 1.25, size * 0.8, size], 7, 'stone', [0x9d978c, 0x8c877e, 0xaaa59b][n % 3], { rough: 0.45 });
  }
  // Ribbons tied to the arms.
  for (const [x, color] of [[-0.8, 0xc93a34], [-0.62, 0xe8c234], [0.66, 0x3465b0], [0.84, 0xe9e6dd]]) shape.face([x - 0.03, 3.05, 0.13], [x + 0.03, 3.02, 0.16], [x + 0.03, 3.74, 0.10], [x - 0.03, 3.74, 0.10], 'paint', color).face([x + 0.03, 3.02, 0.155], [x - 0.03, 3.05, 0.125], [x - 0.03, 3.74, 0.095], [x + 0.03, 3.74, 0.095], 'paint', color);
  return shape;
}

/** Hanging footbridge like those of the Cocora trail: boards on cables between posts. */
function bridge({ length }: Landmark): Shape {
  const shape = new Shape(), L = length / 2, sag = length / 26, CABLE = 0x4c4a47, deck = (z: number): number => -sag * (1 - (z / L) ** 2), rail = (z: number): number => 1.15 - 0.9 * sag * (1 - (z / L) ** 2) - 0.1;
  for (let z = -L; z <= L; z += 0.27) if (lattice(Math.round(z * 100), 3) > 0.03) shape.box([0.02 * (lattice(Math.round(z * 100), 9) - 0.5), deck(z), z], [0.52, 0.022, 0.105], 'wood', lattice(Math.round(z * 100), 5) > 0.5 ? 0x8a7862 : 0x786856);
  const n = Math.max(6, Math.round(length / 1.3));
  for (const e of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const a = -L + i / n * length, b = a + length / n;
      shape.bar([e * 0.5, deck(a) - 0.03, a], [e * 0.5, deck(b) - 0.03, b], 0.016, 0.016, 4, 'paint', CABLE).bar([e * 0.55, rail(a), a], [e * 0.55, rail(b), b], 0.016, 0.016, 4, 'paint', CABLE);
      if (i > 0) shape.bar([e * 0.5, deck(a), a], [e * 0.55, rail(a), a], 0.008, 0.008, 3, 'paint', CABLE);
    }
    for (const f of [-1, 1]) {
      shape.bar([e * 0.6, -2.2, f * L], [e * 0.58, 1.5, f * L], 0.12, 0.10, 7, 'wood', 0x67594b);
      shape.bar([e * 0.58, 1.05, f * L], [e * 0.72, -1.3, f * (L + 2.6)], 0.016, 0.016, 4, 'paint', CABLE);
    }
  }
  for (const f of [-1, 1]) shape.box([0, 1.42, f * L], [0.72, 0.06, 0.07], 'wood', 0x67594b).box([0, -1.0, f * (L + 0.9)], [0.75, 0.97, 0.95], 'stone', 0x938d82);
  return shape;
}

/** Size of the board that carries the writing: half width and half height [m], and the height and depth of its face. */
export const BOARDS = { sign: { w: 1.16, h: 0.44, y: 1.36, z: 0.072 }, portal: { w: 1.62, h: 0.36, y: 3.98, z: 0.062 } } as const;

/** Wooden board at the start of a chapter. */
function sign(): Shape {
  const shape = new Shape(), { w, h, y } = BOARDS.sign, WOOD = 0x5a4636;
  for (const e of [-1, 1]) shape.bar([e * 0.95, -0.7, -0.02], [e * 0.95, 1.98, -0.02], 0.075, 0.065, 7, 'wood', WOOD);
  shape.box([0, y, 0.035], [w + 0.06, h + 0.06, 0.03], 'planks', 0x4b3527);
  for (const f of [-1, 1]) shape.face([-f * 1.42, 1.93, f * 0.34], [f * 1.42, 1.93, f * 0.34], [f * 1.42, 2.16, 0], [-f * 1.42, 2.16, 0], 'wood', 0x6d5644).face([f * 1.42, 1.91, f * 0.34], [-f * 1.42, 1.91, f * 0.34], [-f * 1.42, 2.13, 0], [f * 1.42, 2.13, 0], 'wood', 0x5a4636);
  return shape;
}

/** Gateway over the trail at the start of the lap. */
function portal({ length }: Landmark): Shape {
  const shape = new Shape(), L = length / 2, WOOD = 0x6b5140, { w, h, y } = BOARDS.portal;
  for (const e of [-1, 1]) {
    shape.box([e * L, 0.1, 0], [0.34, 0.95, 0.34], 'stone', 0x9d968a).bar([e * L, 1.0, 0], [e * L, 5.05, 0], 0.15, 0.13, 9, 'wood', WOOD);
    shape.bar([e * L, 3.9, 0], [e * (L - 0.85), 4.78, 0], 0.07, 0.07, 6, 'wood', WOOD);
    shape.bar([e * w * 0.8, y + h, 0], [e * w * 0.8, 4.85, 0], 0.012, 0.012, 4, 'paint', 0x3c3a37);
  }
  for (const high of [4.82, 5.02]) shape.bar([-L - 0.55, high, 0], [L + 0.55, high, 0], 0.10, 0.10, 8, 'wood', WOOD);
  shape.box([0, y, 0.03], [w + 0.06, h + 0.06, 0.028], 'planks', 0x4b3527);
  return shape;
}

const COATS = [0x2b2624, 0x6b3f26, 0xcabfae, 0x8a5a36] as const;
/** The cattle of a pasture as one mesh; heads go down and up. */
function cattle(m: Landmark): Shape {
  const shape = new Shape(), turn = new THREE.Matrix4();
  for (const { x, y, z, yaw, size, pose, coat } of herd(m)) {
    const lie = pose === 'lie', color = COATS[Math.floor(coat * COATS.length)], up = lie ? 0.42 : 0.96, down = pose === 'graze';
    // They stand where the land puts them, not in the frame of the herd.
    shape.frame.makeRotationY(-m.yaw).multiply(turn.makeTranslation(x - m.x, y - m.y, z - m.z)).multiply(turn.makeRotationY(yaw)).multiply(turn.makeScale(size, size, size));
    // Barrel, shoulders, hips and chest.
    shape.egg([0, up, -0.08], [0.34, 0.37, 0.78], 14, 'hide', color, { full: 2.7 }).egg([0, up + 0.09, 0.44], [0.25, 0.34, 0.34], 10, 'hide', color, { full: 2.4 });
    shape.egg([0, up + 0.10, -0.60], [0.30, 0.29, 0.30], 10, 'hide', color, { full: 2.8 }).egg([0, up - 0.14, 0.66], [0.17, 0.26, 0.24], 9, 'hide', color);
    const head: V3 = down ? [0, 0.22, 1.36] : [0, up + 0.30, 1.32], sway = down ? 0.5 : 1;
    shape.bar([0, up + 0.10, 0.50], [0, head[1] + (down ? 0.16 : 0.0), head[2] - 0.20], 0.27, 0.13, 10, 'hide', color, [0, sway]);
    shape.egg(head, [0.115, 0.13, 0.27], 10, 'hide', color, { sway, tilt: down ? 1.05 : 0.55, full: 2.4 }).egg([0, head[1] - (down ? 0.19 : 0.12), head[2] + (down ? 0.10 : 0.19)], [0.08, 0.075, 0.075], 8, 'paint', 0x6a5148, { sway });
    for (const e of [-1, 1]) {
      shape.egg([e * 0.19, head[1] + 0.08, head[2] - 0.16], [0.12, 0.045, 0.06], 6, 'hide', color, { sway });
      shape.bar([e * 0.07, head[1] + 0.14, head[2] - 0.15], [e * 0.17, head[1] + 0.27, head[2] - 0.11], 0.025, 0.008, 5, 'paint', 0xd8cfb8, [sway, sway]);
      for (const f of [-0.62, 0.48]) {
        if (lie) shape.egg([e * 0.30, 0.13, f], [0.10, 0.10, 0.30], 7, 'hide', color);
        else shape.bar([e * 0.19, 0.84, f], [e * 0.18, 0.40, f + (f < 0 ? -0.07 : 0.02)], f < 0 ? 0.15 : 0.12, 0.065, 8, 'hide', color).bar([e * 0.18, 0.41, f + (f < 0 ? -0.07 : 0.02)], [e * 0.17, -0.06, f], 0.06, 0.055, 6, 'hide', color);
      }
    }
    if (!lie) shape.egg([0, 0.60, -0.36], [0.15, 0.12, 0.17], 8, 'paint', 0xb98a78);
    shape.bar([0, up + 0.28, -0.88], [0, up - 0.42, -0.95], 0.03, 0.022, 5, 'hide', color).egg([0, up - 0.48, -0.95], [0.05, 0.12, 0.05], 6, 'paint', 0x3a302a);
  }
  shape.frame.identity();
  return shape;
}

const SHAPES: Record<Landmark['kind'], (m: Landmark) => Shape> = { farm, cabin, refuge, shrine, cross, bridge, sign, portal, herd: cattle };
export const landmarkShape = (m: Landmark): THREE.BufferGeometry => SHAPES[m.kind](m).build();
