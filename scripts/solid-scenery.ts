/** Headless scenarios for the solid scenery (E2-S17): flat ground, one car, a few cylinders. */
import { ParamStore } from '../src/vehicle/params';
import { CAR_ORDER, CARS, type CarId } from '../src/vehicle/cars';
import { Vehicle, type TerrainSampler } from '../src/vehicle/vehicle';
import {
  makeOutlineContact, makeOutlineFrame, outlineContactInto, outlineFrameInto, type SolidKind, type SolidSpec,
} from '../src/vehicle/solidContacts';
import { SolidStore } from '../src/world/solids';
import { ROUTE_LENGTH, routePoint } from '../src/world/cocora/route';
import { cocoraPlacement, cocoraSolids, fenceSolids, forestCards, reachable } from '../src/world/cocora/placement';
import type { CocoraTerrain } from '../src/world/cocora/terrain';

type Check = (name: string, pass: boolean, details?: string) => void;

const DT = 1 / 300;
const FLAT: TerrainSampler = { heightAt: () => 0 };
const pedals = (throttle = 0, brake = 0) => ({ throttle, brake, steer: 0, handbrake: false });

function solid(x: number, z: number, radius: number, top = 6, kind: SolidKind = 'rigid'): SolidSpec {
  return { x, z, radius, base: -0.5, top, kind };
}

interface Result {
  car: Vehicle;
  store: SolidStore;
  /** Deepest overlap of the outline with a rigid solid [m]. */
  depth: number;
  maxSpin: number;
  maxRise: number;
  /** Largest horizontal acceleration over one drawn frame, as the audio hears it [m/s²]. */
  accel: number;
  /** Speeds at the end. */
  speed: number;
  spin: number;
  /** Hardest closing speed reported to the audio [m/s]. */
  impact: number;
}

/** A car already rolling at `speed` towards +z, `start` metres before the origin, meets `specs`. */
function hit(
  id: CarId, specs: readonly SolidSpec[], speed: number, seconds: number, input = pedals(), x = 0,
  start = -CARS[id].outline.front - 1.5,
): Result {
  const params = new ParamStore();
  params.applyPreset(CARS[id].preset);
  const store = new SolidStore();
  const car = new Vehicle(params, FLAT, store, id);
  car.setSpawn(x, start, 0);
  for (let i = 0; i < 600; i++) car.step(DT, pedals(0, 0.4));
  store.add('scene', specs);
  car.velocity.set(0, 0, speed);
  for (const c of car.cornerStates) c.wheelOmega = speed / CARS[id].wheelRadius;
  const frame = makeOutlineFrame(), contact = makeOutlineContact();
  const startY = car.position.y;
  let depth = 0, maxSpin = 0, maxRise = 0, accel = 0, impact = 0, vx = car.velocity.x, vz = car.velocity.z;
  for (let i = 1; i <= Math.round(seconds / DT); i++) {
    car.step(DT, input);
    impact = Math.max(impact, car.takeImpact());
    outlineFrameInto(CARS[id].outline, car.position, car.quaternion, frame);
    for (const s of specs) {
      if (s.kind === 'rigid' && outlineContactInto(frame, s, car.position.y, contact) && contact.ny === 0) depth = Math.max(depth, contact.depth);
    }
    maxSpin = Math.max(maxSpin, car.omega.length());
    maxRise = Math.max(maxRise, car.position.y - startY);
    if (i % 5 === 0) {
      accel = Math.max(accel, Math.hypot(car.velocity.x - vx, car.velocity.z - vz) / (5 * DT));
      vx = car.velocity.x;
      vz = car.velocity.z;
    }
  }
  return { car, store, depth, maxSpin, maxRise, accel, impact, speed: Math.hypot(car.velocity.x, car.velocity.z), spin: car.omega.length() };
}

