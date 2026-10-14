# E3-S2 — Spatial index for small-world surface queries · tasks

- Story: E3-S2 · Spatial index for small-world surface queries (URGENT)
- Branch: `feat/e3-s2-spatial-index` (cut from up-to-date `main`; whole story lives on it)
- Approved basis: `docs/specs/e3-s2-spatial-index/spec.md` (R1–R12) + `docs/specs/e3-s2-spatial-index/design.md` (§§1–8)
- Source of truth: `docs/spec.md` (RNF-01 determinism, RNF-02 performance, RNF-04 correctness)
- Acceptance parameter (design §1, fixed): **budget = 240 sample-distance evaluations per fixed physics substep = 5 slot evaluations × 48 candidates/query**. A "sample-distance evaluation" is one disc-overlap test (`dx*dx + dz*dz < r*r`) against a road sample; paddock/whoops/grass fallbacks are O(1) analytic checks and are not counted. Typical cost ~15–30/substep; legacy baseline ~4581/substep (9 × 509). The 48/query ceiling is asserted by the map-wide sweep (T7); remedy for breach is a smaller CELL, never a bigger budget.

## Coverage mapping (R → tasks)

| Requirement | Covering tasks |
|---|---|
| R1 small-world path / ring untouched | T5 (fallback), T7 (parity sweep covers small world), T9 (ring suites green) |
| R2 unified single answer (kind + mu) | T2 (API), T4 (call sites), T5 (Terrain impl) |
| R3 grip table unchanged | T2 (SURFACE_MU wiring), T7 (mu check) |
| R4 evaluate once per position per substep | T3 (memo), T4 (wiring), T6 (budget proof) |
| R5 stale next substep | T3 (stepId), T6 (movement observed) |
| R6 bounded budget 240, content-independent | T1 (index), T6 (strict enforcement) |
| R7 enforcing smoke test, before/after counts | T6 |
| R8 exact first-match parity, no nearest-sample | T1 (min-array-index), T7 (100% sweep) |
| R9 fallback order (road array order → paddock → whoops → grass) | T2 (chain), T7 (overlap/tie probes) |
| R10 zero allocations in query path | T3, T4, T5 (out-params + class-owned scratch), T8 (Layer A + tripwire) |
| R11 fixed-step / heights preserved | Global rules + T8, T9 |
| R12 suites green, zero console errors | T9 (four-suite evidence); every task keeps `pnpm test` green |

## Global rules (apply to every task)

- One task = one conventional commit on the story branch (`task N → one commit`). Commit message given per task.
- Each task implicitly ends with: run `./scripts/validate.sh`; fix code before moving on. Quote its output verbatim as gate evidence.
- `pnpm` exclusively. Strict TypeScript. Physics in `src/vehicle/` stays three-free beyond `THREE.Vector3`/`Quaternion`. English code/commits; no UI copy changes (Spanish UI rule not triggered).
- Forbidden to touch in any task: loop constants `PHYSICS_DT = 1/300 s`, `MAX_SUBSTEPS = 96`, `MAX_FRAME_DT = 0.25` (`src/main.ts:41-48`), accumulator/render-interp logic; `Terrain.heightAt` as single height source (surface answers only, never heights); ring path (`src/world/ring/ringTerrain.ts:141-178`, `src/world/ring/ringWorld.ts:18-44`, `src/world/ring/spatialIndex.ts` — fallback inheritance only, no edits); `trackSurfaceSamples()` generation logic (`src/world/track.ts:1060-1074`); no input/audio/panel/garage/track-switch/race-rules/visual changes.
- Hot-path allocation discipline (D6): step-body and query-path additions use only indexed `for` loops and scalar stores — no `new`, literals, arrows, `for...of`, `push`, spread, or template strings in `Vehicle.step` / `queryFirstCover` / `surfaceInfoAt` / slot helper. Out-params + class-owned scratch only.
- Evidence is recorded from tooling, never from memory: gate evidence quotes `./scripts/validate.sh` output; smoke/sweep evidence quotes `pnpm test` lines verbatim; browser evidence quotes `pnpm check:launch` / `pnpm check:touch` lines verbatim plus the `.launch/` screenshots they save. Quote tooling numbers verbatim; never paraphrase or re-derive them.
- Status checkboxes (`[ ]`/`[x]`) are updated during implementation.

## Wave 1 — independent foundations (parallel, all [P])

