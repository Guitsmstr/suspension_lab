# E3-S5 — Build hygiene: payload and boot · tasks

- Story: E3-S5 · Build hygiene: payload and boot (HIGH)
- Spec: `docs/specs/e3-s5-build-hygiene/spec.md` (approved; 15 EARS R1–R15, no open markers)
- Design: `docs/specs/e3-s5-build-hygiene/design.md` (approved; §§0–10)
- Branch: `feat/e3-s5-build-hygiene` (one task = one conventional commit on this branch)
- Status: all `[ ]` — flip to `[x]` only with the task's evidence recorded in §Evidence log

## Global rules (every task)

1. One task = one conventional commit (mapping in each task's `Commit` line). Never combine tasks in a commit, never commit half a task. Commit message references story + task (e.g. `feat(e3-s5): ... T4` — put the task id in the body if the title gets long).
2. Every task implicitly ends with `./scripts/validate.sh` green; fix the code before moving on. Quote the gate output verbatim in §Evidence log — never paraphrase or re-derive numbers.
3. `pnpm` exclusively (`pnpm sfx:encode`, `pnpm test`, `pnpm check:launch`, `pnpm check:touch`, `pnpm build`). Strict TypeScript. English code/commits/docs; loader labels stay Spanish (T6/T7/T8 assert the exact Spanish strings from design §5).
4. Physics stays three-free: `src/vehicle/` imports only `three`'s `Vector3`/`Quaternion`. Fixed step `1/300 s` (`PHYSICS_DT`, `src/main.ts:41-49`) untouched.
5. No-hot-path-edit rule (R13/RNF-02): `GameAudio.update` (`src/audio/gameAudio.ts:267-417`) and `GameAudio.setLoop` (`gameAudio.ts:420-430`), `Vehicle.step`, `CarVisual.update`/`updateArm` (`src/render/carMesh.ts:1038-1091`), `RaceDirector.update`/`paint` bodies stay **byte-identical** — verified by `git diff -U0` in every task touching those files. Layer A scan regions unchanged; D6/D7/D8 frozen (N = 9000 / M = 360 tripwire, `HISTORY_CAP = 256`, parity fixture unaffected).
6. Every task touching audio, shells, or the loader restates the cold-only rule in its commit body: new code runs on boot/switch/E2E tasks only (`fetchDecode`/`loadEssential`/`loadDeferred`/`ensureEngineLoop`, `shells` map lookup in `create()`, `setStage` DOM write per stage never per frame); decode never runs on the frame path.
7. Freezes — byte-untouched, verified by `git diff` in the touching task:
    - `MIX` gains (`gameAudio.ts:64-73`), `ALL_LOOPS`/`ALL_ONESHOTS` contents, layer names (22 basenames preserved 1:1 into `.opus`/`.mp3`).
    - `manifest.json` shape (tooling metadata only; phase derives from `CARS[id].engineLoop`, never from a manifest field).
    - `.wav` masters stay in `public/sfx/` (audition page + gen pipeline read them there; presence is not travel). `.glb` files stay in `public/assets/cars/`.
    - Boot shape: all road sets still built up front, scenery full load, 12 s safety net (`index.html:1149-1165`), `loader.fail`/`installErrorReporter` paths, `carGen` race guard (`src/main.ts:335-349`).
    - `scripts/validate.sh` — no gate-script edit (typecheck/lint/test/build auto-activate; dist artifacts exist on every run).
8. E3-S5 boundary (spec OUT): no E3-S6 boot-shape rework (no lazy road grids, no god-file split); no audio redesign or new sounds (same layers, mix, behavior); no visual/content/HUD-copy change; no byte/time budgets — lightness is proven by ordering guarantees + the dist checklist, never by thresholds. No timing/size assertion appears in code or E2E.
9. ffmpeg is a dev-machine prerequisite (encode tasks only; CI/Vercel never encode — the 44 files are checked-in static inputs). The encode task MUST start with `which ffmpeg`; if absent, stop and report — never commit broken/empty audio, never commit placeholders.
10. Evidence rules (`docs/specs/README.md`): tooling numbers quoted verbatim; browser evidence = `pnpm check:launch` / `pnpm check:touch` lines verbatim + the `.launch/` screenshots they save. Screenshots support, never replace, review.
11. Clarification markers are forbidden in this file (spec approved). If blocked, stop and escalate via the coordinator — do not guess.

## Wave plan

- **Wave A `[P]`**: T1, T2 — file-disjoint (`vite.config.ts` + blend moves + export-script path vs `scripts/encode-sfx.mjs` + `package.json` `sfx:encode` line).
- **T3** — sequential after T2 (needs the encoder; commits its 44 outputs).
- **Wave B `[P]`**: T4, T5, T6 — file-disjoint (`src/audio/gameAudio.ts` vs `src/render/carMesh.ts` vs `src/ui/loader.ts`).
- **T7** — sequential after Wave B: sole `src/main.ts` writer (wires all three pieces + `__sim.audio` oracle; removes legacy `load()`).
- **T8** — sequential after T7: `scripts/launch-check.mjs` additive assertions need the live oracle + staged loader.
- **T9, T10** — sequential verification, docs-evidence only (no production edits; each commits its evidence block into this file).
- **T11** — sequential last: docs-only converge prep (D12, backlog, coverage). Never commit (coordinator owns converge/merge).

---

- [x] **T1 `[P]` — build payload: mode-conditional sourcemaps + `.blend` relocation** (`vite.config.ts`, `modeling/cars/`, `scripts/kwid_wheels_export.py`)
  - Objective: production output free of authoring sources and sourcemaps; dev keeps maps (R1–R3; design §2).
  - Touch:
    - `vite.config.ts` — `defineConfig(({ mode }) => ...)` with `sourcemap: mode !== 'production'` (server block unchanged).
    - `git mv public/assets/cars/*.blend*` → new `modeling/cars/` (never served; the 4 `.glb` files stay put).
    - `scripts/kwid_wheels_export.py:34` — `SRC = ROOT / "modeling" / "cars" / "kwid.blend"` (+ module docstring path note).
    - Repo-wide `grep -rn '\.blend'` disposition: the only shipped reference is the updated `SRC`; every remaining hit must be non-shipped scratch (`.tripo-work2/`) or comments — none in `src/`, shipped `scripts/`, or `index.html`. Record the hit list in §Evidence log.
  - Don't touch: `.glb` locations; `public/sfx/`; any hot-path file; `scripts/validate.sh`.
  - Verify: `pnpm build`; `find dist -name '*.blend*'` empty; `find dist -name '*.map'` empty; `./scripts/validate.sh` green.
  - Commit: `build(e3-s5): exclude authoring sources and prod sourcemaps T1`

- [x] **T2 `[P]` — deterministic sfx encode tooling** (`scripts/encode-sfx.mjs` + `package.json`)
  - Objective: reproducible Opus-primary + MP3-fallback encoder for all 22 layers (R4 groundwork; design §3.1).
  - Touch:
    - New `scripts/encode-sfx.mjs` — ffmpeg wrapper: per basename `X.wav` → `X.opus` (`libopus`, ~64 kbps stereo loops / ~48 kbps one-shots) + `X.mp3` (`libmp3lame`, ~128 kbps); deterministic flags; skips up-to-date outputs; fails loudly on missing input; never writes empty output (encode to temp, rename on success).
    - `package.json` only — add `sfx:encode` script (no other script touched).
    - Prerequisite gate (mandatory first step): `which ffmpeg` — if absent, STOP, report to the coordinator, do not commit placeholders or empty audio (global rule 9).
  - Don't touch: `public/sfx/` contents (T3 produces them); runtime code; `scripts/validate.sh`.
  - Verify: `which ffmpeg` path quoted; second run is a no-op (up-to-date skip); `./scripts/validate.sh` green (runtime still on `.wav` — gate unaffected, no red).
  - Commit: `chore(e3-s5): add deterministic sfx encode tooling T2`

- [x] **T3 — 44 checked-in compressed encodings** (`public/sfx/*.opus`, `public/sfx/*.mp3`)
  - Objective: every layer travels compressed from here on (R4; design §3.1). Same basenames, same semantics — only transfer encoding changes.
  - Touch: run `pnpm sfx:encode`; commit the 22 `.opus` + 22 `.mp3` outputs in `public/sfx/` (checked in like the WAVs, same precedent as `gen-sounds.mjs` output). `.wav` masters untouched.
  - Depends on: T2 (encoder). If T2 stopped on missing ffmpeg, this task blocks too — escalate, never synthesize audio by hand.
  - Don't touch: any code (pure asset commit); `manifest.json`.
  - Verify: `ls public/sfx/*.opus | wc -l` = 22, `*.mp3` = 22; zero-byte scan empty (`find public/sfx -size 0`); `ffprobe` duration spot-check (2 loops + 2 one-shots match their `.wav` within codec padding — quote lines); `./scripts/validate.sh` green.
  - Commit: `chore(e3-s5): check in Opus+MP3 encodings for all sfx layers T3`

- [x] **T4 `[P]` — GameAudio two-phase API, additive** (`src/audio/gameAudio.ts` only)
  - Objective: essential-first / deferred-after split as callable API without changing boot behavior yet (R4–R7 groundwork; design §3.2).
  - Touch: `src/audio/gameAudio.ts` only —
    - `private fetchDecode(name): Promise<AudioBuffer | null>` — `.opus` fetch+decode, fallback same-basename `.mp3`, `null` on any failure; never throws, no `console.*`.
    - `private startLoop(name)` — extracted verbatim from `load()` lines 160–172 (create gain+source from `buffers` entry).
    - `loadEssential(carId): Promise<void>` — resolves `[CARS[carId].engineLoop ?? []]` via `fetchDecode`+`startLoop`; `null` (silent EV) resolves immediately; essential failure throws outward (FR-07 stays live, R15).
    - `loadDeferred(): Promise<void>` — `ALL_LOOPS + ALL_ONESHOTS` minus already-loaded, per-layer catch, records `loadedAt` per layer; never throws, never touches `loader`.
    - `ensureEngineLoop(carId): Promise<void>` — fetch+decode+start if `!buffers.has(loop)`.
    - `setCar` — unchanged gain switch (181–190) + appended `void this.ensureEngineLoop(id)`.
    - Legacy `load()` kept byte-intact (sole caller `main.ts:246` untouched in this task).
  - Cold-only rule restated in commit body (global rule 6). `update` (267–417) and `setLoop` (420–430) byte-identical — prove with `git diff -U0` (no `-` line inside those ranges).
  - Don't touch: `main.ts`; `MIX`; layer-name lists; `manifest.json`.
  - Verify: `git diff -U0 src/audio/gameAudio.ts` shows additions only outside `update`/`setLoop`; `pnpm typecheck` green; `./scripts/validate.sh` green.
  - Commit: `feat(e3-s5): split GameAudio into essential/deferred loaders T4`

- [x] **T5 `[P]` — per-car shell promise cache** (`src/render/carMesh.ts` only)
  - Objective: active car preloaded, rest lazy, repeat switches re-fetch-free (R8–R10 groundwork; design §4).
  - Touch: `src/render/carMesh.ts` only — `private static shells = new Map<CarId, Promise<CarVisual>>()`; `create()` becomes cache lookup (`shells.get` → return; else `buildVisual(carId)` flight stored before await); today's walk body extracted verbatim into `private static buildVisual` (shellChain order, first success wins, procedural fallback). No prefetch anywhere (offroad's `[]` still resolves procedurally, cached).
  - Cold-only rule restated in commit body: `create()` runs on boot/switch tasks only; `update`/`updateArm` byte-identical — prove with `git diff -U0` (no `-` line inside 1038–1091).
  - Don't touch: `sportBody.ts` loaders (fetch unconditionally per call — now called at most once per car); scene-graph attach logic; `main.ts` (T7 wires it).
  - Verify: `git diff -U0` byte-identical proof for `update`/`updateArm`; `./scripts/validate.sh` green (boot path unchanged in shape — `await CarVisual.create(carId)` seeds the cache).
  - Commit: `feat(e3-s5): retain per-car shells in a promise cache T5`

