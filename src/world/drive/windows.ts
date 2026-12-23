import * as THREE from 'three';
import type { PlantMap } from '../cocora/grass';
import type { ShadeWindow } from '../cocora/shade';
import { BlockUpload } from './blockUpload';
import type { JobOwner, JobPool } from './jobPool';
import type { Job, JobKind } from './jobs';
import { PLANT_BLOCK, PLANT_TEXELS, SHADE_BLOCK, SHADE_TEXELS } from './windowBlocks';

const NONE = 0x7fffffff;

/**
 * A map of the ground around the car, made of blocks whose place in the
 * texture is their place in the world modulo its size: driving on only
 * replaces the blocks left behind.
 */
class TravellingMap implements JobOwner {
  private readonly held: Int32Array;
  private readonly next = { i: 0, j: 0 };
  private readonly upload: BlockUpload;

  /** `reach` is how far from the car the map is read [m]. */
  constructor(readonly texture: THREE.DataTexture, private readonly kind: JobKind, private readonly block: number, private readonly texels: number,
    private readonly blocks: number, private readonly reach: number) {
    this.held = new Int32Array(blocks * blocks * 2).fill(NONE);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    this.upload = new BlockUpload(texture, texels, texels);
  }

  private slot(i: number, j: number): number {
    const { blocks } = this, half = blocks / 2;
    return (((j + half) % blocks + blocks) % blocks) * blocks + ((i + half) % blocks + blocks) % blocks;
  }

  /** Metres until a missing block comes into use. */
  urgency(x: number, z: number): number {
    const { block, reach, held, next } = this, ahead = reach + block * 0.7;
    let best = Infinity;
    for (let j = Math.floor((z - ahead) / block); j <= Math.floor((z + ahead) / block); j++) for (let i = Math.floor((x - ahead) / block); i <= Math.floor((x + ahead) / block); i++) {
      const k = this.slot(i, j) * 2;
      if (held[k] === i && held[k + 1] === j) continue;
      const dx = Math.max(i * block - x, 0, x - (i + 1) * block), dz = Math.max(j * block - z, 0, z - (j + 1) * block), need = Math.max(dx, dz) - reach;
      // The window cannot hold a block together with the one it pushes out: wait until the car is nearer to the new one.
      if (need >= best || Math.max(Math.abs((i + 0.5) * block - x), Math.abs((j + 0.5) * block - z)) > this.blocks * block / 2) continue;
      best = need; next.i = i; next.j = j;
    }
    return best;
  }

  fetch(pool: JobPool): void {
    const { i, j } = this.next, k = this.slot(i, j) * 2;
    this.held[k] = i;
    this.held[k + 1] = j;
    pool.request(this.kind, i, j);
  }

  finish({ a, b, buffers }: Readonly<Job>): void {
    const slot = this.slot(a, b), { texels, blocks, texture } = this, side = texels * blocks;
    if (this.held[slot * 2] !== a || this.held[slot * 2 + 1] !== b) return;
    const data = texture.image.data as Uint8Array | Float32Array;
    const from = data instanceof Float32Array ? new Float32Array(buffers[0]) : new Uint8Array(buffers[0]);
    const x0 = (slot % blocks) * texels, z0 = Math.floor(slot / blocks) * texels, row = texels * 4;
    for (let j = 0; j < texels; j++) {
      const to = ((z0 + j) * side + x0) * 4;
      for (let k = 0; k < row; k++) data[to + k] = from[j * row + k];
    }
    this.upload.put(from, x0, z0);
  }

  /** Forgets everything, so that every block is made again. */
  clear(): void {
    this.held.fill(NONE);
  }
}

const PLANT_BLOCKS = 12;
/** Ground for the grass around the car. */
export class PlantWindow extends TravellingMap implements PlantMap {
  readonly size = PLANT_BLOCK * PLANT_BLOCKS;

  constructor() {
    const side = PLANT_TEXELS * PLANT_BLOCKS;
    super(new THREE.DataTexture(new Float32Array(side * side * 4), side, side, THREE.RGBAFormat, THREE.FloatType), 'plants', PLANT_BLOCK, PLANT_TEXELS, PLANT_BLOCKS, 76);
    this.texture.minFilter = THREE.LinearFilter;
  }
}

const SHADE_BLOCKS = 8, SHADE_SPAN = SHADE_BLOCK * SHADE_BLOCKS, SHADE_REACH = 111;
/** Still shade around the car. */
export class TravellingShade extends TravellingMap implements ShadeWindow {
  readonly shadeMap: { value: THREE.Texture };
  readonly shadeFrame = { value: new THREE.Vector4() };
  readonly shadeSpan = { value: SHADE_SPAN };
  readonly shadeEdge = { value: new THREE.Vector2(0.33, SHADE_REACH / SHADE_SPAN) };

  constructor() {
    const side = SHADE_TEXELS * SHADE_BLOCKS;
    super(new THREE.DataTexture(new Uint8Array(side * side * 4).fill(255), side, side), 'shade', SHADE_BLOCK, SHADE_TEXELS, SHADE_BLOCKS, SHADE_REACH);
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.generateMipmaps = true;
    this.shadeMap = { value: this.texture };
  }

  /** Per frame: the window is centred on the car. */
  follow(x: number, z: number): void {
    const u = x / SHADE_SPAN + 0.5, v = z / SHADE_SPAN + 0.5;
    this.shadeFrame.value.set(x, z, u - Math.floor(u), v - Math.floor(v));
  }
}
