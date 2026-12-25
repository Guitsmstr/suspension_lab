import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MirrorOptics, type MirrorSetting } from '../../src/render/mirrorOptics';

const EYE = new THREE.Vector3(0.395, 0.812, -0.196);
const LEVEL = new THREE.Matrix4();

/** A glass of the given size that faces back. */
function pane(x: number, y: number, z: number, w: number, h: number): THREE.Vector3[] {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => new THREE.Vector3(x + u * w / 2, y + v * h / 2, z));
}

const INSIDE = pane(0, 0.894, 0.21, 0.245, 0.06), LEFT = pane(0.956, 0.617, 0.325, 0.15, 0.185), RIGHT = LEFT.map((p) => new THREE.Vector3(-p.x, p.y, p.z));

function look(outline: THREE.Vector3[], setting: Pick<MirrorSetting, 'aim' | 'radius'>, car = LEVEL, eye = EYE.clone()): { optics: MirrorOptics; camera: THREE.PerspectiveCamera } {
  const optics = new MirrorOptics(outline, EYE, setting), camera = new THREE.PerspectiveCamera();
  optics.aim(camera, eye.applyMatrix4(car), car);
  return { optics, camera };
}

/** Where on the glass a point behind the car shows: -1..1 to the right for the driver, who sees the picture from its back, and up. */
function seen(camera: THREE.Camera, x: number, y: number, z: number): THREE.Vector3 {
  const p = new THREE.Vector3(x, y, z).project(camera);
  return p.setX(-p.x);
}

test('a mirror shows the point it is aimed at in its middle, right and left as the driver has them', () => {
  const { camera } = look(INSIDE, { aim: [0, 0.8, -2.4], radius: Infinity });
  const middle = seen(camera, 0, 0.8, -2.4);
  assert.ok(Math.abs(middle.x) < 1e-6 && Math.abs(middle.y) < 1e-6, `${middle.x} ${middle.y}`);
  // Looking ahead, the left side of the car is on the left; in a mirror it stays there.
  assert.ok(seen(camera, 3, 0.8, -20).x < seen(camera, 0, 0.8, -20).x);
  assert.ok(seen(camera, 0, 3, -20).y > seen(camera, 0, 0, -20).y, 'not upside down');
  assert.ok(seen(camera, 0, 0.8, 5).z > 1 || seen(camera, 0, 0.8, 5).z < -1, 'nothing from ahead of the car');
});

test('a flat mirror obeys the law of reflection for any place of the head', () => {
  const setting = { aim: [0, 0.8, -2.4], radius: Infinity } as const;
  for (const shift of [new THREE.Vector3(), new THREE.Vector3(-0.1, 0.05, 0.08), new THREE.Vector3(0.12, -0.04, 0)]) {
    const eye = EYE.clone().add(shift), { optics, camera } = look(INSIDE, setting, LEVEL, eye.clone()), n = optics.back.clone().negate();
    // The camera stands where the eye appears behind the glass.
    const image = eye.clone().addScaledVector(n, -2 * eye.clone().sub(optics.centre).dot(n));
    assert.ok(camera.position.distanceTo(image) < 1e-6);
    // A ray from the eye that bounces at a point of the glass is seen at the place of that point in the picture.
    const at = optics.centre.clone().addScaledVector(optics.right, 0.08).addScaledVector(optics.up, 0.02);
    const way = at.clone().sub(eye).reflect(n), far = at.clone().addScaledVector(way, 30).project(camera), uv = optics.place(at, new THREE.Vector2());
    assert.ok(Math.abs(far.x - (2 * uv.x - 1)) < 1e-6 && Math.abs(far.y - (2 * uv.y - 1)) < 1e-6, `${far.x} ${far.y}`);
  }
});

test('door mirrors show their own side with the flank of the car at the inner edge, and more than a flat glass', () => {
  for (const [outline, side] of [[LEFT, 1], [RIGHT, -1]] as const) {
    const { camera } = look(outline, { aim: [side * 3.4, 0.1, -20], radius: 1.4 }), flat = look(outline, { aim: [side * 3.4, 0.1, -20], radius: Infinity }).camera;
    const flank = seen(camera, side * 0.95, 0.2, -2), beside = seen(camera, side * 6, 0, -25);
    assert.ok(Math.abs(flank.x) < 1 && Math.abs(flank.y) < 1, `flank ${flank.x} ${flank.y}`);
    assert.ok(Math.abs(beside.x) < 1 && side * beside.x < side * flank.x, 'the flank is on the side of the car');
    const angle = (c: THREE.Camera): number => 2 * Math.atan(1 / c.projectionMatrix.elements[0]);
    assert.ok(angle(camera) > 1.4 * angle(flat), `${angle(camera)} against ${angle(flat)}`);
    assert.ok(camera.near > 0 && camera.near < 0.6, 'nothing close to the glass is lost');
  }
});

test('the horizon stays level with the world when the car leans and climbs', () => {
  const setting = { aim: [3.4, 0.1, -20], radius: 1.4 } as const;
  const car = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.18, 0.7, 0.1)).setPosition(120, 34, -56), { camera } = look(LEFT, setting, car);
  // Far points at the height of the camera lie on the horizon: a straight line, tilted against the car but not in the world.
  const back = new THREE.Vector3(0, 0, -1).transformDirection(car), side = new THREE.Vector3(back.z, 0, -back.x), p = (s: number): THREE.Vector3 =>
    camera.position.clone().addScaledVector(back.clone().setY(0).normalize(), 5000).addScaledVector(side, s).setY(camera.position.y).applyMatrix4(camera.matrixWorldInverse);
  const up = new THREE.Vector3(0, 1, 0).transformDirection(camera.matrixWorldInverse);
  for (const s of [-1500, 0, 1500]) assert.ok(Math.abs(p(s).dot(up)) < 1e-6);
  assert.ok(camera.matrixWorldInverse.determinant() > 0.999, 'the picture is not turned inside out');
});

test('the places of the glass in the picture run from corner to corner', () => {
  const { optics } = look(LEFT, { aim: [3.4, 0.1, -20], radius: 1.4 }), uv = LEFT.map((p) => optics.place(p, new THREE.Vector2()));
  assert.ok(Math.min(...uv.map((p) => p.x)) < 0.01 && Math.max(...uv.map((p) => p.x)) > 0.99);
  // The eye behind the glass has the left side of the car on its right.
  assert.ok(uv[1].x > uv[0].x && uv[2].y > uv[1].y);
});
