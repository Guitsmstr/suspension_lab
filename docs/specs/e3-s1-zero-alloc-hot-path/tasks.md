# E3-S1 — Zero allocations in the hot path · tasks

- Story: E3-S1 · RNF-02 real: zero allocations in the hot path (URGENT)
- Branch: `feat/e3-s1-zero-alloc-hot-path` (cut from up-to-date `main`; whole story lives on it)
- Approved basis: `docs/specs/e3-s1-zero-alloc-hot-path/spec.md` (R1–R16) + `docs/specs/e3-s1-zero-alloc-hot-path/design.md` (§§0–9)
- Source of truth: `docs/spec.md` (RNF-01 determinism, RNF-02 performance, RNF-04 correctness)
- Acceptance parameters (design §1, fixed): **N = 9000** physics substeps (30 s @ 300 Hz, phased) · **M = 360** frames (6 s @ 60 fps, 120 per camera mode, arms hidden 0–179 / visible 180–359) · float tolerance **1.0e-6 m absolute** on positions, **1.0e-9 relative** on scalar telemetry (booleans/exact fields exact)

## Global rules (apply to every task)

- One task = one conventional commit on the story branch (`task N → one commit`). Commit message given per task.
- Each task implicitly ends with: run `./scripts/validate.sh`; fix code before moving on. Quote its output verbatim as gate evidence.
- `pnpm` exclusively. Strict TypeScript. Physics in `src/vehicle/` stays three-free beyond `THREE.Vector3`/`Quaternion`.
- Forbidden to touch in any task: loop constants `PHYSICS_DT = 1/300` (`src/main.ts:41`), `MAX_SUBSTEPS = 96` (`:46`), `MAX_FRAME_DT = 0.25` (`:48`), accumulator loop (`:521-533`); `Terrain.heightAt` as single height source; no params/panel/garage/track-switch/input/audio changes; no query-complexity/draw-call/mesh-density work (E3-S2/E3-S5).
- Arithmetic/branch preservation: changes storage only — same floating-point ops in the same order, same budgets/order/thresholds/visibility semantics (design §§2,5,6). Anything else is a behavior change, not this story.
- Evidence is recorded from tooling, never from memory: gate evidence quotes `./scripts/validate.sh` output; browser evidence quotes `pnpm check:launch` / `pnpm check:touch` lines verbatim plus the `.launch/` screenshots they save.
- Status checkboxes (`[ ]`/`[x]`) are updated during implementation.

## Wave A — physics foundation (sequential)

- [ ] **T1 — C-Physics API: out-param drivetrain primitives** → `feat(e3-s1): drivetrain out-param APIs`
  - Covers: R2, R3 (API half), R16 (op order preserved).
  - Files: `src/vehicle/drivetrain.ts` (+ existing drivetrain callers in tests only as needed to keep types green; `src/vehicle/vehicle.ts` call sites stay for T2).
  - Do: add `updateInto(dt, throttle, drivenOmega, cfg, out: WheelTorques): void` writing both return sites (`drivetrain.ts:103` reverse path, `:147-152`) into `out` instead of object literals; add `splitAxleTorqueInto(axleTorque, ωL, ωR, out: ArrayLike<number>, iLeft: number, lockFactor = 0.35): void`; keep the old pure `update()` / `splitAxleTorque()` only as thin non-hot wrappers (or remove — implementer picks) that are never called from `Vehicle.step`; preserve arithmetic term-for-term; explicit `void` returns; `drivetrain.ts` stays three-free.
  - Do NOT: rewire `vehicle.ts:678-706` call sites (T2); change gear/rpm/torque math; touch loop constants or `Terrain.heightAt`.
  - Accept: typecheck green; no `Vehicle.step` behavior change (existing `pnpm test` green); new APIs write all four wheel scalars with zero literals/tuples in their bodies.
  - Evidence: `./scripts/validate.sh` output quoted.
