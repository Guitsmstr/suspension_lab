# E3-S4 — Race rules coverage + literal-free E2E · design

- Story: E3-S4 · Race rules coverage + literal-free E2E
- Spec: `docs/specs/e3-s4-race-rules-literal-free-e2e/spec.md` (approved; 19 EARS R1–R19, no open markers)
- Status: draft (awaiting stakeholder approval)
- Source of truth: `docs/spec.md` (FR-04 tracks, FR-06 race, RNF-02 performance, RNF-04 correctness)
- Related ADRs: D4, D6, D7, D8, D10; proposes **D11** (next free number — `docs/decisions.md` holds D1–D10)
- Style reference: `docs/specs/e3-s3-car-pipeline/design.md`

## 0. Evidence re-verification (spec §7, re-checked in-tree)

All spec §7 pointers confirmed current; drift notes inline:

| Site | Pointer | Verified |
|---|---|---|
| `src/world/race.ts` | `fmtTime` 27–32, `tenthKey` 54–65, `RaceDirector` 67–259, headless seam 100–109, `setTrack` 112–125, `reset` 128–140, `update` 142–204, `crossLine` 207–221, `paint` 228–258, `SAMPLES` 14, `SECTORS` 8, `WRONG_WAY_*` 17–18, `HISTORY_CAP` 24 | exact |
| `src/world/ring/ringWorld.ts` | `SwitchableTerrain` 18–44, `SwitchableObstacles` 47–56 | exact |
| `src/world/track.ts` | `TRACK_ORDER` 362, `RING_TRACK_ID` 369, badges 76/294/320/344, `trackCenterline` 431–433, `trackSpawn` 436–441 | exact |
| `src/main.ts` | `SimDebug` 51–67, assignment 375–391, `roster` 388 (E3-S3 landed) | exact; no track oracle yet — §5 adds it |
| `scripts/launch-check.mjs` | track order 329, badges 330–333, menu counts 414–420, menu track pick 422–430, car derivation 340–383 (E3-S3 landed, stays) | exact; backlog `:431` pointer confirmed drifted (counts now live with road/dirt/cam expectations) |
| `scripts/touch-check.mjs` | button-count literal 66 (`st.btns >= 10`) | exact |
| `scripts/validate.sh` | lint step 146–147, test step 149–151 (both auto-activate when the script exists) | exact — no gate-script change needed |
| `package.json` | scripts 7–15: `test` = physics smoke only; no unit command, no lint command | exact |
| `scripts/physics-smoke.ts` | headless node pattern + GAP-4 swept-grid precedent (`tenthKey` bit-identity) | confirmed |
| `src/ui/touchControls.ts` | 13 `data-tc` keys in static template 89–117 (`menu,cam,full,handbrake,reset,pause,left,right,brake,gas,tilt,cal,inv`); registry `els` 119–122; sensor/tilt-gated hiding 123, 261 | exact |
| `src/ui/menu.ts` | car cards from `CAR_ORDER` 39–50, road/dirt cards from `TRACK_ORDER` by surface 52–70, ring card 73–89, cams from `CAMERA_OPTIONS` 91–101 | exact |

## 1. Architecture overview

Four additive pieces; zero product change (no handling, visual, audio, content, or HUD-copy edits):

- **Unit suite** (§2–§4) — `tests/unit/race.test.ts` (R1–R10) + `tests/unit/switchable.test.ts` (R11–R12), run headless with the platform built-in (`node:test`, `node --test` over compiled output). No new dependencies. Production delta is additive-only: a minimal read-only contract on `RaceDirector` (§3) plus the `__sim` oracle extension (§5).
- **DOM strategy** (§3) — no jsdom/happy-dom. `RaceDirector` is already null-tolerant (`typeof document === 'undefined'` → nulls, `race.ts:100-109`); under node the constructor takes the null branch. Assertions read (a) a minimal fake-`document` stub injected per test for paint-output text, and (b) additive readonly getters for lap/warn state. Both are cold/test-only.
- **E2E derivation** (§5) — every content-keyed literal becomes a live-state read: track order/badges/counts from a new `tracks()` snapshot oracle on `__sim` (+ menu DOM cross-check); menu car count already roster-derived (E3-S3, untouched); camera count derived by cycling observed modes; touch buttons derived from the registered control set vs live DOM. Behavior literals (camera modes, throttle/steer values, thresholds) stay literal per R15.
- **Lint + gate** (§6) — minimal ESLint flat config (`eslint.config.mjs`, typescript-eslint recommended, `src/` + `scripts/`), `pnpm lint` blocking; `pnpm test` extended to run unit + physics; `scripts/validate.sh` needs no edit (auto-activates both steps when the scripts exist).

