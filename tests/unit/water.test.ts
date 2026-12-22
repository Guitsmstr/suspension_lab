import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BufferAttribute } from 'three';
import { splashLevel } from '../../src/audio/splash';
import type { TrailWheelSample } from '../../src/vehicle/vehicle';
import { FordWater } from '../../src/world/cocora/fordWater';
import { PATCHES, WATER_Y, routePoint } from '../../src/world/cocora/route';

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

test('splash: silent when dry or stopped, louder with speed and depth, capped at 1', () => {
  assert.equal(splashLevel([wheel({ kind: 'mud' }), wheel({ immersion: 0 }), wheel({ speed: 0 })]), 0);
  const slow = splashLevel([wheel({ speed: 1 })]);
  const fast = splashLevel([wheel({ speed: 4 })]);
  const shallow = splashLevel([wheel({ speed: 4, immersion: 0.05 })]);
  assert.ok(slow > 0 && fast > slow && fast > shallow);
  assert.equal(splashLevel(Array(4).fill(wheel({ speed: 20 }))), 1);
});
