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
- [x] **E2-S2 · Realistic Renault Kwid** · `done` (2026-11-22; validator PASS-WITH-NOTES, findings fixed in a40ea43–25c2af6; stakeholder approved merge)
  - 2026-11-22: stakeholder asked to make the Kwid as realistic as possible. Branch `feat/e2-s2-kwid-realism` (26 commits on top of `main` before T19; merge `--no-ff` at converge). Artifacts: `docs/specs/e2-s2-kwid-realism/`. ADRs D14–D19 (D13 is the wheel-centre velocity fix, which also changes Tesla/4x4 handling).
  - Scope (stakeholder 2026-11-22): engine + gearbox, chassis + suspension + tires, brakes + driver aids, visual + sound. Reference: Kwid Outsider 1.0 SCe (Brazil/Colombia). Gearbox: real 5-speed manual ratios with automatic shifting by the game (manual-style torque cut).
  - Evidence, T17 calibration (`pnpm test:physics` Kwid block, tasks.md T17 notes): K3 0–100 km/h 14.35 s (band 12.5–15.5); K6 terminal 155.17 km/h (145–160); K7 80–120 km/h in 5th 21.40 s (20–32); K11 turning circle 10.04 m (10 ± 0.5); K12 skidpad 0.752 g (0.70–0.90); K13 understeer Δ = 0.239°, stable; K14 ABS 100–0 40.91 m in 2.91 s; K15 ABS on grass 55.90 m with steer; K16 TCS grass max excess 0.126; K17 ESP peak |β| 4.1° vs 12.0° ESP off; K18 hill hold ends by 2.3 s and rolls back; K19 aids null on Tesla/4x4. K9 for stakeholder review: wheel inertia 0.55 / 0.50 kg·m², post-upshift settle 0.303 s, 0 rpm/s rise in 1st during the spawn drop.
  - Evidence, T18 determinism and parity (`pnpm test` run at T19): K20 gauntlet run twice, 30 per-second hashes identical (`200052a31911c867`); K21 Tesla/4x4 `all 24 sequences hash bit-exactly — 132 checkpoints, mismatches: none`; K22 `heap delta cero — Δ=0 B` on reps 1–3 over 9000 Kwid substeps with shifts, ABS, TCS, ESP and HSA active; `ℹ pass 33` / `ℹ fail 0`; `✅ TODAS LAS PRUEBAS PASAN`. Gate: see T19 notes.
  - Remaining gate before `done`: (1) validator report (R1–R47, K1–K22, zero console/page errors); (2) stakeholder functional review: Kwid on `pnpm dev` and on the phone via LAN (feel, look, sound, HUD, aids toggles); Tesla/4x4 (new 30° 4x4 steer lock; D13 handling change). Not yet done.
  - Known gaps: shared generic torque curve (340 N·m × 0.35) and 6-speed auto in `src/vehicle/drivetrain.ts`; wheel radius 0.31 m vs ~0.293 m real; inertias high; suspension hardpoints copied from the 1.6 m-track Tesla; shared brake split. Several are closed by E2-S2; the shared-code follow-ups below are not.
- [ ] **E2-S3 · Rolling resistance as wheel torque** · `draft`
  - Rolling resistance does not dissipate energy on rolling wheels: `src/vehicle/vehicle.ts` ~1027–1031 subtracts it from the tire `fx`, and the wheel spin balance (~1050–1051) feeds `fx·R` back, so the slip absorbs it. At vmax the Kwid drive force is 918 N against 923 N of drag, with nothing left for 112 N of rolling resistance (E2-S2 T17 notes).
  - Scope: apply rolling resistance as a wheel torque; then restore the Kwid `dragArea` to about 0.74 (now 0.80) and the torque curve to the §2.3 shape. Affects Tesla/4x4 parity: re-capture the fixtures once (ADR D13 precedent).
  - Questions: which fixtures and scenarios move; does the Tesla/4x4 handling change need stakeholder sign-off?
- [ ] **E2-S4 · Spawn height double-counts contact depth (all cars)** · `draft`
  - `Vehicle.reset` (`src/vehicle/vehicle.ts` ~599–604) takes `ground = max(heightAt − p.y)` over the chassis contacts and then adds `comHeight + 0.02`, so the contact depth is counted twice. Cars spawn about 0.37–0.44 m high and drop; TCS fires in the air; the K9 rpm-rise proxy reads 0 (E2-S2 T17 notes).
  - Scope: correct the spawn height for every car. A Kwid-data-only fix is not enough, because it breaks R13 clearance. Re-check the K9 proxy and the Tesla/4x4 spawn-dependent fixtures.
  - Questions: acceptable spawn settle time; do the parity fixtures need re-capture?
