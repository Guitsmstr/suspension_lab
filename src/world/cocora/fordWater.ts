import * as THREE from 'three';
import type { TrailWheelSample } from '../../vehicle/vehicle';
import { PATCHES, WATER_Y, corridorHeight, routePoint, streamZ } from './route';
import { waterMaterial } from './water';

const STEP = 1 / 60;
/** Ripple speed [m/s]: √(g·h) for the ford's ≈ 0.2 m of water. */
const WAVE_SPEED = 1.35;
const WHEEL_REACH = 0.30;
/** Current over the ford [m/s]. */
export const FORD_SPEED = 0.75;

/**
 * The ford surface: a small wave simulation on a vertex grid (wheels push
 * water, waves reflect at the banks) shaded as real water. Visual only: the
 * physics reads the still level `WATER_Y`.
 */
export class FordWater {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private time = 0;
  private readonly nx: number;
  private readonly nz: number;
  private readonly dx: number;
  private readonly dz: number;
  private readonly x0: number;
  private readonly z0: number;
  private readonly depth: Float32Array;
  private readonly height: Float32Array;
  private readonly speed: Float32Array;
  private readonly foam: Float32Array;
  private readonly lastX = new Float32Array(4).fill(NaN);
  private readonly lastZ = new Float32Array(4);
  private carry = 0;
  private calm = true;

  constructor(reduced: boolean) {
    const patch = PATCHES[2];
    const a = routePoint(patch.start, 0, { x: 0, z: 0, yaw: 0, halfWidth: 0 });
    const width = patch.halfWidth * 2, length = patch.end - patch.start;
    const nx = this.nx = reduced ? 25 : 49, nz = this.nz = reduced ? 47 : 93;
    this.dx = width / (nx - 1);
    this.dz = length / (nz - 1);
    this.x0 = a.x - patch.halfWidth;
    this.z0 = a.z;
    const n = nx * nz;
    this.depth = new Float32Array(n);
    this.height = new Float32Array(n);
    this.speed = new Float32Array(n);
    this.foam = new Float32Array(n);
    const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), water = new Float32Array(n * 4), flow = new Float32Array(n * 4);
    for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) {
      // The ford lies on a straight +Z span: s follows z, the offset follows x.
      const s = patch.start + j * this.dz;
      this.depth[k] = WATER_Y - corridorHeight(s, i * this.dx - patch.halfWidth);
      position.set([this.x0 + i * this.dx, WATER_Y, this.z0 + j * this.dz], k * 3);
      normal[k * 3 + 1] = 1;
      water.set([this.depth[k], 0, FORD_SPEED, 0], k * 4);
      const x = position[k * 3];
      flow.set([x, this.z0 + j * this.dz - streamZ(x), 1, 0], k * 4);
    }
    const index = new Uint16Array((nx - 1) * (nz - 1) * 6);
    for (let j = 0, t = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const v = j * nx + i;
      index[t++] = v; index[t++] = v + nx; index[t++] = v + 1;
      index[t++] = v + 1; index[t++] = v + nx; index[t++] = v + nx + 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('water', new THREE.BufferAttribute(water, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('flow', new THREE.BufferAttribute(flow, 4));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.computeBoundingSphere();
    this.mesh = new THREE.Mesh(geo, waterMaterial());
    this.mesh.name = 'cocora-ford-water';
    this.mesh.renderOrder = 1;
    this.mesh.receiveShadow = true;
  }

  animate(dt: number, wheels: readonly Readonly<TrailWheelSample>[] = []): void {
    this.time += dt;
    this.carry = Math.min(this.carry + dt, 4 * STEP);
    let moved = false;
    while (this.carry >= STEP) {
      this.carry -= STEP;
      for (let i = 0; i < wheels.length; i++) this.disturb(i, wheels[i]);
      if (!this.calm) this.ripple();
      moved = true;
    }
    if (moved && !this.calm) this.upload();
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
    const ux = dist > 0 ? mx / dist : 0, uz = dist > 0 ? mz / dist : 0;
    const ci = Math.round((w.x - this.x0) / this.dx), cj = Math.round((w.z - this.z0) / this.dz);
    const ri = Math.ceil(WHEEL_REACH / this.dx), rj = Math.ceil(WHEEL_REACH / this.dz);
    for (let j = Math.max(1, cj - rj); j <= Math.min(this.nz - 2, cj + rj); j++) {
      for (let k = Math.max(1, ci - ri); k <= Math.min(this.nx - 2, ci + ri); k++) {
        const ox = this.x0 + k * this.dx - w.x, oz = this.z0 + j * this.dz - w.z;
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
    level /= wet;
    for (let c = 0; c < height.length; c++) {
      const limit = Math.min(0.07, Math.max(0, depth[c]) * 0.7);
      const h = (height[c] - level + speed[c] * STEP) * 0.998;
      height[c] = h > limit ? limit : h < -limit ? -limit : h;
      foam[c] *= 0.982;
      energy = Math.max(energy, Math.abs(height[c]), foam[c] * 0.02);
    }
    if (energy < 2e-4) {
      height.fill(0);
      speed.fill(0);
      foam.fill(0);
      this.calm = true;
      this.upload();
    }
  }

  private upload(): void {
    const { nx, nz, height, foam, depth } = this;
    const { position, normal, water } = this.mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const p = position.array, n = normal.array, f = water.array;
    for (let j = 0, c = 0; j < nz; j++) for (let i = 0; i < nx; i++, c++) {
      const h = height[c];
      p[c * 3 + 1] = WATER_Y + h;
      const sx = i > 0 && i < nx - 1 ? (height[c + 1] - height[c - 1]) / (2 * this.dx) : 0;
      const sz = j > 0 && j < nz - 1 ? (height[c + nx] - height[c - nx]) / (2 * this.dz) : 0;
      const inv = 1 / Math.sqrt(sx * sx + sz * sz + 1);
      n[c * 3] = -sx * inv;
      n[c * 3 + 1] = inv;
      n[c * 3 + 2] = -sz * inv;
      f[c * 4] = depth[c] + h;
      f[c * 4 + 1] = foam[c];
    }
    position.needsUpdate = normal.needsUpdate = water.needsUpdate = true;
  }

  get phase(): number {
    return this.time;
  }
}
