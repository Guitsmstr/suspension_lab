import { smooth, valueNoise } from '../cocora/route';
import { unpack } from './codec';
import type { Fall, Pond, Stream } from './contract';
import { Curve, CurveIndex, newHit } from './curve';
import { FALLS, PONDS, STREAMS } from './landData';
import { STREAM_STEP, STREAM_UNITS } from './landFormat';

/** A stream's cut into the land ends this far beyond its stones [m]. */
const BANK = 13;
const FADE = 4;
/** Height of the stones where the bank begins, above the water [m]. */
const STONES = 0.30;
/** Length over which a fall drops [m]. */
export const FALL_RUN = 1.3;

function load(): Stream[] {
  return STREAMS.map(({ name, count, depth, data }, id) => {
    const [x, z, still, half, stones] = data.map((text, k) => Float64Array.from(unpack(text, count, 0), (v) => v * STREAM_UNITS[k]));
    const falls = FALLS.filter((f) => f[0] === id).map((f): Fall => ({ s: f[1], drop: f[2] }));
    return { name, curve: new Curve(x, z, STREAM_STEP, false), still, half, stones, depth, falls };
  });
}

export const streams: readonly Stream[] = load();
export const ponds: readonly Pond[] = PONDS;

const WIDEST = streams.reduce((w, s) => s.half.reduce((m, h, i) => Math.max(m, h + s.stones[i]), w), 0);
const index = new CurveIndex(streams.map((s) => s.curve), WIDEST + BANK, 16);
const hit = newHit(), way = { x: 0, z: 0, yaw: 0 };

/** Water level of a stream `s` metres from its source; never rises downstream. */
export function streamLevel(stream: Stream, s: number): number {
  let y = stream.curve.value(stream.still, s);
  for (let i = 0; i < stream.falls.length; i++) y -= stream.falls[i].drop * smooth((s - stream.falls[i].s) / FALL_RUN);
  return y;
}

/** Height gained `d` metres from a shore: slowly at first, then at a steady `slope`. */
function bank(d: number, slope: number): number {
  return slope * d * d / (d + 0.9);
}

/** The lower of two heights, rounded where they differ by less than `k`; `-lower(-a, -b, k)` is the higher one. */
function lower(a: number, b: number, k: number): number {
  const d = b - a;
  if (d >= k) return a;
  if (d <= -k) return b;
  const t = 0.5 + d / (2 * k);
  return b + (a - b) * t - k * t * (1 - t);
}

/** Ground between two slopes that rise and fall from a shore at height `rim`, `d` metres away; its edges are worn round. */
function worn(land: number, rim: number, rise: number, fall: number, d: number): number {
  const k = d < 1.2 ? d * 0.9 : 1.08;
  return -lower(fall - rim, -lower(rim + rise, land, k), k);
}

/** Distance to the shore of a pond [m], negative inside; the shore wanders. */
export function pondShore(p: Pond, x: number, z: number): number {
  const dx = x - p.x, dz = z - p.z;
  return Math.sqrt(dx * dx + dz * dz) - p.radius * (0.72 + 0.56 * valueNoise(x / 19 + p.x, z / 19));
}

/** Bed of a pond [0, 1], bare from just above its water line. */
export function pondBed(x: number, z: number): number {
  for (let i = 0; i < ponds.length; i++) {
    const p = ponds[i], far = p.radius * 1.3;
    if (Math.abs(x - p.x) < far && Math.abs(z - p.z) < far) return smooth((-pondShore(p, x, z) / (p.radius * 0.6) - 0.10) / 0.12);
  }
  return 0;
}

/** How far the shore draws back at a place [0, 1]: there the shallows run dry between the stones. */
export const shallows = (x: number, z: number): number => 0.7 * valueNoise(x * 0.31 + 5, z * 0.31) + 0.3 * valueNoise(x * 1.1, z * 1.1 + 8);

