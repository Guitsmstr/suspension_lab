# E3-S1 — Zero allocations in the hot path · design

- Story: E3-S1 · RNF-02 real: zero allocations in the hot path
- Spec: `docs/specs/e3-s1-zero-alloc-hot-path/spec.md` (16 EARS requirements R1–R16, status: approved basis for this design)
- Source of truth: `docs/spec.md` (RNF-01 determinism, RNF-02 performance, RNF-04 correctness)
- Related ADRs: D1 (fixed-step 1/300 s), D2 (params single source), D3 (analytic terrain), D4 (SDD); proposes D6/D7/D8 (see §9)

## 0. Allocation inventory (verified in-tree, pre-design)

Every site below was re-verified by reading the source; line numbers are the design baseline:

| # | Site | Requirement |
|---|---|---|
| P1 | `src/vehicle/drivetrain.ts:147-152` (+ `:103` reverse path): `update()` returns a fresh object literal per substep | R2 |
| P2 | `src/vehicle/drivetrain.ts:160-171`: `splitAxleTorque` returns a `[number, number]` tuple (array alloc), called 4× per substep at `src/vehicle/vehicle.ts:678-706` | R3 |
| P3 | `src/vehicle/vehicle.ts:713-718`: `brakeTorques` array literal per substep | R4 |
| P4 | `src/vehicle/vehicle.ts:678,683,697,703`: tuple destructuring (vanishes with the P2 fix, no separate change) | R3 |
| C1 | `src/render/cameraRig.ts:79,81` (hood), `:89-93` (orbit), `:121-124` (chase): `new THREE.Vector3` per frame | R5 |
| C2 | `src/render/carMesh.ts:996-1004`: `updateArm` does 2 clones + `new THREE.Vector3(0,0,1)` per arm (4 arms × 4 wheels = 12 allocs/frame when visible); the arm loop at `:1044` runs unconditionally even when arms are hidden (`SHOW_SUSPENSION = false`, `carMesh.ts:32`, `mesh.visible` at `:975`) | R6, R7 |
| C3 | `src/world/ring/groundTiles.ts:227-238`: per-frame `want` array + one object literal per candidate + inline sort comparator + `for...of` iteration; plus per-candidate string keys from `tileKey` (`groundTiles.ts:171`, used at `:230,241`) | R8 |
| C4 | `src/world/ring/groundTiles.ts:250`: per-frame `Map` iterator from `for (const [key, t] of this.tiles)` in the release pass | R8 |
| C5 | `src/render/minimap.ts:65-66`: `X`/`Z` arrow closures created per draw (the file header at `:1-7` already claims "no per-frame allocations" — the claim is currently false; the fix makes it true) | R9 |
| C6 | `src/world/race.ts:128-131`: `history.push({ t, p })` object alloc per frame + `shift()` O(n) eviction | R10, R11 |
| C7 | `src/world/race.ts:167-169`: `paint()` calls `fmtTime` (string alloc) on every `update()` before the change-guard comparison | R10 (director per-frame path) |

Deliberately NOT in scope (verified allocation-free or out-of-hot-path): `Terrain.heightAt` / `surfaceMuAt` return plain numbers (`vehicle.ts:36-40`); telemetry snapshot is field writes into the existing object (`vehicle.ts:1060-1063`); `Minimap.setTrack` allocates but runs only on track switch (`minimap.ts:30-32`); built tile geometry itself is explicitly excluded by R8.

## 1. Acceptance parameters (spec-deferred, fixed here)

