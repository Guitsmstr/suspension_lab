import { CARS, type CarId } from '../src/vehicle/cars';
import { ParamStore } from '../src/vehicle/params';
import type { TerrainSampler } from '../src/vehicle/vehicle';
import { Vehicle, type TransferMode } from '../src/vehicle/vehicle';
import { routePoint } from '../src/world/cocora/route';
import type { CocoraTerrain } from '../src/world/cocora/terrain';
import { ObstacleField } from '../src/world/obstacles';
import { SwitchableObstacles, SwitchableTerrain } from '../src/world/ring/ringWorld';

type Report = (name: string, pass: boolean, details: string) => void;
const DT = 1 / 300;
const HOLD = { throttle: 0, brake: 0.45, steer: 0, handbrake: true };
const MODES = ['2H', '4H', '4L'] as const;
/** First-second distance at full throttle on asphalt before E2-S13 (commit 1e94697). */
const OLD_FIRST_SECOND = { kwid: 1.01, jimny: 1.24 };

const flat = (kind: string, mu: number): TerrainSampler => ({
  heightAt: () => 0, surfaceKindAt: () => kind, surfaceMuAt: () => mu,
});
const SURFACES = { asphalt: flat('asphalt', 1), dirt: flat('dirt', 0.6), grass: flat('grass', 0.42) };

function carOn(id: CarId, terrain: TerrainSampler, mode: TransferMode = 0): Vehicle {
  const params = new ParamStore();
  params.applyPreset(CARS[id].preset);
  const v = new Vehicle(params, terrain, undefined, id);
  v.setSpawn(0, 0, 0);
  if (mode !== 0 && v.requestTransfer(mode) !== 'ok') throw new Error(`E2-S13: ${MODES[mode]} refused`);
  for (let i = 0; i < 450; i++) v.step(DT, HOLD);
  return v;
}

/** Distance gained from rest in 8 s at evenly spaced start points along the trail. */
function restSweep(trail: CocoraTerrain, from: number, to: number, step: number, mode: TransferMode, throttle: number, tc = 1): number[] {
  const out: number[] = [];
  for (let s = from; s <= to; s += step) {
    const terrain = new SwitchableTerrain();
    const obstacles = new SwitchableObstacles();
    terrain.selectCocora(trail);
    obstacles.cocora = new ObstacleField();
    const params = new ParamStore();
    params.applyPreset(CARS.jimny.preset);
    params.set('aidTcs', tc);
    const v = new Vehicle(params, terrain, obstacles, 'jimny');
    const p = routePoint(s, 0, { x: 0, z: 0, yaw: 0, halfWidth: 0 });
    v.setSpawn(p.x, p.z, p.yaw);
    if (v.requestTransfer(mode) !== 'ok') throw new Error('E2-S13: transfer refused');
    for (let i = 0; i < 450; i++) v.step(DT, HOLD);
    const z = v.position.z;
    for (let i = 0; i < 2400; i++) v.step(DT, { throttle, brake: 0, steer: 0, handbrake: false });
    out.push(v.position.z - z);
  }
  return out;
}

/**
 * Two diagonal wheels of the car always hang free (no grip), on a grade.
 * `lock` replaces the brakes with ideal locked axle differentials.
 */
function hanging(mode: TransferMode, grade: number, lock: boolean): { dist: number; spin: number } {
  let v: Vehicle | null = null;
  const terrain: TerrainSampler = {
    heightAt: (_x, z) => z * grade,
    surfaceKindAt: () => 'dirt',
    surfaceMuAt: (x, z) => (v !== null && (x > v.position.x) !== (z > v.position.z) ? 0.8 : 0),
  };
  const params = new ParamStore();
  params.applyPreset(CARS.jimny.preset);
  if (lock) params.set('aidTcs', 0);
  v = new Vehicle(params, terrain, undefined, 'jimny');
  v.setSpawn(0, 0, 0);
  if (v.requestTransfer(mode) !== 'ok') throw new Error('E2-S13: transfer refused');
  for (let i = 0; i < 450; i++) v.step(DT, HOLD);
  const z = v.position.z, c = v.cornerStates;
  let spin = 0;
  for (let i = 0; i < 1500; i++) {
    v.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    if (lock) for (const a of [0, 2]) c[a].wheelOmega = c[a + 1].wheelOmega = (c[a].wheelOmega + c[a + 1].wheelOmega) / 2;
    if (i >= 300) spin += Math.max(Math.abs(c[0].wheelOmega - c[1].wheelOmega), Math.abs(c[2].wheelOmega - c[3].wheelOmega));
  }
  return { dist: v.position.z - z, spin: (spin / 1200) * CARS.jimny.wheelRadius * 3.6 };
}

