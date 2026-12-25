import { smooth, valueNoise } from '../cocora/route';
import type { Occluder } from '../cocora/shadePainter';
import type { Stream } from './contract';
import { newHit } from './curve';
import type { DriveTerrain } from './terrain';
import { FALL_RUN, pondShore, ponds, shallows, streamLevel, streams } from './water';

/** Running water as ribbons along the streams, in reaches of `REACH` metres, and the still water of the ponds. */

export const REACH = 48, ROWS = 96, COLUMNS = 16;
/** Numbers per vertex: position, flow (along, across, direction), water (depth, churn, speed, fall). */
export const WATER_WORDS = 11;
/** Stations and columns of the plain ribbon that shows a whole stream from afar. */
export const FAR_STEP = 8, FAR_COLUMNS = 4;

/** Reaches of all streams in one row; `reachOf` tells which stream and part each one is. */
export const reaches: readonly { readonly stream: number; readonly from: number }[] =
  streams.flatMap((s, stream) => Array.from({ length: Math.ceil(s.curve.length / REACH) }, (_, k) => ({ stream, from: k * REACH })));

const at = { x: 0, z: 0, yaw: 0 }, hit = newHit();
/** The surface reaches this far into the bank, where the ground hides its edge [m]. */
const OVER = 0.55;
/** A fall flies this far clear of the rock [m]. */
const LEAP = 0.6;
/** Rows drawn close together where the water drops: from this far above the lip to this far below the foot [m]. */
const LIP = 0.8, FOOT = 1.6;

/** Fall of the water around `s` [m/m], without the steps of the falls. */
const gradient = (stream: Stream, s: number): number => Math.max(0, (stream.curve.value(stream.still, s - 4) - stream.curve.value(stream.still, s + 4)) / 8);

const rows = new Float64Array(ROWS + 1);
function layRows(stream: Stream, from: number): void {
  const falls = stream.falls.filter((f) => f.s > from - FALL_RUN - FOOT && f.s < from + REACH + LIP);
  // Each metre of a fall counts as many: the rows are spread by that measure.
  const weight = (s: number): number => falls.some((f) => s > f.s - LIP && s < f.s + FALL_RUN + FOOT) ? 11 : 1;
  const parts = 480, step = REACH / parts;
  let total = 0;
  for (let i = 0; i < parts; i++) total += weight(from + (i + 0.5) * step);
  let sum = 0, row = 1;
  rows[0] = from;
  for (let i = 0; i < parts && row < ROWS; i++) {
    sum += weight(from + (i + 0.5) * step);
    while (row < ROWS && sum >= row * total / ROWS) rows[row++] = from + (i + 1) * step;
  }
  rows[ROWS] = from + REACH;
}

function vertex(terrain: DriveTerrain, stream: Stream, s: number, w: number, out: Float32Array, v: number, bed: boolean): void {
  const { curve } = stream, half = curve.value(stream.half, s), slope = gradient(stream, s);
  curve.point(s, 0, at);
  const fx = Math.sin(at.yaw), fz = Math.cos(at.yaw), x = at.x + w * fz, z = at.z - w * fx;
  const rim = Math.max(0, 1 - (w / (half + OVER)) ** 2);
  const y = streamLevel(stream, s);
  let fall = 0, boil = 0, leap = 0;
  for (const f of stream.falls) {
    const d = s - f.s;
    if (d < -3 || d > 14) continue;
    fall = Math.max(fall, smooth(d / 0.35) * smooth((FALL_RUN + 0.1 - d) / 0.35));
    boil = Math.max(boil, d > 0 ? smooth((6 + 0.5 * f.drop - (d - FALL_RUN)) / 6) : 0.4 * smooth((d + 2) / 2));
    // The sheet breaks into tongues that stand off the rock.
    if (d > 0 && d < FALL_RUN + 1.5) leap = LEAP * (0.6 + 0.8 * valueNoise(w * 1.3 + f.s, 3)) * smooth(d / 0.5) * smooth((FALL_RUN + 1.5 - d) / 1.3);
  }
  const ends = Math.min(1, s / 6, (curve.length - s) / 6), rough = smooth(slope * 7);
  out[v] = x + fx * leap;
  out[v + 1] = y;
  out[v + 2] = z + fz * leap;
  out[v + 3] = s;
  out[v + 4] = w;
  out[v + 5] = fx;
  out[v + 6] = fz;
  out[v + 7] = Math.max(fall * 0.4 * smooth(rim * 3), bed ? y - terrain.heightAt(x, z) - 0.10 * smooth((shallows(x, z) - 0.35) / 0.4) * smooth(1.5 - 2 * rim) : stream.depth * rim) * ends;
  out[v + 8] = Math.max(Math.min(0.8, 0.06 + rough * (0.25 + 0.65 * valueNoise(s * 0.45, w * 0.35 + 21))), 0.95 * boil, fall);
  out[v + 9] = (0.55 + 2.4 * Math.sqrt(slope)) * (0.45 + 0.55 * rim) * (1 + 1.6 * fall);
  out[v + 10] = fall;
}

