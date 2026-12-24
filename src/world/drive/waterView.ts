import * as THREE from 'three';
import { BEHIND, DIRECT } from '../../render/layers';
import { waterMaterial, type Wakes } from '../cocora/water';
import { buildPonds, COLUMNS, FAR_COLUMNS, REACH, reaches, RINGS, ROWS, SPOKES, WATER_WORDS, farRows } from './brook';
import type { JobOwner, JobPool } from './jobPool';
import type { Job } from './jobs';
import { buildSpray } from './spray';
import type { DriveTerrain } from './terrain';
import { ponds, streams } from './water';

/** Reaches drawn in full at once, and how far from the car they start and end to be [m]. */
const HELD = 30, NEAR = 170, FORGET = 215;
/** The ribbons take over between these distances [m]. */
const FADE = [105, 140] as const;
const VERTICES = (ROWS + 1) * (COLUMNS + 1);

/** Water all along the drive: full reaches around the car, light ribbons for the streams in the distance, and ponds. */
export class WaterView implements JobOwner {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshStandardMaterial;
  private readonly afar = waterMaterial({ part: 'far', from: FADE[0], to: FADE[1], banks: [0.16, 0.62] });
  private readonly buffer: THREE.InterleavedBuffer;
  /** Reach in each slot, or -1. */
  private readonly held = new Int32Array(HELD).fill(-1);
  private readonly middles = new Float32Array(reaches.length * 2);
  private next = 0;
  private nextFar = 0;

  constructor(terrain: DriveTerrain, wakes: Wakes) {
    this.material = waterMaterial({ part: 'near', from: FADE[0], to: FADE[1], banks: [0.16, 0.62], wakes });
    this.group.name = 'drive-water';
    const at = { x: 0, z: 0, yaw: 0 };
    reaches.forEach(({ stream, from }, i) => {
      streams[stream].curve.point(from + REACH / 2, 0, at);
      this.middles[i * 2] = at.x;
      this.middles[i * 2 + 1] = at.z;
    });
    this.buffer = new THREE.InterleavedBuffer(new Float32Array(HELD * VERTICES * WATER_WORDS), WATER_WORDS).setUsage(THREE.DynamicDrawUsage);
    // The mirrors make do with a quarter of the rows and half of the columns, and go without the ribbons and the spray.
    for (const [name, layer, rows, columns] of [['drive-streams', DIRECT, 1, 1], ['drive-streams-behind', BEHIND, 4, 2]] as const) {
      const index: number[] = [];
      for (let slot = 0; slot < HELD; slot++) grid(ROWS, COLUMNS, slot * VERTICES, index, rows, columns);
      this.add(name, this.buffer, index).layers.set(layer);
    }
    const spray = buildSpray();
    spray.layers.set(DIRECT);
    this.group.add(spray);
    const still = new Float32Array(ponds.length * (RINGS + 1) * (SPOKES + 1) * WATER_WORDS), rings: number[] = [];
    buildPonds(terrain, still);
    ponds.forEach((_, k) => grid(RINGS, SPOKES, k * (RINGS + 1) * (SPOKES + 1), rings));
    this.add('drive-ponds', new THREE.InterleavedBuffer(still, WATER_WORDS), rings, waterMaterial({ part: 'near', from: 900, to: 1400, banks: [0.02, 0.24] }));
  }

  private add(name: string, buffer: THREE.InterleavedBuffer, index: number[], material = this.material): THREE.Mesh {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
    // The shader makes its own normals but wants the attribute to exist.
    geo.setAttribute('normal', geo.getAttribute('position'));
    geo.setAttribute('flow', new THREE.InterleavedBufferAttribute(buffer, 4, 3));
    geo.setAttribute('water', new THREE.InterleavedBufferAttribute(buffer, 4, 7));
    geo.setIndex(index);
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  urgency(x: number, z: number): number {
    const { middles, held } = this;
    let best = NEAR;
    for (let i = 0; i < reaches.length; i++) {
      const dx = middles[i * 2] - x, dz = middles[i * 2 + 1] - z, d = Math.sqrt(dx * dx + dz * dz);
      if (d < best && !held.includes(i)) { best = d; this.next = i; }
    }
    if (best < NEAR) return best - 60;
    this.next = -1;
    return this.nextFar < streams.length ? 0 : Infinity;
  }

  fetch(pool: JobPool): void {
    if (this.next < 0) {
      pool.request('stream', this.nextFar++);
      return;
    }
    this.held[this.freeSlot()] = this.next;
    pool.request('reach', this.next);
  }

  /** An empty slot, or the one whose reach is furthest away. */
  private freeSlot(): number {
    const { held, middles, next } = this, x = middles[next * 2], z = middles[next * 2 + 1];
    let slot = 0, far = -1;
    for (let k = 0; k < HELD; k++) {
      if (held[k] < 0) return k;
      const d = Math.hypot(middles[held[k] * 2] - x, middles[held[k] * 2 + 1] - z);
      if (d > far) { far = d; slot = k; }
    }
    return slot;
  }

  finish({ kind, a, buffers }: Readonly<Job>): void {
    if (kind === 'stream') {
      const count = (farRows(a) + 1) * (FAR_COLUMNS + 1) * WATER_WORDS, index: number[] = [];
      grid(farRows(a), FAR_COLUMNS, 0, index);
      this.add(`drive-stream-${a}`, new THREE.InterleavedBuffer(new Float32Array(buffers[0].slice(0, count * 4)), WATER_WORDS), index, this.afar).layers.set(DIRECT);
      return;
    }
    const slot = this.held.indexOf(a);
    if (slot < 0) return;
    this.write(slot, new Float32Array(buffers[0]));
  }

  private write(slot: number, from: Float32Array | null): void {
    const size = VERTICES * WATER_WORDS, data = this.buffer.array as Float32Array;
    if (from) data.set(from, slot * size);
    else data.fill(0, slot * size, (slot + 1) * size);
    this.buffer.addUpdateRange(slot * size, size);
    this.buffer.needsUpdate = true;
  }

  /** Lets go of the reaches left behind. */
  update(x: number, z: number): void {
    for (let k = 0; k < HELD; k++) {
      const i = this.held[k];
      if (i < 0 || (this.middles[i * 2] - x) ** 2 + (this.middles[i * 2 + 1] - z) ** 2 < FORGET * FORGET) continue;
      this.held[k] = -1;
      this.write(k, null);
    }
  }

  dispose(): void {
    for (const { geometry, material } of this.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
      geometry.dispose();
      material.dispose();
    }
  }
}

/** Triangles of a grid of `rows` by `columns` cells whose rows follow each other, seen from above; or of every so many of them. */
function grid(rows: number, columns: number, first: number, index: number[], down = 1, across = 1): void {
  for (let j = 0; j < rows; j += down) for (let i = 0; i < columns; i += across) {
    const a = first + j * (columns + 1) + i, b = a + down * (columns + 1);
    index.push(a, b, a + across, a + across, b, b + across);
  }
}
