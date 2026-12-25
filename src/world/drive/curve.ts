/**
 * Smooth curves on the ground plane: the trail and the streams. Each is a
 * uniform cubic B-spline (C2), so distance along, offset and heading change
 * without steps. A grid finds the near knots in constant time.
 */

/** Uniform cubic B-spline weights for `t` in [0, 1); shared scratch, read at once. */
const W = new Float64Array(4);
function weigh(t: number): void {
  const r = 1 - t, t2 = t * t, t3 = t2 * t;
  W[0] = r * r * r / 6;
  W[1] = (3 * t3 - 6 * t2 + 4) / 6;
  W[2] = (3 * (t + t2 - t3) + 1) / 6;
  W[3] = t3 / 6;
}

export interface CurveHit {
  /** Curve number, or -1 when none is within reach. */
  curve: number;
  /** Distance along the curve [m]. */
  s: number;
  /** Signed offset [m]; positive is left of the direction of travel. */
  o: number;
  distance: number;
  /** Unit direction of travel. */
  tx: number;
  tz: number;
}

export const newHit = (): CurveHit => ({ curve: -1, s: 0, o: 0, distance: Infinity, tx: 0, tz: 1 });

export class Curve {
  readonly length: number;

  constructor(readonly x: Float64Array, readonly z: Float64Array, /** Distance between knots [m]. */ readonly step: number, readonly closed: boolean) {
    this.length = step * (closed ? x.length : x.length - 1);
  }

  /** Index of a knot, wrapped on loops and held at the ends elsewhere. */
  knot(i: number): number {
    const n = this.x.length;
    return this.closed ? (i % n + n) % n : i < 0 ? 0 : i >= n ? n - 1 : i;
  }

  /** Value at `s` of any quantity given per knot. */
  value(of: Float64Array, s: number): number {
    const u = s / this.step, i = Math.floor(u);
    weigh(u - i);
    return W[0] * of[this.knot(i - 1)] + W[1] * of[this.knot(i)] + W[2] * of[this.knot(i + 1)] + W[3] * of[this.knot(i + 2)];
  }

  /** Change of that quantity per metre. */
  rate(of: Float64Array, s: number): number {
    const u = s / this.step, i = Math.floor(u), t = u - i, r = 1 - t;
    const a = of[this.knot(i - 1)], b = of[this.knot(i)], c = of[this.knot(i + 1)], d = of[this.knot(i + 2)];
    return (r * r * (b - a) + (1 + 2 * t - 2 * t * t) * (c - b) + t * t * (d - c)) / (2 * this.step);
  }

  /** Newton steps from the knot nearest to (px, pz) to the foot of the perpendicular. */
  refine(px: number, pz: number, near: number, out: CurveHit): void {
    const { x, z, step } = this, last = this.closed ? Infinity : x.length - 1;
    let u = near, ex: number, ez: number, vx: number, vz: number;
    for (let pass = 0; ; pass++) {
      const i = Math.floor(u), t = u - i, r = 1 - t, a = this.knot(i - 1), b = this.knot(i), c = this.knot(i + 1), d = this.knot(i + 2);
      weigh(t);
      ex = W[0] * x[a] + W[1] * x[b] + W[2] * x[c] + W[3] * x[d] - px;
      ez = W[0] * z[a] + W[1] * z[b] + W[2] * z[c] + W[3] * z[d] - pz;
      const p = r * r / 2, q = (1 + 2 * t - 2 * t * t) / 2, w = t * t / 2;
      vx = p * (x[b] - x[a]) + q * (x[c] - x[b]) + w * (x[d] - x[c]);
      vz = p * (z[b] - z[a]) + q * (z[c] - z[b]) + w * (z[d] - z[c]);
      if (pass === 4) break;
      const speed = vx * vx + vz * vz;
      const bend = ex * (r * (x[a] - 2 * x[b] + x[c]) + t * (x[b] - 2 * x[c] + x[d])) + ez * (r * (z[a] - 2 * z[b] + z[c]) + t * (z[b] - 2 * z[c] + z[d]));
      const move = (ex * vx + ez * vz) / Math.max(speed + bend, speed * 0.2);
      u -= move > 0.7 ? 0.7 : move < -0.7 ? -0.7 : move;
      if (u < 0 && !this.closed) u = 0;
      if (u > last) u = last;
    }
    const l = Math.sqrt(vx * vx + vz * vz) || 1;
    out.tx = vx / l;
    out.tz = vz / l;
    out.distance = Math.sqrt(ex * ex + ez * ez);
    out.o = ez * out.tx - ex * out.tz;
    const s = u * step;
    out.s = this.closed ? (s < 0 ? s + this.length : s >= this.length ? s - this.length : s) : s;
  }

