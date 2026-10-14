/**
 * Small-world surface spatial index (E3-S2).
 *
 * Uniform-grid index over the small-world road samples (see
 * `trackSurfaceSamples()`): every fixed physics substep needs up to five
 * surface answers (four wheels + car center) and the legacy path scans every
 * sample (~500) per answer, so per-substep cost grows with content. The grid
 * bounds each query to the candidates in its 3x3 cell block instead.
 *
 * Why 3x3 is complete: CELL (8 m) exceeds the largest sample radius
 * (R_MAX = 6.9 m), so any sample covering (x, z) has its center within 6.9 m
 * of the query — at most one cell away per axis, even at a cell edge
 * (the adjacent cell spans a full 8 m). Every candidate is therefore inside
 * the 3x3 block around the query cell.
 *
 * The query reduces to the smallest covering ARRAY index (never
 * first-found, never nearest-sample), so the winner is independent of cell
 * visit order and matches the legacy linear scan exactly, including
 * overlaps and exact ties.
 *
 * Allocation discipline (D6): the grid is built once on the cold path
 * (build-time allocation allowed); `queryFirstCover` returns a primitive
 * and performs only Map lookups, indexed loops and scalar arithmetic.
 * No three.js import at runtime (type-only `TrackSample`, erased at
 * compile); surface answers only, never heights.
 */
import type { TrackSample } from './track';

/** Grid cell size [m]: must stay above R_MAX (6.9 m) for 3x3 completeness. */
export const SURFACE_INDEX_CELL = 8;

/** Numeric cell key idiom (mirrors RingIndex): ix * 100000 + iz. */
function surfaceCellKey(ix: number, iz: number): number {
  return ix * 100000 + iz;
}

export class SmallSurfaceIndex {
  private readonly cells = new Map<number, number[]>();
  private readonly samples: TrackSample[];
  /**
   * Observability-only counter (E3-S2): incremented once per disc-overlap
   * test in the single shared helper below. Plain number store, zero
   * allocation, deterministic; never feeds physics. The enforcing smoke
   * test reads per-substep deltas off the shared production instance.
   */
  evals = 0;
  /**
   * Sibling observability counter (E3-S2): incremented once per
   * queryFirstCover call. Same store discipline as evals above. Lets the
   * enforcing smoke test assert the memo shape directly (at most 5 slot
   * queries per vehicle substep: 4 wheels + center), which the evaluation
   * budget alone cannot isolate — a wiring revert to 9 calls stays under
   * 240 evaluations while breaking R4.
   */
  queries = 0;
  /**
   * Duplicate guard (E3-S2): a wide disc is inserted into every cell it
   * touches, so one sample can sit in several cells of the same 3x3 block.
   * Retesting it per cell would waste evaluations without changing the
   * min-index winner (set and multiset minima coincide). Class-owned stamp
   * buffer (cold-path allocation, sized once over N): entry i holds the
   * mark of the last query that tested sample i. Zero per-query allocation.
   */
  private readonly seen: Uint32Array;
  private visitMark = 0;

  /**
   * Builds the grid over `samples` (cold path, once: callers pass the lazy
   * `trackSurfaceSamples()` singleton). Each sample is inserted into every
   * cell its disc touches, so the 3x3 query block provably holds all
   * candidates. The sample array itself never changes at runtime, so no
   * update/invalidation path is needed.
   */
  constructor(samples: TrackSample[]) {
    this.samples = samples;
    this.seen = new Uint32Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const x0 = Math.floor((s.x - s.r) / SURFACE_INDEX_CELL);
      const x1 = Math.floor((s.x + s.r) / SURFACE_INDEX_CELL);
      const z0 = Math.floor((s.z - s.r) / SURFACE_INDEX_CELL);
      const z1 = Math.floor((s.z + s.r) / SURFACE_INDEX_CELL);
      for (let iz = z0; iz <= z1; iz++) {
        for (let ix = x0; ix <= x1; ix++) {
          const key = surfaceCellKey(ix, iz);
          const list = this.cells.get(key);
          if (list) list.push(i);
          else this.cells.set(key, [i]);
        }
      }
    }
  }

  /**
   * Single shared disc-overlap test: one sample-distance evaluation.
   * Strict less-than matches the legacy linear scan exactly
   * (byte-identical edge). The counter increment below is a plain scalar
   * store: no allocation, no physics input.
   */
  private discCovers(sx: number, sz: number, r: number, x: number, z: number): boolean {
    this.evals++;
    const dx = x - sx;
    const dz = z - sz;
    return dx * dx + dz * dz < r * r;
  }

  /**
   * Array index of the covering sample with the smallest array position,
   * or -1 when no sample covers (x, z). Reducing to the minimum (instead of
   * returning the first covering candidate found) makes the winner
   * independent of 3x3 visit order and within-cell list order: exact legacy
   * first-match parity, including ties.
   */
  queryFirstCover(x: number, z: number): number {
    this.queries++;
    const cx = Math.floor(x / SURFACE_INDEX_CELL);
    const cz = Math.floor(z / SURFACE_INDEX_CELL);
    let mark = this.visitMark + 1;
    if (mark === 4294967295) {
      this.seen.fill(0);
      mark = 1;
    }
    this.visitMark = mark;
    let best = -1;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = this.cells.get(surfaceCellKey(cx + dx, cz + dz));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const i = list[k];
          if (this.seen[i] === mark) continue;
          this.seen[i] = mark;
          const s = this.samples[i];
          if (this.discCovers(s.x, s.z, s.r, x, z)) {
            if (best < 0 || i < best) best = i;
          }
        }
      }
    }
    return best;
  }
}

/**
 * Shared production index (E3-S2): built once on the cold path over the
 * caller-provided sample array. Production callers pass the lazy
 * trackSurfaceSamples singleton, so the index and the legacy reference loop
 * read the same array instance. Later calls ignore the argument (same
 * singleton instance) and return the built index with no allocation.
 */
let sharedInstance: SmallSurfaceIndex | null = null;

export function sharedSurfaceIndex(samples: TrackSample[]): SmallSurfaceIndex {
  if (sharedInstance === null) sharedInstance = new SmallSurfaceIndex(samples);
  return sharedInstance;
}
