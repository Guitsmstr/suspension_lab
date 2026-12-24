/** Plants of the páramo and the cloud forest along the Paseo del Cocora (E2-S15). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CARS } from '../../src/vehicle/cars';
import type { SolidSpec } from '../../src/vehicle/solidContacts';
import { CELL, plantCell } from '../../src/world/drive/cells';
import { CHAPTERS } from '../../src/world/drive/chapters';
import { giveWay } from '../../src/world/drive/dissolve';
import { floraLooks } from '../../src/world/drive/flora';
import cells from '../../src/world/drive/flora/cells.json';
import { FLORA_SPECIES, logTilt, shapeOf } from '../../src/world/drive/floraSpecies';
import { SHADOWS, type Look } from '../../src/world/drive/looks';
import { drivePoint } from '../../src/world/drive/route';
import { SPECIES, speciesIndex, type Plant } from '../../src/world/drive/species';
import { DriveTerrain } from '../../src/world/drive/terrain';
import { coarsened, fromAfar, runsOf } from '../../src/world/drive/thinning';

/** Most triangles one plant may cost: close by, and from the end of its shadow on. */
const LIMITS: Record<string, readonly [number, number]> = {
  'frailejon-old': [2700, 900], 'frailejon-adult': [2200, 660], 'frailejon-low': [2200, 600], tussock: [220, 130], cushion: [480, 480], chite: [180, 80],
  encenillo: [4500, 2000], laurel: [5600, 2400], arch: [5000, 2200], yarumo: [2200, 1150], 'tree-fern': [800, 140], bromeliad: [320, 100], 'fern-clump': [180, 60], 'mossy-log': [800, 400],
};
const shape = (look: Look): THREE.BufferGeometry => look.parts[0].geometry;
const coarseOf = (look: Look): number => look.coarse ?? SHADOWS;
/** Triangles sent for a plant `away` metres off. */
const sent = (look: Look, away: number): number => fromAfar(shape(look), away, look.whole!, coarseOf(look)).drawRange.count / 3;
const row = (look: Look) => FLORA_SPECIES.find((s) => s.id === look.species[0])!;
const plant = (id: string, more: Partial<Plant> = {}): Plant => ({ species: speciesIndex(id), x: 1990, y: 400, z: 540, size: 1, yaw: 0, u: 0.5, v: 0.5, ...more });

describe('plants of the páramo and the cloud forest', () => {
  const full = floraLooks(false), again = floraLooks(false), low = floraLooks(true);

  it('has a shape for every row and a row for every shape', () => {
    assert.deepEqual(new Set(full.map((l) => l.species[0])), new Set(FLORA_SPECIES.map((s) => s.id)));
    // The far cards need a picture of everything on the widest lattice.
    for (const look of full) assert.equal(look.card !== undefined, row(look).grid === 'canopy', look.species[0]);
  });

  it('keeps every shape in budget, sound and the same each time', () => {
    full.forEach((look, i) => {
      const g = shape(look), id = `${look.species[0]} ${look.piece ?? ''}`, limits = LIMITS[look.species[0]];
      assert.ok(sent(look, 0) <= limits[0], `${id}: ${sent(look, 0)} triangles`);
      assert.ok(sent(look, SHADOWS) <= limits[1], `${id}: ${sent(look, SHADOWS)} triangles from afar`);
      assert.ok(sent(low[i], 0) <= sent(look, 0), id);
      for (const name of ['position', 'normal', 'uv', 'color', 'trait', 'thin']) {
        const a = g.getAttribute(name).array;
        assert.ok(a.every(Number.isFinite), `${id} ${name}`);
        assert.deepEqual(a, shape(again[i]).getAttribute(name).array, `${id} ${name} repeats`);
      }
      assert.ok(g.getAttribute('uv').array.every((v) => v >= 0 && v <= 1), id);
      assert.ok(g.boundingBox!.min.y < 0, `${id} stands in the ground`);
    });
  });

  it('is one plant at every distance: leaves only go one by one, wood stays', () => {
    for (const look of [...full, ...low]) {
      const { fine, coarse, shade } = runsOf(shape(look))!, thin = shape(look).getAttribute('thin');
      for (const { index, ranks } of [fine, coarse, shade]) index.forEach((v, k) => assert.equal(thin.getW(v), Math.fround(ranks[Math.floor(k / 3)]), look.species[0]));
      assert.ok(shade.ranks.length > 0 && shade.ranks.length <= fine.ranks.length);
      // A band never lacks a leaf that the shader still shows at its near end.
      for (let away = coarseOf(look); away < look.to; away += 10) assert.ok(sent(look, away) >= sent(look, away + 10));
    }
  });

  it('gives way to the sight of the car from outside, never around the driver', () => {
    // The head leans up to 0.2 m out of its place, and the middle of the car is taken 1 m over the ground, wherever its body is.
    for (const { driverEye } of Object.values(CARS)) if (driverEye) assert.equal(giveWay(Math.hypot(...driverEye) + 0.7), 0);
    // The nearest an outer camera comes to the car [m].
    assert.equal(giveWay(3), 1);
  });

  it('sends every triangle of a shape that never thins out', () => {
    const scan = coarsened(new THREE.SphereGeometry(1, 24, 16), 0.3), near = fromAfar(scan, 0, 0, 24), far = fromAfar(scan, 24, 0, 24), shade = far.userData.shade as [number, number];
    assert.equal(near.drawRange.count, new THREE.SphereGeometry(1, 24, 16).index!.count);
    assert.ok(far.drawRange.count > 0 && far.drawRange.count < near.drawRange.count);
    assert.deepEqual(shade, [far.drawRange.count, far.index!.count - far.drawRange.count]);
  });

  it('frames each far card around its plant, and lets it take over far away', () => {
    for (const look of [...full, ...low]) {
      const { card, to, fade } = look, box = shape(look).boundingBox!;
      if (!card) continue;
      assert.ok(to - fade > (full.includes(look) ? 70 : 45), look.species[0]);
      assert.ok(box.max.y <= card.height + card.low, `${look.species[0]}: ${box.max.y.toFixed(2)} m tall`);
      assert.ok(box.min.y > card.low, `${look.species[0]}: the foot at ${box.min.y.toFixed(2)} m touches the next picture`);
      const wide = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z);
      assert.ok(wide <= card.width / 2 * 1.28, `${look.species[0]}: ${wide.toFixed(2)} m to a side`);
    }
  });

  it('fits every shape in the ball that decides whether it is in view', () => {
    for (const look of full) {
      const { id, tall, wide, grid } = row(look), pos = shape(look).getAttribute('position'), middle = tall / 2, ball = Math.hypot(middle, wide) * 1.25;
      // Trees also differ in height for the same width.
      for (const k of grid === 'canopy' || id === 'arch' ? [0.85, 1.2] : [1]) for (let i = 0; i < pos.count; i++) {
        const far = Math.hypot(pos.getX(i), Math.max(0, pos.getY(i) * k) - middle, pos.getZ(i));
        assert.ok(far <= ball, `${id}: ${far.toFixed(2)} m from the middle, seen to ${ball.toFixed(2)} m`);
      }
    }
  });

  it('packs the atlas without overlaps', () => {
    const all = Object.values(cells);
    all.forEach(([x, y, w, h], i) => {
      assert.ok(x >= 0 && y >= 0 && x + w <= 2048 && y + h <= 2048);
      for (const [p, q, r, t] of all.slice(i + 1)) assert.ok(x + w <= p || p + r <= x || y + h <= q || q + t <= y, `${[x, y, w, h]} on ${[p, q, r, t]}`);
    });
  });

  it('leaves the lattices alone where neither moor nor cloud forest grows', () => {
    const biome = { pasture: 1, palms: 0.5, forest: 0, moor: 0, stones: 0, rock: 0, wet: 0, floor: 0, mist: 0 };
    for (const s of FLORA_SPECIES) assert.equal(s.share({ x: 10, z: 10, biome, height: 400, trail: 2, shore: 20 }), 0, s.id);
  });
});