Untouched: `PHYSICS_DT`/`MAX_SUBSTEPS` (`src/main.ts:41-48`), `Terrain.heightAt` contract, `TRACK_ORDER`/`CAR_ORDER` contents, wrapper shapes (full rework stays E3-S6), E3-S5/E3-S7 scope.

## 2. Test layout and runner

```
tests/
  unit/
    race.test.ts         # R1–R10: laps, 8-sector/invalid, teleport-dirty,
                         #   backward progress, reset vs setTrack, wrong-way
                         #   trigger/clear + speed gate, fmtTime/tenthKey edges
    switchable.test.ts   # R11–R12: active-world routing + empty/unset fallbacks
```

- Runner: `node:test` + `node:assert/strict`, executed as `node --test` over compiled JS. TypeScript compilation reuses the existing toolchain shape (same pattern as the physics smoke: compile, then run under plain node) — no new dependencies, satisfying the binding stakeholder constraint. Exact wiring (new `test:unit` script; `test` runs unit then physics) is tasks-level detail, but the invariant is fixed here: **`test` stays the single gate-invoked command and MUST fail on any unit failure** (R16).
- Determinism: fixed `dt` constants per test, no wall-clock, no randomness, no network. Each test builds a fresh `RaceDirector` + `setTrack` (cold paths only — construction cost is irrelevant to pillars).
- Driving model: tests drive `update(dt, x, z, speedKph)` with positions sampled from the real `trackCenterline(TRACKS.monaco, SAMPLES)` (same `SAMPLES = 400` the class uses), so the 8-sector rule, the `n/4` teleport threshold, and unwrapped-progress semantics are exercised against the true geometry, not a mock. Wrong-way tests feed monotonically decreasing progress over the 3 s window with `speedKph` above/below the 5 km/h gate; clear tests recover to net loss > −2 m. Minimum-lap-time edge: lap times at/below 5 s invalidate (`crossLine`, `race.ts:211`).
- `tenthKey`/`fmtTime` edges (R8–R10): pure-function table + swept-grid spot checks reusing the GAP-4 precedent shape from `scripts/physics-smoke.ts` — minute rollover (`0:60.0 → 1:00.0`, same tenth/different text), the `rest < 10` pad flip (9.99 vs 10.00), `.x5` tie boundaries, non-finite/null placeholder. The full bit-identity sweep stays where it is (physics smoke); the unit suite pins the boundary representatives so regressions fail fast without duplicating the sweep.

## 3. Observability contract (production delta)

`RaceDirector` keeps all fields private; tests observe through two additive, cold-only seams. No hot-path body (`update`, `paint`) is edited — the Layer A scan regions (§7) stay byte-identical.

1. **Fake-`document` stub (paint output).** Tests install a minimal global stub before construction: `getElementById(id)` returns a plain record `{ textContent: '', hidden: true }` per HUD id (`lap-time`, `lap-last`, `lap-best`, `lap-count`, `race-warn`). This asserts exactly what the player sees: `fmtTime` text, `V<n>` counter, invalid-lap notice, wrong-way message — without a DOM library. The stub is test-file-local; production keeps the `typeof document === 'undefined'` seam untouched.
2. **Readonly getters (rule state).** Additive getters only, e.g. `lapCount`, `lastLap`, `bestLap`, `wrongWay`, `warnActive`-equivalents. They read scalar fields (no allocation, no computation) and exist solely for assertions; the validator greps that no getter is called from any hot path.

