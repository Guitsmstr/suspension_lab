/**
 * What the trail asks of the driver, by distance. Nothing here is a test: the
 * land only makes some lines easier than others.
 */
import { DRIVE_LENGTH, trailGrade, trailHalfWidth } from './route';

export type ObstacleKind =
  /** Opposed holes that leave diagonal wheels in the air. */
  | 'crossed'
  /** Washout: along one edge, or from edge to edge when `side` is 0. */
  | 'gully'
  /** Embedded stones of many sizes. */
  | 'stones'
  /** Rock steps across the trail. */
  | 'ledges'
  /** Tilted plates of bedrock. */
  | 'slabs'
  /** Deep clay with squeezed-up wheel tracks. */
  | 'mud'
  | 'roots'
  | 'logs'
  /** The bed leans towards `side`. */
  | 'sideslope'
  /** Drains across the trail with their spoil. */
  | 'ditch'
  | 'potholes'
  | 'ripples'
  /** Rounded river stones. */
  | 'cobbles'
  /** Spongy ground of the high moor. */
  | 'moor';

export type Side = -1 | 0 | 1;

export interface Obstacle {
  readonly kind: ObstacleKind;
  /** First and last metre along the lap. */
  readonly start: number;
  readonly end: number;
  /** Severity; 1 is a full obstacle of its kind. */
  readonly size: number;
  /**
   * Side of the harder line, 1 for left; the other side is easier. 0 fills the
   * width. For `sideslope` it is the low side, for `gully` the eroded edge.
   */
  readonly side: Side;
  readonly seed: number;
  /** Least half width of the trail along it [m]. */
  readonly half: number;
  /** 1 where the trail climbs in the direction of travel, -1 where it falls. */
  readonly climb: 1 | -1;
}

type Row = readonly [start: number, length: number, kind: ObstacleKind, size: number, side: Side, seed: number];

