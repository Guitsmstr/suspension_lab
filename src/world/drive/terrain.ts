import type { Vector3 } from 'three';
import { MATERIALS } from '../cocora/materials';
import { NORMAL_SPACING, smooth, valueNoise } from '../cocora/route';
import type { TrailSurfaceInfo } from '../surface';
import type { Biome, DriveGround, Projection } from './contract';
import { newHit, type CurveHit } from './curve';
import { featureRelief, featureSurface, featureTracks } from './features';
import { biomeAt, landHeight } from './land';
import { ROUTE_STEP } from './routeFormat';
import { TRAIL_REACH, WIDEST_HALF, drivePoint, fords, trail, trailBank, trailHalfWidth, trailIndex, trailLevel } from './route';
import { stonesAt, waterAt } from './water';

/**
 * Width of the cut or fill beside the trail [m]. It ends before the centre
 * of the tightest bend, so the ground there belongs to one side only.
 */
export const SHOULDER = 3.6;

/** Wheel tracks: distance from the centreline, half width of the floor, width of the walls, depth [m]. */
const TRACK = 0.70, FLOOR = 0.09, WALL = 0.30, DEPTH = 0.075;
/** Grip and drag of grass beside the trail, and of wet clay on it. */
const GRASS = { mu: 0.56, rolling: 0.045 }, CLAY = { mu: 0.56, rolling: 0.036 };

/** Share of ford and of damp clay at each knot of the trail. */
const ford = new Float64Array(trail.x.length), damp = new Float64Array(trail.x.length);
{
  const n = ford.length, at = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 };
  const biome: Biome = { pasture: 0, palms: 0, forest: 0, moor: 0, stones: 0, rock: 0, wet: 0, floor: 0, mist: 0 };
  for (let i = 0; i < n; i++) {
    drivePoint(i * ROUTE_STEP, 0, at);
    biomeAt(at.x, at.z, biome);
    damp[i] = smooth((biome.wet - 0.15) / 0.5);
  }
  for (const f of fords) for (let k = -5; k <= 5; k++) {
    const i = trail.knot(Math.round(f.s / ROUTE_STEP) + k);
    ford[i] = Math.max(ford[i], smooth((26 - Math.abs(k) * ROUTE_STEP) / 14));
  }
}

/** Bed of the trail with its wheel tracks, before obstacles, `o` metres left of the centreline; `tracks` is the share left of them. */
export function trailHeight(s: number, o: number, tracks = 1): number {
  const wet = trail.value(ford, s), side = o < 0 ? -o : o;
  // Tracks wander, deepen where the clay is damp, and are washed out at fords.
  const wander = (valueNoise(s / 9, 3.5) - 0.5) * 0.16, d = side - TRACK - (o < 0 ? -wander : wander);
  const worn = (0.55 + 0.9 * valueNoise(s / 23, o < 0 ? 7.5 : 8.5)) * (0.7 + 0.6 * trail.value(damp, s)) * (1 - 0.85 * wet);
  const rut = tracks * DEPTH * worn * smooth((FLOOR + WALL - (d < 0 ? -d : d)) / WALL);
  // Small lumps everywhere, longer waves that rock the car, stones under water; both turned, so no row runs across.
  const lumps = (valueNoise((0.8 * s + 0.6 * o) / 1.3, (0.8 * o - 0.6 * s) / 1.3 + 40) - 0.5) * (0.014 + 0.066 * wet)
    + (valueNoise((0.94 * s - 0.34 * o) / 5.5, (0.94 * o + 0.34 * s) / 5.5 + 60) - 0.5) * 0.085 * (1 - wet);
  return trailLevel(s) + trailBank(s) * o - rut + lumps;
}

