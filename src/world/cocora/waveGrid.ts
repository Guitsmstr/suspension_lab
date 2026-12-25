import type { TrailWheelSample } from '../../vehicle/vehicle';

const STEP = 1 / 60;
/** Ripple speed [m/s]: √(g·h) for the ≈ 0.2 m of water in a ford. */
const WAVE_SPEED = 1.35;
const WHEEL_REACH = 0.30;
/** Foam that is left after a step, in slack water and where a current feeds it. */
const FADE = 0.982, DRIFTING = 0.989;

/**
 * A small wave simulation on a grid of water: wheels push it, waves reflect at
 * the banks, and churned foam drifts with the current. Visual only: the physics
 * reads the still level.
 */
export class WaveGrid {
  readonly depth: Float32Array;
  readonly height: Float32Array;
  readonly foam: Float32Array;
  private readonly speed: Float32Array;
  private readonly lastX = new Float32Array(4).fill(NaN);
  private readonly lastZ = new Float32Array(4);
  private x0 = 0;
  private z0 = 0;
  private cos = 1;
  private sin = 0;
  /** Current in cells per step. */
  private driftX = 0;
  private driftZ = 0;
  private drifted: Float32Array | null = null;
  private carry = 0;
  private calm = true;

  constructor(readonly nx: number, readonly nz: number, readonly dx: number, readonly dz: number) {
    const n = nx * nz;
    this.depth = new Float32Array(n);
    this.height = new Float32Array(n);
    this.speed = new Float32Array(n);
    this.foam = new Float32Array(n);
  }

  /** Puts the first cell at (x, z) and the rows along `yaw`; `flowX`, `flowZ` is the current on the grid's own axes [m/s]. */
  place(x: number, z: number, yaw = 0, flowX = 0, flowZ = 0): void {
    this.x0 = x;
    this.z0 = z;
    this.cos = Math.cos(yaw);
    this.sin = Math.sin(yaw);
    this.driftX = flowX * STEP / this.dx;
    this.driftZ = flowZ * STEP / this.dz;
    if (flowX !== 0 || flowZ !== 0) this.drifted ??= new Float32Array(this.foam.length);
    this.still();
  }

  /** Returns whether the water moved. */
  animate(dt: number, wheels: readonly Readonly<TrailWheelSample>[]): boolean {
    this.carry = Math.min(this.carry + dt, 4 * STEP);
    let moved = false;
    while (this.carry >= STEP) {
      this.carry -= STEP;
      for (let i = 0; i < wheels.length; i++) this.disturb(i, wheels[i]);
      if (this.calm) continue;
      this.ripple();
      moved = true;
      if (this.drifted && !this.calm) this.drift(this.drifted);
    }
    return moved;
  }

  private still(): void {
    this.height.fill(0);
    this.speed.fill(0);
    this.foam.fill(0);
    this.calm = true;
  }

  /** The current carries the foam: every cell takes what was a step upstream. */
  private drift(next: Float32Array): void {
    const { nx, nz, foam, depth, driftX, driftZ } = this, fx = Math.abs(driftX), fz = Math.abs(driftZ), sx = driftX > 0 ? -1 : 1, sz = (driftZ > 0 ? -1 : 1) * nx;
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const c = j * nx + i;
      next[c] = depth[c] > 0 ? foam[c] * (1 - fx - fz) + foam[c + sx] * fx + foam[c + sz] * fz : 0;
    }
    foam.set(next);
  }

  /** A rolling or spinning wheel piles water ahead of it and leaves a churned hollow behind. */
  private disturb(i: number, w: Readonly<TrailWheelSample>): void {
    if (w.immersion <= 0 || w.kind !== 'shallowWater') {
      this.lastX[i] = NaN;
      return;
    }
    const mx = w.x - this.lastX[i], mz = w.z - this.lastZ[i];
    this.lastX[i] = w.x;
    this.lastZ[i] = w.z;
    const dist = Math.hypot(mx, mz);
    if (!(dist < 1)) return; // first contact or teleport
    const v = Math.min(5, dist / STEP);
    const work = v + Math.min(4, w.slipSpeed) * 0.5;
    if (work < 0.05) return;
    this.calm = false;
    const { cos, sin } = this, px = w.x - this.x0, pz = w.z - this.z0, lx = px * cos - pz * sin, lz = px * sin + pz * cos;
    const ux = dist > 0 ? (mx * cos - mz * sin) / dist : 0, uz = dist > 0 ? (mx * sin + mz * cos) / dist : 0;
    const ci = Math.round(lx / this.dx), cj = Math.round(lz / this.dz);
    const ri = Math.ceil(WHEEL_REACH / this.dx), rj = Math.ceil(WHEEL_REACH / this.dz);
    for (let j = Math.max(1, cj - rj); j <= Math.min(this.nz - 2, cj + rj); j++) {
      for (let k = Math.max(1, ci - ri); k <= Math.min(this.nx - 2, ci + ri); k++) {
        const ox = k * this.dx - lx, oz = j * this.dz - lz;
        const r = Math.hypot(ox, oz) / WHEEL_REACH;
        if (r >= 1) continue;
        const fall = (1 - r * r) * (1 - r * r);
        const ahead = (ox * ux + oz * uz) / WHEEL_REACH;
        const c = j * this.nx + k;
        this.speed[c] += (ahead * 2.6 * v - 0.25 * work) * fall * STEP * 5;
        // A crawl only ripples; churn grows with the square of the work.
        this.foam[c] = Math.min(1, this.foam[c] + (0.4 + 0.8 * work) * work * fall * STEP * 1.5);
      }
    }
  }

  private ripple(): void {
    const { nx, nz, height, speed, depth, foam } = this;
    const kx = (WAVE_SPEED / this.dx) ** 2 * STEP, kz = (WAVE_SPEED / this.dz) ** 2 * STEP;
    let energy = 0, level = 0, wet = 0;
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const c = j * nx + i;
      if (depth[c] <= 0) continue;
      const h = height[c];
      level += h;
      wet++;
      // A dry neighbour mirrors the cell: the wave reflects at the bank.
      const l = depth[c - 1] > 0 ? height[c - 1] : h, r = depth[c + 1] > 0 ? height[c + 1] : h;
      const u = depth[c - nx] > 0 ? height[c - nx] : h, d = depth[c + nx] > 0 ? height[c + nx] : h;
      speed[c] = (speed[c] + (l + r - 2 * h) * kx + (u + d - 2 * h) * kz) * 0.982;
    }
    // Water is only pushed around: the ford keeps its volume.
    level /= Math.max(1, wet);
    const fade = this.drifted ? DRIFTING : FADE;
    for (let c = 0; c < height.length; c++) {
      const limit = Math.min(0.07, Math.max(0, depth[c]) * 0.7);
      const h = (height[c] - level + speed[c] * STEP) * 0.998;
      height[c] = h > limit ? limit : h < -limit ? -limit : h;
      foam[c] *= fade;
      energy = Math.max(energy, Math.abs(height[c]), foam[c] * 0.02);
    }
    if (energy < 2e-4) this.still();
  }
}