- [x] **T1 [P] — SmallSurfaceIndex grid + min-array-index query** → `feat(e3-s2): small surface spatial index`
  - Covers: R6 (index half), R8 (first-match primitive).
  - Files: NEW `src/world/surfaceIndex.ts` only (+ headless unit coverage via the existing smoke harness area, no production callers yet).
  - Do: implement `SmallSurfaceIndex` per design §3.1 over `trackSurfaceSamples()`: numeric cell keys (`ix * 100000 + iz`), `Map<number, number[]>`, CELL = 8 m, insert each sample into every cell its disc touches (build-time allocation allowed, cold path once); query `queryFirstCover(x, z): number` scanning the 3×3 block and reducing to the smallest covering array index (or -1), via a single shared disc-test helper; type-only import of `TrackSample` (no runtime three.js); add unit coverage through the sweep harness proving min-array-index reduction is iteration-order independent (tie probes).
  - Do NOT: touch `src/world/surface.ts` (T2), `src/vehicle/vehicle.ts` (T3/T4), ring files, heights, or loop constants; wire any production caller (T4/T5); add the enforcing budget test (T6).
  - Accept: 3×3 block provably contains every candidate (R_MAX 6.9 m < CELL 8 m); ties resolve to smallest array index regardless of cell iteration order; `pnpm test` green; no production behavior change.
  - Evidence: `./scripts/validate.sh` output quoted.
- [x] **T2 [P] — Unified surfaceInfoAt + wrappers + legacy test-only export** → `feat(e3-s2): unified surface query api`
  - Covers: R2 (API half), R3, R9.
  - Files: `src/world/surface.ts` only (EXTEND; independent file from T1/T3).
  - Do: add `SurfaceInfo { kind: SurfaceKind; mu: number }` contract and `surfaceInfoAt(x, z, out: SurfaceInfo)` per design §3.2, keeping the byte-identical fallback chain (`surface.ts:51-55`: indexed-road slot → paddock disc → whoops band → grass) with `mu = SURFACE_MU[kind]` from the unchanged table; make `surfaceAt` / `surfaceMuAt` (`:38-65`) thin wrappers delegating to the unified path so existing callers (`src/world/terrain.ts:22-30`, tests) keep working; keep the legacy linear loop as test-only export `surfaceAtLegacy` (same file), never called from production code. Initially the road slot may use the legacy loop internally — index wiring lands in T4/T5.
  - Do NOT: touch `src/world/surfaceIndex.ts` (T1), `src/vehicle/vehicle.ts` (T3/T4), ring files, heights, the SURFACE_MU table values, or fallback order.
  - Accept: one evaluation returns consistent kind + mu; wrappers return identical values to before; legacy export available for differential testing; `pnpm test` green.
  - Evidence: `./scripts/validate.sh` output quoted.
- [x] **T3 [P] — Vehicle 5-slot memo + stepId** → `feat(e3-s2): vehicle per-substep surface memo`
  - Covers: R4 (structure), R5, R10 (scratch half).
  - Files: `src/vehicle/vehicle.ts` memo structure only (field-init + `step()` entry; independent file from T1/T2; call sites stay for T4).
  - Do: add 5 preallocated entries (4 wheels + center) `{ step: number; kind: SurfaceKind; mu: number }` allocated once at construction/field-init (D6 idiom per `vehicle.ts:364-366`); increment monotonic `stepId` at `step()` entry (next to `snapshotRender()`); add the slot helper (indexed `for` loops + scalar stores only, no `new`/literals/arrows/`for...of`/`push`/template strings) where `entry.step === stepId` is a zero-evaluation hit; cold-path calls (e.g. from `reset()`) miss and evaluate so movement is always observed fresh next substep. No call-site rewiring yet.
  - Do NOT: rewire the wheel mu-sites (`:750-752`), kind-sites (`:790-792`), or center-site (`:1160-1162`) (T4); change `TerrainSampler`, heights, loop constants, or ring files.
  - Accept: memo is a pure function of (slot, stepId, position) → deterministic; structure compiles with zero hot-path allocations by construction; `pnpm test` green with behavior unchanged.
  - Evidence: `./scripts/validate.sh` output quoted.

## Wave 2 — wiring + enforcement (sequential, after Wave 1)
- [x] **T4 — Wire vehicle call sites to memo + unified API** → `feat(e3-s2): wire vehicle surface call sites`
  - Covers: R2 (wiring), R4, R10.
  - Files: `src/vehicle/vehicle.ts` call sites (same file as T3, so sequential after T2+T3).
  - Do: rewrite the wheel mu-sites (`:750-752`) and kind-sites (`:790-792`) to share wheel slot *i* via the T3 helper + unified `surfaceInfoAt` (single evaluation per wheel position per substep, reading `entry.mu` for `cornerTireCfg[i].mu` and `entry.kind` for soft-surface handling at `:169-170`); route the telemetry center-site (`:1160-1162`, via `updateTelemetry()` at end of step) through slot 4 so it hits within the same substep; pass Vehicle-owned entries as `out` (no temporaries).
  - Do NOT: change grip values, fallback order, heights, loop constants, ring files, or the `TerrainSampler` interface (T5); introduce any allocation syntax in the step body.
  - Accept: 9 legacy sampler calls collapse to ≤ 5 slot evaluations per substep with identical kind/mu values; `pnpm test` green.
  - Evidence: `./scripts/validate.sh` output quoted.