- [ ] **T2 — C-Physics call sites: Vehicle.step zero-alloc wiring** → `feat(e3-s1): wire vehicle step to out-params`
  - Covers: R1, R3, R4, R14 (physics parity), R16.
  - Files: `src/vehicle/vehicle.ts` (owns one `WheelTorques` instance + existing `driveTorques` / `engineBrakeTorques` fields at `:360-362`); depends on T1 APIs.
  - Do: rewrite the four `splitAxleTorque` call sites (`vehicle.ts:678-706`) to `splitAxleTorqueInto` writing directly into `driveTorques` / `engineBrakeTorques` indices 0/1 and 2/3 (tuple destructuring at `:678,683,697,703` disappears); replace the `brakeTorques` array literal (`:713-718`) with four scalar locals written straight into per-wheel use (or one reused 4-slot scratch); route drivetrain results through the single `Vehicle`-owned `WheelTorques`; keep op order term-for-term (design §2 C-Physics).
  - Do NOT: touch camera/tiles/minimap/race files (Waves B/C); change torque values, thresholds, or telemetry snapshot field writes (`:1060-1063` stay).
  - Accept: `Vehicle.step` body contains no fresh object/array literals, no tuple returns, no destructuring of removed APIs; `pnpm test` trajectories unchanged within §1 tolerance.
  - Evidence: `./scripts/validate.sh` output quoted.

## Wave B — per-frame render + history (parallel, all [P]; run only after T2 lands)

- [ ] **T3 [P] — C-Camera zero-alloc chase/hood/orbit** → `feat(e3-s1): zero-alloc camera rig`
  - Covers: R5.
  - Files: `src/render/cameraRig.ts` only.
  - Do: add three scratch fields (`camPos`, `look`, `desired: THREE.Vector3` alongside `tmp/targetDir/smoothPos/smoothTarget` at `:20-32`); rewrite hood (`:79,81`), orbit (`:89-93`), chase (`:121-124`) branches to compose into scratch via in-place ops (`copy`/`set`/`applyQuaternion`/`add`/`addScaledVector`/`lerp`); keep the `:72` `tmp` forward idiom; confirm each three.js in-place method used is allocation-free in the pinned three version (verify, do not assume).
  - Do NOT: touch any other Wave B file; change camera framing, smoothing, or mode semantics.
  - Accept: no `new THREE.Vector3` (or other `new`) in the per-frame `apply` path; `pnpm check:launch` camera behavior unchanged, zero console errors.
  - Evidence: `./scripts/validate.sh` output quoted (+ `pnpm check:launch` lines + screenshots when run at converge).
- [ ] **T4 [P] — C-Arms zero-alloc linkage + hidden early-out** → `feat(e3-s1): zero-alloc suspension arms`
  - Covers: R6, R7.
  - Files: `src/render/carMesh.ts` only.
  - Do: rewrite `updateArm` (`:996-1004`) onto instance scratch (`_armTo`, `_armDir: THREE.Vector3`) plus a module-const `_Z_AXIS` for `setFromUnitVectors` (confirm that call allocates nothing internally); guard the per-wheel arm loop at `:1044` with the arms-visible flag so the hidden case (`SHOW_SUSPENSION = false`, `:32`, `mesh.visible` at `:975`) executes zero arm work — early-out, not per-arm `visible` checks.
  - Do NOT: touch any other Wave B file; change visible linkage geometry or hidden visibility semantics.
  - Accept: hidden frames do zero arm work; visible frames allocate nothing in `update`/`updateArm` (no clones, no per-arm `new`).
  - Evidence: `./scripts/validate.sh` output quoted.
