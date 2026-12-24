/** The streamed world of the Paseo del Cocora (E2-S15 T3): what is drawn agrees with what is driven on. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { Solid } from '../../src/vehicle/solidContacts';
import { CELL, plantCell } from '../../src/world/drive/cells';
import { OBSTACLES } from '../../src/world/drive/features';
import { floraLooks } from '../../src/world/drive/flora';
import { DRIVE_BOUND, DRIVE_LENGTH, drivePoint, trailHalfWidth } from '../../src/world/drive/route';
import { PlantsView } from '../../src/world/drive/plantsView';
import { speciesIndex } from '../../src/world/drive/species';
import { DriveTerrain } from '../../src/world/drive/terrain';
import { COLUMNS, PIECE, PIECES, ROWS, SPREAD, buildPiece, pieceOrigin } from '../../src/world/drive/trailStrip';
import { WORDS } from '../../src/world/drive/groundGrid';
import { buildShade, SHADE_BLOCK, SHADE_TEXELS } from '../../src/world/drive/windowBlocks';
import { SolidStore } from '../../src/world/solids';

const at = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 }, hit = { s: 0, o: 0, distanceSq: 0, halfWidth: 0, span: 0 };
const terrain = new DriveTerrain();

/** Rows looked at: half a piece is enough of it. */
const FROM = ROWS / 4, TO = ROWS * 3 / 4;
const gaps = new Float32Array(ROWS * COLUMNS);

/** Gaps between the drawn piece and the ground of the physics where wheels go: the largest under a wheel, a patch of 19 cm, and at a single point. */
function worstGaps(piece: number, data: Uint32Array): [number, number] {
  const floats = new Float32Array(data.buffer), origin = { x: 0, z: 0 }, half = trailHalfWidth(piece * PIECE);
  buildPiece(terrain, piece, data);
  pieceOrigin(piece, origin);
  const from = (packed: number): number => (packed / 65535 - 0.5) * 2 * SPREAD;
  const px = (v: number): number => origin.x + from(data[v * WORDS] & 0xffff), pz = (v: number): number => origin.z + from(data[v * WORDS] >>> 16), py = (v: number): number => floats[v * WORDS + 1];
  let point = 0, wheel = 0;
  const middle = (u: number, v: number, w: number): number => {
    const x = (px(u) + px(v) + px(w)) / 3, z = (pz(u) + pz(v) + pz(w)) / 3;
    terrain.project(x, z, hit);
    if (Math.sqrt(hit.distanceSq) > half) return NaN;
    const gap = (py(u) + py(v) + py(w)) / 3 - terrain.heightAt(x, z);
    point = Math.max(point, Math.abs(gap));
    return gap;
  };
  for (let row = FROM; row < TO; row++) for (let c = 0; c < COLUMNS; c++) {
    const a = row * (COLUMNS + 1) + c, b = a + COLUMNS + 1;
    gaps[row * COLUMNS + c] = (middle(a, b, a + 1) + middle(a + 1, b, b + 1)) / 2;
  }
  for (let row = FROM + 1; row < TO - 1; row++) for (let c = 1; c < COLUMNS - 1; c++) {
    let sum = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) sum += gaps[(row + i) * COLUMNS + c + j];
    if (!Number.isNaN(sum)) wheel = Math.max(wheel, Math.abs(sum) / 9);
  }
  return [wheel, point];
}

describe('the trail as drawn', () => {
  it('lies within 2 cm of the ground the wheels feel, on every obstacle and along the lap', () => {
    const data = new Uint32Array((ROWS + 1) * (COLUMNS + 1) * WORDS), pieces = new Set(OBSTACLES.map((o) => Math.floor((o.start + o.end) / 2 / PIECE)));
    for (let k = 0; k < PIECES; k += 250) pieces.add(k);
    const wrong: string[] = [];
    for (const piece of pieces) {
      const [wheel, point] = worstGaps(piece, data);
      // The sharp edges of slabs and roots cut the corner of a cell of 6 cm.
      if (wheel > 0.02 || point > 0.055) wrong.push(`${piece * PIECE} m: ${(wheel * 100).toFixed(1)} cm under a wheel, ${(point * 100).toFixed(1)} cm at a point`);
    }
    assert.deepEqual(wrong, []);
  });
});

describe('cells', () => {
  it('are the same whatever was made before them', () => {
    const cells = [300, 5200, 11500, 17900, 24600].map((s) => { drivePoint(s, 0, at); return [Math.floor(at.x / CELL), Math.floor(at.z / CELL)] as const; });
    const first = cells.map(([i, j]) => plantCell(terrain, i, j)), other = new DriveTerrain();
    [...cells].reverse().forEach(([i, j], k) => assert.deepEqual(plantCell(other, i, j), first[cells.length - 1 - k]));
    assert.ok(first.every((plants) => plants.length > 0));
  });

  it('bed their boulders in the slope instead of leaving them hang over it', () => {
    const boulder = speciesIndex('boulder');
    let seen = 0;
    for (let s = 1900; s < 2700; s += 40) {
      drivePoint(s, 30, at);
      for (const p of plantCell(terrain, Math.floor(at.x / CELL), Math.floor(at.z / CELL))) {
        if (p.species !== boulder) continue;
        seen++;
        for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) assert.ok(p.y <= terrain.heightAt(p.x + x * 0.6 * p.size, p.z + z * 0.6 * p.size) + 1e-9);
      }
    }
    assert.ok(seen > 5, `${seen} boulders`);
  });
});

