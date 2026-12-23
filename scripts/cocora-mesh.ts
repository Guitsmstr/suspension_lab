import type { Mesh } from 'three';
import { buildCocoraGround, buildCocoraGroundChunks, type CocoraGroundTile } from '../src/world/cocora/groundMesh';
import { COCORA_SECTIONS, ROUTE_LENGTH, routePoint } from '../src/world/cocora/route';
import type { CocoraTerrain } from '../src/world/cocora/terrain';

function cell(axis: readonly number[], v: number): number {
  let i = 0, j = axis.length - 1;
  while (j - i > 1) {
    const m = (i + j) >>> 1;
    if (axis[m] <= v) i = m;
    else j = m;
  }
  return i;
}

/** Read the actual mesh indices and Float32 vertices, including their winding. */
function triangleHeight(tile: CocoraGroundTile, x: number, z: number): number {
  const { xs, zs, mesh } = tile;
  const stride = xs.length - 1;
  const k = 6 * (cell(zs, z) * stride + cell(xs, x));
  const p = mesh.geometry.getAttribute('position');
  const index = mesh.geometry.getIndex()!;
  for (let j = k; j < k + 6; j += 3) {
    const a = index.getX(j), b = index.getX(j + 1), c = index.getX(j + 2);
    const dx = x - p.getX(a), dz = z - p.getZ(a);
    const bx = p.getX(b) - p.getX(a), bz = p.getZ(b) - p.getZ(a);
    const cx = p.getX(c) - p.getX(a), cz = p.getZ(c) - p.getZ(a);
    const det = bx * cz - bz * cx;
    if (det >= 0) return NaN;
    const u = (dx * cz - dz * cx) / det;
    const v = (bx * dz - bz * dx) / det;
    // Small tolerance for a world coordinate landing on a Float32 vertex boundary.
    if (u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001) return (1 - u - v) * p.getY(a) + u * p.getY(b) + v * p.getY(c);
  }
  return NaN;
}

export function checkCocoraMesh(trail: CocoraTerrain, report: (name: string, pass: boolean, details: string) => void): void {
  const tiles = buildCocoraGround(trail);
  const chunks = buildCocoraGroundChunks(tiles).children as Mesh[];
  const axis = Math.sqrt(tiles.length);
  let unchanged = true, chunk = 0, triangles = 0;
  for (let z = 0; z < axis; z += 2) for (let x = 0; x < axis; x += 2) {
    const merged = chunks[chunk++].geometry;
    const mergedPos = merged.getAttribute('position').array;
    const mergedIndex = merged.getIndex()!.array;
    let vertices = 0, indices = 0;
    for (let j = z; j < Math.min(z + 2, axis); j++) for (let i = x; i < Math.min(x + 2, axis); i++) {
      const tile = tiles[j * axis + i].mesh.geometry;
      const pos = tile.getAttribute('position').array, index = tile.getIndex()!.array;
      for (let k = 0; k < pos.length; k++) if (pos[k] !== mergedPos[vertices * 3 + k]) unchanged = false;
      for (let k = 0; k < index.length; k++) if (index[k] + vertices !== mergedIndex[indices + k]) unchanged = false;
      vertices += pos.length / 3;
      indices += index.length;
    }
    unchanged &&= vertices * 3 === mergedPos.length && indices === mergedIndex.length;
    triangles += indices / 3;
  }
  report('Cocora render chunks preserve all sampled vertices and triangle winding',
    unchanged && chunk === chunks.length && chunks.length < tiles.length && triangles > 0,
    `${triangles} triangles; ${tiles.length} tiles → ${chunks.length} draw batches in both tiers`);
  let n = 0, invalid = 0, error = 0, atX = 0, atZ = 0, seams = 0, seamError = 0, section = -1;
  const worstSection = new Float64Array(COCORA_SECTIONS.length);
  const p = { x: 0, z: 0, yaw: 0, halfWidth: 0 };
  const probe = (x: number, z: number, driveable = true): void => {
    let seen = 0;
    let first = 0;
    const h = trail.heightAt(x, z);
    for (const tile of tiles) {
      if (x < tile.xs[0] || x > tile.xs.at(-1)! || z < tile.zs[0] || z > tile.zs.at(-1)!) continue;
      const y = triangleHeight(tile, x, z);
      if (!Number.isFinite(y)) invalid++;
      else {
        const e = Math.abs(h - y);
        if (driveable && e > error) { error = e; atX = x; atZ = z; }
        if (section >= 0) worstSection[section] = Math.max(worstSection[section], e);
        if (seen === 0) first = y;
        else seamError = Math.max(seamError, Math.abs(y - first));
      }
      seen++;
    }
    if (seen === 0) invalid++;
    if (seen > 1) seams++;
    n++;
  };
  const steps = Math.ceil(ROUTE_LENGTH / 0.027);
  for (let i = 0; i <= steps; i++) {
    const s = ROUTE_LENGTH * i / steps;
    routePoint(s, 0, p);
    const w = p.halfWidth;
    section = COCORA_SECTIONS.findIndex(({ entry, exit }) => s >= entry && s <= exit);
    for (let j = -83; j <= 83; j++) {
      routePoint(s, w * j / 83, p);
      probe(p.x, p.z);
    }
  }
  section = -1;
  // Probe every seam coordinate across the map, plus both sides of those
  // seams in the route footprint (the dense sweep above checks the sides).
  const xs = new Set(tiles.map((t) => t.xs[0]));
  const zs = new Set(tiles.map((t) => t.zs[0]));
  for (const x of xs) for (let z = -110; z <= 110; z += 0.25) probe(x, z, false);
  for (const z of zs) for (let x = -110; x <= 110; x += 0.25) probe(x, z, false);
  report('Cocora rendered ground triangles agree with analytic contact in both tiers',
    invalid === 0 && error <= 0.020 && seams > 1000 && seamError < 0.00001,
    `${n} probes, ${seams} shared edges, ${invalid} misses; maximum ${(1000 * error).toFixed(3)} mm at (${atX.toFixed(2)}, ${atZ.toFixed(2)}); seam Δ=${(1000 * seamError).toFixed(5)} mm; S1–S7 max ${Array.from(worstSection, (e) => (1000 * e).toFixed(2)).join('/')} mm`);
}
