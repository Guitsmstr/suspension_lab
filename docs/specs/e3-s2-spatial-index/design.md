# E3-S2 — Spatial index for small-world surface queries · design

- Story: E3-S2 · Spatial index for small-world surface queries
- Spec: `docs/specs/e3-s2-spatial-index/spec.md` (approved; R1–R12)
- Status: draft (awaiting stakeholder approval)
- Source of truth: `docs/spec.md` (RNF-01 determinism, RNF-02 performance, RNF-04 correctness)
- Related ADRs: D1 (fixed-step 1/300 s), D3 (analytic terrain), D6 (hot-path allocation discipline), D8 (acceptance-parameter pattern from E3-S1)

## 1. Acceptance parameter (deferred by the spec): budget = 240

**The fixed per-substep sample-distance evaluation budget is 240** (R6). A
"sample-distance evaluation" is one disc-overlap test
(`dx*dx + dz*dz < r*r`) against a road sample. Paddock/whoops/grass
fallbacks are O(1) analytic checks and are not counted.

Derivation:

1. **Sample inventory** (`src/world/track.ts:1060-1074`): `n = min(440,
   max(120, ceil(length/2)))` points per track, every 2nd point stored, so
   per-track counts are ~n/2. Lengths ≈ 2000/410/450/290 m
   (Monaco/Interlagos/Baja/Stadium) give ≈ 220 + 103 + 113 + 73 ≈ **509
   samples total (N)**. Radii `r = width/2 + 1.5` are 6.9 / 5.0 / 4.5 /
   4.25 m, so **R_MAX = 6.9 m**.
2. **Legacy cost**: 9 sampler calls per substep (mu ×4 + kind ×4 + center
   ×1; `src/vehicle/vehicle.ts:750-752,790-792,1160-1162`), each scanning
   all N samples (`src/world/surface.ts:42-50`) → **9 × 509 ≈ 4581
   evaluations/substep** (~1.4M/s at 300 Hz).
3. **New cost shape**: 5 unified slot evaluations per substep (4 wheels +
   center, §4) × at most **48 candidate evaluations per query** = **240**.
4. **48/query rationale** (CELL = 8 m, 3×3 query block, §3): along-track
   sample spacing is ~4 m, so one track arm contributes ~9–10 candidates
   inside the (24 + 2·R_MAX) m candidate box; the densest overlap zones
   (map center: Monaco interior arm + Interlagos + Stadium + Baja, plus
   Monaco parallel arms) hold an estimated 3–4 arms → ~30–40 candidates.
   48 adds ~20–60% headroom over that estimate. The map-wide probe sweep
   (§7) **measures the true maximum** and fails if any query exceeds 48 —
   the remedy is then a smaller CELL, never a bigger budget.
5. **Strictness**: 240 is ~19× below legacy (4581) and ~10× below
   unified-but-unindexed (5 × 509 = 2545). Memo breakage, index bypass, or
   cell blowup all fail by an order of magnitude — no silent regression is
   possible. Typical (non-overlap) cost is ~15–30 evaluations/substep.

## 2. Architecture overview

```
Vehicle.step (per substep)                src/world (small-world only)
┌──────────────────────────┐              ┌─────────────────────────────────┐
│ stepId++                 │              │ surfaceIndex.ts (NEW)           │
│ for each wheel slot i:   │  5 max       │  SmallSurfaceIndex              │
│   surfSlot(i, x, z) ─────┼──evaluations─▶ queryFirstCover(x,z) → idx     │
│ for center slot:         │  per substep │  (uniform grid, CELL=8, 3×3)    │
│   surfSlot(4, x, z) ─────┘              │  + per-instance eval counter    │
│ 5 preallocated entries                  ├─────────────────────────────────┤
│ {step, kind, mu}; hit =                 │ surface.ts (EXTEND)             │
│ same stepId → zero evals │              │ surfaceInfoAt(x,z,out):         │
└──────────────────────────┘              │  idx → kind → mu=SURFACE_MU[k] │
                                          │  else paddock → whoops → grass  │
                                          │  (fallback order UNCHANGED)     │
                                          └─────────────────────────────────┘
```

Ring path (`src/world/ring/ringTerrain.ts:141-178`,
`src/world/ring/ringWorld.ts:18-44`) is untouched: the new optional
`TerrainSampler.surfaceInfoAt` falls back to the existing
`surfaceMuAt`/`surfaceKindAt` pair when unimplemented (R1).

## 3. Components

### 3.1 SmallSurfaceIndex (NEW file `src/world/surfaceIndex.ts`)

Dedicated uniform-grid index over the small-world road samples. It mirrors
the `RingIndex` *idiom* (`src/world/ring/spatialIndex.ts`) — numeric cell
keys (`ix * 100000 + iz`), `Map<number, number[]>`, 3×3 neighborhood scan,
out-param/primitive-return queries, module-scope scratch — but **not** the
class: `RingIndex` answers nearest-station/segment projections, a
forbidden semantic here (R8).

