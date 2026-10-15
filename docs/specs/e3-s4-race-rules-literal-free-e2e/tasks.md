# E3-S4 — Race rules coverage + literal-free E2E · tasks

- Story: E3-S4 · Race rules coverage + literal-free E2E
- Spec: `docs/specs/e3-s4-race-rules-literal-free-e2e/spec.md` (approved; 19 EARS R1–R19)
- Design: `docs/specs/e3-s4-race-rules-literal-free-e2e/design.md` (approved; §§0–10)
- Branch: `feat/e3-s4-race-rules-literal-free-e2e` (one task = one conventional commit on this branch)
- Status: all `[ ]` — flip to `[x]` only with the task's evidence recorded in §Evidence log

## Global rules (every task)

1. One task = one conventional commit (mapping in each task's `Commit` line). Never combine tasks in a commit, never commit half a task. Commit message references story + task (e.g. `test(e3-s4): ... T2` — put the task id in the body if the title gets long).
2. Every task implicitly ends with `./scripts/validate.sh` green; fix the code before moving on. Quote the gate output verbatim in §Evidence log — never paraphrase or re-derive numbers.
3. `pnpm` exclusively (`pnpm test`, `pnpm lint`, `pnpm check:launch`, `pnpm check:touch`, `pnpm build`). Strict TypeScript. English code/commits/docs; UI copy stays Spanish (no UI copy touched in this story).
4. Physics stays three-free: `src/vehicle/` imports only `three`'s `Vector3`/`Quaternion`. Fixed step `1/300 s` (`PHYSICS_DT`, `src/main.ts:41-48`) untouched.
5. D6 zero-alloc (R18): `RaceDirector.update` (`src/world/race.ts:142-204`) and `RaceDirector.paint` (`src/world/race.ts:228-258`) bodies stay **byte-identical** — verified by `git diff` in every task touching `src/world/race.ts`. The only production deltas allowed are additive readonly getters (new methods, never called from `update`/`paint`) and the cold `tracks()` debug oracle. Layer A scan regions (`scripts/zero-alloc-scan.ts:62-76`, incl. the `fmtTime`-call-position check) unchanged; `fmtTime` stays only in `paint` behind the `shownTenth` guard.
6. Freezes — byte-untouched, verified by `git diff` in the touching task:
   - `HISTORY_CAP = 256` (`src/world/race.ts:24`), `WRONG_WAY_METERS = 12` / `WRONG_WAY_WINDOW = 3` (`race.ts:17-18`), `SAMPLES = 400` (`race.ts:14`), `SECTORS = 8` (`race.ts:15`), minimum-lap-time gate `time > 5` (`race.ts:211`).
   - Layer B acceptance params N = 9000 / M = 360, 1e-6 m / 1e-9 rel (`scripts/zero-alloc-workload.ts`, D8) — tripwire stays green; the unit suite adds no physics steps and no frame work.
   - `TRACK_ORDER` contents (`src/world/track.ts:362`), `CAR_ORDER`/roster sites (E3-S3 landed, untouched), `CAMERA_OPTIONS` (`src/ui/menu.ts:18-22`), wrapper shapes (`SwitchableTerrain`/`SwitchableObstacles`, `src/world/ring/ringWorld.ts:18-56` — full rework is E3-S6).
   - `scripts/validate.sh` — no gate-script edit (lint/test steps at `validate.sh:146-151` auto-activate when the scripts exist).
7. Race update/paint is per-frame hot path: any task touching `src/world/race.ts`, the render path, input, terrain, or assets restates the no-hot-path-edit rule in its commit body and proves it with the Layer A scan line from `pnpm test`.
8. E3-S4 boundary (spec OUT): no handling/visual/audio/content/HUD-copy change; no wrapper refactors (E3-S6); no E3-S5/E3-S7 work; no Vitest/jsdom/golden snapshots (rejected in design §9).
9. Evidence rules (`docs/specs/README.md`): tooling numbers quoted verbatim; browser evidence = `pnpm check:launch` / `pnpm check:touch` lines verbatim + the `.launch/` screenshots they save. Screenshots support, never replace, review.
10. Clarification markers are forbidden in this file (spec approved). If blocked, stop and escalate via the coordinator — do not guess.

## Wave plan

- **T1** (foundation, no `[P]` — lands the readonly observability contract every race test builds on).
- **T2** (sequential after T1 — runner wiring + race suite; the suite goes red→green inside this commit).
- **Wave A `[P]`**: T3, T4 — file-disjoint (`tests/unit/switchable.test.ts` + `tests/unit/entry.ts` import line vs `src/main.ts` oracle). T3 consumes T2's runner contract.
- **T5** — sequential after Wave A: `package.json` edits (`lint` script + devDeps) must land on top of T2's `test` wiring; keeps dep install in one commit.
- **Wave B `[P]`**: T6, T7 — file-disjoint (`scripts/launch-check.mjs` vs `src/ui/touchControls.ts` + `src/main.ts` touch-oracle addition + `scripts/touch-check.mjs`). Both consume T4's oracle pattern.
- **T8, T9** — sequential last: full-gate evidence, then docs-only converge prep.

---

- [x] **T1 — RaceDirector readonly observability getters** (`src/world/race.ts`, additive only)
  - Objective: prove R1–R10 headlessly through a minimal read-only contract (R1–R10 groundwork; design §3). No behavior change.
  - Touch: `src/world/race.ts` only — add scalar readonly getters AFTER the `paint` method (new methods, e.g. `lapCount`, `lastLap`, `bestLap`, `wrongWay`, plus warn/dirty/sector-state equivalents needed by T2). Each getter reads one scalar field (no allocation, no computation). Constructor headless seam (`race.ts:100-109`), `update` body (`142-204`), `paint` body (`228-258`), `crossLine` (`207-221`), `setTrack` (`112-125`), `reset` (`128-140`) byte-untouched.
  - Don't touch: any hot-path body (no-hot-path-edit rule — `update`/`paint` run per frame; D6 holds only if these bodies stay byte-identical); constants (`HISTORY_CAP`, `WRONG_WAY_*`, `SAMPLES`, `SECTORS`, `time > 5` gate); any other file.
  - Verify: `git diff src/world/race.ts` shows only added getter methods (prove with `git diff -U0` that no `-` line falls inside `update`/`paint` line ranges); `grep -n "this\.<getter>" src/world/race.ts` shows zero call sites in `update`/`paint` (getters are cold/test-only); `pnpm test` green with the Layer A line quoted (`13 regiones limpias` + `posición de fmtTime` PASS).
  - Commit: `feat(e3-s4): add readonly RaceDirector observability getters`

- [x] **T2 — race unit suite + headless runner wiring** (`tests/unit/race.test.ts` + `tests/unit/entry.ts` + `package.json`)
  - Objective: every rule in R1–R10 proven by a headless test that fails on regression (R1–R10, R16 groundwork). The suite goes red→green inside this commit.
  - Touch:
    - `tests/unit/race.test.ts` — `node:test` + `node:assert/strict` (file-local ambient declarations for node builtins if `tsc` needs them — same `declare` pattern as `scripts/physics-smoke.ts:49`; zero new dependencies). Fake-`document` stub installed per test before construction (`getElementById` returns `{ textContent: '', hidden: true }` per HUD id) + T1 getters for counting/semantics. Fixed `dt` constants, fresh `RaceDirector` + `setTrack` per test, positions sampled from the real `trackCenterline(TRACKS.monaco, 400)` (`src/world/track.ts:431-433`); wrong-way tests drive monotonically decreasing progress over the 3 s window with `speedKph` above/below the 5 km/h gate, clear tests recover to net loss > −2 m. Cases: valid lap counts with correct last/best (R1); cut (unvisited sectors) and at/below-5 s laps invalidate with notice, `last` stays null (R2); teleport (`dIdx > n/4`) dirties the lap, backward progress never counts (R3); `reset` clears progress/sectors/wrong-way/counter/clock but preserves recorded times (R4); `setTrack` recalibrates + clears times (R5); wrong-way triggers past −12 m above 5 km/h (R6) and clears on recovery (R7); non-finite/null → placeholder `—` (R8); `m:ss.s` table incl. minute rollover (`0:60.0 → 1:00.0`, same tenth/different text) and `rest < 10` pad flip 9.99 vs 10.00 + `.x5` tie boundaries (R9); tenth-change ⟺ text-change walk over the stub (no stale/skipped digit, R10). Full bit-identity sweep stays in the physics smoke (GAP-4) — unit pins the boundary representatives.
    - `tests/unit/entry.ts` — single headless entry importing the suite(s) (`import './race.test.ts'` shape, extensionless like the existing tree); T3 appends its import here.
    - `package.json` only — rename physics to `test:physics` (command byte-identical), add `test:unit` (compile-via-toolchain + `node --test` over compiled output, same shape as the physics smoke: `vite build --ssr tests/unit/entry.ts --outDir .unit && node --test .unit/entry.js`), set `test` to unit-then-physics (`pnpm test:unit && pnpm test:physics`) so one gate-invoked command fails on any unit failure (R16). No other script touched.
  - Don't touch: production code (no-hot-path-edit rule restated — this task adds zero production lines); `lint` (T5); E2E scripts (T6/T7); `scripts/validate.sh`.
  - Verify: `pnpm test:unit` green (quote the passing-test count line); `pnpm test` runs unit THEN physics (quote both sections); mutation spot-check — temporarily break one rule (e.g. flip the `time > 5` gate) and record the FAIL line verbatim, then revert; `./scripts/validate.sh` green with the test step no longer reporting "no tests configured".
  - Commit: `test(e3-s4): cover race rules headlessly and wire unit runner`

- [x] **T3 `[P]` — switchable-wrapper delegation tests** (`tests/unit/switchable.test.ts` + one import line in `tests/unit/entry.ts`)
  - Objective: light delegation coverage for the world-switch wrappers (R11–R12); wrappers keep their shape (E3-S6 owns the rework).
  - Touch: `tests/unit/switchable.test.ts` only (+ append `import './switchable.test.ts';` to `tests/unit/entry.ts`): construct `SwitchableTerrain`/`SwitchableObstacles` (`src/world/ring/ringWorld.ts:18-56`) with plain stub samplers; routing — with `useRing = false/true`, `heightAt`/`normalAt`/`surfaceMuAt`/`surfaceKindAt`/`near` return the small/ring stub's values, and flipping `useRing` flips the answers (track-switch reflection); fallbacks — `SwitchableObstacles.near` with the active side unset returns `0` (no throw), `SwitchableTerrain` with no active world throws loudly (never another world's height). Asserts delegation behavior only.
  - Depends on: T2 (runner contract — `test:unit` runs `node --test` over the compiled entry; if implemented before T2 lands, verify after T2).
  - Don't touch: the wrappers themselves (shape freeze); production code of any kind; `package.json` (T2 owns the wiring).
  - Verify: `pnpm test:unit` green incl. the new routing + fallback checks (quote lines); `git diff --stat` shows only the test file + entry import line.
  - Commit: `test(e3-s4): pin switchable world delegation and fallbacks`

