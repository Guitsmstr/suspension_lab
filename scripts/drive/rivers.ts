import { smooth, valueNoise } from '../../src/world/cocora/route';
import { STREAM_STEP } from '../../src/world/drive/landFormat';
import type { Flow } from './erosion';
import { Grid } from './grid';
import { RIVER_LINES, type Relief } from './shape';

interface Plan {
  name: string;
  /** Where it springs; the water finds its own way down from here. */
  source?: readonly [number, number];
  /** River whose authored line it follows on the wide floor, or joins. */
  line: string;
  joins?: string;
  /** Half width of the water at source and mouth, bar width as a share of it, depth [m]. */
  half: readonly [number, number];
  bar: number;
  depth: number;
  /** Falls as [share of the ravine, drop in metres]. */
  falls?: readonly (readonly [number, number])[];
}

const PLANS: readonly Plan[] = [
  { name: 'quindio', line: 'quindio', half: [3.2, 6.8], bar: 1.5, depth: 0.55 },
  { name: 'quebrada', source: [1080, -2230], line: 'quebrada', joins: 'quindio', half: [0.9, 2.9], bar: 0.9, depth: 0.38, falls: [[0.30, 7], [0.42, 4.5], [0.55, 6], [0.66, 3.5], [0.76, 5], [0.86, 2.5]] },
  { name: 'arroyo-norte', source: [1330, -820], line: 'quebrada', half: [0.5, 1.2], bar: 0.7, depth: 0.25 },
  { name: 'arroyo-sur', source: [1480, 230], line: 'quebrada', half: [0.5, 1.3], bar: 0.7, depth: 0.25 },
  { name: 'oriental', line: 'east', joins: 'quindio', half: [2.0, 3.8], bar: 1.2, depth: 0.45 },
];

interface BakedStream { name: string; depth: number; x: number[]; z: number[]; still: number[]; half: number[]; stones: number[]; falls: [number, number][] }

/** Streams of the drive, traced down the eroded land, smoothed, with levels that only fall. */
export function traceStreams({ grid: g, floor }: Relief, flow: Flow): BakedStream[] {
  const done = new Map<string, BakedStream>();
  for (const plan of PLANS) {
    const line = RIVER_LINES.find((r) => r.name === plan.line)!.line.filter((p) => Math.max(Math.abs(p[0]), Math.abs(p[1])) < 3900);
    let path: number[][], onFloor = 0;
    if (plan.source) {
      const cell = (v: number): number => Math.round((v - g.origin) / g.cell);
      const cells = flow.trace(cell(plan.source[1]) * g.n + cell(plan.source[0]), (k) => floor[k] === 1);
      path = cells.map((k) => [g.at(k % g.n), g.at(Math.floor(k / g.n))]);
      onFloor = path.length;
      const [ex, ez] = path[path.length - 1];
      let at = 0, best = Infinity;
      line.forEach((p, i) => { const d = Math.hypot(p[0] - ex, p[1] - ez); if (d < best) { best = d; at = i; } });
      at = Math.min(line.length - 1, at + Math.round(best * 0.9 / 12) + 2);
      const [jx, jz] = line[at], steps = Math.ceil(Math.hypot(jx - ex, jz - ez) / 12);
      for (let i = 1; i < steps; i++) {
        const t = i / steps, sway = 12 * Math.sin(t * Math.PI) * (valueNoise(i / 5, plan.half[1] * 9) * 2 - 1);
        path.push([ex + (jx - ex) * t + sway * (jz - ez) / Math.hypot(jx - ex, jz - ez), ez + (jz - ez) * t - sway * (jx - ex) / Math.hypot(jx - ex, jz - ez)]);
      }
      if (plan.name === 'quebrada') path.push(...line.slice(at).map((p) => [p[0], p[1]]));
      else path.push([jx, jz]);
    } else path = line.map((p) => [p[0], p[1]]);
    const ravine = arc(path.slice(0, onFloor)), parent = plan.joins ? done.get(plan.joins) : plan.name.startsWith('arroyo') ? done.get('quebrada') : undefined;
    done.set(plan.name, level(plan, resample(path, plan.source ? 13 : 9), ravine, g, floor, line, parent));
  }
  return [...done.values()];
}

function arc(path: readonly number[][]): number {
  let s = 0;
  for (let i = 1; i < path.length; i++) s += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  return s;
}