- **CELL = 8 m.** R_MAX (6.9 m) < CELL, so any covering sample center lies
  at most 1 cell away per axis: a 3×3 block provably contains every
  candidate. (Query at a cell edge: a center 6.9 m away is still inside the
  adjacent cell, which spans 8 m.)
- **Build** (cold path, once): over `trackSurfaceSamples()`
  (`src/world/track.ts:1060-1074`, lazy `cachedSamples` singleton).
  Each sample is inserted into every cell its disc touches. Build-time
  allocation is allowed (constructors/builders are outside the Layer A
  scope); the sample array itself never changes at runtime (roughness
  rebuilds affect heights, never sample x/z/r), so no update/invalidation
  path is needed.
- **Query** `queryFirstCover(x, z): number` returns the **array index** of
  the covering sample with the **smallest array position**, or -1. Reducing
  to min-array-index (instead of first-found) makes the winner independent
  of cell iteration order → exact legacy first-match parity including ties
  (R8–R9). Returns a primitive (no out object needed at this layer).
- **Counter**: per-instance `evals` field incremented once per disc test
  in the single shared disc-test helper. Plain number store — zero-alloc,
  deterministic, observability-only (never feeds physics, so the D8 parity
  fixture is unaffected).
- No three.js import at runtime (type-only import of `TrackSample`, erased
  at compile).

### 3.2 Unified query API (`src/world/surface.ts`, EXTEND)

- New data contract (see §5): `surfaceInfoAt(x, z, out: SurfaceInfo)` —
  single evaluation returning kind + grip factor together (R2). `mu` is
  assigned as `SURFACE_MU[kind]` from the unchanged table (R3).
- Priority logic stays in `surface.ts`, co-located with the current code:
  indexed road check first, then the **byte-identical fallback chain**
  (`src/world/surface.ts:51-55`): paddock disc → whoops band → grass (R9).
- `surfaceAt` / `surfaceMuAt` (`src/world/surface.ts:38-65`) become thin
  wrappers over the unified path (or delegate to it), so existing call
  sites (`src/world/terrain.ts:22-30`, tests) keep working.
- The legacy linear loop is kept as a test-only export
  (`surfaceAtLegacy`, same file) for differential parity testing and
  before/after counting — never called from production code.

### 3.3 Per-substep memo (Vehicle-owned wheel slots, `src/vehicle/vehicle.ts`)

- 5 preallocated cache entries (4 wheels + center), each
  `{ step: number; kind: SurfaceKind; mu: number }`, allocated once at
  construction/field-init (D6 idiom per `src/vehicle/vehicle.ts:364-366`).
- `step()` increments a monotonic `stepId` at entry (next to
  `snapshotRender()`); a slot with `entry.step === stepId` is a hit and
  costs zero evaluations. Wheel mu-site (`:750-752`) and kind-site
  (`:790-792`) share wheel slot *i*; the telemetry center-site
  (`:1160-1162`, via `updateTelemetry()` at end of step) uses slot 4 and
  therefore hits within the same substep (R4). Cold-path calls from
  `reset()` simply miss and evaluate (R5: movement is always observed fresh
  next substep).
- `stepId` is a plain number (2^53 range — no overflow concern); the memo
  is a pure function of (slot, stepId, position) → deterministic (RNF-01).
- Step-body additions use only indexed `for` loops and scalar stores — no
  `new`, literals, arrows, `for...of`, `push`, or template strings — so the
  Layer A static scan stays green (see §6).

### 3.4 TerrainSampler interface (`src/vehicle/vehicle.ts:35-43`)

Add optional `surfaceInfoAt(x, z, out: SurfaceInfo): SurfaceInfo` with a
default fallback composing the existing optional `surfaceMuAt` +
`surfaceKindAt`. `Terrain` (small world, `src/world/terrain.ts:22-30`)
implements the indexed path; `RingTerrain` and `SwitchableTerrain`
(`src/world/ring/ringTerrain.ts`, `src/world/ring/ringWorld.ts:18-44`) are
**not modified** — they inherit the fallback, preserving exact current
ring behavior (R1). `SwitchableTerrain` needs no slot forwarding because
memo ownership stays in `Vehicle` (§8, alternative 2).

## 4. Data contracts

```ts
// src/world/surface.ts
interface SurfaceInfo { kind: SurfaceKind; mu: number }
// mu === SURFACE_MU[kind] always (table in src/world/surface.ts:20-24, unchanged).
```

- Producer: `surfaceInfoAt(x, z, out)` fills the caller-owned `out`
  (out-param idiom, D6). Vehicle passes its own cache entries as `out` —
  no temporary objects on the substep path.
- Consumer: `Vehicle.step` reads `entry.mu` for `cornerTireCfg[i].mu` and
  `entry.kind` for `SOFT_ROLLING`/`SOFT_VERTICAL`
  (`src/vehicle/vehicle.ts:169-170`) — identical values to today, single
  evaluation (R2).

