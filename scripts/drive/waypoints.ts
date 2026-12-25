import { valueNoise } from '../../src/world/cocora/route';
import { hillHeight } from '../../src/world/drive/land';
import { streams } from '../../src/world/drive/water';

/**
 * What the trail must reach, in order, and how it may get there. The search
 * in `router.ts` finds the way between places; the land does the rest.
 */
interface ChapterPlan {
  id: string;
  /** Places it passes, x and z [m], and how close it must come. The last one starts the next chapter. */
  via: readonly Place[];
  /** Grade it looks for on a climb or descent, and the steepest it accepts without protest. */
  grade: number;
  steepest: number;
  /** Tightest bend [m]. */
  radius: number;
  /** Trail width range [m]. */
  width: readonly [number, number];
  /** How much it winds where the land would let it run straight. */
  wander: number;
  /** Pull towards crests [0, 1]. */
  crest?: number;
  /** Cost of changing direction: low on slopes that need hairpins. */
  turn?: number;
  /** Room between its own legs [m], where hairpins stack. */
  apart?: number;
  /** Legs were laid out on the slope already: smoothing must not slide them. */
  traced?: boolean;
  /** Runs beside the water instead of keeping its distance. */
  waterside?: boolean;
}

export type Place = readonly [x: number, z: number, within: number];

const NEAR = 28, EXACT = 7;
/** Marks a place reached straight from the one before, without a search. */
export const TRACED = 0;

/** A place `o` metres left of a stream, `s` metres from its source. */
function beside(name: string, s: number, o: number, within = NEAR): Place {
  const at = { x: 0, z: 0, yaw: 0 };
  streams.find((q) => q.name === name)!.curve.point(s, o, at);
  return [at.x, at.z, within];
}

/** Both banks of a ford, crossed at a slant towards where the trail goes on: upstream when `slant` is negative. */
function ford(name: string, s: number, side: number, reach: number, slant: number): Place[] {
  return [beside(name, s - slant, side * reach, 14), beside(name, s + slant, -side * reach, TRACED)];
}

/**
 * Hairpin legs traced as a surveyor would: from `from`, along the slope at a
 * steady grade, up or down to height `end`. Legs run back and forth along
 * `axis`, turning where its coordinate reaches `low` or `high`.
 */
function stack(from: readonly [number, number], axis: readonly [number, number], low: number, high: number, end: number, grade: number): Place[] {
  const out: Place[] = [[from[0], from[1], EXACT]], step = 8, rise = Math.sign(end - hillHeight(...from));
  let [x, z] = from;
  const left = (): boolean => (end - hillHeight(x, z)) * rise > 0;
  for (let leg = 0; left(); leg++) {
    const side = leg % 2 === 0 ? 1 : -1, to = (side > 0 ? high : low) + 150 * (valueNoise(leg * 0.77 + 3, 0.5) - 0.5);
    let gx = 0, gz = 0, slope = 1;
    while ((to - x * axis[0] - z * axis[1]) * side > 0 && left()) {
      const e = 14;
      gx = (hillHeight(x + e, z) - hillHeight(x - e, z)) / (2 * e); gz = (hillHeight(x, z + e) - hillHeight(x, z - e)) / (2 * e); slope = Math.hypot(gx, gz);
      // Along the contour, turned up or down just enough to keep the grade.
      const climb = rise * Math.min(0.8, grade / slope), along = Math.sqrt(1 - climb * climb) * side * Math.sign(gz * axis[0] - gx * axis[1]);
      x += step * (gx * climb + gz * along) / slope;
      z += step * (gz * climb - gx * along) / slope;
      out.push([x, z, TRACED]);
    }
    x += 15 * rise * gx / slope; z += 15 * rise * gz / slope;
  }
  return out;
}

const near = (...places: [number, number][]): Place[] => places.map(([x, z]) => [x, z, NEAR]);
const Q = 'quebrada', R = 'quindio';

export const START: readonly [number, number] = [-1130, 1640];