- [x] **T6 `[P]` — staged Spanish loader** (`src/ui/loader.ts` only)
  - Objective: boot stages visible in Spanish; `finish()` leaves the deferred label (R11–R12 groundwork; design §5).
  - Touch: `src/ui/loader.ts` only — `export type BootStage = 'world' | 'car' | 'engine-audio' | 'deferred-audio'`; `STAGE_LABEL` exactly: `Generando mundo…`, `Construyendo coche…`, `Cargando sonido del motor…`, `Cargando audio ambiente…`; `setStage(stage)` sets status text + records last stage; `finish()` keeps progress-1 + `.done` but no longer overwrites status with `'Listo'`.
  - Cold-only rule restated in commit body: one DOM text write per stage, never per frame. UI-Spanish rule (global rule 3).
  - Don't touch: `fail()`/`installErrorReporter` (R15/FR-07 untouched); `main.ts` (T7 adds the `setStage` calls); `index.html` markup.
  - Verify: `pnpm typecheck` green; `pnpm check:launch` still green (disappearance assertion unchanged — quote the line); `./scripts/validate.sh` green.
  - Commit: `feat(e3-s5): add staged Spanish loader with deferred label T6`

- [x] **T7 — staged boot wiring + `__sim.audio` oracle** (`src/main.ts`, legacy `load()` removal in `src/audio/gameAudio.ts`)
  - Objective: engine audio pre-frame, deferred strictly post-frame, driving never blocked; cold ordering oracle for E2E (R5–R12 wiring, R15 preserved; design §§3.2/4/5).
  - Touch:
    - `src/main.ts` boot — existing `setProgress` calls gain `setStage` alongside (world block 0.06–0.48, car block 0.64 with cached `create`, engine-audio block ~0.82–0.94 for `await audio.loadEssential(carId)` inside the existing `try` → `loader.fail` stays the essential-failure path); first-frame branch: `setStage('deferred-audio')` immediately before `finish()`, then `requestAnimationFrame(() => void audio.loadDeferred())` (fetch starts strictly after frame 1 renders; fire-and-forget — no `loader.fail`, no console).
    - `applyCar` keeps its structure (`vehicle.setCar`, `audio.setCar`, preset, remove/add, `spawnOnTrack`, `carGen` guard byte-untouched) — cache reuse + `ensureEngineLoop` arrive via T4/T5 with zero structural change.
    - `window.__sim.audio` cold oracle (E3-S4 `tracks()` precedent — allocates per call, E2E-only, never per frame): `() => ({ engineReady, deferredStarted, deferredDone, firstFrameAt, deferredLoadedAt })`; `firstFrameAt` stamped at `finish()`; each deferred buffer's `loadedAt` recorded on decode.
    - `src/audio/gameAudio.ts` — delete legacy `load()` (sole caller migrated); `grep -n '\.load(' src/main.ts src/audio/gameAudio.ts` shows only `loadEssential`/`loadDeferred` hits.
  - Don't touch: road/track build order (E3-S6 territory); `PHYSICS_DT`/`MAX_SUBSTEPS`; render-loop body; road-block fractions beyond adding `setStage`; `scripts/validate.sh`; budgets (none exist).
  - Cold-only + FR-07 note restated in commit body (global rule 6; essential in `try`, deferred fire-and-forget).
  - Verify: `grep -n 'setStage\|loadEssential\|loadDeferred' src/main.ts` quoted; `pnpm check:launch` green (loading still disappears; full label/ordering assertions land in T8); `./scripts/validate.sh` green.
  - Commit: `feat(e3-s5): wire staged boot with essential-first audio T7`