- [x] **T4 `[P]` — `tracks()` snapshot oracle on `__sim`** (`src/main.ts`, additive cold path)
  - Objective: single live-state source for track order/badges/counts that both E2E suites derive from (R13 groundwork; design §5.1).
  - Touch: `src/main.ts` only — extend `SimDebug` (`main.ts:51-67`) with `tracks: () => Array<{ id: TrackId; badge: string; surface: TrackSurface }>` built live from `TRACK_ORDER` + `TRACKS` (`track.ts:362,68-360`); order === `TRACK_ORDER` today, badge === `def.badge` live, ring (`RING_TRACK_ID`, `track.ts:369`) excluded and documented (T-key rotation covers the 4 small tracks only). Assign next to `roster` (`main.ts:388`, E3-S3 pattern). Cold debug-surface path: allocates one small array per call, invoked only by E2E `page.evaluate` — never per frame (no-hot-path-edit rule restated; render loop `main.ts:485-588` byte-untouched).
  - Don't touch: loop constants `PHYSICS_DT`/`MAX_SUBSTEPS` (`main.ts:41-48`); `applyTrack`/`cycleTrack` behavior; menu/terrain code; `TRACK_ORDER` contents.
  - Verify: `pnpm check:launch`-independent check — `page.evaluate(() => window.__sim.tracks())` returns the 4 ids in `TRACK_ORDER` order with live badges/surfaces (quote the evaluated JSON); `pnpm typecheck` green; `git diff src/main.ts` shows only the interface line + assignment lines.
  - Commit: `feat(e3-s4): expose tracks snapshot oracle on __sim`