- **N = 9000 physics substeps** (30 s simulated at 300 Hz), scripted in phases: full-throttle launch → sustained acceleration through all cooldown-gated upshifts → cruise → lift-off coast (engine-brake path, downshifts) → hard brake to standstill → brake-held reverse engagement (`reversing` gate at `vehicle.ts:661`) → reverse drive → stop. Rationale: every drivetrain/brake branch (both `update()` return sites, all four `splitAxleTorque` calls, handbrake term) executes; 9000 `step()` calls run in well under a second headless, so the number can be generous.
- **M = 360 frames** (6 s at 60 fps): 120 frames per camera mode in chase → hood → orbit order (each mode covers its first-frame/init branch plus steady state); suspension arms hidden for frames 0–179, visible for 180–359 (covers the R6 early-out and the R7 linkage path); car position advanced across tile boundaries every frame (forces the build-budget and release paths); `Minimap.update` every frame; sustained reverse driving for >3 s mid-run (forces history overwrite-oldest, wrong-way trigger at `WRONG_WAY_METERS = 12`, and clear). Rationale: M is 2× the 3 s wrong-way window, which guarantees the ring-buffer wrap path executes; per-mode 120-frame slices cover init + steady branches.
- **Float tolerance: 1.0e-6 m absolute on positions, 1.0e-9 relative on scalar telemetry** (rpm/gear/speed/lap/wrong-way booleans exact). Rationale: the refactor changes storage only — the floating-point operation order is preserved exactly (same ops, same order; see §4) — so the expected output is bitwise-identical and the tolerance exists solely for cross-platform float noise. Any genuine behavior change (reordered ops, dropped terms) deviates by orders of magnitude more, so this tolerance discriminates refactor noise from physics change.

## 2. Architecture and components

Single principle throughout: **class-owned scratch temporaries + out-params**, the pattern `Vehicle` already uses (`vehicle.ts:329-359` scratch fields, `renderPosition(alpha, out)`). No pools, no free-lists, no lifetime bookkeeping. All new scratch is allocated once at construction (module scope or constructor), never in step/frame paths.

- **C-Physics (R1–R4)** — `src/vehicle/drivetrain.ts`, `src/vehicle/vehicle.ts`.
  - `Drivetrain.update()` keeps its signature for readability but stops allocating: add `updateInto(dt, throttle, drivenOmega, cfg, out: WheelTorques): void` that writes the four scalars into a caller-owned `WheelTorques` (a single `Vehicle`-owned instance); the existing `update()` becomes a thin non-hot-path wrapper (or is removed — implementer picks, tests updated accordingly). Both return sites (`:103`, `:147-152`) write into `out` instead of building literals.
  - `splitAxleTorque(axleTorque, ωL, ωR, lockFactor?)` → `splitAxleTorqueInto(axleTorque, ωL, ωR, out: ArrayLike<number>, iLeft: number, lockFactor = 0.35): void`; the four call sites write directly into the existing `driveTorques` / `engineBrakeTorques` fields (`vehicle.ts:360-362`), indices 0/1 and 2/3. Tuple destructuring (P4) disappears.
  - `brakeTorques` literal (`:713-718`) → four scalar locals written straight into per-wheel use (or a reused 4-slot scratch); no array.
  - Arithmetic order inside all three computations is unchanged, term for term — this is what makes the §1 tolerance sound.
- **C-Camera (R5)** — `src/render/cameraRig.ts`. Add three scratch fields (`camPos`, `look`, `desired: THREE.Vector3`, alongside existing `tmp/targetDir/smoothPos/smoothTarget` at `:20-32`) and rewrite the three branches (`:79-93`, `:121-124`) to compose into them (`copy/set/applyQuaternion/add` all mutate in place). The `forward` computation at `:72` already reuses `tmp` — keep that idiom. three.js in-place methods used here (`copy`, `addScaledVector`, `lerp`, `applyQuaternion`, `lookAt`) must be confirmed allocation-free in the pinned three version by the implementer (they are module-scratch based upstream; verify, do not assume).
- **C-Arms (R6, R7)** — `src/render/carMesh.ts`. Rewrite `updateArm` (`:996-1004`) onto instance scratch (`_armTo`, `_armDir: THREE.Vector3`) plus a module-const `_Z_AXIS = new THREE.Vector3(0, 0, 1)` for `setFromUnitVectors` (confirm that call allocates nothing internally). Guard the per-wheel arm loop at `:1044` with the arms-visible flag so the hidden case (R6) executes zero arm work — early-out, not per-arm `visible` checks.
- **C-Tiles (R8)** — `src/world/ring/groundTiles.ts`.
  - Candidate bookkeeping: replace the `want` array + object literals + `sort` with fixed-capacity scratch buffers (`Int32Array` tx/tz + `Float32Array` d, cap 96 ≥ the ~8×8-cell window) and a single-pass keep-best-2 selection (insertion into two slots, O(n), no sort, no comparator closure). `MAX_BUILD_PER_UPDATE = 2` semantics preserved exactly, including nearest-first build order.
  - Keys: replace the `tileKey` string (`:171`) in the hot path with an exact invertible numeric packing, e.g. `(tx + 1024) * 4096 + (tz + 1024)` — collision-free within ±1024 tiles (±262 km, far beyond the ~6×5 km world); `Map<number, …>`. String keys may remain for debug paths outside `update`.
  - Release pass: replace the per-frame `Map` iterator (`for...of` at `:250`) with `Map.forEach` using a **pre-bound instance callback stored once** (no per-frame arrow). Iterator allocation and closure allocation both eliminated.
