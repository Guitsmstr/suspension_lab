import { VALLEY_AIR } from '../cocora/air';
import { COCORA_VIEW, smooth } from '../cocora/route';
import { DRIVE_LENGTH } from './route';

/**
 * Air and light along the lap: clear pasture, damp ravine, a wood inside the
 * clouds, the ridge above a sea of them, cold wide light on the moor, and a
 * warm valley at the end.
 */
export interface Air {
  /** Values of the uniforms in `AIR` with the same names. */
  haze: readonly number[];
  mist: readonly number[];
  cover: readonly number[];
  veil: number;
  tint: readonly number[];
  sky: readonly number[];
  bounce: readonly number[];
  hazeColor: readonly number[];
  /** Colour of the sun, and what the environment map and the exposure are multiplied by. */
  sun: readonly number[];
  mirror: number;
  exposure: number;
  /** Share of the sea of clouds, of the banks that drift over the slopes, and of the shafts of light between the trees. */
  sea: number;
  banks: number;
  shafts: number;
}

const rgb = (hex: number): readonly number[] => [16, 8, 0].map((k) => (((hex >> k) & 255) / 255) ** 2.2);
const CLEAR: Air = {
  ...VALLEY_AIR, hazeColor: rgb(COCORA_VIEW.fogColor), sun: rgb(0xfff2e0), mirror: 1, exposure: 1, sea: 0, banks: 0.45, shafts: 0,
};
const air = (change: Partial<Air>): Air => ({ ...CLEAR, ...change });

const MORNING = air({});
const RAVINE = air({ mist: [0.0005, 0, 420, 20], cover: [0.24, 1.10, 0.02], banks: 0.75, shafts: 0.35 });
const CLIMB = air({ haze: [6, 0.00013, 0.0005, 1.3e-7], cover: [0.30, 1.20, -0.03], banks: 0.6 });
/** Inside the cloud: the sun is a glow, and trees fade out one behind the other. */
const CLOUD = air({
  mist: [0.0082, 0.004, 560, 40], cover: [0.16, 0.62, 0.04], veil: 0.96, tint: [0.76, 0.80, 0.81], sky: [3.35, 3.55, 3.65], bounce: [1.0, 1.12, 0.66],
  mirror: 0.8, exposure: 1.05, banks: 0.9, shafts: 1,
});
/** Above it: strong clean light, and the valleys filled to the brim. */
const RIDGE = air({
  haze: [300, 0.00008, 0.0001, 0.9e-7], mist: [0, 0.016, 452, 14], cover: [0.42, 1.24, -0.05], tint: [0.86, 0.89, 0.92], hazeColor: rgb(0xccd9e2), sky: [3.0, 3.4, 3.85],
  sea: 1, banks: 0.15,
});
const MOOR = air({
  haze: [300, 0.00010, 0.0002, 1.2e-7], mist: [0.0004, 0.010, 350, 16], cover: [0.30, 1.05, 0.03], tint: [0.80, 0.84, 0.88], hazeColor: rgb(0xc6d2dc), sky: [3.1, 3.5, 3.95],
  bounce: [1.25, 1.15, 0.7], sun: rgb(0xfaf3ec), sea: 0.55, banks: 0.6,
});
const DESCENT = air({
  mist: [0.0046, 0, 420, 30], cover: [0.18, 0.80, 0.03], veil: 0.62, tint: [0.78, 0.80, 0.79], sky: [3.2, 3.4, 3.5], mirror: 0.9, exposure: 1.03, banks: 1, shafts: 0.8,
});
/** Late light on the river flats. */
const EVENING = air({
  haze: [6, 0.00013, 0.0006, 0.75e-7], cover: [0.30, 1.22, -0.03], hazeColor: rgb(0xc6d0d6), sky: [3.05, 3.15, 3.15], bounce: [1.25, 1.22, 0.56], sun: rgb(0xffdcae), exposure: 1.02, banks: 0.4,
});

/** Distance along the lap [m] at which each air is reached. */
const KEYS: readonly (readonly [number, Air])[] = [
  [500, MORNING], [2900, MORNING], [3900, RAVINE], [6300, RAVINE], [7300, CLIMB], [9350, CLIMB], [10250, CLOUD], [12350, CLOUD],
  [13150, RIDGE], [15900, RIDGE], [17000, MOOR], [19300, MOOR], [20700, DESCENT], [22300, DESCENT], [23900, EVENING], [27300, EVENING],
];

const list = (a: Air): number[] => [
  ...a.haze, ...a.mist, ...a.cover, a.veil, ...a.tint, ...a.sky, ...a.bounce, ...a.hazeColor, ...a.sun, a.mirror, a.exposure, a.sea, a.banks, a.shafts,
];
const table = KEYS.map(([s, a]) => ({ s, values: Float64Array.from(list(a)) }));
export const AIR_VALUES = table[0].values.length;
/** Where each value starts in the list. */
export const AT = { haze: 0, mist: 4, cover: 8, veil: 11, tint: 12, sky: 15, bounce: 18, hazeColor: 21, sun: 24, mirror: 27, exposure: 28, sea: 29, banks: 30, shafts: 31 } as const;

/** The air at `s` metres along the lap. */
export function airOn(s: number, out: Float64Array): void {
  let i = table.length - 1;
  while (i > 0 && table[i].s > s) i--;
  const from = table[s < table[0].s ? table.length - 1 : i], to = table[(table.indexOf(from) + 1) % table.length];
  const gap = (to.s - from.s + DRIVE_LENGTH) % DRIVE_LENGTH, t = smooth(((s - from.s + DRIVE_LENGTH) % DRIVE_LENGTH) / gap);
  for (let k = 0; k < AIR_VALUES; k++) out[k] = from.values[k] + (to.values[k] - from.values[k]) * t;
}
