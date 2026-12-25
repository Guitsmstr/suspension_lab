import type { Soil } from '../cocora/soil';
import { smooth, valueNoise } from '../cocora/route';
import { CHAPTERS } from './chapters';
import type { Biome } from './contract';
import { newHit } from './curve';
import { featureSoil, featureTracks, type FeatureSoil } from './features';
import { biomeAt } from './land';
import { yard } from './landmarks';
import { DRIVE_LENGTH, trailHalfWidth, trailIndex, wrapDistance, WIDEST_HALF } from './route';
import { fallRock, pondBed, soaked, stonesAt } from './water';

/**
 * What covers the ground of the drive: one mix for the ground that is seen,
 * for the grass that leaves bare soil free, and for what the tyres raise.
 */
export interface DriveSoil extends Soil {
  /** Forest floor under closed trees, and tussock and peat of the high moor [0, 1]. */
  forest: number;
  moor: number;
}

export const newSoil = (): DriveSoil => ({ clay: 0, stones: 0, pebbles: 0, rock: 0, bark: 0, wet: 0, edge: 0, forest: 0, moor: 0 });

/** Character of the plain trail in each chapter: loose stones, damp, and grass left between the wheel tracks. */
const LOOK: Record<string, { stones: number; wet: number; crown: number }> = {
  palmas: { stones: 0.35, wet: 0.10, crown: 0.85 }, quebrada: { stones: 0.45, wet: 0.40, crown: 0.45 }, subida: { stones: 0.80, wet: 0.08, crown: 0.35 },
  niebla: { stones: 0.12, wet: 0.62, crown: 0.10 }, filo: { stones: 0.40, wet: 0.12, crown: 0.95 }, paramo: { stones: 0.55, wet: 0.45, crown: 0.75 },
  bajada: { stones: 0.18, wet: 0.50, crown: 0.25 }, rio: { stones: 0.70, wet: 0.20, crown: 0.65 },
};
/** Distance over which one chapter's trail turns into the next [m]. */
const CHANGE = 160;
const looks = CHAPTERS.map((c) => LOOK[c.id]);

function look(key: 'stones' | 'wet' | 'crown', s: number): number {
  let i = looks.length - 1;
  while (i > 0 && CHAPTERS[i].start > s) i--;
  const into = s - CHAPTERS[i].start, end = (CHAPTERS[i + 1]?.start ?? DRIVE_LENGTH) - s, own = looks[i][key];
  if (into < CHANGE / 2) return own + (looks[(i + looks.length - 1) % looks.length][key] - own) * 0.5 * (1 - smooth(into / (CHANGE / 2)));
  if (end < CHANGE / 2) return own + (looks[(i + 1) % looks.length][key] - own) * 0.5 * (1 - smooth(end / (CHANGE / 2)));
  return own;
}

/** Cattle keep to the same winding, forking lines: earth laid bare on pasture [0, 1]. `cell` is the spacing of the samples [m], so a path fades before it breaks up. */
export function cattlePath(x: number, z: number, cell = 0.25): number {
  const used = smooth((valueNoise(x / 120 + 30, z / 120) - 0.36) / 0.18);
  if (used === 0) return 0;
  const line = (px: number, pz: number): number => valueNoise(px / 110 + 7, pz / 110) + 0.22 * valueNoise(px / 24, pz / 24 + 50);
  const here = line(x, z) - 0.61, away = Math.abs(here) / Math.max(0.002, Math.hypot(line(x + 0.6, z) - here - 0.61, line(x, z + 0.6) - here - 0.61) / 0.6);
  return used * smooth(1 - (away - 0.10) / (0.30 + 0.6 * cell)) * Math.min(1, 0.7 / (0.45 + cell)) * (0.55 + 0.6 * valueNoise(x / 3, z / 3 + 21));
}

/** Natural ground away from the trail; `cell` as in `cattlePath`. */
export function landSoil(x: number, z: number, b: Readonly<Biome>, out: DriveSoil, cell?: number): void {
  out.pebbles = b.stones;
  out.rock = Math.max(b.rock, fallRock(x, z) * (1 - b.stones));
  // Peat shows between the tussocks, and earth where cattle gather on the damp floor.
  const bare = smooth((valueNoise(x / 7 + 40, z / 7) - 0.62) / 0.16);
  out.clay = (0.55 * b.moor * bare + 0.35 * b.pasture * b.wet * bare) * (1 - b.stones) * (1 - out.rock);
  out.stones = 0.35 * b.moor * smooth((valueNoise(x / 11, z / 11 + 9) - 0.66) / 0.14);
  const grazed = b.pasture * (1 - b.stones) * (1 - b.forest) * (1 - out.rock);
  if (grazed > 0.05) {
    const path = Math.min(1, cattlePath(x, z, cell)) * grazed;
    out.clay = Math.max(out.clay, 0.46 * path);
    out.stones = Math.max(out.stones, 0.20 * path);
  }
  out.bark = out.edge = 0;
  out.wet = Math.min(1, (b.stones > 0 ? soaked(x, z) : 0) + 0.34 * b.wet * (1 - b.stones) + 0.2 * b.stones * smooth((valueNoise(x * 0.8, z * 0.8) - 0.4) * 3));
  out.forest = b.forest;
  out.moor = b.moor;
  const trodden = yard(x, z) * (1 - b.stones);
  if (trodden > 0) out.clay = Math.max(out.clay, trodden * (1 - out.rock));
  const bed = pondBed(x, z);
  if (bed > 0) {
    out.clay *= 1 - bed;
    out.stones *= 1 - bed;
    out.pebbles = Math.max(out.pebbles, bed);
    out.wet = Math.max(out.wet, bed);
  }
}