Why both: the stub proves displayed behavior (R1–R2 notices, R6–R7 warning, R8–R10 text); the getters prove counting/semantics that paint deliberately throttles (tenth-gated `paint`, `race.ts:233-241`) or hides (dirty flag, sector set). Either seam alone would leave rules unprovable.

## 4. Switchable-wrapper tests (light delegation, R11–R12)

`tests/unit/switchable.test.ts` constructs `SwitchableTerrain`/`SwitchableObstacles` with plain stub samplers (no three.js scene needed for the assertion logic; importing `ringWorld.ts` under node already works — the physics smoke imports heavier three.js modules headlessly):

- Routing: with `useRing = false/true`, `heightAt`/`normalAt`/`surfaceMuAt`/`surfaceKindAt`/`near` return the small/ring stub's values; after flipping `useRing`, the same query returns the other side (track-switch reflection).
- Fallbacks: `SwitchableObstacles.near` with the active side unset returns `0` (no throw); `SwitchableTerrain` with no active world throws loudly (never returns another world's height).
- Shape freeze: tests assert delegation behavior only — no refactor of the wrappers (full rework is E3-S6 territory, spec OUT).

## 5. E2E derivation — literal → oracle map

Rule: **content identity/order/count derives from app/live state; conduct keeps literals** (R13–R15). E3-S3's `roster()` pattern (`src/main.ts:388`) is reused and extended minimally.

### 5.1 New `__sim` oracle (additive, cold, debug-surface-only)

```ts
tracks: () => Array<{ id: TrackId; badge: string; surface: TrackSurface }>
// order === TRACK_ORDER (+ ring entry flagged separately); badge === def.badge live
```

This one snapshot covers order, badge strings, and road/dirt counts from a single source. Menu DOM (`#menu-road`/`#menu-dirt` card titles) serves as the independent cross-oracle: E2E asserts DOM contents equal `tracks()` contents — two live reads agreeing, never a literal. The menu track pick (`data-track="baja"`, `launch-check.mjs:428-430`) derives its target from `tracks()` (e.g. first dirt entry) instead of the literal.

### 5.2 Per-site derivation (`scripts/launch-check.mjs`)

| Current literal | Lines | Derived expectation |
|---|---|---|
| T-rotation order `'interlagos,baja,stadium,monaco'` | 329 | collect 4 `trackId()` values after pressing T; assert the sequence equals `tracks()` order rotated from the start id (order follows the app; length follows the app) |
| Per-circuit badge `includes('Interlagos'/'Baja'/'Estadio'/'Barranquilla')` | 330–333 | `#track-badge` text must equal `tracks()` badge for the current `trackId()` at each stop (badge follows `def.badge`; adding a circuit adds its badge with zero test edits) |
| Menu road/dirt/cam counts `2/2/3` | 414–420 | road/dirt counts must equal `tracks()` surface split; car count already `roster().length` (E3-S3, untouched); cam count must equal the number of distinct `cameraRig.mode` values observed by cycling (live-state derivation, no new exposure) |
| Menu pick `data-track="baja"` + `track === 'baja'` | 422–437 | click target derived from `tracks()` (surface `tierra` entry); final `trackId()` asserted against the same derived id; car target already `roster[1]` (E3-S3) |
| Touch `btns >= 10` | `touch-check.mjs:66` | §5.3 |

Behavior literals stay: camera-behind/distance bounds, throttle/steer values, timing/distance thresholds, speed gates (R15 — they verify conduct, not content).

### 5.3 Touch controls (`scripts/touch-check.mjs:66`)

The control set is the static template (`touchControls.ts:89-117`, 13 keys) with sensor/tilt-gated visibility (`tilt` hidden without sensor, `cal`/`inv` hidden until tilt on). Derivation needs a non-tautological oracle (DOM-vs-DOM proves nothing), so:

- Single source: the template's key set becomes the canonical set (tasks-level: export it or expose the registered `els` keys via `__sim`; the template renders from — or is asserted against — that set, so they cannot disagree).
- Touch-check asserts: (a) live DOM `[data-tc]` keys equal the canonical set minus the currently-gated keys (`tilt` iff no sensor, `cal`/`inv` iff tilt off); (b) each drive key actuates (`gas→throttle 1`, `left→steer<0`, … — the existing drive assertions, kept). Adding a control updates the canonical set once; the count follows with no test edit. The `>= 10` minimum becomes an exact visible-set equality.

## 6. Lint and gate wiring

- **Config shape (minimal, per binding constraint):** `eslint.config.mjs` flat config; `typescript-eslint` recommended rule set for `*.ts`; base recommended for the `.mjs` scripts; `files` covering `src/**/*.ts` and `scripts/**/*.{ts,mjs}` (application + script sources per R17). No custom rule pile, no warn-only mode — violations fail (`--max-warnings=0` shape; exact flags are tasks-level).
- **Scripts:** `lint` (fail-closed) added; `test` extended to run the unit suite then the existing physics smoke (both must pass — one command, gate-invoked). Dependency note: the *unit runner* adds zero dependencies (binding); the *lint toolchain* (`eslint`, `typescript-eslint`) is dev-only tooling, installed via pnpm like the existing `playwright`/`vite` devDeps — not a runtime dependency and not covered by the zero-new-dependency constraint on the test runner.
- **Gate:** `scripts/validate.sh` already runs `pnpm lint` (146–147) and `pnpm test` (149–151) when those scripts exist — verified, so **no gate-script change** is part of this design. R16–R17 are satisfied by adding the scripts; the validator confirms the gate log shows both steps green rather than "no lint/tests configured".
- Language/toolchain invariants hold throughout: UI copy Spanish (no UI copy touched), code/docs English, pnpm exclusively, `./scripts/validate.sh` green before every commit.

## 7. Performance — RNF-02 (mandatory pillar section)

Constraint (per `docs/spec.md` §6 + `AGENTS.md` hard rules, ADRs D6/D7/D8): fixed step `1/300 s`; physics in `src/vehicle/` imports only `Vector3`/`Quaternion` from three.js; zero per-step allocations in `Vehicle.step`; `RaceDirector.update`/`paint` allocation-free (D6).

- **No hot-path edits.** The only production deltas are additive readonly getters (§3, scalar field reads, never called from `update`/`paint`) and the `tracks()` snapshot builder (§5.1, cold debug-surface path — allocates one small array per call, called only by E2E evaluation, never per frame). The Layer A static scan regions (`scripts/zero-alloc-scan.ts`: `RaceDirector.update` + `paint`, incl. the `fmtTime`-call-position check) stay byte-identical; the scan is the authoritative enforcement per D6.
- **History discipline frozen (D7).** `HISTORY_CAP = 256` ring buffer, overwrite-oldest, wrong-way trigger (−12 m) / clear (> −2 m) / `speedKph > 5` gate — all asserted by the new unit tests but none modified. The tests pin D7 behavior in place.
- **Acceptance params frozen (D8).** N = 9000 phased substeps / M = 360 frames, 1e-6 m / 1e-9 rel parity tripwire stays green: the unit suite adds no physics steps and no frame work (pure `RaceDirector` stepping at test-chosen `dt`, no `Vehicle` involvement), so Layer B timing5915shape is unaffected. Implementer records the tripwire line verbatim in tasks evidence.
- **E2E cost.** Derivation replaces literals with `page.evaluate` reads of already-exposed state — same round-trip class as existing checks (e.g. `trackId()` waits), no new polling loops, no added wall-time class. The launch/touch suites' timing thresholds (behavior literals, R15) are untouched.

## 8. Correctness — RNF-04 (mandatory pillar section)

Constraint (per `docs/spec.md` §6): deterministic simulation, all suites green, clean console.

- **Four suites green:** new `node:test` unit suite (R1–R12 incl. `fmtTime`/`tenthKey` edges) + existing headless physics suite (`pnpm test`, physics-smoke incl. Layer A scan + Layer B tripwire + GAP-4 sweep) + `pnpm check:launch` + `pnpm check:touch`. The unit suite is deterministic by construction (§2: fixed `dt`, real centerline geometry, no I/O); flaky-prone browser timing is unchanged (derivation reuses the existing wait-for-real-state pattern, e.g. `waitForFunction(trackId() !== prev)`).
- **Zero console/page errors:** the browser suites' error gates (`launch-check.mjs` §6, touch-check error collectors) are untouched and must stay green; the `tracks()` oracle and any `__sim` addition are read-only snapshots that cannot throw (no DOM access, no allocation in render paths).
- **No masking:** unit tests fail loudly per rule (one assertion group per requirement R1–R10, routing + fallbacks for R11–R12); the E2E derivation cross-checks two independent live reads (oracle vs DOM) so a broken menu and a broken badge cannot agree by construction. Snapshots-of-literals (golden files) are explicitly rejected (§9.4) — they reintroduce literals by another name.
- **Gate evidence:** tasks records `./scripts/validate.sh` output plus `pnpm check:launch` / `pnpm check:touch` lines verbatim per `docs/specs/README.md`.

## 9. Alternatives considered

1. **Vitest (or any test framework dep) vs `node:test`** — rejected per binding stakeholder constraint (zero new dependencies) and on merit: the seam already exists (`race.ts:100-109`), the assertions are pure logic, and a framework buys nothing except a heavier install. The physics smoke already proves node-headless testing works in this repo.
2. **jsdom/happy-dom vs fake-`document` stub + getters** — rejected. The class under test touches the DOM only through five null-checked `getElementById` lookups taken once in the constructor; a full DOM emulation layer for five text/hidden fields is disproportionate and would add the very dependencies the story forbids. The stub asserts exactly the painted strings the player sees.
3. **Full-state exposure (public fields / toJSON dump) vs minimal getters** — rejected. Public mutable fields invite production coupling to test seams; a `toJSON` dump allocates (D6-adjacent smell, even if cold). Scalar readonly getters are the smallest observable surface that proves the rules.
4. **Snapshot/golden files for E2E expectations vs live-state derivation** — rejected. A checked-in snapshot of track order/badges is a literal with a refresh command; adding a circuit would still require regenerating expectations. Live reads (`tracks()`, menu DOM, observed camera modes) follow content automatically — the actual US2 requirement.
5. **Deriving E2E oracles by importing `src/` modules into the `.mjs` scripts vs `window.__sim` reads** — rejected. The scripts run against the built app over HTTP; importing source would test the source tree, not the shipped bundle, and would need a TS loader in the scripts (new tooling). `__sim` is the established live-state seam (E3-S3 precedent: `roster()`), extended minimally.
6. **Warn-only / scoped-down lint vs blocking minimal recommended set** — rejected per binding constraint and R17: warn-and-pass lint is decoration. The minimal recommended set is deliberately small to keep the signal actionable; the gate fails on violations.
7. **Fold switchable-wrapper rework into this story vs light delegation tests** — rejected per spec OUT / stakeholder bind: wrappers keep their shape; E3-S6 owns race-state publication, distance-based sampling, and DOM decoupling. This story only pins routing + fallbacks so E3-S6 has a regression net.

## 10. ADR links

- **D4** (SDD) — this design + spec/tasks artifacts under `docs/specs/e3-s4-race-rules-literal-free-e2e/`.
- **D6** (hot-path allocation discipline) — §7: no edits inside `update`/`paint` scan regions; getters cold-only; `tracks()` snapshot never on a frame path.
- **D7** (fixed-capacity race history, CAP = 256) — §7: behavior pinned by tests, implementation untouched.
- **D8** (acceptance params N = 9000 / M = 360, 1e-6 m / 1e-9 rel) — §7: tripwire stays green; unit suite adds no physics/frame work.
- **D10** (data-driven car pipeline) — §5 reuses the `roster()` oracle pattern; car-derivation sites byte-untouched.
- **Proposed D11 — Headless race-rules suite + literal-free E2E oracles + minimal blocking lint** (append to `docs/decisions.md` at converge; D11 is the next free number): `node:test` with zero new dependencies over compiled output; fake-`document` stub + scalar readonly getters as the observability contract; `tracks()` snapshot as the single track-content oracle (menu DOM as cross-oracle; camera count via observed modes; touch set via canonical control set); ESLint flat minimal-recommended blocking in the gate. Rationale recorded in §9; constraints in §§7–8.
