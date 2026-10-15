/**
 * Switchable-world delegation suite (E3-S4 T3, R11–R12).
 *
 * Runs under plain node (`node:test` + `node:assert/strict`, zero new
 * dependencies) over compiled output. Covers only delegation behavior of
 * `SwitchableTerrain` / `SwitchableObstacles` with plain stub samplers —
 * the wrappers keep their shape (E3-S6 owns the rework). Deterministic,
 * no I/O, no randomness, no wall-clock.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type {
  Obstacle,
  ObstacleSampler,
  TerrainSampler,
} from '../../src/vehicle/vehicle';
import {
  SwitchableObstacles,
  SwitchableTerrain,
} from '../../src/world/ring/ringWorld';
import type { RingTerrain } from '../../src/world/ring/ringTerrain';

// ------------------------------------------------------------------- stubs

/** Constant-base terrain stub; the `x`/`z` terms prove coordinates pass through. */
function stubTerrain(
  base: number,
  mu: number,
  kind: string,
  nx: number,
  ny: number,
  nz: number,
): TerrainSampler {
  return {
    heightAt: (x: number, z: number): number => base + x + 2 * z,
    normalAt: (_x: number, _z: number, out: THREE.Vector3): THREE.Vector3 =>
      out.set(nx, ny, nz),
    surfaceMuAt: (_x: number, _z: number): number => mu,
    surfaceKindAt: (_x: number, _z: number): string => kind,
  };
}

/** Obstacle stub reporting a fixed mark list per call. */
function stubObstacles(marks: Obstacle[]): ObstacleSampler {
  return {
    near: (_x: number, _z: number, out: Obstacle[]): number => {
      out.push(...marks);
      return marks.length;
    },
  };
}

const SMALL_MARK: Obstacle = { x: 1, z: 2, radius: 0.5, top: 3 };
const RING_MARKS: Obstacle[] = [
  { x: 10, z: 20, radius: 1, top: 4 },
  { x: 30, z: 40, radius: 2, top: 5 },
];

/** Wires both sides with distinct stubs; SMALL base 10, RING base 100. */
function wiredTerrain(): SwitchableTerrain {
  const sw = new SwitchableTerrain();
  sw.small = stubTerrain(10, 0.5, 'small-kind', 1, 0, 0);
  // `ring` is typed as `RingTerrain | null` (shape freeze) — the stub only
  // needs the `TerrainSampler` surface, so cast at the seam.
  sw.ring = stubTerrain(100, 0.9, 'ring-kind', 0, 0, 1) as unknown as RingTerrain;
  return sw;
}

function wiredObstacles(): SwitchableObstacles {
  const sw = new SwitchableObstacles();
  sw.small = stubObstacles([SMALL_MARK]);
  sw.ring = stubObstacles(RING_MARKS);
  return sw;
}

// ------------------------------------------------------------ R11–R12

describe('switchable world delegation (R11–R12)', () => {
  it('R11: terrain routes to the small world when useRing is false', () => {
    const sw = wiredTerrain();
    sw.useRing = false;
    const out = new THREE.Vector3();
    assert.equal(sw.heightAt(3, 4), 10 + 3 + 2 * 4);
    assert.equal(sw.normalAt(3, 4, out), out);
    assert.deepEqual([out.x, out.y, out.z], [1, 0, 0]);
    assert.equal(sw.surfaceMuAt(3, 4), 0.5);
    assert.equal(sw.surfaceKindAt(3, 4), 'small-kind');
  });

  it('R11: flipping useRing flips terrain answers to the ring world', () => {
    const sw = wiredTerrain();
    sw.useRing = false;
    assert.equal(sw.heightAt(3, 4), 10 + 3 + 2 * 4);
    sw.useRing = true;
    const out = new THREE.Vector3();
    assert.equal(sw.heightAt(3, 4), 100 + 3 + 2 * 4);
    sw.normalAt(3, 4, out);
    assert.deepEqual([out.x, out.y, out.z], [0, 0, 1]);
    assert.equal(sw.surfaceMuAt(3, 4), 0.9);
    assert.equal(sw.surfaceKindAt(3, 4), 'ring-kind');
    sw.useRing = false;
    assert.equal(sw.heightAt(3, 4), 10 + 3 + 2 * 4);
    assert.equal(sw.surfaceKindAt(3, 4), 'small-kind');
  });

  it('R11: obstacles route to the active side and flip with useRing', () => {
    const sw = wiredObstacles();
    sw.useRing = false;
    let out: Obstacle[] = [];
    assert.equal(sw.near(0, 0, out), 1);
    assert.deepEqual(out, [SMALL_MARK]);
    sw.useRing = true;
    out = [];
    assert.equal(sw.near(0, 0, out), 2);
    assert.deepEqual(out, RING_MARKS);
    sw.useRing = false;
    out = [];
    assert.equal(sw.near(0, 0, out), 1);
    assert.deepEqual(out, [SMALL_MARK]);
  });

  it('R12: obstacles with the active side unset return 0 without throwing', () => {
    const sw = new SwitchableObstacles();
    sw.small = stubObstacles([SMALL_MARK]);
    // Ring side never set: active-side miss must not throw.
    sw.useRing = true;
    const out: Obstacle[] = [];
    assert.equal(sw.near(7, 8, out), 0);
    assert.deepEqual(out, []);
    // Fully empty wrapper: neither flag may throw.
    const bare = new SwitchableObstacles();
    for (const useRing of [false, true]) {
      bare.useRing = useRing;
      const scratch: Obstacle[] = [];
      assert.equal(bare.near(7, 8, scratch), 0);
      assert.deepEqual(scratch, []);
    }
  });

  it('R12: terrain with no active world throws loudly, never another world height', () => {
    // Only the small side set, ring requested: must throw, not answer small.
    const smallOnly = new SwitchableTerrain();
    smallOnly.small = stubTerrain(10, 0.5, 'small-kind', 1, 0, 0);
    smallOnly.useRing = true;
    assert.throws(() => smallOnly.heightAt(3, 4), /sin mundo activo/);
    // Only the ring side set, small requested: must throw, not answer ring.
    const ringOnly = new SwitchableTerrain();
    ringOnly.ring = stubTerrain(100, 0.9, 'ring-kind', 0, 0, 1) as unknown as RingTerrain;
    ringOnly.useRing = false;
    assert.throws(() => ringOnly.heightAt(3, 4), /sin mundo activo/);
    // Nothing set: both flags throw.
    const bare = new SwitchableTerrain();
    for (const useRing of [false, true]) {
      bare.useRing = useRing;
      assert.throws(() => bare.heightAt(3, 4), /sin mundo activo/);
    }
  });
});