- [ ] **E2-S5 · Rear anti-roll bar effect is inverted** · `draft`
  - A stiffer rear ARB produces more understeer, which is the wrong direction. Investigate the load-transfer distribution before any tuning.
  - Scope: investigate the front/rear roll-stiffness split and the lateral load-transfer term; fix shared code, or document why the sign is correct.
  - Questions: does the Tesla balance scenario (understeer, stable) need retuning after the fix?
- [ ] **E2-S6 · Kwid visual polish** · `draft`
  - Tripo paint-panel waviness on the doors and rear quarters; glass pane edges slightly jagged. Optional per-car `tireProfileKeep` field (design §6) instead of the loader constant.
  - Questions: acceptance by stakeholder screenshot or by a geometry check?
- [ ] **E2-S7 · Launch RPM floor / clutch slip** · `draft`
  - Launch rpm stays at idle because there is no clutch-slip model. Consider a launch-rpm floor or a clutch-slip model.
  - Questions: physically faithful clutch slip (more DOF, higher cost) or a data-driven launch floor?

- [x] **E2-S8 · Suzuki Jimny (4th car)** · `done` (2026-12-09; validator loop 2 + stakeholder-approved final fix round; stakeholder functional review approved, green roof)
  - 2026-12-08: stakeholder asked for a 4x4 as close as possible to a Suzuki Jimny JB74, added as a 4th car (existing `Todoterreno 4x4` untouched). Branch `feat/e2-s8-suzuki-jimny`. Artifacts: `docs/specs/e2-s8-suzuki-jimny/`. ADRs D21–D40.
  - Shipped: K15B + 5-speed manual with auto shifting; part-time 4WD 2H/4H/4L (`L` key, panel 'Tracción', touch chip) with centre lock; rigid axles; Jimny-only kinematic open differential (D29) + brake LSD; 4L idle crawl; HDC (D39); synthesized inline-4 sound; original procedural Blender model (`scripts/jimny_build.py`, `scripts/jimny_wheels_build.py`, `scripts/jimny_export.py`; 0.70 MB GLBs) with visible articulating axles, Jungle Green, green roof (`visual.blackRoof` stays false); quick JB74 visual polish `01dc34e`.
  - Evidence: Tesla/4x4 24 sequences and Kwid 12 + K20 bit-exact, golden Δpos 0, K-snapshot 71/71, heap Δ 0 B (Tesla/Kwid/Jimny), J24 determinism 30/30 hashes identical, J27 Jimny substep cost 1.20× Kwid (≤ 1.25×); every asserted J band in range (T15 table); `✅ LANZAMIENTO VALIDADO`, `✅ TÁCTIL VALIDADO`, `./scripts/validate.sh`: `all checks passed`.
  - Process notes: subagents switched mid-story from Claude Agent (Opus 5.5) to the `pi` CLI with `openai/gpt-6.2-sol` (thinking medium) at the stakeholder's request; validator capped at 2 loops, then a stakeholder-approved final fix round.
- [x] **E2-S10 · Jimny body detail (doors, tailgate, JB74 dimensions)** · `done` (2026-12-09; stakeholder approved from renders)
  - 2026-12-09: stakeholder asked for distinguishable side doors and tailgate as on the JB74, and for a dimension/shape correction. Visual only. Spec approved, design/tasks waived (D43). Branch `feat/e2-s10-jimny-body-detail`. Artifacts: `docs/specs/e2-s10-jimny-body-detail/`.
  - Shipped `e242cf0`: 6 mm × 4 mm recessed shut-lines on both side doors and the right-hinged tailgate, hinges, handles, door mirrors, bonnet-to-wing gaps; length 3480/3645 mm, width 1645, height 1720, wheelbase 2250, overhangs 600/630; departure with spare 49.35°; GLBs 760,272 B total. Tracks stay 1400/1400 (JB74 1395/1405, physics data unchanged). Gate and launch check green.