- [ ] **T5 [P] — C-Tiles zero-alloc streaming + release** → `feat(e3-s1): zero-alloc ground tile streaming`
  - Covers: R8 (build-budget + release; built tile geometry itself excluded per R8).
  - Files: `src/world/ring/groundTiles.ts` only.
  - Do: replace the `want` array + per-candidate literals + `sort` + inline comparator (`:227-238`) with fixed-capacity scratch buffers (`Int32Array` tx/tz + `Float32Array` d, cap 96) and single-pass keep-best-2 selection (no sort, no comparator closure), preserving `MAX_BUILD_PER_UPDATE = 2` semantics including nearest-first order; replace hot-path `tileKey` strings (`:171`, used at `:230,241`) with exact invertible numeric packing `(tx + 1024) * 4096 + (tz + 1024)` and `Map<number, …>` (strings may remain on debug paths outside `update`); replace the per-frame `Map`-iterator `for...of` release pass (`:250`) with `Map.forEach` using a pre-bound instance callback stored once (no per-frame arrow).
  - Do NOT: touch any other Wave B file; change build budget/order, release distance, carve rules, or `Terrain.heightAt`.
  - Accept: `GroundTiles.update` contains no array/object literals, no `sort`, no per-frame closures, no `for...of` over the tile `Map`, no string keys in the hot path.
  - Evidence: `./scripts/validate.sh` output quoted.
- [ ] **T6 [P] — C-Minimap zero-alloc draw** → `feat(e3-s1): zero-alloc minimap draw`
  - Covers: R9.
  - Files: `src/render/minimap.ts` only.
  - Do: hoist the per-draw `X`/`Z` arrow closures (`:65-66`) to module-scope pure helpers `mapX(wx, ox, s)` / `mapZ(wz, oz, s)` (numbers in, numbers out) and update call sites (`:71,81,87`); make the file-header "no per-frame allocations" claim (`:1-7`) true; leave `Minimap.setTrack` (`:30-32`, track-switch only) alone.
  - Do NOT: touch any other Wave B file; change minimap projection, styling, or track-switch behavior.
  - Accept: `Minimap.update` contains no per-draw closures or other allocations.
  - Evidence: `./scripts/validate.sh` output quoted.
- [ ] **T7 [P] — C-History bounded ring buffer** → `feat(e3-s1): bounded race history ring buffer`
  - Covers: R10, R11.
  - Files: `src/world/race.ts` history path only (`:42`, `:128-140`); `paint` stays for T8.
  - Do: replace `history: Array<{t,p}>` (`:42`) with two `Float64Array(HISTORY_CAP)`, `HISTORY_CAP = 256`, + `head`/`size`; push overwrites oldest when full (no `push`/`shift`); read oldest-in-window via the tail pointer in wrong-way evaluation (`:132-140`); preserve trigger (`-12 m`), clear (`> -2 m`), and `speedKph > 5` gate byte-for-byte; keep per-frame sampling assumption documented; `sectors: Set<number>` stays.
  - Do NOT: touch `paint`/`fmtTime` call position (`:167-169`, T8); change wrong-way thresholds, window length semantics, or lap/sector rules.
  - Accept: history never grows beyond capacity no matter the session length; wrong-way trigger/clear decisions identical on fixture runs.
  - Evidence: `./scripts/validate.sh` output quoted.

## Wave C — director paint + enforcement (sequential, after Wave B)

- [ ] **T8 — C-Paint numeric-first time guard** → `feat(e3-s1): numeric-first race paint guard`
  - Covers: R10 (director per-frame path).
  - Files: `src/world/race.ts` `paint` path only (`:167-173`); builds on T7, same file so not parallel with it.
  - Do: compare numerically (displayed tenth) before formatting so `fmtTime` runs only when the on-screen tenth actually changes; steady-state frames allocate nothing; keep all DOM-write guards as-is.
  - Do NOT: change displayed format, update frequency semantics, or history logic from T7.
  - Accept: steady-state `update`+`paint` frames call no `fmtTime` and perform no allocations.
  - Evidence: `./scripts/validate.sh` output quoted.
