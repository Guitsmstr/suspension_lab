import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WheelEffects } from '../../src/world/cocora/wheelEffects';
import type { TrailWheelSample } from '../../src/vehicle/vehicle';

const dt = 1 / 300;
const ground = { heightAt: (x: number, z: number) => x * 0.25 - z * 0.12 };
const wheel = (overrides: Partial<TrailWheelSample> = {}): TrailWheelSample => ({
  kind: 'mud', speed: 0, slipSpeed: 0, normalLoad: 2700, immersion: 0, depth: 0, x: 0, y: 0, z: 0, ...overrides,
});
function run(effects: WheelEffects, wheels: TrailWheelSample[], ticks: number) {
  for (let i = 0; i < ticks; i++) effects.step(dt, wheels, 0, 1);
  effects.render();
  return effects.snapshot();
}

test('Cocora wheel emissions respond independently to speed, slip, contact and immersion', () => {
  for (const kind of ['mud', 'shallowWater'] as const) {
    const name = kind === 'mud' ? 'mud' : 'water';
    const w = wheel({ kind, immersion: name === 'water' ? 0.2 : 0, depth: 0.22 });
    const fx = new WheelEffects(false, ground);
    const count = (speed: number, slipSpeed: number) => {
      fx.clear(true);
      return run(fx, [{ ...w, speed, slipSpeed }], 300)[name];
    };
    assert.equal(count(0, 0), 0);
    assert.ok(count(0, 2) > 0);
    const base = count(2, 1);
    assert.ok(base > 0 && count(4, 1) > base && count(2, 3) > base);
    fx.clear(true);
    assert.equal(run(fx, [{ ...w, speed: 4, normalLoad: 0, immersion: 0 }], 300)[name], 0);
    if (name === 'water') assert.ok(run(fx, [{ ...w, speed: 4, normalLoad: 0 }], 300).water > 0);
  }
  const fx = new WheelEffects(false, ground);
  const samples = [wheel({ x: -9, speed: 7 }), wheel({ x: 4, speed: 7, kind: 'gravel' }), wheel({ x: 10, speed: 7,
    kind: 'shallowWater', depth: 0.22, immersion: 0.22 }), wheel({ x: 30 })];
  samples.forEach(Object.freeze);
  const result = run(fx, samples, 100);
  const centers = fx.particles.instanceMatrix.array;
  const spray = fx.particles.geometry.getAttribute('spray').array;
  assert.ok(result.mud > 0 && result.water > 0 && result.dust > 0);
  for (let i = 0; i < result.live; i++) {
    const kind = spray[4 * i];
    const expected = kind === 1 ? -9 : kind === 2 ? 10 : 4;
    assert.ok(Math.abs(centers[i * 16 + 12] - expected) < 1);
  }
  const positions = centers.slice(0, result.live * 16);
  fx.clear(true);
  run(fx, samples, 100);
  assert.deepEqual(centers.slice(0, result.live * 16), positions, 'same seed and wheel samples');
});

test('Cocora dust follows speed, slip and load, and never comes from a crawl', () => {
  const fx = new WheelEffects(false, ground);
  const dust = (over: Partial<TrailWheelSample>) => {
    fx.clear(true);
    return run(fx, [wheel({ kind: 'gravel', ...over })], 300).dust;
  };
  assert.equal(dust({ speed: 2 }), 0);
  assert.ok(dust({ speed: 6 }) > 0 && dust({ speed: 10 }) > dust({ speed: 6 }));
  assert.ok(dust({ slipSpeed: 4 }) > 0 && dust({ slipSpeed: 4, normalLoad: 900 }) < dust({ slipSpeed: 4 }));
  assert.equal(dust({ speed: 9, slipSpeed: 9, normalLoad: 0 }), 0);
  assert.ok(dust({ kind: 'rock', speed: 8 }) < 0.5 * dust({ speed: 8 }));
  fx.clear(true);
  assert.equal(run(fx, [wheel({ kind: 'gravel', slipSpeed: 0.8 })], 300).stones, 0);
  assert.ok(run(fx, [wheel({ kind: 'gravel', slipSpeed: 6 })], 300).stones > 0);
});

test('Cocora wheels throw mud back when they spin and forward when they drag', () => {
  const fx = new WheelEffects(false, ground);
  const centre = (kappa: number) => {
    fx.clear(true);
    for (let i = 0; i < 90; i++) fx.step(dt, [wheel({ slipSpeed: 6 })], 0, 1, [{ kappa }]);
    fx.render();
    let z = 0;
    for (let i = 0; i < fx.particles.count; i++) z += fx.particles.instanceMatrix.array[i * 16 + 14] / fx.particles.count;
    return z;
  };
  assert.ok(centre(1) < -0.3 && centre(-1) > 0);
});

