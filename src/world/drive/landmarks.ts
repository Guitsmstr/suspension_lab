import type { SolidSpec } from '../../vehicle/solidContacts';
import { lattice, smooth } from '../cocora/route';
import type { Occluder } from '../cocora/shadePainter';
import { ROCK_SHAPES } from '../cocora/solidShapes';
import { CHAPTERS } from './chapters';
import { drivePoint, trailHalfWidth, trailLevel } from './route';
import { DriveTerrain } from './terrain';
import { streamLevel, streams } from './water';

/**
 * What people have left along the drive, so that every stretch has something
 * to look at and is told from the others. Pure data, read alike by the main
 * thread and the workers: the shapes are in `landmarkShapes.ts`.
 */

export type LandmarkKind = 'farm' | 'cabin' | 'refuge' | 'shrine' | 'cross' | 'bridge' | 'sign' | 'portal' | 'herd';

export interface Landmark {
  readonly kind: LandmarkKind;
  /** Distance along the lap [m] from where it is meant to be seen. */
  readonly s: number;
  /** Middle of its floor, and the way its front faces [rad]. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  /** Picks its colours, or the chapter on a sign. */
  readonly tone: number;
  /** Span of a bridge, or width of the trail under a portal [m]. */
  readonly length: number;
}

/** Half width and half depth of the floor [m], and how bare the ground around it is trodden. */
const FOOT: Record<LandmarkKind, readonly [number, number, number]> = {
  farm: [6.6, 5.2, 0.9], cabin: [3.6, 3.2, 0.8], refuge: [4.0, 2.9, 0.8], shrine: [0.9, 0.9, 0.7], cross: [1.5, 1.5, 0.5],
  bridge: [0.8, 1.6, 0], sign: [1.4, 0.3, 0], portal: [0.5, 0.5, 0], herd: [0, 0, 0],
};
/** How high each stands over its floor [m], for the sight to it. */
const STANDS: Record<LandmarkKind, number> = { farm: 4.4, cabin: 3.6, refuge: 3.4, shrine: 1.9, cross: 4.6, bridge: 1, sign: 1.5, portal: 5, herd: 1.3 };

/** Kind, distance along the lap, offset from its middle [m] and tone. */
const PLACES: readonly (readonly [Exclude<LandmarkKind, 'bridge' | 'sign' | 'portal'>, number, number, number])[] = [
  ['farm', 1946, 45, 0], ['herd', 1860, 40, 1], ['herd', 2714, -41, 2],
  ['cabin', 5716, 29, 0], ['shrine', 6738, -6, 0], ['farm', 8824, 27, 1], ['herd', 9304, -36, 3], ['shrine', 12552, -5.5, 1],
  ['cross', 13556, 17, 0], ['herd', 14248, 27, 4], ['cabin', 16058, -41, 1], ['refuge', 17114, 14, 0], ['shrine', 20248, -6, 2],
  ['farm', 24146, -27, 2], ['herd', 24222, -34, 5], ['herd', 24944, -28, 6], ['farm', 27966, -45, 3], ['herd', 27740, 36, 7],
];
/** Trees and rocks that stand out where they are: species, distance along the lap, offset [m], size, and the draw that picks the shape of a rock or the colour of a flowering tree: yellow below a half, purple above. */
const YELLOW = 0.2, PURPLE = 0.8, TALL = 5.5 / ROCK_SHAPES.length, BROAD = 4.5 / ROCK_SHAPES.length;
const PLANTED: readonly (readonly [string, number, number, number, number])[] = [
  ['bloom', 1840, -16, 1.30, YELLOW], ['bloom', 2604, 14, 1.35, YELLOW], ['laurel', 2640, -34, 1.55, 0.5], ['bloom', 4706, 13, 1.15, PURPLE], ['bloom', 5786, 13, 1.20, PURPLE],
  ['bloom', 6700, -10, 1.10, PURPLE], ['bloom', 8240, 14, 1.30, YELLOW], ['bloom', 9040, -14, 1.15, PURPLE], ['encenillo', 10984, -12, 1.55, 0.5], ['bloom', 11040, -10, 1.20, PURPLE], ['bloom', 11126, 10, 1.25, PURPLE],
  ['bloom', 12450, 11, 1.25, PURPLE], ['bloom', 13216, 14, 1.25, YELLOW], ['boulder', 14008, -13, 2.8, TALL], ['boulder', 14015, -17, 1.9, BROAD], ['boulder', 14002, -18, 1.9, TALL],
  ['boulder', 19128, -13, 3.0, TALL], ['boulder', 19135, -16, 2.4, BROAD], ['frailejon-old', 19121, -11, 1.55, 0.5], ['frailejon-old', 19133, -11, 1.40, 0.6], ['frailejon-old', 19114, -15, 1.45, 0.4],
  ['bloom', 20332, -12, 1.20, PURPLE], ['bloom', 20600, 12, 1.25, YELLOW], ['bloom', 21868, -12, 1.25, YELLOW], ['bloom', 21918, 12, 1.20, PURPLE], ['bloom', 22120, -12, 1.20, PURPLE],
  ['bloom', 23760, -15, 1.25, PURPLE], ['bloom', 24290, 15, 1.35, YELLOW], ['bloom', 24834, -20, 1.30, YELLOW], ['laurel', 25054, -30, 1.60, 0.5], ['bloom', 27646, -22, 1.25, PURPLE], ['bloom', 27700, 16, 1.35, YELLOW],
];
/** Footbridges: the place on the trail that looks at them, the stream and how far down it. */
const BRIDGES: readonly (readonly [number, number, number])[] = [[4866, 1, 2325], [6188, 1, 1055], [6684, 1, 550], [24628, 0, 3075]];
/** The way in, just past the start of the lap [m]. */
const PORTAL = 46;
/** A sign stands beside the trail at the start of its chapter, where the ground is most level with it [m]. */
const SIGN_IN = 10, SIGN_SEARCH = 140, SIGN_BESIDE = 1.5;