- [ ] **T9 — Enforcement Layer A: static allocation scan (authoritative)** → `feat(e3-s1): static hot-path allocation scan`
  - Covers: R12 (static half), R13 (coverage-target list).
  - Files: headless harness extension around `scripts/physics-smoke.ts` (run via `pnpm test`, node, no browser) + any minimal scan plumbing it needs; no production-behavior changes.
  - Do: implement the Layer A scan per design §4 over `Drivetrain.updateInto`/`splitAxleTorqueInto`, `Vehicle.step`, `CameraRig.apply`, `CarMesh.update`/`updateArm`, `GroundTiles.update`, `Minimap.update`, `RaceDirector.update`+`paint`, `fmtTime` call position — FAIL on allocation syntax in those regions (`new `, array/object literals, spread, tuple-destructuring of removed APIs, `.sort(`/inline comparators, per-frame arrow closures, `Map`-iterator `for...of`); explicitly allowlist module-scope/constructor scratch allocation; document why static is authoritative (literals bypass constructor patching, so runtime spies cannot catch P2/P3-class regressions).
  - Do NOT: add the Layer B workload (T10); weaken the scan with broad excludes; change production code to satisfy the scanner (fix leaks, not the gate).
  - Accept: scan fails when any R1–R11 allocation site is reintroduced (spot-check by reverting one site locally, then restoring); passes on the Wave A/B tree.
  - Evidence: `./scripts/validate.sh` output quoted + `pnpm test` lines showing the scan passing.
- [ ] **T10 — Enforcement Layer B: N/M workload tripwire + parity fixture** → `feat(e3-s1): n-m workload and parity fixture`
  - Covers: R12 (runtime half), R13 (full coverage matrix), R14 (parity fixture).
  - Files: same harness (`scripts/physics-smoke.ts` area); builds on T9, same area so sequential.
  - Do: implement the §1 workload headless under `node --expose-gc` with warmup + forced `gc()`, asserting `heapUsed` delta == 0 across 3 repetitions: N = 9000 phased substeps (launch → upshifts → cruise → lift-off/engine-brake + downshifts → hard brake → brake-held reverse engagement via `vehicle.ts:661` gate → reverse drive → stop) and M = 360 frames (chase → hood → orbit, 120 each; arms hidden 0–179 / visible 180–359; position advanced across tile boundaries every frame; `Minimap.update` every frame; sustained reverse >3 s mid-run forcing history wrap, wrong-way trigger at 12 m, and clear); headless seams minimal and behavior-preserving only (`typeof document === 'undefined'` guards at `race.ts:54-60`, no-op 2D-context stub for `Minimap` at `minimap.ts:23`); capture the trajectory/telemetry fixture compared within 1.0e-6 m absolute / 1.0e-9 relative (booleans exact); assert the R13 matrix rows each executed (upshifts + downshifts, reverse path `gearIndex = -1`, all three camera first-frame branches, arms hidden + visible, tile build + release, minimap draws, history wrap + trigger + clear).
  - Do NOT: change production behavior to make the harness pass; alter N/M/tolerance values (fixed acceptance parameters); include browser/DOM in the harness.
  - Accept: workload runs headless in well under a few seconds; heap delta zero across all 3 reps; parity fixture within tolerance; every R13 matrix row provably executed.
  - Evidence: `./scripts/validate.sh` output quoted + `pnpm test` workload/parity lines quoted verbatim.
- [ ] **T11 — Converge prep: pillars green + ADRs D6/D7/D8 + backlog** → `docs(e3-s1): adrs backlog and converge evidence`
  - Covers: R15, R16 (final pillar confirmation); docs-only, no `src/` changes.
  - Files: `docs/decisions.md` (append proposed D6 hot-path allocation discipline, D7 fixed-capacity history CAP = 256, D8 enforcement parameters N = 9000 / M = 360 / 1e-6 m / 1e-9 rel, per design §9) + `docs/backlog.md` (E3-S1 state) + story evidence collected into per-story docs if the harness convention requires; code freeze — if any suite is red, stop and file a fix task instead of editing code here.
  - Do: re-run and quote verbatim `./scripts/validate.sh`, `pnpm test`, `pnpm check:launch`, `pnpm check:touch` (zero console/page errors); confirm loop constants and `Terrain.heightAt` untouched; record `.launch/` screenshots; update `docs/backlog.md` E3-S1 state for the validator handoff.
  - Do NOT: modify `src/`, `scripts/`, or config; bypass the gate; self-approve the story.
  - Accept: all four suites green with zero console/page errors quoted verbatim; D6/D7/D8 present in ADR format; backlog state accurate; validator can proceed.
  - Evidence: all four tooling outputs quoted verbatim + `.launch/` screenshot paths.
