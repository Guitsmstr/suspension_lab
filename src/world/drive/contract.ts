/**
 * What the streaming, scenery and drive rules build on. x runs east, z runs
 * south, y up [m]; yaw is the heading atan2(dx, dz), as for every vehicle.
 */
import type { Vector3 } from 'three';
import type { Projection } from '../cocora/route';
import type { TrailSurfaceInfo } from '../surface';
import type { Curve } from './curve';

export type { Projection, TrailSurfaceInfo };

/** What grows and lies at a place, as smooth overlapping shares in [0, 1]. */
export interface Biome {
  /** Grazed hill grass. */
  pasture: number;
  /** Wax palms, scattered over pasture and valley floor. */
  palms: number;
  /** Cloud forest; ravines carry it down into the pasture. */
  forest: number;
  /** High moor with frailejones. */
  moor: number;
  /** River stones: beds and cobble bars. */
  stones: number;
  /** Bare rock: ledges and outcrops. */
  rock: number;
  /** Damp ground, for mud, moss and dark soil. */
  wet: number;
  /** Level alluvial ground of the wide valleys. */
  floor: number;
  /** How often mist lies here. */
  mist: number;
}

export interface Fall { /** Lip, in metres from the source. */ readonly s: number; readonly drop: number }

/** A stream from source to mouth. Every array has one entry per knot of `curve`. */
export interface Stream {
  readonly name: string;
  readonly curve: Curve;
  /** Water level before the falls are taken off: read it with `streamLevel`. */
  readonly still: Float64Array;
  /** Half width of the water [m]. */
  readonly half: Float64Array;
  /** Width of the cobble bar on each side [m]. */
  readonly stones: Float64Array;
  /** Depth in midstream [m]. */
  readonly depth: number;
  readonly falls: readonly Fall[];
}

export interface Pond { readonly x: number; readonly z: number; readonly radius: number; readonly level: number; readonly depth: number }

/** Place on the trail; `yaw` faces the way of travel. */
export interface TrailPoint { x: number; y: number; z: number; yaw: number; halfWidth: number }

/** The ground as physics and meshes see it. */
export interface DriveGround {
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: Vector3): Vector3;
  surfaceInfoAt(x: number, z: number, out: TrailSurfaceInfo): void;
  /** Nearest trail within `TRAIL_REACH`; `span` is -1 and `distanceSq` Infinity beyond it. */
  project(x: number, z: number, out: Projection): void;
}

export interface Chapter {
  readonly id: string;
  /** UI name, in Spanish. */
  readonly name: string;
  /** Distance where it starts [m]. */
  readonly start: number;
  /** Level places to put the car, in metres along the trail; the first opens the chapter. */
  readonly spawns: readonly number[];
  /** Usual density of the mist and openness to wind and sky [0, 1]. */
  readonly mist: number;
  readonly exposure: number;
}
