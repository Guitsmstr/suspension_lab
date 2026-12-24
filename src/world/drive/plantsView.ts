import * as THREE from 'three';
import { SUN_WAY } from '../cocora/weather';
import { refresh } from '../refresh';
import { BEHIND, DIRECT } from '../../render/layers';
import type { SolidStore } from '../solids';
import { CELL, plantCell, plantSolids } from './cells';
import { dissolve, PLANT_EYE, SMALLEST } from './dissolve';
import { DRAWN } from './drawOrder';
import { SHADOWS, bandsOf, pieceOf, type Look } from './looks';
import { SPECIES, type Plant, type Tint } from './species';
import type { DriveTerrain } from './terrain';
import { fromAfar, runsOf } from './thinning';

/** Cells are made when they come this close and forgotten further away [m]. */
const NEAR = 128, FORGET = 175;
/** Solids this close are never missing, whatever the frame costs [m]. */
const SURE = 34;
/** Way of a shadow along the ground per metre of height. */
const CAST_X = -SUN_WAY.x / SUN_WAY.y, CAST_Z = -SUN_WAY.z / SUN_WAY.y;
/** Room around a plant for wind and lean. */
const LOOSE = 1.25;
/** Most plants of one shape at once; over the whole lap it is some 410. */
const CAPACITY = 640;
/** In a mirror: most plants of one shape, how far they are drawn [m], and the least a plant must measure for its distance. */
const FEW = 160, MIRRORED = 70, SPECK = 0.03;

/** One mesh with all plants of a shape that are drawn this frame: first those in view, then those that only cast a shadow. */
interface Batch { readonly mesh: THREE.InstancedMesh; seen: number; count: number }
/** Plants of a cell that share a look. */
interface Group {
  readonly look: number;
  readonly count: number;
  /** Middle (x, y, z) and radius of each plant. */
  readonly at: Float32Array;
  /** Distance each one is drawn to [m]. */
  readonly far: Float32Array;
  readonly tint: Float32Array;
  /** By part. */
  readonly matrices: readonly Float32Array[];
}
interface Cell { readonly i: number; readonly j: number; readonly plants: readonly Plant[]; readonly box: THREE.Box3; groups: Group[]; away: number }

const cellKey = (i: number, j: number): number => (i + 512) * 1024 + j + 512;
/** Height of the middle of a plant above its foot, and radius of the ball around it that it never leaves. */
function ball(p: Readonly<Plant>): { h: number; r: number } {
  const s = SPECIES[p.species], h = s.tall * p.size / 2, w = s.wide * (s.tall === 1 ? 1 : p.size);
  return { h, r: Math.hypot(h, w) * LOOSE };
}
/** Shadow of wood and stone. The renderer has one for everything, and compiles it again for each new mix of neighbours. */
const SOLID_SHADOW = new THREE.MeshDepthMaterial();
/** Matrix that draws a shape too small to see. */
const NOTHING = new Float32Array(new THREE.Matrix4().makeScale(1e-4, 1e-4, 1e-4).setPosition(0, -500, 0).elements);
const stamp = new THREE.Object3D(), tint: Tint = { r: 1, g: 1, b: 1 };

/** Plants, trees and stones around the car, with what the car can hit of them. */
export class PlantsView {
  readonly group = new THREE.Group();
  private readonly cells = new Map<number, Cell>();
  /** The same cells, nearest first: what stands in front is drawn before what it hides. */
  private readonly order: Cell[] = [];
  private looks: readonly Look[] = [];
  /** By look, band of distance and part. */
  private batches: Batch[][][] = [];
  /** Where the bands of each look begin [m]. */
  private bands: number[][] = [];
  /** Every batch once. */
  private all: Batch[] = [];
  /** By look and part, for the mirrors: the plainest shape at every distance. Trees stand there as cards. */
  private behind: Batch[][] = [];
  private allBehind: Batch[] = [];
  /** Until a frame has been drawn, every shape is in it, if only as a point: none is met for the first time on the road. */
  private cold = true;
  private coldBehind = true;
  private readonly missing = { i: 0, j: 0 };
  private readonly here = { x: 0, z: 0 };

