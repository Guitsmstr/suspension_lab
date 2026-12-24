import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HeadLook, SEAT_FOV } from '../../src/render/headLook';

const DEG = Math.PI / 180;
const DT = 1 / 60;

function wait(head: HeadLook, seconds: number, speed = 0): void {
  for (let t = 0; t < seconds; t += DT) head.update(DT, speed);
}

test('dragging turns the head and stops softly at its limits', () => {
  const head = new HeadLook();
  head.held = true;
  head.drag(200, 0);
  wait(head, 0.4);
  assert.ok(head.yaw < -30 * DEG, 'to the right with the mouse');
  let last = head.yaw;
  let step = Infinity;
  for (let i = 0; i < 60; i++) {
    head.drag(40, -40);
    wait(head, 0.3);
    if (head.yaw < -130 * DEG) {
      assert.ok(last - head.yaw <= step + 1e-9, 'gives way less and less');
      step = last - head.yaw;
    }
    last = head.yaw;
  }
  assert.ok(head.yaw < -145 * DEG && head.yaw >= -150 * DEG, `${head.yaw / DEG}`);
  assert.ok(head.pitch > 30 * DEG && head.pitch <= 35 * DEG, `${head.pitch / DEG}`);
  for (let i = 0; i < 200; i++) head.drag(-60, 60);
  wait(head, 1);
  assert.ok(head.yaw > 145 * DEG && head.yaw <= 150 * DEG);
  assert.ok(head.pitch < -45 * DEG && head.pitch >= -50 * DEG);
  assert.ok(head.shift.x > 0.1 && head.shift.length() < 0.25, 'leans towards the window, within the seat');
});

test('the view stays where it was left until the car drives and the mouse is let go', () => {
  const head = new HeadLook();
  head.aim(1, 0.2);
  wait(head, 10);
  assert.ok(Math.abs(head.yaw - 1) < 0.01, 'standing still');
  head.held = true;
  wait(head, 10, 10);
  assert.ok(Math.abs(head.yaw - 1) < 0.01, 'held with the mouse');
  head.held = false;
  wait(head, 1.9, 10);
  assert.ok(Math.abs(head.yaw - 1) < 0.01, 'two seconds of grace');
  wait(head, 4, 10);
  assert.ok(Math.abs(head.yaw) < 0.02 && Math.abs(head.pitch) < 0.02 && head.shift.length() < 0.005);
});

test('looking ahead again, and the lens of the mouse wheel', () => {
  const head = new HeadLook();
  head.aim(-1.2, 0);
  head.zoom(-5000);
  wait(head, 2);
  assert.ok(Math.abs(head.fov - 35) < 0.1 && head.ahead === 0);
  head.centre();
  head.update(DT, 0);
  assert.ok(head.yaw < -0.3, 'a double click turns back in a moment, not in a cut');
  wait(head, 1);
  assert.ok(Math.abs(head.yaw) < 0.001 && Math.abs(head.fov - SEAT_FOV) < 0.1 && head.ahead > 0.99);
  head.aim(-1.2, 0);
  head.centre(true);
  assert.equal(head.yaw, 0);
});
