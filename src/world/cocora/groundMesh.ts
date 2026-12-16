import * as THREE from 'three';
import type { TrailKind, TrailSurfaceInfo } from '../surface';
import { COCORA_BOUND, COCORA_MESH, SHOULDER, smooth } from './route';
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
export function buildCocoraGround(terrain: CocoraTerrain): CocoraGroundTile[] {
  const xTiles = tileAxes(COCORA_MESH.xBands);
  const zTiles = tileAxes(COCORA_MESH.zBands);
  const tiles: CocoraGroundTile[] = [];
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const colors: Record<TrailKind, THREE.Color> = {
    mud: new THREE.Color(0x8a4029), rock: new THREE.Color(0x766e59), gravel: new THREE.Color(0xa18057),
    shallowWater: new THREE.Color(0x62645c),
  };
  const hills = new THREE.Color(0x607346);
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
      color.copy(hills).lerp(colors[surface.kind], edge);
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
