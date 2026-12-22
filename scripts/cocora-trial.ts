import { createHash } from 'node:crypto';
import { Vector3 } from 'three';
import { CARS, type CarId } from '../src/vehicle/cars';
import { ParamStore } from '../src/vehicle/params';
import { Vehicle } from '../src/vehicle/vehicle';
import {
  COCORA_SECTIONS, COCORA_SPAWN, COCORA_TRAP_STATION, GRADE, LOGS_AND_DITCH, PATCHES, corridorHeight, gradeHeight, routePoint,
} from '../src/world/cocora/route';
import type { CocoraTerrain } from '../src/world/cocora/terrain';
import { TrialDirector } from '../src/world/cocora/trial';
import { WheelEffects } from '../src/world/cocora/wheelEffects';
import { SwitchableObstacles, SwitchableTerrain } from '../src/world/ring/ringWorld';
import { ObstacleField } from '../src/world/obstacles';
import type { TrailSurfaceInfo } from '../src/world/surface';

type Report = (name: string, pass: boolean, details: string) => void;
const DT = 1 / 300;
const HOLD = { throttle: 0, brake: 0.45, steer: 0, handbrake: true };
const point = () => ({ x: 0, z: 0, yaw: 0, halfWidth: 0 });
const projection = () => ({ s: 0, o: 0, distanceSq: 0, halfWidth: 0, span: 0 });
const fmt = (x: number, d = 3) => x.toFixed(d);

function fixture(trail: CocoraTerrain, id: CarId, station?: number, tcOff = false) {
  const terrain = new SwitchableTerrain();
  const obstacles = new SwitchableObstacles();
  terrain.selectCocora(trail);
  obstacles.cocora = new ObstacleField();
  const params = new ParamStore();
  params.applyPreset(CARS[id].preset);
  if (tcOff) params.set('aidTcs', 0);
  const v = new Vehicle(params, terrain, obstacles, id);
  const spawn = station === undefined ? COCORA_SPAWN : routePoint(station, 0, point());
  v.setSpawn(spawn.x, spawn.z, spawn.yaw);
  if (id === 'jimny' && v.requestTransfer(2) !== 'ok') throw new Error('Jimny fixture could not engage 4L');
  return { params, v };
}

function ramp(trail: CocoraTerrain, id: 'jimny' | 'sport') {
  const g = GRADE[0];
  const sec = COCORA_SECTIONS[0];
  const spec = CARS[id];
  const { v } = fixture(trail, id, g.toe - spec.wheelbase * (1 - spec.frontShare));
  for (let i = 0; i < 600; i++) v.step(DT, HOLD);
  const startSpeed = v.velocity.length();
  const startAxle = sec.entry + (v.trailWheels[0].z + v.trailWheels[1].z) / 2 - routePoint(sec.entry, 0, point()).z;
  const proj = projection();
  const input = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  let far = -Infinity, offset = 0, n = 0;
  while (n < 9000 && proj.s < sec.exit) {
    v.step(DT, input);
    trail.project(v.position.x, v.position.z, proj);
    far = Math.max(far, proj.s);
    offset = Math.max(offset, Math.sqrt(proj.distanceSq));
    n++;
  }
  const finalAxle = sec.entry + (v.trailWheels[0].z + v.trailWheels[1].z) / 2 - routePoint(sec.entry, 0, point()).z;
  return { n, far, finalS: proj.s, finalAxle, speed: v.velocity.z, startSpeed, startAxle, reset: v.resetCount, offset };
}