const show = (r: Result): string => `depth ${r.depth.toFixed(3)} m, end ${r.speed.toFixed(2)} m/s at z ${r.car.position.z.toFixed(2)} x ${r.car.position.x.toFixed(2)}, `
  + `spin max ${r.maxSpin.toFixed(2)} rad/s, rise ${r.maxRise.toFixed(3)} m, accel ${r.accel.toFixed(0)} m/s², impact ${r.impact.toFixed(1)} m/s`;

const state = (v: Vehicle): string => JSON.stringify([v.position.toArray(), v.quaternion.toArray(), v.velocity.toArray(), v.omega.toArray()]);

export function runSolidScenery(terrain: CocoraTerrain, check: Check): void {
  const trunk = solid(0, 0, 0.35);
  for (const id of CAR_ORDER) {
    const front = CARS[id].outline.front;
    for (const kph of [5, 20, 40, 80]) {
      const r = hit(id, [trunk], kph / 3.6, 3);
      const stopped = r.car.position.z + front < trunk.z - trunk.radius + 0.2;
      check(`solids ${id}: ${kph} km/h into a thick trunk stops without passing, launching or spinning`,
        stopped && r.speed < 1.5 && r.depth < 0.3 && r.maxSpin < 1.2 && r.maxRise < 0.15, show(r));
    }
  }

  const strikes = [5, 20, 40, 80].map((kph) => hit('jimny', [trunk], kph / 3.6, 3).impact);
  const resting = hit('jimny', [trunk], 2, 4, pedals(0.5));
  for (let i = 0; i < 300; i++) resting.car.step(DT, pedals(0.5));
  resting.car.takeImpact();
  for (let i = 0; i < 300; i++) resting.car.step(DT, pedals(0.5));
  check('solids: the reported hit grows with speed and leaning on a trunk stays quiet',
    strikes[0] > 0.8 && strikes[0] < 5 && strikes[1] > strikes[0] && strikes[2] > strikes[1] && strikes[3] > 11 && resting.car.takeImpact() === 0,
    `${strikes.map((v) => v.toFixed(1)).join(', ')} m/s at 5, 20, 40, 80 km/h`);

  for (const kph of [20, 80]) {
    const r = hit('jimny', [solid(0.85, 0, 0.3)], kph / 3.6, 3);
    check(`solids: off-centre hit at ${kph} km/h deflects without passing through`,
      r.depth < 0.3 && r.maxSpin < 6 && r.maxRise < 0.2 && Math.abs(r.car.position.x) > 0.02, show(r));
  }

  // Between the two front corner points of the old point hull.
  const thin = hit('sport', [solid(0.33, 0, 0.09)], 30 / 3.6, 3);
  check('solids: a thin trunk cannot slip between hull points', thin.car.position.z < -2.3 && thin.depth < 0.25, show(thin));

  const boulder = hit('jimny', [solid(0, 0, 0.8, 0.7)], 20 / 3.6, 3);
  check('solids: a boulder above the clearance stops the car', boulder.car.position.z < -2.2 && boulder.maxRise < 0.2, show(boulder));

  for (const id of CAR_ORDER) {
    const clearance = CARS[id].comHeight + CARS[id].outline.bottom;
    const under = hit(id, [solid(0, -6, 0.25, clearance - 0.04)], 2, 6, pedals(0.25), 0, -12);
    check(`solids ${id}: a stone under the clearance is straddled`,
      under.car.position.z > -2 && under.maxRise < 0.06 && under.maxSpin < 0.5, show(under));
  }
  // Body dipping onto a stone that is already under it must not throw the car.
  const graze = hit('jimny', [solid(0.2, -8, 0.3, CARS.jimny.comHeight + CARS.jimny.outline.bottom + 0.04)], 30 / 3.6, 2, pedals(), 0, -12);
  check('solids: grazing a stone with the underside neither stops nor throws the car',
    graze.car.position.z > 0 && graze.maxRise < 0.12 && graze.maxSpin < 1.5, show(graze));

  const touch = hit('jimny', [trunk], 1, 4, pedals(), 0.2);
  const held = touch.car.position.z;
  for (let i = 0; i < 900; i++) touch.car.step(DT, pedals(0, 1));
  check('solids: a crawl touch holds still and the car reverses away', touch.speed < 0.05 && touch.spin < 0.05
    && touch.accel < 22 && touch.car.position.z < held - 1.5, `${show(touch)}; reversed to z ${touch.car.position.z.toFixed(2)}`);

  const pushing = hit('jimny', [trunk], 2, 6, pedals(0.5));
  check('solids: throttle against a trunk holds the car without jitter',
    pushing.speed < 0.1 && pushing.spin < 0.1 && pushing.depth < 0.1, show(pushing));

  const clear = hit('jimny', [], 6, 2, pedals(), 0, -12);
  const brush = hit('jimny', [solid(0, -4, 1.1, 1.6, 'brush')], 6, 2, pedals(), 0, -12);
  check('solids: a shrub slows the car a little and lets it pass',
    brush.car.position.z > -4 && brush.speed < clear.speed - 0.3 && brush.speed > clear.speed * 0.4,
    `z ${brush.car.position.z.toFixed(2)}: ${brush.speed.toFixed(2)} m/s through a shrub against ${clear.speed.toFixed(2)} m/s without`);

  const post = solid(0.3, 0, 0.09, 1.2, 'post');
  const broke = hit('jimny', [post], 40 / 3.6, 1);
  const fallen = broke.store.version;
  const after = broke.car.position.z;
  broke.car.reset();
  const probe: Parameters<SolidStore['query']>[3] = new Array(4);
  check('solids: a post gives way to a hit, stops blocking and stands again on reset',
    after > 4 && fallen > 0 && broke.accel > 22 && broke.accel < 300 && broke.store.query(0, 0, 2, probe) === 1 && !probe[0].broken,
    `${show(broke)}; breaks ${fallen}`);
  const lean = hit('jimny', [post], 0.3, 1.5);
  check('solids: a gentle lean leaves the post standing', lean.store.version === 0, show(lean));

  const wedge = [solid(-1, 0, 0.3), solid(1, 0, 0.3)];
  const stuck = hit('jimny', wedge, 20 / 3.6, 6, pedals(0.6));
  check('solids: wedged between two solids, the car comes to rest without gaining energy',
    stuck.speed < 0.1 && stuck.spin < 0.1 && stuck.maxRise < 0.15 && stuck.maxSpin < 2, show(stuck));

  const again = hit('jimny', wedge, 20 / 3.6, 6, pedals(0.6));
  check('solids: the same hit twice gives the same bits', state(again.car) === state(stuck.car));

  // --- The valley's own list. ---
  const placement = cocoraPlacement(terrain);
  const specs = [...cocoraSolids(terrain, placement), ...fenceSolids(placement)];
  check('solids Cocora: the placement is deterministic',
    JSON.stringify(specs) === JSON.stringify([...cocoraSolids(terrain, cocoraPlacement(terrain)), ...fenceSolids(placement)]),
    `${specs.filter((s) => s.kind === 'rigid').length} rigid, ${specs.filter((s) => s.kind === 'brush').length} brush, ${placement.posts.length} posts`);
  let nearest = Infinity;
  const p = { x: 0, z: 0, yaw: 0, halfWidth: 0 };
  for (let d = 0; d <= ROUTE_LENGTH; d += 0.1) {
    routePoint(d, 0, p);
    for (const s of specs) nearest = Math.min(nearest, Math.hypot(s.x - p.x, s.z - p.z) - p.halfWidth - s.radius);
  }
  check('solids Cocora: nothing reaches the marked corridor', nearest > 0.5, `nearest ${nearest.toFixed(2)} m from the edge`);
  const near = (reduced: boolean): string => JSON.stringify(forestCards(reduced).filter((c) => reachable(c.x, c.z)));
  check('solids Cocora: both levels draw the same billboard trees within reach', near(true) === near(false));
}
