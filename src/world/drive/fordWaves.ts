import * as THREE from 'three';
import type { TrailWheelSample } from '../../vehicle/vehicle';
import type { Wakes } from '../cocora/water';
import { WaveGrid } from '../cocora/waveGrid';
import { DRIVE_LENGTH, drivePoint, fords } from './route';
import type { DriveTerrain } from './terrain';
import { currentAt, waterAt } from './water';

/** Water around the crossing that wheels can stir: across the trail and along it [m]. */
const WIDTH = 7, LENGTH = 26;
const CELL = 0.14;
/** The next ford is measured from this far on, some rows per frame [m]. */
const NEAR = 150, ROWS = 4;
/** Steepest slope that the picture holds. */
const STEEPEST = 0.6;

const at = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 }, flow = { x: 0, z: 0 };

/** Waves and foam that the wheels raise at the ford nearest to the car, as a picture that the water of the streams reads. */
export class FordWaves {
  readonly wakes: Wakes;
  private readonly grid: WaveGrid;
  private readonly picture: THREE.DataTexture;
  private ford = -1;
  /** Rows measured so far. */
  private row = 0;

  constructor(private readonly terrain: DriveTerrain) {
    const nx = Math.round(WIDTH / CELL) + 1, nz = Math.round(LENGTH / CELL) + 1;
    this.grid = new WaveGrid(nx, nz, CELL, CELL);
    this.picture = new THREE.DataTexture(new Uint8Array(nx * nz * 4), nx, nz);
    this.picture.magFilter = this.picture.minFilter = THREE.LinearFilter;
    this.wakes = {
      wakeMap: { value: this.picture }, wakeFrame: { value: new THREE.Vector4(0, 0, 1, 0) },
      wakeSize: { value: new THREE.Vector4(1 / (nx * CELL), 1 / (nz * CELL), 0.5 / nx, 0.5 / nz) }, wakeSteep: { value: STEEPEST },
    };
    this.paint();
  }

  /** Turns to the ford nearest to metre `s` of the lap; `whole` measures it at once. */
  follow(s: number, whole = false): void {
    let next = -1, least = NEAR;
    for (let i = 0; i < fords.length; i++) {
      const d = Math.abs(fords[i].s - s), gap = Math.min(d, DRIVE_LENGTH - d);
      if (gap < least) { least = gap; next = i; }
    }
    if (next >= 0 && next !== this.ford) this.place(next);
    if (this.ford < 0) return;
    const { nx, nz, dx, dz, depth } = this.grid, frame = this.wakes.wakeFrame.value;
    for (let n = whole ? nz : ROWS; n > 0 && this.row < nz; n--, this.row++) for (let i = 0; i < nx; i++) {
      const o = i * dx, along = this.row * dz, x = frame.x + o * frame.z + along * frame.w, z = frame.y - o * frame.w + along * frame.z;
      depth[this.row * nx + i] = Math.max(0, waterAt(x, z) - this.terrain.heightAt(x, z));
    }
  }

  private place(ford: number): void {
    this.ford = ford;
    this.row = 0;
    drivePoint(fords[ford].s, 0, at);
    const cos = Math.cos(at.yaw), sin = Math.sin(at.yaw), { grid } = this, across = (grid.nx - 1) * grid.dx / 2, along = (grid.nz - 1) * grid.dz / 2;
    const x = at.x - across * cos - along * sin, z = at.z + across * sin - along * cos;
    currentAt(at.x, at.z, flow);
    grid.depth.fill(0);
    grid.place(x, z, at.yaw, flow.x * cos - flow.z * sin, flow.x * sin + flow.z * cos);
    this.wakes.wakeFrame.value.set(x, z, cos, sin);
    this.paint();
  }

  animate(dt: number, wheels: readonly Readonly<TrailWheelSample>[]): void {
    if (this.ford >= 0 && this.grid.animate(dt, wheels)) this.paint();
  }

  /** Slopes, foam and height, each around the middle of its byte. */
  private paint(): void {
    const { nx, nz, dx, dz, height, foam } = this.grid, out = this.picture.image.data as Uint8Array;
    for (let j = 0, c = 0; j < nz; j++) for (let i = 0; i < nx; i++, c++) {
      const inner = i > 0 && j > 0 && i < nx - 1 && j < nz - 1;
      const sx = inner ? (height[c + 1] - height[c - 1]) / (2 * dx) : 0, sz = inner ? (height[c + nx] - height[c - nx]) / (2 * dz) : 0;
      out[c * 4] = 128 + 127 * Math.max(-1, Math.min(1, sx / STEEPEST));
      out[c * 4 + 1] = 128 + 127 * Math.max(-1, Math.min(1, sz / STEEPEST));
      out[c * 4 + 2] = inner ? 255 * foam[c] : 0;
      out[c * 4 + 3] = 128 + height[c] * 1270;
    }
    this.picture.needsUpdate = true;
  }

  dispose(): void {
    this.picture.dispose();
  }
}
