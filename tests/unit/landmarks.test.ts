import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { plantCell, CELL, trailDistance } from '../../src/world/drive/cells';
import { LANDMARKS, LONE_PLANTS, floorDistance, landmarkSolids } from '../../src/world/drive/landmarks';
import { landmarkShape } from '../../src/world/drive/landmarkShapes';
import { LandmarksView } from '../../src/world/drive/landmarksView';
import { RESTS } from '../../src/world/drive/obstacles';
import { SPECIES, speciesIndex } from '../../src/world/drive/species';
import { DriveTerrain } from '../../src/world/drive/terrain';
import { blocksView } from '../../src/world/drive/views';
import { SolidStore } from '../../src/world/solids';

const terrain = new DriveTerrain();

describe('landmarks of the drive', () => {
  it('give every rest something to look at', () => {
    for (const { start, end } of RESTS) assert.ok([...LANDMARKS, ...LONE_PLANTS].some(({ s }) => s >= start && s <= end), `${start}`);
  });

  it('leave the trail and the listed views free', () => {
    for (const m of LANDMARKS) {
      for (const s of landmarkSolids(m)) {
        assert.ok(trailDistance(s.x, s.z) - s.radius > 0.9, `${m.kind} ${m.s}`);
        assert.ok(s.base < terrain.heightAt(s.x, s.z) && s.top > terrain.heightAt(s.x, s.z) + 0.5, `${m.kind} ${m.s} stands on the ground`);
        assert.ok(!blocksView(s.x, s.top, s.z, s.radius), `${m.kind} ${m.s} in a view`);
      }
    }
    for (const p of LONE_PLANTS) {
      const { tall, wide } = SPECIES[speciesIndex(p.id)];
      assert.ok(trailDistance(p.x, p.z) > 4 && !blocksView(p.x, terrain.heightAt(p.x, p.z) + tall * p.size, p.z, 0.15 + wide * p.size), `${p.id} ${p.s}`);
    }
  });

  it('are drawn where they are solid', () => {
    for (const m of LANDMARKS) {
      const at = landmarkShape(m).getAttribute('position'), c = Math.cos(m.yaw), n = Math.sin(m.yaw);
      for (const s of landmarkSolids(m)) {
        let near = Infinity;
        for (let i = 0; i < at.count; i++) {
          const x = at.getX(i), z = at.getZ(i), y = m.y + at.getY(i);
          if (y > s.base && y < s.top) near = Math.min(near, Math.hypot(m.x + c * x + n * z - s.x, m.z - n * x + c * z - s.z));
        }
        // Long walls have corners only where they end.
        assert.ok(near < s.radius + (m.kind === 'herd' || m.kind === 'sign' || m.kind === 'portal' || m.kind === 'bridge' ? 0.25 : 4.6), `${m.kind} ${m.s}: ${near.toFixed(2)}`);
      }
    }
  });

  it('have floors that nothing grows through', () => {
    for (const m of LANDMARKS) {
      if (m.kind === 'herd') continue;
      for (const p of plantCell(terrain, Math.floor(m.x / CELL), Math.floor(m.z / CELL))) assert.ok(floorDistance(p.x, p.z) >= 0.4, `${SPECIES[p.species].id} in ${m.kind} ${m.s}`);
    }
  });

  it('are solid before the car is there and gone behind it, however often it passes', () => {
    const store = new SolidStore(), view = new LandmarksView(store), farm = LANDMARKS[0], held: number[] = [];
    for (let lap = 0; lap < 2; lap++) {
      for (let d = -1000; d <= 1000; d += 20) {
        view.stream(farm.x + d, farm.z);
        if (Math.abs(d) < 40) held.push(store.size);
      }
      assert.equal(store.size, 0);
    }
    assert.ok(held.every((n) => n >= landmarkSolids(farm).length) && held[0] === held[held.length / 2]);
    view.dispose();
  });
});
