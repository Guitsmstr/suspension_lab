# E3-S3 — Data-driven car pipeline · design

- Story: E3-S3 · Data-driven car pipeline
- Spec: `docs/specs/e3-s3-car-pipeline/spec.md` (approved; 14 EARS R1–R14)
- Status: draft (awaiting stakeholder approval)
- Source of truth: `docs/spec.md` (FR-03 garage, FR-05 tuning, RNF-02, RNF-04)
- Related ADRs: D2, D4, D6, D9; proposes **D10** (next free number — `docs/decisions.md` holds D1–D9)

## 0. Evidence re-verification (spec §7, re-checked in-tree)

All spec §7 pointers confirmed current; no drift found:

| Site | Pointer | Verified |
|---|---|---|
| `src/vehicle/cars.ts` | `CarSpec` lines 20–51, `CAR_ORDER` line 229 | exact; still misses hardpoints, wheel width/profile, spring length, susp hardpoint height, visual strategy/asset lists, engine voice, paint/rim colors |
| `src/vehicle/vehicle.ts` | corner magic ±0.52 front (lines 452, 464), ±0.54 rear (lines 476, 488), heights 0.16/0.18, ∓0.1 axle offsets | exact values confirmed in `setCar` defs |
| `src/render/carMesh.ts` | tire-half-width ternary line 123, spring line 124, paint line 128, rim line 149, body selection 165–166, `create` chains 183–214, offroad lugs 875–883, steel holes 894–904, lip exclusion 921–927, hardY 942 | all exact |
| `src/render/sportBody.ts` | asset URLs 14–20, `KWID_BODY_SHIFT_Z = -0.053` line 22, `PROFILE_KEEP = 0.5` line 345 | exact |
| `src/audio/gameAudio.ts` | `ENGINE_BY_CAR` 46–50, `ENGINE_LOOPS` line 53 | exact |
| `scripts/launch-check.mjs` | V-cycle 340–408, menu count 430–432; track order 329, badge strings 331–333 (stay) | exact |
| `src/ui/menu.ts` 39–40 (`CAR_ORDER` cards), `src/main.ts` `cycleCar` (~348, `CAR_ORDER` rotation), presets + `applyPreset` (`src/vehicle/params.ts` 242–247) | already conforming | confirmed |
| `scripts/touch-check.mjs` | no car literal (grep: only "carga completa") | confirmed, nothing to do |
| `window.__sim` | `SimDebug` in `src/main.ts` 51–66, assigned 374–389: `vehicle, carVisual, camera, input, params, cameraRig, minimap, scenery, ring, trackMode/trackId, carId, paused, race` | roster (`CAR_ORDER`) NOT yet exposed — §5 adds it |

## 1. Architecture overview

One data extension plus three pure resolvers; every car-identity branch becomes a cold-path data read:

- **`src/vehicle/cars.ts`** — `CarSpec` gains four field groups (§2). `CARS` entries carry exact current values (§2 tables). `CAR_ORDER` unchanged (3 entries shipped).
- **Physics** (`src/vehicle/vehicle.ts`) — `setCar` (cold path) builds corner defs from `spec.suspension` via a pure helper `buildCornerDefs(spec, frontAxleZ, rearAxleZ)`. `step` (hot path) untouched: it reads baked `this.corners` only.
- **Visual** (`src/render/carMesh.ts` + `src/render/sportBody.ts`) — constructor reads `spec.visual` scalars (tire factor, spring length, paint, rim, hardY, body builder); `create()` delegates to a declarative **attach registry** (§4): an ordered per-car chain of `{ load, attach }` steps, offroad encoded as an empty chain. Builders (`buildBody`/`buildOffroadBody`) and attach methods stay as-is.
- **Audio** (`src/audio/gameAudio.ts`) — `setCar` resolves `CARS[id].engineLoop`; `ENGINE_LOOPS` derives from the roster (unique non-null loops in `CAR_ORDER` order). Per-frame `update` compares against the cached active loop only.
- **E2E** (`scripts/launch-check.mjs`) — car expectations derive from an exposed roster handle + live `__sim` state (§5). Track-order (line 329) and badge-string (331–333) literals untouched.
- **Proof** (`scripts/physics-smoke.ts`) — synthetic fourth `CarSpec` (test-only, never in `CARS`/`CAR_ORDER`) resolved through the same pure helpers in all four dimensions (§6).