const biome: Biome = { pasture: 0, palms: 0, forest: 0, moor: 0, stones: 0, rock: 0, wet: 0, floor: 0, mist: 0 };
const own: FeatureSoil = { clay: 0, stones: 0, rock: 0, bark: 0, wet: 0, mud: 0 };

/** Share of trail at `o` metres from the centreline: its border frays into the grass. */
export function trailShare(s: number, o: number, x: number, z: number): number {
  return smooth((trailHalfWidth(s) + 0.5 + (valueNoise(x * 1.7, z * 1.7) - 0.5) * 0.9 - (o < 0 ? -o : o)) / 1.0);
}

/** Ground at trail coordinates (s, o), which lie at (x, z). */
export function trailSoil(s: number, o: number, x: number, z: number, out: DriveSoil): void {
  biomeAt(x, z, biome);
  landSoil(x, z, biome, out);
  const edge = trailShare(s, o, x, z);
  if (edge <= 0) return;
  const side = o < 0 ? -o : o, worn = valueNoise(x * 0.5 + 20, z * 0.5), broad = valueNoise(s / 31, 4.5), stony = look('stones', s), damp = look('wet', s);
  // The wheel tracks wander as their ruts do, and each comes and goes on its own.
  const wander = (valueNoise(s / 9, 3.5) - 0.5) * 0.16, trodden = valueNoise(s / 6.3, o < 0 ? 11.5 : 17.5), smear = (valueNoise(x * 1.9, z * 1.9 + 7) - 0.5) * 0.30;
  const lane = featureTracks(s) * smooth(1.05 - Math.abs(side - 0.70 - (o < 0 ? -wander : wander) + smear) / (0.24 + 0.30 * trodden)) * (0.35 + 0.65 * smooth(trodden * 2.4 - 0.5));
  let stones = Math.min(1, Math.max(0, stony * (0.35 + 1.1 * worn) + (broad - 0.5) * 0.5)), rock = 0, bark = 0, crown = 1;
  let wet = Math.min(0.9, damp * (0.45 + 0.9 * broad) * (0.55 + 0.75 * lane * (1 - 0.6 * worn)) + 0.18 * lane * (1 - worn));
  let clay = 1 - stones;
  if (featureSoil(s, o, own)) {
    // Water stands in patches, and stones of the trail lie in what the wheels have dug.
    const patch = valueNoise(x * 0.9, z * 0.9 + 3), dug = own.clay * (0.62 + 0.5 * valueNoise(x * 1.3 + 8, z * 1.3));
    const left = Math.max(0, 1 - dug - own.stones - own.rock - own.bark - own.mud);
    clay = clay * left + dug + own.mud;
    stones = stones * left + own.stones;
    rock = own.rock;
    bark = own.bark;
    wet = Math.max(wet * left, Math.min(1, own.wet * (0.5 + 0.75 * patch)));
    crown = left * left;
  }
  // Grass keeps the crown between the wheel tracks where nothing scrapes it off.
  crown *= look('crown', s) * smooth((0.36 - side) / 0.22) * smooth((valueNoise(x * 0.4 + 20, z * 0.4) - 0.36) * 5) * 0.88;
  const river = stonesAt(x, z), dry = 1 - river, trail = edge * (1 - crown * dry);
  out.clay = clay * trail * dry + out.clay * (1 - edge);
  out.stones = stones * trail * dry + out.stones * (1 - edge);
  out.rock = rock * trail + out.rock * (1 - edge);
  out.pebbles = Math.max(river * (1 - rock * trail) * (1 - bark * edge), 0);
  out.bark = bark * edge;
  out.wet = Math.max(river > 0 ? soaked(x, z) : 0, wet * edge + out.wet * (1 - edge));
  out.edge = edge;
  out.forest *= 1 - edge;
}

const near = trailIndex(WIDEST_HALF + 2, 8), hit = newHit();

/** Ground anywhere, for the tyres. */
export function driveSoil(x: number, z: number, out: DriveSoil): void {
  near.nearest(x, z, hit);
  if (hit.curve >= 0) trailSoil(wrapDistance(hit.s), hit.o, x, z, out);
  else {
    biomeAt(x, z, biome);
    landSoil(x, z, biome, out);
  }
}