function ruts(trail: CocoraTerrain, tcOff: boolean) {
  const sec = COCORA_SECTIONS[1];
  const { v } = fixture(trail, 'jimny', undefined, tcOff);
  for (let i = 0; i < 600; i++) v.step(DT, HOLD);
  const settled = v.trailWheels.map((w) => w.normalLoad);
  const start = routePoint(sec.entry - 0.1, 0, point());
  v.setSpawn(start.x, start.z, start.yaw);
  for (let i = 0; i < 600; i++) v.step(DT, HOLD);
  const proj = projection();
  const input = { throttle: 0.25, brake: 0, steer: 0, handbrake: false };
  let n = 0, far = 0, offset = 0, tc = 0, lsd = 0, twist = 0, pair = Infinity, trap = 0;
  const loads = [0, 0, 0, 0];
  while (n < 4500 && proj.s < sec.exit) {
    v.step(DT, input);
    trail.project(v.position.x, v.position.z, proj);
    far = Math.max(far, proj.s);
    offset = Math.max(offset, Math.sqrt(proj.distanceSq));
    if (v.telemetry.aidTcs === 0) tc++;
    const brake = v['aids']!['tcsBrake'];
    lsd = Math.max(lsd, brake[0], brake[1], brake[2], brake[3]);
    twist = Math.max(twist, Math.abs(v.axleState[2] - v.axleState[6]));
    if (Math.abs(proj.s - COCORA_TRAP_STATION) <= 0.05) {
      const unloaded = Math.max(v.trailWheels[1].normalLoad / settled[1], v.trailWheels[2].normalLoad / settled[2]);
      if (unloaded < pair) {
        pair = unloaded;
        trap = proj.s;
        for (let i = 0; i < 4; i++) loads[i] = v.trailWheels[i].normalLoad;
      }
    }
    n++;
  }
  return { n, far, offset, tc, lsd, twist, pair, trap, loads, settled, reset: v.resetCount };
}