No changes to: `PHYSICS_DT`/`MAX_SUBSTEPS` (`src/main.ts` 41–48), `Terrain.heightAt` contract, preset path (`params.applyPreset`), garage/menu switching flows.

## 2. CarSpec data contract (delta)

New fields are **non-tunable identity data** (numbers, string unions, URL lists). Nothing here is a `PARAM_SPECS` key, so the D2 invariant holds by construction: presets stay in `cars.ts` + `applyPreset`, no fork (§2.5).

```ts
export interface CornerHardpoints {
  lateral: number;    // |x| of the damper top mount [m]
  height: number;     // y of the damper top mount, body frame [m]
  axleOffset: number; // z relative to the axle line [m] (− = fore, + = aft)
}
export interface CarSuspensionData {
  front: CornerHardpoints;
  rear: CornerHardpoints;
  /** Multiplier on the 0.1225 m base tire half-width. */
  tireWidthFactor: number;
}
export type BodyBuilder = 'sport' | 'offroad';
export type WheelStyle = 'spokes-lip' | 'steel-lugs';
export type ShellAttach = 'raw' | 'sport' | 'kwid';
export interface ShellStep { loader: string; attach: ShellAttach; }
export interface CarVisualData {
  bodyBuilder: BodyBuilder;
  wheelStyle: WheelStyle;
  paint: number;      // hex
  rimColor: number;   // hex
  springLen: number;  // [m]
  suspHardY: number;  // visual damper-top height, body frame [m]
  bodyShiftZ: number; // shell placement correction [m]
  shellChain: ShellStep[]; // external-asset attempts in order; [] = procedural-only
}
export type EngineLoop = 'engine_offroad_loop' | 'engine_kwid_loop';
export interface CarSpec {
  // ... existing fields unchanged ...
  suspension: CarSuspensionData;
  visual: CarVisualData;
  engineLoop: EngineLoop | null; // null = silent EV
}
```

### 2.1 Suspension — exact current values per car

| Car | front (lateral / height / axleOffset) | rear (lateral / height / axleOffset) | tireWidthFactor |
|---|---|---|---|
| sport | 0.52 / 0.16 / −0.10 | 0.54 / 0.18 / +0.10 | 1.0 |
| offroad | 0.52 / 0.16 / −0.10 | 0.54 / 0.18 / +0.10 | 1.22 |
| kwid | 0.52 / 0.16 / −0.10 | 0.54 / 0.18 / +0.10 | 1.0 |

Values are today's effective literals from `vehicle.ts` 452/464/476/488 and `carMesh.ts` 123, encoded as-is. The wide/narrow derivation question stays OUT (spec §2): all three cars share identical hardpoints today, so the tables coincide — that is faithful preservation, not homogenization (personalities live in mass/geometry/presets, R12).

Construction rule (pure helper, cold path only):

```
hardpoint(i) = (±spec.suspension[front|rear].lateral,
                spec.suspension[front|rear].height,
                axleZ + spec.suspension[front|rear].axleOffset)
```

with `axleZ = frontAxleZ | rearAxleZ` (already spec-derived). Corner `x` stays `±spec.track/2`; `kin` stays `FRONT_/REAR_KINEMATICS` by axle (not car identity — no change). `tireHalfW = 0.1225 * spec.suspension.tireWidthFactor`; `tireK = wheelRadius/0.34` stays derived (not stored).

### 2.2 Visual — exact current values per car