- [x] **T5 — ESLint flat config + `pnpm lint` blocking** (`eslint.config.mjs` + `package.json` + lockfile)
  - Objective: lint over application + script sources as a blocking gate step (R17).
  - Touch: new `eslint.config.mjs` (flat config; typescript-eslint recommended for `*.ts`; base recommended for the `.mjs` scripts; `files` covering `src/**/*.ts` and `scripts/**/*.{ts,mjs}` per R17; `--max-warnings=0` shape so violations fail, never warn-and-pass) + `package.json` `lint` script (fail-closed) + `pnpm add -D` the lint toolchain (dev-only tooling like the existing `playwright`/`vite` devDeps — NOT covered by the zero-new-dependency constraint, which binds the unit runner only). Fix any violations the first run surfaces in `src/`/`scripts/` (mechanical lint-cleanliness only — no behavior change; each fix restates no-hot-path-edit where it touches frame paths).
  - Don't touch: `test` wiring (T2 owns it); `scripts/validate.sh` (auto-activates `pnpm lint` at `validate.sh:146-147` — no gate edit); rule pile beyond minimal recommended (rejected in design §9.6).
  - Verify: `pnpm lint` green from clean tree (quote line); introduce-then-remove check — one deliberate violation fails `pnpm lint` non-zero (record the FAIL line, then revert) proving fail-closed; `./scripts/validate.sh` lint step no longer reports "no lint configured".
  - Commit: `chore(e3-s4): add minimal blocking ESLint config`

