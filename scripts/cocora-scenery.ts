import { createHash } from 'node:crypto';
import { type BufferAttribute, InstancedMesh, Matrix4, Vector3 } from 'three';
import { ROUTE_LENGTH, routePoint } from '../src/world/cocora/route';
import { buildCocoraScenery } from '../src/world/cocora/scenery';
import type { CocoraTerrain } from '../src/world/cocora/terrain';

const EXPECTED_BATCHES = 22;
/** Crowns may arch over the trail above this height [m]. */
const HEADROOM = 3.5;

type Check = (name: string, pass: boolean, details?: string) => void;

export function checkCocoraScenery(terrain: CocoraTerrain, check: Check): void {
  const samples = Array.from({ length: Math.ceil(ROUTE_LENGTH * 20) + 1 }, (_, i) =>
    routePoint(i * 0.05, 0, { x: 0, z: 0, yaw: 0, halfWidth: 0 }));
  const matrix = new Matrix4(), vertex = new Vector3();
  for (const reduced of [false, true]) {
    const label = reduced ? 'mobile' : 'desktop';
    const inspect = (seed: number, probe: boolean) => {
      const group = buildCocoraScenery(terrain, reduced, seed);
      const hash = createHash('sha256'), placement = createHash('sha256');
      let min = Infinity, count = 0;
      const batches: string[] = [];
      for (const child of group.children) {
        if (!(child instanceof InstancedMesh)) continue;
        const pos = child.geometry.getAttribute('position') as BufferAttribute | undefined;
        hash.update(child.name);
        const data = new Uint8Array(child.instanceMatrix.array.buffer);
        hash.update(data);
        placement.update(data);
        const color = child.instanceColor;
        if (color) hash.update(new Uint8Array(color.array.buffer));
        batches.push(`${child.name}=${child.count}`);
        count += child.count;
        if (probe) for (let i = 0; i < child.count; i++) {
          child.getMatrixAt(i, matrix);
          const x = matrix.elements[12], z = matrix.elements[14];
          // Bound the entire horizontal footprint, not just each origin.
          let radius = child.userData.footprint ? child.userData.footprint * matrix.getMaxScaleOnAxis() : 0;
          for (let j = 0; pos && j < pos.count; j++) {
            vertex.fromBufferAttribute(pos, j).applyMatrix4(matrix);
            if (vertex.y > matrix.elements[13] + HEADROOM) continue;
            radius = Math.max(radius, Math.hypot(vertex.x - x, vertex.z - z));
          }
          for (const p of samples) {
            min = Math.min(min, Math.hypot(x - p.x, z - p.z) - p.halfWidth - radius);
          }
        }
      }
      return { hash: hash.digest('hex'), placement: placement.digest('hex'), count, min, batches };
    };
    const seed = 0xc0c0a;
    const first = inspect(seed, true), repeat = inspect(seed, false), changed = inspect(seed + 1, true);
    check(`Cocora ${label} scenery: repeatable instance matrices and colors, different seed changes placement`,
      first.count > 0 && first.batches.length === EXPECTED_BATCHES && !first.batches.some((b) => b.endsWith('=0'))
      && first.hash === repeat.hash && first.placement !== changed.placement, `${first.batches.join(', ')}; ${first.hash}`);
    const clearance = Math.min(first.min, changed.min);
    check(`Cocora ${label} scenery: full prop footprints clear the corridor`,
      clearance > 0.04, `${first.count + changed.count} instances × ${samples.length} route probes; minimum ≥ ${(clearance - 0.04).toFixed(3)} m after sampling guard`);
  }
}
