# E2-S12 T1 — Retained-world baseline

The parity fixture is a compatibility oracle, not a calibration target. `scripts/fixtures/e2s12-retained-world.ts` was captured on `d856d9d` (production tree identical to `62fc06b`), with no changes under `src/`. Neither historical goldens nor the J18 Baja workload were changed.

Historical capture invocation (the temporary writer was removed after capture):

```sh
pnpm exec vite build --ssr scripts/physics-smoke.ts --outDir .smoke
node --predictable --expose-gc --allow-natives-syntax .smoke/physics-smoke.js --capture-e2s12 /tmp/cap1.ts
node --predictable --expose-gc --allow-natives-syntax .smoke/physics-smoke.js --capture-e2s12 /tmp/cap2.ts
cmp /tmp/cap1.ts /tmp/cap2.ts
```

The captures on Node v24.20.0 were byte-identical, SHA-256 `ff8bf773a1942f3976bebd77ea9b0e1cf498ed3050346b801d517a04d01d00db`. Never re-capture to resolve a parity failure. The normal assertion path is `pnpm test:physics`.

- Replays use the production delegates, start spawns, bounds, default car presets and stock controls; the small world uses the production scenery generator and checked-in GLBs, replacing only browser asset transport with local file reads. Seed: `20261005`. The Nürburgring obstacle field is empty as in production.
- Five 300-tick phases per replay at `1/300 s`, with `(throttle, brake, steer)` tuples `(0.62,0,0)`, `(0.49,0,0.08)`, `(0,0.34,-0.11)`, `(0.71,0,0.04)`, `(0.68,0,-0.03)`, handbrake off. Checkpoint inputs are identical for all 16 track/car pairs. Checkpoints digest chassis pose/velocities, all corner state and telemetry, and reset delta; numbers are hashed as little-endian IEEE-754 bits. A separately scoped +0.01 throttle perturbation to phase 2 of Tesla/Monaco must be detected by the same comparator without changing the canonical input trace.
- Shared-world probes digest all surface discs in authoring order, indexed kind/μ at every integer point in `[-150,150]²`, carved and road heights on the 3 m grid offset by `(0.25,0.5)`, keep-out discs in order, and real seeded colliders and placement/collider queries. These stay signed by the original Stadium footprint.
- The D9 sub-workload uses the original Stadium spawn `(-15,22)` at yaw `1.4382447944982226`, 600 ticks at throttle `0.5`, in the original sequence. The separate literal-spawn replay must match its 51,976 candidate visits, 3,000 queries and peak 89 visits/substep. T4 migrates the main workload to this pinned legacy spawn.
