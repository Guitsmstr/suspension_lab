# E3-S5 — Build hygiene: payload and boot · spec

- Story: E3-S5 · Build hygiene: payload and boot (HIGH)
- Status: draft (awaiting stakeholder approval)
- Source of truth: `docs/spec.md` (§4 In: live tuning/telemetry/audio; §5 FR-07 failure visibility; §6 RNF-02 performance, RNF-04 correctness)
- Related ADRs: D4 (SDD flow), D11 (four-suite gate: unit + physics + launch + touch)

## 1. Context and WHY

The shipped build carries weight it should never serve: authoring
sources sit next to playable assets in the deployable output,
sourcemaps are public, every sound layer is fetched and decoded in
parallel before the first frame, and each car switch can re-fetch a
chain of model files while the nature set always loads in full. The
player pays for all of it at boot — before ever touching the wheel —
while none of it changes handling, visuals, audio content, or HUD
copy.

This story makes the payload honest and the boot staged: the
deployable output contains only what the game serves, production
ships no sourcemaps, sound arrives compressed with engine-critical
layers first and the rest after the first frame, each car's decoded
shell is kept so repeat switches never re-fetch, and the loader
shows where boot stands without ever holding driving hostage on
deferred layers. Zero product change: same cars, same tracks, same
sounds, same Spanish UI.

## 2. Scope

IN (observable behavior):

- Deployable output free of authoring artifacts and production
  sourcemaps (development builds keep sourcemaps).
- Sound delivered compressed, with engine-critical layers first and
  all other layers deferred until after the first frame; driving
  never waits for deferred layers.
- Per-car decoded-shell retention: the active car ready at boot,
  other cars fetched on first switch, repeat visits re-fetch-free.
- Staged loader progress (world, car, engine audio, deferred audio)
  that never blocks driving on deferred layers.
- Checklist acceptance: artifact-free output, post-first-frame
  deferred audio, green suites.

OUT:

- E3-S6 structural work: the boot sequence keeps its current shape
  and keeps building all road sets up front — no boot-phase rework,
  no lazy per-track road grids, no god-file split.
- Audio engine redesign or new sounds: same layers, same mix, same
  behavior — only encoding and load ordering change.
- Visual or content changes: same shells, same scenery, same HUD
  copy.
- Hard byte or time budgets: rejected by the stakeholder — lightness
  is proven by ordering guarantees and the checklist, not thresholds.

Adopted stakeholder constraints (2026-10-15, binding): audio is
compressed-first with engine layers before deferred layers;
sourcemaps are absent in production; car shells are cached per car
with the active car preloaded and the rest lazy; the loader shows
staged progress and never blocks driving on deferred layers;
acceptance is the hygiene checklist with all suites green.

## 3. User stories

- US1 — Player on first load: WHEN I open the game THEN I SHALL
  reach a drivable first frame without waiting for non-essential
  sound layers, AND the loader SHALL tell me which stage boot is in.
- US2 — Driver switching cars: WHEN I switch to another car for the
  first time THEN its shell SHALL load on demand, AND WHEN I switch
  back to a car I already drove THEN it SHALL return without
  re-fetching its model files.
- US3 — Developer shipping: WHEN I build for production THEN the
  output SHALL contain only servable game files (no authoring
  sources, no sourcemaps), AND every validation suite SHALL stay
  green with zero console/page errors.

## 4. Requirements (EARS)

### 4.1 Deployable payload

- R1: WHEN the production build output is deployed THEN it SHALL
  contain zero authoring-source files: no modeling sources alongside
  the playable assets.
- R2: WHEN the production build is served THEN it SHALL expose zero
  sourcemap files.
- R3: WHEN the developer runs a development build THEN sourcemaps
  SHALL remain available for debugging.

### 4.2 Sound payload and ordering

- R4: WHEN the game fetches sound layers THEN every layer SHALL
  arrive compressed — uncompressed encodings SHALL NOT travel over
  the wire.
- R5: WHEN boot loads audio THEN the engine-critical layers for the
  active car SHALL complete before any deferred layer starts: engine
  sound is never queued behind ambience, impacts, or UI sounds.
- R6: WHEN the first frame is presented THEN all non-engine layers
  SHALL still be pending: deferred fetch and decode happen strictly
  after the first frame, never on its path.
