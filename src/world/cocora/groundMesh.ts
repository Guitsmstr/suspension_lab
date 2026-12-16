import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { TrailKind, TrailSurfaceInfo } from '../surface';
import { COCORA_BOUND, COCORA_MESH, LOGS_AND_DITCH, SHOULDER, smooth } from './route';
import type { CocoraTerrain } from './terrain';

export interface CocoraGroundTile {
  readonly xs: readonly number[];
  readonly zs: readonly number[];
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
}

function tileAxes(bands: ReadonlyArray<readonly [number, number]>): number[][] {
  const tiles: number[][] = [];
  for (let start = -COCORA_BOUND; start < COCORA_BOUND; start += COCORA_MESH.tileSize) {
    const end = Math.min(COCORA_BOUND, start + COCORA_MESH.tileSize);
    const axis = [start];
    let last = start;
    for (let i = 0; last < end; i++) {
      const bound = i < bands.length ? Math.min(end, bands[i][0]) : end;
      if (bound <= last) continue;
      const step = i < bands.length ? bands[i][1] : COCORA_MESH.outsideStep;
      const count = Math.ceil((bound - last) / step);
      for (let j = 1; j < count; j++) axis.push(last + (bound - last) * j / count);
      axis.push(bound);
      last = bound;
    }
    tiles.push(axis);
  }
  return tiles;
}

function fleck(x: number, z: number): number {
  const hash = Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0x85ebca77);
  return (Math.imul(hash ^ (hash >>> 15), 0xc2b2ae3d) >>> 0) / 4294967296;
}

/** Tiled heightfield. Shared axes at tile seams, no tier-specific height/LOD. */
export function buildCocoraGround(terrain: CocoraTerrain): CocoraGroundTile[] {
  const xTiles = tileAxes(COCORA_MESH.xBands);
  const zTiles = tileAxes(COCORA_MESH.zBands);
  const tiles: CocoraGroundTile[] = [];
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.89 });
  const colors: Record<TrailKind, THREE.Color> = {
    mud: new THREE.Color(0xac4a2c), rock: new THREE.Color(0x79776b), gravel: new THREE.Color(0xa47c5b),
    shallowWater: new THREE.Color(0x4c574e),
  };
  const hills = new THREE.Color(0x50673d), moss = new THREE.Color(0x7a8750);
  const wetClay = new THREE.Color(0x683015), cobble = new THREE.Color(0x939185);
  const bark = new THREE.Color(0x513825), ditch = new THREE.Color(0x63412b);
  const color = new THREE.Color();
  const surface: TrailSurfaceInfo = { kind: 'gravel', mu: 0, rolling: 0, waterDrag: 0, depth: 0, groundY: 0 };
  const projection = { s: 0, o: 0, distanceSq: Infinity, halfWidth: 0, span: -1 };
  const normal = new THREE.Vector3();
  for (const zs of zTiles) for (const xs of xTiles) {
    const nx = xs.length, nz = zs.length;
    const positions = new Float32Array(nx * nz * 3);
    const rgb = new Float32Array(positions.length);
    const normals = new Float32Array(positions.length);
    let p = 0;
    for (const z of zs) for (const x of xs) {
      terrain.surfaceInfoAt(x, z, surface);
      terrain.project(x, z, projection);
      terrain.normalAt(x, z, normal);
      const edge = smooth((projection.halfWidth + SHOULDER * 0.33 - Math.sqrt(projection.distanceSq)) / (SHOULDER * 0.66));
      const broad = 0.5 + 0.5 * Math.sin(x * 0.14 + Math.cos(z * 0.12)) * Math.cos(z * 0.17);
      color.copy(hills).lerp(moss, broad * 0.8).lerp(colors[surface.kind], edge);
      if (surface.kind === 'mud') {
        // Dark damp lanes and a warmer clay crown, without affecting grade.
        const lane = Math.abs(Math.abs(projection.o) - 0.72 + 0.08 * Math.sin(z * 0.72));
        color.lerp(wetClay, edge * (0.15 + 0.70 * smooth(1 - lane / 0.43)));
      } else if (surface.depth > 0) {
        // Staggered pigment cells mark embedded stones on the actual bed.
        const v = z * 3.2 + 0.24 * Math.sin(x * 6 + z * 1.3);
        const j = Math.floor(v);
        const u = x * 3 + (j & 1) * 0.5 + 0.22 * Math.cos(z * 4 + x * 2);
        const i = Math.floor(u);
        const r = fleck(i, j), size = fleck(j, i);
        const pebble = smooth((0.30 + 0.19 * size - Math.hypot(u - i - 0.5, v - j - 0.5)) * 9);
        color.lerp(cobble, pebble * (0.31 + r * 0.57)).multiplyScalar(1 - surface.depth * 0.95);
      } else if (edge > 0 && projection.s > 139 && projection.s < 150) {
        for (const [s, span, relief] of LOGS_AND_DITCH) {
          const along = Math.abs(projection.s - s + 0.016 * Math.sin(projection.o * 14));
          const width = span * (relief > 0 ? 0.74 : 0.91);
          const mask = smooth((width - along) / (width * 0.24))
            * smooth((1.95 - Math.abs(projection.o)) / 0.37);
          const grain = 0.82 + 0.18 * Math.sin(along * 46 + 1.9 * Math.sin(projection.o * 6));
          color.lerp(relief > 0 ? bark : ditch, mask * grain);
        }
      }
      color.multiplyScalar(0.88 + 0.10 * broad + 0.10 * fleck(Math.floor(x * 9), Math.floor(z * 9)));
      positions[p] = x;
      positions[p + 1] = surface.groundY;
      positions[p + 2] = z;
      normals[p] = normal.x;
      normals[p + 1] = normal.y;
      normals[p + 2] = normal.z;
      rgb[p++] = color.r;
      rgb[p++] = color.g;
      rgb[p++] = color.b;
    }
    const indices = nx * nz <= 65536 ? new Uint16Array((nx - 1) * (nz - 1) * 6) : new Uint32Array((nx - 1) * (nz - 1) * 6);
    let k = 0;
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      const b = a + nx;
      indices[k++] = a;
      indices[k++] = b;
      indices[k++] = a + 1;
      indices[k++] = a + 1;
      indices[k++] = b;
      indices[k++] = b + 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    g.setIndex(new THREE.BufferAttribute(indices, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    tiles.push({ xs, zs, mesh });
  }
  return tiles;
}

/** Batch 2×2 neighboring tiles without changing their vertices or triangles. */
export function buildCocoraGroundChunks(tiles: readonly CocoraGroundTile[]): THREE.Group {
  const axis = Math.ceil(2 * COCORA_BOUND / COCORA_MESH.tileSize);
  const group = new THREE.Group();
  group.name = 'cocora-ground';
  for (let z = 0; z < axis; z += 2) for (let x = 0; x < axis; x += 2) {
    const geometries: THREE.BufferGeometry[] = [];
    for (let j = z; j < Math.min(z + 2, axis); j++) for (let i = x; i < Math.min(x + 2, axis); i++) {
      geometries.push(tiles[j * axis + i].mesh.geometry);
    }
    const geometry = mergeGeometries(geometries);
    if (!geometry) throw new Error('Cannot batch Cocora ground tiles');
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, tiles[0].mesh.material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
