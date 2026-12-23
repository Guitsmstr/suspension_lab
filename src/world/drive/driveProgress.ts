/**
 * Drive rules of the Paseo del Cocora: where on the loop the car is, how far it
 * has come and where a reset puts it back. No scoring. Pure and allocation-free.
 */

/** A larger change of distance along the loop between two samples is a shortcut, not driving [m]. */
export const MAX_GAIN = 25;
/** A reset goes this far behind the place where the car left the trail [m]. */
export const RESET_BACK = 6;
/** Resetting again before this much progress steps further back [m]. */
export const REPEAT_WITHIN = 25;
export const REPEAT_BACK = 12;
/** Spacing and number of the places tried around a respawn target [m]. */
const SEARCH_STEP = 2, SEARCH_STEPS = 40;
/** Offsets from the centreline tried at each of them [m]. */
const SIDES: readonly number[] = [0, -1, 1];

/** `s` wrapped into [0, length). */
export function wrapLoop(s: number, length: number): number {
  const r = s % length;
  return r < 0 ? r + length : r;
}

/** Shortest way from `a` to `b` along the loop, positive forwards. */
export function loopDelta(a: number, b: number, length: number): number {
  const d = wrapLoop(b - a, length);
  return d > length / 2 ? d - length : d;
}

export class DriveProgress {
  /** Distance along the loop nearest to the car [m]. */
  s = 0;
  /** Furthest point reached by driving forwards [m]: shortcuts and reversing add nothing. */
  driven = 0;
  private position = 0;
  private leftAt = 0;
  private lastReset = NaN;

  constructor(readonly length: number) {}

  /** Distance left to close the loop [m]. */
  get left(): number {
    return this.length - this.driven;
  }

  /** Starts a run at `s`, as after choosing a chapter. */
  start(s: number): void {
    this.s = this.position = this.driven = this.leftAt = wrapLoop(s, this.length);
    this.lastReset = NaN;
  }

  /** `s` is NaN away from the trail; `onTrail` says the car is upright on it. */
  update(s: number, onTrail: boolean): void {
    if (Number.isNaN(s)) return;
    const gain = loopDelta(this.s, s, this.length);
    this.s = s;
    if (Math.abs(gain) <= MAX_GAIN) {
      this.position += gain;
      if (this.position > this.driven) this.driven = this.position;
      if (this.driven >= this.length) {
        this.driven -= this.length;
        this.position -= this.length;
      }
    }
    if (onTrail) this.leftAt = s;
  }

  /** Distance to aim a reset at: just behind where the car left the trail, further back if it keeps failing there. */
  resetTarget(): number {
    const again = loopDelta(this.lastReset, this.leftAt, this.length) < REPEAT_WITHIN;
    return wrapLoop(again ? this.lastReset - REPEAT_BACK : this.leftAt - RESET_BACK, this.length);
  }

  /** The car was put back at `s`; what had been driven stays. */
  placed(s: number): void {
    const gain = loopDelta(this.s, s, this.length);
    if (gain < 0) this.position += gain;
    this.s = this.leftAt = this.lastReset = s;
  }
}

/** A place on the trail: distance along and offset to the left [m]. */
export interface Spot { s: number; o: number }

/**
 * First good place from `target`, searching forwards (1) or backwards (-1).
 * `judge` returns 0 for a good place and more the worse it is; if none is
 * good, the least bad one wins.
 */
export function safeSpot(target: number, direction: 1 | -1, length: number, judge: (s: number, o: number) => number, out: Spot): Spot {
  let best = Infinity;
  for (let k = 0; k < SEARCH_STEPS && best > 0; k++) {
    const s = wrapLoop(target + direction * k * SEARCH_STEP, length);
    for (let i = 0; i < SIDES.length && best > 0; i++) {
      const bad = judge(s, SIDES[i]);
      if (bad >= best) continue;
      best = bad;
      out.s = s;
      out.o = SIDES[i];
    }
  }
  return out;
}
