import { smooth, valueNoise } from '../../src/world/cocora/route';
import { erode } from './erosion';
import { Grid, fbm, threadKnots } from './grid';
import { FLANK, MOOR, RIDGES, RIVERS } from './skeleton';

const FAR = { n: 512, cell: 32 }, SKETCH = { n: 257, cell: 64 };

/** Bends the straight bones into winding valleys and crests, all alike, so nothing crosses. */
function bend(p: number[]): number[] {
  const [x, z, ...rest] = p;
  return [x + 420 * fbm(x, z, 1150, 2, 11), z + 420 * fbm(x, z, 1150, 2, 12), ...rest];
}

/** On wide floors a river swings from side to side, wider and slower the wider the floor. */
function meander(line: number[][], id: number): number[][] {
  let turn = id * 2;
  return line.map((p, i) => {
    const w = p[3], a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    turn += 12 * 2 * Math.PI / (150 + 0.75 * w) * (0.6 + 0.8 * valueNoise(i / 11, id * 5 + 0.5));
    const swing = 0.17 * w * smooth((w - 50) / 60) * smooth(i / 20) * smooth((line.length - 1 - i) / 20) * Math.sin(turn) * (0.5 + valueNoise(i / 17, id * 9 + 0.5));
    return [p[0] - (b[1] - a[1]) / l * swing, p[1] + (b[0] - a[0]) / l * swing, p[2], w];
  });
}

/** Stations [x, z, level, floor half width] of every river, 12 m apart: the axis of its valley and the line the water takes. */
export const RIVER_LINES = Object.entries(RIVERS).map(([name, knots], id) => {
  const axis = threadKnots(knots, 12).map(bend);
  return { name, axis, line: meander(axis, id) };
});
const RIDGE_LINES = RIDGES.map((knots) => threadKnots(knots, 24).map(bend));

/** Share of crest [0, 1] around the authored ridges. */
function crestShare(x: number, z: number): number {
  let share = 0;
  for (const line of RIDGE_LINES) for (const p of line) share = Math.max(share, smooth((p[3] + 90 - Math.hypot(p[0] - x, p[1] - z)) / 90));
  return share;
}

/** Floors at least this wide [half width, m] are base level for the hills around. */
const BROAD = 60;

interface Floor { /** Share of valley floor [0, 1]. */ inside: number; height: number; /** The floor of a wide valley. */ broad: boolean }

/** Alluvial floor of the valleys: just above the water, then a gentle rise to the foot of the walls. */
function floorAt(x: number, z: number, out: Floor): Floor {
  out.inside = out.height = 0;
  // A creek that crosses a wide floor does not shape it.
  out.broad = addFloor(x, z, true, out);
  if (!out.broad) addFloor(x, z, false, out);
  return out;
}

function addFloor(x: number, z: number, broad: boolean, out: Floor): boolean {
  let weight = 0, sum = 0;
  const ragged = 0.72 + 0.56 * valueNoise(x / 210 + 5, z / 210);
  for (const { axis: line } of RIVER_LINES) {
    let best = Infinity, near = 0;
    for (let i = 0; i < line.length; i += 4) {
      const d = (line[i][0] - x) ** 2 + (line[i][1] - z) ** 2;
      if (d < best) { best = d; near = i; }
    }
    if (best > (line[near][3] * ragged + 80) ** 2) continue;
    for (let i = Math.max(0, near - 4), last = Math.min(line.length, near + 5); i < last; i++) {
      const d = (line[i][0] - x) ** 2 + (line[i][1] - z) ** 2;
      if (d < best) { best = d; near = i; }
    }
    const at = line[near], d = Math.sqrt(best), w = Math.max(14, at[3] * ragged), share = 1 - d / w;
    if (share <= 0 || at[3] >= BROAD !== broad) continue;
    // Old river terraces step the wider floors.
    const terrace = 2.6 * smooth((d / w - 0.34 - 0.2 * valueNoise(x / 160, z / 160 + 9)) / 0.10) * smooth((w - 120) / 80);
    const height = at[2] + 0.9 + 0.012 * d + terrace, k = share * share;
    sum += k * height; weight += k; out.inside = Math.max(out.inside, share);
  }
  if (weight > 0) out.height = sum / weight;
  return weight > 0;
}

