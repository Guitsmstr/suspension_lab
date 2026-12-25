import { smooth, valueNoise } from '../../src/world/cocora/route';
import { Curve, CurveIndex, newHit } from '../../src/world/drive/curve';
import { landHeight } from '../../src/world/drive/land';
import { streamLevel, streams } from '../../src/world/drive/water';
import { KNOT, easeChapters, type Line } from './fair';
import { PLAN } from './waypoints';

interface Profile { y: Float64Array; half: Float64Array; bank: Float64Array; /** Distance of each ford and the stream it crosses. */ fords: { s: number; stream: number; depth: number }[] }

/** Water over the trail at a ford [m], by the width of the stream. */
const fordDepth = (half: number): number => 0.13 + 0.017 * half;

/**
 * Height, width and crossfall of the trail along the fair line. The trail
 * rides on the land and is cut or filled only as far as its grade and its
 * crests demand; at each stream it goes down to a level, shallow ford.
 */
export function profile(line: Line): Profile {
  const n = line.x.length, curve = new Curve(line.x, line.z, KNOT, true), at = { x: 0, z: 0, yaw: 0 };
  const steepest = easeChapters(line, (c) => PLAN[c].steepest), land = new Float64Array(n), side = new Float64Array(n), hold = new Float64Array(n), want = new Float64Array(n);
  const water = new CurveIndex(streams.map((s) => s.curve), 30, 16), hit = newHit();
  for (let i = 0; i < n; i++) {
    let sum = 0;
    // The bed of the trail takes the mean of the ground it covers.
    for (const o of [-1.6, 0, 1.6]) { curve.point(i * KNOT, o, at); sum += landHeight(at.x, at.z); }
    land[i] = sum / 3;
    curve.point(i * KNOT, 5, at); const left = landHeight(at.x, at.z);
    curve.point(i * KNOT, -5, at); side[i] = (left - landHeight(at.x, at.z)) / 10;
  }
  // Each chapter opens on a short level landing, where a car can stand.
  for (const i of line.first) for (let k = -LANDING; k <= LANDING; k++) steepest[(i + k + n) % n] = Math.min(steepest[(i + k + n) % n], 0.03);
  const fords: Profile['fords'] = [];
  let inside = -1, best = Infinity;
  for (let i = 0; i < n; i++) {
    curve.point(i * KNOT, 0, at);
    water.nearest(at.x, at.z, hit);
    const s = hit.curve < 0 ? null : streams[hit.curve], half = s ? s.curve.value(s.half, hit.s) : 0;
    const wet = s !== null && hit.distance < half + 4.5;
    if (wet) {
      const level = streamLevel(s, hit.s), depth = fordDepth(half);
      hold[i] = 1; want[i] = level - depth;
      if (inside < 0) { fords.push({ s: 0, stream: hit.curve, depth }); best = Infinity; }
      if (hit.distance < best) { best = hit.distance; fords[fords.length - 1].s = i * KNOT; }
      inside = i;
    } else if (inside >= 0 && i > inside + 1) inside = -1;
    if (!wet && s && hit.distance < half + 9) {
      // Never let the water of a stream beside the trail run over it.
      land[i] = Math.max(land[i], streamLevel(s, hit.s) + 0.45);
    }
  }
  const y = Float64Array.from(land, (v, i) => (hold[i] ? want[i] : v));
  for (let pass = 0; pass < 9000; pass++) {
    // Each pass: a little towards the land, a little towards an even grade, then the limits.
    for (let i = 0; i < n; i++) {
      if (hold[i]) { y[i] = want[i]; continue; }
      const a = y[(i + n - 1) % n], b = y[(i + 1) % n], bend = (a + b) / 2 - y[i], limit = KNOT * KNOT / 2 / CREST;
      y[i] += 0.012 * (land[i] - y[i]) + 0.10 * bend + (Math.abs(bend) > limit ? 0.35 * (bend - Math.sign(bend) * limit) : 0);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, g = (y[j] - y[i]) / KNOT, most = (steepest[i] + steepest[j]) / 2;
      if (Math.abs(g) <= most) continue;
      const e = (g - Math.sign(g) * most) * KNOT / 2;
      if (!hold[i]) y[i] += e * 0.8;
      if (!hold[j]) y[j] -= e * 0.8;
    }
  }
  const low = easeChapters(line, (c) => PLAN[c].width[0]), high = easeChapters(line, (c) => PLAN[c].width[1]);
  const half = Float64Array.from(low, (w, i) => (w + (high[i] - w) * smooth(valueNoise(i * KNOT / 61, 3.5) * 1.6 - 0.3)) / 2);
  // It leans a little with the hill, which sheds water and spares digging; level at fords.
  const lean = side.map((v, i) => (hold[i] ? 0 : Math.max(-0.045, Math.min(0.045, 0.16 * v))));
  const bank = lean.map((_, i) => { let s = 0; for (let d = -4; d <= 4; d++) s += lean[(i + d + n) % n]; return s / 9; });
  return { y, half, bank, fords };
}

/** Tightest crest or dip of the trail itself [m]; obstacles come later and may be sharper. */
const CREST = 26;
/** Half length of the level landing at the start of a chapter, in knots. */
const LANDING = 3;