export const PLAN: readonly ChapterPlan[] = [
  { id: 'palmas', grade: 0.06, steepest: 0.18, radius: 26, width: [4.2, 5.0], wander: 0.8,
    via: [...near([-1010, 1370], [-1180, 1130], [-960, 900], [-740, 650], [-1040, 440], [-1230, 200], [-980, -40], [-830, -260], [-1060, -440], [-1280, -570]), beside(Q, 3780, 32)] },
  { id: 'quebrada', grade: 0.10, steepest: 0.20, radius: 13, width: [3.6, 4.4], wander: 0.5, waterside: true,
    via: [...ford(Q, 3500, 1, 17, -17), beside(Q, 3310, -45), ...ford(Q, 3120, -1, 16, -15), beside(Q, 2930, 45), ...ford(Q, 2760, 1, 16, -15), beside(Q, 2540, -40), ...ford(Q, 2350, -1, 16, -15),
      beside(Q, 2110, 30), ...ford(Q, 1960, 1, 16, -15), beside(Q, 1800, -50), ...ford(Q, 1690, -1, 16, -15), beside(Q, 1560, 32), beside(Q, 1380, 60), beside(Q, 1140, 28), beside(Q, 950, 34), beside(Q, 790, 44), ...near([445, -2290])] },
  { id: 'subida', grade: 0.105, steepest: 0.27, radius: 11, width: [3.6, 4.4], wander: 0.6,
    via: near([330, -2215], [210, -2150], [90, -2110], [20, -1830], [-300, -1690], [-130, -1580], [90, -1600], [440, -1870], [530, -2050], [640, -1790], [930, -1715]) },
  { id: 'niebla', grade: 0.12, steepest: 0.22, radius: 6.8, width: [3.4, 4.0], wander: 1.0, turn: 0.5, apart: 30,
    via: [...near([1110, -1850], [1050, -2010], [1225, -2150], [1130, -2330], [1060, -2470], [1160, -2620]), ...stack([1455, -2900], [-0.6, 0.8], -3300, -2770, 562, 0.11), ...near([1500, -2540])] },
  { id: 'filo', grade: 0.11, steepest: 0.24, radius: 14, width: [3.6, 4.6], wander: 0.7, crest: 1,
    via: near([1405, -2200], [1370, -2070], [1375, -1920], [1450, -1840], [1530, -1770], [1600, -1690], [1750, -1590], [1880, -1450], [1870, -1290], [1760, -1130], [1710, -980], [1745, -800], [1750, -660], [1835, -480], [1940, -270], [2060, -110], [2090, 20], [2000, 150], [1995, 300], [2005, 450], [2045, 645]) },
  { id: 'paramo', grade: 0.10, steepest: 0.20, radius: 13, width: [3.8, 4.8], wander: 1.0,
    via: near([2060, 760], [1920, 850], [1800, 960], [1890, 1080], [2030, 1040], [2170, 1000], [2130, 800], [2240, 640], [2390, 580], [2550, 740], [2690, 900], [2660, 1130], [2490, 1010], [2370, 870], [2270, 1010], [2330, 1190]) },
  { id: 'bajada', grade: 0.125, steepest: 0.20, radius: 6.8, width: [3.6, 4.4], wander: 0.2, turn: 0.6, apart: 26, traced: true,
    via: [...stack([2230, 1270], [1, 0], 2040, 2430, 112, 0.092), ...near([1950, 2360])] },
  { id: 'rio', grade: 0.05, steepest: 0.16, radius: 24, width: [4.0, 5.0], wander: 1.0,
    via: [...near([1660, 2180]), beside(R, 2750, -70), ...ford(R, 3070, -1, 28, 20), ...near([960, 2440], [760, 2290], [560, 2440], [360, 2330], [290, 2170]), ...ford(R, 4270, 1, 28, 18), ...near([100, 1850], [-60, 1830]), ...ford(R, 4690, -1, 28, 18),
      ...near([-260, 2060], [-150, 2210], [-400, 2230], [-590, 2190]), ...ford(R, 5420, 1, 28, 20), ...near([-900, 1950], [-1060, 1810]), [...START, EXACT]] },
];
