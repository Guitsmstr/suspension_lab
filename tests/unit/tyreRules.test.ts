import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRY, DUST, dripRate, dustEnergy, dustPastTyre, dustRate, dustiness, loadGain, mudRate, rinse, shed, splash, stoneRate } from '../../src/world/cocora/tyreRules';
import { CocoraTerrain } from '../../src/world/cocora/terrain';
import { routePoint } from '../../src/world/cocora/route';
import { soilAt, type Soil } from '../../src/world/cocora/soil';
import type { TrailSurfaceInfo } from '../../src/world/surface';

const LOAD = 2800;
const soil = (part: Partial<Soil>): Soil => ({ clay: 0, stones: 0, pebbles: 0, rock: 0, bark: 0, wet: 0, edge: 1, ...part });
const terrain = new CocoraTerrain();
function soilUnder(x: number, z: number): Soil {
  const out = soil({}), at = { s: 0, o: 0, distanceSq: Infinity, halfWidth: 0, span: -1 };
  const info: TrailSurfaceInfo = { kind: 'gravel', mu: 0, rolling: 0, waterDrag: 0, depth: 0, groundY: 0 };
  terrain.surfaceInfoAt(x, z, info);
  terrain.project(x, z, at);
  soilAt(x, z, info.kind, info.depth, at, out);
  return out;
}
function onTrail(s: number, offset: number): Soil {
  const p = routePoint(s, offset, { x: 0, z: 0, yaw: 0, halfWidth: 0 });
  return soilUnder(p.x, p.z);
}

test('tyre rules: a crawl raises no dust, then speed raises it gradually', () => {
  for (const kmh of [0, 3, 6, 9]) assert.equal(dustEnergy(kmh / 3.6, 0, LOAD), 0, `${kmh} km/h`);
  let last = 0;
  for (let kmh = 10; kmh <= 40; kmh += 2) {
    const now = dustEnergy(kmh / 3.6, 0, LOAD);
    assert.ok(now > last && now - last < 0.12, `${kmh} km/h rises without a step`);
    last = now;
  }
  assert.ok(dustRate(dustEnergy(3, 0, LOAD)) < dustRate(dustEnergy(8, 0, LOAD)));
});

test('tyre rules: slip raises dust at any speed, in proportion to load', () => {
  assert.equal(dustEnergy(0, DUST.slip, LOAD), 0, 'normal traction slip stays clean');
  assert.ok(dustEnergy(0, 3, LOAD) > 0.3);
  assert.ok(dustEnergy(2, 3, LOAD) >= dustEnergy(0, 3, LOAD));
  assert.ok(dustEnergy(0, 3, LOAD / 2) < dustEnergy(0, 3, LOAD));
  assert.equal(dustEnergy(9, 9, 0), 0, 'a hanging wheel raises nothing');
  assert.equal(loadGain(-5), 0);
});

test('tyre rules: dust needs dry fines', () => {
  const clay = dustiness(soil({ clay: 1 })), gravel = dustiness(soil({ clay: 0.4, stones: 0.6 })), rock = dustiness(soil({ rock: 0.75, stones: 0.25 }));
  assert.ok(clay === 1 && gravel > 0.8 && rock < 0.1);
  assert.equal(dustiness(soil({})), 0, 'grass');
  assert.equal(dustiness(soil({ clay: 1, wet: 0.7 })), 0, 'damp clay');
  assert.equal(dustPastTyre(1, 0), 0, 'wet tyre');
  assert.equal(dustPastTyre(0, 0), 1);
});

test('tyre rules: the soil under the wheels is the one the ground shows', () => {
  assert.ok(dustiness(onTrail(8, 1.5)) > 0.7, 'dry trail');
  assert.equal(dustiness(soilUnder(30, -60)), 0, 'pasture reports gravel too, but it is grass');
  assert.ok(dustiness(onTrail(53, 0.7)) < 0.1, 'rock garden');
  assert.equal(dustiness(onTrail(161.2, 0.7)), 0, 'wet stones at the ford');
  let damp = 0;
  for (let o = -1.6; o < 1.6; o += 0.1) damp = Math.max(damp, onTrail(147.5, o).wet);
  assert.ok(damp > 0.6, 'puddles in the ditch');
});

test('tyre rules: stones and mud need slip; the ford only ripples at a crawl', () => {
  const dry = soil({ clay: 0.5, stones: 0.5 });
  assert.equal(stoneRate(1.2, LOAD, dry), 0);
  assert.ok(stoneRate(6, LOAD, dry) > stoneRate(3, LOAD, dry) && stoneRate(6, LOAD, soil({ rock: 1 })) < 0.2 * stoneRate(6, LOAD, dry));
  assert.equal(mudRate(1, 0.2, LOAD), 0);
  assert.ok(mudRate(0, 3, LOAD) > 10 && mudRate(5, 0, LOAD) > 3);
  assert.equal(splash(0.7, 0, 0.2), 0);
  assert.ok(splash(3, 0, 0.2) > 0 && splash(6, 0, 0.2) > splash(3, 0, 0.2) && splash(6, 0, 0.05) < splash(6, 0, 0.16));
});

test('tyre rules: a tyre dries with the distance it rolls', () => {
  let wet = 1, metres = 0;
  for (; dustPastTyre(wet, 0) < 0.5; metres += 0.1) wet = shed(wet, 0.1, DRY.water, 0.03);
  assert.ok(metres > 5 && metres < 12, `dust is back after ${metres.toFixed(1)} m`);
  assert.ok(shed(1, 0, DRY.water, 1) > 0.95, 'standing still barely dries it');
  assert.ok(dripRate(1, 2) > 5 && dripRate(0.3, 2) === 0 && dripRate(1, 0) === 0);
  assert.ok(rinse(3, 0.2) > rinse(1, 0.2) && rinse(3, 0) === 0);
});
