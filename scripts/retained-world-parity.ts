import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ParamStore } from '../src/vehicle/params';
import { CAR_ORDER, CARS } from '../src/vehicle/cars';
import { Vehicle } from '../src/vehicle/vehicle';
import { ObstacleField } from '../src/world/obstacles';
import { RingTerrain } from '../src/world/ring/ringTerrain';
import { ringSpawn } from '../src/world/ring/ringDef';
import { RING_BOUND, SwitchableObstacles, SwitchableTerrain } from '../src/world/ring/ringWorld';
import { buildScenery } from '../src/world/scenery';
import { surfaceInfoAt, type SurfaceInfo } from '../src/world/surface';
import { Terrain } from '../src/world/terrain';
import {
  enforceTrackBounds, LEGACY_ROADS, makeTrackCarve, routeKeepOut, TRACKS, trackSpawn, trackSurfaceSamples,
} from '../src/world/track';
import { RETAINED_WORLD } from './fixtures/e2s12-retained-world';

const RETAINED_IDS = ['monaco', 'interlagos', 'baja', 'nurburgring'] as const;
const DT = 1 / 300;
const INPUT_TRACE = [
  { throttle: 0.62, brake: 0, steer: 0, handbrake: false },
  { throttle: 0.49, brake: 0, steer: 0.08, handbrake: false },
  { throttle: 0, brake: 0.34, steer: -0.11, handbrake: false },
  { throttle: 0.71, brake: 0, steer: 0.04, handbrake: false },
  { throttle: 0.68, brake: 0, steer: -0.03, handbrake: false },
];

type Scalar = number | boolean | string | null;
function digest() {
  const hash = createHash('sha256');
  const bits = new Uint8Array(8);
  const view = new DataView(bits.buffer);
  return {
    add(...values: Scalar[]): void {
      for (const v of values) {
        if (typeof v === 'number') {
          view.setFloat64(0, v, true);
          hash.update('n').update(bits);
        } else {
          hash.update(JSON.stringify(v) + '\0');
        }
      }
    },
    end: () => hash.digest('hex'),
  };
}

// Parse the real checked-in scenery models; substitute only the browser's asset transport.
async function buildHeadlessScenery(terrain: Terrain, keepOut: ReturnType<typeof routeKeepOut>) {
  const loadAsync = GLTFLoader.prototype.loadAsync;
  try {
    GLTFLoader.prototype.loadAsync = async function (url) {
      if (!url.startsWith('/assets/nature/')) throw new Error(`Unexpected scenery asset: ${url}`);
      const bytes = await readFile(`public${url}`);
      return this.parseAsync(Uint8Array.from(bytes).buffer, '');
    };
    return await buildScenery(terrain, undefined, 20261005, keepOut);
  } finally {
    GLTFLoader.prototype.loadAsync = loadAsync;
  }
}

export interface D9Workload {
  spawn: { x: number; z: number; yaw: number };
  steps: number;
  evals: number;
  queries: number;
  peak: number;
}

interface Baseline {
  replays: Record<string, string[]>;
}

declare const process: { argv: string[] };

