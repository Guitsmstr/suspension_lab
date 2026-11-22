/**
 * HUD tach scale (E2-S2 T10, R38): Tesla and 4x4 keep the legacy rpm/6800
 * fill bit-for-bit; the Kwid scales to its own 850..6200 range.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { redlinePercent, tachFill } from '../../src/ui/tach';
import { CARS } from '../../src/vehicle/cars';

function legacyFill(rpm: number): number {
  return Math.max(0, Math.min(100, (rpm / 6800) * 100));
}

describe('tachFill', () => {
  for (const id of ['sport', 'offroad'] as const) {
    it(`${id} is Object.is-identical to the legacy formula for rpm 0..8000 step 1`, () => {
      for (let rpm = 0; rpm <= 8000; rpm++) {
        assert.ok(Object.is(tachFill(CARS[id].hud, rpm), legacyFill(rpm)), `${id} rpm ${rpm}`);
      }
      assert.equal(redlinePercent(CARS[id].hud), null);
    });
  }

  it('Kwid maps idle to 0, limiter to 100 and the red zone to 88.8 %', () => {
    const hud = CARS.kwid.hud;
    assert.equal(tachFill(hud, 850), 0);
    assert.equal(tachFill(hud, 6200), 100);
    assert.equal(tachFill(hud, 9000), 100);
    assert.equal(tachFill(hud, 0), 0);
    const red = redlinePercent(hud);
    assert.ok(red !== null && Math.abs(red - 88.785) < 0.01, String(red));
  });
});