export function moorShare(x: number, z: number): number {
  let near = 0;
  for (const [cx, cz, rx, rz] of MOOR.lobes) near += Math.exp(-2.2 * (((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2));
  return smooth((near + 0.24 * fbm(x, z, 420, 3, 4) - 0.10) / 0.13);
}

function moorHeight(x: number, z: number): number {
  return MOOR.height + 17 * fbm(x, z, 260, 3, 9) + 0.010 * (x - 2260) - 0.008 * (z - 800);
}

/** Share of the hairpin face [0, 1] at a place, and its height there. */
function flankAt(x: number, z: number): { share: number; height: number } {
  const { top, foot, half } = FLANK, dx = foot[0] - top[0], dz = foot[1] - top[1], l = Math.hypot(dx, dz);
  const t = ((x - top[0]) * dx + (z - top[1]) * dz) / (l * l), side = Math.abs((x - top[0]) * dz - (z - top[1]) * dx) / l;
  return {
    share: smooth((half - side) / 110) * smooth(t / 0.06) * smooth((1 - t) / 0.06),
    // Slightly hollow downhill and domed across, as such faces are.
    height: top[2] + (foot[2] - top[2]) * (t + 0.12 * t * (1 - t)) - 45 * (side / half) ** 2,
  };
}

/** Solves for the smoothest slopes between valley floors and crests. */
function sketch(): Grid {
  const g = new Grid(SKETCH.n, SKETCH.cell), { n, cell } = SKETCH, fixed = new Uint8Array(n * n), h = g.data;
  const pin = (x: number, z: number, y: number): void => {
    const i = Math.round((x - g.origin) / cell), j = Math.round((z - g.origin) / cell);
    if (i < 0 || j < 0 || i >= n || j >= n) return;
    h[j * n + i] = y; fixed[j * n + i] = 1;
  };
  for (const line of RIDGE_LINES) for (const p of line) pin(p[0], p[1], p[2]);
  const floor: Floor = { inside: 0, height: 0, broad: false };
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
    const x = g.at(i), z = g.at(j);
    const face = flankAt(x, z);
    if (moorShare(x, z) > 0.5) { h[k] = moorHeight(x, z); fixed[k] = 1; }
    else if (face.share > 0.5) { h[k] = face.height; fixed[k] = 1; }
  }
  for (const { line } of RIVER_LINES) for (const p of line) pin(p[0], p[1], p[2]);
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
    if (floorAt(g.at(i), g.at(j), floor).inside > 0) { h[k] = floor.height; fixed[k] = 1; }
    else if (!fixed[k]) h[k] = 500;
  }
  for (let pass = 0; pass < 1500; pass++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    if (fixed[k]) continue;
    const mean = (h[i > 0 ? k - 1 : k + 1] + h[i < n - 1 ? k + 1 : k - 1] + h[j > 0 ? k - n : k + n] + h[j < n - 1 ? k + n : k - n]) / 4;
    h[k] += (mean - h[k]) * 1.85;
  }
  return g;
}

/** What may not erode and how soft the rest is, on the cells of `g`. */
function grounds(g: Grid): { fixed: Uint8Array; wide: Uint8Array; soft: Float64Array; rise: Float64Array } {
  const { n } = g, fixed = new Uint8Array(n * n), wide = new Uint8Array(n * n), soft = new Float64Array(n * n), rise = new Float64Array(n * n), floor: Floor = { inside: 0, height: 0, broad: false };
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
    const x = g.at(i), z = g.at(j), moor = moorShare(x, z), face = flankAt(x, z).share;
    floorAt(x, z, floor);
    // Broad floors are base level; the narrow ravines find their own bed.
    if (floor.inside > 0 && floor.broad) { fixed[k] = wide[k] = 1; g.data[k] = floor.height; }
    if (i === 0 || j === 0 || i === n - 1 || j === n - 1) fixed[k] = 1;
    soft[k] = (0.55 + 0.9 * valueNoise(x / 520 + 3, z / 520 + 8)) * (1 - 0.93 * moor) * (1 - 0.985 * face);
    rise[k] = 1 - Math.max(moor, face);
  }
  return { fixed, wide, soft, rise };
}

/** Hill wash softens the line where walls meet the floor. */
function apron(g: Grid, fixed: Uint8Array): void {
  const { n, cell } = g, edge = new Grid(n, cell, Float64Array.from(fixed)).blur(26).data, soft = g.blur(20).data;
  for (let k = 0; k < n * n; k++) { const t = smooth(4 * edge[k] * (1 - edge[k]) * 1.4); g.data[k] += (soft[k] - g.data[k]) * t; }
}

/** A relief and its cells of wide valley floor. */
export interface Relief { grid: Grid; floor: Uint8Array }
export interface Shape { far: Relief; near: Relief }

export function shapeLand(near: { n: number; cell: number }): Shape {
  const plan = sketch();
  const far = Grid.from(FAR.n, FAR.cell, (x, z) => {
    const free = 1 - Math.max(0.85 * crestShare(x, z), 0.9 * moorShare(x, z), 0.8 * flankAt(x, z).share);
    // Ridged noise plants the great spurs; water does the rest.
    const spurs = 1 - 2 * Math.abs(fbm(x, z, 820, 2, 1)) - 0.45;
    return plan.cubic(x, z) + (150 * spurs + 70 * fbm(x, z, 330, 3, 6)) * free;
  });
  const a = grounds(far);
  erode(far, { ...a, steps: 140, cut: 0.060, creep: 0.12, smooth: 1, talus: 0.95, uplift: 0.10 });
  const fine = Grid.from(near.n, near.cell, (x, z) => far.cubic(x, z) + 5 * fbm(x, z, 90, 2, 2) * (1 - 0.7 * moorShare(x, z)));
  const b = grounds(fine);
  erode(fine, { ...b, steps: 60, cut: 0.030, creep: 0.12, smooth: 1, talus: 0.90, uplift: 0.08 });
  apron(fine, b.fixed);
  return { far: { grid: far, floor: a.wide }, near: { grid: fine, floor: b.wide } };
}
