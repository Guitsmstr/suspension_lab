/**
 * One visit to the Paseo del Cocora: places the car, follows its progress and
 * feeds the HUD. Loaded with the world, only when the drive is chosen.
 */
import * as THREE from 'three';
import { loopEarsInto } from '../../audio/loopStreams';
import type { Minimap } from '../../render/minimap';
import type { Solid } from '../../vehicle/solidContacts';
import type { DriveHud } from '../../ui/driveHud';
import type { TrackLoading } from '../../ui/trackLoading';
import type { SettingsStore } from '../../ui/settings';
import type { Mood } from '../environment';
import { enforceTrackBounds } from '../track';
import { hasFallen, stepEffects, type TrailHost, type TrailRun } from '../trailRun';
import { CHAPTERS, chapterAt } from './chapters';
import type { Projection, TrailSurfaceInfo } from './contract';
import { DriveProgress, safeSpot, type Spot } from './driveProgress';
import { DriveWorld } from './driveWorld';
import { DRIVE_LENGTH, drivePoint } from './route';

/** Half length and half width of the footprint a respawn must find level [m], and the slopes it accepts. */
const REACH = 1.3, SPREAD = 0.75, MAX_PITCH = 0.18, MAX_ROLL = 0.12;
/** Room kept from trunks, posts and boulders [m]. */
const CLEARANCE = 2.2;
/** Seconds upside down and at rest before the HUD offers a reset. */
const ROOF_AFTER = 1.5;
const MAP_SPACING = 8;

export interface DriveParts {
  readonly hud: DriveHud;
  readonly loading: TrackLoading;
  readonly settings: SettingsStore;
  /** A short message over the HUD. */
  readonly notice: (text: string) => void;
  /** The world could not be prepared. */
  readonly failed: (error: unknown) => void;
}

