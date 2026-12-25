import { smooth } from '../../src/world/cocora/route';
import { CurveIndex, newHit } from '../../src/world/drive/curve';
import { hillHeight } from '../../src/world/drive/land';
import { ponds, streams } from '../../src/world/drive/water';
import { ROUTE_STEP } from '../../src/world/drive/routeFormat';
import { fbm } from './grid';
import type { Leg } from './router';
import { PLAN } from './waypoints';

/** Distance between the knots of the trail [m]. */
export const KNOT = ROUTE_STEP;
/** Length over which one chapter's rules turn into the next one's [m]. */
const BLEND = 40;

export interface Line { x: Float64Array; z: Float64Array; /** First knot of each chapter. */ first: number[] }

/**
 * Turns the searched polyline into a smooth closed line: bends open to their
 * chapter's radius, straights get a little life, sections push each other
 * apart, and knots stay evenly spaced.
 */
export function fair(legs: readonly Leg[]): Line {
  let p = legs.flatMap((l) => l.path.map(([x, z]) => ({ x, z, c: l.chapter })));
  p = respace(p);
  for (let round = 0; round < 60; round++) {
    const n = p.length;
    for (let pass = 0; pass < 40; pass++) {
      // Even curvature: each knot moves towards the cubic through its neighbours.
      const ease = round < 45 ? 1 : 0.4, old = p.map((q) => ({ x: q.x, z: q.z }));
      for (let i = 0; i < n; i++) {
        const a = old[(i + n - 2) % n], b = old[(i + n - 1) % n], c = old[(i + 1) % n], d = old[(i + 2) % n], q = p[i];
        // Tight chapters keep their hairpins; open ones flow.
        const fairness = ease * (0.0015 + 0.12 * smooth((PLAN[q.c].radius - 7) / 11));
        q.x += fairness * ((4 * (b.x + c.x) - a.x - d.x) / 6 - old[i].x);
        q.z += fairness * ((4 * (b.z + c.z) - a.z - d.z) / 6 - old[i].z);
      }
      for (const stride of [4, 2, 1]) open(p, stride);
    }
    if (round >= 6 && round < 50) settle(p);
    if (round < 45 && round % 3 === 2) part(p);
    if (round === 20) play(p);
    drain(p);
    p = respace(p);
  }
  const first = PLAN.map((_, c) => p.findIndex((q) => q.c === c));
  return { x: Float64Array.from(p, (q) => q.x), z: Float64Array.from(p, (q) => q.z), first };
}

interface Knot { x: number; z: number; c: number }

/** Lateral play on gentle ground and crests, where nothing else would bend the trail [m]. */
const PLAY = 38;

function play(p: Knot[]): void {
  const n = p.length, old = p.map((q) => ({ x: q.x, z: q.z }));
  p.forEach((q, i) => {
    const a = old[(i + n - 1) % n], b = old[(i + 1) % n], l = Math.hypot(b.x - a.x, b.z - a.z), plan = PLAN[q.c];
    const slope = Math.hypot(hillHeight(q.x + 8, q.z) - hillHeight(q.x - 8, q.z), hillHeight(q.x, q.z + 8) - hillHeight(q.x, q.z - 8)) / 16;
    const w = PLAY * Math.min(1, plan.wander) * fbm(q.x, q.z, 180, 2, 41) * (plan.crest ? 1 : 1 - 0.8 * smooth((slope - 0.08) / 0.2));
    q.x += w * (b.z - a.z) / l; q.z -= w * (b.x - a.x) / l;
  });
}

/** Pushes bends tighter than the chapter allows outwards, at the given stride. */
function open(p: Knot[], stride: number): void {
  const n = p.length, chord = stride * KNOT;
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - stride) % n], b = p[i], c = p[(i + stride) % n], radius = PLAN[b.c].radius * 1.06;
    if (chord > 1.4 * radius) continue;
    const dx = (a.x + c.x) / 2 - b.x, dz = (a.z + c.z) / 2 - b.z, sag = Math.sqrt(dx * dx + dz * dz);
    const most = radius * (1 - Math.cos(chord / radius));
    if (sag <= most) continue;
    const k = (sag - most) / sag * 0.3;
    b.x += dx * k; b.z += dz * k;
    a.x -= dx * k / 2; a.z -= dz * k / 2;
    c.x -= dx * k / 2; c.z -= dz * k / 2;
  }
}

/**
 * Slides the trail along the slope towards its own even grade line, so it
 * bends in and out with the hill instead of cutting it. Neighbours move
 * together. Crests have no slope to follow, and stacked legs are traced already.
 */