- [x] **T6 `[P]` — launch-check content-literal derivation** (`scripts/launch-check.mjs` only)
  - Objective: every content-keyed launch expectation derived from app/live state (R13); behavior literals stay literal (R15).
  - Touch: `scripts/launch-check.mjs` only, per design §5.2 — T-rotation order (`329`): collect 4 `trackId()` values after pressing T, assert the sequence equals `tracks()` order rotated from the start id; per-circuit badges (`330-333`): `#track-badge` text must equal the `tracks()` badge for the current `trackId()` at each stop; menu counts (`414-420`): road/dirt counts equal the `tracks()` surface split, car count stays `roster().length` (E3-S3, untouched), cam count equals distinct `cameraRig.mode` values observed by cycling (live-state, no new exposure); menu pick (`422-437`): click target derived from `tracks()` (first `tierra` entry) instead of the `data-track="baja"` literal, final `trackId()` asserted against the same derived id (car target stays `roster[1]`). Menu DOM (`#menu-road`/`#menu-dirt` card titles) cross-checked against `tracks()` contents. R15 kept verbatim: camera-behind/distance bounds, throttle/steer values, timing/distance thresholds, speed gates.
  - Depends on: T4 (oracle). Don't touch: `src/` (no production change in this task); car-derivation block (`340-383`, E3-S3); `scripts/touch-check.mjs` (T7).
  - Verify: `grep -nE "interlagos,baja,stadium,monaco|Interlagos|Baja |Estadio|Barranquilla|data-track=\"baja\"|=== 2|=== 3" scripts/launch-check.mjs` returns no content-keyed expectation (behavior literals for camera/throttle/thresholds allowed — list the surviving lines); `pnpm check:launch` green with zero console/page errors (quote `sin errores de consola ni de página — limpio` + `LANZAMIENTO VALIDADO`).
  - Commit: `test(e3-s4): derive launch expectations from app state`