| Car | bodyBuilder | wheelStyle | paint | rimColor | springLen | suspHardY | bodyShiftZ | shellChain |
|---|---|---|---|---|---|---|---|---|
| sport | `sport` | `spokes-lip` | 0x2456d0 | 0xb9c2cc | 0.36 | 0.17 | 0 | `[tesla→raw, sport→sport]` |
| offroad | `offroad` | `steel-lugs` | 0xc96a1e | 0x3a3f45 | 0.44 | 0.30 | 0 | `[]` (procedural-only) |
| kwid | `sport` | `spokes-lip` | 0x2456d0 | 0xb9c2cc | 0.36 | 0.17 | −0.053 | `[kwidShell→kwid, kwidRaw→raw, kwidBody‖kwidProcedural→sport]` |

Notes:

- `paint`/`rimColor` for kwid equal sport's constructor defaults today (ternaries only branch on `offroad`); the kwid shell covers the base coat either way — value-by-value preservation, not a visible change.
- `PROFILE_KEEP = 0.5` (`sportBody.ts` 345) is a dressing constant of the kwid wheel pipeline, not per-car data: it stays in `sportBody.ts`. The radius input to `loadKwidShell` already comes from `spec.wheelRadius`.
- `shellChain.loader` names the existing loader functions (`loadTeslaBody`, `loadSportBody`, `loadKwidShell`, `loadKwidRaw`, `loadKwidBody`, `loadKwidProceduralBody`); the registry maps them — no loader moves files.

### 2.3 Audio — exact current values per car

| Car | engineLoop |
|---|---|
| sport | `null` (silent EV) |
| offroad | `engine_offroad_loop` |
| kwid | `engine_kwid_loop` |

`ENGINE_LOOPS` (combustion subset) derives as unique non-null `engineLoop` values in `CAR_ORDER` order → `['engine_offroad_loop', 'engine_kwid_loop']` today. `ALL_LOOPS`/`ALL_ONESHOTS` (files on disk) stay static — they describe assets, not cars.

### 2.4 D2 no-fork invariant

None of the §2 fields is adjustable tuning: no `PARAM_SPECS` key moves, `preset` stays the single per-car tuning record applied via `ParamStore.applyPreset` (`src/main.ts` 329, `src/vehicle/params.ts` 242–247). The extension adds a disjoint, non-overlapping field set; a compile-time guard is unnecessary because the key spaces are disjoint by construction (new keys are absent from `PARAM_SPECS`), and the validator checks it by grep.

## 3. Physics resolution (`src/vehicle/vehicle.ts`)

- New pure helper (module scope, cold path): `buildCornerDefs(spec, frontAxleZ, rearAxleZ)` returning the four corner defs (index/front/x/z/yStatic/hardpoint/masses/inertias/staticLoad/kin). `setCar` calls it; `step` is untouched.
- Hardpoint rule per §2.1. All other def fields keep their current derivations (`x = ±track/2`, `yStatic = −comHeight + wheelRadius`, axle `z` from `frontShare`, loads from sprung mass).
- Post-refactor `setCar` contains zero references to car identity for corners (no `carId ===`, no per-car literals). The `kin` axle selection (`front ? FRONT : REAR`) is axle data, not identity.

## 4. Visual attach registry (`src/render/carMesh.ts`, `src/render/sportBody.ts`)

Replaces the `create()` if/else chains (lines 183–214) with a data-driven walk:

```
static async create(carId):
  visual = new CarVisual(carId)          // constructor reads spec.visual scalars; builders via bodyBuilder
  for step of spec.visual.shellChain:   // offroad: zero iterations → procedural stands
    group = await REGISTRY[step.loader](…context…)
    if group: visual[ATTACH[step.attach]](…); break
  return visual                          // chain exhausted → procedural fallback (FR-03/FR-07)
```