const TABLE: readonly Row[] = [
  // 1 Potrero de las palmas: warm up.
  [150, 26, 'ripples', 0.9, 0, 11], [335, 22, 'potholes', 0.8, 0, 12], [700, 14, 'crossed', 0.7, 1, 13], [970, 22, 'mud', 0.8, 0, 14],
  [1262, 24, 'gully', 0.9, -1, 15],
  [2090, 24, 'stones', 0.8, 1, 18], [2230, 18, 'crossed', 0.95, 0, 17], [2390, 24, 'sideslope', 0.7, -1, 19],
  [3070, 22, 'mud', 0.9, 0, 22],
  // 2 La quebrada: water and its stones.
  [3420, 18, 'cobbles', 0.9, 0, 23], [3700, 22, 'mud', 0.9, 0, 24], [3840, 14, 'ledges', 0.9, 1, 25], [4105, 20, 'roots', 0.9, 0, 26],
  [4290, 44, 'cobbles', 1.15, 0, 28], [4490, 26, 'mud', 1.1, 1, 29],
  [5060, 14, 'ditch', 1, 0, 32], [5320, 18, 'roots', 1, 0, 33], [5620, 16, 'crossed', 0.95, 0, 35],
  [6230, 30, 'gully', 1.1, 0, 37], [6345, 28, 'mud', 0.95, 0, 39], [6500, 30, 'stones', 1, 1, 38],
  // 3 Subida pedregosa: rock.
  [7060, 28, 'stones', 0.9, 0, 41], [7190, 16, 'ledges', 0.9, 0, 42], [7345, 30, 'stones', 1, 1, 43], [7500, 24, 'slabs', 1, 0, 44],
  [7725, 16, 'crossed', 1, 0, 45], [7860, 38, 'stones', 1.1, 0, 46], [7970, 48, 'ledges', 1.4, -1, 47], [8105, 24, 'slabs', 1, 0, 48],
  [8690, 46, 'stones', 1.45, 1, 53], [8790, 24, 'ledges', 1.05, 0, 50],
  [9375, 22, 'mud', 0.9, 0, 57], [9460, 42, 'stones', 1.15, 0, 58], [9575, 26, 'gully', 1, 0, 59], [9680, 22, 'ledges', 1.1, 1, 60],
  // 4 Bosque de niebla: mud, roots and logs.
  [9900, 22, 'roots', 0.9, 0, 61], [9985, 32, 'mud', 1, 0, 62], [10150, 14, 'logs', 0.9, 0, 63], [10225, 40, 'mud', 1.6, 1, 64],
  [10550, 42, 'mud', 1.1, 0, 67], [10680, 16, 'logs', 1.1, 1, 68], [10770, 14, 'crossed', 0.95, 0, 69],
  [11310, 16, 'logs', 1, 0, 74], [11430, 40, 'mud', 1.15, 0, 75], [11640, 26, 'roots', 1.15, 0, 76], [11870, 30, 'mud', 1, 0, 78],
  [12080, 16, 'crossed', 1, 0, 81],
  [12600, 28, 'mud', 1.05, 0, 83], [12700, 14, 'logs', 1, 0, 84],
  // 5 Filo de los vientos: twisted ground.
  [12985, 16, 'crossed', 0.95, 0, 85], [13060, 26, 'sideslope', 0.9, 1, 86],
  [13800, 18, 'crossed', 1.25, 1, 90],
  [14320, 38, 'crossed', 1.25, 0, 92], [14510, 28, 'sideslope', 1, 1, 93], [14905, 18, 'crossed', 1.1, 0, 94], [15120, 28, 'stones', 1, 0, 95],
  [15560, 26, 'sideslope', 1.05, -1, 97], [15650, 18, 'crossed', 1.3, -1, 98],
  [16290, 18, 'crossed', 1.1, 0, 100],
  // 6 Páramo de frailejones: sponge and bedrock.
  [16600, 40, 'moor', 0.9, 0, 101], [16700, 24, 'slabs', 1, 0, 102],
  [17480, 46, 'moor', 1.1, 0, 105], [17660, 16, 'crossed', 1, 0, 106], [18010, 26, 'ledges', 1.05, 0, 108],
  [18150, 46, 'moor', 1.1, 0, 109], [18290, 18, 'crossed', 1.15, 0, 110], [18440, 64, 'moor', 1.3, 0, 111], [18590, 20, 'ledges', 1, -1, 112],
  [19145, 30, 'slabs', 1.1, 0, 172], [19440, 46, 'moor', 1.1, 0, 117], [19600, 30, 'slabs', 1.15, 1, 118],
  // 7 Bajada de barro: clay, water and gravity.
  [19905, 28, 'gully', 0.9, 1, 119], [20075, 32, 'mud', 1, 0, 120], [20160, 12, 'ditch', 1, 0, 121],
  [20830, 46, 'mud', 1.15, 0, 126], [20925, 28, 'gully', 1, -1, 127], [21080, 46, 'mud', 1.1, 0, 128], [21185, 40, 'gully', 1.4, 0, 129],
  [21420, 40, 'mud', 1.25, 1, 130], [21500, 14, 'crossed', 0.95, 0, 131], [21600, 28, 'gully', 1.1, 1, 132],
  [22310, 28, 'stones', 1, 0, 137], [22390, 44, 'mud', 1.2, -1, 138], [22740, 40, 'mud', 1.05, 0, 140], [22830, 14, 'crossed', 1, 0, 141],
  [22920, 28, 'gully', 1.1, 0, 142], [23130, 22, 'roots', 1, 0, 143], [23200, 46, 'mud', 1.15, 0, 144],
  // 8 Río Quindío: river stones, and home.
  [23680, 26, 'ripples', 1, 0, 147], [24345, 14, 'crossed', 0.85, 1, 150], [24576, 48, 'cobbles', 1, 0, 151],
  [25180, 34, 'cobbles', 1.05, 0, 154], [25500, 24, 'sideslope', 0.8, 1, 155], [25680, 16, 'crossed', 0.9, 0, 156], [25938, 52, 'cobbles', 1.05, 0, 157],
  [26470, 52, 'cobbles', 1.1, 0, 159], [26700, 24, 'stones', 0.9, -1, 160], [27070, 16, 'crossed', 0.9, 0, 162], [27414, 52, 'cobbles', 1.2, 0, 163],
];

/** Obstacles in driving order; no two overlap. */
export const OBSTACLES: readonly Obstacle[] = TABLE.map(([start, length, kind, size, side, seed]) => {
  let half = Infinity;
  for (let s = start; s <= start + length; s++) half = Math.min(half, trailHalfWidth(s));
  return { kind, start, end: start + length, size, side, seed, half, climb: trailGrade(start + length / 2) < 0 ? -1 : 1 };
});

/** Shortest stretch without obstacles that counts as a rest [m]. */
const REST = 500;

/** Stretches to look around: from the end of one obstacle to the start of the next, in metres along the lap. */
export const RESTS: readonly { readonly start: number; readonly end: number }[] = [...OBSTACLES, null].map((next, i) => ({
  start: i === 0 ? 0 : OBSTACLES[i - 1].end, end: next === null ? DRIVE_LENGTH : next.start,
})).filter((r) => r.end - r.start >= REST);
