/** E2-S19: the Prado behaves like the car, on flat ground, on slopes and on the Paseo. */
import { CARS } from '../src/vehicle/cars';
import { ParamStore } from '../src/vehicle/params';
import { Vehicle, type TerrainSampler, type TransferMode } from '../src/vehicle/vehicle';
import { OBSTACLES } from '../src/world/drive/features';
import { fords } from '../src/world/drive/route';
import { DriveTerrain } from '../src/world/drive/terrain';
import { driveTrail } from './drive-driver';
import { cross } from './drive-obstacles';

type Report = (name: string, pass: boolean, details: string) => void;
const DT = 1 / 300;
const CAR = CARS.prado;
const G = 9.81;
const DEG = 180 / Math.PI;
const REST = { throttle: 0, brake: 0, steer: 0, handbrake: false as boolean };
const HOLD = { ...REST, brake: 0.45, handbrake: true };
const GO = { ...REST, throttle: 1 };

const FLAT: TerrainSampler = { heightAt: () => 0, surfaceKindAt: () => 'asphalt', surfaceMuAt: () => 1 };
/** A plane rising `grade` towards +Z (`across`: towards +X). */
const slope = (grade: number, kind: 'asphalt' | 'dirt', across = false): TerrainSampler => ({
  heightAt: (x, z) => grade * (across ? x : z), surfaceKindAt: () => kind, surfaceMuAt: () => (kind === 'dirt' ? 0.6 : 1),
});

function prado(terrain: TerrainSampler = FLAT, mode: TransferMode = 0): Vehicle {
  const params = new ParamStore();
  params.applyPreset(CAR.preset);
  const v = new Vehicle(params, terrain, undefined, 'prado');
  v.setSpawn(0, 0, 0);
  if (v.requestTransfer(mode) !== 'ok') throw new Error('E2-S19: transfer refused at rest');
  run(v, 3, HOLD);
  return v;
}

function run(v: Vehicle, seconds: number, input: typeof REST): void {
  for (let i = 0; i < seconds / DT; i++) v.step(DT, input);
}

const yawOf = (v: Vehicle): number => {
  const q = v.quaternion;
  return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
};
/** Body roll and pitch against the horizon [rad]. */
const rollOf = (v: Vehicle): number => Math.asin(2 * (v.quaternion.x * v.quaternion.y + v.quaternion.z * v.quaternion.w));
const pitchOf = (v: Vehicle): number => Math.asin(2 * (v.quaternion.x * v.quaternion.w - v.quaternion.y * v.quaternion.z));

/** Holds `speed` with the given steering; returns the car. */
function cruise(v: Vehicle, speed: number, steer: number, seconds: number, each?: (t: number) => void): void {
  for (let i = 0; i < seconds / DT; i++) {
    v.step(DT, { throttle: Math.max(0, Math.min(1, 0.25 + 0.5 * (speed - v.telemetry.speed))), brake: 0, steer, handbrake: false });
    each?.(i * DT);
  }
}

/** Puts a settled car at `speed`, rolling. */
function rolling(speed: number): Vehicle {
  const v = prado();
  v.velocity.set(0, 0, speed);
  for (const st of v.cornerStates) st.wheelOmega = speed / CAR.wheelRadius;
  cruise(v, speed, 0, 3);
  return v;
}

function atRest(check: Report): void {
  const v = prado();
  run(v, 2, REST);
  const loads = v.cornerStates.map((st) => st.tireLoad), total = loads.reduce((a, b) => a + b, 0);
  const front = (loads[0] + loads[1]) / total, height = v.position.y;
  check('E2-S19 rests level on its wheels: ride height of the model, 50–54 % on the front axle',
    Math.abs(rollOf(v)) * DEG < 0.1 && Math.abs(pitchOf(v)) * DEG < 0.4 && front > 0.5 && front < 0.54 &&
      height > 0.725 && height < 0.75 && Math.abs(total - CAR.mass * G) < 0.02 * CAR.mass * G,
    `CoM ${height.toFixed(3)} m (model ground 0.740), front ${(front * 100).toFixed(1)} %, roll ${(rollOf(v) * DEG).toFixed(2)}°, pitch ${(pitchOf(v) * DEG).toFixed(2)}°`);
}

