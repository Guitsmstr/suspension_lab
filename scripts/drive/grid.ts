import { smooth, valueNoise } from '../../src/world/cocora/route';

/** Square height grid centred on the origin; rows run along z. */
export class Grid {
  readonly data: Float64Array;
  readonly origin: number;

  constructor(readonly n: number, readonly cell: number, data?: Float64Array) {
    this.data = data ?? new Float64Array(n * n);
    this.origin = -((n - 1) * cell) / 2;
  }

  at(i: number): number { return this.origin + i * this.cell; }

  static from(n: number, cell: number, f: (x: number, z: number) => number): Grid {
    const g = new Grid(n, cell);
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) g.data[k] = f(g.at(i), g.at(j));
    return g;
  }

  /** Bilinear value; positions outside take the edge. */
  sample(x: number, z: number): number {
    const n = this.n, u = Math.min(n - 1.001, Math.max(0, (x - this.origin) / this.cell)), v = Math.min(n - 1.001, Math.max(0, (z - this.origin) / this.cell));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * n + i, d = this.data;
    return (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + n] * (1 - a) + d[k + n + 1] * a) * b;
  }

  /** Catmull-Rom value, for refining without facets. */
  cubic(x: number, z: number): number {
    const n = this.n, u = Math.min(n - 2.001, Math.max(1, (x - this.origin) / this.cell)), v = Math.min(n - 2.001, Math.max(1, (z - this.origin) / this.cell));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, d = this.data;
    let out = 0;
    for (let q = -1; q <= 2; q++) for (let p = -1; p <= 2; p++) out += catmull(p - a) * catmull(q - b) * d[(j + q) * n + i + p];
    return out;
  }

  /** Repeated box blur, close to a Gaussian of `sigma` metres. */
  blur(sigma: number): Grid {
    const r = Math.max(1, Math.round((Math.sqrt(4 * (sigma / this.cell) ** 2 + 1) - 1) / 2)), n = this.n;
    let a = Float64Array.from(this.data), b = new Float64Array(n * n);
    for (let pass = 0; pass < 6; pass++) {
      // Each pass filters rows and transposes, so three pairs cover both axes.
      for (let j = 0; j < n; j++) {
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += a[j * n + Math.min(n - 1, Math.max(0, i))];
        for (let i = 0; i < n; i++) {
          b[i * n + j] = sum / (2 * r + 1);
          sum += a[j * n + Math.min(n - 1, i + r + 1)] - a[j * n + Math.max(0, i - r)];
        }
      }
      [a, b] = [b, a];
    }
    return new Grid(n, this.cell, a);
  }
}

function catmull(t: number): number {
  const a = Math.abs(t);
  return a < 1 ? 1 + a * a * (1.5 * a - 2.5) : a < 2 ? 2 + a * (-4 + a * (2.5 - 0.5 * a)) : 0;
}

/** Sum of value-noise octaves, about [-1, 1]; each octave is turned, which hides the lattice. */
export function fbm(x: number, z: number, wave: number, octaves: number, seed: number): number {
  let sum = 0, amp = 1, total = 0;
  for (let i = 0; i < octaves; i++, amp *= 0.5, wave *= 0.47) {
    [x, z] = [0.8 * x - 0.6 * z, 0.6 * x + 0.8 * z];
    sum += amp * (2 * valueNoise(x / wave + seed * 7.3 + i * 19, z / wave - seed * 3.1 + i * 7) - 1);
    total += amp;
  }
  return sum / total;
}

/** Natural cubic through knots at parameter = accumulated chord length, sampled every `step`. */
export function threadKnots(knots: readonly (readonly number[])[], step: number): number[][] {
  const t = [0];
  for (let i = 1; i < knots.length; i++) t.push(t[i - 1] + Math.hypot(knots[i][0] - knots[i - 1][0], knots[i][1] - knots[i - 1][1]));
  const out: number[][] = [];
  for (let i = 0; i + 1 < knots.length; i++) {
    const h = t[i + 1] - t[i], count = Math.max(1, Math.round(h / step));
    for (let k = i === 0 ? 0 : 1; k <= count; k++) {
      const u = k / count;
      out.push(knots[i].map((_, c) => {
        // Monotone Hermite slopes: elevation never overshoots its knots.
        const m0 = slope(knots, t, i, c), m1 = slope(knots, t, i + 1, c), u2 = u * u, u3 = u2 * u;
        return (2 * u3 - 3 * u2 + 1) * knots[i][c] + (u3 - 2 * u2 + u) * h * m0 + (3 * u2 - 2 * u3) * knots[i + 1][c] + (u3 - u2) * h * m1;
      }));
    }
  }
  return out;
}

function slope(k: readonly (readonly number[])[], t: readonly number[], i: number, c: number): number {
  const last = k.length - 1, before = i > 0 ? (k[i][c] - k[i - 1][c]) / (t[i] - t[i - 1]) : NaN, after = i < last ? (k[i + 1][c] - k[i][c]) / (t[i + 1] - t[i]) : NaN;
  if (i === 0) return after;
  if (i === last) return before;
  if (c < 2) return (before * (t[i + 1] - t[i]) + after * (t[i] - t[i - 1])) / (t[i + 1] - t[i - 1]);
  return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
}

export { smooth };