function link(trail: CocoraTerrain, grouping: readonly number[], reduced?: boolean) {
  const { v, params } = fixture(trail, 'jimny');
  const effects = reduced === undefined ? null : new WheelEffects(reduced, trail);
  const trial = new TrialDirector();
  trial.start(v.position.x, v.position.z);
  const proj = projection(), envelope = projection(), targetPoint = point();
  const input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  const activeTicks = new Int32Array(7);
  const maxOffset = new Float64Array(7);
  const clearances = [Infinity, Infinity, Infinity];
  const pos = new Vector3();
  const visual = CARS.jimny.visual;
  if (visual.bodyBuilder !== 'jimny') throw new Error('Jimny footprint is missing');
  const width = visual.fallback.flareWidth * 0.5;
  const envelopeZ = [v.frontAxleZ + visual.fallback.frontOverhang, v.rearAxleZ - visual.fallback.rearOverhang];
  let mode = 0, ticks = 0, cycle = 0, wet = 0, hdc = 0, hdcMin = Infinity, hdcMax = -Infinity;
  let hairpinGap = Infinity, hairpinSpeed = Infinity, rockIntent = true, rockArm = 0, rockPedals = 0, descentPedals = 0;
  let housing = 0;
  const checks: string[] = [];
  const bytes = new DataView(new ArrayBuffer(8));
  const binary = new Uint8Array(bytes.buffer);
  let hash = createHash('sha256');
  const add = (n: number) => { bytes.setFloat64(0, n, true); hash.update(binary); };
  const checkpoint = (): void => {
    const { x, y, z } = v.position;
    const q = v.quaternion;
    for (const n of [ticks, x, y, z, q.x, q.y, q.z, q.w, v.velocity.x, v.velocity.y, v.velocity.z,
      v.omega.x, v.omega.y, v.omega.z, trial.gateIndex, trial.cleared, trial.clean, trial.stuck, trial.resets, trial.points]) add(n);
    checks.push(hash.digest('hex'));
    hash = createHash('sha256');
  };
  while (ticks < 63_000 && !trial.finished) {
    const batch = grouping[cycle++ % grouping.length];
    for (let i = 0; i < batch && !trial.finished; i++) {
      trail.project(v.position.x, v.position.z, proj);
      const s = proj.s;
      const q = v.quaternion;
      const yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x));
      const forward = v.velocity.x * Math.sin(yaw) + v.velocity.z * Math.cos(yaw);
      // Pure pursuit with the player steering lock and normal pedal limits.
      routePoint(s + 2.8, 0, targetPoint);
      const dx = targetPoint.x - v.position.x, dz = targetPoint.z - v.position.z;
      const steer = -Math.atan2(2 * v.wheelbase * (dx * Math.cos(yaw) - dz * Math.sin(yaw)), dx * dx + dz * dz);
      input.steer = Math.max(-1, Math.min(1, steer / (CARS.jimny.preset.steerLock * Math.PI / 180)));
      const target = s < 13 ? 1.4 : s < 27 ? 5 : s < 32 ? 2.1 : s < 34 ? 1 : s < 45 ? 1.9 : s < 47 ? 1
        : s < 59 ? 0.85 : s < 63 ? 1.1 : s < 82 ? 0.8 : s < 137 ? 1.35 : s < 153 ? 1.55 : 1.45;
      const limit = s >= 34 && s < 45 ? 0.4 : s >= 13 && s < 27 ? 1 : 0.65;
      input.throttle = Math.min(limit, Math.max(0, 0.8 * (target - forward)));
      input.brake = Math.min(0.42, Math.max(0, 0.7 * (forward - target - 0.18)));
      if (s >= 47 && s < 48.8) {
        input.throttle = Math.max(0.10, input.throttle);
        input.brake = 0;
        rockArm++;
      }
      const nextMode = s >= 48.8 && s < 59 ? 1 : s >= 64.8 && s < 82 ? 2 : 0;
      if (mode !== nextMode) {
        mode = nextMode;
        params.set('aidHdc', mode === 2 ? 1 : 0);
      }
      if (mode > 0) input.throttle = input.brake = 0;
      const section = trial.cleared;
      const armed = trial.gateIndex !== 0;
      const resets = v.resetCount;
      v.step(DT, input);
      if (v.resetCount !== resets) trial.respawn(v.position.x, v.position.z, false);
      else trial.step(v.position.x, v.position.z, Math.hypot(v.velocity.x, v.velocity.z), input.throttle, input.brake);
      effects?.step(DT, v.trailWheels, Math.sin(yaw), Math.cos(yaw));
      ticks++;
      add(input.throttle); add(input.brake); add(input.steer); add(mode);

      if (armed || trial.gateIndex !== 0 && trial.cleared === section) {
        activeTicks[section]++;
        maxOffset[section] = Math.max(maxOffset[section], Math.sqrt(proj.distanceSq));
        if (section === 2) {
          if (input.throttle || input.brake) rockPedals++;
          rockIntent &&= v['drivetrain'].driveIntent;
        }
        if (section === 3 && s >= GRADE[2].end - 5 && s <= GRADE[2].end) {
          if (input.throttle || input.brake) descentPedals++;
          if (v.telemetry.hdcActive === 0) hdc++;
          hdcMin = Math.min(hdcMin, v.telemetry.speedKph);
          hdcMax = Math.max(hdcMax, v.telemetry.speedKph);
        }
        if (section === 4) {
          hairpinSpeed = Math.min(hairpinSpeed, forward);
          for (const x of [-width, width]) {
            for (const z of envelopeZ) {
              pos.set(x, 0, z).applyQuaternion(q).add(v.position);
              trail.project(pos.x, pos.z, envelope);
              hairpinGap = Math.min(hairpinGap, envelope.halfWidth - Math.sqrt(envelope.distanceSq));
            }
          }
        }
        if (section === 5) {
          housing = Math.max(housing, v.housingLoad[0], v.housingLoad[1]);
          for (const contact of v.chassisContacts) {
            pos.copy(contact).applyQuaternion(q).add(v.position);
            const zone = contact.z > v.frontAxleZ ? 0 : contact.z < v.rearAxleZ ? 2 : 1;
            clearances[zone] = Math.min(clearances[zone], pos.y - trail.heightAt(pos.x, pos.z));
          }
        }
        if (section === 6) for (let k = 0; k < 4; k++) if (v.trailWheels[k].immersion > 0) wet |= 1 << k;
      }
      if (ticks % 300 === 0 || trial.cleared !== section) checkpoint();
    }
    effects?.render();
  }
  return { trial, checks, ticks, activeTicks, maxOffset, clearances, housing, wet, hdc, hdcMin, hdcMax, fx: effects?.snapshot(),
    hairpinGap, hairpinSpeed, rockIntent, rockArm, rockPedals, descentPedals, resets: v.resetCount };
}