function straightLine(check: Report): void {
  const v = prado();
  let t80 = -1, t100 = -1, t120 = -1, top = 0;
  for (let i = 0; i < 60 / DT; i++) {
    v.step(DT, GO);
    if (t80 < 0 && v.telemetry.speedKph >= 80) t80 = (i + 1) * DT;
    if (t100 < 0 && v.telemetry.speedKph >= 100) t100 = (i + 1) * DT;
    if (t120 < 0 && v.telemetry.speedKph >= 120) t120 = (i + 1) * DT;
    top = Math.max(top, v.telemetry.speedKph);
  }
  check('E2-S19 0–100 km/h in 10.5–12.5 s (Toyota 12.3 s; measured 10.7–11.5 s)', t100 >= 10.5 && t100 <= 12.5, `${t100.toFixed(2)} s`);
  check('E2-S23 80–120 km/h in 8.2–9.2 s (CarExpert measured 8.68 s)', t80 > 0 && t120 - t80 >= 8.2 && t120 - t80 <= 9.2, `${(t120 - t80).toFixed(2)} s`);
  check('E2-S23 top speed 167–171 km/h, governed (Toyota UK 105 mph = 169 km/h)', top >= 167 && top <= 171 && v.telemetry.gear >= 6,
    `${top.toFixed(1)} km/h in gear ${v.telemetry.gear}`);

  // Off the pedals: air, tyres and engine slow it down together.
  const c = rolling(104 / 3.6);
  let c100 = -1, c80 = -1;
  for (let i = 0; i < 30 / DT && c80 < 0; i++) {
    c.step(DT, REST);
    if (c100 < 0 && c.telemetry.speedKph <= 100) c100 = i * DT;
    if (c.telemetry.speedKph <= 80) c80 = i * DT;
  }
  check('E2-S23 coasts from 100 to 80 km/h in 11–16 s: drag, 1.2 % rolling resistance and engine', c80 > 0 && c80 - c100 >= 11 && c80 - c100 <= 16,
    `${(c80 - c100).toFixed(1)} s, ${(20 / 3.6 / (c80 - c100)).toFixed(2)} m/s²`);

  const b = rolling(105 / 3.6);
  let from = -1, gap = 0;
  for (let i = 0; i < 12 / DT; i++) {
    b.step(DT, { throttle: 0, brake: 1, steer: 0, handbrake: false });
    if (from < 0 && b.telemetry.speedKph <= 100) from = b.position.z;
    if (b.telemetry.speed < 0.3) { gap = b.position.z - from; break; }
  }
  check('E2-S19 100–0 km/h in 36–44 m without spinning (measured 39.7–42.5 m)', gap >= 36 && gap <= 44 && Math.abs(yawOf(b)) * DEG < 2,
    `${gap.toFixed(1)} m, heading off ${(yawOf(b) * DEG).toFixed(2)}°`);
}

function cornering(check: Report): void {
  // Full lock at a crawl: diameter of the outer front tyre's path.
  const v = rolling(2.5);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  cruise(v, 2.5, 1, 30, (t) => {
    if (t < 8) return;
    const c = v.corners[1], p = v.position.clone().set(c.x, c.yStatic, c.z).applyQuaternion(v.quaternion).add(v.position);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  });
  const diameter = (maxX - minX + maxZ - minZ) / 2;
  check('E2-S19 turning circle 11.5–12.5 m at the outer front tyre (Toyota 12.0 m)', diameter >= 11.5 && diameter <= 12.5, `${diameter.toFixed(2)} m`);

  const corner = (speed: number, steer: number): { g: number; roll: number } => {
    const c = rolling(speed);
    cruise(c, speed, steer, 6);
    let g = 0, roll = 0, n = 0;
    cruise(c, speed, steer, 3, () => { g += c.telemetry.speed * Math.abs(c.omega.y) / G; roll += Math.abs(rollOf(c)) * DEG; n++; });
    return { g: g / n, roll: roll / n };
  };
  const mild = corner(14, 0.13);
  check('E2-S19 body roll 4–7° per g in a steady bend (tall body on soft springs)', mild.g > 0.2 && mild.roll / mild.g >= 4 && mild.roll / mild.g <= 7,
    `${mild.roll.toFixed(2)}° at ${mild.g.toFixed(2)} g: ${(mild.roll / mild.g).toFixed(2)}°/g`);
  const limit = Math.max(...[0.3, 0.45, 0.65].map((s) => corner(18, s).g));
  check('E2-S19 holds 0.65–0.80 g at the limit on asphalt (road tyres, 265/65 R18)', limit >= 0.65 && limit <= 0.8, `${limit.toFixed(2)} g`);

  // A flick of the wheel at 150 km/h: it settles and keeps its wheels down.
  const f = rolling(150 / 3.6);
  let slip = 0, lift = Infinity;
  const watch = (): void => {
    const h = f.position.clone().set(0, 0, 1).applyQuaternion(f.quaternion), s = f.velocity.length();
    slip = Math.max(slip, Math.acos(Math.min(1, h.dot(f.velocity) / s)) * DEG);
    lift = Math.min(lift, ...f.cornerStates.map((st) => st.tireLoad));
  };
  cruise(f, 150 / 3.6, 0.5, 0.4, watch);
  cruise(f, 150 / 3.6, -0.5, 0.4, watch);
  cruise(f, 150 / 3.6, 0, 4, watch);
  check('E2-S19 stable at 150 km/h: a double flick settles, under 8° of slip and no wheel off the ground',
    slip < 8 && Math.abs(f.omega.y) < 0.02 && lift > 0, `peak slip ${slip.toFixed(1)}°, final yaw rate ${f.omega.y.toFixed(3)} rad/s, lightest wheel ${lift.toFixed(0)} N`);
}

