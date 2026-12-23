/** Plants of the Paseo del Cocora: páramo and cloud forest (E2-S15). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { SolidSpec } from '../../src/vehicle/solidContacts';
import { FLORA, Flora, FloraCards, addFloraSolids, floraPose, floraSpecies, valleyShade, type Detail } from '../../src/world/drive/flora';
import cells from '../../src/world/drive/flora/cells.json';
import { cardCells } from '../../src/world/drive/flora/cards';

/** Most triangles one plant may cost, near and mid. */
const LIMITS: Record<string, readonly [number, number]> = {
  'frailejon-young': [1000, 200], 'frailejon-adult': [1800, 220], 'frailejon-old': [2200, 260], tussock: [220, 8], cushion: [480, 64], chite: [180, 12],
  encenillo: [4200, 560], laurel: [5200, 700], yarumo: [2200, 420], 'tree-fern': [900, 160], bromeliad: [320, 36], ferns: [180, 24], 'mossy-log': [800, 110],
};
const DETAILS: readonly Detail[] = ['near', 'mid'];
const triangles = (g: THREE.BufferGeometry): number => g.index!.count / 3;
const flat = (): number => 0;

describe('plants of the drive', () => {
  for (const s of FLORA) {
    it(`${s.id} keeps its size, its budget and its shape`, () => {
      for (const { seed } of s.variants) for (const [k, detail] of DETAILS.entries()) {
        const full = s.build(seed, detail, false), again = s.build(seed, detail, false), reduced = s.build(seed, detail, true);
        assert.ok(triangles(full) <= LIMITS[s.id][k], `${detail}: ${triangles(full)} triangles`);
        assert.ok(triangles(reduced) <= triangles(full));
        for (const name of ['position', 'normal', 'uv', 'color', 'trait']) {
          const a = full.getAttribute(name).array;
          assert.ok(a.every(Number.isFinite), `${detail} ${name}`);
          assert.deepEqual(a, again.getAttribute(name).array, `${detail} ${name} repeats`);
        }
        const last = full.getAttribute('position').count - 1;
        assert.ok((full.index!.array as Uint16Array).every((i) => i <= last));
        assert.ok(full.getAttribute('uv').array.every((v) => v >= 0 && v <= 1));
        const box = full.boundingBox!, top = box.max.y;
        assert.ok(box.min.y < 0, 'stands in the ground');
        assert.ok(top * s.scale[0] >= s.height[0] * 0.8 && top * s.scale[1] <= s.height[1] * 1.2, `${detail}: ${top.toFixed(2)} m tall`);
        for (const g of [full, again, reduced]) g.dispose();
      }
    });
  }

  it('differs from seed to seed', () => {
    const s = floraSpecies('frailejon-adult'), [a, b] = [1, 3].map((seed) => s.build(seed, 'near', false).getAttribute('position').array);
    assert.notDeepEqual(a, b);
  });

  it('gives every plant that ends beyond its mid level a card that holds it', () => {
    for (const s of FLORA) for (const { seed, card } of s.variants) {
      assert.equal(card === null, s.reach[1] === s.reach[2], s.id);
      if (!card) continue;
      const { size: [width, height] } = cardCells[card], box = s.build(seed, 'near', false).boundingBox!;
      assert.ok(box.max.y <= height, `${card}: ${box.max.y.toFixed(2)} m tall`);
      assert.ok(Math.max(-box.min.z, box.max.z) <= width / 2 * 1.02, `${card}: ${Math.max(-box.min.z, box.max.z).toFixed(2)} m to a side`);
    }
  });

  it('packs both atlases without overlaps', () => {
    const cards = Object.values(cardCells).map((c) => c.at);
    for (const [all, wide, high] of [[Object.values(cells), 2048, 2048], [cards, 2048, 1024]] as const) {
      all.forEach(([x, y, w, h], i) => {
        assert.ok(x >= 0 && y >= 0 && x + w <= wide && y + h <= high);
        for (const [p, q, r, t] of all.slice(i + 1)) assert.ok(x + w <= p || p + r <= x || y + h <= q || q + t <= y, `${[x, y, w, h]} on ${[p, q, r, t]}`);
      });
    }
  });

  it('shares shapes and materials, and frees them all', () => {
    const flora = new Flora(valleyShade({ value: null }), false), s = floraSpecies('tussock');
    const near = flora.level(s, 0, 'near'), other = flora.level(s, 1, 'near'), mid = flora.level(s, 0, 'mid');
    assert.equal(flora.level(s, 0, 'near'), near);
    assert.equal(other.material, near.material);
    assert.notEqual(mid.material, near.material);
    const cards = new FloraCards(2, 40, 200), made = [near.geometry, other.geometry, mid.geometry, near.material, mid.material, cards.mesh.geometry, cards.mesh.material];
    let freed = 0;
    for (const m of made) (m as THREE.EventDispatcher<{ dispose: object }>).addEventListener('dispose', () => { freed++; });
    flora.dispose();
    cards.dispose();
    assert.equal(freed, made.length);
  });

  it('never draws more cards than it holds', () => {
    const cards = new FloraCards(1, 40, 200);
    cards.set(0, { card: 'old0', x: 1, y: 2, z: 3, scale: 1, yaw: 0, tint: 1, lean: 0, wood: false });
    cards.count = 5;
    assert.equal(cards.count, 1);
    cards.dispose();
  });
});

describe('solids and poses of plants', () => {
  const solids = (id: Parameters<typeof floraSpecies>[0], yaw = 0): SolidSpec[] => {
    const out: SolidSpec[] = [];
    addFloraSolids(floraSpecies(id), 10, 20, 1, yaw, flat, out);
    return out;
  };
  it('stops a car at trunks, brushes shrubs and lets grass pass', () => {
    const [trunk] = solids('frailejon-old');
    assert.equal(trunk.kind, 'rigid');
    assert.ok(trunk.radius < 0.25 && trunk.top > 2);
    assert.equal(solids('chite')[0].kind, 'brush');
    assert.equal(solids('frailejon-young')[0].kind, 'brush');
    assert.equal(solids('tussock').length, 0);
  });
  it('lines a log with cylinders that leave no gap', () => {
    const row = solids('mossy-log', Math.PI / 2);
    for (let i = 1; i < row.length; i++) assert.ok(Math.hypot(row[i].x - row[i - 1].x, row[i].z - row[i - 1].z) < 2.2 * row[i].radius);
    assert.ok(row.every((c) => Math.abs(c.x - 10) < 1e-9));
  });
  it('rests a log on both ends and keeps trees upright', () => {
    const slope = (x: number): number => 0.3 * x, m = new THREE.Matrix4(), axis = new THREE.Vector3();
    floraPose(floraSpecies('mossy-log'), 5, 0, 1, 0, slope, m);
    axis.setFromMatrixColumn(m, 0);
    assert.ok(Math.abs(axis.y / axis.x - 0.3) < 1e-6);
    floraPose(floraSpecies('laurel'), 5, 0, 2, 1, slope, m);
    axis.setFromMatrixColumn(m, 1);
    assert.ok(axis.distanceTo(new THREE.Vector3(0, 2, 0)) < 1e-9);
    assert.ok(Math.abs(m.elements[13] - 1.5) < 1e-9);
  });
});