  constructor(private readonly terrain: DriveTerrain, private readonly solids: SolidStore, private readonly anchor: THREE.Vector3) {
    this.group.name = 'drive-plants';
  }

  /** Changes the shapes; what stands where stays. */
  setLooks(looks: readonly Look[]): void {
    this.dispose();
    this.looks = looks;
    this.bands = looks.map(bandsOf);
    this.batches = looks.map((look, k) => this.shapes(look, k));
    this.all = [...new Set(this.batches.flat(2))];
    this.cold = true;
    this.all[0].mesh.onAfterRender = () => { this.cold = false; };
    this.behind = looks.map((look, k) => look.card ? [] : this.batches[k][this.bands[k].length - 1].map(({ mesh }) => this.batch(mesh.geometry, mesh.material as THREE.Material, FEW, BEHIND)));
    this.allBehind = this.behind.flat();
    this.coldBehind = true;
    this.allBehind[0].mesh.onAfterRender = () => { this.coldBehind = false; };
    for (const cell of this.cells.values()) cell.groups = this.sort(cell.plants);
  }

  /** The batches of a look by band and part; wood is the same in every band. */
  private shapes(look: Look, k: number): Batch[][] {
    const { whole = 0 } = look, bands = this.bands[k], made = look.parts.map((part) => {
      const material = dissolve(part.material, part.geometry.hasAttribute('thin') ? look : { ...look, whole: 0 });
      return bands.slice(0, runsOf(part.geometry) ? undefined : 1).map((from, band): Batch => {
        const geometry = fromAfar(part.geometry, from, whole, bands[1]), batch = this.batch(geometry, material, CAPACITY, DIRECT), { mesh } = batch;
        mesh.name = `drive-${look.species[0]}-${k}-${band}`;
        mesh.renderOrder = DRAWN.plants + band;
        mesh.castShadow = look.shadow && from < SHADOWS;
        if (material.alphaTest === 0) mesh.customDepthMaterial = SOLID_SHADOW;
        const { start, count } = geometry.drawRange, shade = geometry.userData.shade as [number, number] | undefined;
        mesh.onBeforeShadow = () => {
          mesh.count = batch.count;
          if (shade) geometry.setDrawRange(shade[0], shade[1]);
        };
        mesh.onAfterShadow = () => {
          mesh.count = batch.seen;
          geometry.setDrawRange(start, count);
        };
        return batch;
      });
    });
    return bands.map((_, band) => made.map((list) => list[Math.min(band, list.length - 1)]));
  }

  private batch(geometry: THREE.BufferGeometry, material: THREE.Material, most: number, layer: number): Batch {
    const mesh = new THREE.InstancedMesh(geometry, material, most);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(most * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.layers.set(layer);
    this.group.add(mesh);
    return { mesh, seen: 0, count: 0 };
  }

  /** Finds the nearest missing cell within `reach`; returns its distance or Infinity. */
  private nearest(x: number, z: number, reach: number): number {
    let best = Infinity;
    for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
      if (this.cells.has(cellKey(i, j))) continue;
      const dx = Math.max(i * CELL - x, 0, x - (i + 1) * CELL), dz = Math.max(j * CELL - z, 0, z - (j + 1) * CELL), d = Math.sqrt(dx * dx + dz * dz);
      if (d < best && d < reach) { best = d; this.missing.i = i; this.missing.j = j; }
    }
    return best;
  }

  /** Adds cells the car gets near to, one per call unless they are close or `all` are wanted, and drops those left behind. */
  stream(x: number, z: number, all = false): void {
    for (let made = 0; ; made++) {
      const d = this.nearest(x, z, NEAR);
      if (d === Infinity || (!all && made > 0 && d > SURE)) break;
      this.add(this.missing.i, this.missing.j);
    }
    this.here.x = x;
    this.here.z = z;
    this.cells.forEach(this.forget);
  }

  private readonly forget = ({ i, j }: Cell, key: number): void => {
    if (Math.max(Math.abs((i + 0.5) * CELL - this.here.x), Math.abs((j + 0.5) * CELL - this.here.z)) < FORGET) return;
    this.solids.remove(key);
    this.order.splice(this.order.indexOf(this.cells.get(key)!), 1);
    this.cells.delete(key);
  };

