import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BufferAttribute } from 'three';
import { streamEarsInto, type StreamEars } from '../../src/audio/streamField';
import { softCeiling, wheelWaterInto, type WheelWater } from '../../src/audio/water';
import type { TrailWheelSample } from '../../src/vehicle/vehicle';
import { FordWater } from '../../src/world/cocora/fordWater';
import { FordWaves } from '../../src/world/drive/fordWaves';
import { drivePoint, fords } from '../../src/world/drive/route';
import { DriveTerrain } from '../../src/world/drive/terrain';
import { waterAt } from '../../src/world/drive/water';
import { PATCHES, STREAM_X, WATER_Y, routePoint, streamLevel, streamZ } from '../../src/world/cocora/route';

const wheel = (over: Partial<TrailWheelSample> = {}): TrailWheelSample => ({
  kind: 'shallowWater', x: 0, y: WATER_Y, z: 0, slipSpeed: 0, speed: 3, normalLoad: 3000, depth: 0.2, immersion: 0.2, ...over,
});

function heights(water: FordWater): { max: number; finite: boolean } {
  const p = water.mesh.geometry.getAttribute('position') as BufferAttribute;
  let max = 0, finite = true;
  for (let i = 0; i < p.count; i++) {
    const h = p.getY(i) - WATER_Y;
    if (!Number.isFinite(h)) finite = false;
    max = Math.max(max, Math.abs(h));
  }
  return { max, finite };
}

test('ford: still water stays flat, wheels raise bounded waves, and it calms down again', () => {
  for (const reduced of [false, true]) {
    const water = new FordWater(reduced);
    for (let i = 0; i < 60; i++) water.animate(1 / 60, [wheel({ kind: null, immersion: 0 })]);
    assert.equal(heights(water).max < 1e-6, true);
    const patch = PATCHES[2];
    const at = { x: 0, z: 0, yaw: 0, halfWidth: 0 };
    let peak = 0;
    for (let s = patch.start + 1; s < patch.end - 1; s += 4 / 60) {
      routePoint(s, 0.6, at);
      water.animate(1 / 60, [wheel({ x: at.x, z: at.z })]);
      const h = heights(water);
      assert.ok(h.finite);
      peak = Math.max(peak, h.max);
    }
    assert.ok(peak > 0.008 && peak <= 0.0701, `peak wave ${peak}`);
    for (let i = 0; i < 60 * 20; i++) water.animate(1 / 60, []);
    assert.ok(heights(water).max < 1e-6, 'the ford settles');
  }
});

test('drive: wheels stir the water of every ford, the current takes the foam along, and it calms down again', () => {
  const terrain = new DriveTerrain(), waves = new FordWaves(terrain), at = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 };
  const picture = waves.wakes.wakeMap.value.image as { data: Uint8Array };
  for (const { s } of fords) {
    waves.follow(s - 60, true);
    const frame = waves.wakes.wakeFrame.value;
    let most = 0;
    for (let d = -9; d < 9; d += 4 / 60) {
      drivePoint(s + d, 0.7, at);
      const depth = waterAt(at.x, at.z) - terrain.heightAt(at.x, at.z);
      waves.animate(1 / 60, [wheel({ x: at.x, z: at.z, kind: depth > 0 ? 'shallowWater' : 'gravel', immersion: Math.max(0, depth), speed: 4 })]);
      for (let i = 2; i < picture.data.length; i += 4) most = Math.max(most, picture.data[i]);
    }
    assert.ok(most > 60, `ford at ${s}: foam ${most}`);
    assert.ok(Math.hypot(frame.x - at.x, frame.y - at.z) < 40, 'the picture lies over the ford');
    for (let i = 0; i < 60 * 25; i++) waves.animate(1 / 60, []);
    for (let i = 0; i < picture.data.length; i += 4) assert.ok(picture.data[i + 2] <= 2 && Math.abs(picture.data[i] - 128) <= 2, `ford at ${s} settles`);
  }
});

const wheelWater = (...wheels: TrailWheelSample[]): WheelWater => wheelWaterInto(wheels, { slosh: 0, wash: 0, stones: 0, rolled: 0 });