/** One reach of a stream; `rocks` standing in it part the current. */
export function buildReach(terrain: DriveTerrain, index: number, rocks: (x: number, z: number) => readonly Occluder[], out: Float32Array): void {
  const { stream: id, from } = reaches[index], stream = streams[id], end = stream.curve.length;
  layRows(stream, from);
  for (let row = 0, v = 0; row <= ROWS; row++) {
    const s = Math.min(rows[row], end), half = stream.curve.value(stream.half, s) + OVER;
    for (let c = 0; c <= COLUMNS; c++, v += WATER_WORDS) vertex(terrain, stream, s, (c / COLUMNS * 2 - 1) * half, out, v, true);
  }
  part(stream, from, rocks, out);
}

/** Foam and slack water around the rocks that stand in the current. */
function part(stream: Stream, from: number, rocks: (x: number, z: number) => readonly Occluder[], out: Float32Array): void {
  const seen = new Set<Occluder>();
  for (let s = from - 8; s < from + REACH + 4; s += 8) {
    stream.curve.point(s, 0, at);
    for (const r of rocks(at.x, at.z)) if (r.kind === 'rock' && r.spread > 0.16) seen.add(r);
  }
  for (const rock of seen) {
    stream.curve.refine(rock.x, rock.z, Math.min(stream.curve.length, Math.max(0, nearestKnot(stream, from, rock))) / stream.curve.step, hit);
    const half = stream.curve.value(stream.half, hit.s);
    if (hit.distance > half + 0.4 || hit.s < from - 9 || hit.s > from + REACH + 4) continue;
    const r = rock.spread * 0.8, down = 7 * r + 1;
    for (let v = 0; v < out.length; v += WATER_WORDS) {
      const d = out[v + 3] - hit.s;
      if (d < -2 * r || d > down) continue;
      const w = Math.abs(out[v + 4] - hit.o), wide = r * 0.8 + Math.max(0, d) * 0.22;
      if (w > wide + 1) continue;
      const cushion = Math.exp(-(((d + r * 0.8) / (r * 0.7)) ** 2) - (w / r) ** 2) * 0.8;
      const wake = d > 0 ? Math.exp(-(((w - wide) / (0.16 + 0.05 * d)) ** 2)) * Math.exp(-d / (2.8 * r + 0.3)) * 0.8 : 0;
      const slack = d > 0 && w < wide ? 0.35 * Math.exp(-d / (2 * r)) : 0;
      out[v + 8] = Math.min(1, out[v + 8] + Math.max(cushion, wake, slack));
      out[v + 9] *= 1 - slack;
    }
  }
}

function nearestKnot(stream: Stream, from: number, rock: Occluder): number {
  let best = Infinity, near = from;
  for (let s = from - 8; s <= from + REACH + 8; s += 4) {
    stream.curve.point(s, 0, at);
    const d = (at.x - rock.x) ** 2 + (at.z - rock.z) ** 2;
    if (d < best) { best = d; near = s; }
  }
  return near;
}

export const farRows = (id: number): number => Math.floor(streams[id].curve.length / FAR_STEP);

/** A whole stream with few vertices. */
export function buildFarStream(terrain: DriveTerrain, id: number, out: Float32Array): void {
  const stream = streams[id];
  for (let row = 0, v = 0; row <= farRows(id); row++) {
    const s = row * FAR_STEP, half = stream.curve.value(stream.half, s) + 0.3;
    for (let c = 0; c <= FAR_COLUMNS; c++, v += WATER_WORDS) vertex(terrain, stream, s, (c / FAR_COLUMNS * 2 - 1) * half, out, v, false);
  }
}

/** Rings and spokes of a pond. */
export const RINGS = 14, SPOKES = 48;
/** The ponds of the moor: still water that ends where the bank rises out of it. */
export function buildPonds(terrain: DriveTerrain, out: Float32Array): void {
  let v = 0;
  for (const p of ponds) for (let ring = 0; ring <= RINGS; ring++) for (let k = 0; k <= SPOKES; k++, v += WATER_WORDS) {
    const a = k / SPOKES * 2 * Math.PI, dx = Math.sin(a), dz = Math.cos(a);
    let r = p.radius * 1.32;
    // The shore wanders: end each spoke just inside the bank.
    while (r > 1 && pondShore(p, p.x + dx * r, p.z + dz * r) > 0.5) r -= 0.4;
    const t = (ring / RINGS) ** 0.7, x = p.x + dx * r * t, z = p.z + dz * r * t;
    out.set([x, p.level, z, x * 0.8 + z * 0.6, z * 0.8 - x * 0.6, 0.8, 0.6, p.level - terrain.heightAt(x, z), 0, 0.06, 0], v);
  }
}