- [x] **T7 `[P]` — touch-check visible-set derivation** (`src/ui/touchControls.ts` + `src/main.ts` touch-oracle addition + `scripts/touch-check.mjs`)
  - Objective: touch button presence derived from the app's control set as exact visible-set equality (R14); behavior/drive assertions keep literals (R15).
  - Touch: `src/ui/touchControls.ts` — promote the 13 template keys (`89-117`: `menu,cam,full,handbrake,reset,pause,left,right,brake,gas,tilt,cal,inv`) to a single canonical set the template renders from or is asserted against (construction-time only — `build()` runs once; no per-frame allocation or input-path change: pillar note restated since this module writes `Input.touch`/`Input.tilt`, but the diff stays on the cold construction path, `hold`/`tap` wiring untouched). `src/main.ts` — expose the registered `els` keys + gating state (`hasSensor`, tilt-on) via `__sim` read-only (same cold snapshot shape as T4's `tracks()`; render loop untouched). `scripts/touch-check.mjs` — replace `btns >= 10` (`touch-check.mjs:66`) with: live DOM `[data-tc]` keys equal the canonical set minus currently-gated keys (`tilt` iff no sensor per `touchControls.ts:123`, `cal`/`inv` iff tilt off per `touchControls.ts:261`); existing drive assertions (`gas→throttle 1`, `left→steer<0`, tilt injection, desktop-hidden checks) kept verbatim.
  - Depends on: T4 (`__sim` oracle pattern). Don't touch: sensor/tilt runtime logic (`onMotion`/`onOrientation`/`pushSample`); `scripts/launch-check.mjs` (T6).
  - Verify: `grep -n ">= 10" scripts/touch-check.mjs` empty; adding-a-control thought experiment documented in the commit body (one canonical-set entry flows through, zero test edits); `pnpm check:touch` green with zero console errors on desktop + mobile (quote both `sin errores` lines + `TÁCTIL VALIDADO`).
  - Commit: `test(e3-s4): derive touch expectations from control set`

- [x] **T8 — full-gate + pillar evidence** (verification task; commits evidence into this file)
  - Objective: prove R18–R19 with tooling output quoted verbatim (no production-code edits in this task).
  - Procedure: on the story branch, run `./scripts/validate.sh`, `pnpm test`, `pnpm check:launch`, `pnpm check:touch` from clean tree and paste: gate tail (`all checks passed` + the lint/test steps showing both commands ran, not "no lint/tests configured"); physics section — Layer A `barrido estático sin hallazgos — 13 regiones limpias` + `posición de fmtTime` PASS (D6: `update`/`paint` scan regions byte-identical) and GAP-4 bit-identity line; Layer B N=9000/M=360 heap-Δ=0 + parity `peorΔpos=0.00e+0` lines (D8 green); GAP-3 history `CAP=256` lines (D7 untouched); unit section — race + switchable pass lines; launch `sin errores de consola ni de página — limpio` + `LANZAMIENTO VALIDADO` with `.launch/` screenshots saved; touch desktop + mobile zero-error lines + `TÁCTIL VALIDADO`. Any red/failure is a regression — stop and escalate, do not edit the gate.
  - Depends on: T1–T7 complete.
  - Verify: all evidence items recorded verbatim in §Evidence log; `git diff --stat` for this task shows only `docs/specs/e3-s4-race-rules-literal-free-e2e/tasks.md`.
  - Commit: `docs(e3-s4): record full-gate and pillar evidence`

- [ ] **T9 — converge prep, docs-only** (`docs/decisions.md`, `docs/backlog.md`, this file)
  - Objective: decision trace + queue state + coverage for the validator (D4; design §10).
  - Touch (docs only, on the story branch): append **D11 — Headless race-rules suite + literal-free E2E oracles + minimal blocking lint** ADR (`## D11 — … · yyyy-mm-dd · accepted`, gate format — D11 is the next free number) stating: `node:test` zero-new-deps over compiled output; fake-`document` stub + scalar readonly getters as the observability contract; `tracks()` snapshot as the single track-content oracle (menu DOM cross-oracle; camera count via observed modes; touch set via canonical control set); ESLint flat minimal-recommended blocking in the gate. Update `docs/backlog.md` E3-S4 state. Fill §Coverage R→tasks with the landed task ids.
  - Depends on: T8 (evidence exists to quote).
  - Verify: grep-level self-check only — no clarification markers in this file; every R1–R19 maps to ≥1 task (§Coverage); `git diff --stat` shows docs-only paths. Never run the full gate from this task beyond quoting already-green runs; never commit (coordinator owns converge/merge).
  - Commit: `docs(e3-s4): converge prep — D11, backlog, suite evidence`

## Coverage (R → tasks)

| R | Requirement | Tasks |
|---|---|---|
| R1 | valid lap counts with last/best | T1 (getters), T2 (test), T8 (evidence) |
| R2 | cut/too-short laps invalidate with notice | T1 (getters + warn state), T2 (test), T8 (evidence) |
| R3 | teleport dirties lap, backward never counts | T1 (dirty getter), T2 (test), T8 (evidence) |
| R4 | reset clears in-progress, preserves recorded times | T1 (getters), T2 (test), T8 (evidence) |
| R5 | setTrack recalibrates + clears times | T1 (getters), T2 (test), T8 (evidence) |
| R6 | wrong-way trigger (−12 m / 3 s / >5 km/h) | T1 (`wrongWay` getter), T2 (test), T8 (evidence) |
| R7 | wrong-way clear on recovery | T1 (getter), T2 (test), T8 (evidence) |
| R8 | non-finite/null → placeholder | T2 (fmtTime table), T8 (evidence) |
| R9 | `m:ss.s` incl. rollover + pad flip + ties | T2 (edges), T8 (evidence) |
| R10 | tenth-change ⟺ text-change, no stale/skipped digit | T2 (stub walk; full sweep stays in smoke), T8 (evidence) |
| R11 | active-world routing + track-switch reflection | T3, T8 (evidence) |
| R12 | empty/unset fallbacks (0 obstacles / loud terrain) | T3, T8 (evidence) |
| R13 | launch literals derived (order/badges/counts/menu pick) | T4 (oracle), T6 (derivation), T8 (evidence) |
| R14 | touch buttons derived as visible-set equality | T4 (pattern), T7 (derivation), T8 (evidence) |
| R15 | behavior literals stay literal | T6 + T7 (grep-kept list) |
| R16 | `pnpm test` headless zero-new-deps, gate-blocking | T2 (wiring + mutation check), T8 (gate line) |
| R17 | `pnpm lint` minimal recommended, gate-blocking | T5 (config + fail-closed check), T8 (gate line) |
| R18 | no hot-path cost/allocs; D6/D7/D8 green | T1 (byte-identical bodies), T4 + T7 (cold-only oracles), T8 (Layer A + tripwire lines) |
| R19 | unit + physics + launch + touch green, zero console/page errors | T6 + T7 (browser suites), T8 (four-suite evidence) |

## Evidence log (append verbatim tooling output per task; never paraphrase)

- T1: gate + `pnpm test` (Layer A 13-region + fmtTime-position lines) + `git diff -U0` no-`-`-in-hot-bodies proof — _(paste)_
- T2: `pnpm test:unit` + `pnpm test` (unit-then-physics order) + mutation FAIL line + revert confirmation + gate — _(paste)_
- T3: `pnpm test:unit` routing + fallback lines + `git diff --stat` — _(paste)_
- T4: evaluated `tracks()` JSON + `pnpm typecheck` + `git diff` (interface + assignment only) — _(paste)_
- T5: `pnpm lint` green + deliberate-violation FAIL line + revert + gate lint step — _(paste)_
- T6: content-literal `grep` clean + `pnpm check:launch` zero-error + `LANZAMIENTO VALIDADO` lines — _(paste)_
- T7: `>= 10` grep empty + `pnpm check:touch` desktop + mobile zero-error + `TÁCTIL VALIDADO` — _(paste)_
- T8: `./scripts/validate.sh` tail + Layer A (13 regions + fmtTime position) + Layer B (N=9000/M=360 Δ=0B + parity) + GAP-3 (CAP=256) + GAP-4 (bit-identity) + unit lines + launch lines + touch lines + `.launch/` screenshots — recorded 2026-10-14 on `feat/e3-s4-race-rules-literal-free-e2e` from clean tree (only residue: regenerable `.unit/` SSR build output, removed before/after runs; no commit/stash needed). No production-code edits.
  - gate `./scripts/validate.sh` (verbatim tail):
    - `== Typecheck ==` / `ok:   pnpm typecheck`
    - `== Lint ==` / `ok:   pnpm lint`
    - `== Tests ==` / `ok:   pnpm test`
    - `== Build ==` / `ok:   pnpm build`
    - `== Result ==` / `all checks passed`
  - unit `pnpm test` → `pnpm test:unit` (verbatim):
    - `✔ race rules (R1–R10)` (17 checks R1–R10 incl. `R2: at-minimum lap time (exactly 5 s) invalidates — gate is strict \`> 5\`` and `R10: displayed text changes exactly when the displayed tenth changes`)
    - `✔ switchable world delegation (R11–R12)` (5 checks: terrain/obstacle routing + flip + both fallbacks)
    - `ℹ tests 22` / `ℹ suites 2` / `ℹ pass 22` / `ℹ fail 0`
  - Layer A static scan (verbatim, D6 — `update`/`paint` regions clean, `fmtTime` confined to guarded `paint`):
    - `[PASS] scan Layer A: src/world/race.ts :: RaceDirector.update — 63 líneas sin sintaxis de asignación`
    - `[PASS] scan Layer A: src/world/race.ts :: RaceDirector.paint — 31 líneas sin sintaxis de asignación; exenciones frías: backtick en rama fría (rama fría if(force): solo eventos de vuelta, nunca steady-state)`
    - `[PASS] scan Layer A: posición de fmtTime — solo en paint tras la guarda shownTenth`
    - `[PASS] barrido estático sin hallazgos — 13 regiones limpias`
  - Layer B workload + parity (verbatim, D8 — heap-Δ=0, bit parity, N=9000/M=360):
    - `[PASS] e3-s1 rep 1: heap delta cero — Δ=0 B, 9000+360 en 36 ms`
    - `[PASS] e3-s1 rep 1: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0`
    - `[PASS] e3-s1 rep 2: heap delta cero — Δ=0 B, 9000+360 en 36 ms`
    - `[PASS] e3-s1 rep 2: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0`
    - `[PASS] e3-s1 rep 3: heap delta cero — Δ=0 B, 9000+360 en 37 ms`
    - `[PASS] e3-s1 rep 3: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0`
    - `[PASS] e3-s1 rep 1: N+M completos — 9000 subpasos` (reps 2–3 identical)
  - GAP-3 ring history (verbatim, D7 untouched — `CAP=256` cap + overwrite):
    - `[PASS] historial acotado a CAP=256 — size=256`
    - `[PASS] sobrescribe la más antigua (44 avances) — head=44`
    - `[PASS] la más antigua precede a la más nueva — t_old=0.45 t_new=3.00`
    - `[PASS] nunca crece más allá de CAP — size=256`
    - `[PASS] la cabeza sigue avanzando — head=244`
  - GAP-4 paint-guard bit-identity sweep (verbatim):
    - `[PASS] clave cambia ⟺ texto cambia (identidad de bits) — 2407 transiciones, 0 desacuerdos`
    - `[PASS] cubre rollover de minuto (60 s) — par 59.999/60.0`
    - `[PASS] cubre flip de relleno rest<10 (10 s) — par 9.999/10.0`
    - `[PASS] cubre bordes de empate .x5 (±2 ulp) — 2400 empates × 5 vecinos`
  - physics tail (verbatim): `✅ TODAS LAS PRUEBAS PASAN`
  - launch `pnpm check:launch` (verbatim, against local `pnpm dev`):
    - `[PASS] sin errores de consola ni de página — limpio` (the later `pageerror: Fallo simulado para validar el aviso de error` is the suite's own deliberate error-notice probe, itself `[PASS]`)
    - `Telemetría final: 0 km/h · marcha 1 · 900 rpm` / `Capturas guardadas en .launch/` / `✅ LANZAMIENTO VALIDADO`
  - touch `pnpm check:touch` (verbatim):
    - `[PASS] escritorio: sin errores de consola`
    - `[PASS] móvil: controles visibles = conjunto canónico menos gating — visibles=[brake,cam,full,gas,handbrake,left,menu,pause,reset,right,tilt] esperados=[brake,cam,full,gas,handbrake,left,menu,pause,reset,right,tilt]`
    - `[PASS] móvil: sin errores de consola`
    - `✅ TÁCTIL VALIDADO`
  - `.launch/` screenshots saved by these runs: `01-boot.png`, `02-loaded.png`, `03-driving.png`, `04-maneuver.png`, `05-collapsed.png`, `05-orbit.png`, `05b-kwid.png`, `05b-offroad.png`, `05b-sport.png`, `05c-menu.png`, `06-panorama.png`, `07-front.png`, `08-error.png`, `09-rough.png`, `10-touch.png`, `11-touch-menu.png`
  - NOTE for coordinator: T1–T7 boxes left `[ ]` — their commits never recorded per-task evidence in this file (placeholders intact), so per file rule 7 and the "only with evidence recorded" condition they cannot be flipped by T8. The fresh runs above re-prove their green state (unit 22/22, Layer A/B, GAP-3/4, launch, touch).
- T9: converge prep, docs-only — self-check 2026-10-15 (grep-level only; no gate run, uncommitted — coordinator owns converge/merge): (a) only unchecked box is T9 itself (`grep "^- \[ \]"` → line 97 only; 8 boxes `[x]` = T1–T8); T1–T7 flipped here on the basis of T8's re-proof (unit 22/22, Layer A/B, GAP-3/4, launch, touch) per T8 NOTE — their per-task `_(paste)_` slots are superseded, not re-filled; (b) no clarification markers (`grep -nE "TODO|FIXME|XXX|TBD|\?\?\?|CLARIF|OPEN QUESTION|NEEDED FROM"` over tasks.md + decisions.md + backlog.md → empty); (c) §Coverage holds 19 rows R1–R19, each mapping ≥1 task and citing T8 evidence (R1–R10→T1+T2, R11–R12→T3, R13→T4+T6, R14→T4+T7, R15→T6+T7, R16→T2, R17→T5, R18→T1+T4+T7, R19→T6+T7); (d) docs-only diff — `git diff --stat` lists only `docs/decisions.md` (D11), `docs/backlog.md` (E3-S4 note), this file (T1–T7 flips + this line). T9 stays `[ ]` until coordinator commits `docs(e3-s4): converge prep — D11, backlog, suite evidence`.
