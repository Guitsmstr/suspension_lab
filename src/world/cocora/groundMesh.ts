import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { TrailSurfaceInfo } from '../surface';
import { COCORA_BOUND, COCORA_MESH, forestAt } from './route';
import { groundMaterial } from './groundMaterial';
import { trialShade, type ShadeWindow } from './shade';
import { soilAt, type Soil } from './soil';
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

/** Tiled heightfield. Shared axes at tile seams, no tier-specific height/LOD. */
export function buildCocoraGround(terrain: CocoraTerrain, shade: ShadeWindow = trialShade()): CocoraGroundTile[] {
  const xTiles = tileAxes(COCORA_MESH.xBands);
  const zTiles = tileAxes(COCORA_MESH.zBands);
  const tiles: CocoraGroundTile[] = [];
  const material = groundMaterial(shade);
  const surface: TrailSurfaceInfo = { kind: 'gravel', mu: 0, rolling: 0, waterDrag: 0, depth: 0, groundY: 0 };
  const projection = { s: 0, o: 0, distanceSq: Infinity, halfWidth: 0, span: -1 };
  const soil: Soil = { clay: 0, stones: 0, pebbles: 0, rock: 0, bark: 0, wet: 0, edge: 0 };
  const normal = new THREE.Vector3();
  for (const zs of zTiles) for (const xs of xTiles) {
    const nx = xs.length, nz = zs.length;
    const positions = new Float32Array(nx * nz * 3);
    const splat = new Uint8Array(nx * nz * 4), extra = new Uint8Array(nx * nz * 4);
    const normals = new Float32Array(positions.length);
    let p = 0;
    for (const z of zs) for (const x of xs) {
      terrain.surfaceInfoAt(x, z, surface);
      terrain.project(x, z, projection);
      terrain.normalAt(x, z, normal);
      soilAt(x, z, surface.kind, surface.depth, projection, soil);
      const q = (p / 3) * 4;
      splat[q] = soil.clay * 255; splat[q + 1] = soil.stones * 255; splat[q + 2] = soil.pebbles * 255; splat[q + 3] = soil.rock * 255;
      extra[q] = soil.wet * 255; extra[q + 1] = forestAt(x, z) * 255 * (1 - soil.edge) * 0.8; extra[q + 2] = soil.bark * 255; extra[q + 3] = 0;
      positions[p] = x;
      positions[p + 1] = surface.groundY;
      positions[p + 2] = z;
      normals[p++] = normal.x;
      normals[p++] = normal.y;
      normals[p++] = normal.z;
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
    g.setAttribute('splat', new THREE.BufferAttribute(splat, 4, true));
    g.setAttribute('extra', new THREE.BufferAttribute(extra, 4, true));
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
    // After trees, grass and the car, which hide much of its costly shading.
    mesh.renderOrder = 1;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
