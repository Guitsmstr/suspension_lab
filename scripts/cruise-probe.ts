/** Prints how well the cruise mode keeps its speed, per car, on the flat, up and down a slope of 20 %. */
import * as THREE from 'three';
import { CARS, type CarId } from '../src/vehicle/cars';
import { CruiseControl } from '../src/vehicle/cruise';
import { ParamStore } from '../src/vehicle/params';
import { Vehicle } from '../src/vehicle/vehicle';
import { ObstacleField } from '../src/world/obstacles';

const DT = 1 / 300;
const slope = (g: number) => ({
  heightAt: (_x: number, z: number) => z * g,
  surfaceAt: () => 'asphalt' as const,
  normalAt: (_x: number, _z: number, out: THREE.Vector3) => out.set(0, 1, -g).normalize(),
});

for (const car of Object.keys(CARS) as CarId[]) for (const grade of [0, 0.2, -0.2]) {
  const params = new ParamStore();
  params.applyPreset(CARS[car].preset);
  const v = new Vehicle(params, slope(grade) as never, new ObstacleField(), car);
  v.setSpawn(0, 0, 0);
  const c = new CruiseControl(), key = { throttle: 0, brake: 0, steer: 0, handbrake: false, testMode: false }, fwd = new THREE.Vector3();
  const speed = (): number => v.velocity.dot(fwd.set(0, 0, 1).applyQuaternion(v.quaternion));
  const lines: string[] = [];
  const run = (seconds: number, throttle = 0, brake = 0): void => {
    key.throttle = throttle;
    key.brake = brake;
    for (let i = 0; i < seconds / DT; i++) v.step(DT, c.step(DT, key, speed()));
  };
  const say = (name: string, seconds: number): void => {
    run(seconds / 2);
    let low = Infinity, high = -Infinity, least = Infinity, most = -Infinity, shifts = 0, gear = v.telemetry.gear;
    for (let k = 0; k < seconds * 5; k++) {
      run(0.1);
      const kph = speed() * 3.6, foot = c.out.throttle - c.out.brake;
      low = Math.min(low, kph); high = Math.max(high, kph); least = Math.min(least, foot); most = Math.max(most, foot);
      if (v.telemetry.gear !== gear) { shifts++; gear = v.telemetry.gear; }
    }
    lines.push(`   ${name}: wants ${c.target.toFixed(0)}, has ${low.toFixed(1)} to ${high.toFixed(1)}, foot ${least.toFixed(2)} to ${most.toFixed(2)}, ${shifts} shifts`);
  };
  for (let i = 0; i < 300; i++) v.step(DT, { throttle: 0, brake: 0.3, steer: 0, handbrake: true });
  c.toggle(speed());
  say('rest', 4);
  run(0.1, 1); say('one tap', 8);
  for (let i = 0; i < 6; i++) { run(0.1, 1); run(0.1); }
  say('six taps', 10);
  run(3, 1); say(`held 3 s, let go at ${(speed() * 3.6).toFixed(0)}`, 10);
  run(0.1, 0, 1); say('tap brake', 8);
  run(1, 0, 1); say(`brake 1 s, let go at ${(speed() * 3.6).toFixed(0)}`, 6);
  run(3, 1);
  const from = speed() * 3.6;
  let n = 0;
  while (Math.abs(speed()) > 0.3 && n++ < 80) run(0.1, 0, 1);
  const at = v.position.z;
  run(2, 0, 1); say(`stop from ${from.toFixed(0)} in ${(n / 10).toFixed(1)} s`, 4);
  console.log(`${car}, slope ${grade * 100} %\n${lines.join('\n')}; moved ${(v.position.z - at).toFixed(2)} m, gear ${v.telemetry.gear}`);
}
