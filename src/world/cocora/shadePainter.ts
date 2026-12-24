import { lattice } from './route';
import { SUN_WAY } from './weather';

/** Something that stands on the ground and darkens it. */
export interface Occluder { x: number; z: number; height: number; spread: number; kind: 'palm' | 'tree' | 'bush' | 'rock' }

/** The longest shadow of anything planted [m]. */
export const LONGEST_SHADOW = 75;
/** Spacing of the coarse grid of ridge shadows [m]. */
const RIDGE_STEP = 2.5;

/**
 * Still light on a square of ground: R is the sun that gets past trunks and
 * crowns, G the open sky, B the sun that clears the ridges. Squares painted
 * side by side from the same things meet without a seam.
 */
export class ShadePainter {
  private readonly light: Float32Array;

  /** `x0`, `z0` is the corner of the square; `ground` is the height the shadows fall on. */
  constructor(private readonly x0: number, private readonly z0: number, private readonly size: number, private readonly texels: number,
    private readonly ground: (x: number, z: number) => number) {
    this.light = new Float32Array(texels * texels * 4).fill(1);
  }

  /** Writes the result as bytes; crowded props never shut out the whole sky. */
  write(data: Uint8Array): void {
    for (let i = 0; i < data.length; i++) data[i] = 255 * (i % 4 === 1 ? 0.38 + 0.62 * this.light[i] : this.light[i]);
  }

  /** Soft shadow of the hills themselves, marched towards the sun on a coarse grid. */
  castRidges(): void {
    const { x0, z0, size, texels, ground, light } = this, M = Math.round(size / RIDGE_STEP), n = M + 1;
    const run = Math.hypot(SUN_WAY.x, SUN_WAY.z), rise = SUN_WAY.y / run, dx = SUN_WAY.x / run, dz = SUN_WAY.z / run;
    const coarse = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = x0 + i / M * size, z = z0 + j / M * size, y = ground(x, z);
      let open = 1;
      for (let d = 6; d < 260; d *= 1.16) open = Math.min(open, 0.5 + (y + d * rise - ground(x + dx * d, z + dz * d)) / (d * 0.10));
      coarse[j * n + i] = Math.max(0, open);
    }
    for (let j = 0; j < texels; j++) for (let i = 0; i < texels; i++) {
      const u = (i + 0.5) / texels * M, v = (j + 0.5) / texels * M, p = Math.floor(u), q = Math.floor(v), a = u - p, b = v - q, k = q * n + p;
      light[(j * texels + i) * 4 + 2] = (coarse[k] * (1 - a) + coarse[k + 1] * a) * (1 - b) + (coarse[k + n] * (1 - a) + coarse[k + n + 1] * a) * b;
    }
  }

  /** Darkens a soft disc in one channel. */
  private stamp(channel: number, x: number, z: number, radius: number, depth: number): void {
    const { texels, light } = this, s = texels / this.size, cx = (x - this.x0) * s, cz = (z - this.z0) * s, r = Math.max(1, radius * s);
    for (let j = Math.max(0, Math.ceil(cz - r)); j <= Math.min(texels - 1, cz + r); j++) {
      for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(texels - 1, cx + r); i++) {
        const t = 1 - ((i - cx) ** 2 + (j - cz) ** 2) / (r * r);
        if (t > 0) light[(j * texels + i) * 4 + channel] *= 1 - depth * t;
      }
    }
  }

  /** Lands the shadow of a point `up` metres above (x, z) and softens it with height. Down a gorge it fades out before the reach of its square's neighbours. */
  private drop(x: number, z: number, up: number, radius: number, depth: number): void {
    const y = this.ground(x, z) + up, kx = SUN_WAY.x / SUN_WAY.y, kz = SUN_WAY.z / SUN_WAY.y;
    let fall = up;
    for (let i = 0; i < 5; i++) fall += (y - this.ground(x - kx * fall, z - kz * fall) - fall) * 0.7;
    const faint = Math.min(1, (LONGEST_SHADOW - Math.hypot(kx, kz) * fall) / 15);
    if (faint > 0) this.stamp(0, x - kx * fall, z - kz * fall, radius + 0.012 * up, depth * faint);
  }

  /** Whether anything within `LONGEST_SHADOW` of the square can darken it. */
  reaches({ x, z }: Occluder): boolean {
    const { x0, z0, size } = this;
    return x > x0 - LONGEST_SHADOW && x < x0 + size + LONGEST_SHADOW && z > z0 - LONGEST_SHADOW && z < z0 + size + LONGEST_SHADOW;
  }

  cast({ x, z, height, spread, kind }: Occluder): void {
    const chance = (k: number) => lattice(Math.round(x * 100) + k * 7, Math.round(z * 100) - k * 13);
    if (kind === 'palm') {
      this.stamp(1, x, z, 1.5, 0.45);
      for (let up = 0; up < height; up += 0.16) this.drop(x, z, up, 0.24, 0.42);
      for (let f = 0; f < 13; f++) {
        const a = f * 0.483 + chance(1);
        for (let r = 0.3; r < 4; r += 0.42) this.drop(x + Math.cos(a) * r * spread, z + Math.sin(a) * r * spread, height + 0.6 - r * r * 0.14, 0.42, 0.5);
      }
    } else if (kind === 'tree') {
      this.stamp(1, x, z, spread * 1.7, 0.5);
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4, r = spread * (0.15 + 0.6 * chance(i));
        this.drop(x + Math.cos(a) * r, z + Math.sin(a) * r, height * (0.45 + 0.5 * chance(i + 20)), spread * 0.6, 0.5);
      }
    } else {
      this.stamp(1, x, z, spread * 1.5, kind === 'rock' ? 0.55 : 0.6);
      this.drop(x, z, height * 0.6, spread, 0.75);
    }
  }
}
