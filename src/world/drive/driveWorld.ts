import * as THREE from 'three';
import type { TrailWheelSample } from '../../vehicle/vehicle';
import { AIR } from '../cocora/air';
import { GrassField } from '../cocora/grass';
import { valleyMood } from '../cocora/light';
import { buildCocoraSky } from '../cocora/sky';
import { WheelEffects } from '../cocora/wheelEffects';
import type { Mood } from '../environment';
import { SolidStore } from '../solids';
import { GroundView } from './groundView';
import { JobPool } from './jobPool';
import { newHit } from './curve';
import { DRIVE_LENGTH, trailIndex } from './route';
import { driveSoil, newSoil } from './soil';
import { DriveTerrain } from './terrain';
import { TrailView } from './trailView';
import { PlantWindow, TravellingShade } from './windows';

/** The car stays on the detailed part of the land [m]. */
export const DRIVE_BOUND = 2900;
/** The drawing is measured from a point near the car, moved when the car gets this far from it [m]. */
const ANCHOR_STEP = 256;
/** Time a frame may spend on taking in finished work [ms]. */
const INTAKE = 1.6;

/** Its environment map outlives the visits. */
let mood: Mood | undefined;

/** The Paseo del Cocora around the car: made in pieces as it drives, and forgotten behind it. */
export class DriveWorld {
  readonly group = new THREE.Group();
  readonly terrain = new DriveTerrain();
  readonly obstacles = new SolidStore();
  readonly bounds = DRIVE_BOUND;
  effects!: WheelEffects;
  private readonly pool: JobPool;
  private readonly anchor = new THREE.Vector3();
  private readonly shade = new TravellingShade();
  private readonly plants = new PlantWindow();
  private readonly ground = new GroundView(this.shade, this.anchor);
  private readonly trail = new TrailView(this.shade, this.anchor);
  private readonly detail = new THREE.Group();
  private readonly dirt = { value: 0 };
  private grass!: GrassField;
  private readonly soil = newSoil();
  private readonly nearest = trailIndex(400, 64);
  private readonly hit = newHit();
  private s = 0;
  private preparing = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();

  constructor(private isReduced: boolean) {
    this.group.name = 'drive-world';
    this.group.visible = false;
    this.pool = new JobPool(typeof Worker === 'undefined' ? 0 : Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 2)));
    this.pool.own('tile', this.ground);
    this.pool.own('piece', this.trail);
    this.pool.own('length', this.trail);
    this.pool.own('plants', this.plants);
    this.pool.own('shade', this.shade);
    this.detail.name = 'drive-detail';
    this.group.add(this.trail.group, this.ground.mesh, this.detail);
    this.buildDetail();
  }

  get reduced(): boolean {
    return this.isReduced;
  }

  setReduced(reduced: boolean): void {
    if (reduced === this.isReduced) return;
    this.isReduced = reduced;
    disposeTree(this.detail);
    this.detail.clear();
    this.buildDetail();
  }

  private buildDetail(): void {
    const { terrain, soil } = this;
    this.effects = new WheelEffects(this.isReduced, {
      heightAt: (x, z) => terrain.heightAt(x, z),
      soilAt: (x, z, out) => { driveSoil(x, z, soil); Object.assign(out, soil); },
    }, this.dirt, this.shade);
    this.grass = new GrassField(this.plants, this.isReduced, this.shade);
    this.detail.add(this.grass.group, buildCocoraSky(this.isReduced), this.effects.group);
  }

  /** Hands out the most urgent job; returns whether there was one. */
  private order(x: number, z: number): boolean {
    const { ground, trail, plants, shade, pool } = this;
    const a = ground.urgency(x, z), b = trail.urgency(this.s), c = plants.urgency(x, z), d = shade.urgency(x, z), least = Math.min(a, b, c, d);
    if (least === Infinity) return false;
    if (least === a) ground.fetch(pool);
    else if (least === b) trail.fetch(pool);
    else if (least === c) plants.fetch(pool);
    else shade.fetch(pool);
    return true;
  }

  private locate(x: number, z: number): void {
    this.nearest.nearest(x, z, this.hit);
    if (this.hit.curve >= 0) this.s = this.hit.s % DRIVE_LENGTH;
  }

  /** Makes everything around (x, z) ready to be seen. */
  async prepare(x: number, z: number): Promise<void> {
    const call = ++this.preparing;
    this.locate(x, z);
    // A later call takes over: this one then ends without waiting for its place.
    while (call === this.preparing) {
      while (this.pool.room && this.order(x, z));
      if (this.pool.pending === 0) break;
      await this.pool.arrival();
      while (this.pool.collect());
    }
    if (call === this.preparing) this.arrange(1e3, x, z);
  }

  /** Puts the drawing around the car. */
  private arrange(dt: number, x: number, z: number): void {
    const { anchor } = this;
    if (Math.abs(x - anchor.x) > ANCHOR_STEP || Math.abs(z - anchor.z) > ANCHOR_STEP) anchor.set(Math.round(x / 64) * 64, 0, Math.round(z / 64) * 64);
    this.shade.follow(x, z);
    this.ground.update(dt, x, z, this.frustum);
    this.trail.update(dt, this.s, this.frustum);
  }

  animate(dt: number, x: number, z: number, _speed: number, wheels: readonly Readonly<TrailWheelSample>[], camera: THREE.Camera): void {
    this.locate(x, z);
    const { pool } = this, start = performance.now();
    while (pool.collect() && performance.now() - start < INTAKE);
    while (pool.room && this.order(x, z));
    AIR.airTime.value += dt;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.arrange(dt, x, z);
    this.grass.follow(x, z, wheels);
  }

  clearVisit(): void {
    this.effects.clear(true);
  }

  mood(renderer: THREE.WebGLRenderer): Mood {
    return mood ??= valleyMood(renderer);
  }

  dispose(): void {
    this.pool.dispose();
    this.ground.dispose();
    this.trail.dispose();
    this.shade.texture.dispose();
    this.plants.texture.dispose();
    disposeTree(this.detail);
    this.group.removeFromParent();
  }
}

/** Frees the GPU side of a discarded subtree. */
function disposeTree(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (object instanceof THREE.InstancedMesh) object.dispose();
    const { geometry, material } = object as THREE.Mesh;
    geometry?.dispose();
    for (const m of Array.isArray(material) ? material : material ? [material] : []) m.dispose();
  });
}