- `REGISTRY` maps loader names to the existing functions (cold, async — allocation discipline N/A).
- `ATTACH` maps `'raw' → attachRawBody`, `'sport' → attachSportBody (+ addContour)`, `'kwid' → attachKwidShell`. The kwid two-stage fallback (`loadKwidBody() ?? loadKwidProceduralBody()`) becomes one chain step with an ordered loader pair, preserving today's order exactly.
- Constructor ternaries (123/124/128/149/165–166/942) become field reads: `tireHalfW`, `springLen`, `paintMat.color`, `rimMat.color`, `bodyBuilder`, `suspHardY`. Wheel-dressing branches (lugs 875–883, holes 894–904, lip 921–927) key on `spec.visual.wheelStyle`: `'steel-lugs'` → lugs + holes, no lip; `'spokes-lip'` → spokes + lip. Offroad's procedural-only status is data (`shellChain: []`), and the FR-03/FR-07 guarantee ("never without a car") is structural: `create` always returns the procedural visual when every step misses.
- `KWID_BODY_SHIFT_Z` moves to `spec.visual.bodyShiftZ`; `loadKwidShell` keeps its signature (takes the radius value, now sourced from spec data at the call site).

## 5. Audio resolution (`src/audio/gameAudio.ts`)

- `ENGINE_BY_CAR` deleted; `setCar(id)` resolves `CARS[id].engineLoop` once (cold path) into a cached `activeEngine` field and silences the rest of the derived loop set.
- `ENGINE_LOOPS` becomes a module-scope derivation over `CARS`/`CAR_ORDER` (computed once at import — cold). Per-frame `update` loop (line 281) iterates the derived set and writes gain only to the cached active loop — same shape as today, no new hot-path work.
- Switching invariant unchanged: exactly one engine loop sounds (sport: none — all derived loops at 0).

## 6. E2E derivation (`scripts/launch-check.mjs`)

Mechanism: roster order + live sim state, zero car literals.

- Expose the roster on the debug handle: add `roster: () => CAR_ORDER` (or `cars`) to `SimDebug` (`src/main.ts` 51–66, assigned ~374–389). This is debug-surface-only, cold, and mirrors the existing `carId()`/`trackId()` pattern.
- Menu car-count (lines 430–432): `menuState.cars === (await page.evaluate(() => window.__sim.roster().length))` instead of `=== 3`.
- V-cycle (§5g, lines 340–408): replace the three hardcoded waits (`offroad/Todoterreno`, `kwid/Kwid`, `sport/Tesla` + per-car `comHeight`/shell/bodyDrop assertions) with a loop over the evaluated roster: for each expected id in cyclic order after the current, press V, wait for `carId() === expected`, then assert live-state invariants — badge non-empty, `vehicle.comHeight` finite, and (`carVisual.externalAttached === true` OR procedural fallback present). The offroad `comHeight > 0.6` check generalizes to "comHeight equals `CARS`-derived expectation read live" — but `CARS` is a bundle module, not on `__sim`; simplest conforming read is `window.__sim.vehicle.comHeight` compared against the previous car's value changing (roster-driven inequality across the cycle) plus finiteness. Badge **strings** stay out of assertions (R9: badge-string literals are E3-S4 territory — assert presence, never content).
- Track-order (329) and badge-string (331–333) literals: byte-untouched.
- Menu car selection (`data-car="offroad"`, line 436): derive the target from the roster (`roster[1]`) instead of the literal, keeping the track selection (`data-track="baja"`) literal (E3-S4).

## 7. Synthetic fourth car — headless proof design (`scripts/physics-smoke.ts`)

Test-only object, never added to `CARS`/`CAR_ORDER` (R11 — shipped roster stays 3, default behavior unchanged):

```ts
const SYNTH = {
  id: '__synth__',
  suspension: { front: { lateral: 0.99, height: 0.77, axleOffset: -0.07 },
                rear:  { lateral: 0.98, height: 0.76, axleOffset: 0.07 },
                tireWidthFactor: 1.37 },
  visual: { bodyBuilder: 'offroad', wheelStyle: 'steel-lugs', paint: 0x123456,
            rimColor: 0x654321, springLen: 0.99, suspHardY: 0.99,
            bodyShiftZ: 0.011, shellChain: [] },
  engineLoop: 'engine_kwid_loop',
} (cast to CarSpec — CarId stays the 3-car union; helpers take the structural subset)
```