export async function runRetainedWorldParity(
  check: (name: string, pass: boolean, details: string) => void,
  beforeReplay?: (v: Vehicle, terrain: SwitchableTerrain, obstacles: SwitchableObstacles) => boolean,
): Promise<void> {
  const params = new ParamStore();
  const small = new Terrain(params);
  const keepOut = routeKeepOut();
  const scenery = await buildHeadlessScenery(small, keepOut);
  const terrain = new SwitchableTerrain();
  const obstacles = new SwitchableObstacles();
  terrain.small = small;
  terrain.ring = new RingTerrain();
  obstacles.small = scenery.obstacles;
  obstacles.ring = new ObstacleField();

  const ordered = digest();
  const winners = digest();
  const carve = digest();
  const placement = digest();
  for (const s of trackSurfaceSamples()) ordered.add(s.x, s.z, s.r, s.surface);
  for (const k of keepOut) placement.add(k.x, k.z, k.r);
  placement.add(scenery.instances, scenery.obstacles.obstacles.length);
  for (const o of scenery.obstacles.obstacles) placement.add(o.x, o.z, o.radius, o.top);
  const nearby = Array.from(scenery.obstacles.obstacles);
  const carved = makeTrackCarve(small);
  const out: SurfaceInfo = { kind: 'grass', mu: 1 };
  for (let z = -150; z <= 150; z++) {
    for (let x = -150; x <= 150; x++) {
      surfaceInfoAt(x, z, out);
      winners.add(out.kind, out.mu);
      // Offset the samples from the integer mesh vertices to cover shoulders and crossings.
      if (x % 3 === 0 && z % 3 === 0) {
        carve.add(carved(x + 0.25, z + 0.5), carved.roadHeight(x + 0.25, z + 0.5));
        const n = scenery.obstacles.near(x, z, nearby);
        placement.add(scenery.countNear(x, z, 2), n);
        for (let i = 0; i < n; i++) {
          const o = nearby[i];
          placement.add(o.x, o.z, o.radius, o.top);
        }
      }
    }
  }
  const world = { ordered: ordered.end(), winners: winners.end(), carve: carve.end(), placement: placement.end() };

  const replay = (delta = 0, visitTrail = false): Record<string, string[]> => {
    const result: Record<string, string[]> = {};
    let minProgress = Infinity;
    let minDistinct = Infinity;
    let resets = 0;
    let trailLeaks = 0;
    let trailVisits = 0;
    // The baseline holds the cars that existed when it was taken.
    for (const id of CAR_ORDER.filter((c) => `monaco/${c}` in RETAINED_WORLD.replays)) {
      params.applyPreset(CARS[id].preset);
      terrain.useRing = obstacles.useRing = false;
      const v = new Vehicle(params, terrain, obstacles, id);
      for (const track of RETAINED_IDS) {
        if (visitTrail && beforeReplay?.(v, terrain, obstacles)) trailVisits++;
        const ring = track === 'nurburgring';
        terrain.useRing = obstacles.useRing = ring;
        const { x, z, yaw } = track === 'nurburgring' ? ringSpawn() : trackSpawn(track === 'monaco' ? TRACKS.monaco : LEGACY_ROADS[track]);
        v.setSpawn(x, z, yaw);
        const initialResets = v.resetCount;
        const hashes: string[] = [];
        for (let phase = 0; phase < INPUT_TRACE.length; phase++) {
          const input = { ...INPUT_TRACE[phase] };
          if (phase === 1 && id === 'sport' && track === 'monaco') input.throttle += delta;
          for (let i = 0; i < 300; i++) {
            v.step(DT, input);
            enforceTrackBounds(v, ring ? RING_BOUND : undefined);
          }
          if (terrain.trailSurfaceInfoAt || obstacles.cocora || v.trailWheels.some((w) => w.kind !== null)) trailLeaks++;
          const h = digest();
          h.add(...v.position.toArray(), ...v.quaternion.toArray(), ...v.velocity.toArray(), ...v.omega.toArray(), v.resetCount - initialResets);
          for (const st of v.cornerStates) h.add(...Object.values(st));
          const { wheels, ...scalars } = v.telemetry;
          h.add(...Object.values(scalars));
          for (const wheel of wheels) h.add(...Object.values(wheel));
          hashes.push(h.end());
        }
        minProgress = Math.min(minProgress, Math.hypot(v.position.x - x, v.position.z - z));
        minDistinct = Math.min(minDistinct, new Set(hashes).size);
        resets += v.resetCount - initialResets;
        result[`${track}/${id}`] = hashes;
      }
    }
    if (delta === 0 && !visitTrail) {
      check('E2-S12 retained replays have movement and no resets', minProgress > 2 && minDistinct === INPUT_TRACE.length && resets === 0,
        `minimum displacement ${minProgress.toFixed(3)} m, ${minDistinct}/${INPUT_TRACE.length} distinct checkpoints minimum, ${resets} resets`);
    }
    if (visitTrail) check('E2-S12 retained delegates and wheel samples are clear after Cocora', trailVisits === 16 && trailLeaks === 0,
      `${trailVisits}/16 active ford visits, ${trailLeaks} leaked checkpoints`);
    return result;
  };
  const replays = replay();
  if (process.argv.includes('--capture-replays')) console.log(`REPLAYS ${JSON.stringify(replays)}`);

  const mismatches = (want: Baseline['replays'], got: Baseline['replays']): string[] => (
    [...new Set([...Object.keys(want), ...Object.keys(got)])].filter((key) =>
      JSON.stringify(want[key]) !== JSON.stringify(got[key]))
  );
  const replayDiff = mismatches(RETAINED_WORLD.replays, replays);
  const repeatDiff = mismatches(replays, replay());
  const negativeDiff = mismatches(RETAINED_WORLD.replays, replay(0.01));
  if (beforeReplay) {
    const afterDiff = mismatches(RETAINED_WORLD.replays, replay(0, true));
    check('E2-S12 exits from Cocora match every retained-world baseline', afterDiff.length === 0,
      `16 exits × ${INPUT_TRACE.length} checkpoints; mismatches: ${afterDiff.join(', ') || 'none'}`);
  }
  const worldDiff = (Object.keys(world) as Array<keyof typeof world>).filter((key) => world[key] !== RETAINED_WORLD.world[key]);
  check('E2-S12 retained-world checkpoints match the pre-Cocora baseline', Object.keys(replays).length === 16 && replayDiff.length === 0,
    `${Object.keys(replays).length} replays × ${INPUT_TRACE.length} checkpoints; mismatches: ${replayDiff.join(', ') || 'none'}`);
  check('E2-S12 retained replay repeat and input-mutation teeth', repeatDiff.length === 0 && negativeDiff.join() === 'monaco/sport',
    `repeat mismatches: ${repeatDiff.join(', ') || 'none'}; mutated mismatches: ${negativeDiff.join(', ') || 'none'}`);
  check('E2-S12 ordered samples, map winners, carve and obstacle placement match baseline', worldDiff.length === 0,
    `90,601 surface probes, 10,201 carve/placement probes; mismatches: ${worldDiff.join(', ') || 'none'}`);
}