const ground = new DriveTerrain(), at = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 }, spot = { ...at };

/** Highest ground under a floor. */
function floorHeight(x: number, z: number, yaw: number, [w, d]: readonly [number, number, number]): number {
  let high = -Infinity;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) high = Math.max(high, ground.heightAt(x + Math.cos(yaw) * i * w + Math.sin(yaw) * j * d, z - Math.sin(yaw) * i * w + Math.cos(yaw) * j * d));
  return high;
}

function placed(): Landmark[] {
  const out: Landmark[] = [];
  for (const [kind, s, o, tone] of PLACES) {
    // It faces who comes along the trail.
    const { x, z } = drivePoint(s, o, spot), to = drivePoint(s - 14, 0, at), yaw = Math.atan2(to.x - x, to.z - z);
    out.push({ kind, s, x, y: kind === 'herd' ? ground.heightAt(x, z) : floorHeight(x, z, yaw, FOOT[kind]), z, yaw, tone, length: 0 });
  }
  for (const [s, k, down] of BRIDGES) {
    const stream = streams[k], half = stream.curve.value(stream.half, down) + stream.curve.value(stream.stones, down) + 1.6;
    const a = { ...spot }, b = { ...spot };
    stream.curve.point(down, half, a);
    stream.curve.point(down, -half, b);
    const y = Math.max(ground.heightAt(a.x, a.z), ground.heightAt(b.x, b.z), streamLevel(stream, down) + 1.7) + 0.25;
    out.push({ kind: 'bridge', s, x: (a.x + b.x) / 2, y, z: (a.z + b.z) / 2, yaw: Math.atan2(b.x - a.x, b.z - a.z), tone: 0, length: Math.hypot(b.x - a.x, b.z - a.z) });
  }
  CHAPTERS.forEach(({ start }, tone) => {
    let least = Infinity, best = { s: 0, x: 0, y: 0, z: 0, yaw: 0 };
    for (let d = 0; d <= SIGN_SEARCH; d += 5) for (const side of [-1, 1]) {
      const s = start + (tone === 0 ? PORTAL + 20 : SIGN_IN) + d, { x, y, z, yaw } = drivePoint(s, side * (trailHalfWidth(s) + SIGN_BESIDE + FOOT.sign[0]), at), high = ground.heightAt(x, z), off = Math.abs(high - y - 0.1) + 0.01 * d + (side > 0 ? 0.25 : 0);
      if (off < least) { least = off; best = { s, x, y: high, z, yaw: yaw + Math.PI + 0.25 * side }; }
    }
    out.push({ kind: 'sign', ...best, tone, length: 0 });
  });
  const { x, z, yaw } = drivePoint(PORTAL, 0, at);
  out.push({ kind: 'portal', s: PORTAL, x, y: trailLevel(PORTAL), z, yaw: yaw + Math.PI, tone: 0, length: 2 * trailHalfWidth(PORTAL) + 3.2 });
  return out;
}