describe('still shade', () => {
  it('goes on from one block to the next, also down a gorge where shadows are longest', () => {
    const terrain = new DriveTerrain(), N = SHADE_TEXELS, left = new Uint8Array(N * N * 4), right = new Uint8Array(N * N * 4);
    for (const s of [5000, 7500, 11500]) {
      const { x, z } = drivePoint(s, 0, { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 }), i = Math.floor(x / SHADE_BLOCK), j = Math.floor(z / SHADE_BLOCK);
      buildShade(terrain, i, j, left);
      buildShade(terrain, i + 1, j, right);
      let across = 0, within = 0;
      for (let k = 0; k < N; k++) {
        const end = (k * N + N - 1) * 4;
        across += Math.abs(left[end] - right[k * N * 4]);
        within += Math.abs(left[end] - left[end - 4]);
      }
      assert.ok(across < 1.6 * within + 2 * N, `${s}: ${(across / N).toFixed(1)} against ${(within / N).toFixed(1)}`);
    }
  });
});

describe('plants around a moving car', () => {
  const view = (reduced: boolean): { plants: PlantsView; store: SolidStore } => {
    const store = new SolidStore(), plants = new PlantsView(terrain, store, new THREE.Vector3());
    plants.setLooks(floraLooks(reduced));
    return { plants, store };
  };
  const found: Solid[] = Array.from({ length: 4096 }, () => null!) as Solid[];
  const near = (store: SolidStore, reach: number): string[] => {
    const n = store.query(at.x, at.z, reach, found);
    assert.ok(n < found.length);
    return found.slice(0, n).map((s) => [s.x, s.z, s.radius, s.base, s.top, s.kind].join()).sort();
  };

  it('are as solid in one level as in the other, there before the car, and gone behind it', () => {
    const high = view(false), low = view(true), start = 11000;
    let most = 0;
    drivePoint(start, 0, at);
    high.plants.stream(at.x, at.z, true);
    low.plants.stream(at.x, at.z, true);
    for (let s = start; s < start + 900; s += 0.5) {
      drivePoint(s, 0, at);
      high.plants.stream(at.x, at.z);
      low.plants.stream(at.x, at.z);
      most = Math.max(most, high.store.size);
      if (s % 60 !== 0) continue;
      const fresh = view(false);
      fresh.plants.stream(at.x, at.z, true);
      // What a car at this place could touch is what a car that starts here finds.
      const want = near(fresh.store, 30);
      assert.deepEqual(near(high.store, 30), want);
      assert.deepEqual(near(low.store, 30), want);
    }
    assert.ok(high.store.size > 200 && most < 6000, `${most} solids at most`);
    high.plants.setLooks(floraLooks(true));
    assert.deepEqual(near(high.store, 30), near(low.store, 30));
  });

  it('cost no memory while nothing new comes near', () => {
    const { plants } = view(false), camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 9000), frustum = new THREE.Frustum(), m = new THREE.Matrix4();
    drivePoint(11500, 0, at);
    plants.stream(at.x, at.z, true);
    camera.position.set(at.x, at.y + 3, at.z);
    camera.lookAt(at.x + 10, at.y + 2, at.z + 10);
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const frames = (n: number): number => {
      const from = process.memoryUsage().heapUsed;
      for (let k = 0; k < n; k++) { plants.stream(at.x, at.z); plants.update(at.x, at.z, frustum); }
      return (process.memoryUsage().heapUsed - from) / n;
    };
    // Until the compiler, at work on another thread, is done with this loop, its numbers live on the heap.
    frames(2500);
    // The middle one of several: a collection may fall into any of them.
    const each = Array.from({ length: 9 }, () => frames(60)).sort((a, b) => a - b)[4];
    assert.ok(Math.abs(each) < 400, `${each.toFixed(0)} bytes a frame`);
  });
});

it('the lap is a whole number of pieces', () => assert.equal(PIECES * PIECE, DRIVE_LENGTH));

it('the wall around the world stays well away from the whole trail', () => {
  let reach = 0;
  for (let s = 0; s < DRIVE_LENGTH; s++) {
    drivePoint(s, 0, at);
    reach = Math.max(reach, Math.abs(at.x), Math.abs(at.z));
  }
  assert.ok(reach + 150 < DRIVE_BOUND, `the trail reaches ${reach.toFixed(0)} m`);
});