Sentinel values are chosen outside every shipped car's range so a hardcoded branch cannot accidentally pass. Four dimensions, each FAILS on fallback-to-branch:

1. **Physics** — `buildCornerDefs(SYNTH, …)` returns hardpoints exactly `±0.99/0.77/∓0.07` and half-width factor 1.37. Fail: any coordinate equals a shipped value or the helper throws.
2. **Visual** — registry resolution over `SYNTH.visual` yields `bodyBuilder 'offroad'` + empty chain (procedural-only path) and scalar reads return the sentinels (`springLen 0.99`, `suspHardY 0.99`). Fail: any read returns a shipped default.
3. **Audio** — engine resolution returns `'engine_kwid_loop'` for the synthetic entry (proves per-entry lookup, not identity match). Fail: returns `null` or the wrong loop. (Uses an existing loop name — no new asset.)
4. **Roster counting** — the E2E counting helper (shared pure function over a roster array, also used by the launch script logic) returns 4 for `[...CAR_ORDER, SYNTH.id]` without code edits. Fail: returns 3 or requires a literal.

Helpers must be importable from node (`physics-smoke.ts` already imports `cars`, `vehicle`, `carMesh`): factor resolvers as exported pure functions, not methods.

## 8. Parity argument (R12)

- **Value-by-value preservation**: §2 tables are transcribed literals from the current branches — no conversions, no rounding, no "equivalent" values. The refactor moves tokens; it does not transform them. Review is mechanical: each deleted literal must appear verbatim in `CARS`.
- **Differential evidence** (implementer records in `tasks.md`):
  1. Headless corner dump per shipped car (hardpoint vectors, `tireHalfW`, `springLen`, `suspHardY`, `engineLoop`) before → after: byte-identical.
  2. Existing per-car smoke scenarios (`physics-smoke.ts`: offroad settle/accel, 3-car moose-balance loop) stay green unmodified — they already pin distinct personalities (sport high-power, kwid FWD modest, 4x4 long-travel).
  3. Launch screenshots (`.launch/05b-offroad.png`, `05b2-kwid.png`) + zero-error console: visual parity eyeballed at converge.
- **Homogenization tripwire**: the three cars' hardpoint tables coincide today (§2.1) — this is current behavior, and any *feel* convergence is caught by the unchanged moose/accel/settle assertions. The derivation question is recorded OUT for a future tuning story.

## 9. Performance — RNF-02 (mandatory pillar section)

Constraint: data-driven lookups add **zero per-step/per-frame allocations and no new hot-path work** (R13/D6).

- **Cold-path-only lookups**: `buildCornerDefs` runs in `setCar` (`src/vehicle/vehicle.ts` ~423–494); visual scalar reads run in the `CarVisual` constructor (`src/render/carMesh.ts` 114–176); shell-chain walk runs in async `create` (183–214); engine resolution runs in `GameAudio.setCar` (`src/audio/gameAudio.ts` 182–190). None executes inside `step`, `update`, or `updateArm`.
- **Hot paths read baked instance fields**: `Vehicle.step` keeps reading `this.corners[i].hardpoint/x/z` (corner defs are plain data built once); `CarVisual.update`/`updateArm` keep reading `this.springLen`, pivot positions, and class-owned scratch (`renderPos`, `renderQuat`, `renderCorner`, `_armTo`, `_armDir`). No `CARS[…]` map access, no string-keyed lookup, no array/object literal per substep/frame.
- **No new scan regions**: the Layer A static scan (`scripts/zero-alloc-scan.ts`, regions incl. `Vehicle.step`, `CarMesh.update`/`updateArm`, `Vehicle.surfaceSlot`) keeps passing unmodified — the refactor adds no syntax inside scanned bodies. If the implementer touches a scanned body, the scan fails loud (authoritative per D6); the Layer B heap tripwire (`scripts/zero-alloc-workload.ts`, D8 params N=9000/M=360) stays as backstop.
- **Audio per-frame shape unchanged**: one cached-field comparison per loop in `GameAudio.update` (`src/audio/gameAudio.ts` 281–283); `setLoop` stays allocation-free (`setTargetAtTime` only).
- **Constants**: `PHYSICS_DT = 1/300` (`src/main.ts` 41), substep caps, and `Terrain.heightAt` are untouched.