export const LANDMARKS: readonly Landmark[] = placed();

/** The trees and rocks among them, with the room each needs from other trees [m]. */
export const LONE_PLANTS: readonly { readonly id: string; readonly s: number; readonly x: number; readonly z: number; readonly size: number; readonly v: number; readonly room: number }[] = PLANTED.map(([id, s, o, size, v]) => {
  const { x, z } = drivePoint(s, o, at);
  return { id, s, x, z, size, v, room: id === 'boulder' || id === 'frailejon-old' ? 1.2 * size : 4 * size };
});

/** A place in the frame of a landmark: `right` and `front` of its middle [m]. */
const inFrame = (m: Readonly<Landmark>, right: number, front: number): [number, number] => [m.x + Math.cos(m.yaw) * right + Math.sin(m.yaw) * front, m.z - Math.sin(m.yaw) * right + Math.cos(m.yaw) * front];

export interface Cow { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly size: number; readonly pose: 'graze' | 'stand' | 'lie'; readonly coat: number }

/** The cattle of a herd: loosely together, most of them grazing the same way. */
export function herd({ x, z, yaw, tone }: Readonly<Landmark>): Cow[] {
  const draw = (k: number): number => lattice(tone * 37 + k * 11, 91 - k * 7), out: Cow[] = [];
  for (let k = 0; k < 40 && out.length < 5 + tone % 3; k++) {
    const a = draw(k) * 2 * Math.PI, r = 1.5 + 11 * draw(k + 50), px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, pose = draw(k + 100);
    if (out.some((c) => Math.hypot(c.x - px, c.z - pz) < 2.8)) continue;
    out.push({ x: px, y: ground.heightAt(px, pz), z: pz, yaw: yaw + 1.3 + (draw(k + 150) - 0.5) * 2.4, size: 0.88 + 0.2 * draw(k + 200), pose: pose < 0.56 ? 'graze' : pose < 0.8 ? 'stand' : 'lie', coat: draw(k + 250) });
  }
  return out;
}

/** Upright cylinders that stop a car, in both levels. */
export function landmarkSolids(m: Readonly<Landmark>): SolidSpec[] {
  const out: SolidSpec[] = [], put = (right: number, front: number, radius: number, high: number): void => {
    const [x, z] = inFrame(m, right, front), low = ground.heightAt(x, z);
    out.push({ x, z, radius, base: Math.min(low, m.y) - 0.5, top: Math.max(low, m.y) + high, kind: 'rigid' });
  };
  const walls = (w: number, d: number, r: number, high: number): void => {
    // A closed row along the outside, close enough to be smooth.
    const nx = Math.ceil(2 * (w - r) / (1.3 * r)), nz = Math.ceil(2 * (d - r) / (1.3 * r));
    for (let i = 0; i <= nx; i++) for (const e of [-1, 1]) put((i / nx * 2 - 1) * (w - r), e * (d - r), r, high);
    for (let j = 1; j < nz; j++) for (const e of [-1, 1]) put(e * (w - r), (j / nz * 2 - 1) * (d - r), r, high);
  };
  switch (m.kind) {
    case 'farm': walls(5.9, 4.6, 0.8, 2.6); break;
    case 'cabin': walls(3.1, 2.7, 0.7, 2.6); break;
    case 'refuge': walls(3.5, 2.4, 0.7, 2.4); break;
    case 'shrine': put(0, 0, 0.75, 1.9); break;
    case 'cross': put(0, 0, 1.15, 1.1); break;
    case 'bridge': for (const e of [-1, 1]) for (const f of [-1, 1]) put(e * 0.6, f * m.length / 2, 0.14, 1.5); break;
    case 'sign': for (const e of [-1, 1]) put(e * 0.95, 0, 0.09, 1.9); break;
    case 'portal': for (const e of [-1, 1]) put(e * m.length / 2, 0, 0.32, 5); break;
    case 'herd': for (const c of herd(m)) out.push({ x: c.x, z: c.z, radius: 0.5 * c.size, base: c.y - 0.5, top: c.y + (c.pose === 'lie' ? 0.85 : 1.4) * c.size, kind: 'rigid' });
  }
  return out;
}