- **C-Minimap (R9)** — `src/render/minimap.ts`. Hoist the per-draw `X`/`Z` closures (`:65-66`) to module-scope pure helpers `mapX(wx, ox, s)` / `mapZ(wz, oz, s)` (numbers in, numbers out — zero alloc by construction) and update the call sites (`:71,81,87`). Nothing else in `update()` allocates.
- **C-History (R10, R11)** — `src/world/race.ts`. Replace `history: Array<{t,p}>` (`:42`) with a fixed-capacity ring buffer: two `Float64Array(HISTORY_CAP)` (t, p) + `head`/`size` indices, `HISTORY_CAP = 256` (covers the 3 s window up to ~85 fps sustained with margin; per-frame sampling assumed — assert it). Push overwrites oldest when full (R10); eviction is index arithmetic, no `shift()`. Wrong-way evaluation (`:132-140`) reads oldest-in-window via the tail pointer; trigger (`-12 m`) and clear (`> -2 m`) thresholds and the `speedKph > 5` gate are byte-for-byte preserved (R11). `sectors: Set<number>` (`add`/`clear`) is amortized-alloc-free and stays.
- **C-Paint (R10 director path)** — `src/world/race.ts:167-173`. Compare numerically (displayed tenth) *before* formatting so `fmtTime` runs only when the on-screen tenth actually changes; steady-state frames allocate nothing. DOM-write guards stay as-is.

## 3. Data contracts

```ts
// src/vehicle/drivetrain.ts — out-param APIs (hot path); no return containers.
updateInto(dt: number, throttle: number, drivenOmega: number,
           cfg: DrivetrainConfig, out: WheelTorques): void;
splitAxleTorqueInto(axleTorque: number, omegaLeft: number, omegaRight: number,
           out: ArrayLike<number>, iLeft: number, lockFactor?: number): void;
// WheelTorques stays a plain 4-scalar interface; Vehicle owns one instance.
// Old pure functions remain only as non-hot wrappers if tests need them —
// they MUST NOT be called from Vehicle.step.
```

```ts
// src/world/race.ts — fixed-capacity history (R10).
HISTORY_CAP = 256; // samples; covers WRONG_WAY_WINDOW (3 s) to ~85 fps
// push(t, p): buf[(head + size) % CAP] overwrite-oldest when size == CAP
// oldest(): index head; newest(): index (head + size - 1) % CAP
```

```ts
// src/world/ring/groundTiles.ts — numeric tile keys + scratch candidates.
tileKey(tx: number, tz: number): number; // (tx + 1024) * 4096 + (tz + 1024)
// candidates: Int32Array ctx/ctz + Float32Array cd, cap 96, count; best-2 kept.
```

Conventions honored: physics files take no new three.js imports (`drivetrain.ts` stays three-free; `vehicle.ts`/`cameraRig.ts`/`carMesh.ts` use only `Vector3`/`Quaternion`); strict TS (explicit `void` returns so a reintroduced allocation literal is a type error at the call site, not silent); `Terrain.heightAt` untouched as the single height source (D3).

## 4. Smoke-test design (R12, R13)