- R7: WHEN deferred layers are still loading or any of them fails
  THEN driving SHALL proceed unaffected AND no boot-error panel
  SHALL appear: deferred audio is never essential, never blocking.

### 4.3 Car shells: preload, lazy rest, per-car retention

- R8: WHEN boot completes THEN the active car's shell SHALL already
  be loaded: the player sees the selected car on the first frame,
  with no shell swap-in afterwards.
- R9: WHEN boot completes THEN model files for non-active cars
  SHALL NOT have been fetched: they load on first switch to that
  car.
- R10: WHEN the player switches back to a previously driven car THEN
  its shell SHALL resolve from the per-car retention without
  re-fetching its model files.

### 4.4 Staged loader progress

- R11: WHEN boot advances THEN the loader SHALL report
  distinguishable stages covering the world, the car, engine audio,
  and deferred audio, with Spanish labels.
- R12: WHEN deferred layers are still pending THEN the loading
  screen SHALL clear and driving SHALL start regardless: deferred
  audio never holds the first drivable frame hostage.

### 4.5 Pillars — performance and correctness

- R13: WHEN the game boots and runs frames THEN the deferral and
  retention machinery SHALL add no new per-frame cost: boot gets
  lighter (ordering guarantees R4–R6, R9) and frame work stays flat
  (RNF-02).
- R14: WHEN the full validation runs THEN the unit suite, the
  headless physics suite, the launch suite, and the touch suite
  SHALL all stay green AND the browser suites SHALL report zero
  console/page errors (RNF-04).
- R15: WHEN boot itself fails THEN the visible error panel SHALL
  still appear with technical details per FR-07: staged progress
  never swallows a fatal boot error into a mute loader.

## 5. Acceptance

- The production output contains zero modeling sources and zero
  sourcemaps; development builds keep sourcemaps (R1–R3).
- Sound travels compressed with engine layers first; every
  non-engine layer is fetched and decoded only after the first
  frame; driving starts and continues regardless of deferred-layer
  state (R4–R7, R12).
- The active car is shelled at first frame, other cars fetch on
  first switch, and switching back re-fetches nothing (R8–R10).
- The loader shows the world/car/engine-audio/deferred-audio stages
  in Spanish and clears without waiting for deferred layers (R11–
  R12).
- No new per-frame cost; all four suites green with zero
  console/page errors; fatal boot errors stay visible (R13–R15).
- No byte or time thresholds are asserted anywhere: lightness is
  proven by the ordering guarantees and this checklist.

## 6. Open questions

None. The stakeholder interview fixed audio (compressed-first,
engine layers before deferred layers), sourcemaps (absent in
production, kept in development), car shells (per-car retention,
active preloaded, rest lazy), boot UX (staged progress, never
blocking driving on deferred layers), and acceptance (hygiene
checklist, no budgets). Pillar constraints (RNF-02 lighter boot
with flat frame cost, RNF-04 green suites) are binding with no open
markers.

## 7. Evidence pointers (re-verified in-tree at story start; input for design)

Today's behavior (line numbers current as of writing; design SHALL
re-verify):

- Production payload: `vite.config.ts` — sourcemap emission enabled
  for all builds; `public/assets/cars/` holds playable `.glb` files
  next to `.blend` / `.blend1` authoring sources that ship into
  `dist/`.
- Sound load: `src/audio/gameAudio.ts` — `load` fetches and decodes
  every loop plus every one-shot in parallel up front; `src/main.ts`
  fire-and-forgets it at boot; `public/sfx/` holds 22 uncompressed
  layers.
- Car shells: `src/render/sportBody.ts` — per-car model URLs;
  `src/render/carMesh.ts` — attach registry with ordered fallback
  chains resolved on every switch, no per-car retention.
- Nature set: `src/world/scenery.ts` — the full model set loads up
  front with per-file progress reporting.
- Boot and loader: `src/main.ts` — single boot sequence (world,
  then car, then fire-and-forget audio) building every road set up
  front; `index.html` — loader markup with progress fill, status
  line, and error panel (FR-07).
- Suite oracles: `scripts/launch-check.mjs` — loading-screen advance
  and disappearance assertions, zero console/page-error gate, and
  the failure-visibility probe.
- Prior-story style reference: `docs/specs/e3-s4-race-rules-literal-free-e2e/spec.md`.
