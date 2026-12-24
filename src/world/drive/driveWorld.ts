import * as THREE from 'three';
import { compileAhead } from '../../render/compileAhead';
import type { TrailWheelSample } from '../../vehicle/vehicle';
import { AIR } from '../cocora/air';
import { GrassField } from '../cocora/grass';
import { valleyMood } from '../cocora/light';
import { texturesArrived } from '../cocora/textures';
import { WheelEffects } from '../cocora/wheelEffects';
import type { Environment, Mood } from '../environment';
import { SolidStore } from '../solids';
import { AirView } from './airView';
import { GPU } from './blockUpload';
import { CARD_EYE, groveField, singleField, type CardField } from './cardsView';
import { clearSight } from './dissolve';
import { FencesView } from './fencesView';
import { DRIVE_GRASS } from './driveGrass';
import { DriveSky } from './driveSky';
import { FordWaves } from './fordWaves';
import { GroundView } from './groundView';
import { bakeImpostors, type Impostors } from './impostors';
import { JobPool } from './jobPool';
import { newHit } from './curve';
import { DRIVE_LENGTH, trailIndex } from './route';
import { driveSoil, newSoil } from './soil';
import { LandmarksView } from './landmarksView';
import { buildLooks, loadScans, type Scans } from './looks';
import { PlantsView } from './plantsView';
import { DriveTerrain } from './terrain';
import { TrailView } from './trailView';
import { WaterView } from './waterView';
import { PlantWindow, TravellingShade } from './windows';

/** A part of the world that asks for its next piece. */
interface Streamed {
  /** Metres left until a missing piece is needed at (x, z), or Infinity. */
  urgency(x: number, z: number): number;
  fetch(pool: JobPool): void;
}

