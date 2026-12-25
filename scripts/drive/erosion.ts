import { Grid } from './grid';

interface ErosionPlan {
  /** Cells whose height never changes: valley floors and the border. */
  readonly fixed: Uint8Array;
  /** Rock strength: multiplies how fast running water cuts. */
  readonly soft: Float64Array;
  readonly steps: number;
  /** Cut per step for a drainage area of 1 km². */
  readonly cut: number;
  /** Hillslope creep per pass, as a share of the Laplacian [0, 0.14], and passes per step: more creep, broader spurs. */
  readonly creep: number;
  readonly smooth: number;
  /** Steepest slope that holds. */
  readonly talus: number;
  /** Where uplift works [0, 1]. */
  readonly rise: Float64Array;
  /** Share of the lost relief that uplift returns per step, at the scale of whole hills. */
  readonly uplift: number;
}

const DI = [1, 1, 0, -1, -1, -1, 0, 1], DJ = [0, 1, 1, 1, 0, -1, -1, -1];

/**
 * Stream-power erosion (implicit, after Braun and Willett) with creep and
 * talus. Water cuts in proportion to the area it drains, so spurs and
 * ravines grow as branching trees; uplift keeps the authored hills in place.
 */
export function erode(g: Grid, plan: ErosionPlan): void {
  const { n, cell, data: h } = g, size = n * n, broad = new Grid(n, cell, Float64Array.from(h)).blur(260).data;
  const flow = new Flow(n);
  for (let step = 0; step < plan.steps; step++) {
    flow.route(h, cell * cell);
    for (let q = 0; q < size; q++) {
      const k = flow.order[q];
      if (plan.fixed[k]) continue;
      const f = plan.cut * plan.soft[k] * Math.sqrt(flow.area[k] / 1e6) * 1000 / cell;
      let sum = h[k], weight = 1, lowest = Infinity;
      for (let d = 0; d < 8; d++) {
        const share = flow.share[k * 8 + d];
        if (share === 0) continue;
        const to = h[k + DJ[d] * n + DI[d]], c = f * share * (d & 1 ? Math.SQRT1_2 : 1);
        sum += c * to; weight += c; lowest = Math.min(lowest, to);
      }
      // Never below every way out: water runs downhill after each step.
      h[k] = Math.max(sum / weight, Math.min(h[k], lowest + 1e-4 * cell));
    }
    for (let i = 0; i < plan.smooth; i++) creep(h, n, cell, plan);
    if (step % 4 === 3) {
      const now = g.blur(260).data;
      for (let k = 0; k < size; k++) if (!plan.fixed[k]) h[k] += Math.max(0, broad[k] - now[k]) * Math.min(1, plan.uplift * 4) * plan.rise[k];
    }
  }
}

function creep(h: Float64Array, n: number, cell: number, plan: ErosionPlan): void {
  const old = Float64Array.from(h), most = plan.talus * cell;
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const k = j * n + i;
    if (plan.fixed[k]) continue;
    // Nine-point Laplacian: creep rounds a spur alike in every direction.
    let d = plan.creep * ((2 * (old[k - 1] + old[k + 1] + old[k - n] + old[k + n]) + old[k - n - 1] + old[k - n + 1] + old[k + n - 1] + old[k + n + 1]) / 3 - 4 * old[k]);
    for (let q = 0; q < 8; q += 2) {
      const drop = old[k] - old[k + DJ[q] * n + DI[q]];
      if (drop > most) d -= (drop - most) * 0.10;
      else if (drop < -most) d -= (drop + most) * 0.10;
    }
    h[k] += d;
  }
}

/** Drainage: every cell shares its water among all lower neighbours, over lips where it must, so ravines take any direction. */
export class Flow {
  readonly order: Int32Array;
  readonly area: Float64Array;
  /** Share of a cell's water that leaves towards each of its eight neighbours. */
  readonly share: Float32Array;
  private readonly filled: Float64Array;
  private readonly heap: Heap;