  /** Position at `s`, `o` metres to the left, with its heading. */
  point(s: number, o: number, out: { x: number; z: number; yaw: number }): void {
    const { x, z } = this, u = s / this.step, i = Math.floor(u), t = u - i, r = 1 - t;
    const a = this.knot(i - 1), b = this.knot(i), c = this.knot(i + 1), d = this.knot(i + 2);
    const p = r * r, q = 1 + 2 * t - 2 * t * t, w = t * t;
    const vx = p * (x[b] - x[a]) + q * (x[c] - x[b]) + w * (x[d] - x[c]), vz = p * (z[b] - z[a]) + q * (z[c] - z[b]) + w * (z[d] - z[c]);
    const l = Math.sqrt(vx * vx + vz * vz) || 1;
    weigh(t);
    out.x = W[0] * x[a] + W[1] * x[b] + W[2] * x[c] + W[3] * x[d] + o * vz / l;
    out.z = W[0] * z[a] + W[1] * z[b] + W[2] * z[c] + W[3] * z[d] - o * vx / l;
    out.yaw = Math.atan2(vx, vz);
  }
}

/** Which knots pass near each square of ground. */
export class CurveIndex {
  private readonly first: Int32Array;
  private readonly knots: Int32Array;
  private readonly curveOf: Int32Array;
  private readonly base: number[] = [];
  private readonly px: Float64Array;
  private readonly pz: Float64Array;
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  /** Most knots any query looks at. */
  readonly most: number;

  constructor(readonly curves: readonly Curve[], readonly reach: number, private readonly cell: number) {
    const total = curves.reduce((n, c) => n + c.x.length, 0), at = { x: 0, z: 0, yaw: 0 };
    this.px = new Float64Array(total);
    this.pz = new Float64Array(total);
    this.curveOf = new Int32Array(total);
    let k = 0, x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, step = 0;
    curves.forEach((c, id) => {
      this.base.push(k);
      step = Math.max(step, c.step);
      for (let i = 0; i < c.x.length; i++, k++) {
        c.point(i * c.step, 0, at);
        this.px[k] = at.x; this.pz[k] = at.z; this.curveOf[k] = id;
        x0 = Math.min(x0, at.x); x1 = Math.max(x1, at.x); z0 = Math.min(z0, at.z); z1 = Math.max(z1, at.z);
      }
    });
    // A foot of the perpendicular lies at most half a step from its nearest knot.
    const pad = reach + step * 0.6;
    this.x0 = x0 - pad; this.z0 = z0 - pad;
    this.nx = Math.ceil((x1 + pad - this.x0) / cell) + 1;
    this.nz = Math.ceil((z1 + pad - this.z0) / cell) + 1;
    const counts = new Int32Array(this.nx * this.nz + 1);
    const visit = (use: (square: number, knot: number) => void): void => {
      for (let q = 0; q < total; q++) {
        const u = this.px[q] - this.x0, v = this.pz[q] - this.z0;
        for (let j = Math.max(0, Math.floor((v - pad) / cell)); j <= Math.min(this.nz - 1, Math.floor((v + pad) / cell)); j++) {
          for (let i = Math.max(0, Math.floor((u - pad) / cell)); i <= Math.min(this.nx - 1, Math.floor((u + pad) / cell)); i++) {
            const dx = Math.max(i * cell - u, 0, u - (i + 1) * cell), dz = Math.max(j * cell - v, 0, v - (j + 1) * cell);
            if (dx * dx + dz * dz <= pad * pad) use(j * this.nx + i, q);
          }
        }
      }
    };
    visit((square) => { counts[square + 1]++; });
    let most = 0;
    for (let i = 1; i < counts.length; i++) { most = Math.max(most, counts[i]); counts[i] += counts[i - 1]; }
    this.most = most;
    this.first = counts;
    this.knots = new Int32Array(counts[counts.length - 1]);
    const fill = counts.slice();
    visit((square, knot) => { this.knots[fill[square]++] = knot; });
  }

  /** Nearest curve within reach of (x, z); `curve` is -1 when there is none. */
  nearest(x: number, z: number, out: CurveHit): void {
    out.curve = -1;
    out.distance = Infinity;
    const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((z - this.z0) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return;
    const square = j * this.nx + i, end = this.first[square + 1];
    let best = Infinity, knot = -1;
    for (let q = this.first[square]; q < end; q++) {
      const k = this.knots[q], dx = this.px[k] - x, dz = this.pz[k] - z, d = dx * dx + dz * dz;
      if (d < best) { best = d; knot = k; }
    }
    if (knot < 0) return;
    const id = this.curveOf[knot];
    this.curves[id].refine(x, z, knot - this.base[id], out);
    if (out.distance <= this.reach) out.curve = id;
    else out.distance = Infinity;
  }
}
