import * as THREE from 'three';
import type { TrailWheelSample } from '../../vehicle/vehicle';
import { PATCHES, WATER_Y, corridorHeight, routePoint, streamZ } from './route';
import { waterMaterial } from './water';
import { WaveGrid } from './waveGrid';

/** Current over the ford [m/s]. */
export const FORD_SPEED = 0.75;

/**
 * The ford surface: waves on a vertex grid, shaded as real water. Visual only:
 * the physics reads the still level `WATER_Y`.
 */
export class FordWater {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private time = 0;
  private readonly grid: WaveGrid;

  constructor(reduced: boolean) {
    const patch = PATCHES[2];
    const a = routePoint(patch.start, 0, { x: 0, z: 0, yaw: 0, halfWidth: 0 });
    const width = patch.halfWidth * 2, length = patch.end - patch.start;
    const nx = reduced ? 25 : 49, nz = reduced ? 47 : 93, dx = width / (nx - 1), dz = length / (nz - 1), x0 = a.x - patch.halfWidth, z0 = a.z;
    const { depth } = this.grid = new WaveGrid(nx, nz, dx, dz);
    this.grid.place(x0, z0);
    const n = nx * nz;
    const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), water = new Float32Array(n * 4), flow = new Float32Array(n * 4);
    for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) {
      // The ford lies on a straight +Z span: s follows z, the offset follows x.
      const s = patch.start + j * dz;
      depth[k] = WATER_Y - corridorHeight(s, i * dx - patch.halfWidth);
      position.set([x0 + i * dx, WATER_Y, z0 + j * dz], k * 3);
      normal[k * 3 + 1] = 1;
      water.set([depth[k], 0, FORD_SPEED, 0], k * 4);
      const x = position[k * 3];
      flow.set([x, z0 + j * dz - streamZ(x), 1, 0], k * 4);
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
    if (this.grid.animate(dt, wheels)) this.upload();
  }

  private upload(): void {
    const { nx, nz, dx, dz, height, foam, depth } = this.grid;
    const { position, normal, water } = this.mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const p = position.array, n = normal.array, f = water.array;
    for (let j = 0, c = 0; j < nz; j++) for (let i = 0; i < nx; i++, c++) {
      const h = height[c];
      p[c * 3 + 1] = WATER_Y + h;
      const sx = i > 0 && i < nx - 1 ? (height[c + 1] - height[c - 1]) / (2 * dx) : 0;
      const sz = j > 0 && j < nz - 1 ? (height[c + nx] - height[c - nx]) / (2 * dz) : 0;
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
