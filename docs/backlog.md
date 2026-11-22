# Backlog

Story states: `draft` → `refined` → `ready` → `in progress` → `done` (or `postponed`).

Stories in `draft` need refinement: acceptance criteria, dependencies, and resolution of open questions. Story work runs through the `sdd` coordinator (`.opencode/agents/sdd.md`); per-story artifacts live in `docs/specs/<story>/`.

---

## E0 — SDD harness

- [x] **E0-S1 · SDD harness bootstrap** (constitution, spec, backlog, ADR log, role runbooks, deterministic gate + pre-commit hook) · `done`
  - See D4. Artifacts: `docs/specs/e0-s1-sdd-harness/`. Gate green on landing.

## E1 — Phone driving quality

- [ ] **E1-S1 · Tilt-sign check on a physical device** · `draft`
  - The headless touch suite injects tilt state; the sensor mapping (`devicemotion` lateral axis per screen orientation) is unverified on hardware.
  - Questions: which orientations need checking (portrait/landscape both ways)? Who runs the on-device pass?
- [ ] **E1-S2 · PWA install polish** · `draft`
  - `public/manifest.webmanifest` ships without icons; install prompt and homescreen launch unverified.
  - Questions: icon source (SVG maskable)? Target: Android + iOS homescreen?

## E2 — Simulation depth (to refine)

- [ ] **E2-S1 · Next physics/model iteration** · `draft`
  - No scoped item yet. Candidates surface from driving sessions.
- [ ] **E2-S2 · Realistic Renault Kwid** · `in progress`
  - 2026-11-22: stakeholder asked to make the Kwid as realistic as possible. Branch `feat/e2-s2-kwid-realism`. Artifacts: `docs/specs/e2-s2-kwid-realism/`.
  - Scope (stakeholder 2026-11-22): engine + gearbox, chassis + suspension + tires, brakes + driver aids, visual + sound. Reference: Kwid Outsider 1.0 SCe (Brazil/Colombia). Gearbox: real 5-speed manual ratios with automatic shifting by the game (manual-style torque cut).
  - Known gaps: shared generic torque curve (340 N·m × 0.35) and 6-speed auto in `src/vehicle/drivetrain.ts`; wheel radius 0.31 m vs ~0.293 m real; inertias high; suspension hardpoints copied from the 1.6 m-track Tesla; shared brake split.

## E3 — Technical debt (from the 2026-10-14 technical diagnosis · prioritized)

Full findings with `file:line` evidence are summarized below; re-verify evidence at story start (code may drift).

- [x] **E3-S1 · RNF-02 real: zero allocations in the hot path** · `done` (URGENT)
  - Shipped on `feat/e3-s1-zero-alloc-hot-path` (20 commits: T1–T11 + 5 validator gap fixes). Validator PASS (2nd pass, R1–R16 clean, parity bit-identical, heap Δ=0B ×3 reps) + stakeholder functional review approved. Artifacts: `docs/specs/e3-s1-zero-alloc-hot-path/`. ADRs D6/D7/D8.
  - Per-substep allocations inside `Vehicle.step`: `src/vehicle/vehicle.ts:713` (brake torque array literal), `src/vehicle/drivetrain.ts:147` (return object), `drivetrain.ts:170` (torque-split tuple, ~4 calls/substep at `vehicle.ts:678-706`) ≈ 3.000 objects/s at 300 Hz. Spec `docs/spec.md` RNF-02 forbids this and no test enforces it.
  - Also per-frame render allocations (H3): `src/render/cameraRig.ts:79,81,89,121` (Vector3 per frame), `src/render/carMesh.ts:996-1002` (`updateArm` clones 16×/frame while `SHOW_SUSPENSION=false` at `carMesh.ts:32`), `src/world/ring/groundTiles.ts:227-237`, `src/render/minimap.ts:65-66`, `src/world/race.ts:128` (history push).
  - Remediation: class-owned scratch objects/out-params; skip `updateArm` when hidden; circular buffer for race history. Add a smoke assertion (allocation/GC stability over N substeps).
