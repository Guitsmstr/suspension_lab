/** Cruise mode: what each key does to the chosen speed, and how the car follows it (E2-S22). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CRUISE_MAX, CRUISE_MIN, CruiseControl, cruiseStep } from '../../src/vehicle/cruise';

const DT = 1 / 300;
/** A car that weighs nothing special: full pedal gives 3 m/s², full brake 8, and the slope pulls. */
class Rig {
  readonly cruise = new CruiseControl();
  readonly keys = { throttle: 0, brake: 0, steer: 0, handbrake: false, testMode: false };
  slope = 0;
  constructor(public speed = 0) {}
  get kph(): number { return this.speed * 3.6; }
  run(seconds: number, throttle = 0, brake = 0): void {
    Object.assign(this.keys, { throttle, brake });
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      const { throttle: gas, brake: stop, handbrake } = this.cruise.step(DT, this.keys, this.speed);
      this.speed += (3 * gas - this.slope) * DT;
      const grip = 8 * Math.max(stop, handbrake ? 0.5 : 0) * DT;
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), grip);
    }
  }
  tap(up: boolean): void { this.run(0.1, up ? 1 : 0, up ? 0 : 1); this.run(0.1); }
}
const on = (kph: number): Rig => { const r = new Rig(kph / 3.6); r.cruise.toggle(r.speed); r.run(0.1); return r; };

describe('cruise mode', () => {
  it('changes the speed finely at a crawl and more coarsely on the road', () => {
    const climb: number[] = [0];
    while (climb.at(-1)! < 60) climb.push(cruiseStep(climb.at(-1)!, true));
    assert.deepEqual(climb.slice(0, 11), [0, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14]);
    assert.deepEqual(climb.slice(-4), [45, 50, 55, 60]);
    for (let i = climb.length - 1; i > 0; i--) assert.equal(cruiseStep(climb[i], false), climb[i - 1]);
    assert.equal(cruiseStep(CRUISE_MAX, true), CRUISE_MAX);
    assert.equal(cruiseStep(CRUISE_MIN, false), 0);
  });

  it('keeps the speed it was switched on at, uphill and downhill', () => {
    for (const slope of [0, 1.5, -1.5]) {
      const r = on(18);
      r.slope = slope;
      r.run(12);
      assert.equal(r.cruise.target, 18);
      assert.ok(Math.abs(r.kph - 18) < 0.3, `${r.kph} on ${slope}`);
    }
  });

  it('goes up and stays with a tap, down and stays with another', () => {
    const r = on(20);
    r.tap(true);
    r.run(6);
    assert.ok(Math.abs(r.kph - 22) < 0.3);
    r.tap(false);
    r.tap(false);
    r.run(6);
    assert.ok(Math.abs(r.kph - 18) < 0.3);
  });

  it('keeps the speed at which a held key is let go', () => {
    const r = on(15);
    r.run(2, 1);
    const at = r.kph;
    r.run(8);
    assert.ok(at > 20 && Math.abs(r.kph - at) < 3, `${at} then ${r.kph}`);
  });

  it('brakes in earnest when the key stays down, stops, and does not go into reverse', () => {
    const r = on(40);
    r.run(3, 0, 1);
    assert.ok(Math.abs(r.speed) < 0.3, `${r.kph}`);
    r.slope = 1;
    r.run(5, 0, 1);
    assert.ok(Math.abs(r.speed) < 0.1);
    assert.ok(r.cruise.active && r.cruise.out.handbrake && r.cruise.out.brake < 0.5);
    r.tap(true);
    r.run(6);
    assert.ok(Math.abs(r.kph - CRUISE_MIN) < 0.3);
  });

  it('counts braking from the real speed when a climb holds the car back', () => {
    const r = on(30);
    r.slope = 3.4;
    r.run(3);
    const slow = r.kph;
    r.tap(false);
    assert.ok(slow < 26 && r.cruise.target < slow + 0.5, `${slow} but wants ${r.cruise.target}`);
  });

  it('ignores the key that was down when it was switched on, and the handbrake switches it off', () => {
    const r = new Rig(5);
    r.keys.throttle = 1;
    r.cruise.toggle(r.speed);
    r.run(1, 1);
    assert.equal(r.cruise.target, 18);
    r.keys.handbrake = true;
    assert.equal(r.cruise.step(DT, r.keys, r.speed), r.keys);
    assert.equal(r.cruise.active, false);
  });
});
