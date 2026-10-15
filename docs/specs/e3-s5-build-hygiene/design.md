# E3-S5 — Build hygiene: payload and boot · design

- Story: E3-S5 · Build hygiene: payload and boot (HIGH)
- Spec: `docs/specs/e3-s5-build-hygiene/spec.md` (approved; 15 EARS R1–R15, no open markers)
- Status: draft (awaiting stakeholder approval)
- Source of truth: `docs/spec.md` (§4 In: live tuning/telemetry/audio; §5 FR-07 failure visibility; §6 RNF-02 performance, RNF-04 correctness)
- Related ADRs: D4, D6, D11; proposes **D12** (next free number — `docs/decisions.md` holds D1–D11)
- Style reference: `docs/specs/e3-s4-race-rules-literal-free-e2e/design.md`

## 0. Evidence re-verification (spec §7, re-checked in-tree)

All spec §7 pointers confirmed current; drift notes inline:

| Site | Pointer | Verified |
|---|---|---|
| `vite.config.ts` | `sourcemap: true` 9–12, unconditional for all builds | exact |
| `public/assets/cars/` | playable `.glb` next to `.blend`/`.blend1` authoring sources (`kwid*`, `sport*` pairs) | exact; no runtime code fetches `.blend` (only comments + `scripts/kwid_wheels_export.py:34` `SRC`) |
| `src/audio/gameAudio.ts` | `load` 144–174 fetches+decodes all 22 layers in one `Promise.all`; `setCar` 181–190 gain-only switch; `ENGINE_LOOPS` 46–50; `ALL_LOOPS`/`ALL_ONESHOTS` 52–61; `setLoop` miss-guard 420–430 (no-op on unknown layer) | exact |
| `public/sfx/` | 22 uncompressed `.wav` (~3.4 MB total; loops 192–384 KB each) + `manifest.json`/`manifest.js` (written by `scripts/gen-sounds.mjs:928-931`, read only by `scripts/sfx-audition.html:27` + `scripts/sfx-analyze.mjs:409` — never by the game) | exact |
| `src/render/carMesh.ts` | `REGISTRY` 34–45, `CarVisual.create` 225–250 walks `shellChain` with `fetch` on every call, no retention | exact |
| `src/render/sportBody.ts` | per-car URLs 14–20; every loader `fetch`es unconditionally per call | exact |
| `src/vehicle/cars.ts` | `shellChain` per car: sport 187–190 (2 steps), offroad 247 (`[]` procedural-only), kwid 309–314 (4 steps); `engineLoop` 192 (null = silent EV), 249, 316; `CAR_ORDER` 320 | exact |
| `src/world/scenery.ts` | `buildScenery` 157–176 loads the full nature set up front | exact — stays (spec OUT) |
| `src/main.ts` | boot 98–619; loader calls 104/124/134/143/156/197/203/231/447; `void audio.load()` fire-and-forget 245–246; `applyCar` 336–360 re-`create`s the visual on every switch (`carGen` 335 race guard); `window.__sim` 388–406; first-frame `loader.finish()` 600–603 | exact |
| `index.html` | loader markup 1055–1070 (`loader-fill/status/error`); 12 s safety-net 1149–1165 | exact |
| `src/ui/loader.ts` | `setProgress`/`finish`/`fail` 30–54; `finish` sets status `'Listo'` | exact — §5 changes the final status |
| `scripts/launch-check.mjs` | boot advance/disappearance 59–86; console/page-error + `requestfailed` gates 31–46, 545–548; failure probe 550–564; V-cycle shell assertions 346–398 | exact |
| `package.json` | scripts 7–17 (`test` = unit + physics; `lint` blocking) | exact — no new scripts required except the encode helper (§3) |
| `scripts/validate.sh` | auto-activates typecheck/lint/test/build 138–156 | exact — no gate-script change needed |

## 1. Architecture overview

Four additive pieces; zero product change (same cars, tracks, layers, mix, Spanish copy):