  private add(i: number, j: number): void {
    const plants = plantCell(this.terrain, i, j), box = new THREE.Box3(), key = cellKey(i, j), corner = new THREE.Vector3();
    for (const p of plants) {
      const { h, r } = ball(p);
      box.expandByPoint(corner.set(p.x - r, p.y + h - r, p.z - r));
      box.expandByPoint(corner.set(p.x + r, p.y + h + r, p.z + r));
    }
    this.solids.add(key, plantSolids(plants));
    const cell: Cell = { i, j, plants, box, groups: this.sort(plants), away: 0 };
    this.cells.set(key, cell);
    this.order.push(cell);
  }

  private sort(plants: readonly Plant[]): Group[] {
    const { looks } = this, lists: Plant[][] = looks.map(() => []);
    for (const p of plants) {
      const { id } = SPECIES[p.species], first = looks.findIndex(({ species }) => species.includes(id));
      if (first < 0) continue;
      let pieces = 1;
      while (looks[first + pieces]?.piece === pieces) pieces++;
      lists[first + (pieces > 1 ? pieceOf(id, pieces, p) : 0)].push(p);
    }
    return lists.flatMap((list, look): Group[] => list.length ? [this.gather(look, list)] : []);
  }

  private gather(look: number, list: readonly Plant[]): Group {
    const { parts, perSize, to } = this.looks[look], count = list.length;
    const at = new Float32Array(count * 4), far = new Float32Array(count), tints = new Float32Array(count * 3);
    list.forEach((p, k) => {
      const s = SPECIES[p.species], { h, r } = ball(p);
      at.set([p.x, p.y + h, p.z, r], k * 4);
      far[k] = perSize ? Math.min(to, SMALLEST + perSize * p.size) : to;
      s.tint(p, tint);
      tints.set([tint.r, tint.g, tint.b], k * 3);
    });
    const matrices = parts.map((part) => {
      const m = new Float32Array(count * 16);
      list.forEach((p, k) => {
        part.place(p, stamp);
        stamp.updateMatrix();
        stamp.matrix.toArray(m, k * 16);
      });
      return m;
    });
    return { look, count, at, far, tint: tints, matrices };
  }

