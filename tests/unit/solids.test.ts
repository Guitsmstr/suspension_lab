/** Pure geometry and store of the solid scenery (E2-S17). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  makeOutlineContact, makeOutlineFrame, outlineContactInto, outlineFrameInto, type Solid, type SolidSpec,
} from '../../src/vehicle/solidContacts';
import { POST_BREAK, POST_HOLD, SolidStore } from '../../src/world/solids';
import { addCardSolids, addRockSolids } from '../../src/world/cocora/solidShapes';

const BOX = { halfWidth: 1, front: 2, rear: -2, bottom: -0.4, top: 1 };
const spec = (x: number, z: number, radius = 0.3, top = 5): SolidSpec => ({ x, z, radius, base: -1, top, kind: 'rigid' });

function contact(s: SolidSpec, yaw = 0, y = 0.6) {
  const frame = makeOutlineFrame(), out = makeOutlineContact();
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  outlineFrameInto(BOX, new THREE.Vector3(0, y, 0), q, frame);
  return outlineContactInto(frame, s, y, out) ? out : null;
}

const near = (actual: number, expected: number): void => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

describe('outline against a vertical cylinder', () => {
  it('pushes back along the face it meets', () => {
    const c = contact(spec(0, 2.2))!;
    near(c.depth, 0.1);
    near(c.nz, -1);
    near(c.z, 2);
    near(c.y, 0.6);
  });
  it('turns with the car', () => {
    const c = contact(spec(2.2, 0), Math.PI / 2)!;
    near(c.depth, 0.1);
    near(c.nx, -1);
    near(c.x, 2);
  });
  it('points diagonally off a corner and misses beyond it', () => {
    const c = contact(spec(1.15, 2.15))!;
    near(c.nx, -Math.SQRT1_2);
    near(c.depth, 0.3 - Math.hypot(0.15, 0.15));
    assert.equal(contact(spec(1.25, 2.25)), null);
  });
  it('leaves through the nearest face when the axis is inside', () => {
    const c = contact(spec(0.9, 0))!;
    near(c.nx, -1);
    near(c.depth, 0.4);
  });
  it('ignores what passes under the car and lifts it over a graze', () => {
    assert.equal(contact(spec(0, 2.2, 0.3, 0.19)), null);
    assert.equal(contact(spec(0, 2.2, 0.3, 0.24))!.ny, 1);
    assert.equal(contact(spec(0, 2.2, 0.3, 0.6))!.ny, 0);
  });
});

describe('solid store', () => {
  const out: Solid[] = new Array(8);
  it('finds solids across cells and removes them by area', () => {
    const store = new SolidStore();
    store.add('a', [spec(7.9, 0), spec(-4000, 3000, 2)]);
    store.add('b', [spec(8.1, 0)]);
    assert.equal(store.query(8, 0, 2, out), 2);
    assert.equal(store.query(-4003.5, 3000, 2, out), 1);
    store.remove('a');
    assert.equal(store.query(8, 0, 2, out), 1);
    assert.equal(store.size, 1);
    store.add('b', []);
    assert.equal(store.query(8, 0, 2, out), 0);
  });
  it('breaks a post only above what it holds and stands it again', () => {
    const store = new SolidStore();
    const [post] = store.add('f', [{ ...spec(0, 0, 0.1), kind: 'post' }]);
    store.knock(post, POST_HOLD, 10, 1, 0);
    assert.equal(post.broken, false);
    store.knock(post, POST_HOLD + POST_BREAK, 1, 1, 0);
    assert.equal(post.broken, true);
    assert.equal(store.query(0, 0, 2, out), 0);
    store.restore();
    assert.equal(store.query(0, 0, 2, out), 1);
  });
});

describe('solid shapes', () => {
  it('drops low stones and covers a long rock with two cylinders', () => {
    const list: SolidSpec[] = [];
    addRockSolids(list, 0, 0, 0, 0, 0.3, 0, 0);
    assert.equal(list.length, 0);
    addRockSolids(list, 0, 0, 0, 0, 1, 3, Math.PI / 2);
    assert.equal(list.length, 2);
    near(list[0].x, list[1].x);
    assert.ok(list[0].z * list[1].z < 0);
  });
  it('makes a low bush card foliage only', () => {
    const list: SolidSpec[] = [];
    addCardSolids(list, 0, 0, 0, 6, 5);
    assert.deepEqual(list.map((s) => s.kind), ['brush']);
  });
});
