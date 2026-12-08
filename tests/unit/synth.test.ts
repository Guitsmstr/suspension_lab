/**
 * E2-S8 T5 (design §7, R57/R58): the generalised synth spec. With the
 * optional fields omitted (the Kwid), the firing-wave coefficients and every
 * per-frame synth target are Object.is-identical to the E2-S2 constants
 * (FIRING_HARMONICS with odd emphasis 1.15, sub-order fFire/3, filter
 * 600 + 0.6·rpm, rock fade to 3000 rpm, loop mix 1).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { engineRate, loopMixOf, synthFrameInto, synthWaveCoefficients, type SynthFrame } from '../../src/audio/gameAudio';
import { CARS } from '../../src/vehicle/cars';

const LEGACY_HARMONICS = [1, 0.55, 0.35, 0.2, 0.12];

function legacySmoothstep(e0: number, e1: number, x: number): number {
  const v = (x - e0) / (e1 - e0);
  const t = v < 0 ? 0 : v > 1 ? 1 : v;
  return t * t * (3 - 2 * t);
}

describe('synth spec defaults (Kwid)', () => {
  const ea = CARS.kwid.engineAudio;
  const spec = ea.synth;

  it('the Kwid spec omits every optional synth field', () => {
    assert.ok(spec !== null);
    for (const k of ['harmonics', 'oddEmphasis', 'subRatio', 'filterBase', 'filterPerRpm', 'rockFadeRpm', 'loopMix'] as const) {
      assert.equal(spec[k], undefined, k);
    }
  });

  it('wave coefficients equal the legacy FIRING_HARMONICS · 1.15 odd emphasis', () => {
    assert.ok(spec !== null);
    const { real, imag } = synthWaveCoefficients(spec);
    const legacyReal = new Float32Array(LEGACY_HARMONICS.length + 1);
    const legacyImag = new Float32Array(LEGACY_HARMONICS.length + 1);
    for (let i = 0; i < LEGACY_HARMONICS.length; i++) legacyImag[i + 1] = LEGACY_HARMONICS[i] * (i % 2 === 0 ? 1.15 : 1);
    assert.equal(real.length, legacyReal.length);
    assert.equal(imag.length, legacyImag.length);
    for (let i = 0; i < real.length; i++) {
      assert.ok(Object.is(real[i], legacyReal[i]), `real ${i}`);
      assert.ok(Object.is(imag[i], legacyImag[i]), `imag ${i}`);
    }
  });

  it('per-frame targets and engineRate are Object.is-identical for rpm 0..8000 step 1', () => {
    assert.ok(spec !== null);
    const out: SynthFrame = { fire: 0, sub: 0, rock: 0, rockDepth: 0, filter: 0 };
    for (let rpm = 0; rpm <= 8000; rpm++) {
      synthFrameInto(ea, spec, rpm, out);
      const rps = Math.max(rpm, 0) / 60;
      const fFire = spec.order * rps;
      assert.ok(Object.is(out.fire, fFire), `fire @${rpm}`);
      assert.ok(Object.is(out.sub, fFire / 3), `sub @${rpm}`);
      assert.ok(Object.is(out.rock, rps), `rock @${rpm}`);
      const rock = 0.05 + (spec.rockDepthIdle - 0.05) * (1 - legacySmoothstep(ea.rpmIdle, 3000, rpm));
      assert.ok(Object.is(out.rockDepth, rock), `rockDepth @${rpm}`);
      assert.ok(Object.is(out.filter, 600 + 0.6 * rpm), `filter @${rpm}`);
      const v = (rpm - 850) / (6200 - 850);
      const rpmN = v < -0.1 ? -0.1 : v > 1.15 ? 1.15 : v;
      assert.ok(Object.is(engineRate(ea, rpm), ea.rateMin + ea.rateSpan * Math.max(0, rpmN)), `rate @${rpm}`);
    }
  });

  it('loop mix is 1 for every car without the field (Tesla, 4x4, Kwid)', () => {
    for (const id of ['sport', 'offroad', 'kwid'] as const) assert.equal(loopMixOf(CARS[id].engineAudio), 1, id);
  });
});

describe('synth spec overrides', () => {
  it('optional fields reshape the wave, sub-order, filter and rock fade', () => {
    const ea = { ...CARS.kwid.engineAudio, rpmIdle: 800 };
    const spec = {
      order: 2, halfOrderMix: 0, rockDepthIdle: 0.08, gain: 0.8,
      harmonics: [1, 0.6, 0.3], oddEmphasis: 1, subRatio: 0.5, filterBase: 450, filterPerRpm: 0.75, rockFadeRpm: 2000, loopMix: 0.55,
    };
    const { imag } = synthWaveCoefficients(spec);
    assert.deepEqual(Array.from(imag), Array.from(new Float32Array([0, 1, 0.6, 0.3])));
    const out: SynthFrame = { fire: 0, sub: 0, rock: 0, rockDepth: 0, filter: 0 };
    synthFrameInto(ea, spec, 3000, out);
    assert.equal(out.fire, 100);
    assert.equal(out.sub, 50);
    assert.equal(out.filter, 450 + 0.75 * 3000);
    assert.equal(out.rockDepth, 0.05);
    assert.equal(loopMixOf({ ...ea, synth: spec }), 0.55);
  });
});