describe('solids of the new plants', () => {
  const solids = (p: Plant): SolidSpec[] => {
    const out: SolidSpec[] = [];
    SPECIES[p.species].solids?.(out, p, p.y);
    return out;
  };
  it('stops a car at trunks, brushes rosettes and shrubs, and lets grass pass', () => {
    const [column] = solids(plant('frailejon-old'));
    assert.equal(column.kind, 'rigid');
    assert.ok(column.radius < 0.3 && column.top > 401.5);
    assert.equal(solids(plant('frailejon-low', { u: 0.1 }))[0].kind, 'brush');
    assert.equal(solids(plant('frailejon-low', { u: 0.9 }))[0].kind, 'rigid');
    assert.equal(solids(plant('chite'))[0].kind, 'brush');
    assert.equal(solids(plant('tussock')).length, 0);
  });
  it('lines a log with cylinders along the slope it lies on, without a gap', () => {
    const log = plant('mossy-log', { yaw: 0.7 }), list = solids(log), tilt = logTilt(log);
    for (let i = 1; i < list.length; i++) {
      const run = Math.hypot(list[i].x - list[i - 1].x, list[i].z - list[i - 1].z);
      assert.ok(run < 2.2 * list[i].radius);
      assert.ok(Math.abs(list[i].base - list[i - 1].base - run * tilt) < 1e-9);
    }
  });
});

describe('the cloud forest over the trail', () => {
  it('closes over long stretches and stays clear of the cars', () => {
    const terrain = new DriveTerrain(), looks = floraLooks(false), start = CHAPTERS[3].start + 600, end = start + 700;
    const at = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 }, hit = { s: 0, o: 0, distanceSq: 0, halfWidth: 0, span: 0 }, near = new Set<string>();
    for (let s = start; s < end; s += 12) {
      drivePoint(s, 0, at);
      for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) near.add(`${Math.floor(at.x / CELL) + i},${Math.floor(at.z / CELL) + j}`);
    }
    const covered = new Set<number>(), o = new THREE.Object3D(), v = new THREE.Vector3(), hanging: string[] = [];
    for (const key of near) for (const p of plantCell(terrain, ...(key.split(',').map(Number) as [number, number]), ['canopy', 'shrub'])) {
      const { id } = SPECIES[p.species];
      if (!['encenillo', 'laurel', 'arch', 'tree-fern', 'yarumo'].includes(id)) continue;
      const set = looks.filter((l) => l.species.includes(id)), part = set[set.length > 1 ? shapeOf(p, set.length) : 0].parts[0], pos = part.geometry.getAttribute('position');
      part.place(p, o);
      o.updateMatrix();
      let lowest = Infinity;
      for (let k = 0; k < pos.count; k++) {
        terrain.project(v.fromBufferAttribute(pos, k).applyMatrix4(o.matrix).x, v.z, hit);
        const off = Math.sqrt(hit.distanceSq), up = v.y - terrain.heightAt(v.x, v.z);
        if (hit.span < 0 || off > hit.halfWidth || up < 0) continue;
        lowest = Math.min(lowest, up);
        if (hit.s >= start && hit.s < end) covered.add(Math.floor((hit.s - start) / 4));
      }
      if (lowest < 2.2) hanging.push(`${id} at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}: ${lowest.toFixed(2)} m`);
    }
    assert.deepEqual(hanging, []);
    assert.ok(covered.size * 4 > (end - start) * 0.4, `${covered.size * 4} m under crowns`);
  });
});