One enforcing script extending the existing headless harness `scripts/physics-smoke.ts` (run via `pnpm test`, node, no browser), in two layers:

- **Layer A — static allocation scan (authoritative, deterministic).** A scan over the hot-path regions (`Drivetrain.updateInto`/`splitAxleTorqueInto`, `Vehicle.step`, `CameraRig.apply`, `CarMesh.update`/`updateArm`, `GroundTiles.update`, `Minimap.update`, `RaceDirector.update`+`paint`, `fmtTime` call position) that FAILS on allocation syntax: `new `, array/object literals, spread, tuple-destructuring of removed APIs, `.sort(`/inline comparators, per-frame arrow closures, `Map`-iterator `for...of`. Module-scope/constructor scratch allocation is explicitly allowlisted. Rationale for static-first: array/object literals bypass constructor patching (`Array` globals are not consulted for literals), so runtime constructor spies *cannot* catch P2/P3-style regressions — only source-level enforcement is airtight.
- **Layer B — runtime N/M workload (tripwire + parity fixture).** The §1 workload (N = 9000 phased substeps, M = 360 frames per §1 slicing) runs headless under `node --expose-gc` with warmup + forced `gc()`, asserting `heapUsed` delta == 0 across 3 repetitions; the same run captures the trajectory/telemetry fixture compared within the §1 tolerance (R14). Headless seams (minimal, behavior-preserving): guard `RaceDirector`'s `document.getElementById` lookups (`race.ts:54-60`) with `typeof document === 'undefined' ? null : …` (all call sites already null-check, e.g. `paint` at `:172-189`); inject a no-op 2D-context stub for `Minimap` (constructor takes the canvas at `minimap.ts:23`); `CarVisual`/`CameraRig`/`GroundTiles.update` need no DOM (three math + geometry construction only — no GL context required for the update math; geometry build cost itself is excluded by R8).
- **R13 coverage matrix** (each row must execute during the M/N run or the test fails to cover): gear upshifts + downshifts (N phases 2/4), reverse engagement + reverse torque path (N phase 5, `gearIndex = -1`), all three camera modes incl. first-frame branches (M 3×120), arms hidden early-out + visible linkage (M split at 180), tile build-budget + release (M positional advance), minimap draws (every M frame), history wrap + wrong-way trigger + clear (M sustained-reverse segment).

## 5. Performance — RNF-02

Target per `docs/spec.md`: 60 fps on typical hardware; zero allocations in `Vehicle.step`; capped substeps with max-frame-dt clamp. This design removes ~3000 physics allocations/s (300 Hz × ~10 literals/tuples per substep: P1 + 4×P2 + P3) and ~20+ allocations/frame on the render path (C1–C7), eliminating GC pressure exactly where frame timing is tightest — the whole E3-S1 performance case. It introduces no new per-step/per-frame work of consequence: best-2 selection replaces sort over ≤~64 candidates (cheaper), ring-buffer index math replaces `push`+`shift` (cheaper), numeric keys replace string concat (cheaper). Explicitly preserved, file-pinned: `PHYSICS_DT = 1/300` (`src/main.ts:41`), `MAX_SUBSTEPS = 96` (`:46`), `MAX_FRAME_DT = 0.25` (`:48`), accumulator loop (`:521-533`) — the design forbids touching any of them (R16). No query-complexity, draw-call, or mesh-density changes (those are E3-S2/E3-S5). Relevant files: `src/vehicle/vehicle.ts`, `src/vehicle/drivetrain.ts`, `src/render/cameraRig.ts`, `src/render/carMesh.ts`, `src/world/ring/groundTiles.ts`, `src/render/minimap.ts`, `src/world/race.ts`, `src/main.ts` (read-only reference).

## 6. Correctness — RNF-04