- [x] **T8 — launch-check additive ordering/retention assertions** (`scripts/launch-check.mjs` only)
  - Objective: E2E proves R5/R6 ordering, R10 retention, R11 final label — additively (design §6).
  - Touch: `scripts/launch-check.mjs` only, additive `check(...)` lines (no existing assertion weakened):
    - Final `#loader-status` === `'Cargando audio ambiente…'` with `#loading.done` still required (R11; disappearance check untouched).
    - `__sim.audio()` ordering: `engineReady === true` with `firstFrameAt > 0` (R5); `deferredStarted === true` and every `deferredLoadedAt` value `> firstFrameAt` (R6).
    - V-cycle switch-back: after a full roster cycle, switching away and back yields identical `carVisual` object identity plus zero new `.glb` entries in `performance.getEntriesByType('resource')` (R10).
    - R9 spot: at first frame, no non-active car model URL (from `sportBody.ts` URL set) appears in resource entries.
    - All under the existing zero console/page-error + `requestfailed` gates (all 44 files must exist — no 404 class of failure); the failure-visibility probe (§7) kept verbatim (R15).
    - No timing/size thresholds anywhere (spec OUT — lightness is ordering + checklist).
  - Depends on: T7 (oracle + staged loader live). Don't touch: `src/`; touch-check script.
  - Verify: `pnpm check:launch` green with the new PASS lines quoted verbatim (`sin errores de consola ni de página — limpio` + `LANZAMIENTO VALIDADO`) + `.launch/` screenshots saved; `./scripts/validate.sh` green.
  - Commit: `test(e3-s5): assert staged boot ordering and shell retention T8`