  constructor(private readonly n: number) {
    this.order = new Int32Array(n * n);
    this.area = new Float64Array(n * n);
    this.share = new Float32Array(n * n * 8);
    this.filled = new Float64Array(n * n);
    this.heap = new Heap(n * n);
  }

  route(h: Float64Array, own: number): void {
    this.flood(h);
    const { n, order, filled, share, area } = this;
    area.fill(own);
    for (let q = order.length - 1; q >= 0; q--) {
      const k = order[q], i = k % n, j = (k - i) / n;
      let total = 0;
      for (let d = 0; d < 8; d++) {
        const a = i + DI[d], b = j + DJ[d], drop = a < 0 || b < 0 || a >= n || b >= n ? 0 : (filled[k] - filled[b * n + a]) * (d & 1 ? Math.SQRT1_2 : 1);
        const w = drop > 0 ? drop * Math.sqrt(drop) * (d & 1 ? 0.7 : 1) : 0;
        share[k * 8 + d] = w; total += w;
      }
      if (total === 0) continue;
      for (let d = 0; d < 8; d++) {
        if (share[k * 8 + d] === 0) continue;
        share[k * 8 + d] /= total;
        area[k + DJ[d] * n + DI[d]] += area[k] * share[k * 8 + d];
      }
    }
  }

  /** Follows the main water down from cell `k` until `stop` or the border. */
  trace(k: number, stop: (k: number) => boolean): number[] {
    const path = [k], { n, share } = this;
    while (!stop(k)) {
      let best = 0, to = -1;
      for (let d = 0; d < 8; d++) if (share[k * 8 + d] > best) { best = share[k * 8 + d]; to = k + DJ[d] * n + DI[d]; }
      if (to < 0) break;
      k = to;
      path.push(k);
    }
    return path;
  }

  /** Priority flood from the border inwards; `order` runs from low to high water. */
  private flood(h: Float64Array): void {
    const { n, order, filled, heap } = this, done = new Uint8Array(n * n);
    heap.clear();
    for (let i = 0; i < n; i++) for (const k of [i, (n - 1) * n + i, i * n, i * n + n - 1]) {
      if (done[k]) continue;
      done[k] = 1; filled[k] = h[k];
      heap.push(k, h[k]);
    }
    for (let q = 0; heap.size > 0; q++) {
      const k = heap.pop(), i = k % n, j = (k - i) / n;
      order[q] = k;
      for (let d = 0; d < 8; d++) {
        const a = i + DI[d], b = j + DJ[d], m = b * n + a;
        if (a < 0 || b < 0 || a >= n || b >= n || done[m]) continue;
        done[m] = 1;
        filled[m] = Math.max(h[m], filled[k] + 1e-3);
        heap.push(m, filled[m]);
      }
    }
  }
}

/** Binary min-heap over cell ids; ties break by id, so every machine drains alike. */
class Heap {
  size = 0;
  private readonly id: Int32Array;
  private readonly key: Float64Array;

  constructor(capacity: number) { this.id = new Int32Array(capacity + 1); this.key = new Float64Array(capacity + 1); }

  clear(): void { this.size = 0; }

  private less(a: number, b: number): boolean { return this.key[a] < this.key[b] || (this.key[a] === this.key[b] && this.id[a] < this.id[b]); }

  private swap(a: number, b: number): void {
    const i = this.id[a], k = this.key[a];
    this.id[a] = this.id[b]; this.key[a] = this.key[b]; this.id[b] = i; this.key[b] = k;
  }

  push(id: number, key: number): void {
    let q = ++this.size;
    this.id[q] = id; this.key[q] = key;
    for (; q > 1 && this.less(q, q >> 1); q >>= 1) this.swap(q, q >> 1);
  }

  pop(): number {
    const top = this.id[1];
    this.swap(1, this.size--);
    for (let q = 1; ;) {
      let m = q;
      if (2 * q <= this.size && this.less(2 * q, m)) m = 2 * q;
      if (2 * q + 1 <= this.size && this.less(2 * q + 1, m)) m = 2 * q + 1;
      if (m === q) return top;
      this.swap(q, m); q = m;
    }
  }
}