Per `docs/spec.md`: zero console/page errors; `pnpm test`, `pnpm check:launch`, `pnpm check:touch` green before converge. Correctness argument for this story is parity: §2 changes storage, never arithmetic — operation order preserved term-for-term (C-Physics), branch structure preserved (C-Camera/C-Arms/C-Tiles keep identical build order, budgets, thresholds, visibility semantics), wrong-way trigger/clear thresholds and speed gate preserved (C-History), DOM-write behavior preserved (C-Paint). Verification: Layer B parity fixture (§1 tolerance) plus the unchanged existing suites — `pnpm test` (physics smoke, extended), `pnpm check:launch` (clean console, camera, keyboard), `pnpm check:touch` (mobile controls) — all must stay green with zero console/page errors; the `./scripts/validate.sh` gate enforces typecheck + tests + build. New-behavior risk is confined to two seams, both tiny and null-safe by construction: numeric tile keys (invertible packing, exact) and the `typeof document` guards. Relevant files: `scripts/physics-smoke.ts`, `scripts/validate.sh`, `src/world/race.ts`, `src/world/ring/groundTiles.ts`, plus the suite scripts `scripts/launch-check.mjs` / `scripts/touch-check.mjs`.

## 7. Alternatives considered

- **Object pools / free-lists instead of out-params + scratch.** Rejected: pool acquire/release bookkeeping is more code, harder to prove allocation-free, and introduces lifetime bugs (use-after-release); out-params make the zero-alloc property visible at each call site and checkable by Layer A.
- **Keep pure-return APIs and rely on V8 escape analysis.** Rejected: escape analysis is JIT-, version-, and mood-dependent — it cannot be tested, pinned, or reasoned about; R12 demands an enforcing test, which requires source-level guarantees.
- **Pure heap-delta assertion as the single enforcement.** Rejected as sole gate (GC timing makes exact-zero assertions flaky across environments); kept as Layer B tripwire with warmup + forced GC + 3 repetitions, with deterministic Layer A authoritative.
- **Constructor spying (`THREE.Vector3`, `Array`) for runtime detection.** Rejected as primary: object/array literals do not consult patched globals, so P2/P3-class regressions would pass silently.
- **Preallocated object pool for race history instead of parallel `Float64Array`s.** Rejected: Float64Arrays are cache-friendlier, have no object-identity pitfalls, and make capacity a single constant.
- **Full-lap game run instead of scripted N/M phases.** Rejected: slower, nondeterministic in duration, and may never touch reverse/wrong-way branches; scripted phases are fast (<1 s headless target) and cover every R13 scenario by construction.
- **String tile keys kept (readability).** Rejected for the hot path: string concat + hashing allocates per candidate per frame; numeric packing is exact and the win is measurable at 60 fps.

## 8. Scope boundaries (non-goals)

No new physics, handling tuning, or visuals; no query-complexity/draw-call work (E3-S2/E3-S5); no input/audio/panel/garage/track-switch changes; no loop-constant changes (`PHYSICS_DT`/`MAX_SUBSTEPS`/`MAX_FRAME_DT`); no `Terrain.heightAt` changes (D3); new files only under `docs/specs/e3-s1-zero-alloc-hot-path/` for this phase — implementation lives on the story branch later. pnpm exclusively; strict TS; no UI copy changes (English code/docs per AGENTS.md).

## 9. ADR links

- D1 (fixed-step 1/300 s, accepted): this design preserves the accumulator/caps exactly — R16/RNF-01 untouched.
- D2 (params single source, accepted): no parameter changes; tuning panel untouched.
- D3 (analytic terrain, accepted): height/surface queries untouched, no forks.
- D4 (SDD, accepted): this file follows `docs/specs/README.md` design conventions (HOW only, mandatory pillar §§5–6, ADR links).
- **Proposed D6 — Hot-path allocation discipline (out-params + class-owned scratch):** all future step/frame-path code writes into caller-owned storage; Layer A scan enforces it. (To be appended to `docs/decisions.md` at implementation.)
- **Proposed D7 — Fixed-capacity race history (ring buffer, overwrite-oldest, CAP = 256):** R10/R11 semantics pinned.
- **Proposed D8 — Enforcement acceptance parameters (N = 9000, M = 360, 1e-6 m / 1e-9 relative):** rationale in §1; static-scan-authoritative, heap-tripwire design.