/** The ground of the Paseo del Cocora: land, trail and fords as one height. */
export class DriveTerrain implements DriveGround {
  /** Knots close enough to shape the ground, and those `project` may answer with. */
  private readonly near = trailIndex(WIDEST_HALF + SHOULDER, 8);
  private readonly wide = trailIndex(TRAIL_REACH, 32);
  private readonly ground = newHit();
  private readonly surface = newHit();
  private readonly found = newHit();
  /** Most knots one ground query compares. */
  readonly maxCandidates = this.near.most;

  /** Without obstacles it is the land and trail as baked. */
  constructor(private readonly obstacles = true) {}

  private sample(x: number, z: number, hit: CurveHit): number {
    this.near.nearest(x, z, hit);
    if (hit.curve < 0) return landHeight(x, z);
    const e = hit.distance - trailHalfWidth(hit.s);
    if (e >= SHOULDER) return landHeight(x, z);
    const bed = this.obstacles ? trailHeight(hit.s, hit.o, featureTracks(hit.s)) + featureRelief(hit.s, hit.o) : trailHeight(hit.s, hit.o);
    return e <= 0 ? bed : bed + (landHeight(x, z) - bed) * smooth(e / SHOULDER);
  }

  heightAt(x: number, z: number): number {
    return this.sample(x, z, this.ground);
  }

  /** Distance beyond the edge of the trail [m], negative on it and Infinity past its shoulder. */
  beyondEdge(x: number, z: number): number {
    const hit = this.ground;
    this.near.nearest(x, z, hit);
    return hit.curve < 0 ? Infinity : hit.distance - trailHalfWidth(hit.s);
  }

  /** How far the ground at height `y` lies below the trail beside it [m]; 0 away from the trail. */
  belowTrail(x: number, z: number, y: number): number {
    const hit = this.ground;
    this.near.nearest(x, z, hit);
    return hit.curve < 0 ? 0 : Math.max(0, trailLevel(hit.s) - y);
  }

  normalAt(x: number, z: number, out: Vector3): Vector3 {
    const d = NORMAL_SPACING;
    return out.set(this.heightAt(x - d, z) - this.heightAt(x + d, z), 2 * d,
      this.heightAt(x, z - d) - this.heightAt(x, z + d)).normalize();
  }

  project(x: number, z: number, out: Projection): void {
    const hit = this.found;
    this.wide.nearest(x, z, hit);
    const on = hit.curve >= 0;
    out.s = on ? hit.s : 0;
    out.o = on ? hit.o : 0;
    out.distanceSq = on ? hit.distance * hit.distance : Infinity;
    out.halfWidth = on ? trailHalfWidth(hit.s) : 0;
    out.span = on ? Math.floor(hit.s / ROUTE_STEP) : -1;
  }

  surfaceInfoAt(x: number, z: number, out: TrailSurfaceInfo): void {
    const hit = this.surface, y = this.sample(x, z, hit), stones = stonesAt(x, z);
    const e = hit.curve < 0 ? SHOULDER : hit.distance - trailHalfWidth(hit.s), off = smooth(e / SHOULDER), clay = off < 1 ? trail.value(damp, hit.s) : 0;
    const { gravel, rock, shallowWater } = MATERIALS;
    const mu = gravel.mu + (CLAY.mu - gravel.mu) * clay, rolling = gravel.rolling + (CLAY.rolling - gravel.rolling) * clay;
    out.kind = 'gravel';
    out.mu = mu + (GRASS.mu - mu) * off;
    out.rolling = rolling + (GRASS.rolling - rolling) * off;
    if (stones > 0.5) {
      out.kind = 'rock';
      out.mu = 0.5 * (rock.mu + gravel.mu);
      out.rolling = gravel.rolling;
    }
    if (off < 1 && this.obstacles) featureSurface(hit.s, hit.o, out);
    const depth = waterAt(x, z) - y;
    if (depth > 0) {
      out.kind = 'shallowWater';
      out.mu = shallowWater.mu;
      out.rolling = shallowWater.rolling;
    }
    out.waterDrag = depth > 0 ? shallowWater.waterDrag : 0;
    out.depth = depth > 0 ? depth : 0;
    out.groundY = y;
  }
}
