import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CarVisual } from '../../src/render/carMesh';

test('Cocora mud variants bind once to a procedural car and detach to the original materials', () => {
  const car = new CarVisual('offroad');
  const original: THREE.Material[] = [];
  car.bodyGroup.traverse((obj) => { if (obj instanceof THREE.Mesh) original.push(obj.material); });
  const dirt = { value: 0 };
  car.bindTrailMud(dirt);
  const bound = car.trailMudSnapshot();
  assert.ok(bound.attached && bound.bindings.length > 0);
  dirt.value = 1;
  car.bindTrailMud(null);
  assert.equal(car.trailMudSnapshot().attached, false);
  let i = 0;
  car.bodyGroup.traverse((obj) => { if (obj instanceof THREE.Mesh) assert.equal(obj.material, original[i++]); });
  dirt.value = 0;
  car.bindTrailMud(dirt);
  assert.deepEqual(car.trailMudSnapshot(), bound);
});

test('Cocora shell variants do not mutate or leak through shared loaded materials', () => {
  const a = new CarVisual('sport'), b = new CarVisual('sport');
  const shared = new THREE.MeshPhysicalMaterial({ color: 0xaaaaaa });
  const window = new THREE.MeshPhysicalMaterial({ name: 'Glass', transmission: 1 });
  const originals = [shared, window];
  const attach = (car: CarVisual) => {
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), originals);
    group.add(mesh);
    car.attachSportBody(group);
    return mesh;
  };
  const shellA = attach(a), shellB = attach(b);
  const originalCompile = shared.onBeforeCompile;
  const dirt = { value: 1 };
  a.bindTrailMud(dirt);
  const adapted = shellA.material;
  assert.notEqual(adapted[0], shared);
  assert.equal(adapted[1], window);
  assert.equal(shared.onBeforeCompile, originalCompile);
  assert.equal(shellB.material, originals);
  a.bindTrailMud(null);
  b.bindTrailMud({ value: 0 });
  assert.notEqual(shellB.material[0], adapted[0]);
  assert.equal(shellA.material, originals);
  a.bindTrailMud(dirt);
  assert.equal(shellA.material, adapted);
});