/** The car stays on the detailed part of the land [m]. */
export const DRIVE_BOUND = 2900;
/** The drawing is measured from a point near the car, moved when the car gets this far from it [m]. */
const ANCHOR_STEP = 256;
/** Time a frame may spend on taking in finished work [ms], and the most pieces of it: each one is also work for the card. */
const INTAKE = 1.6, PIECES = 3;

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
  private readonly growth = new PlantsView(this.terrain, this.obstacles, this.anchor);
  private readonly fences = new FencesView(this.terrain, this.obstacles);
  private readonly landmarks = new LandmarksView(this.obstacles);
  private readonly groves = groveField();
  private readonly waves = new FordWaves(this.terrain);
  private readonly water = new WaterView(this.terrain, this.waves.wakes);
  private readonly sky = new DriveSky();
  private readonly air = new AirView();
  private singles: readonly CardField[] = [];
  private impostors?: Impostors;
  private scans?: Scans;
  private renderer?: THREE.WebGLRenderer;
  /** Everything that is fetched as the car moves on. */
  private readonly streams: Streamed[] = [this.ground, this.trail, this.plants, this.shade, this.water, this.groves, this.sky];
  private preparing = 0;
  /** False while a place is being prepared: the car's old place must not ask for pieces then. */
  private ready = false;
  private gone = false;
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private warmed = false;

  constructor(private isReduced: boolean) {
    this.group.name = 'drive-world';
    this.group.visible = false;
    this.pool = new JobPool(typeof Worker === 'undefined' ? 0 : Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 2)));
    this.pool.own('tile', this.ground);
    this.pool.own('piece', this.trail);
    this.pool.own('length', this.trail);
    this.pool.own('plants', this.plants);
    this.pool.own('shade', this.shade);
    this.pool.own('groves', this.groves);
    this.pool.own('reach', this.water);
    this.pool.own('stream', this.water);
    this.pool.own('relief', this.sky);
    this.detail.name = 'drive-detail';
    this.group.add(this.growth.group, this.fences.group, this.landmarks.group, this.trail.group, this.ground.group, this.groves.group, this.water.group, this.sky.group, this.detail);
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
    if (this.scans) void this.dress(this.scans);
  }

  /** Shapes of the plants at this level, and the pictures of them for afar. */
  private async dress(scans: Scans): Promise<void> {
    const level = this.isReduced, looks = buildLooks(level, scans);
    this.growth.setLooks(looks);
    this.fences.setLevel(this.reduced);
    this.landmarks.setLevel(this.reduced);
    // The shapes ask for their textures: only then is there something to wait for, and to picture.
    await texturesArrived();
    if (!this.renderer || level !== this.isReduced || this.gone) return;
    this.warmed = false;
    this.impostors?.dispose();
    this.impostors = bakeImpostors(this.renderer, looks);
    for (const old of this.singles) {
      old.dispose();
      old.group.removeFromParent();
      this.streams.splice(this.streams.indexOf(old), 1);
    }
    this.singles = [singleField(looks, this.impostors), singleField(looks, this.impostors, true)];
    for (const field of this.singles) {
      this.pool.own(field.kind, field);
      this.streams.push(field);
      this.group.add(field.group);
    }
  }

  private buildDetail(): void {
    const { terrain, soil } = this;
    this.effects = new WheelEffects(this.isReduced, {
      heightAt: (x, z) => terrain.heightAt(x, z),
      soilAt: (x, z, out) => { driveSoil(x, z, soil); Object.assign(out, soil); },
    }, this.dirt, this.shade);
    this.grass = new GrassField(this.plants, this.isReduced, this.shade, DRIVE_GRASS(this.isReduced));
    this.sky.build(this.isReduced);
    this.detail.add(this.grass.group, this.effects.group);
  }

  /** Hands out the most urgent job; returns whether there was one. */
  private order(x: number, z: number): boolean {
    let first: Streamed | null = null, least = Infinity;
    for (const part of this.streams) {
      const u = part.urgency(x, z);
      if (u < least) { least = u; first = part; }
    }
    first?.fetch(this.pool);
    return first !== null;
  }

  private locate(x: number, z: number): void {
    this.nearest.nearest(x, z, this.hit);
    if (this.hit.curve >= 0) this.trail.s = this.hit.s % DRIVE_LENGTH;
  }

  /** Makes everything around (x, z) ready to be seen. */
  async prepare(x: number, z: number): Promise<void> {
    const call = ++this.preparing;
    this.ready = false;
    if (!this.scans) {
      const scans = await loadScans();
      if (!this.scans) await this.dress(this.scans = scans);
    }
    this.locate(x, z);
    if (call === this.preparing) {
      this.growth.stream(x, z, true);
      this.fences.stream(this.trail.s, true);
      this.landmarks.stream(x, z, true);
      this.waves.follow(this.trail.s, true);
    }
    // A later call takes over: this one then ends without waiting for its place.
    while (call === this.preparing) {
      while (this.pool.room && this.order(x, z));
      if (this.pool.pending === 0) break;
      await this.pool.arrival();
      while (this.pool.collect());
    }
    if (call !== this.preparing) return;
    this.arrange(1e3, x, z);
    this.air.jump(this.trail.s, this.sky);
    this.ready = true;
  }

  /** Compiles the shaders that the world has not used yet: on the road it would have to wait for them. */
  async warm(camera: THREE.Camera): Promise<void> {
    const { renderer, group } = this, scene = group.parent;
    if (!renderer || this.warmed || !(scene instanceof THREE.Scene)) return;
    this.warmed = true;
    await compileAhead(renderer, group, camera, scene);
  }

  /** Puts the drawing around the car. */
  private arrange(dt: number, x: number, z: number): void {
    const { anchor } = this;
    if (Math.abs(x - anchor.x) > ANCHOR_STEP || Math.abs(z - anchor.z) > ANCHOR_STEP) anchor.set(Math.round(x / 64) * 64, 0, Math.round(z / 64) * 64);
    this.shade.follow(x, z);
    this.ground.update(dt, x, z, this.frustum);
    this.trail.update(dt, x, z, this.frustum);
    CARD_EYE.value.set(x, z);
    this.water.update(x, z);
    this.growth.update(x, z, this.frustum);
    this.groves.update(x, z, this.frustum);
    for (const field of this.singles) field.update(x, z, this.frustum);
  }

  /** Lists what a mirror shows: the land behind the car at (x, z) as the last frame left it. */
  reflect(camera: THREE.Camera, x: number, z: number): void {
    if (!this.ready) return;
    this.look(camera, x, this.terrain.heightAt(x, z), z);
    const { frustum } = this;
    this.ground.reflect(x, z, frustum);
    this.trail.reflect(frustum);
    this.growth.reflect(x, z, frustum);
    this.groves.reflect(x, z, frustum);
    for (const field of this.singles) field.reflect(x, z, frustum);
  }

  /** What the camera sees, and where the car at (x, y, z) is for it. */
  private look(camera: THREE.Camera, x: number, y: number, z: number): void {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    clearSight(camera, x, y + 1, z);
  }

  animate(dt: number, x: number, z: number, _speed: number, wheels: readonly Readonly<TrailWheelSample>[], camera: THREE.Camera): void {
    if (!this.ready) return;
    this.locate(x, z);
    const { pool } = this, start = performance.now();
    for (let n = 0; n < PIECES && performance.now() - start < INTAKE && pool.collect(); n++);
    while (pool.room && this.order(x, z));
    this.growth.stream(x, z);
    this.fences.stream(this.trail.s);
    this.landmarks.stream(x, z);
    this.waves.follow(this.trail.s);
    AIR.airTime.value += dt;
    this.air.follow(dt, this.trail.s, this.sky);
    const y = this.terrain.heightAt(x, z);
    this.look(camera, x, y, z);
    this.arrange(dt, x, z);
    this.fences.update(dt, this.anchor);
    this.waves.animate(dt, wheels);
    this.grass.follow(x, z, wheels, this.frustum, y);
  }

  clearVisit(): void {
    this.effects.clear(true);
  }

  mood(renderer: THREE.WebGLRenderer): Mood {
    this.renderer = GPU.renderer = renderer;
    return mood ??= valleyMood(renderer);
  }

  /** Light on the car, which has no part in the shaders of the land; `applyMood` puts another world's light back. */
  relight(env: Environment, scene: THREE.Scene, renderer: THREE.WebGLRenderer): void {
    if (this.ready && mood) this.air.relight(env, scene, renderer, mood);
  }

  dispose(): void {
    this.gone = true;
    GPU.renderer = null;
    this.air.restore();
    this.sky.dispose();
    this.pool.dispose();
    this.ground.dispose();
    this.trail.dispose();
    this.shade.texture.dispose();
    this.plants.texture.dispose();
    this.growth.dispose();
    this.fences.dispose();
    this.landmarks.dispose();
    this.groves.dispose();
    this.water.dispose();
    this.waves.dispose();
    for (const field of this.singles) field.dispose();
    this.impostors?.dispose();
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
