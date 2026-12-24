import * as THREE from 'three';
import { groundMaterial, type GroundBody } from '../cocora/groundMaterial';
import type { ShadeWindow } from '../cocora/shade';
import { BEHIND, DIRECT } from '../../render/layers';
import { refresh } from '../refresh';
import { KEPT, LEVELS, OUTER, QUADS, SIDE, SLIDE, WORDS, tileSize } from './groundGrid';
import type { JobOwner, JobPool } from './jobPool';
import type { Job } from './jobs';
import { TileSet, tileSlot } from './tileSet';

/** Reads ground data packed by `groundGrid` and `trailStrip`. */
export const UNPACK_GLSL = /* glsl */`
vec4 bytesOf(uint u) { return vec4(uvec4(u, u >> 8, u >> 16, u >> 24) & 255u) / 255.; }
vec3 upFrom(vec2 n) { n = n * 2. - 1.; return vec3(n.x, sqrt(max(0., 1. - dot(n, n))), n.y); }`;

/** The drive keeps its grain further out than the trial [m]. */
export const FINE = [45, 170] as const;

/**
 * Trees stand on every wood out to where the groves end, so the paint under
 * them only closes the gaps, with soft edges; beyond, it is all there is.
 */
export const WOODS_GLSL = /* glsl */`
float past = smoothstep(2000., 2900., dist);
forest = smoothstep(mix(.42, .22, past), mix(.86, .74, past), vExtra.y + (n1.r - .5) * mix(.26, .16, past) + (n0.g - .5) * .22 + gully * .30 * smoothstep(.1, .4, vExtra.y));`;

const LAYERS = LEVELS * KEPT * KEPT;
/** Cells along a side of the patch that is drawn; a tile takes four, so less is wasted out of view. */
const PATCH = QUADS / 2;
/** Most patches in the player's view and in a mirror. */
const MOST = 1600, MOST_BEHIND = 500;

/** The patches that one kind of camera draws. */
interface Patches { readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshStandardMaterial>; readonly place: THREE.InstancedBufferAttribute; readonly part: THREE.InstancedBufferAttribute }

/** The slide of odd vertices onto even ones, twice over: see `groundGrid`. */
const BODY: Omit<GroundBody, 'uniforms'> = {
  key: 'tiles', fine: FINE, moor: true, woods: WOODS_GLSL, faces: true, puddles: true,
  head: /* glsl */`attribute vec4 place, part; uniform highp usampler2DArray tiles; uniform vec2 tileEye, tileZones[${LEVELS + 1}];${UNPACK_GLSL}
uvec4 tileAt(vec2 g) { return texelFetch(tiles, ivec3(g, place.w), 0); }
float slideAt(vec2 g, int level) { vec2 zone = tileZones[level]; return clamp((distance(place.xy + g * place.z, tileEye) - zone.x) * zone.y, 0., 1.); }`,
  place: /* glsl */`
vec2 g0 = position.xz + part.xy, g1 = g0 - mod(g0, 2.), g2 = g1 - mod(g1, 4.);
float m0 = slideAt(g0, int(part.z)), m1 = slideAt(g1, int(part.z) + 1);
uvec4 t0 = tileAt(g0);
vec3 q0 = vec3(g0.x, uintBitsToFloat(t0.x), g0.y);
vec4 n0 = bytesOf(t0.y);
vSplat = bytesOf(t0.z); vExtra = bytesOf(t0.w);
vec3 gUp = upFrom(n0.xy);
if (m0 + m1 > 0.) {
  uvec4 t1 = tileAt(g1);
  vec3 q1 = vec3(g1.x, uintBitsToFloat(t1.x), g1.y);
  if (m1 > 0.) q1 = mix(q1, vec3(g2.x, uintBitsToFloat(tileAt(g2).x), g2.y), m1);
  if (g0 == g1) { m0 = 1.; gUp = mix(gUp, upFrom(n0.zw), slideAt(g0, int(part.z))); }
  else gUp = mix(gUp, upFrom(bytesOf(t1.y).zw), m0);
  vSplat = mix(vSplat, bytesOf(t1.z), m0); vExtra = mix(vExtra, bytesOf(t1.w), m0);
  q0 = mix(q0, q1, m0);
}
vec3 gAt = vec3(place.x + q0.x * place.z, q0.y, place.y + q0.z * place.z);`,
  // No roots lie on the land: their share says where turf covers a step instead.
  refine: 'bed = tree; tree = 0.;',
};

/** The land around the car out to the skyline, drawn in one call. */
export class GroundView implements JobOwner {
  readonly group = new THREE.Group();
  readonly tiles = new TileSet();
  private readonly data = new Uint32Array(LAYERS * SIDE * SIDE * WORDS);
  private readonly texture: THREE.DataArrayTexture;
  private readonly eye = { value: new THREE.Vector2() };
  private readonly zones = { value: Array.from({ length: LEVELS + 1 }, () => new THREE.Vector2(1e9, 1)) };
  private readonly ahead: Patches;
  private readonly behind: Patches;
  private readonly box = new THREE.Box3();

