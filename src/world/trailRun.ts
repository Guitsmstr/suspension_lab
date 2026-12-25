/**
 * A drive in a trail world (the Cocora trial and the Paseo del Cocora) as
 * `main.ts` sees it: the world and the rules of one visit.
 */
import type * as THREE from 'three';
import type { ObstacleSampler, Vehicle } from '../vehicle/vehicle';
import type { Mood } from './environment';
import { streamEarsInto, type StreamHearer } from '../audio/streamField';
import type { Minimap } from '../render/minimap';
import type { TrialHud } from '../ui/trialHud';
import { CocoraWorld } from './cocora/cocoraWorld';
import { valleyMood } from './cocora/light';
import { TrialDirector } from './cocora/trial';
import type { TrialGate } from './cocora/trialGeometry';
import type { CocoraTerrain } from './cocora/terrain';
import type { WheelEffects } from './cocora/wheelEffects';
import { COCORA_TRACK } from './cocora/route';
import { enforceTrackBounds } from './track';

export interface TrailWorld {
  readonly group: THREE.Group;
  readonly terrain: Pick<CocoraTerrain, 'heightAt' | 'normalAt' | 'surfaceInfoAt'>;
  readonly obstacles: ObstacleSampler;
  readonly bounds: number;
  readonly effects: WheelEffects;
  readonly reduced: boolean;
  setReduced(reduced: boolean): void;
  clearVisit(): void;
}

/** What a run needs from the game around it. */
export interface TrailHost {
  readonly vehicle: Vehicle;
  readonly camera: THREE.PerspectiveCamera;
  /** Puts the car at rest at a place; it settles there while the game is stopped. */
  park(x: number, z: number, yaw: number): void;
  snapCamera(): void;
}

export interface TrailRun {
  readonly world: TrailWorld;
  readonly mood: Mood;
  readonly ears: StreamHearer;
  /** Openness to the wind where the car is [0, 1]. */
  readonly exposure: number;
  /** A reset is followed by the start countdown. */
  readonly countdown: boolean;
  /** The car is being placed: the simulation waits. */
  readonly busy: boolean;
  readonly gate: TrialGate | null;
  setMinimap(minimap: Minimap): void;
  /** A clean run from the start, or from a chapter where there are chapters. */
  start(chapter: number): void;
  /** The player's reset. */
  restart(): void;
  carChanged(): void;
  /** Before each physics step: handles a fall and returns whether the step must be skipped. */
  recoverFall(): boolean;
  /** After each physics step. */
  step(dt: number, priorResets: number, throttle: number, brake: number, counting: boolean): void;
  /** Once per frame. `paused` while the simulation is stopped. */
  frame(dt: number, paused: boolean): void;
  /** Lists the land that `camera` sees, for worlds that draw only what is in view. */
  reflect?(camera: THREE.Camera): void;
}

/** A car this far under the ground has left the world [m]. */
export const FALL_DEPTH = 30;

export function hasFallen(vehicle: Vehicle, terrain: TrailWorld['terrain']): boolean {
  const p = vehicle.position;
  return p.y < terrain.heightAt(p.x, p.z) - FALL_DEPTH;
}

export function stepEffects(effects: WheelEffects, dt: number, vehicle: Vehicle): void {
  const q = vehicle.quaternion;
  effects.step(dt, vehicle.trailWheels, 2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y), vehicle.cornerStates);
}

/** The seven-section trial of the Cocora valley. */
export class CocoraRun implements TrailRun {
  readonly world: CocoraWorld;
  readonly mood: Mood;
  readonly ears = streamEarsInto;
  readonly exposure = 0;
  readonly countdown = true;
  readonly busy = false;
  readonly trial = new TrialDirector();

  constructor(private readonly host: TrailHost, renderer: THREE.WebGLRenderer, reduced: boolean, private readonly hud: TrialHud) {
    this.world = new CocoraWorld(reduced);
    this.mood = valleyMood(renderer);
  }

  get gate(): TrialGate | null {
    return this.trial.nextGate;
  }

  setMinimap(minimap: Minimap): void {
    minimap.setRoute(this.world.route, COCORA_TRACK.width);
  }

  start(): void {
    const { x, z, yaw } = this.world.spawn;
    this.host.park(x, z, yaw);
    this.trial.start(x, z);
    this.hud.update(this.trial);
  }

  restart(): void {
    this.host.vehicle.reset();
    this.respawned(true);
  }

  carChanged(): void {
    this.world.clearVisit();
    this.start();
    this.host.snapCamera();
  }

  recoverFall(): boolean {
    const { vehicle } = this.host;
    if (!hasFallen(vehicle, this.world.terrain)) return false;
    vehicle.reset();
    this.respawned(false);
    return true;
  }

  step(dt: number, priorResets: number, throttle: number, brake: number, counting: boolean): void {
    const { vehicle } = this.host, p = vehicle.position, bound = this.world.bounds;
    if (vehicle.resetCount !== priorResets) {
      this.respawned(false);
    } else if (Math.abs(p.x) > bound || Math.abs(p.z) > bound) {
      enforceTrackBounds(vehicle, bound);
      this.trial.invalidate(p.x, p.z);
    } else {
      this.trial.step(p.x, p.z, Math.hypot(vehicle.velocity.x, vehicle.velocity.z), throttle, brake, counting);
      if (!counting) stepEffects(this.world.effects, dt, vehicle);
    }
  }

  frame(dt: number, paused: boolean): void {
    const { vehicle } = this.host;
    if (paused) this.trial.anchor(vehicle.position.x, vehicle.position.z);
    this.hud.update(this.trial);
    this.world.animate(dt, vehicle.position.x, vehicle.position.z, vehicle.trailWheels);
    this.world.effects.render();
  }

  private respawned(deliberate: boolean): void {
    const p = this.host.vehicle.position;
    this.world.effects.clear(false);
    this.trial.respawn(p.x, p.z, deliberate);
    this.host.snapCamera();
  }
}