test('wheel water: silent when dry, airborne or stopped', () => {
  const silent = wheelWater(wheel({ kind: 'mud' }), wheel({ kind: null }), wheel({ immersion: 0 }), wheel({ speed: 0 }));
  assert.deepEqual(silent, { slosh: 0, wash: 0, stones: 0, rolled: 0 });
});

test('wheel water: a crawl laps, speed washes, depth and spin add, every level stays within 0..1', () => {
  const crawl = wheelWater(...Array(4).fill(wheel({ speed: 5 / 3.6 })));
  const pass = wheelWater(...Array(4).fill(wheel({ speed: 20 / 3.6 })));
  assert.ok(crawl.slosh > 0.5 && crawl.wash < 0.05 && crawl.stones > 0.3, JSON.stringify(crawl));
  assert.ok(pass.wash > 0.8 && pass.slosh < crawl.slosh && pass.stones > crawl.stones, JSON.stringify(pass));
  assert.ok(wheelWater(wheel({ speed: 4 })).wash > wheelWater(wheel({ speed: 4, immersion: 0.05 })).wash);
  assert.ok(wheelWater(wheel({ speed: 0, slipSpeed: 5 })).slosh > 0, 'a wheel spinning on the spot throws water');
  const most = wheelWater(...Array(4).fill(wheel({ speed: 40, slipSpeed: 40, normalLoad: 20000 })));
  assert.ok(most.slosh <= 1 && most.wash === 1 && most.stones === 1);
});

const ears = (x: number, y: number, z: number, rightX = -1, rightZ = 0): StreamEars =>
  streamEarsInto(x, y, z, rightX, rightZ, { brookLeft: 0, brookRight: 0, rapidLeft: 0, rapidRight: 0, distance: 0 });
const power = (e: StreamEars): number => e.brookLeft ** 2 + e.brookRight ** 2 + e.rapidLeft ** 2 + e.rapidRight ** 2;

test('stream: grows without steps towards the water and is silent at the start of the valley', () => {
  let before = 0;
  for (let z = -92; z <= 22; z += 0.25) {
    const level = Math.sqrt(power(ears(16.8, 1, z)));
    assert.ok(level >= before - 1e-9 && level - before < 0.03, `z=${z}: ${before} -> ${level}`);
    before = level;
  }
  assert.ok(before > 0.5 && before <= 1, `in the ford: ${before}`);
  assert.equal(power(ears(0, 1, -92)), 0);
});

test('stream: distance matches the nearest water found by brute force', () => {
  for (const [x, z] of [[16.8, 2], [-20, 40], [0, -30], [60, 25], [-50, 10]]) {
    let nearest = Infinity;
    for (let sx = STREAM_X[0]; sx <= STREAM_X[1]; sx += 0.05) nearest = Math.min(nearest, Math.hypot(sx - x, streamLevel(sx) - 2, streamZ(sx) - z));
    assert.ok(Math.abs(ears(x, 2, z).distance - nearest) < 0.5, `${x},${z}`);
  }
});

test('stream: sides follow the listener, and the steep ravine is louder and whiter than the flat', () => {
  // West of the stream's end, all the water lies towards +x.
  const facing = ears(-60, 5, 25, 1, 0), turned = ears(-60, 5, 25, -1, 0);
  assert.ok(facing.rapidRight > 1.5 * facing.rapidLeft);
  assert.ok(Math.abs(facing.rapidRight - turned.rapidLeft) < 1e-9 && Math.abs(facing.brookLeft - turned.brookRight) < 1e-9);
  const above = (x: number): StreamEars => ears(x, streamLevel(x) + 2, streamZ(x) + 6);
  const ravine = above(-30), flat = above(16.8);
  assert.ok(power(ravine) > 1.5 * power(flat));
  assert.ok(ravine.rapidLeft > ravine.brookLeft && flat.rapidLeft < flat.brookLeft);
});

test('output ceiling: untouched below the knee, never above full scale', () => {
  for (const x of [0, 0.3, -0.8]) assert.equal(softCeiling(x), x);
  for (const x of [0.9, 1.3, 4]) assert.ok(softCeiling(x) > 0.8 && softCeiling(x) <= 1 && softCeiling(-x) === -softCeiling(x));
});