- [x] **T9 — dist + fetch-allowlist verification** (verification task; commits evidence into this file)
  - Objective: prove R1–R4 with build artifacts, not memory (design §6; no new gate step).
  - Procedure (no production-code edits in this task): from clean tree on the story branch, `pnpm build`, then record verbatim — `find dist -name '*.blend*'` (expect empty, R1); `find dist -name '*.map'` (expect empty, R2); dev-mode maps intact by config code (`sourcemap: mode !== 'production'`, R3 — cite the `vite.config.ts` line, no second build required); `ls dist/sfx/` shows all 44 compressed files (22 `.opus` + 22 `.mp3`, R4); runtime `fetch(` grep for `.wav` — expect zero hits in `src/` (tooling/`scripts/` + comments only, R4 allowlist).
  - Depends on: T1–T8 complete.
  - Verify: all evidence items recorded verbatim in §Evidence log; `git diff --stat` for this task shows only this tasks file.
  - Commit: `docs(e3-s5): record dist and fetch-allowlist evidence T9`

- [x] **T10 — full-gate + pillar evidence** (verification task; commits evidence into this file)
  - Objective: prove R13–R15 with tooling output quoted verbatim (no production-code edits in this task).
  - Procedure: on the story branch, run `./scripts/validate.sh`, `pnpm test`, `pnpm check:launch`, `pnpm check:touch` from clean tree and paste: gate tail (`all checks passed` + typecheck/lint/test/build steps ran); physics section — Layer A clean line + GAP-4 bit-identity line (D6: `update`/`setLoop`/`updateArm`/`paint` regions byte-identical — cite the T4/T5/T7 `git diff -U0` proofs); Layer B N=9000/M=360 heap-Δ=0 + parity lines (D8 green); GAP-3 `CAP=256` lines (D7 untouched); unit lines; launch zero-error + `LANZAMIENTO VALIDADO` with `.launch/` screenshots saved; touch desktop + mobile zero-error + `TÁCTIL VALIDADO`; failure-probe PASS (R15/FR-07: essential failures still visible, deferred never blocking). Any red/failure is a regression — stop and escalate, do not edit the gate.
  - Depends on: T1–T9 complete.
  - Verify: all evidence items recorded verbatim in §Evidence log; `git diff --stat` for this task shows only this tasks file.
  - Commit: `docs(e3-s5): record full-gate and pillar evidence T10`