- [x] **E2-S11 · Jimny off-road accessories** · `done` (2026-12-09; stakeholder approved from renders)
  - 2026-12-09: stakeholder asked for the usual Jimny accessories: rear ladder + roof rack, snorkel, side steps + mud flaps, front bar with tow hooks and auxiliary lamps. Visual only. Spec approved, design/tasks waived (D44). Branch `feat/e2-s11-jimny-accessories`. Artifacts: `docs/specs/e2-s11-jimny-accessories/`.
  - Shipped `479df3b`: rear ladder + roof rack, right snorkel, side steps, four mud flaps, tubular front bar with red tow hooks (`RedHook` zone) and auxiliary lamps. Visual angles approach 37.93°, breakover 28.89°, departure 49.35°; height 1.84 m; GLBs 833,328 B. `pnpm check:launch` green (coordinator re-run); the worker saw transfer-mode check failures against the dev server, not reproduced on the production preview.
- [x] **E2-S12 · Trocha del Cocora (Jimny trial trail)** · `done` (merged 2026-12-23 at the stakeholder's request; independent validation not run; phone fps not measured)
  - 2026-12-09: replaces Estadio Rallycross with an isolated trial world in the Colombian coffee region (D45). Spec/design/tasks approved in one combined gate. Branch `feat/e2-s12-trocha-cocora`. Artifacts: `docs/specs/e2-s12-trocha-cocora/`.
  - 2026-12-22: T1–T6 implemented. Pending: phone hardware fps, independent validator review, stakeholder functional approval on desktop and phone.
- [ ] **E2-S9 · Surface lookup scans all tracks' roads (all cars)** · `draft`
  - Found in E2-S8 T15: `src/world/track.ts:1063` builds road samples for all four tracks and `src/world/surface.ts:92` takes the first match, while `src/main.ts:218` shows only the active track. On Baja's whoops straight (20–52 m from spawn) every car gets asphalt grip and the HUD reads "asfalto"; further out the label flips between hidden tracks' surfaces. Present since the initial commit.
  - Scope: restrict surface queries to the active track (respect E3-S2 spatial index). Changes handling for all cars on overlapping sections: re-capture parity fixtures once with sign-off (D13 precedent).
  - Questions: which fixtures/scenarios move; stakeholder sign-off on the handling change.
  - Next story after E2-S8: E2-S6 Kwid rear visual polish (stakeholder chose repaint + new materials over retopology).

- [x] **E2-S13 · Driving realism: traction, launch and water** · `done` (merged 2026-12-23 at the stakeholder's request; independent validation not run)
  - Launch clutch, road-speed shifting, traction control that keeps the engine pulling, realistic Cocora ford. Spec, design and tasks approved 2026-12-22 (D51). Artifacts: `docs/specs/e2-s13-driving-realism/`. Branch stacked on E4-S1.

- [x] **E2-S14 · Realistic Valle de Cocora** · `done` (merged 2026-12-23 at the stakeholder's request; independent validation not run)
  - Valley, photographic ground, wax palms, grass, forest, stream and clouds. Artifacts: `docs/specs/e2-s14-cocora-realism/`. Branch stacked on E2-S13.

- [x] **E2-S16 · Cocora living valley, water sound and tyre effects** · `done` (merged 2026-12-23 at the stakeholder's request; independent validation not run)
  - Flowing stream and cascade, distant forest and ridges, own light, recorded water sound, dust and spray that follow logic (D54). Artifacts: `docs/specs/e2-s16-cocora-living-valley/`.
  - Open: water sound and mix not yet judged by ear in review; phone fps; straight gravel bands at the ford rim; sparse trees in Baja.

- [x] **E2-S17 · Solid scenery in Cocora** · `done` (merged 2026-12-25 at the stakeholder's request after driving the Prado; independent validation not run)
  - Trunks, palms, boulders, shrubs and fence posts collide (D56). Artifacts: `docs/specs/e2-s17-solid-scenery/`.

- [x] **E2-S18 · Jimny driver's view** · `done` (merged 2026-12-25 at the stakeholder's request after driving the Prado; independent validation not run)
  - Cabin model with live wheel, dials and levers in place of «Capó» for the Jimny. Spec: `docs/specs/e2-s18-jimny-cabin/spec.md`. ADR D58.
- [x] **E2-S19 · White Land Cruiser Prado 250 visual asset** · `done` (merged 2026-12-25 at the stakeholder's request after driving the Prado; independent validation not run)
  - Model and comparison pictures (D59). [Spec](specs/e2-s19-prado/spec.md) and [reference survey](specs/e2-s19-prado/research.md) on `feat/e2-s19-prado`.
  - Drivable as the fifth car, «Prado», with the data of the 2.8 diesel TX-H (ordered directly; D60). Behaviour checks in `scripts/prado-physics.ts`; full lap with `node scripts/drive-lap.mjs prado`.

- [x] **E2-S20 · Prado driver's view and looking around** · `done` (merged 2026-12-25 at the stakeholder's request after driving the Prado; independent validation not run)
  - Mouse look in the driver's seat of the cars with a cabin, the Jimny's interior finished all round (D61), and the Prado's own cabin. Spec: `docs/specs/e2-s20-prado-cabin/spec.md`.

- [x] **E2-S21 · Mirrors that show what is behind** · `done` (merged 2026-12-25 at the stakeholder's request after driving the Prado; independent validation not run)
  - Live pictures in the three mirrors of the Jimny and the Prado, mirrors shaped after photographs, painted ones at the low level (D66). Spec: `docs/specs/e2-s21-mirrors/spec.md`.

- [x] **E2-S22 · Cruise mode** · `done` (merged 2026-12-25 at the stakeholder's request after driving the Prado; independent validation not run)
  - E keeps the present speed; W and S raise or lower it a little (D67). Spec: `docs/specs/e2-s22-cruise/spec.md`.

- [x] **E2-S23 · Prado behaviour against measured data** · `done` (merged 2026-12-26 at the stakeholder's request; independent validation not run)
  - Compared with road tests; rolling losses and driveline corrected (D69). Data: `docs/specs/e2-s19-prado/research.md`. Branch stacked on E4-S2.
  - Open: the other four cars still coast without rolling losses on the road circuits.

- [ ] **E2-S24 · Yamaha Ténéré 700 (first motorcycle)** · `draft` (not scheduled; for the next expansion)
  - Stakeholder choice 2026-12-26 over the Africa Twin (D70). Do not start without their order.
  - First step proposed: model only the front end, tank and engine and compare them with photographs from matched angles; go on only if it reads as a Ténéré.
  - To settle at the spec: rideable or display only, panniers, rider figure, official figures. Riding needs its own story: the physics assumes four wheels, with no lean, balance or falls.

- [x] **E2-S15 · Long scenic off-road drive through Cocora** · `done` (merged 2026-12-25 at the stakeholder's request after driving the Prado; independent validation not run)
  - Stakeholder idea (2026-12-22): a drive almost as long as the 28 km Nordschleife, without scored tests. The land itself leads the car through obstacles (crossed ruts several times, a stony climb, fords, mud), and the ride is also a visual experience that never looks repeated. Decided 2026-12-22: it replaces the scored seven-section trial in the menu. Depends on E2-S14.
  - «Paseo del Cocora»: 28 km in eight chapters, streamed, with solid plants and landmarks (D62–D65). Artifacts: `docs/specs/e2-s15-paseo-cocora/`. Proof: `node scripts/drive-lap.mjs [car]`, `node scripts/drive-check.mjs`.
  - The stakeholder keeps both versions in the menu, the short trial and the long drive (2026-12-25, D68). Open: phones (suspended).

## E4 — Interface

- [x] **E4-S1 · PC interface** · `done` (merged 2026-12-23 at the stakeholder's request; independent validation not run)
  - Start screen, clean driving HUD, pause and settings, manual Alta/Baja graphics, tuning drawer. PC only. Spec, design and tasks approved 2026-12-22 (D50). Artifacts: `docs/specs/e4-s1-pc-interface/`. Branch stacked on E2-S12, which must merge first.

- [x] **E4-S2 · Four tracks** · `done` (merged 2026-12-26 at the stakeholder's request; independent validation not run)
  - Only Barranquilla, Nordschleife, Trocha and Paseo del Cocora remain; Interlagos Mini and Baja Whoops are retired (D68).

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
  - Added 2026-12-09 (E2-S8 validator gap 7, pre-existing): per-frame object/closure allocations in render/UI paths at `src/main.ts:739` and `src/ui/panel.ts:468` (RNF-02 render criterion).
  - `index.html` monolithic (~1.150 lines inline CSS, manual z-index 12-20, no `@media`); duplicated sfx manifests (`public/sfx/manifest.json` vs `manifest.js`, neither consumed — gains hardcoded in `gameAudio.ts:67-76`); formatting damage from manual edits (`main.ts:374`, `track.ts:436`, `physics-smoke.ts:859`); QA scripts outside the gate (`scripts/ring-check.mjs`, `shot_car.mjs`, `fetch-sfx.mjs`, `bake-ring.mjs`); `trackCenterline` re-sampled independently by minimap/race/track.