- [x] **T4b — Wire index into unified query (coordinator-added)** → `feat(e3-s2): wire index into unified query`
  - Covers: R2 (indexed road slot), R6 (index half wired).
  - Files: `src/world/surface.ts` + `src/world/surfaceIndex.ts` (commit `0a461c0`; landed between T4 and T5).
  - Do: route the unified `surfaceInfoAt` road slot through `SmallSurfaceIndex.queryFirstCover` (shared disc-test helper with the `evals` counter) instead of the legacy linear loop; keep the legacy loop as test-only `surfaceAtLegacy`.
  - Do NOT: change fallback order, table values, heights, loop constants, or ring files.
  - Accept: indexed road answers with legacy parity; `pnpm test` green.
  - Evidence: `./scripts/validate.sh` output quoted.
- [x] **T5 — TerrainSampler optional method + Terrain impl, ring fallback untouched** → `feat(e3-s2): terrain sampler unified method`
  - Covers: R1, R2.
  - Files: `TerrainSampler` interface (`src/vehicle/vehicle.ts:35-43`) + `src/world/terrain.ts:22-30` (small world); ring files NOT modified.
  - Do: add optional `surfaceInfoAt(x, z, out: SurfaceInfo): SurfaceInfo` with a default fallback composing the existing optional `surfaceMuAt` + `surfaceKindAt`; implement the indexed path in small-world `Terrain`; leave `RingTerrain` and `SwitchableTerrain` unmodified so they inherit the fallback (exact current ring behavior); keep memo ownership in `Vehicle` (no slot forwarding through the sampler).
  - Do NOT: edit any file under `src/world/ring/`; change heights, fallback order, table values, or loop constants.
  - Accept: small-world queries flow through the indexed unified path; ring queries behave byte-identically to before (fallback); `pnpm test` green.
  - Evidence: `./scripts/validate.sh` output quoted.
- [x] **T6 — Counter instrumentation + strict budget smoke test** → `feat(e3-s2): instrumented budget smoke test`
  - Covers: R6, R7.
  - Files: `src/world/surfaceIndex.ts` (add per-instance `evals` counter, incremented once per disc test in the single shared helper; plain number store, zero-alloc, observability-only) + enforcing smoke coverage in `scripts/physics-smoke.ts` (existing `check()`/`scenario()` idiom); sequential after T1+T4+T5 (needs the wired path to count).
  - Do: add the counter; add a representative driving workload (asphalt, dirt, grass, paddock, whoops, overlap zones; per-wheel grip + per-wheel kind + center kind) that counts sample-distance evaluations per substep, FAILS if any substep exceeds 240, and reports max/mean counts plus the legacy before-number (`surfaceAtLegacy`, 9 × N) for the same workload; cover R5 (moved car observes the new surface next substep).
  - Do NOT: raise the 240 budget or cap candidates (breach remedy is a smaller CELL, never a bigger budget); feed the counter into physics; change fallback order or table values.
  - Accept: smoke fails on memo breakage, index bypass, or cell blowup by an order of magnitude (≈4581/2545 vs 240); typical run reports ~15–30/substep with max ≤ 240; `pnpm test` green.
  - Evidence: `./scripts/validate.sh` output quoted + `pnpm test` budget max/mean/before lines quoted verbatim.
- [x] **T7 — Differential parity sweep (100% match + 48/query ceiling)** → `feat(e3-s2): differential surface parity sweep`
  - Covers: R8, R9, R3, R1 (small-world scope).
  - Files: `scripts/physics-smoke.ts` sweep area (same harness as T6, so sequential); uses T1 index + T2 legacy export; no production changes.
  - Do: add a map-wide differential sweep (1 m grid over ±150 m, ~90k probes) comparing indexed vs `surfaceAtLegacy` kinds, required to match 100% — including overlap zones and exact ties (nearest-sample semantics forbidden; winner is first match in array order); assert no single query exceeds 48 candidate evaluations; assert `mu === SURFACE_MU[kind]` for every probe; preserve road → paddock → whoops → grass fallback order.
  - Do NOT: change production code to make the sweep pass (fix index/parity, not the test); touch ring files, heights, or the 240 budget.
  - Accept: 100% kind match over all ~90k probes; 48/query ceiling holds everywhere; `pnpm test` green.
  - Evidence: `./scripts/validate.sh` output quoted + `pnpm test` sweep match-rate/ceiling lines quoted verbatim.
