/**
 * Tire anisotropic friction ellipse suite (E2-S2 T5, design §4.6 / D15).
 *
 * Runs under plain node (`node:test` + `node:assert/strict`) over compiled
 * output. Asserts that `muLongScale === 1` (and omitted) is bit-identical to
 * the legacy isotropic expression, and that 1.2 yields an ellipse with a 1.2×
 * longitudinal semi-axis and an unchanged lateral one. Deterministic, no I/O.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALPHA_PEAK,
  CAMBER_STIFFNESS,
  KAPPA_PEAK,
  tireForces,
  type TireConfig,
  type TireForces,
} from '../../src/vehicle/tire';

const CX = 1.62;
const CY = 1.4;
const BX = Math.tan(Math.PI / (2 * CX)) / KAPPA_PEAK;
const BY = Math.tan(Math.PI / (2 * CY)) / ALPHA_PEAK;

/** Verbatim transcription of the pre-T5 tire expression (the legacy oracle). */
function legacy(
  fz: number,
  kappa: number,
  alpha: number,
  cfg: TireConfig,
  camber: number,
  side: -1 | 1,
): TireForces {
  const ratio = fz / cfg.fzNominal;
  const loadFactor = Math.max(0.5, Math.min(1.35, Math.pow(ratio, -cfg.loadSens)));
  const D = cfg.mu * fz * loadFactor;
  const bx = BX * kappa;
  const fx0 = D * Math.sin(CX * Math.atan(bx));
  const fySlip = -D * Math.sin(CY * Math.atan(BY * alpha));
  const fyCamber = CAMBER_STIFFNESS * camber * fz * side;
  const fy0 = fySlip + fyCamber;
  const combined = Math.hypot(fx0, fy0) / D;
  const scale = combined > 1 ? 1 / combined : 1;
  return {
    fx: fx0 * scale,
    fy: fy0 * scale,
    slopeFx: ((D * CX * BX * Math.cos(CX * Math.atan(bx))) / (1 + bx * bx)) * scale,
  };
}

const FZ = [500, 1600, 2400, 4000, 7000];
const KAPPA = [-1, -0.3, -0.115, -0.02, 0, 0.01, 0.05, 0.115, 0.4, 1];
const ALPHA = [-0.4, -0.135, -0.03, 0, 0.02, 0.135, 0.3];
const CAMBER = [0, -0.03];
const SIDES: ReadonlyArray<-1 | 1> = [-1, 1];

describe('tireForces muLongScale', () => {
  it('is bit-identical to the legacy expression at muLongScale 1 and when omitted', () => {
    const base: TireConfig = { mu: 0.95, loadSens: 0.15, fzNominal: 4000 };
    const cfgs: TireConfig[] = [base, { ...base, muLongScale: 1 }];
    const out: TireForces = { fx: 0, fy: 0, slopeFx: 0 };
    let n = 0;
    for (const cfg of cfgs)
      for (const fz of FZ)
        for (const k of KAPPA)
          for (const a of ALPHA)
            for (const cam of CAMBER)
              for (const side of SIDES) {
                const ref = legacy(fz, k, a, base, cam, side);
                tireForces(fz, k, a, cfg, out, cam, side);
                const tag = `fz=${fz} k=${k} a=${a} cam=${cam} side=${side}`;
                assert.ok(Object.is(out.fx, ref.fx), `fx ${tag}`);
                assert.ok(Object.is(out.fy, ref.fy), `fy ${tag}`);
                assert.ok(Object.is(out.slopeFx, ref.slopeFx), `slopeFx ${tag}`);
                n++;
              }
    assert.equal(n, 2 * FZ.length * KAPPA.length * ALPHA.length * CAMBER.length * SIDES.length);
  });

  it('forms an ellipse with semi-axes 1.2·D (x) and D (y) at muLongScale 1.2', () => {
    const iso: TireConfig = { mu: 1, loadSens: 0, fzNominal: 4000, muLongScale: 1 };
    const ell: TireConfig = { ...iso, muLongScale: 1.2 };
    const fz = 4000;
    const D = fz; // mu 1, loadFactor 1
    const a: TireForces = { fx: 0, fy: 0, slopeFx: 0 };
    const b: TireForces = { fx: 0, fy: 0, slopeFx: 0 };

    // Pure longitudinal peak and its slope scale by 1.2.
    tireForces(fz, KAPPA_PEAK, 0, iso, a);
    tireForces(fz, KAPPA_PEAK, 0, ell, b);
    assert.ok(Math.abs(a.fx - D) < 1e-9, `iso fx ${a.fx}`);
    assert.ok(Math.abs(b.fx - 1.2 * D) < 1e-9, `ell fx ${b.fx}`);
    tireForces(fz, 0.01, 0, iso, a);
    tireForces(fz, 0.01, 0, ell, b);
    assert.ok(Math.abs(b.slopeFx! / a.slopeFx! - 1.2) < 1e-12, 'slopeFx ratio');

    // Pure lateral peak is unchanged.
    tireForces(fz, 0, ALPHA_PEAK, iso, a);
    tireForces(fz, 0, ALPHA_PEAK, ell, b);
    assert.ok(Object.is(b.fy, a.fy), 'lateral unchanged');
    assert.ok(Math.abs(Math.abs(b.fy) - D) < 1e-9, `lateral peak ${b.fy}`);

    // Saturated combined slip lands on the ellipse (fx/1.2D)² + (fy/D)² = 1.
    for (const k of [0.115, 0.3, -0.5, 1])
      for (const al of [0.1, 0.135, -0.3]) {
        tireForces(fz, k, al, ell, b);
        const r = (b.fx / (1.2 * D)) ** 2 + (b.fy / D) ** 2;
        assert.ok(Math.abs(r - 1) < 1e-12, `ellipse r=${r} k=${k} a=${al}`);
      }
  });
});