## 10. Correctness — RNF-04 (mandatory pillar section)

- `pnpm test` — `scripts/physics-smoke.ts` (incl. Layer A scan + Layer B tripwire + per-car scenarios) stays green; the synthetic-car proof (§7) is additive and fails on regression.
- `pnpm check:launch` — `scripts/launch-check.mjs` with derived car expectations (§6); zero console/page errors gate (lines 519–522) unchanged; track/badge assertions (329–333) byte-identical.
- `pnpm check:touch` — `scripts/touch-check.mjs` verified car-literal-free; untouched by this story.
- Debug-surface addition (`roster()` on `__sim`) is additive and cold; garage/menu flows (`src/main.ts` `applyCar`/`cycleCar`, `src/ui/menu.ts` `CAR_ORDER` cards) already roster-driven and unchanged.

## 11. Alternatives considered

1. **Subclass-per-car (`SportCar`, `OffroadCar`, …) vs data records** — rejected. Subclasses re-scatter behavior across modules (the exact disease in spec §1) and each new car still touches N files. Data records + pure resolvers make "one entry suffices" structurally true and headlessly testable.
2. **String-keyed strategy lookup (`VISUALS[carId]`, `ENGINES[carId]`) vs typed fields on `CarSpec`** — rejected. String-keyed side tables are a second roster that can disagree with `CARS` (same fork risk D2 forbids for tunables); they also allocate key strings if touched on hot paths (GAP-1 class the Layer A scan was built to catch). Typed optional-free fields keep one record per car and fail at compile time when incomplete.
3. **Deriving hardpoints from track width (`lateral = track/2 − inset`)** — rejected here per spec OUT (§2/R12). Current effective values encode a latent wide/narrow inconsistency; deriving them changes feel and belongs to a future tuning story. Encode as-is.
4. **Widening `CarId` with a synthetic union member** — rejected. `CarId` keys `CARS`, menu `data-car` cards, and audio maps; a fourth member risks leaking into the shipped roster UI. The synthetic car is a structural `CarSpec` cast used only by the smoke test (R11).
5. **Storing derived visual scalars (`tireK`, `archR`, `trackHalf`) in spec** — rejected. They are pure functions of stored fields (`wheelRadius`, `track`, `comHeight`); storing them invites disagreement. Only true identity constants (§2.2) are stored.

## 12. ADR links

- **D2** (single source for tunables) — §2.4: extension is disjoint non-tunable data; presets + `applyPreset` untouched.
- **D4** (SDD) — this design + spec/tasks artifacts under `docs/specs/e3-s3-car-pipeline/`.
- **D6** (hot-path allocation discipline) — §9: cold-path-only lookups, baked instance fields, scan regions unchanged.
- **D8/D9** (acceptance-parameter models) — parity evidence reuses the D8 tripwire shape (N=9000/M=360, 1e-6/1e-9); the per-substep memo ownership precedent (D9) is followed for any new cached field (Vehicle-owned, cold-written).
- **Proposed D10 — Data-driven car pipeline** (append to `docs/decisions.md` at converge; D10 is the next free number): all car-identity-keyed values live in `CarSpec`; selection resolves from data on cold paths; roster-derived E2E; synthetic-car proof as the data-drivenness gate.