- [ ] **T11 — converge prep, docs-only** (`docs/decisions.md`, `docs/backlog.md`, this file)
  - Objective: decision trace + queue state + coverage for the validator (D4; design §10).
  - Touch (docs only, on the story branch): verify D12 is still the next free number (`grep -c '^## D[0-9]'`), then append **D12 — Compressed-first two-phase audio + per-car shell retention + staged loader + prod artifact exclusion** ADR (`## D12 — … · yyyy-mm-dd · accepted`, gate format) stating: Opus primary + MP3 fallback checked in per layer (same names/mix, `encode-sfx.mjs` tooling); `loadEssential` (active engine loop, pre-frame) vs `loadDeferred` (rest, strictly post-frame, never throwing, lazy `ensureEngineLoop` on switch); `CarVisual.create` promise cache (active preloaded, rest lazy, repeat switches re-fetch-free); `BootStage` Spanish loader (finish leaves deferred label, driving never blocked); `vite.config.ts` mode-conditional sourcemaps + `.blend` relocation to `modeling/` (dist checklist: zero `*.blend*`, zero `*.map`). Update `docs/backlog.md` E3-S5 state. Fill §Coverage R→tasks with the landed task ids.
  - Depends on: T10 (evidence exists to quote).
  - Verify: grep-level self-check only — no clarification markers in this file; every R1–R15 maps to ≥1 task (§Coverage); `git diff --stat` shows docs-only paths. Never run the full gate from this task beyond quoting already-green runs; never commit (coordinator owns converge/merge).
  - Commit: `docs(e3-s5): converge prep — D12, backlog, suite evidence T11`

## Coverage (R → tasks)