- [x] **E3-S2 · Spatial index for small-world surface queries** · `done` (URGENT)
  - Shipped on `feat/e3-s2-spatial-index` (15 commits: T1–T9 + coordinator-added index-wiring T4b + region-count micro-fix). Validator PASS (R1–R12 clean, 90601/90601 parity 100%, budget max=120 ≤ 240, tripwire Δ=0B) + stakeholder functional review approved. Artifacts: `docs/specs/e3-s2-spatial-index/`. ADR D9.
  - `src/world/surface.ts:42-50` linearly scans all `trackSurfaceSamples()` (~220/track, `track.ts:1060-1074`), ~9 full scans per physics substep (~1.4M checks/s) from `vehicle.ts:736-738,776-778,1146-1148`. Cost grows with every new track. The ring already has `src/world/ring/spatialIndex.ts`.
  - Remediation: RingIndex-style grid for small-world samples + per-substep memoization of surface under each wheel; unify `surfaceAt`/`surfaceMuAt`/`surfaceKindAt` into one query. Measure before/after with a counter in the smoke.
  - Converge evidence: validator PASS (all R1–R12 verified in diff; parity 100%, budget max=120 ≤ 240, tripwire Δ=0B, ring/loop/heights untouched) + region-count micro-fix `fix(e3-s2): derive scanned-region count in smoke summary` (summary now prints the true 13) + stakeholder functional review approved. Full gate green at merge.
- [x] **E3-S3 · Data-driven car pipeline** · `done` (URGENT)
  - Shipped on `feat/e3-s3-car-pipeline` (13 commits: T1–T9). Validator PASS (R1–R14 verified in diff, no homogenization, D1–D10 intact) + stakeholder functional review approved (each car keeps its personality). Artifacts: `docs/specs/e3-s3-car-pipeline/`. ADR D10.
  - Car logic is scattered code, not data: `src/render/carMesh.ts:177-208` (if/fallback chains), `carMesh.ts:117-118,869-921` (offroad branches), `src/audio/gameAudio.ts:46-53` (engine map), `src/vehicle/vehicle.ts:418-458` (suspension hardpoints with magic ±0.52/±0.54 offsets NOT derived from `CarSpec` — latent bug for wide/narrow cars), `scripts/launch-check.mjs:430-432` ("3 coches" literal). A 4th car touches 5+ modules.
  - Remediation: extend `CarSpec` (hardpoints, wheel profile, visual attach strategy, audio engine); declarative attach registry in `CarVisual.create`; E2E expectations derived from `window.__sim`/`CAR_ORDER` instead of literals.
  - Converge evidence: validator PASS (all R1–R14 verified in diff; value-by-value transcription, zero identity branches, synthetic 4th-car proof with mutation FAIL+revert, layered parity incl. per-car moose Δ 0.19°/0.52°/0.58°, scan + tripwire green) + stakeholder functional review approved. Full gate green at merge. Sanctioned nuance (design §4): kwid asset-missing deep-fallback now attaches with contour — unobservable with shipped assets.
- [x] **E3-S4 · Race rules coverage + literal-free E2E** · `done` (HIGH)
  - Shipped on `feat/e3-s4-race-rules-literal-free-e2e` (9 commits: T1–T9). Validator PASS (R1–R19 verified in diff, race.ts zero `-` lines, content-literal grep clean, rejected alternatives stayed rejected, no product change) + full gate green at merge. No functional review (zero product change: no handling/visual/audio/content/HUD-copy edits). Artifacts: `docs/specs/e3-s4-race-rules-literal-free-e2e/`. ADR D11.
  - `RaceDirector` (`src/world/race.ts:92-160`) has zero tests; `SwitchableTerrain`/`SwitchableObstacles` (`src/world/ring/ringWorld.ts:18-56`) only indirect. E2E literals break on new content: `scripts/launch-check.mjs:329` (track order), `:331-333` (badge strings), `:431` ("3 coches y 4 circuitos"), `scripts/touch-check.mjs:66`. No unit-test runner, no lint (`validate.sh` says "no lint configured").
  - Remediation: minimal unit-test runner (or extracted smoke scenarios) covering RaceDirector with DOM stubs; derive E2E expectations from the app; add ESLint to the gate.
  - Refined scope (stakeholder 2026-10-14): `node:test` built-in runner; minimal ESLint flat config (typescript-eslint recommended, `pnpm lint` in gate); all E2E literals derived from app/`__sim`; full RaceDirector rules (laps, 8-sector/invalid, wrong-way trigger/clear, reset/setTrack, fmtTime); light Switchable delegation tests in-story.
  - Converge evidence: validator PASS (all R1–R19 verified in diff; `race.ts` purely additive getters, content-literal grep clean, rejected alternatives stayed rejected) + full gate green at merge (`all checks passed`: typecheck/lint/test/build ok; unit `ℹ pass 22` / `ℹ fail 0`; Layer A 13 regions + fmtTime position; Layer B N=9000/M=360 Δ=0B; `✅ LANZAMIENTO VALIDADO`; `✅ TÁCTIL VALIDADO`). No functional review — zero product change by design (spec OUT).
