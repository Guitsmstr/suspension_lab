import type { Vector3 } from 'three';
import type { TrailSurfaceInfo } from '../surface';
import { MATERIALS } from './materials';
import {
  CELL_SIZE, MAX_CANDIDATES, NORMAL_SPACING, PATCHES, SHOULDER, SPANS, WATER_Y,
  corridorHeight, hillsHeight, projectSpan, routePoint, smooth, spanBounds, type Projection,
} from './route';

const NO_CANDIDATES: readonly number[] = [];
const FIRST_PATCH = SPANS.length;

function key(ix: number, iz: number): number {
  return ix * 100000 + iz;
}

function projection(): Projection {
  return { s: 0, o: 0, distanceSq: Infinity, halfWidth: 0, span: -1 };
}

export class CocoraTerrain {
  private readonly cells = new Map<number, number[]>();
  private readonly ground = projection();
  private readonly surface = projection();
  private readonly groundPoint = { x: 0, z: 0, yaw: 0, halfWidth: 0 };
  private readonly surfacePoint = { x: 0, z: 0, yaw: 0, halfWidth: 0 };
  readonly maxCandidates: number;
  evals = 0;
  queries = 0;

  constructor() {
    for (let i = 0; i < SPANS.length; i++) this.insert(i, ...spanBounds(SPANS[i]));
    // All material patches are on straight spans. The four corners bound
    // their exact footprint plus a tiny conservative FP seam allowance.
    for (let i = 0; i < PATCHES.length; i++) {
      const p = PATCHES[i];
      const points = [p.start, p.end].flatMap((s) => [-p.halfWidth, p.halfWidth].map((o) =>
        routePoint(s, o, { x: 0, z: 0, yaw: 0, halfWidth: 0 })));
      const xs = points.map((v) => v.x);
      const zs = points.map((v) => v.z);
      const pad = 1e-6;
      this.insert(FIRST_PATCH + i, Math.min(...xs) - pad, Math.min(...zs) - pad,
        Math.max(...xs) + pad, Math.max(...zs) + pad);
    }
    let peak = 0;
    for (const cell of this.cells.values()) peak = Math.max(peak, cell.length);
    if (peak > MAX_CANDIDATES) throw new Error(`Cocora candidate cap exceeded: ${peak}/${MAX_CANDIDATES}`);
    this.maxCandidates = peak;
  }

  private insert(id: number, x0: number, z0: number, x1: number, z1: number): void {
    for (let iz = Math.floor(z0 / CELL_SIZE); iz <= Math.floor(z1 / CELL_SIZE); iz++) {
      for (let ix = Math.floor(x0 / CELL_SIZE); ix <= Math.floor(x1 / CELL_SIZE); ix++) {
        const k = key(ix, iz);
        const list = this.cells.get(k);
        if (list) list.push(id);
        else this.cells.set(k, [id]);
      }
    }
  }

  private candidates(x: number, z: number): readonly number[] {
    return this.cells.get(key(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE))) ?? NO_CANDIDATES;
  }

  private sampleHeight(x: number, z: number, p: Projection): number {
    const d = Math.sqrt(p.distanceSq);
    if (d <= p.halfWidth) return corridorHeight(p.s, p.o);
    const hills = hillsHeight(x, z);
    const blend = smooth((p.halfWidth + SHOULDER - d) / SHOULDER);
    return blend > 0 ? hills + (corridorHeight(p.s, p.o) - hills) * blend : hills;
  }

  /** Find the nearest indexed span; callers apply their own finite corridor width. */
  project(x: number, z: number, out: Projection): void {
    out.distanceSq = Infinity;
    out.span = -1;
    out.s = out.o = out.halfWidth = 0;
    const ids = this.candidates(x, z);
    for (let i = 0; i < ids.length && ids[i] < FIRST_PATCH; i++) {
      projectSpan(ids[i], x, z, this.groundPoint, out);
    }
  }

  heightAt(x: number, z: number): number {
    this.project(x, z, this.ground);
    return this.sampleHeight(x, z, this.ground);
  }

  normalAt(x: number, z: number, out: Vector3): Vector3 {
    const d = NORMAL_SPACING;
    return out.set(this.heightAt(x - d, z) - this.heightAt(x + d, z), 2 * d,
      this.heightAt(x, z - d) - this.heightAt(x, z + d)).normalize();
  }

  surfaceInfoAt(x: number, z: number, out: TrailSurfaceInfo): void {
    const ids = this.candidates(x, z);
    this.queries++;
    this.evals += ids.length;
    const p = this.surface;
    p.distanceSq = Infinity;
    p.span = -1;
    p.s = p.o = p.halfWidth = 0;
    let i = 0;
    for (; i < ids.length && ids[i] < FIRST_PATCH; i++) {
      projectSpan(ids[i], x, z, this.surfacePoint, p);
    }
    const groundY = this.sampleHeight(x, z, p);
    let kind: TrailSurfaceInfo['kind'] = 'gravel';
    let depth = 0;
    let foundDryPatch = false;
    for (; i < ids.length; i++) {
      const patch = PATCHES[ids[i] - FIRST_PATCH];
      // Longitudinal [start, end), closed lateral edges; a zero-depth
      // shore is dry, even inside the wet patch's bounding footprint.
      if (p.s < patch.start || p.s >= patch.end || p.distanceSq > patch.halfWidth * patch.halfWidth) continue;
      if (patch.kind === 'shallowWater') {
        depth = Math.max(0, WATER_Y - groundY);
        // Wet wins; otherwise the first matching authored dry patch wins.
        if (depth > 0) {
          kind = patch.kind;
          break;
        }
      } else if (!foundDryPatch) {
        kind = patch.kind;
        foundDryPatch = true;
      }
    }
    const material = MATERIALS[kind];
    out.kind = kind;
    out.mu = material.mu;
    out.rolling = material.rolling;
    out.waterDrag = material.waterDrag;
    out.depth = depth;
    out.groundY = groundY;
  }
}