/** Even steps along the path, rounded over `sigma` metres with its ends held. */
function resample(path: readonly number[][], sigma: number, step = STREAM_STEP): number[][] {
  let p = path.map((q) => [q[0], q[1]]);
  for (let round = 0; round < 3; round++) {
    const total = arc(p), count = Math.max(4, Math.round(total / step)), out: number[][] = [];
    for (let i = 0, k = 0, s = 0; i <= count; i++) {
      const want = total * i / count;
      for (; k < p.length - 2; k++) { const l = Math.hypot(p[k + 1][0] - p[k][0], p[k + 1][1] - p[k][1]); if (s + l >= want) break; s += l; }
      const l = Math.hypot(p[k + 1][0] - p[k][0], p[k + 1][1] - p[k][1]) || 1, t = Math.min(1, (want - s) / l);
      out.push([p[k][0] + (p[k + 1][0] - p[k][0]) * t, p[k][1] + (p[k + 1][1] - p[k][1]) * t]);
    }
    p = round === 2 ? out : out.map((_, i) => {
      const r = Math.min(sigma / step, i / 3, (count - i) / 3), n = Math.ceil(3 * r);
      let x = 0, z = 0, w = 0;
      for (let d = -n; d <= n; d++) { const a = r > 0 ? Math.exp(-0.5 * (d / r) ** 2) : 1; x += a * out[i + d][0]; z += a * out[i + d][1]; w += a; }
      return [x / w, z / w];
    });
  }
  return p;
}

function level(plan: Plan, p: number[][], ravine: number, g: Grid, floor: Uint8Array, line: number[][], parent?: BakedStream): BakedStream {
  const n = p.length, y = new Array<number>(n), inFloor = (x: number, z: number): boolean => floor[Math.round((z - g.origin) / g.cell) * g.n + Math.round((x - g.origin) / g.cell)] === 1;
  for (let i = 0; i < n; i++) {
    const [x, z] = p[i];
    let low = g.cubic(x, z);
    for (const [dx, dz] of [[5, 0], [-5, 0], [0, 5], [0, -5]]) low = Math.min(low, g.cubic(x + dx, z + dz));
    if (inFloor(x, z)) {
      let best = Infinity, at = line[0];
      for (const q of line) { const d = (q[0] - x) ** 2 + (q[1] - z) ** 2; if (d < best) { best = d; at = q; } }
      // Creeks keep to the surface of the floor until they reach the river that made it.
      low = Math.max(at[2], Math.min(low - 0.2, at[2] + 0.02 * Math.sqrt(best) + 0.4 * smooth((Math.sqrt(best) - 3) / 20)));
    }
    y[i] = low - 0.15;
  }
  if (parent) y[n - 1] = nearestLevel(parent, p[n - 1]);
  // Water never climbs: cut through every lip, then even out the steps of the land.
  for (let i = n - 2; i >= 0; i--) y[i] = Math.max(y[i], y[i + 1] + 0.001);
  for (let i = 1; i < n; i++) y[i] = Math.min(y[i], y[i - 1] - 0.0005);
  const r = 5, even = y.map((_, i) => { let s = 0, w = 0; for (let d = -r; d <= r; d++) { const k = i + d; if (k >= 0 && k < n) { s += y[k]; w++; } } return s / w; });
  even[n - 1] = y[n - 1];
  for (let i = n - 2; i >= 0; i--) even[i] = Math.max(even[i], even[i + 1] + 0.0006 * STREAM_STEP);
  const falls: [number, number][] = [];
  for (const [share, drop] of plan.falls ?? []) {
    const s = Math.round(share * ravine / STREAM_STEP) * STREAM_STEP, i0 = s / STREAM_STEP;
    // Below a fall the bed runs flatter until it meets the old slope again: a short gorge.
    let end = i0;
    while (end < n - 1 && even[i0] - even[end] < drop / 0.75) end++;
    const lip = even[i0], foot = even[end];
    for (let i = i0 + 1; i < n; i++) even[i] += i < end ? drop * (lip - even[i]) / (lip - foot) : drop;
    falls.push([s, drop]);
  }
  const total = (n - 1) * STREAM_STEP, half = p.map((_, i) => {
    const t = i / (n - 1);
    return (plan.half[0] + (plan.half[1] - plan.half[0]) * Math.sqrt(t)) * (0.78 + 0.44 * valueNoise(i * STREAM_STEP / 26, plan.half[1] * 7));
  });
  return { name: plan.name, depth: plan.depth, x: p.map((q) => q[0]), z: p.map((q) => q[1]), still: even, half, stones: half.map((h, i) => plan.bar * h * (0.5 + valueNoise(i * STREAM_STEP / 41 + 9, total)) + 0.4), falls };
}

function nearestLevel(s: BakedStream, at: number[]): number {
  let best = Infinity, y = 0, gone = 0, f = 0;
  for (let i = 0; i < s.x.length; i++) {
    while (f < s.falls.length && s.falls[f][0] < i * STREAM_STEP) gone += s.falls[f++][1];
    const d = (s.x[i] - at[0]) ** 2 + (s.z[i] - at[1]) ** 2;
    if (d < best) { best = d; y = s.still[i] - gone; }
  }
  return y;
}
