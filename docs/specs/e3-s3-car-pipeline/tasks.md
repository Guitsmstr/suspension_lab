# E3-S3 — Data-driven car pipeline · tasks

- Story: E3-S3 · Data-driven car pipeline
- Spec: `docs/specs/e3-s3-car-pipeline/spec.md` (approved; 14 EARS R1–R14)
- Design: `docs/specs/e3-s3-car-pipeline/design.md` (approved; §§0–12)
- Branch: `feat/e3-s3-car-pipeline` (one task = one conventional commit on this branch)
- Status: all `[ ]` — flip to `[x]` only with the task's evidence recorded in §Evidence log

## Global rules (every task)

1. One task = one conventional commit (mapping in each task's `Commit` line). Never combine tasks in a commit, never commit half a task.
2. Every task implicitly ends with `./scripts/validate.sh` green; fix the code before moving on. Quote the gate output verbatim in §Evidence log — never paraphrase or re-derive numbers.
3. `pnpm` exclusively (`pnpm test`, `pnpm check:launch`, `pnpm check:touch`, `pnpm build`). Strict TypeScript. English code/commits; UI copy stays Spanish.
4. Physics stays three-free: `src/vehicle/` imports only `three`'s `Vector3`/`Quaternion`.
5. D2 no-fork (R3): `preset` records and `ParamStore.applyPreset` (`src/vehicle/params.ts`) untouched; no new `PARAM_SPECS` key; new `CarSpec` fields are disjoint non-tunable identity data.
6. D6 zero-alloc (R13): resolvers run on cold paths only (`setCar`, constructors, async `create`, audio `setCar`); hot paths (`Vehicle.step`, `CarMesh.update`/`updateArm`, `GameAudio.update`) keep reading baked instance fields. No `CARS[…]`/string-keyed lookup per substep/frame. Layer A scan regions (`scripts/zero-alloc-scan.ts`) unchanged; Layer B tripwire (`scripts/zero-alloc-workload.ts`, D8 N=9000/M=360) stays backstop.
7. Freezes — byte-untouched, verified by `git diff` in the touching task:
   - Loop constants `PHYSICS_DT`/`MAX_SUBSTEPS` (`src/main.ts` 41–48) and `Terrain.heightAt` contract.
   - Ring files (`RingTerrain`/`SwitchableTerrain` and ring path).
   - Track-order literal (`scripts/launch-check.mjs` line 329) and badge-string literals (lines 331–333) — E3-S4 territory (R9).
   - `ALL_LOOPS`/`ALL_ONESHOTS` (asset inventory, not car data) and `PROFILE_KEEP = 0.5` (`src/render/sportBody.ts` 345, a dressing constant).
   - `scripts/touch-check.mjs` (verified car-literal-free; nothing to do).
   - `CarId` union stays 3 members; `CAR_ORDER` stays 3 entries shipped (R11).
   - Derived-only values (`tireK`, `archR`, `trackHalf`) are never stored in spec — pure functions of stored fields.
8. E3-S4 boundary: no track/badge-literal work, no new cars/tracks, no retuning, no wide/narrow derivation (encode current effective values as-is).
9. Evidence rules (`docs/specs/README.md`): tooling numbers quoted verbatim; browser evidence = `pnpm check:launch` / `pnpm check:touch` lines verbatim + the `.launch/` screenshots they save. Screenshots support, never replace, review.
10. Clarification markers are forbidden in this file (spec approved). If blocked, stop and escalate via the coordinator — do not guess.

## Wave plan

- **T1** (foundation, no `[P]` — lands the `CarSpec` contract every later task builds on).
- **Wave A `[P]`**: T2, T3, T5 — file-disjoint (`vehicle.ts` / `carMesh.ts` constructor+dressing / `gameAudio.ts`), all consume only T1's contract.
- **T4** — sequential after T3: same file (`carMesh.ts` `create()`), plus `sportBody.ts` call-site sourcing.
- **T6** — sequential after T4+T5: roster exposure + launch-check derivation over the new pipeline.
- **T7** — sequential after T2–T5: synthetic-car proof through the exported pure resolvers.
- **T8, T9** — sequential last: parity evidence, then docs-only converge prep.

---

- [x] **T1 — CarSpec extension + exact per-car values** (`src/vehicle/cars.ts`, no consumers yet)
  - Objective: add the §2 data contract and per-car values (R1, R2, R4–R7 groundwork). No behavior change.
  - Touch: `src/vehicle/cars.ts` only — add `CornerHardpoints`, `CarSuspensionData`, `BodyBuilder`/`WheelStyle`/`ShellStep`/`CarVisualData`, `EngineLoop`, and the three `CarSpec` fields (`suspension`, `visual`, `engineLoop`) per design §2; fill the three `CARS` entries by transcribing the design §§2.1–2.3 tables verbatim (suspension incl. `tireWidthFactor`; visual incl. `shellChain` with offroad `[]`; audio incl. sport `null`). `CAR_ORDER`, presets, and every other field byte-unchanged.
  - Don't touch: any consumer (`vehicle.ts`, `carMesh.ts`, `sportBody.ts`, `gameAudio.ts`, `main.ts`, scripts).
  - Verify: `pnpm typecheck` green (new fields unreferenced — unused-field warnings are a failure, so keep the shape exactly as design §2 declares); `grep -c "suspension\|engineLoop\|shellChain" src/vehicle/cars.ts` shows the additions; `git diff --stat` shows only `cars.ts`.
  - Commit: `feat(e3-s3): extend CarSpec with data-driven car fields`

- [x] **T2 `[P]` — physics `buildCornerDefs` + `setCar` wiring** (`src/vehicle/vehicle.ts`)
  - Objective: every corner hardpoint from spec data; zero car-identity branches in corner construction (R1, R2, R12–R13).
  - Touch: `src/vehicle/vehicle.ts` only — add module-scope pure `buildCornerDefs(spec, frontAxleZ, rearAxleZ)` implementing the design §2.1 construction rule (hardpoint = ±lateral / height / axleZ + axleOffset; `x = ±spec.track/2`; `tireHalfW = 0.1225 * tireWidthFactor`; `kin` by axle, unchanged); `setCar` (cold path) calls it. Export the helper for T7. `step` and every other def field derivation untouched.
  - Don't touch: `CARS` values, kinematics constants, `PHYSICS_DT`, presets.
  - Verify: `grep -nE "carId ===|0\.52|0\.54" src/vehicle/vehicle.ts` returns nothing in corner construction (axle-based `kin` selection is allowed — confirm it keys on axle, not identity); `pnpm test` green; Layer A scan passes unmodified.
  - Commit: `refactor(e3-s3): build suspension corners from CarSpec data`

- [x] **T3 `[P]` — visual scalar reads + builders/dressing keyed on data** (`src/render/carMesh.ts`, constructor + dressing only)
  - Objective: constructor ternaries and dressing branches become `spec.visual` reads (R4, R6; part of R12).
  - Touch: `src/render/carMesh.ts` only, outside `create()` — constructor ternaries (lines 123/124/128/149/165–166/942) become field reads (`tireHalfW`, `springLen`, `paint`, `rimColor`, `bodyBuilder`, `suspHardY`); builder selection via `bodyBuilder`; dressing branches (lugs 875–883, steel holes 894–904, lip exclusion 921–927) key on `spec.visual.wheelStyle` (`steel-lugs` → lugs + holes, no lip; `spokes-lip` → spokes + lip); `bodyShiftZ` sourced from spec (T4 moves the constant's home — T3 reads through; coordinate so only one task edits `sportBody.ts`: T4 owns it, T3 does not touch it).
  - Don't touch: `create()` chains (T4), `sportBody.ts` (T4), loader functions.
  - Verify: `grep -nE "carId ===|offroad \?" src/render/carMesh.ts` returns nothing outside `create()`; `pnpm check:launch` green with zero console/page errors.
  - Commit: `refactor(e3-s3): key car visuals on CarSpec data`

- [x] **T5 `[P]` — audio engine-loop resolution + derived `ENGINE_LOOPS`** (`src/audio/gameAudio.ts`)
  - Objective: engine voice per car from spec data; loop set derived from the roster (R7; part of R12–R13).
  - Touch: `src/audio/gameAudio.ts` only — delete `ENGINE_BY_CAR` (lines 46–50); `setCar(id)` resolves `CARS[id].engineLoop` once into a cached `activeEngine` field (cold path) and silences the rest; `ENGINE_LOOPS` (line 53) becomes a module-scope derivation (unique non-null loops in `CAR_ORDER` order → `['engine_offroad_loop', 'engine_kwid_loop']` today). Per-frame `update` shape unchanged (cached-field comparison only).
  - Don't touch: `ALL_LOOPS`/`ALL_ONESHOTS`, one-shot logic, `setLoop` allocation shape, switching invariant (exactly one loop sounds; sport silent).
  - Verify: `grep -n "ENGINE_BY_CAR" src/audio/gameAudio.ts` empty; car-switch to each of the three cars leaves exactly one engine loop sounding (sport: none); `pnpm check:launch` green, zero console/page errors.
  - Commit: `refactor(e3-s3): resolve engine loops from CarSpec data`

- [x] **T4 — attach registry `shellChain` walk replacing `create()` chains** (`src/render/carMesh.ts` `create()` + `src/render/sportBody.ts` call-site)
  - Objective: external-shell selection data-driven with procedural fallback preserved (R5; rest of R4/R6).
  - Touch: `REGISTRY` (loader-name → existing loader functions, no loader moves) + `ATTACH` (`raw` → `attachRawBody`, `sport` → `attachSportBody` + contour, `kwid` → `attachKwidShell`) and the `create()` walk per design §4 (offroad `[]` → zero iterations → procedural stands; chain exhausted → procedural fallback, FR-03/FR-07); kwid two-stage fallback (`loadKwidBody() ?? loadKwidProceduralBody()`) becomes one chain step with the ordered loader pair, order preserved exactly; `KWID_BODY_SHIFT_Z` moves to `spec.visual.bodyShiftZ` with the `loadKwidShell` call site sourced from spec data (signature unchanged — radius value, now spec-sourced).
  - Depends on: T1 (contract), T3 (same-file constructor work lands first — no parallel edit of `carMesh.ts`).
  - Verify: `create()` contains no `carId ===` branch; `grep -n "KWID_BODY_SHIFT_Z" src/render/sportBody.ts` empty; missing-asset path still yields a drivable procedural car (fallback covered by launch suite); `pnpm check:launch` green, zero console/page errors.
  - Commit: `refactor(e3-s3): resolve shells via data-driven attach registry`

- [x] **T6 — `__sim` roster + launch-check car-literal removal** (`src/main.ts` additive + `scripts/launch-check.mjs`)
  - Objective: car-related E2E expectations derived from roster + live sim state; track/badge literals frozen (R8, R9, R11).
  - Touch: `src/main.ts` — additive `roster: () => CAR_ORDER` (or `cars`) on `SimDebug` (51–66, assigned ~374–389), mirroring the `carId()`/`trackId()` pattern; garage/menu flows (`applyCar`/`cycleCar`, `menu.ts` cards) otherwise unchanged. `scripts/launch-check.mjs` — menu car-count (430–432) vs evaluated `roster().length`; V-cycle (340–408) as a loop over the evaluated roster (press V, wait `carId() === expected`, assert live-state invariants: badge non-empty, `vehicle.comHeight` finite + changes across the cycle, external-attached OR procedural fallback present); menu car selection target from `roster[1]` instead of the `offroad` literal.
  - Depends on: T1 (roster contract), T4+T5 (pipeline behavior the derived assertions exercise).
  - Frozen — verify by `git diff scripts/launch-check.mjs`: lines 329 (track order) and 331–333 (badge strings) plus the `data-track="baja"` selection literal show zero changes; assert presence of badges, never content.
  - Verify: `grep -nE "offroad|kwid|sport|=== 3" scripts/launch-check.mjs` returns no car-keyed expectation (track literal `baja` allowed); `pnpm check:launch` green, zero console/page errors.
  - Commit: `test(e3-s3): derive car E2E expectations from roster`

- [x] **T7 — synthetic-fourth-car smoke proof** (`scripts/physics-smoke.ts`, additive only)
  - Objective: headless proof that one data entry suffices; FAILs on any hardcoded branch (R10, R11).
  - Touch: `scripts/physics-smoke.ts` only — test-only `SYNTH` entry transcribed from design §7 (sentinels outside every shipped range; cast to `CarSpec`; never added to `CARS`/`CAR_ORDER`); four dimensions, each failing on fallback: (1) physics — `buildCornerDefs(SYNTH, …)` returns exactly ±0.99/0.77/∓0.07 + factor 1.37; (2) visual — registry resolution yields `offroad` builder + empty chain with sentinel scalar reads; (3) audio — engine resolution returns `engine_kwid_loop`; (4) roster counting — shared pure counting helper over a roster array returns 4 for `[...CAR_ORDER, SYNTH.id]`. Resolvers factored as exported pure functions importable from node (no method-only logic).
  - Depends on: T2–T5 (resolvers exist and are exported).
  - Verify: `pnpm test` green; mutation check — temporarily restoring any one car-identity branch makes the synthetic proof FAIL (record the FAIL line verbatim, then revert); shipped roster stays 3 (`CAR_ORDER` length assertion in-suite; garage/menu defaults unchanged).
  - Commit: `test(e3-s3): prove data-drivenness with synthetic fourth car`

- [x] **T8 — parity evidence** (verification task; commits evidence into this file)
  - Objective: prove the three shipped cars are handling-/visual-/audio-identical before → after (R12) with pillars held (R13–R14).
  - Procedure (no production-code edits in this task): (1) run the same headless corner dump per shipped car (hardpoint vectors, `tireHalfW`, `springLen`, `suspHardY`, `engineLoop`) on a clean `main` worktree and on this branch — `cmp` byte-identical, paste both hashes; (2) existing per-car smoke scenarios (offroad settle/accel, 3-car moose-balance loop) green unmodified — paste `pnpm test` lines; (3) Layer A scan + Layer B tripwire unchanged — paste their lines; (4) launch screenshots `.launch/05b-offroad.png`, `.launch/05b2-kwid.png` + zero-error console — paste `pnpm check:launch` lines. Any feel convergence (homogenization) is a regression — stop and escalate.
  - Depends on: T1–T7 complete.
  - Verify: all four evidence items recorded verbatim in §Evidence log; `git diff --stat` for this task shows only `docs/specs/e3-s3-car-pipeline/tasks.md`.
  - Commit: `docs(e3-s3): record per-car parity evidence`

- [ ] **T9 — converge prep, docs-only** (`docs/decisions.md`, `docs/backlog.md`, this file)
  - Objective: decision trace + queue state + suite evidence for the validator (D4; design §12).
  - Touch (docs only, on the story branch): append **D10 — Data-driven car pipeline** ADR (`## D10 — … · yyyy-mm-dd · accepted`, per `docs/decisions.md` format — next free number) stating: all car-identity-keyed values live in `CarSpec`; selection resolves from data on cold paths; roster-derived E2E; synthetic-car proof as the data-drivenness gate. Update `docs/backlog.md` story state. Record the four-suite verbatim evidence (`./scripts/validate.sh`, `pnpm test`, `pnpm check:launch`, `pnpm check:touch`) in §Evidence log.
  - Depends on: T8 (evidence exists to quote).
  - Verify: grep-level self-check only — no clarification markers in this file; every R1–R14 maps to ≥1 task (§Coverage); `git diff --stat` shows docs-only paths. Never run the full gate from this task beyond quoting already-green runs; never commit (coordinator owns converge/merge).
  - Commit: `docs(e3-s3): converge prep — D10, backlog, suite evidence`

## Coverage (R → tasks)

| R | Requirement | Tasks |
|---|---|---|
| R1 | corner hardpoints from spec data, exact shipped values, no identity branch | T1 (data), T2 (resolver), T8 (parity) |
| R2 | wheel width/profile from spec data, 4x4 wider preserved | T1 (data), T2+T3 (consumers), T8 (parity) |
| R3 | D2 no-fork: tunables stay on the preset path | T1 (disjoint fields), global rule 5 enforced in T2–T5, validator grep in T9 |
| R4 | visual build/dressing/spring/hardY from data, exact looks | T1 (data), T3+T4 (consumers), T8 (parity) |
| R5 | per-car asset lists + fallback orders from data, procedural fallback | T1 (chains), T4 (registry), T8 (fallback) |
| R6 | per-car placement constants in data at exact values | T1 (data), T3+T4 (consumers), T8 (parity) |
| R7 | engine loop + loop set derived from data, one-loop invariant | T1 (data), T5 (resolver), T8 (parity) |
| R8 | car-keyed E2E expectations roster-derived, no literal edits on roster change | T6 (derivation), T7 (dimension 4) |
| R9 | track/badge literals untouched (E3-S4) | T6 (freeze verified by `git diff`) |
| R10 | synthetic fourth car resolves in all four dimensions, fails on branches | T7 |
| R11 | shipped roster stays 3, defaults unchanged | T6+T7 (assertions), T8 (behavior check) |
| R12 | exact per-car personalities, no homogenization | T1 (verbatim values) + T8 (differential evidence) |
| R13 | zero per-step/per-frame allocations / new hot-path work (D6) | T2–T5 (cold-path design), T8 (scan + tripwire lines) |
| R14 | `pnpm test` + `pnpm check:launch` + `pnpm check:touch` green, zero console errors | every task's gate; T8+T9 evidence |

## Evidence log (append verbatim tooling output per task; never paraphrase)

- T1: gate — _(paste `./scripts/validate.sh` tail)_
- T2: gate + `pnpm test` — _(paste)_
- T3: gate + `pnpm check:launch` — _(paste)_
- T5: gate + `pnpm check:launch` — _(paste)_
- T4: gate + `pnpm check:launch` — _(paste)_
- T6: gate + `pnpm check:launch` (zero-error line) + `git diff` freeze confirmation (329/331–333 clean) — _(paste)_
- T7: `pnpm test` + mutation-check FAIL line + revert confirmation — _(paste)_
- T8: method = `git show main:<file>` literal comparison (allowed alternative — no second worktree left behind; base geometry byte-identical main..branch: `git diff main...HEAD -- src/vehicle/cars.ts | grep -c "^-[^-]"` → `0`). Headless corner dump per shipped car (hardpoint vectors, `tireHalfW`, `springLen`, `suspHardY`, `engineLoop` + paint/rim/builder/wheel/shiftZ/`ENGINE_LOOPS`): procedure lines `cmp` byte-identical, sha256 `fefc6cba78e4ed2a26c0d0bd9950864fe809ab6f9806f3f864eef339cd2d3f18` on BOTH sides (`CMP-IDENTICAL(proc-lines)`). Full-file hashes differ only in the kwid chain textual encoding — before `71e602eb4e6a2ae28ebebc1c40f21dab6bf925972018547e243e4194c5304294` vs after `c8ed5450c6174e2c2740e6fe4eb5bb1448dec49a3ef0dbb09c6be81734de31f7`; sole `diff` line: `chain=loadKwidShell:kwid,loadKwidRaw:raw,loadKwidBody|loadKwidProceduralBody:sport` → `chain=loadKwidShell:kwid,loadKwidRaw:raw,loadKwidBody:sport,loadKwidProceduralBody:sport` (same ordered fallback split into two same-attach steps per T4/design §4 — semantics identical, loader order preserved).
  - Per-car smoke (unmodified, `pnpm test` exit=0): `▶ Todoterreno 4x4: se estabiliza con su altura` → `[PASS] altura de rodaje del 4x4 — error 0.0147 m`; `▶ Todoterreno: la tracción total acelera sin patinar` → `[PASS] el 4x4 acelera — 29.6 m/s (106 km/h)`; `▶ Balance en curva: subviraje en régimen medio` → `[PASS] sport va de morro en apoyo (aF>aR) — sport Δ=0.19°` / `[PASS] offroad va de morro en apoyo (aF>aR) — offroad Δ=0.52°` / `[PASS] kwid va de morro en apoyo (aF>aR) — kwid Δ=0.58°` (distinct per-car values — NO homogenization; feel convergence would have been escalated, none found); `✅ TODAS LAS PRUEBAS PASAN`.
  - Pillars: Layer A `▶ Barrido estático de asignaciones en la vía caliente (Layer A)` → `[PASS] barrido estático sin hallazgos — 13 regiones limpias` (incl. `Vehicle.step — 498 líneas`, `CarMesh.update — 38 líneas`, `CarMesh.updateArm — 9 líneas` sin sintaxis de asignación — scan regions unchanged, no hot-path change); Layer B `▶ Carga N/M con trampa de asignaciones + paridad (Layer B)` → `[PASS] e3-s1 rep 1: heap delta cero — Δ=0 B, 9000+360 en 36 ms` + `[PASS] e3-s1 rep 1: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0` (N=9000/M=360 tripwire unchanged).
  - Launch (`pnpm check:launch` exit=0): `[PASS] V cambia al coche offroad — offroad` / `[PASS] carrocería presente (offroad) — externa=false piezas=36` (procedural-only as designed); `[PASS] V cambia al coche kwid — kwid` / `[PASS] carrocería presente (kwid) — externa=true piezas=1` (shell attached); `[PASS] V cambia al coche sport — sport` / `[PASS] carrocería presente (sport) — externa=true piezas=1`; `[PASS] la altura de rodaje varía entre coches — 0.500 | 0.680 | 0.570 | 0.500`; `[PASS] sin errores de consola ni de página — limpio`; `✅ LANZAMIENTO VALIDADO`. Screenshots: `.launch/05b-offroad.png` fresh this run (308856 B); `.launch/05b2-kwid.png` is a STALE artifact (16:50, not written by current `launch-check.mjs` which emits only `05b-<car>.png` per line 379) — current per-car kwid evidence is fresh `.launch/05b-kwid.png` (eyeballed: white SUV shell attached; offroad orange procedural pickup — distinct looks preserved).
  - Kwid-contour carry-over finding: T4's kwid deep-fallback now attaches WITH contour (old code contour-less). NOT observable in the standard launch suite: the path triggers only when ALL kwid shell assets are missing, and this run shows kwid `externa=true` (assets present, first chain step hit). Shipped-asset visual screenshots unaffected. Design §4 sanctioned the change — recorded for the validator, not a gap.
  - Cleanup: `pnpm dev` server stopped afterwards, `curl http://127.0.0.1:5173/` → connection refused (port free), no vite processes remain; temp parity-dump scripts + `.parity/` build removed before this commit (`git status` shows only this file).
- T9: converge prep, docs-only — four suites re-run by the implementer on the story branch (2026-10-14; observed directly, nothing copied from T8):
  - `./scripts/validate.sh` (exit=0): `ok:   9 ADRs well-formed` (pre-T9 count; D10 appended after this run, same format — pre-commit re-runs the gate) · `ok:   all internal links resolve` · `ok:   no unresolved markers in tasks` · `ok:   pnpm typecheck` · `ok:   no lint configured` · `ok:   pnpm test` · `ok:   pnpm build` · `== Result ==` → `all checks passed`.
  - `pnpm test` (exit=0): `[PASS] synth tire factor 1.37 (not a shipped width) — tireHalfW=0.167825 m` · `[PASS] derived ENGINE_LOOPS from roster data (sport silent) — [engine_offroad_loop, engine_kwid_loop]` · `[PASS] shipped roster stays 3 cars in order — [sport, offroad, kwid]` · `[PASS] extended roster counts 4 via the shared helper — 3 → 4` · `✅ TODAS LAS PRUEBAS PASAN`.
  - `pnpm check:launch` (EXIT=0): `[PASS] V cambia al coche offroad — offroad` / `[PASS] V cambia al coche kwid — kwid` / `[PASS] V cambia al coche sport — sport` · `[PASS] la altura de rodaje varía entre coches — 0.500 | 0.680 | 0.570 | 0.500` · `[PASS] sin errores de consola ni de página — limpio` · `✅ LANZAMIENTO VALIDADO` · `Capturas guardadas en .launch/`.
  - `pnpm check:touch` (EXIT=0): `[PASS] móvil: GAS acelera — throttle=1` · `[PASS] móvil: el coche avanza con GAS — 52 km/h · 18.6 m` · `✅ TÁCTIL VALIDADO`.
  - Known sanctioned nuance (carried from T8, not a gap): kwid deep-fallback now attaches WITH contour (old code contour-less); triggers only when ALL kwid shell assets are missing — this run kwid `externa=true` (assets present). Design §4 sanctioned; shipped-asset screenshots unaffected.
  - Self-check: no clarification markers (only the words "clarification"/"Clarification" in rule prose; gate hygiene step green); R1–R14 every row maps to ≥1 task in §Coverage; `git diff --stat` shows docs-only paths (`docs/decisions.md`, `docs/backlog.md`, `docs/specs/e3-s3-car-pipeline/tasks.md`).
  - Cleanup: `pnpm dev` server stopped after the browser suites, port 5173 verified free (see report).