export function runDrivingRealism(trail: CocoraTerrain, check: Report): void {
  const worst = (d: number[]): string => `worst ${Math.min(...d).toFixed(1)} m of ${d.length} starts`;
  for (const [mode, throttle] of [[1, 1], [2, 1], [2, 0.5]] as const) {
    const d = restSweep(trail, 34, 44, 0.5, mode, throttle);
    check(`E2-S13 crossed ruts from rest, ${MODES[mode]} at ${throttle * 100} % throttle: ≥ 5 m in 8 s everywhere (R1, R2)`,
      d.every((x) => x >= 5), worst(d));
  }
  for (const mode of [1, 2] as const) {
    const d = restSweep(trail, 6, 28, 2, mode, 1);
    check(`E2-S13 mud ramp from rest, ${MODES[mode]} at full throttle: ≥ 5 m in 8 s everywhere (R2, R7)`, d.every((x) => x >= 5), worst(d));
  }
  for (const mode of [1, 2] as const) for (const grade of [0, 0.1, 0.2]) {
    const own = hanging(mode, grade, false), ideal = hanging(mode, grade, true);
    check(`E2-S13 diagonal wheels hanging, ${MODES[mode]} on ${grade * 100} %: free wheels held to their peers, ≥ 60 % of an ideal diff lock (R12)`,
      own.spin <= 1.5 && own.dist >= 0.6 * ideal.dist && own.dist > 2,
      `speed gap ${own.spin.toFixed(1)} km/h, ${own.dist.toFixed(1)} m vs ${ideal.dist.toFixed(1)} m locked`);
  }
  const off = restSweep(trail, 34, 44, 0.5, 1, 1, 0);
  check('E2-S13 teeth: 4H with traction control off still gets stuck (R3)', Math.min(...off) < 2, worst(off));

  for (const id of Object.keys(CARS) as CarId[]) {
    const engine = CARS[id].engine;
    const target = engine.launch!.rpm;
    for (const reverse of [false, true]) {
      const v = carOn(id, SURFACES.asphalt, id === 'jimny' ? 1 : 0);
      let since = 0, revved = -1;
      for (let i = 0; i < 600 && revved < 0; i++) {
        v.step(DT, { throttle: reverse ? 0 : 1, brake: reverse ? 1 : 0, steer: 0, handbrake: false });
        if (reverse && !v.reversing) continue;
        since += DT;
        // The reverse pedal fades with speed, and the launch speed with the pedal.
        if (v.telemetry.rpm >= (reverse ? 0.75 : 1) * target - 1) revved = since;
      }
      check(`E2-S13 ${id} ${reverse ? 'reverse' : 'forward'} launch reaches ${reverse ? '75 % of ' : ''}${target} rpm within 0.3 s (R4)`,
        revved > 0 && revved <= 0.3, `${revved.toFixed(3)} s`);
    }
  }
  for (const id of ['kwid', 'jimny'] as const) {
    const v = carOn(id, SURFACES.asphalt, id === 'jimny' ? 1 : 0);
    const z = v.position.z;
    for (let i = 0; i < 300; i++) v.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    const d = v.position.z - z;
    check(`E2-S13 ${id} covers ≥ 1.5× its old distance in the first second (R5)`, d >= 1.5 * OLD_FIRST_SECOND[id],
      `${d.toFixed(2)} m vs ${OLD_FIRST_SECOND[id].toFixed(2)} m`);
  }

  // R7: slippery launch onto asphalt: full engine torque is back within 0.6 s.
  {
    const v = carOn('jimny', {
      heightAt: () => 0,
      surfaceKindAt: (_x, z) => (z < 8 ? 'grass' : 'asphalt'),
      surfaceMuAt: (_x, z) => (z < 8 ? 0.42 : 1),
    });
    let trimmed = false, back = -1, since = 0;
    for (let i = 0; i < 3000 && back < 0; i++) {
      v.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
      const factor = v['aids']!.torqueFactor;
      if (factor < 0.7) trimmed = true;
      if (v.position.z + v.rearAxleZ < 8) continue;
      since += DT;
      if (factor > 0.99) back = since;
    }
    check('E2-S13 2H grass to asphalt: full torque within 0.6 s (R7)', trimmed && back >= 0 && back <= 0.6, `${back.toFixed(2)} s`);
  }

  // R6: whenever a car shifts up on a slippery launch, the next gear can pull at road speed.
  for (const id of Object.keys(CARS) as CarId[]) for (const kind of ['dirt', 'grass'] as const) {
    const spec = CARS[id];
    const v = carOn(id, SURFACES[kind]);
    let gear = v.telemetry.gear, low = Infinity, t50 = -1;
    for (let i = 0; i < 6000; i++) {
      v.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
      const g = v.telemetry.gear;
      if (g > gear) {
        const road = (v.velocity.length() / spec.wheelRadius) * (60 / (2 * Math.PI));
        low = Math.min(low, road * spec.gearbox.ratios[g - 1] * spec.gearbox.finalDrive);
      }
      gear = g;
      if (t50 < 0 && v.telemetry.speedKph >= 50) t50 = i * DT;
    }
    check(`E2-S13 ${id} on ${kind}: no upshift on wheelspin alone, and it launches (R6, R7)`,
      low >= 0.85 * Math.min(spec.engine.launch!.rpm, spec.gearbox.shiftDownRpm[1]) && t50 > 0 && t50 < 10,
      `lowest road-speed rpm after an upshift ${low.toFixed(0)}, 0–50 km/h ${t50.toFixed(1)} s`);
  }
}