function slopes(check: Report): void {
  for (const [name, terrain] of [['30 % up', slope(0.3, 'dirt')], ['30 % down', slope(-0.3, 'dirt')], ['30 % side slope', slope(0.3, 'dirt', true)]] as const) {
    const v = prado(terrain);
    run(v, 2, HOLD);
    const from = v.position.clone();
    run(v, 8, HOLD);
    check(`E2-S19 holds on the handbrake, ${name}: the tyre model's creep, under 5 cm/s`, v.position.distanceTo(from) < 0.4 && v.telemetry.speed < 0.05,
      `${v.position.distanceTo(from).toFixed(3)} m in 8 s, roll ${(rollOf(v) * DEG).toFixed(1)}°`);
  }
  const climb = (grade: number, mode: TransferMode): number => {
    const v = prado(slope(grade, 'dirt'), mode);
    const z = v.position.z;
    run(v, 10, GO);
    return (v.position.z - z) * Math.hypot(1, grade);
  };
  const low = climb(0.45, 2), high = climb(0.45, 0);
  check('E2-S19 climbs a 45 % dirt slope from rest in 4L', low > 20, `${low.toFixed(1)} m in 10 s; 4H open ${high.toFixed(1)} m`);
  const creep = prado(FLAT, 2);
  run(creep, 0.6, { ...REST, throttle: 0.3 });
  run(creep, 8, REST);
  check('E2-S19 4L creeps at 2–4 km/h (idle in the 40:1 first gear) with no pedals', creep.telemetry.speedKph > 2 && creep.telemetry.speedKph < 4,
    `${creep.telemetry.speedKph.toFixed(1)} km/h`);
}

function transfer(check: Report): void {
  const v = prado();
  const box = CAR.transfer!;
  const names = box.labels.join(', ');
  const esp = ([0, 1, 2] as const).map((mode) => {
    const c = prado(FLAT, mode);
    run(c, 0.1, REST);
    return c.telemetry.espSuspended;
  });
  check('E2-S19 full-time 4x4: 4H drives both axles, the locked modes switch ESP off', names === '4H, 4H BLOQ, 4L' && v.transferMode === 0 && esp.join() === 'false,true,true',
    `${names}; ESP suspended ${esp.join('/')}`);
  run(v, 1, GO);
  const [front, rear] = [v.cornerStates[0].wheelOmega, v.cornerStates[2].wheelOmega];
  check('E2-S19 4H with the centre open: front wheels turn under power', front > 1 && rear > 1, `${front.toFixed(1)} and ${rear.toFixed(1)} rad/s`);
}

const at = (start: number): (typeof OBSTACLES)[number] => {
  const ob = OBSTACLES.find((o) => o.start === start);
  if (ob === undefined) throw new Error(`E2-S19: no obstacle at ${start}`);
  return ob;
};

function paseo(check: Report): void {
  const terrain = new DriveTerrain();
  const runs = [[14320, 'crossed ruts'], [7970, 'rock staircase'], [10225, 'deep mud']].map(([s, name]) => ({ name, t: cross(terrain, at(s as number), { car: 'prado' }) }));
  for (const { name, t } of runs) {
    const c = t.crossings[0];
    check(`E2-S19 Paseo: gets over the ${name}`, t.passed && t.backed === 0,
      `${c.time.toFixed(1)} s, slowest ${c.slowest.toFixed(2)} m/s, ${c.hanging} wheels up, pitch ${c.pitch.toFixed(0)}°, roll ${c.roll.toFixed(0)}°, scrapes ${c.scrape.toFixed(1)} s`);
  }
  const ford = driveTrail(terrain, fords[0].s - 25, 50, { car: 'prado' });
  check('E2-S19 Paseo: drives through a ford', ford.s >= 50 && ford.resets === 0 && ford.wet, `${ford.s.toFixed(0)} m in ${ford.time.toFixed(1)} s, wet ${ford.wet}`);
}

export function runPrado(check: Report): void {
  atRest(check);
  straightLine(check);
  cornering(check);
  slopes(check);
  transfer(check);
  paseo(check);
}