export function runCocoraTrial(trail: CocoraTerrain, report: Report): void {
  const jimny = ramp(trail, 'jimny');
  const tesla = ramp(trail, 'sport');
  const rampStart = Math.abs(jimny.startAxle - 14) < 0.025 && Math.abs(tesla.startAxle - 14) < 0.025
    && jimny.startSpeed < 0.01 && tesla.startSpeed < 0.01;
  report('Cocora S1 mud ramp: stock Jimny clears, stock Tesla stalls',
    rampStart && jimny.far >= 29 && jimny.n <= 9000 && jimny.offset < 2.1 && tesla.n === 9000 && tesla.finalAxle < 25
      && Math.abs(tesla.speed) < 0.02 && jimny.reset === 0 && tesla.reset === 0,
    `40% × 9 m; front-axle start s=${fmt(jimny.startAxle)}/${fmt(tesla.startAxle)} m; Jimny ${fmt(jimny.n * DT, 2)} s; Tesla furthest s=${fmt(tesla.far)} m, ends at s=${fmt(tesla.finalS)} m / ${fmt(tesla.speed)} m/s after 30 s; resets=0`);
  const on = ruts(trail, false), off = ruts(trail, true);
  report('Cocora S2 cross-ruts: brake LSD clears, TC-off stalls on the same trace',
    on.far >= 45 && on.n <= 4500 && off.n === 4500 && off.far < 45 && on.offset < 2.1 && off.offset < 2.1
      && on.pair <= 0.05 && off.pair <= 0.05 && on.lsd > 0 && on.twist > 0.05 && on.tc > 0 && off.tc === 0
      && off.lsd === 0 && on.reset === 0 && off.reset === 0,
    `25% throttle, zero steer; TC on ${fmt(on.n * DT, 2)} s, ${on.tc} active ticks/${fmt(on.lsd, 0)} N·m peak brake, axle twist ${fmt(on.twist * 180 / Math.PI, 1)}°; TC off furthest s=${fmt(off.far)} m in 15 s; diagonal ≤${fmt(100 * Math.max(on.pair, off.pair), 2)}% at s=${fmt(on.trap)}/${fmt(off.trap)} m (on/off), loads ${on.loads.map((x) => fmt(x, 0)).join('/')} N vs settled ${on.settled.map((x) => fmt(x, 0)).join('/')} N`);

  const a = link(trail, [5]);
  const b = link(trail, [11, 2, 6, 3]);
  const duration = (section: number) => fmt(a.activeTicks[section] * DT, 2);
  const complete = a.trial.finished && a.trial.clean === 7;
  report('Cocora S3 rock garden: pedal-free 4L idle crawl',
    complete && a.rockArm > 0 && a.rockIntent && a.rockPedals === 0 && a.activeTicks[2] <= 7500,
    `9 m section; ${duration(2)} s with pedals released, ${a.rockArm} approach throttle ticks and crawl intent retained`);
  report('Cocora S4 fog descent: HDC holds 3–7 km/h over final 5 m',
    complete && a.hdc > 0 && a.hdcMin >= 3 && a.hdcMax <= 7 && a.descentPedals === 0,
    `−30% × 13 m; ${fmt(a.hdcMin, 2)}–${fmt(a.hdcMax, 2)} km/h, ${a.hdc} HDC ticks, zero pedals`);
  report('Cocora S5 opposite hairpins: forward stock steering, swept footprint inside',
    complete && a.hairpinSpeed > 0 && a.hairpinGap >= 0,
    `${duration(4)} s; min forward=${fmt(a.hairpinSpeed)} m/s; min corner-to-edge=${fmt(a.hairpinGap)} m`);
  const relief = LOGS_AND_DITCH.map(([s]) => corridorHeight(s, 0) - gradeHeight(s));
  report('Cocora S6 two logs and ditch: stock clearance envelope',
    complete && relief[0] > 0 && relief[1] > 0 && relief[2] < 0 && a.resets === 0 && a.activeTicks[5] > 0,
    `${duration(5)} s; relief ${relief.map((d) => fmt(d)).join('/')} m; min nose/belly/tail clearance ${a.clearances.map((d) => fmt(d)).join('/')} m; peak diff contact=${fmt(a.housing, 0)} N; resets=${a.resets}`);
  const water = PATCHES[2], p = point();
  const out: TrailSurfaceInfo = { kind: 'gravel', mu: 0, rolling: 0, waterDrag: 0, depth: 0, groundY: 0 };
  let depth = 0, run = 0, wetLength = 0;
  for (let i = 0; i <= (water.end - water.start) * 100; i++) {
    routePoint(water.start + i / 100, 0, p);
    trail.surfaceInfoAt(p.x, p.z, out);
    depth = Math.max(depth, out.depth);
    run = out.depth > 0 ? run + 1 : 0;
    wetLength = Math.max(wetLength, (run - 1) * 0.01);
  }
  report('Cocora S7 marked ford: ≥4 m wet, ≤0.30 m deep, all wheels immersed',
    complete && a.wet === 15 && depth <= 0.30 && wetLength >= 4 && a.activeTicks[6] <= 6000,
    `${duration(6)} s; ${fmt(wetLength, 2)} m continuously wet, max ${fmt(depth)} m, wheel mask=${a.wet}`);
  report('Cocora continuous Jimny run from normal spawn', complete && a.trial.points === 14 && a.resets === 0
    && a.trial.resets === 0 && a.trial.stuck === 0 && a.activeTicks[0] <= 9000 && a.activeTicks[1] <= 4500,
    `${fmt(a.ticks * DT, 2)} s; ${a.trial.cleared}/7 cleared, ${a.trial.clean} clean, ${a.trial.points} points, ${a.trial.stuck} stuck, ${a.trial.resets} trial/${a.resets} vehicle resets; max center offset per section ${Array.from(a.maxOffset, (o) => fmt(o)).join('/')} m`);
  report('Cocora repeat hash: fixed-step pose, inputs and score across frame grouping',
    complete && b.trial.points === 14 && a.ticks === b.ticks && a.checks.length === b.checks.length
      && new Set(a.checks).size === a.checks.length && a.checks.every((h, i) => h === b.checks[i]),
    `${a.checks.length} checkpoints, ${new Set(a.checks).size} distinct; final ${a.checks.at(-1)} / ${b.checks.at(-1)}`);
  for (const reduced of [false, true]) {
    const rendered = link(trail, reduced ? [11, 2, 6, 3] : [5], reduced);
    const fx = rendered.fx!;
    report(`Cocora ${reduced ? 'mobile' : 'desktop'} effects preserve the no-effects route hash`,
      rendered.ticks === a.ticks && rendered.checks.length === a.checks.length
      && a.checks.every((h, i) => h === rendered.checks[i]) && fx.mud > 0 && fx.water > 0 && fx.dust > 0 && fx.marks > 0 && fx.dirt > 0,
      `${a.checks.length} exact checkpoints; hash=${rendered.checks.at(-1)}; mud/water/dust=${fx.mud}/${fx.water}/${fx.dust}; marks=${fx.marks}; peak particles=${fx.peak}`);
  }
}