  constructor(shade: ShadeWindow, private readonly anchor: THREE.Vector3) {
    const texture = this.texture = new THREE.DataArrayTexture(this.data, SIDE, SIDE, LAYERS);
    texture.format = THREE.RGBAIntegerFormat;
    texture.type = THREE.UnsignedIntType;
    texture.internalFormat = 'RGBA32UI';
    texture.needsUpdate = true;
    const n = PATCH + 1, corners = new Float32Array(n * n * 3), index = new Uint16Array(PATCH * PATCH * 6);
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k += 3) { corners[k] = i; corners[k + 2] = j; }
    for (let j = 0, k = 0; j < PATCH; j++) for (let i = 0; i < PATCH; i++) {
      const a = j * n + i, b = a + n;
      index.set([a, b, a + 1, a + 1, b, b + 1], k);
      k += 6;
    }
    const position = new THREE.BufferAttribute(corners, 3), quads = new THREE.BufferAttribute(index, 1);
    const material = groundMaterial(shade, { ...BODY, uniforms: { tiles: { value: texture }, tileEye: this.eye, tileZones: this.zones } });
    const patches = (name: string, most: number, layer: number): Patches => {
      const geo = new THREE.InstancedBufferGeometry(), mesh = new THREE.Mesh(geo, material);
      const [place, part] = [0, 1].map(() => new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('position', position);
      geo.setAttribute('place', place);
      geo.setAttribute('part', part);
      geo.setIndex(quads);
      geo.instanceCount = 0;
      mesh.name = name;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.layers.set(layer);
      this.group.add(mesh);
      return { mesh, place, part };
    };
    this.ahead = patches('drive-ground', MOST, DIRECT);
    this.behind = patches('drive-ground-behind', MOST_BEHIND, BEHIND);
  }

  urgency(x: number, z: number): number {
    return this.tiles.urgency(x, z);
  }

  fetch(pool: JobPool): void {
    const { level, i, j } = this.tiles.next;
    this.tiles.claim();
    pool.request('tile', level, i, j);
  }

  finish({ a, b, c, buffers }: Readonly<Job>): void {
    const band = new Float32Array(buffers[1]), slot = this.tiles.accept(a, b, c, band[0], band[1]);
    if (slot < 0) return;
    this.data.set(new Uint32Array(buffers[0]), slot * SIDE * SIDE * WORDS);
    this.texture.addLayerUpdate(slot);
    this.texture.needsUpdate = true;
  }

  /** Per frame: which patches are seen from the camera with the car at (x, z). */
  update(dt: number, x: number, z: number, frustum: THREE.Frustum): void {
    const { tiles, anchor } = this;
    tiles.settle(dt, x, z);
    this.eye.value.set(x - anchor.x, z - anchor.z);
    for (let level = 0; level < LEVELS - 1; level++) {
      const far = Math.max(tiles.reach[level], 1e-3), from = far * SLIDE[0];
      this.zones.value[level].set(from, 1 / (far * SLIDE[1] - from));
    }
    this.list(this.ahead, x, z, frustum);
  }

  /** The same land for a mirror, with the car where the last update saw it. */
  reflect(x: number, z: number, frustum: THREE.Frustum): void {
    this.list(this.behind, x, z, frustum);
  }

  private list({ mesh, place: places, part: parts }: Patches, x: number, z: number, frustum: THREE.Frustum): void {
    const { tiles, anchor, box } = this, place = places.array as Float32Array, part = parts.array as Float32Array, most = places.count;
    let count = 0;
    for (let level = 0; level < LEVELS; level++) {
      const size = tileSize(level), cell = size / QUADS, half = size / 2, top = level === LEVELS - 1, reach = tiles.reach[level];
      if (reach <= 0) continue;
      const p0 = top ? -OUTER / 2 : Math.floor((x - reach) / size / 2), p1 = top ? OUTER / 2 - 1 : Math.floor((x + reach) / size / 2);
      const q0 = top ? -OUTER / 2 : Math.floor((z - reach) / size / 2), q1 = top ? OUTER / 2 - 1 : Math.floor((z + reach) / size / 2);
      for (let q = q0; q <= q1; q++) for (let p = p0; p <= p1; p++) {
        if (!top && !tiles.split(level + 1, p, q, x, z)) continue;
        for (let k = 0; k < 4; k++) {
          const i = p * 2 + (k & 1), j = q * 2 + (k >> 1);
          if (tiles.split(level, i, j, x, z)) continue;
          const slot = tileSlot(level, i, j), x0 = i * size, z0 = j * size;
          for (let c = 0; c < 4 && count < most; c++) {
            const px = x0 + (c & 1) * half, pz = z0 + (c >> 1) * half;
            box.min.set(px, tiles.bands[slot * 2], pz);
            box.max.set(px + half, tiles.bands[slot * 2 + 1], pz + half);
            if (!frustum.intersectsBox(box)) continue;
            const o = count++ * 4;
            place[o] = x0 - anchor.x; place[o + 1] = z0 - anchor.z; place[o + 2] = cell; place[o + 3] = slot;
            part[o] = (c & 1) * PATCH; part[o + 1] = (c >> 1) * PATCH; part[o + 2] = level;
          }
        }
      }
    }
    mesh.geometry.instanceCount = count;
    mesh.position.copy(anchor);
    refresh(places, count * 4);
    refresh(parts, count * 4);
  }

  dispose(): void {
    this.texture.dispose();
    for (const { mesh } of [this.ahead, this.behind]) mesh.geometry.dispose();
    this.ahead.mesh.material.dispose();
  }
}