| R | Requirement | Tasks |
|---|---|---|
| R1 | zero authoring sources in prod output | T1 (relocation), T9 (dist checklist) |
| R2 | zero sourcemaps in prod | T1 (mode-conditional), T9 (dist checklist) |
| R3 | dev keeps sourcemaps | T1 (conditional), T9 (config citation) |
| R4 | every layer travels compressed | T2 (tooling), T3 (44 files), T4 (`fetchDecode` opus→mp3), T9 (allowlist + dist) |
| R5 | engine layers before any deferred layer | T4 (`loadEssential`), T7 (pre-frame await), T8 (oracle assertion), T10 (evidence) |
| R6 | deferred strictly post-first-frame | T7 (rAF schedule), T8 (`loadedAt > firstFrameAt`), T10 (evidence) |
| R7 | deferred never blocking/essential, silent degrade | T4 (never throws), T7 (fire-and-forget), T8 (error gates green), T10 (evidence) |
| R8 | active car shelled at first frame | T5 (cache seeding), T7 (boot `create` unchanged), T8 (first-frame shell), T10 (evidence) |
| R9 | non-active models unfetched at boot | T5 (no prefetch), T8 (resource-entries spot), T10 (evidence) |
| R10 | switch-back re-fetch-free | T5 (promise cache), T7 (`applyCar` reuse), T8 (identity + no-new-`.glb`), T10 (evidence) |
| R11 | staged loader, Spanish labels | T6 (stages), T7 (`setStage` wiring), T8 (final-label assertion), T10 (evidence) |
| R12 | loader clears without deferred | T7 (`finish` before deferred), T8 (disappearance + label), T10 (evidence) |
| R13 | no new per-frame cost | T4 + T5 + T6 (byte-identical proofs, cold-only bodies), T10 (Layer A + tripwire lines) |
| R14 | four suites green, zero console/page errors | T8 (launch/touch assertions), T10 (four-suite evidence) |
| R15 | fatal boot errors still visible (FR-07) | T7 (essential in `try` → `fail`), T8 (failure probe kept), T10 (probe line) |

## Evidence log (append verbatim tooling output per task; never paraphrase)

- T1: `git mv` stat + `pnpm build` + `find dist -name '*.blend*'` + `find dist -name '*.map'` + `\.blend` grep disposition + gate — landed `b29e2aa build(e3-s5): exclude authoring sources and prod sourcemaps T1` (evidence in commit; box flipped by T9)
- T2: `which ffmpeg` + skip-no-op second run + gate — landed `f4794af chore(e3-s5): add deterministic sfx encode tooling T2` (evidence in commit; box flipped by T9)
- T3: 22/22 counts + zero-byte scan + `ffprobe` spot lines + gate — landed `cf40911 chore(e3-s5): check in Opus+MP3 encodings for all sfx layers T3` (evidence in commit; box flipped by T9)
- T4: `git diff -U0` no-`-`-in-`update`/`setLoop` proof + `pnpm typecheck` + gate — landed `cd56292 feat(e3-s5): split GameAudio into essential/deferred loaders T4` (evidence in commit; box flipped by T9)
- T5: `git diff -U0` no-`-`-in-`update`/`updateArm` proof + gate — landed `8d0380d feat(e3-s5): retain per-car shells in a promise cache T5` (evidence in commit; box flipped by T9)
- T6: `pnpm typecheck` + `pnpm check:launch` disappearance line + gate — landed `3942309 feat(e3-s5): add staged Spanish loader with deferred label T6` (evidence in commit; box flipped by T9)
- T7: `setStage`/`loadEssential`/`loadDeferred` grep + legacy-`load()`-gone grep + `pnpm check:launch` + gate — landed `48377e0 feat(e3-s5): wire staged boot with essential-first audio T7` (evidence in commit; box flipped by T9)
- T8: new PASS lines + `pnpm check:launch` zero-error + `LANZAMIENTO VALIDADO` lines + `.launch/` screenshots — landed `dff2711 test(e3-s5): assert staged boot ordering and shell retention T8` (evidence in commit run; box flipped by T9)
- T9: `pnpm build` + dist `find`/`ls` lines + `.wav`-fetch grep + `git diff --stat` (this file only) — recorded 2026-10-15 on `feat/e3-s5-build-hygiene` from clean tree (`git status --short` empty; regenerable `.unit/` SSR output removed, `dist/` gitignored). No production-code edits.
  - `pnpm build` verbatim tail: `vite v8.3.2 building client environment for production...` / `✓ 44 modules transformed.` / `dist/index.html                   19.31 kB │ gzip:   5.24 kB` / `dist/assets/index-Chai7Mkz.js  1,064.30 kB │ gzip: 312.46 kB` / `✓ built in 189ms` (exit 0)
  - R1 `find dist -name '*.blend*'` → empty, exit 0
  - R2 `find dist -name '*.map'` → empty, exit 0
  - R3 `vite.config.ts:11`: `sourcemap: mode !== 'production',` — dev maps intact by config, no second build
  - R4 `ls dist/sfx/`: 22 `.opus` + 22 `.mp3` (`wc -l` → 22 each); co-present `.wav` masters + `manifest.json`/`manifest.js`/`ATTRIBUTION.md` are `public/` passthrough, unfetched at runtime
  - R4 allowlist: `grep -rn 'fetch(' src/ | grep -i '\.wav'` → zero hits, exit 1; `grep -rn '\.wav' src/` → zero hits, exit 1; `.wav` refs only in `scripts/` tooling: `fetch-candidates.mjs`, `gen-sounds.mjs`, `sfx-analyze.mjs`, `encode-sfx.mjs`, `fetch-sfx.mjs`; runtime loader tries `['opus', 'mp3']` (`src/audio/gameAudio.ts:162`)
  - `git diff --stat`: only `docs/specs/e3-s5-build-hygiene/tasks.md` (1 file changed)