- [x] **E3-S5 · Build hygiene: payload and boot** · `done` (HIGH)
  - Shipped on `feat/e3-s5-build-hygiene` (11 commits: T1–T11). Validator PASS (R1–R15 verified in diff; hot paths byte-identical; ordering/retention proofs live; no thresholds, no product change) + stakeholder functional review approved + full gate green at merge. Artifacts: `docs/specs/e3-s5-build-hygiene/`. ADR D12.
  - Blender sources (`*.blend`, `*.blend1` under `public/assets/cars/`) are copied to `dist/` and deployable; sourcemaps public (`vite.config.ts:11`); 22 WAVs fetched+decoded in parallel at boot (`src/audio/gameAudio.ts:148-160`); GLB fallback chains fetch up to 3-4 files per car (`src/render/sportBody.ts:14-20`), 17 nature GLBs (`src/world/scenery.ts:164-176`).
  - Remediation: exclude author artifacts from the build, non-public/absent sourcemaps in prod, compressed audio + deferred layers, GLB preload/cache per car.
  - Refined scope (stakeholder 2026-10-15): compressed audio + engine-first/deferred layers; sourcemaps absent in prod; per-car GLB cache + preload active car / lazy others; staged loader progress never blocking driving on deferred layers; hygiene-checklist acceptance (zero .blend/.map in dist, deferred audio, green suites).
  - Converge evidence: validator PASS (all R1–R15 verified in diff; `update`/`setLoop`/`updateArm` byte-identical; rejected alternatives stayed rejected) + stakeholder functional review approved (staged Spanish loader, engine-first audio, re-fetch-free switches, no visible errors) + full gate green at merge (`all checks passed`: typecheck/lint/test/build ok; unit 22/22; Layer A 13 regions clean; Layer B N=9000/M=360 Δ=0B; `✅ LANZAMIENTO VALIDADO`; `✅ TÁCTIL VALIDADO`).
- [ ] **E3-S6 · Structural refactors (to refine)** · `draft` (HIGH/MEDIUM)
  - `src/main.ts` god-file (595 lines: boot + wiring + loop; double car build at `main.ts:209` and `main.ts:370`; `main.ts:374` broken formatting; closure-order hazard in `params.onChange` at `main.ts:170-181`). Duplicate road pipelines: `track.ts:376-406,600-644,650-698,855-878` vs `ring/roadChunks.ts:20-162`; grass-carve rules tripled: `track.ts:914-1023` vs `ring/ringTerrain.ts:120-129` vs `ring/groundTiles.ts:109-129`; `smoothstep` reimplemented ≥5×. `TrackId` union forces manual ring discrimination (`track.ts:40,362-369`, `ui/menu.ts:52-89`, `main.ts:283-313`). Legacy phantom constants (`vehicle.ts:64-79` vs `cars.ts`). DOM coupling in `world/race.ts:54-59`, `render/minimap.ts:23-27`, `gameAudio.ts:132-136`. Boot builds all 4 roads always (`track.ts:917`, rebuild on roughness change `main.ts:156-168`). `SAMPLES=400` → 52 m spacing on the 20.8 km ring (wrong-way threshold `race.ts:114,17` imprecise).
  - Remediation (split into stories at refinement): road-ribbon abstraction + single carve function + track data files; `Game`/Boot phases; `world: 'small'|'ring'` registry; RaceDirector publishes state (no DOM); distance-based race sampling; lazy per-track road grids.
- [ ] **E3-S7 · Mobile path robustness** · `draft` (MEDIUM)
  - One-shot layout decisions (`src/ui/touchControls.ts:44-49` `isTouchDevice` on `screen.width/height<820`; `main.ts:477-481` collapse only at boot — rotation is not re-evaluated; `resize` handler at `main.ts:422-427` ignores layout); eternal `setInterval` without cleanup (`touchControls.ts:345-351`); iOS permission flow has no retry path (`touchControls.ts:215-250`); safe-area only bottom (`index.html:661`).
  - Remediation: re-evaluate layout on `orientationchange`/`resize`; destroy/cleanup watcher; visible permission state + retry; top safe-area for notched landscape.
- [ ] **E3-S8 · Low-hanging polish (to refine)** · `draft` (LOW)
  - `index.html` monolithic (~1.150 lines inline CSS, manual z-index 12-20, no `@media`); duplicated sfx manifests (`public/sfx/manifest.json` vs `manifest.js`, neither consumed — gains hardcoded in `gameAudio.ts:67-76`); formatting damage from manual edits (`main.ts:374`, `track.ts:436`, `physics-smoke.ts:859`); QA scripts outside the gate (`scripts/ring-check.mjs`, `shot_car.mjs`, `fetch-sfx.mjs`, `bake-ring.mjs`); `trackCenterline` re-sampled independently by minimap/race/track.