- [x] **T8 — Layer A scan regions + heap tripwire confirmation** → `feat(e3-s2): zero-alloc scan regions for query path`
  - Covers: R10, R11.
  - Files: `scripts/zero-alloc-scan.ts` (`REGIONS` list) + allocation fixes in the new query path only if the scan flags them (story-branch change); sequential after T4+T5 (final hot path must exist first).
  - Do: add the new hot entry points (`queryFirstCover`, `surfaceInfoAt`, the Vehicle slot helper) to the Layer A `REGIONS`; keep `Map.get`-on-empty and primitive returns allowlisted as non-allocating; confirm the Layer B heap tripwire (`pnpm test`, D8 N = 9000 / M = 360) still reports zero delta and the trajectory/telemetry parity fixture stays within 1.0e-6 m absolute / 1e-9 relative; confirm loop constants and `Terrain.heightAt` untouched.
  - Do NOT: weaken the scan with broad excludes; change production behavior to satisfy the scanner (fix leaks, not the gate); touch ring files or heights.
  - Accept: Layer A scan green including new regions (fails if any allocation syntax is reintroduced); Layer B tripwire green; `pnpm test` green.
  - Evidence: `./scripts/validate.sh` output quoted + `pnpm test` scan/tripwire lines quoted verbatim.

## Wave 3 — converge prep (docs-only)

- [x] **T9 — Converge prep: D9 + backlog + four-suite evidence** → `docs(e3-s2): adrs backlog and converge evidence`
  - Covers: R12 (final pillar confirmation); docs-only, no `src/` changes.
  - Files: `docs/decisions.md` (append proposed D9: small-world surface index CELL = 8 / 3×3 min-array-index + unified `surfaceInfoAt` + Vehicle 5-slot stepId memo + 240 = 5×48 budget, per design §8) + `docs/backlog.md` (E3-S2 state) + story evidence; code freeze — if any suite is red, stop and file a fix task instead of editing code here.
  - Do: re-run and quote verbatim `./scripts/validate.sh`, `pnpm test`, `pnpm check:launch`, `pnpm check:touch` (zero console/page errors); confirm loop constants, `Terrain.heightAt`, and ring path untouched; record `.launch/` screenshots; update `docs/backlog.md` E3-S2 state for the validator handoff.
  - Do NOT: modify `src/`, `scripts/`, or config; bypass the gate; self-approve the story.
  - Accept: all four suites green with zero console/page errors quoted verbatim; D9 present in ADR format (`## D9 — title · yyyy-mm-dd · status`); backlog state accurate; validator can proceed.
  - Evidence: all four tooling outputs quoted verbatim + `.launch/` screenshot paths.

## Converge evidence (T9, 2026-10-14, re-run on the story branch)

- `./scripts/validate.sh` (tail): `== Result ==` / `all checks passed` (sections: ADR format `ok: 8 ADRs well-formed`, internal links ok, tasks hygiene ok, typecheck ok, no lint configured, tests ok, build ok).
- `pnpm test` (verbatim): `[PASS] no substep exceeds the 240 budget — max=120/substep mean=65.1/substep over 5400 substeps; legacy before=4590 (9x510)`; `[PASS] indexed kinds match legacy 100% — 90601/90601 match (100.00%)`; `[PASS] no query exceeds 48 candidate evaluations — max=35/query over 90601 probes; 0 over ceiling`; `✅ TODAS LAS PRUEBAS PASAN`.
- `pnpm check:launch` (verbatim): `[PASS] sin errores de consola ni de página — limpio`; `✅ LANZAMIENTO VALIDADO`.
- `pnpm check:touch` (verbatim): `[PASS] móvil: sin errores de consola`; `✅ TÁCTIL VALIDADO`.
- Untouched: loop constants `PHYSICS_DT = 1/300` / `MAX_SUBSTEPS = 96` / `MAX_FRAME_DT = 0.25` (`src/main.ts:41-48`), `Terrain.heightAt` (`src/world/terrain.ts:42`), ring path (no `src/world/ring/` file in the branch diff; no `src/main.ts` diff).
- `.launch/` screenshots (re-saved by this run): `.launch/10-touch.png`, `.launch/11-touch-menu.png`, `.launch/08-error.png`, `.launch/07-front.png`, `.launch/06-panorama.png`, `.launch/05-orbit.png`, `.launch/05-collapsed.png`, `.launch/05c-menu.png`.
- Known cosmetic (noted, not fixed — `scripts/` frozen for T9): smoke summary prints `10 regiones limpias` while 13 regions are scanned (`scripts/zero-alloc-scan.ts:62-76`, `scripts/physics-smoke.ts:1449`).