- T10: full gate + R13–R15 pillar evidence — recorded 2026-10-15 on `feat/e3-s5-build-hygiene` from clean tree (`git status --short` empty before and after; regenerable `.unit/`/`.smoke/`/`dist/` removed, never staged). No production-code edits. Dev server `pnpm dev` started for browser suites, killed after (SIGTERM exit 143), `curl 127.0.0.1:5173` → `port free`.
  - Gate `./scripts/validate.sh` (exit 0) verbatim tail:
    - `ok:   11 ADRs well-formed` / `ok:   all internal links resolve` / `ok:   no unresolved markers in tasks` / `ok:   pnpm typecheck` / `ok:   pnpm lint` / `ok:   pnpm test` / `ok:   pnpm build` / `all checks passed`
  - Unit (`pnpm test:unit`, definitive run `/tmp/t10-pnpm-test.log`): `ℹ tests 22` / `ℹ pass 22` / `ℹ fail 0`
  - Layer A (R13, D6): `  [PASS] scan Layer A: src/render/carMesh.ts :: CarMesh.update — 38 líneas sin sintaxis de asignación` / `  [PASS] scan Layer A: src/render/carMesh.ts :: CarMesh.updateArm — 9 líneas sin sintaxis de asignación` / `  [PASS] scan Layer A: src/world/race.ts :: RaceDirector.update — 63 líneas sin sintaxis de asignación` / `  [PASS] scan Layer A: src/world/race.ts :: RaceDirector.paint — 31 líneas sin sintaxis de asignación; exenciones frías: backtick en rama fría (rama fría if(force): solo eventos de vuelta, nunca steady-state)` / `  [PASS] barrido estático sin hallazgos — 13 regiones limpias`
  - D6 byte-identity (`git diff 3338dd9..HEAD -U0`, merge-base with `main`): `src/audio/gameAudio.ts` 21 `-` lines, all inside legacy-`load()`/extracted-`startLoop` region (hunks at old lines 143–189, highest `@@ -189,0 +301 @@` pure addition; no hunk touches old lines ≥195 where `update`/`setLoop` live) — `update` (267–417) / `setLoop` (420–430) byte-identical, T4 proof holds; `src/render/carMesh.ts` single `-` line `  -  static async create(carId: CarId = 'sport'): Promise<CarVisual> {` (create-signature refactor, outside 1038–1091) — `update`/`updateArm` byte-identical, T5 proof holds; `src/world/race.ts` + `src/vehicle/vehicle.ts` absent from base..HEAD stat (untouched) — `RaceDirector.update`/`paint`, `Vehicle.step` byte-identical, T7 proof holds.
  - Layer B (R13/R14, D8): `  [PASS] e3-s1 rep 1: heap delta cero — Δ=0 B, 9000+360 en 38 ms` / `  [PASS] e3-s1 rep 1: trayectoria determinista — hash=d1ef4:bd304 marcha=0` / `  [PASS] e3-s1 rep 1: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0` / `  [PASS] e3-s1 rep 2: heap delta cero — Δ=0 B, 9000+360 en 36 ms` / `  [PASS] e3-s1 rep 2: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0` / `  [PASS] e3-s1 rep 3: heap delta cero — Δ=0 B, 9000+360 en 36 ms` / `  [PASS] e3-s1 rep 3: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0` / `  [PASS] e3-s1 rep 1/2/3: N+M completos — 9000 subpasos` (each rep) + `✅ TODAS LAS PRUEBAS PASAN`
  - GAP-3 (D7 untouched, `CAP=256`): `  [PASS] historial acotado a CAP=256 — size=256` / `  [PASS] sobrescribe la más antigua (44 avances) — head=44` / `  [PASS] la más antigua precede a la más nueva — t_old=0.45 t_new=3.00` / `  [PASS] nunca crece más allá de CAP — size=256` / `  [PASS] la cabeza sigue avanzando — head=244`
  - GAP-4 bit-identity: `▶ Guardia de pintado: identidad de bits clave↔texto (R10/R14)` / `  [PASS] clave cambia ⟺ texto cambia (identidad de bits) — 2407 transiciones, 0 desacuerdos`
  - Launch `pnpm check:launch` (exit 0) verbatim: `  [PASS] el motor está listo en el primer fotograma (R5) — motor=true primerFotograma=7659 ms` / `  [PASS] todo el ambiente se trae tras el primer fotograma (R6) — 22 capas tras t=7659 ms` / `  [PASS] al primer fotograma ningún modelo inactivo se ha traído (R9) — sport: 1 .glb de coche` / `  [PASS] volver al coche reutiliza la misma instancia (R10)` / `  [PASS] volver al coche no re-trae ningún .glb (R10) — 3 .glb en total` / `  [PASS] el cargador termina en audio ambiente (R11) — "Cargando audio ambiente…"` / `  [PASS] sin errores de consola ni de página — limpio` / failure probe (R15/FR-07, intentional simulated error after the zero-error gate): `  pageerror: Fallo simulado para validar el aviso de error` / `  [PASS] el aviso de error aparece ante un fallo — Uncaught Error: Fallo simulado para validar el aviso de error` / `  [PASS] el aviso incluye detalles técnicos — 111 caracteres` / `✅ LANZAMIENTO VALIDADO`
  - Touch `pnpm check:touch` (exit 0) verbatim: `  [PASS] escritorio: carga completa` / `  [PASS] escritorio: sin controles táctiles — tc=false body.touch=false` / `  [PASS] escritorio: sin errores de consola` / `  [PASS] móvil: carga completa` / `  [PASS] móvil: controles visibles = conjunto canónico menos gating — visibles=[brake,cam,full,gas,handbrake,left,menu,pause,reset,right,tilt] esperados=[brake,cam,full,gas,handbrake,left,menu,pause,reset,right,tilt]` / `  [PASS] móvil: sin errores de consola` / `  [PASS] móvil: GAS acelera — throttle=1` / `  [PASS] móvil: el coche avanza con GAS — 52 km/h · 18.6 m` / `  [PASS] móvil: ◀ gira a la izquierda — steer=-1.00` / `  [PASS] móvil: el tilt dirige la dirección — steer=0.60` / `✅ TÁCTIL VALIDADO`
  - Screenshots saved by the runs (`.launch/`, fresh mtimes): `-rw-r--r-- 73729 Oct 15 14:19:49 2026 .launch/01-boot.png` / `-rw-r--r-- 112424 Oct 15 14:21:37 2026 .launch/10-touch.png` (+ `02-loaded.png`, `03-driving.png`, `11-touch-menu.png`, `08-error.png` same run)
  - `git diff --stat` for this task: only `docs/specs/e3-s5-build-hygiene/tasks.md` (verified pre-commit).
- T11: converge prep, docs-only — self-check (grep-level only; no gate run, uncommitted — coordinator owns converge/merge): (a) only unchecked box is T11 itself; (b) no clarification markers; (c) §Coverage holds 15 rows R1–R15, each mapping ≥1 task; (d) docs-only diff (`docs/decisions.md` D12, `docs/backlog.md`, this file).