export class DriveRun implements TrailRun {
  readonly world: DriveWorld;
  readonly mood: Mood;
  readonly ears = loopEarsInto;
  readonly countdown = false;
  readonly gate = null;
  busy = false;
  exposure = 0;
  readonly progress = new DriveProgress(DRIVE_LENGTH);
  /** Chapter on the HUD; -1 until the run is under way. */
  private chapter = -1;
  private onRoof = 0;
  /** Only the latest placement may finish. */
  private job = 0;
  private readonly spot: Spot = { s: 0, o: 0 };
  private readonly point = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 };
  private readonly at: Projection = { s: 0, o: 0, distanceSq: 0, halfWidth: 0, span: 0 };
  private readonly solids: Solid[] = new Array(8);
  private readonly surface: TrailSurfaceInfo = { kind: 'gravel', mu: 1, rolling: 0, waterDrag: 0, depth: 0, groundY: 0 };

  constructor(private readonly host: TrailHost, renderer: THREE.WebGLRenderer, reduced: boolean, private readonly parts: DriveParts) {
    this.world = new DriveWorld(reduced);
    this.mood = this.world.mood(renderer);
    parts.hud.setChapters(CHAPTERS.map((c) => c.start / DRIVE_LENGTH));
  }

  /** Loads the ground of the start, before the world is shown. */
  prepare(): Promise<void> {
    drivePoint(CHAPTERS[0].spawns[0], 0, this.point);
    return this.world.prepare(this.point.x, this.point.z);
  }

  setMinimap(minimap: Minimap): void {
    minimap.setLoop(Array.from({ length: Math.ceil(DRIVE_LENGTH / MAP_SPACING) }, (_, i) =>
      drivePoint(i * MAP_SPACING, 0, { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 })));
  }

  /** Name, distance and height of every chapter, for the chapter menu. */
  chapters(): { name: string; km: number; height: number }[] {
    return CHAPTERS.map(({ name, start }) => ({
      name, km: start / 1000, height: drivePoint(start, 0, this.point).y,
    }));
  }

  /** Chapter and distance, for the pause menu. */
  where(): { chapter: string; km: number } {
    return { chapter: CHAPTERS[chapterAt(this.progress.s)].name, km: this.progress.s / 1000 };
  }

  /** Place and heading of the trail at metre `s` of the lap. */
  pointAt(s: number): Readonly<{ x: number; y: number; z: number; yaw: number }> {
    return drivePoint(s, 0, this.point);
  }

  start(chapter: number): void {
    const s = CHAPTERS[chapter].spawns[0];
    this.progress.start(s);
    this.chapter = -1;
    // Choosing a later chapter counts as reaching it; starting over forgets nothing.
    if (chapter > 0) this.parts.settings.set('chapter', chapter);
    this.parts.hud.hideCard();
    this.world.clearVisit();
    void this.place(s, 1, () => this.progress.start(this.spot.s));
  }

  restart(): void {
    this.world.effects.clear(false);
    void this.place(this.progress.resetTarget(), -1, () => this.progress.placed(this.spot.s));
  }

  carChanged(): void {
    this.world.effects.clear(true);
    void this.place(this.progress.s, -1, () => this.progress.placed(this.spot.s));
  }

  recoverFall(): boolean {
    if (!this.busy && hasFallen(this.host.vehicle, this.world.terrain)) this.restart();
    return this.busy;
  }

  step(dt: number, priorResets: number): void {
    const { vehicle } = this.host;
    if (vehicle.resetCount !== priorResets) {
      this.restart();
      return;
    }
    enforceTrackBounds(vehicle, this.world.bounds);
    stepEffects(this.world.effects, dt, vehicle);
  }

  frame(dt: number, paused: boolean): void {
    const { vehicle, camera } = this.host, p = vehicle.position, q = vehicle.quaternion;
    if (!paused && !this.busy) this.follow(dt);
    this.parts.hud.update(dt, !paused);
    const here = CHAPTERS[chapterAt(this.progress.s)];
    this.parts.hud.progress(this.progress.s / DRIVE_LENGTH, this.progress.driven, this.progress.left, here.name);
    this.exposure = here.exposure;
    // While placing, the world is loading somewhere else: the old place must not pull it back.
    if (!this.busy) this.world.animate(dt, p.x, p.z, Math.hypot(vehicle.velocity.x, vehicle.velocity.z), vehicle.trailWheels, camera);
    this.world.effects.render();
    const roof = 1 - 2 * (q.x * q.x + q.z * q.z) < 0.3 && vehicle.velocity.lengthSq() < 1;
    const before = this.onRoof;
    this.onRoof = roof && !paused ? before + dt : 0;
    if (before < ROOF_AFTER && this.onRoof >= ROOF_AFTER) this.parts.notice('Pulsa R para volver al camino');
  }

  reflect(camera: THREE.Camera): void {
    const { x, z } = this.host.vehicle.position;
    this.world.reflect(camera, x, z);
  }

  dispose(): void {
    this.job++;
    this.world.dispose();
  }

  private follow(dt: number): void {
    const { vehicle } = this.host, p = vehicle.position, q = vehicle.quaternion, at = this.at;
    this.world.terrain.project(p.x, p.z, at);
    const upright = 1 - 2 * (q.x * q.x + q.z * q.z) > 0.6;
    this.progress.update(at.span < 0 ? NaN : at.s, upright && Math.abs(at.o) < at.halfWidth + 1.5);
    const chapter = chapterAt(this.progress.s);
    // The card waits for the car to move off, then greets every new chapter.
    if (chapter === this.chapter || (this.chapter < 0 && (dt <= 0 || vehicle.velocity.lengthSq() < 0.25))) return;
    if (this.chapter >= 0) this.parts.settings.set('chapter', chapter);
    this.chapter = chapter;
    this.parts.hud.showCard(chapter, CHAPTERS[chapter].name);
  }

  /** Holds the simulation, loads the ground around the target and parks the car on a safe spot. */
  private async place(target: number, direction: 1 | -1, placed: () => void): Promise<void> {
    const job = ++this.job;
    this.busy = true;
    this.parts.loading.wait('Preparando el camino…');
    try {
      drivePoint(target, 0, this.point);
      await this.world.prepare(this.point.x, this.point.z);
      await this.world.warm(this.host.camera);
    } catch (error) {
      if (job === this.job) this.parts.failed(error);
      return;
    }
    if (job !== this.job) return;
    safeSpot(target, direction, DRIVE_LENGTH, this.judge, this.spot);
    const { x, z, yaw } = drivePoint(this.spot.s, this.spot.o, this.point);
    this.busy = false;
    this.onRoof = 0;
    this.parts.loading.hide();
    this.host.park(x, z, yaw);
    placed();
    this.host.snapCamera();
  }

  /** 0 for level, dry, clear ground; more the worse it is. */
  private readonly judge = (s: number, o: number): number => {
    const { terrain, obstacles } = this.world;
    const { x, z, yaw } = drivePoint(s, o, this.point);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const front = terrain.heightAt(x + fx * REACH, z + fz * REACH), back = terrain.heightAt(x - fx * REACH, z - fz * REACH);
    const left = terrain.heightAt(x + fz * SPREAD, z - fx * SPREAD), right = terrain.heightAt(x - fz * SPREAD, z + fx * SPREAD);
    const pitch = Math.abs(front - back) / (2 * REACH), roll = Math.abs(left - right) / (2 * SPREAD);
    // A bump or a hole under the middle of the car, beyond the plane of its ends.
    const middle = Math.abs(terrain.heightAt(x, z) - (front + back) / 2);
    terrain.surfaceInfoAt(x, z, this.surface);
    return Math.max(0, pitch - MAX_PITCH) * 10 + Math.max(0, roll - MAX_ROLL) * 10 + Math.max(0, middle - 0.15) * 5
      + (this.surface.depth > 0 ? 10 : 0) + (obstacles.solids?.query(x, z, CLEARANCE, this.solids) ? 20 : 0);
  };
}