test('Cocora wet tyres leave fading prints and no dust until they have rolled dry; the ford rinses the body', () => {
  const fx = new WheelEffects(false, ground);
  const sample = wheel({ kind: 'mud', speed: 6 }), roll = (metres: number) => {
    for (let left = metres; left > 0; left -= 6 * dt) { sample.z += 6 * dt; fx.step(dt, [sample], 0, 1); }
    fx.render();
    return fx.snapshot();
  };
  roll(3);
  const muddy = fx.dirt.value;
  Object.assign(sample, { kind: 'shallowWater', immersion: 0.2, depth: 0.2 });
  const ford = roll(6);
  assert.ok(ford.water > 0 && fx.dirt.value < muddy && fx.dirt.value > 0.3 * muddy);
  Object.assign(sample, { kind: 'gravel', immersion: 0, depth: 0 });
  const out = roll(4);
  assert.equal(out.dust, ford.dust, 'no dust yet');
  assert.ok(out.marks > ford.marks && out.water > ford.water, 'wet prints and drops');
  const print = fx.marks.geometry.getAttribute('mark');
  assert.ok(print.getZ((ford.marks + 1) * 4) < print.getZ((out.marks - 1) * 4) && print.getZ((out.marks - 1) * 4) < 0, 'water prints fade');
  assert.ok(roll(20).dust > out.dust, 'dust is back once dry');
});

test('Cocora wheels puff when they land from a hang, but not when the car is placed on the ground', () => {
  const fx = new WheelEffects(false, ground);
  const land = () => run(fx, [wheel({ kind: 'gravel' })], 2).dust;
  run(fx, [wheel({ kind: 'gravel', normalLoad: 0 })], 100);
  assert.equal(land(), 0);
  run(fx, [wheel({ kind: 'gravel', normalLoad: 0 })], 100);
  assert.equal(land(), 3);
});

for (const reduced of [false, true]) {
  const tier = reduced ? 'mobile' : 'desktop';
  test(`Cocora ${tier} particle pool saturates, never grows and expires within one second`, () => {
    const fx = new WheelEffects(reduced, ground);
    const cap = reduced ? 96 : 256;
    const input = Array.from({ length: 4 }, () => wheel({ kind: 'shallowWater', speed: 24, immersion: 0.24, depth: 0.24 }));
    const matrix = fx.particles.instanceMatrix.array;
    const high = run(fx, input, 300);
    assert.equal(high.live, cap);
    assert.ok(high.water > 6 * cap / 5, 'producer writes past the end of the bounded ring');
    assert.ok(run(fx, [], 255).live < cap);
    assert.equal(run(fx, [], 45).live, 0);
    assert.equal(fx.particles.instanceMatrix.array, matrix);
  });

  test(`Cocora ${tier} mud tracks drape, last 60 s, and overwrite the oldest only at capacity`, () => {
    const fx = new WheelEffects(reduced, ground);
    const sample = wheel({ speed: 3 });
    const cap = reduced ? 192 : 512;
    const stride = fx.spacing + 0.00001;
    const strips = fx.marks.geometry.getAttribute('position').array;
    const moving = [sample];
    run(fx, moving, 1);
    for (let i = 1; i <= 3; i++) {
      sample.z = i * stride;
      run(fx, moving, 1);
    }
    assert.equal(fx.snapshot().marks, 3);
    assert.ok(fx.dirt.value > 0);
    const dirt = fx.dirt.value;
    const original = strips.slice(0, 36);
    for (let i = 0; i < original.length; i += 3) {
      assert.ok(Math.abs(original[i + 1] - (ground.heightAt(original[i], original[i + 2]) + 0.023)) < 1e-6);
    }
    assert.equal(run(fx, [wheel({ kind: 'gravel', x: 40 })], 18001).marks, 3);
    assert.deepEqual(strips.slice(0, 36), original);
    assert.equal(fx.dirt.value, dirt);
    assert.equal(run(fx, [wheel({ slipSpeed: 15 })], 300).marks, 3, 'spin without translation never lays track');
    fx.clear(false);
    assert.equal(fx.snapshot().marks, 3);
    assert.equal(fx.snapshot().live, 0);
    assert.equal(fx.dirt.value, 0);
    run(fx, moving, 1);
    for (let i = 4; i <= cap; i++) {
      sample.z = i * stride;
      run(fx, moving, 1);
    }
    assert.equal(fx.snapshot().marks, cap);
    assert.deepEqual(strips.slice(0, 36), original);
    sample.z = (cap + 1) * stride;
    run(fx, moving, 1);
    assert.equal(fx.snapshot().marks, cap);
    assert.notDeepEqual(strips.slice(0, 12), original.slice(0, 12));
    assert.deepEqual(strips.slice(12, 36), original.slice(12));
    fx.clear(true);
    assert.equal(fx.snapshot().marks, 0);
    assert.equal(fx.marks.geometry.getAttribute('position').array, strips);
  });
}
