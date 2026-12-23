import { smooth, valueNoise } from '../cocora/route';

/** What a lump is made of. `PIT` is a hollow that holds water. */
export const EARTH = 0, STONE = 1, BARK = 2, PIT = 3;

export interface Lump {
  s: number;
  o: number;
  /** Turn of its long axis from the trail's direction, towards the left [rad]. */
  turn: number;
  /** Half length and half width [m]. */
  long: number;
  wide: number;
  /** Height, negative for hollows [m]. */
  height: number;
  /** 1 is a dome; more gives a flatter top with steeper sides. */
  flat?: number;
  /** Lean of its top along both axes, as a share of the height. */
  leanLong?: number;
  leanWide?: number;
  /** Three-lobed outline, in [-0.25, 0.25]. */
  lobes?: number;
  /** Sideways bend over its half length [m]. */
  bend?: number;
  /** Even thickness up to round ends, as wood has. */
  rod?: boolean;
  made: 0 | 1 | 2 | 3;
}

/** Reach of an outline beyond its half axes, and its square. */
const REACH = 1.225, REACH_SQ = 1.5;
const STRIDE = 13;
/** Squares side by side over each metre of trail; the outer ones reach on outwards. */
const LANES = 8;
const lane = (o: number): number => { const i = Math.floor(o) + LANES / 2; return i < 0 ? 0 : i >= LANES ? LANES - 1 : i; };
/** Outlines are pushed about by this much over this length, so none is a clean oval [m]. */
const WARP = 0.13, WARP_LONG = 0.47;
const warpAlong = (s: number, o: number): number => s + WARP * (valueNoise(s / WARP_LONG, o / WARP_LONG) - 0.5);
const warpAcross = (s: number, o: number): number => o + WARP * (valueNoise(s / WARP_LONG + 41.3, o / WARP_LONG + 17) - 0.5);

/**
 * Smooth bumps and hollows in trail coordinates: stones, roots, logs and
 * holes. Each square metre of trail knows its own, so a query never searches.
 */
export class Lumps {
  private readonly data: Float64Array;
  private readonly made: Uint8Array;
  private readonly rod: Uint8Array;
  private readonly first: Int32Array;
  private readonly list: Int32Array;
  /** Most lumps any query looks at. */
  readonly most: number;

  constructor(lumps: readonly Lump[], metres: number) {
    this.data = new Float64Array(lumps.length * STRIDE);
    this.made = Uint8Array.from(lumps, (l) => l.made);
    this.rod = Uint8Array.from(lumps, (l) => (l.rod ? 1 : 0));
    const squares = metres * LANES;
    this.first = new Int32Array(squares + 1);
    lumps.forEach((l, i) => this.data.set([l.s, l.o, Math.cos(l.turn), Math.sin(l.turn), 1 / l.long, 1 / l.wide, l.height,
      l.flat ?? 1, l.leanLong ?? 0, l.leanWide ?? 0, l.lobes ?? 0, l.bend ?? 0, REACH * Math.hypot(l.long, l.wide + Math.abs(l.bend ?? 0) * REACH)], i * STRIDE));
    const visit = (use: (square: number, lump: number) => void): void => lumps.forEach((l, i) => {
      const c = Math.abs(Math.cos(l.turn)), n = Math.abs(Math.sin(l.turn)), bend = REACH_SQ * Math.abs(l.bend ?? 0);
      const reach = REACH * (l.long * c + l.wide * n) + bend * n + WARP / 2, side = REACH * (l.long * n + l.wide * c) + bend * c + WARP / 2;
      for (let m = Math.max(0, Math.floor(l.s - reach)); m <= Math.min(metres - 1, Math.floor(l.s + reach)); m++) {
        for (let k = lane(l.o - side); k <= lane(l.o + side); k++) use(m * LANES + k, i);
      }
    });
    visit((square) => { this.first[square + 1]++; });
    let most = 0;
    for (let m = 1; m <= squares; m++) { most = Math.max(most, this.first[m]); this.first[m] += this.first[m - 1]; }
    this.most = most;
    this.list = new Int32Array(this.first[squares]);
    const fill = this.first.slice();
    visit((square, lump) => { this.list[fill[square]++] = lump; });
  }

  /** Lift of one lump as a share of its height, before its lean; `along` and `across` are left in scratch. */
  private share(k: number, i: number, s: number, o: number): number {
    const d = this.data, ds = s - d[k], dq = o - d[k + 1], far = d[k + 12];
    if (ds > far || ds < -far || dq > far || dq < -far) return 0;
    const x = (ds * d[k + 2] + dq * d[k + 3]) * d[k + 4];
    const y = (dq * d[k + 2] - ds * d[k + 3] - d[k + 11] * x * x) * d[k + 5];
    const xx = this.rod[i] === 1 ? x * x * x * x * x * x : x * x, q = xx + y * y;
    if (q >= REACH_SQ || x > REACH || x < -REACH) return 0;
    const u = 1 - q - d[k + 10] * x * (x * x - 3 * y * y);
    if (u <= 0) return 0;
    this.along = x;
    this.across = y;
    return smooth(u * d[k + 7]);
  }
  private along = 0;
  private across = 0;
  /** Largest share per material at the last place asked, for `cover` right after `height`. */
  private readonly shown = new Float64Array(4);
  private lastS = NaN;
  private lastO = NaN;

  /** Sum of all lumps at a place [m]. */
  height(s: number, o: number): number {
    const m = Math.floor(s) * LANES + lane(o), end = this.first[m + 1], d = this.data, shown = this.shown;
    this.lastS = s;
    this.lastO = o;
    shown[0] = shown[1] = shown[2] = shown[3] = 0;
    if (this.first[m] === end) return 0;
    const at = warpAlong(s, o), side = warpAcross(s, o);
    let h = 0;
    for (let q = this.first[m]; q < end; q++) {
      const i = this.list[q], k = i * STRIDE, f = this.share(k, i, at, side);
      if (f <= 0) continue;
      h += f * d[k + 6] * (1 + d[k + 8] * this.along + d[k + 9] * this.across);
      if (f > shown[this.made[i]]) shown[this.made[i]] = f;
    }
    return h;
  }

  /** Writes the share of the ground covered by lumps of each material, in [0, 1]. */
  cover(s: number, o: number, out: Float64Array): void {
    if (s !== this.lastS || o !== this.lastO) this.height(s, o);
    // The foot of a stone is buried: only what stands clear of the ground shows.
    for (let i = 0; i < 4; i++) out[i] = smooth((this.shown[i] - 0.12) / 0.3);
  }
}