/** What it takes from the light on the ground around it, as the soft discs that trees and rocks use. */
export function landmarkShade(m: Readonly<Landmark>): Occluder[] {
  const disc = (right: number, front: number, height: number, spread: number, kind: Occluder['kind'] = 'rock'): Occluder => {
    const [x, z] = inFrame(m, right, front);
    return { x, z, height, spread, kind };
  };
  switch (m.kind) {
    case 'farm': return [-4, 0, 4].flatMap((x) => [-2.4, 2.4].map((z) => disc(x, z, 5.5, 3.1)));
    case 'cabin': return [-1.6, 1.6].map((x) => disc(x, 0, 5, 2.8));
    case 'refuge': return [-2, 2].map((x) => disc(x, 0, 4.5, 2.6));
    case 'shrine': case 'cross': return [disc(0, 0, 2, 1.1)];
    case 'herd': return herd(m).map((c) => ({ x: c.x, z: c.z, height: 1.2, spread: 0.7, kind: 'rock' }));
    default: return [];
  }
}

/** Landmarks by the squares their ground reaches, so that most places ask none [m]. */
const SQUARE = 32, AROUND = 14;
const squares = new Map<number, Landmark[]>();
const square = (i: number, j: number): number => (i + 512) * 1024 + j + 512;
for (const m of LANDMARKS) {
  if (FOOT[m.kind][0] === 0) continue;
  for (let i = Math.floor((m.x - AROUND) / SQUARE); i <= Math.floor((m.x + AROUND) / SQUARE); i++) for (let j = Math.floor((m.z - AROUND) / SQUARE); j <= Math.floor((m.z + AROUND) / SQUARE); j++) {
    const list = squares.get(square(i, j));
    if (list) list.push(m);
    else squares.set(square(i, j), [m]);
  }
}

/** Metres from the nearest floor, negative on it; 5 when far from any. */
export function floorDistance(x: number, z: number): number {
  let near = 5;
  for (const m of squares.get(square(Math.floor(x / SQUARE), Math.floor(z / SQUARE))) ?? []) near = Math.min(near, beyond(m, x, z));
  return near;
}

/** How bare people have trodden the ground around a door [0, 1]. */
export function yard(x: number, z: number): number {
  let bare = 0;
  for (const m of squares.get(square(Math.floor(x / SQUARE), Math.floor(z / SQUARE))) ?? []) bare = Math.max(bare, FOOT[m.kind][2] * smooth(1 - (beyond(m, x, z) - 0.2) / 2.6));
  return bare;
}

function beyond(m: Readonly<Landmark>, x: number, z: number): number {
  const [w, d] = FOOT[m.kind], dx = x - m.x, dz = z - m.z, right = dx * Math.cos(m.yaw) - dz * Math.sin(m.yaw), front = dx * Math.sin(m.yaw) + dz * Math.cos(m.yaw);
  // Only the ends of a bridge, and the posts of a portal, stand on the ground.
  if (m.kind === 'bridge') return Math.max(Math.abs(right) - w, Math.abs(Math.abs(front) - m.length / 2) - d);
  if (m.kind === 'portal') return Math.max(Math.abs(Math.abs(right) - m.length / 2) - w, Math.abs(front) - d);
  return Math.max(Math.abs(right) - w, Math.abs(front) - d);
}

/** From where along the trail each is looked at: coming up to it, and beside it [m]. */
const LOOKS = [-52, -30, -10, 4];
/** Eyes and what they should see: middle and half width of it, and the height that must stay in sight. */
export function landmarkSights(): { eye: number; x: number; z: number; tx: number; tz: number; low: number; wide: number }[] {
  const from = (s: number, tx: number, tz: number, low: number, wide: number) => LOOKS.map((d) => {
    const { x, z } = drivePoint(s + d, 0, at);
    return { eye: trailLevel(s + d) + 1.6, x, z, tx, tz, low, wide };
  });
  return [
    ...LANDMARKS.filter(({ kind }) => kind !== 'portal' && kind !== 'sign').flatMap((m) => from(m.s, m.x, m.z, m.y + 0.35 * STANDS[m.kind], m.kind === 'herd' ? 7 : m.kind === 'bridge' ? 0.35 * m.length : FOOT[m.kind][0])),
    // The crown of a tree in flower.
    ...LONE_PLANTS.filter(({ id }) => id === 'bloom').flatMap(({ s, x, z, size }) => from(s, x, z, ground.heightAt(x, z) + 3.5 * size, 1.6 * size)),
  ];
}