function settle(p: Knot[]): void {
  const n = p.length, h = Float64Array.from(p, (q) => hillHeight(q.x, q.z)), even = blur(h, 13), move = new Float64Array(n), lx = new Float64Array(n), lz = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[(i + 1) % n], l = Math.hypot(b.x - a.x, b.z - a.z), q = p[i], plan = PLAN[q.c];
    lx[i] = (b.z - a.z) / l; lz[i] = -(b.x - a.x) / l;
    if (plan.crest || plan.traced) continue;
    const slope = (hillHeight(q.x + 6 * lx[i], q.z + 6 * lz[i]) - hillHeight(q.x - 6 * lx[i], q.z - 6 * lz[i])) / 12;
    // Hairpins must cross the slope, so they stay.
    const u = p[(i + n - 8) % n], v = p[(i + 8) % n], bent = smooth((0.92 - Math.hypot(v.x - u.x, v.z - u.z) / (16 * KNOT)) / 0.2);
    if (Math.abs(slope) > 0.08) move[i] = (1 - bent) * (plan.waterside ? 0.2 : 1) * Math.max(-1.6, Math.min(1.6, (even[i] - h[i]) / slope * 0.3)) * smooth((Math.abs(slope) - 0.08) / 0.12);
  }
  blur(move, 3).forEach((m, i) => { p[i].x += m * lx[i]; p[i].z += m * lz[i]; });
}

const banks = new CurveIndex(streams.map((s) => s.curve), 30, 16), bank = newHit();

/** Keeps the trail out of ponds and off the banks it runs along; it may still cross them at a slant. */
function drain(p: Knot[]): void {
  const n = p.length;
  for (let i = 0; i < n; i++) {
    const q = p[i], a = p[(i + n - 2) % n], b = p[(i + 2) % n], l = Math.hypot(b.x - a.x, b.z - a.z);
    for (const w of ponds) {
      const dx = q.x - w.x, dz = q.z - w.z, d = Math.hypot(dx, dz), room = w.radius * 1.3 + 7;
      if (d < room) { q.x += dx / d * (room - d) * 0.3; q.z += dz / d * (room - d) * 0.3; }
    }
    banks.nearest(q.x, q.z, bank);
    if (bank.curve < 0) continue;
    const s = streams[bank.curve], room = s.curve.value(s.half, bank.s) + 11;
    if (bank.distance >= room) continue;
    const along = Math.abs((b.x - a.x) * bank.tx + (b.z - a.z) * bank.tz) / l;
    const push = Math.sign(bank.o) * (room - bank.distance) * 0.25 * smooth((along - 0.7) / 0.25);
    q.x += push * bank.tz; q.z -= push * bank.tx;
  }
}

/** Gaussian mean around the loop, `r` knots wide. */
function blur(v: Float64Array, r: number): Float64Array {
  const n = v.length;
  return v.map((_, i) => {
    let sum = 0, w = 0;
    for (let d = -3 * r; d <= 3 * r; d++) { const k = Math.exp(-0.5 * (d / r) ** 2); sum += k * v[(i + d + n) % n]; w += k; }
    return sum / w;
  });
}

/** Least room between sections; hairpin legs may close up near their bend. */
const ROOM = 44, ROOM_STACK = 13.5;

function part(p: Knot[]): void {
  const n = p.length, cells = new Map<number, number[]>(), key = (x: number, z: number): number => Math.floor(x / ROOM) * 4096 + Math.floor(z / ROOM);
  p.forEach((q, i) => { const k = key(q.x, q.z), list = cells.get(k); if (list) list.push(i); else cells.set(k, [i]); });
  for (let i = 0; i < n; i++) for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) {
    for (const j of cells.get(key(p[i].x + u * ROOM, p[i].z + v * ROOM)) ?? []) {
      const along = Math.min((j - i + n) % n, (i - j + n) % n) * KNOT;
      if (j <= i || along < 24) continue;
      const stacked = p[i].c === p[j].c && PLAN[p[i].c].apart && along < 700;
      const room = stacked ? Math.min(ROOM_STACK + along * 0.05, 26) : Math.min(ROOM, along * 0.6);
      const dx = p[j].x - p[i].x, dz = p[j].z - p[i].z, d = Math.hypot(dx, dz) || 1;
      if (d >= room) continue;
      const k = (room - d) / d * 0.22;
      p[i].x -= dx * k; p[i].z -= dz * k; p[j].x += dx * k; p[j].z += dz * k;
    }
  }
}

/** Knots at equal distances around the loop. */
function respace(p: readonly Knot[]): Knot[] {
  const n = p.length, at = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) at[i + 1] = at[i] + Math.hypot(p[(i + 1) % n].x - p[i].x, p[(i + 1) % n].z - p[i].z);
  const count = Math.round(at[n] / KNOT), out: Knot[] = [];
  for (let i = 0, k = 0; i < count; i++) {
    const s = at[n] * i / count;
    while (at[k + 1] <= s) k++;
    const t = (s - at[k]) / (at[k + 1] - at[k]), a = p[k], b = p[(k + 1) % n];
    out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, c: t < 0.5 ? a.c : b.c });
  }
  return out;
}

/** A chapter's number, eased over its borders, for widths and other slow rules. */
export function easeChapters(line: Line, of: (chapter: number) => number): Float64Array {
  const n = line.x.length, raw = new Float64Array(n), r = Math.round(BLEND / KNOT);
  for (let c = 0; c < PLAN.length; c++) for (let i = line.first[c]; i < (line.first[c + 1] ?? n); i++) raw[i] = of(c);
  return raw.map((_, i) => {
    let sum = 0, w = 0;
    for (let d = -r; d <= r; d++) { const a = smooth(1 - Math.abs(d) / r); sum += a * raw[(i + d + n) % n]; w += a; }
    return sum / w;
  });
}
