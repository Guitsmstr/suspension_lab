/**
 * Per-car engine rate map (E2-S2 T11, R37/R40/R41): for the Tesla ('sport')
 * and the 4x4 ('offroad') `engineRate` must be bit-identical to the legacy
 * hard-coded 900/6800/0.55/1.75 formula; the Kwid maps to rpm/2400.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cutDuckFactor, engineRate } from '../../src/audio/gameAudio';
import { CARS } from '../../src/vehicle/cars';

function legacyRate(rpm: number): number {
  const v = (rpm - 900) / (6800 - 900);
  const rpmN = v < -0.1 ? -0.1 : v > 1.15 ? 1.15 : v;
  return 0.55 + 1.75 * Math.max(0, rpmN);
}

describe('engineRate', () => {
  for (const id of ['sport', 'offroad'] as const) {
    it(`${id} is Object.is-identical to the legacy formula for rpm 0..8000 step 1`, () => {
      const ea = CARS[id].engineAudio;
      for (let rpm = 0; rpm <= 8000; rpm++) {
        assert.ok(Object.is(engineRate(ea, rpm), legacyRate(rpm)), `${id} rpm ${rpm}`);
      }
    });
  }

  it('a Kwid-shaped spec (850/6200, 850/2400, 5350/2400) maps to rpm/2400', () => {
    const ea = { ...CARS.sport.engineAudio, rpmIdle: 850, rpmMax: 6200, rateMin: 850 / 2400, rateSpan: 5350 / 2400 };
    for (let rpm = 850; rpm <= 6200; rpm += 50) {
      assert.ok(Math.abs(engineRate(ea, rpm) - rpm / 2400) < 1e-9, `rpm ${rpm}`);
    }
  });
});

describe('cutDuckFactor', () => {
  it('4x4 and Tesla (cutDuck 0) are never ducked, even at driveCut 0', () => {
    for (const id of ['sport', 'offroad'] as const) {
      assert.equal(CARS[id].engineAudio.cutDuck, 0);
      assert.equal(CARS[id].engineAudio.synth, null);
      for (const cut of [0, 0.2, 0.49, 0.5, 1]) assert.equal(cutDuckFactor(CARS[id].engineAudio, cut), 1);
    }
  });

  it('Kwid ducks to 0.55 only while driveCut < 0.5', () => {
    const ea = CARS.kwid.engineAudio;
    assert.equal(ea.rpmIdle, 850);
    assert.equal(ea.rpmMax, 6200);
    assert.equal(cutDuckFactor(ea, 0), 0.55);
    assert.equal(cutDuckFactor(ea, 1), 1);
  });

  it('Tesla stays silent (no engine loop)', () => {
    assert.equal(CARS.sport.engineLoop, null);
  });
});