- **Build payload (§2)** — `vite.config.ts` becomes mode-conditional (`sourcemap` off in production, on otherwise); authoring `.blend`/`.blend1` relocate out of `public/` (Vite copies `public/` verbatim — there is no exclude hook, so relocation is the mechanism) with the single script reference updated. Acceptance is a `dist/` checklist, not a budget.
- **Compressed two-phase audio (§3)** — each of the 22 layers encoded to `.opus` (primary: gapless loops, best ratio) + `.mp3` (fallback for browsers without Opus decode); `GameAudio.load()` splits into `loadEssential()` (active car's engine loop only, awaited pre-first-frame) and `loadDeferred()` (everything else, scheduled strictly post-first-frame, never throwing). No `manifest.json` shape change: phase derives from `CARS[id].engineLoop` (D10 data).
- **Shell retention (§4)** — `CarVisual.create` gains a per-car promise cache; boot preloads only the active car; `applyCar` reuses the cached visual (repeat switches re-fetch nothing, concurrent switches share one flight).
- **Staged loader (§5)** — `BootStage = 'world' | 'car' | 'engine-audio' | 'deferred-audio'` with Spanish labels; boot reports each stage; `finish()` leaves the deferred label visible during the fade while driving is already live; a cold `__sim.audio` snapshot gives E2E the ordering oracle (E3-S4 `tracks()` precedent).

Untouched: `PHYSICS_DT`/`MAX_SUBSTEPS` (`src/main.ts:41-49`), `Terrain.heightAt` contract, road/track build order (all road sets up front — E3-S6 territory), `MIX` gains, `update()` per-frame path, scenery full load.

## 2. Build payload (R1–R3)

```ts
// vite.config.ts
export default defineConfig(({ mode }) => ({
  // ...server unchanged
  build: { target: 'es2022', sourcemap: mode !== 'production' },
}));
```

- R2/R3: `pnpm build` (production mode) emits zero `.map` files; dev/preview keep sourcemaps. Conditional-at-config beats delete-after-build (single source, nothing to forget).
- R1: move `public/assets/cars/*.blend*` → `modeling/cars/` (new dir, never served). Only reference to update: `scripts/kwid_wheels_export.py:34` (`SRC = ROOT / "modeling" / "cars" / "kwid.blb"`…`kwid.blend`); implementer greps `\.blend` repo-wide to confirm zero remaining runtime/script references. `.glb` files stay where they are (servable game files).
- `.wav` masters stay in `public/sfx/` (audition page + gen pipeline read them there; they are never fetched at runtime after §3 — presence is not travel, and relocating them buys nothing while breaking `scripts/sfx-audition.html:27`). Runtime fetch allowlist is compressed-only (§3), enforced by validator grep + launch `requestfailed` gate.
- Evidence (tasks-level, no new gate step): validator lists `dist/` asserting zero `*.blend*` and zero `*.map` after `pnpm build`; `validate.sh` already builds (§0), so the artifacts exist on every run.

## 3. Audio: codec + two-phase ordering (R4–R7)

### 3.1 Codec decision: Opus primary + MP3 fallback, checked in

- Every layer maps 1:1 by basename (`engine_offroad_loop.wav` → `.opus` + `.mp3`); same layer names, same `MIX` gains, same loop/oneshot semantics — only the transfer encoding changes.
- **Opus** (ffmpeg `libopus`, ~64 kbps stereo loops / ~48 kbps one-shots): ~5–10× smaller than the current WAVs and, critically, gapless — MP3's ~2112-sample encoder padding clicks on seamless loops. Served first via `fetch(`${SFX_DIR}/${name}.opus`)`.
- **MP3 fallback** (`libmp3lame`, ~128 kbps): if the `.opus` fetch or `decodeAudioData` throws (browser without Opus decode), retry the same basename as `.mp3`. Both are compressed, so either path satisfies R4; the MP3 loop seam is fallback-only degradation, never the common case.
- **Tooling**: new `scripts/encode-sfx.mjs` (ffmpeg wrapper, deterministic flags, skips up-to-date outputs) + `pnpm sfx:encode` script; the 44 compressed files are checked in like the WAVs (same precedent as `gen-sounds.mjs` output). ffmpeg is a dev-machine prerequisite only — CI/Vercel never encode (files are static inputs to `vite build`).

### 3.2 Load split (data contract)

```ts
// GameAudio — replaces load() (sole caller: src/main.ts:246)
loadEssential(carId: CarId): Promise<void>  // active car's engineLoop only (null → resolves immediately: silent EV)
loadDeferred(): Promise<void>               // every other layer; never throws (catches per-layer, silent degrade)
private fetchDecode(name): Promise<AudioBuffer | null>  // opus → mp3 fallback; null on any failure
private startLoop(name): void               // extracted from load() 160–172: create gain+source from buffers entry
ensureEngineLoop(carId: CarId): Promise<void> // lazy: fetch+decode+start if !buffers.has(loop)
```

- Phase derivation, no manifest change: `loadEssential` resolves `[CARS[carId].engineLoop ?? []]`; `loadDeferred` loads `ALL_LOOPS + ALL_ONESHOTS` minus already-loaded. `manifest.json` stays descriptive metadata (gains/credits for tooling).
- Boot wiring (`src/main.ts` ~245): `await audio.loadEssential(carId)` under the new `'engine-audio'` stage (pre-first-frame, R5); `loadDeferred()` scheduled from the first-frame branch via `requestAnimationFrame(() => void audio.loadDeferred())` — the fetch starts strictly after frame 1 is rendered (R6). Deferred failure path: per-layer catch, no `loader.fail`, no console output (R7; the launch error gates stay silent).
- `setCar` becomes: sync gain switch (unchanged 181–190) + `void this.ensureEngineLoop(id)` — switching to a car whose engine loop never loaded fetches it once, then it lives in the existing `buffers` map (per-layer retention is inherent; R10-analogue for audio). `update()` needs no edit: `setLoop` already no-ops on missing layers, so not-yet-deferred layers are simply silent (same as today's failure path).
- 22-layer map (all names preserved): phase-1 = the active car's single `engineLoop` (`engine_offroad_loop` or `engine_kwid_loop`; sport contributes none); phase-2 = the other engine loop + `roll_*` (3) + `tire_squeal`/`brake_squeal`/`wheelspin` + `scrape` + `wind` + 12 one-shots.

## 4. Car shells: preload + promise cache (R8–R10)

```ts
// CarVisual — carMesh.ts:225 create()
private static shells = new Map<CarId, Promise<CarVisual>>();
static create(carId: CarId): Promise<CarVisual> {
  let flight = this.shells.get(carId);
  if (!flight) { flight = buildVisual(carId); this.shells.set(carId, flight); }
  return flight;
}
// buildVisual = today's create() body (shellChain walk, first success wins, procedural fallback)
```

- R8: boot `await CarVisual.create(carId)` (`src/main.ts:223`) is unchanged in shape — now it also seeds the cache, so the active car is shelled at first frame with zero extra work.
- R9: boot creates only the active car; no prefetch is added anywhere (offroad's empty chain resolves procedurally, still cached).
- R10: `applyCar` keeps its structure (`vehicle.setCar`, `audio.setCar`, preset, `scene.remove/add`, `spawnOnTrack`, `carGen` race guard 335–349) but the awaited `create()` returns the retained instance — same object re-added to the scene, zero fetches. The promise (not the instance) is cached so two rapid V-presses share one flight; the `carGen` guard still arbitrates mount order.
- Memory: 3 decoded shells retained for the session (~2 MB GLB on the wire); eviction is explicitly out of scope (roster is fixed at 3 by D10).
- E2E oracle (cold, E3-S4 precedent): switching away and back yields identical `carVisual` object identity plus zero new `.glb` entries in `performance.getEntriesByType('resource')` — tasks-level assertions, no production seam beyond the existing `__sim.carVisual`.

## 5. Staged loader (R11–R12, R15)

```ts
// src/ui/loader.ts
export type BootStage = 'world' | 'car' | 'engine-audio' | 'deferred-audio';
const STAGE_LABEL: Record<BootStage, string> = {
  'world': 'Generando mundo…',
  'car': 'Construyendo coche…',
  'engine-audio': 'Cargando sonido del motor…',
  'deferred-audio': 'Cargando audio ambiente…',
};
setStage(stage: BootStage): void  // sets status text (+ records last stage)
```

- Boot wiring keeps current shape and fractions (spec OUT: no boot-phase rework): existing `setProgress` calls gain a `setStage` alongside — world block (0.06–0.48), car block (0.64 + cached `create`), engine-audio block (`await loadEssential`, ~0.82–0.94), then `frame()` → first frame → `finish()` → deferred scheduled (§3.2).
- R12 without lying about ordering (R6): `finish()` no longer overwrites the status with `'Listo'`; boot calls `setStage('deferred-audio')` immediately before `finish()` in the first-frame branch, so the fading screen shows the deferred stage while input/simulation are already live (the screen has `pointer-events: none` once `.done`, fade is 0.5 s). Final `#loader-status` text therefore proves R11 in E2E even though the screen is gone.
- R15/FR-07: the essential path stays inside boot's `try` → `loader.fail` (unchanged `src/main.ts:615-618`, `loader.ts:45-54`); only the deferred scheduling is fire-and-forget. `installErrorReporter` untouched. The 12 s safety net (`index.html:1149-1165`) is orthogonal and stays.
- Cold oracle for ordering (additive, never per frame — E3-S4 `tracks()` precedent):
```ts
// on window.__sim
audio: () => ({ engineReady: boolean; deferredStarted: boolean; deferredDone: boolean; firstFrameAt: number });
```
  `firstFrameAt` stamped at `finish()`; each deferred buffer records `loadedAt`; E2E asserts every deferred `loadedAt > firstFrameAt` (R6) and `engineReady === true` before `firstFrameAt` (R5).

## 6. Verification touchpoints (for tasks/validator)

- `dist/` checklist: zero `*.blend*`, zero `*.map` (prod) — shell listing over the `validate.sh` build output.
- Fetch allowlist: validator greps runtime `fetch(` for `.wav` (expect none outside scripts/tooling) and asserts all 44 compressed files exist in `dist/sfx/`.
- Launch (`scripts/launch-check.mjs`, additive assertions only): final `#loader-status` === deferred label; `#loading.done` still required; `__sim.audio` ordering assertions (R5/R6); car switch-back `carVisual` identity + no new `.glb` resources (R10); zero console/page errors incl. `requestfailed` (all deferred files must exist — no 404 class of failure).
- Unit/physics suites: untouched code paths; Layer A scan regions unchanged (no hot-path edits — see §7).

## 7. Performance — RNF-02 (mandatory pillar section)

Constraint (per `docs/spec.md` §6 + `AGENTS.md` hard rules, ADRs D6/D8): fixed step `1/300 s`; physics in `src/vehicle/` three-free; zero per-step allocations in `Vehicle.step`; no new per-frame cost.

- **Boot gets lighter (ordering, not thresholds — stakeholder-bound).** Pre-first-frame wire weight drops from ~3.4 MB WAV + full parallel decode to one Opus engine loop at most (sport: zero audio bytes — silent EV). The other 21 layers move strictly post-frame (R6). Smaller pre-frame fetch set + no `decodeAudioData` on the critical path = faster, jank-free first frame.
- **Decode off the first-frame path.** `decodeAudioData` for deferred layers runs on later tasks after `loader.finish()`; engine decode is awaited but bounded (one small Opus file). No `AudioContext` work is added to any frame callback.
- **No hot-path edits.** `GameAudio.update`, `setLoop`, `Vehicle.step`, `CarMesh.update`/`updateArm`, `renderPosition` bodies are byte-untouched; the Layer A scan regions stay identical (D6). New code is cold-only: `fetchDecode`/`loadEssential`/`loadDeferred`/`ensureEngineLoop` (boot/switch tasks), the `shells` map lookup in `create()` (switch task), `setStage` (DOM text write per stage, never per frame).
- **Shell reuse reduces switch jank.** Repeat switches skip fetch + GLTF parse + shader recompile entirely (same instance re-mounted); first-visit cost is unchanged by construction.
- **D7/D8 frozen.** No history, substep, or acceptance-param changes; N = 9000 / M = 360 tripwire and parity fixture are unaffected (no physics/frame work added).

## 8. Correctness — RNF-04 (mandatory pillar section)

Constraint (per `docs/spec.md` §6): deterministic simulation, all suites green, clean console.

- **Four suites green:** unit + headless physics (`pnpm test`) — no physics/audio-hot-path edits, deterministic by construction; launch + touch (`pnpm check:launch`, `pnpm check:touch`) — boot keeps its shape, loader assertions extended additively (§6), error gates untouched and must stay silent.
- **Zero console/page errors:** every new fetch is guarded — `fetchDecode` catches per layer (no `console.*`, no rethrow); missing compressed files would surface via the launch `requestfailed`/404 path, which is why §6 asserts their presence in `dist/`. `decodeAudioData` fallback (opus → mp3 → null) never rejects outward.
- **No masking:** deferred silence is the pre-existing, spec-sanctioned degradation (`gameAudio.ts:155-157` today); essential-phase failures still throw into boot's `try` → visible `loader.fail` (R15). The `__sim.audio` oracle exposes ordering state so E2E proves R5/R6 rather than trusting them.
- **Gate evidence:** `./scripts/validate.sh` green (typecheck + lint + tests + build auto-activate; no gate-script edit) plus launch/touch lines verbatim per `docs/specs/README.md`.

## 9. Alternatives considered

1. **MP3-only vs Opus + MP3 fallback** — rejected. MP3-only is simpler (one file per layer, universal decode) but its encoder padding breaks gapless looping — the core of the 10-loop soundscape. Opus-first keeps loops seamless; MP3 exists solely as the no-Opus-decode fallback. Both compressed → R4 holds on either path.
2. **Moving `.wav` masters out of `public/` vs keeping them** — rejected. They are the audition tool (`sfx-audition.html:27`) and gen-pipeline reference; nothing fetches them at runtime after §3, so relocation buys zero wire benefit while breaking tooling. (Contrast `.blend`: those ship as dead weight next to playable assets with no tooling reading them from `public/` — hence relocation.)
3. **Vite `public/` exclude plugin vs relocating `.blend`** — rejected. Vite copies `public/` verbatim with no filter hook; a copy-time plugin is custom build machinery for what a directory move solves permanently.
4. **`sourcemap: 'hidden'` vs mode-conditional `false`** — rejected. Hidden maps still emit `.map` files into `dist/` (violates R2's "zero sourcemap files"); conditional `false` emits none in production while dev keeps full maps (R3).
5. **Prefetch-all shells at boot vs lazy + cache** — rejected per R9: fetching non-active cars up front is exactly the weight this story removes. Promise cache gives re-fetch-free switches without pre-frame cost.
6. **Caching parsed GLTF vs caching `CarVisual` instances** — rejected. Rebuilding the visual per switch re-runs attach/contour work and shader compiles; instance reuse is strictly cheaper and the scene graph supports remove/re-add natively.
7. **Awaiting deferred audio before `finish()` vs fire-and-forget** — rejected per R6/R12 and the binding constraint: blocking driving on ambience contradicts the story's core guarantee.
8. **Byte/time budgets vs hygiene checklist** — rejected by the stakeholder (spec §2 OUT, §5): lightness is proven by ordering guarantees (R4–R6, R9) + the artifact checklist, not thresholds. No timing/size assertion appears anywhere in this design.
9. **Changing `manifest.json` shape (adding `phase`) vs deriving from `CARS.engineLoop`** — rejected. Engine-ness depends on the active car (D10 data already in the bundle); a manifest field would duplicate that truth and need sync discipline. Manifest stays tooling metadata.

## 10. ADR links

- **D4** (SDD) — this design + spec/tasks artifacts under `docs/specs/e3-s5-build-hygiene/`.
- **D6** (hot-path allocation discipline) — §7: no edits inside `update`/`paint`/`step` scan regions; all new machinery is cold (boot/switch tasks).
- **D11** (four-suite gate) — §8: unit + physics + launch + touch stay green; launch assertions extended additively; no gate-script change.
- **Proposed D12 — Compressed-first two-phase audio + per-car shell retention + staged loader + prod artifact exclusion** (append to `docs/decisions.md` at converge; D12 is the next free number): Opus primary + MP3 fallback checked in per layer (same names/mix, `encode-sfx.mjs` tooling); `loadEssential` (active engine loop, pre-frame) vs `loadDeferred` (rest, strictly post-frame, never throwing, lazy `ensureEngineLoop` on switch); `CarVisual.create` promise cache (active preloaded, rest lazy, repeat switches re-fetch-free); `BootStage` Spanish loader (finish leaves deferred label, driving never blocked); `vite.config.ts` mode-conditional sourcemaps + `.blend` relocation to `modeling/` (dist checklist: zero `*.blend*`, zero `*.map`). Rationale in §9; pillar handling in §§7–8.