/** The land with its beds, banks and ponds cut in. */
export function cutWater(x: number, z: number, land: number): number {
  let h = land;
  for (let i = 0; i < ponds.length; i++) {
    const p = ponds[i], far = p.radius * 1.3 + 14;
    if (x < p.x - far || x > p.x + far || z < p.z - far || z > p.z + far) continue;
    const d = pondShore(p, x, z);
    if (d <= 0) h = p.level + 0.10 - (p.depth + 0.10) * smooth(-d / (p.radius * 0.6));
    else {
      const shore = worn(h, p.level + 0.10, bank(d, 0.58), bank(d, 0.25), d), t = smooth((d - 6) / 8);
      h = shore + (h - shore) * t;
    }
  }
  index.nearest(x, z, hit);
  if (hit.curve < 0) return h;
  const s = streams[hit.curve], half = s.curve.value(s.half, hit.s), reach = half + s.curve.value(s.stones, hit.s), d = hit.distance;
  if (d >= reach + BANK) return h;
  const level = streamLevel(s, hit.s);
  if (d <= half) {
    const deep = 1 - d * d / (half * half);
    return level - s.depth * deep * (2 - deep) * deep * (0.72 + 0.56 * valueNoise(x * 0.45, z * 0.45));
  }
  const lumps = (valueNoise(x * 0.31 + 7, z * 0.31) - 0.4) * 0.5;
  if (d <= reach) {
    // Cobble bars between the water and the bank.
    const t = (d - half) / (reach - half);
    return level + STONES * smooth(t) + lumps * smooth(t * 4) * smooth((1 - t) * 4);
  }
  const e = d - reach, cut = worn(h, level + STONES, bank(e, 1.15), bank(e, 0.45), e);
  return cut + (h - cut) * smooth((e - BANK + FADE) / FADE);
}

/** Water surface over (x, z), or -Infinity on dry land. */
export function waterAt(x: number, z: number): number {
  for (let i = 0; i < ponds.length; i++) {
    const p = ponds[i], far = p.radius * 1.3;
    if (Math.abs(x - p.x) < far && Math.abs(z - p.z) < far && pondShore(p, x, z) < 0.4) return p.level;
  }
  index.nearest(x, z, hit);
  if (hit.curve < 0) return -Infinity;
  const s = streams[hit.curve];
  return hit.distance < s.curve.value(s.half, hit.s) ? streamLevel(s, hit.s) : -Infinity;
}

/** Current of the stream at (x, z) [m/s]: quicker where it falls. */
export function currentAt(x: number, z: number, out: { x: number; z: number }): void {
  index.nearest(x, z, hit);
  out.x = out.z = 0;
  if (hit.curve < 0) return;
  const s = streams[hit.curve], slope = Math.max(0, streamLevel(s, hit.s - 4) - streamLevel(s, hit.s + 4)) / 8, speed = 0.55 + 2.4 * Math.sqrt(Math.min(slope, 0.15));
  s.curve.point(hit.s, 0, way);
  out.x = speed * Math.sin(way.yaw);
  out.z = speed * Math.cos(way.yaw);
}

/** How soaked the stones of a stream are [0, 1]: under water and a splash beyond its edge. */
export function soaked(x: number, z: number): number {
  index.nearest(x, z, hit);
  if (hit.curve < 0) return 0;
  const s = streams[hit.curve], half = s.curve.value(s.half, hit.s), falls = s.falls.some((f) => hit.s > f.s - 1 && hit.s < f.s + 7) ? 2.2 : 0;
  return 0.95 * smooth(1 - (hit.distance + 1.2 * shallows(x, z) - 0.4 - half - falls) / (0.9 + falls));
}

/** Share of bare rock beside a fall [0, 1]: the water has washed the earth off it. */
export function fallRock(x: number, z: number): number {
  index.nearest(x, z, hit);
  if (hit.curve < 0) return 0;
  const s = streams[hit.curve], side = hit.distance - s.curve.value(s.half, hit.s) - 3.5 - 3 * valueNoise(x * 0.4, z * 0.4 + 3);
  let near = 0;
  for (const f of s.falls) near = Math.max(near, smooth((hit.s - f.s + 3) / 2) * smooth((f.s + 6 - hit.s) / 3));
  return near * smooth(1 - side / 2);
}

/** Share of river stones on the ground [0, 1]: bed and cobble bars. */
export function stonesAt(x: number, z: number): number {
  index.nearest(x, z, hit);
  if (hit.curve < 0) return 0;
  const s = streams[hit.curve], reach = s.curve.value(s.half, hit.s) + s.curve.value(s.stones, hit.s);
  return smooth((reach + 0.8 + (valueNoise(x * 0.7, z * 0.7) - 0.5) * 1.6 - hit.distance) / 1.4);
}

/** Distance beyond the stones of the nearest stream or the shore of a pond [m], negative inside; at least `BANK` when far. */
export function shoreDistance(x: number, z: number): number {
  let d = BANK;
  for (let i = 0; i < ponds.length; i++) {
    const p = ponds[i], far = p.radius * 1.3 + BANK;
    if (Math.abs(x - p.x) < far && Math.abs(z - p.z) < far) d = Math.min(d, pondShore(p, x, z));
  }
  index.nearest(x, z, hit);
  if (hit.curve < 0) return d;
  const s = streams[hit.curve];
  return Math.min(d, hit.distance - s.curve.value(s.half, hit.s) - s.curve.value(s.stones, hit.s));
}