## 5. RNF-02 — Performance

- **Bounded, content-independent cost**: per-substep evaluations drop from
  ~4581 (9 × N, growing with every new track) to ≤ 240 (5 slots × 48
  candidates), typical ~15–30. Adding tracks no longer raises per-substep
  cost unless worst-zone cell occupancy grows — and then the smoke test
  fails loudly (US2), which is the intended enforcement.
- **Zero allocations in the query path** (R10, D6): index query returns a
  primitive; assembly writes into caller-owned `SurfaceInfo`; Vehicle memo
  entries are class-owned scratch following the established
  `drivetrainState`/`drivetrainCfg` pattern
  (`src/vehicle/vehicle.ts:364-366`); `Map.get` on empty cells allocates
  nothing. New hot entry points (`queryFirstCover`, `surfaceInfoAt`, the
  Vehicle slot helper) are added to the Layer A `REGIONS` list in
  `scripts/zero-alloc-scan.ts` (story-branch change), and the Layer B heap
  tripwire (`pnpm test`) backstops at runtime.
- **Fixed-step preserved** (R11): `PHYSICS_DT = 1/300 s`, `MAX_SUBSTEPS =
  96`, `MAX_FRAME_DT = 0.25` (`src/main.ts:41-48`) untouched; render
  interpolation, accumulator, and countdown logic unchanged.
- **Heights untouched**: `Terrain.heightAt` remains the single analytic
  source (D3); this story changes surface answers only.

## 6. RNF-04 — Correctness

- **Exact parity** (R8–R9): min-array-index reduction + unchanged fallback
  chain = byte-identical kinds everywhere, including overlaps and ties;
  grip values come from the unchanged `SURFACE_MU` table (R3). Evidence: a
  map-wide differential sweep (1 m grid over ±150 m, ~90k probes) comparing
  indexed vs legacy kinds, required to match 100% — added to
  `scripts/physics-smoke.ts` following its existing `check()`/`scenario()`
  idiom.
- **Strict smoke test** (R6–R7): a representative driving workload
  (asphalt, dirt, grass, paddock, whoops, overlap zones; per-wheel grip +
  per-wheel kind + center kind) counts evaluations per substep via the
  instrumented counter and **fails if any substep exceeds 240**, reporting
  max/mean counts and the legacy before-number for the same workload.
- **Suites stay green** (R12): `pnpm test` (physics-smoke incl. Layer A
  scan + Layer B tripwire), `pnpm check:launch`, `pnpm check:touch` — no
  render, input, audio, UI, or track-switching changes; HUD/telemetry
  surface badge values are identical, so launch/touch behavior is
  unaffected. No logging or error-panel changes: zero console/page errors
  by construction (no new output on any path).

## 7. Alternatives considered

1. **Reuse `RingIndex` vs dedicated index → dedicated.** `RingIndex`
   (`src/world/ring/spatialIndex.ts`) answers nearest-station with segment
   projection and `QUERY_RADIUS = 62` over `stationPos` data — the wrong
   primitive (nearest-sample semantics are expressly forbidden, R8), and
   generalizing it risks ring regressions (R1). Copying the idiom (numeric
   keys, `Map` cells, 3×3 scan, out-params) into a dedicated
   `SmallSurfaceIndex` keeps the blast radius to the small-world path.
2. **Memo keyed by position (surface module, float equality + step epoch)
   vs wheel slot (Vehicle-owned, step counter) → wheel slot.** Exact-float
   memoing is fragile (any `pWheel` refactor silently degrades to misses),
   module-global memo risks cross-world leakage through
   `SwitchableTerrain`, and slot plumbing through the sampler interface
   would touch the ring path. Vehicle-owned slots are robust, explicit, and
   leave ring code unmodified.
3. **Counter via instrumentation vs static bound → instrumentation.** R7
   requires the test to *count* evaluations per substep and fail over
   budget while evidencing before/after — a static bound cannot do either.
   Instrumentation is a plain number increment: zero-alloc and
   deterministic.
4. **Per-query candidate cap vs measured budget → measured budget.** A hard
   cap would break parity whenever the true first match lies beyond the
   cap; instead the budget (240 = 5 × 48) is enforced by measurement, with
   the 48/query ceiling asserted by the map-wide sweep.

## 8. ADR links

- D1 (fixed-step 1/300 s): step-counter memo invalidation and per-substep
  budget accounting build directly on it.
- D3 (analytic terrain): heights stay the single source; surface-only
  change.
- D6 (allocation discipline): out-params + class-owned scratch extended to
  the new query path; new regions added to the Layer A scan.
- D8 (acceptance parameters): this design follows the D8 pattern — the 240
  budget is a pinned enforcing number like E3-S1's N = 9000 / M = 360.
- **Proposed D9** (small-world surface index + 240 budget + wheel-slot
  memo): to be appended to `docs/decisions.md` on story converge.
