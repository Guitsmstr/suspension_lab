import { smooth, valueNoise } from '../../src/world/cocora/route';
import { CHANNELS, LEVELS } from '../../src/world/drive/landFormat';
import { Grid, fbm } from './grid';
import { moorShare, type Relief } from './shape';

/** Lifts (+) or lowers (-) the tree line around a place [m]: grazed spurs, wooded slopes. */
const TREE_LINE: readonly (readonly [number, number, number, number])[] = [
  // x, z, radius, metres. Pasture spurs of chapter 3 and the hills over the palm valley.
  [500, -1450, 800, 240], [-500, -1150, 700, 200], [300, 150, 900, 170], [-300, 1300, 900, 120],
  // Cloud forest of chapter 4 and of the long descent.
  [1050, -2450, 750, -170], [2050, 1700, 750, -230], [2800, -900, 900, -90],
];

/** The crest of chapter 5 as erosion left it, followed southwards from its first summit. */
function openCrest(land: Grid): [number, number][] {
  const out: [number, number][] = [];
  for (let z = -2330, x = 1420; z < 300; z += 12) {
    let top = x;
    for (let d = -36; d <= 36; d += 4) if (land.sample(x + d, z) > land.sample(top, z)) top = x + d;
    x = top;
    out.push([x, z]);
  }
  return out;
}

/** The five masks that `land.ts` reads, as levels on a grid of `n` cells: forest, moor, floor, wet, rock. */
export function coverMasks({ grid: g, floor }: Relief, drained: Float64Array, { n, cell }: { n: number; cell: number }): Int32Array[] {
  const water = new Grid(g.n, g.cell, Float64Array.from(drained, (a) => smooth((Math.log10(a) - 4.05) / 0.85))).blur(16);
  const level = new Grid(g.n, g.cell, Float64Array.from(floor)).blur(24), broad = g.blur(70);
  const out = Array.from({ length: CHANNELS }, () => new Int32Array(n * n)), at = new Grid(n, cell), ridge = openCrest(g.blur(20));
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
    const x = at.at(i), z = at.at(j), y = g.sample(x, z), e = Math.max(20, g.cell);
    const slope = Math.hypot(g.sample(x + e, z) - g.sample(x - e, z), g.sample(x, z + e) - g.sample(x, z - e)) / (2 * e);
    let line = 350 + 150 * fbm(x, z, 640, 3, 21);
    for (const [px, pz, r, lift] of TREE_LINE) line += lift * smooth(1.15 - Math.hypot(x - px, z - pz) / r);
    const spur = smooth(1.2 - Math.hypot(x - 450, z + 1480) / 800);
    // The wind keeps the crest of chapter 5 open.
    let crest = Infinity;
    for (const p of ridge) crest = Math.min(crest, Math.hypot(p[0] - x, p[1] - z));
    const open = smooth((190 + 90 * fbm(x, z, 170, 2, 29) - crest) / 90);
    const flat = level.sample(x, z), moor = Math.max(moorShare(x, z), smooth((y - 800 - 120 * fbm(x, z, 500, 2, 23)) / 160));
    const ravine = Math.min(1, 2.6 * water.sample(x, z)), copse = smooth((valueNoise(x / 105 + 3, z / 105) * 0.7 + valueNoise(x / 47, z / 47) * 0.3 - 0.70) / 0.08);
    // Forest above the line, in every ravine below it, where it is too steep to graze, and in a few copses.
    const steep = smooth((slope - 0.60 - 0.16 * fbm(x, z, 150, 2, 27)) / 0.16) * (1 - 0.75 * spur);
    const forest = Math.max(smooth((y - line) / 60), 0.95 * smooth((ravine - 0.25) / 0.45), 0.95 * steep, 0.8 * copse) * (1 - moor) * (1 - 0.92 * flat) * (1 - 0.94 * open);
    // Rock shows on noses and steep faces.
    const nose = smooth((g.sample(x, z) - broad.sample(x, z) - 4) / 14);
    const rock = Math.min(1, 0.42 * smooth((slope - 0.75) / 0.3) + nose * smooth((slope - 0.25) / 0.3) * (0.14 + 0.36 * spur) + 0.30 * moor * smooth(valueNoise(x / 90, z / 90 + 40) * 2.4 - 1.1)) * (1 - 0.35 * forest) * (1 - flat);
    const wet = Math.max(ravine * 0.9, 0.55 * forest * smooth((y - 300) / 120), 0.5 * moor, 0.22 * flat);
    [forest, moor, flat, wet, rock].forEach((v, c) => { out[c][k] = Math.round(Math.min(1, Math.max(0, v)) * LEVELS); });
  }
  return out;
}