  /** Per frame: fills the batches with what the camera sees, then with what only casts a shadow. Counted loops: an iterator per group would be garbage. */
  update(x: number, z: number, frustum: THREE.Frustum): void {
    const { batches, bands, all, order, anchor, looks } = this, planes = frustum.planes;
    PLANT_EYE.value.set(x - anchor.x, z - anchor.z);
    for (let i = 0; i < all.length; i++) all[i].seen = all[i].count = 0;
    this.arrange(x, z);
    for (let pass = 0; pass < 2; pass++) for (let c = 0; c < order.length; c++) {
      const { box, groups, away: cell } = order[c];
      if (pass === 1 && cell > SHADOWS) break;
      const inView = frustum.intersectsBox(box);
      if (pass === 0 && !inView) continue;
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i], look = looks[g.look], parts = look.parts, starts = bands[g.look], at = g.at, far = g.far;
        if (pass === 1 && !look.shadow) continue;
        for (let k = 0; k < g.count; k++) {
          const px = at[k * 4], py = at[k * 4 + 1], pz = at[k * 4 + 2], r = at[k * 4 + 3], away = Math.sqrt((px - x) * (px - x) + (pz - z) * (pz - z));
          if (away > far[k] || (pass === 1 && away > SHADOWS)) continue;
          let seen = inView;
          for (let q = 0; q < 6 && seen; q++) seen = planes[q].normal.x * px + planes[q].normal.y * py + planes[q].normal.z * pz + planes[q].constant > -r;
          if (seen === (pass === 1)) continue;
          if (pass === 1) {
            // The middle of the shadow, and a sphere around all of it.
            const sx = px + CAST_X * r, sz = pz + CAST_Z * r, wide = r * 1.9;
            for (let q = 0; q < 6 && !seen; q++) seen = planes[q].normal.x * sx + planes[q].normal.y * (py - r * 0.5) + planes[q].normal.z * sz + planes[q].constant <= -wide;
            if (seen) continue;
          }
          let band = starts.length - 1;
          while (away < starts[band]) band--;
          for (let part = 0; part < parts.length; part++) this.put(batches[g.look][band][part], g.matrices[part], k, parts[part].tinted ? g.tint : null, pass === 0);
        }
      }
    }
    this.send(all, this.cold);
  }

  /** Fills the batches of the mirrors with what stands behind the car at (x, z), as the last update left the cells. */
  reflect(x: number, z: number, frustum: THREE.Frustum): void {
    const { behind, allBehind: all, order, looks } = this, planes = frustum.planes;
    for (let i = 0; i < all.length; i++) all[i].seen = all[i].count = 0;
    for (let c = 0; c < order.length && order[c].away < MIRRORED; c++) {
      const { box, groups } = order[c];
      if (!frustum.intersectsBox(box)) continue;
      for (let i = 0; i < groups.length; i++) {
        const { look, count, at, far, tint, matrices } = groups[i], parts = behind[look];
        if (parts.length === 0) continue;
        for (let k = 0; k < count; k++) {
          const px = at[k * 4], py = at[k * 4 + 1], pz = at[k * 4 + 2], r = at[k * 4 + 3], away = Math.sqrt((px - x) * (px - x) + (pz - z) * (pz - z));
          if (away > far[k] || r < away * SPECK) continue;
          let seen = true;
          for (let q = 0; q < 6 && seen; q++) seen = planes[q].normal.x * px + planes[q].normal.y * py + planes[q].normal.z * pz + planes[q].constant > -r;
          if (seen) for (let part = 0; part < parts.length; part++) this.put(parts[part], matrices[part], k, looks[look].parts[part].tinted ? tint : null, true);
        }
      }
    }
    this.send(all, this.coldBehind);
  }

  private send(batches: readonly Batch[], cold: boolean): void {
    for (let i = 0; i < batches.length; i++) {
      if (cold && batches[i].count === 0) this.put(batches[i], NOTHING, 0, null, true);
      const { mesh, seen, count } = batches[i];
      mesh.count = seen;
      mesh.visible = count > 0;
      if (count === 0) continue;
      mesh.position.copy(this.anchor);
      refresh(mesh.instanceMatrix, count * 16);
      refresh(mesh.instanceColor!, count * 3);
    }
  }

  /** Keeps the cells in order of distance; few change places from one frame to the next. */
  private arrange(x: number, z: number): void {
    const { order } = this;
    for (let k = 0; k < order.length; k++) {
      const cell = order[k], min = cell.box.min, max = cell.box.max, dx = Math.max(min.x - x, 0, x - max.x), dz = Math.max(min.z - z, 0, z - max.z);
      cell.away = Math.sqrt(dx * dx + dz * dz);
      let i = k;
      for (; i > 0 && order[i - 1].away > cell.away; i--) order[i] = order[i - 1];
      order[i] = cell;
    }
  }

  private put(b: Batch, from: Float32Array, k: number, colour: Float32Array | null, seen: boolean): void {
    if (b.count === b.mesh.instanceMatrix.count) return;
    const m = b.mesh.instanceMatrix.array as Float32Array, c = b.mesh.instanceColor!.array as Float32Array, o = b.count * 16;
    for (let i = 0; i < 16; i++) m[o + i] = from[k * 16 + i];
    m[o + 12] -= this.anchor.x;
    m[o + 14] -= this.anchor.z;
    if (colour) for (let i = 0; i < 3; i++) c[b.count * 3 + i] = colour[k * 3 + i];
    b.count++;
    if (seen) b.seen = b.count;
  }

  /** Frees the shapes; plants and solids stay. */
  dispose(): void {
    // The pictures for the cards were taken from these, which are never drawn here.
    for (const { parts } of this.looks) for (const { geometry } of parts) geometry.dispose();
    for (const { mesh } of this.all) {
      mesh.dispose();
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    for (const { mesh } of this.allBehind) mesh.dispose();
    this.batches = [];
    this.behind = [];
    this.all = this.allBehind = [];
    this.group.clear();
  }
}
