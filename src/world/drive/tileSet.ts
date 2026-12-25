import { KEPT, LEVELS, OUTER, range, readyRange, tileDistance, tileSize } from './groundGrid';

const EMPTY = 0, PENDING = 1, READY = 2;
const SPREAD = 2 * Math.SQRT2;

/** Slot of a tile among those kept in memory. */
export function tileSlot(level: number, i: number, j: number): number {
  return level * KEPT * KEPT + ((j % KEPT + KEPT) % KEPT) * KEPT + (i % KEPT + KEPT) % KEPT;
}

/**
 * Which ground tiles are in memory, which one is needed next, and how far each
 * level may be drawn with what has arrived. A level is only shown where all of
 * it is ready, so late data costs detail for a moment and never leaves a hole.
 */
export class TileSet {
  /** Distance each level is drawn to now [m]; the last one has no end. */
  readonly reach = new Float64Array(LEVELS);
  /** Lowest and highest point of the tile in each slot. */
  readonly bands = new Float32Array(LEVELS * KEPT * KEPT * 2);
  private readonly keys = new Int32Array(LEVELS * KEPT * KEPT * 2);
  private readonly states = new Uint8Array(LEVELS * KEPT * KEPT);
  /** The tile found by the last `urgency` call. */
  readonly next = { level: 0, i: 0, j: 0 };

  constructor() {
    this.reach[LEVELS - 1] = Infinity;
  }

  private state(slot: number, i: number, j: number): number {
    return this.keys[slot * 2] === i && this.keys[slot * 2 + 1] === j ? this.states[slot] : EMPTY;
  }

  ready(level: number, i: number, j: number): boolean {
    return this.state(tileSlot(level, i, j), i, j) === READY;
  }

  /**
   * Finds the missing tile that is needed soonest around (x, z). Returns the
   * metres left until it should be drawn, below zero when it is late, or
   * Infinity when nothing is missing.
   */
  urgency(x: number, z: number): number {
    let best = Infinity;
    const top = LEVELS - 1, next = this.next;
    for (let j = -OUTER; j < OUTER; j++) for (let i = -OUTER; i < OUTER; i++) {
      if (this.state(tileSlot(top, i, j), i, j) !== EMPTY) continue;
      const u = tileDistance(top, i, j, x, z) - 1e6;
      if (u < best) { best = u; next.level = top; next.i = i; next.j = j; }
    }
    for (let level = top - 1; level >= 0; level--) {
      const size = tileSize(level + 1), far = readyRange(level), near = range(level);
      for (let q = Math.floor((z - far) / size); q <= Math.floor((z + far) / size); q++) for (let p = Math.floor((x - far) / size); p <= Math.floor((x + far) / size); p++) {
        const d = tileDistance(level + 1, p, q, x, z);
        // Coarse levels first where both are late: they are what the fine ones stand on.
        const u = d - near - (d < near ? tileSize(level) : 0);
        if (d >= far || u >= best) continue;
        for (let k = 0; k < 4; k++) {
          const i = p * 2 + (k & 1), j = q * 2 + (k >> 1);
          if (this.state(tileSlot(level, i, j), i, j) !== EMPTY) continue;
          best = u; next.level = level; next.i = i; next.j = j;
          break;
        }
      }
    }
    return best;
  }

  /** Books the slot of `next`. */
  claim(): void {
    const { level, i, j } = this.next, slot = tileSlot(level, i, j);
    this.keys[slot * 2] = i;
    this.keys[slot * 2 + 1] = j;
    this.states[slot] = PENDING;
  }

  /** Takes in a finished tile; returns its slot, or -1 when nobody waits for it any more. */
  accept(level: number, i: number, j: number, low: number, high: number): number {
    const slot = tileSlot(level, i, j);
    if (this.state(slot, i, j) !== PENDING) return -1;
    this.states[slot] = READY;
    this.bands[slot * 2] = low;
    this.bands[slot * 2 + 1] = high;
    return slot;
  }

  /** Updates how far each level is drawn; it draws back at once and grows over `dt` seconds. */
  settle(dt: number, x: number, z: number): void {
    for (let level = LEVELS - 2; level >= 0; level--) {
      const size = tileSize(level + 1), near = range(level);
      let far = Math.min(near, this.reach[level + 1] - SPREAD * tileSize(level));
      for (let q = Math.floor((z - near) / size); q <= Math.floor((z + near) / size); q++) for (let p = Math.floor((x - near) / size); p <= Math.floor((x + near) / size); p++) {
        const d = tileDistance(level + 1, p, q, x, z);
        if (d >= far) continue;
        for (let k = 0; k < 4; k++) if (!this.ready(level, p * 2 + (k & 1), q * 2 + (k >> 1))) { far = d; break; }
      }
      far = Math.max(0, far);
      this.reach[level] = far <= this.reach[level] ? far : Math.min(far, this.reach[level] + near * dt);
    }
  }

  /** Whether a tile is drawn as its four children. */
  split(level: number, i: number, j: number, x: number, z: number): boolean {
    return level > 0 && tileDistance(level, i, j, x, z) < this.reach[level - 1];
  }
}
