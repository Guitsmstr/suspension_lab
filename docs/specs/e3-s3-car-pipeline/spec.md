# E3-S3 — Data-driven car pipeline · spec

- Story: E3-S3 · Data-driven car pipeline (URGENT)
- Status: draft (awaiting stakeholder approval)
- Source of truth: `docs/spec.md` (FR-03 garage car switching, FR-05 tuning presets, RNF-02 performance, RNF-04 correctness)
- Related ADRs: D2 (single source for tunable parameters), D4 (SDD), D6 (hot-path allocation discipline), D9 (acceptance-parameter model)

## 1. Context and WHY

Car behavior today is scattered code keyed by car identity, not data. The
car definition (`CarSpec`) carries mass, geometry, inertias, aero,
chassis contacts, and the tuning preset — but everything else about a car
lives in per-car branches spread across modules: physics suspension
hardpoints with magic offsets not derived from the spec, visual
constructor ternaries (tire width, spring length, paint, rim) plus
offroad-only wheel-dressing branches and a separate offroad body builder,
per-car external-shell load chains with per-car fallback orders, a
hardcoded engine-loop map in audio, and launch-suite expectations with
car-count and per-car-sequence literals. Adding a fourth car means editing
all of these places by hand (~7 modules), with no test proving the roster
is data-driven.

This threatens correctness and content velocity: every new car multiplies
hand-edited branches that can disagree (the hardpoint offsets already
encode a latent wide/narrow inconsistency), and the E2E suite breaks on
any roster change because it asserts literals instead of deriving
expectations from the app. This story moves every car-scattered value
into the car definition, makes selection data-driven, derives car-related
E2E expectations from the app, and proves it with a synthetic fourth car
exercised headlessly — without changing anything the player can feel,
see, or hear.

## 2. Scope

IN (observable behavior, all cars and driving modes):

- The full car definition: physics (suspension hardpoints per corner,
  wheel width/profile), visual (spring length, suspension hardpoint
  height, paint/rim colors, body-build and wheel-dressing selection
  including external-asset lists, per-car fallback orders, and visual
  offsets), audio (engine loop per car plus the full engine-loop set).
  Everything currently keyed by car identity becomes data.
- Car-related E2E expectations derived from the app (car count, V-cycle
  sequence, anything keyed by car identity) instead of literals.
- A synthetic fourth car, test-only, exercised headlessly in the smoke
  suite as proof that one data entry suffices (no shipped fourth-car
  content, no product change).
- Exact per-car parity for the three shipped cars (handling, visuals,
  audio): values move into data unchanged.

OUT:

- Track-order and badge-string E2E literals: explicitly E3-S4 territory,
  untouched here.
- `scripts/touch-check.mjs`: verified in-tree to contain no car literal
  (the backlog pointer there is stale) — nothing to do here.
- Garage/track switching flows (already roster-driven) and the tuning
  preset path (already data-driven): unchanged.
- Any retuning of handling, visuals, or audio: no value changes.
- The latent wide/narrow hardpoint-derivation question: current effective
  values are encoded as-is; deriving them is future tuning work, not this
  story.
- New cars, new tracks, build/asset hygiene (E3-S5), structural refactors
  (E3-S6).

## 3. User stories

- US1 — Developer adding a car: WHEN I add a fourth car to the roster
  THEN I SHALL need only one data entry to get working physics, visuals,
  audio, and green E2E, AND a headless smoke test SHALL prove a synthetic
  fourth car resolves in all four dimensions.
- US2 — Driver of each current car: WHEN I drive the sport, the 4x4, or
  the Kwid THEN each car SHALL feel, look, and sound exactly as before —
  the sport keeps its high-power electric character, the Kwid its modest
  FWD character, the 4x4 its long-travel character. Homogenization
  (cars feeling alike) is a failure.
- US3 — Developer changing the roster: WHEN the car roster changes THEN
  the launch suite's car-related expectations SHALL follow automatically
  from the app's roster, never from edited literals.

## 4. Requirements (EARS)

### 4.1 Physics data — hardpoints and wheel profile

- R1: WHEN the simulation builds the four suspension corners for any car
  THEN every hardpoint coordinate SHALL come from that car's definition
  data (per-corner position, including lateral offset, height, and axle
 -relative fore/aft offset), AND the three shipped cars SHALL carry
  exactly today's effective values (front pair lateral ±0.52 / height
  0.16 / 0.1 fore of the front axle; rear pair lateral ±0.54 / height
  0.18 / 0.1 aft of the rear axle). No branch on car identity SHALL
  remain in corner construction.
- R2: WHEN the simulation or the visual sizes a wheel THEN the wheel
  width and profile factors SHALL come from that car's definition data,
  AND the three shipped cars SHALL keep exactly today's effective values
  (including the 4x4's wider tire). No car-identity conditional SHALL
  remain in wheel sizing.
- R3: WHERE a moved value is an adjustable tuning parameter THEN it
  SHALL stay declared through the existing tuning-declaration path and
  applied through the existing preset path (D2): the car-definition
  extension SHALL NOT fork or duplicate tunable values, AND per-car
  presets SHALL apply exactly as before (FR-05).

### 4.2 Visual data — build selection, dressing, and dimensions

- R4: WHEN the game builds a car's visual THEN the body construction,
  the wheel dressing (tire lugs, rim style, polished lip, rim color,
  paint color), the spring length, and the suspension hardpoint height
  SHALL all be selected by that car's definition data — never by
  branching on car identity — AND each of the three shipped cars SHALL
  look exactly as today (sport blue with spoke rims and lip, 4x4 orange
  with steel-look rims and sidewall lugs, Kwid with its current shell
  and wheels).
- R5: WHEN external body shells are loaded THEN each car's asset list
  and fallback order SHALL come from that car's definition data
  (including the 4x4's current procedural-only behavior, encoded as a
  car with no external assets), AND a missing asset SHALL still fall
  back to the procedural body so the game never ends up without a car
  (FR-03, FR-07).
- R6: WHEN a car's visual needs per-car placement constants (body shift
  offsets, arch/suspension dimensions that differ per car) THEN those
  constants SHALL live in that car's definition data at their exact
  current values.

### 4.3 Audio data — engine voice per car

- R7: WHEN game audio selects or silences engine loops THEN the engine
  loop for the active car AND the full set of engine loops SHALL derive
  from car definition data (the sport stays silent with no engine loop;
  the 4x4 and the Kwid keep their current loops), AND switching cars
  SHALL leave exactly one engine loop sounding, as today.

### 4.4 Literal-free car E2E expectations

- R8: WHEN the launch suite checks anything keyed by car identity (menu
  car-card count, the V-cycle car sequence, per-car badge assertions,
  per-car shell/comHeight assertions, menu car selection) THEN every
  expectation SHALL be derived from the app's roster data and live
  simulation state (roster order, debug handle) instead of literals, AND
  adding a roster entry SHALL NOT require editing any expectation.
- R9: Track-order expectations and badge-string expectations SHALL
  remain exactly as they are: they are explicitly OUT of this story
  (E3-S4).

### 4.5 Proof — synthetic fourth car, no product change

- R10: WHEN the headless smoke suite runs THEN it SHALL construct a
  synthetic fourth car definition (test-only) that exercises all four
  data dimensions — physics corner construction, visual attach-strategy
  resolution, audio engine resolution, and roster-derived E2E counting —
  AND the suite SHALL FAIL if any dimension falls back to a hardcoded
  car-identity branch.
- R11: WHEN the game ships THEN the selectable roster SHALL remain
  exactly the three current cars: the synthetic fourth car SHALL NOT be
  selectable in the garage or menu, AND default garage/menu/E2E behavior
  SHALL be unchanged apart from deriving expectations from data (R8).

### 4.6 Parity — distinct personalities preserved exactly

- R12: WHEN driving any of the three shipped cars after the refactor
  THEN handling, visuals, and audio per car SHALL be identical to before:
  the sport keeps its high-power electric personality, the Kwid its
  modest FWD personality, the 4x4 its long-travel 4WD personality. Any
  convergence of the cars toward feeling alike SHALL be treated as a
  regression. The current effective hardpoint values SHALL be encoded
  as-is per car; the question of deriving them from track width is
  NOT fixed here (recorded as out of scope, §2).

### 4.7 Pillars — performance and correctness

- R13: WHEN the simulation advances fixed physics substeps or the game
  renders frames THEN the data-driven lookups SHALL add zero
  managed-heap allocations and no new hot-path work: the allocation
  discipline (D6) SHALL hold for every new lookup (RNF-02).
- R14: WHEN the full validation runs THEN `pnpm test`,
  `pnpm check:launch`, and `pnpm check:touch` SHALL stay green AND the
  launch suite SHALL report zero console/page errors (RNF-04).

## 5. Acceptance

- Every value listed in §2-IN that is currently keyed by car identity
  lives in car definition data; no car-identity branch remains in
  corner construction, visual build/dressing, shell loading, or engine
  selection (R1–R7).
- The launch suite contains zero car-related literals; its car
  expectations derive from roster data and live simulation state, while
  track-order and badge-string literals are untouched (R8–R9).
- A test-only synthetic fourth car resolves in all four data dimensions
  in the headless smoke suite, which fails if any dimension uses a
  hardcoded branch; the shipped roster stays at three cars with
  unchanged default behavior (R10–R11).
- Each shipped car keeps exactly its current distinct personality —
  same handling, same visuals, same audio; homogenization is a
  regression (R12).
- No new per-step/per-frame allocations or hot-path work; all three
  suites green with zero console/page errors (R13–R14).

## 6. Open questions

None. The stakeholder interview fixed scope (full car definition:
physics + visual + audio, everything car-scattered becomes data), the
E2E split (car-related literals here; track-order and badge strings in
E3-S4), the proof method (refactor plus a synthetic fourth car exercised
headlessly, no shipped content), and parity (exact current personalities
per car; homogenization forbidden; the wide/narrow derivation question
recorded as out of scope for a future tuning story). Pillar constraints
(RNF-02 allocation discipline per D6, RNF-04 green suites) and the D2
no-fork tunable invariant are binding with no open markers.

## 7. Evidence pointers (re-verified in-tree at story start; input for design)

Scattered remainder constituting this story's IN (line numbers current
as of writing; design SHALL re-verify):

- Car definition today: `src/vehicle/cars.ts` — `CarSpec` (lines
  20–51) carries mass/geometry/inertias/aero/contacts/preset and
  `CAR_ORDER` (line 229); it MISSES hardpoints, wheel width/profile,
  spring length, suspension hardpoint height, visual attach
  strategy/asset lists, audio engine voice, and paint/rim colors.
- Physics hardpoints: `src/vehicle/vehicle.ts` — corner construction
  with magic lateral offsets ±0.52 front (lines 452, 464) and ±0.54
  rear (lines 476, 488), heights 0.16/0.18 and ±0.1 axle-relative
  offsets, none derived from `CarSpec`.
- Visual branches: `src/render/carMesh.ts` — constructor ternaries for
  tire width (line 123), spring length (line 124), paint (line 128),
  rim (line 149); body-builder selection (lines 165–166); load-chain
  selection with per-car fallbacks in `create` (lines 183–214);
  offroad-only dressing branches (lugs 875–883, steel-rim holes
  894–904, polished-lip exclusion 921–927) and suspension hardpoint
  height (line 942).
- Visual asset constants: `src/render/sportBody.ts` — per-car asset
  URLs (lines 14–20), body shift offset (line 22), wheel-dressing
  profile constant (line 345).
- Audio map: `src/audio/gameAudio.ts` — engine-by-car map (lines
  46–50) and engine-loop list (line 53).
- E2E car literals: `scripts/launch-check.mjs` — V-cycle per-car
  sequence with badge/comHeight/shell assertions (lines 340–408),
  menu car-count literal (lines 430–432). Track-order (line 329) and
  badge-string (lines 331–333) literals stay for E3-S4.
- Already conforming (no requirement needed, comments only):
  `src/ui/menu.ts` builds car cards from `CAR_ORDER` (lines 39–40)
  and `src/main.ts` advances cars through `CAR_ORDER` (line 348);
  only stale header comments predate the third car. Per-car tuning
  presets (`src/vehicle/cars.ts` presets + `applyPreset` in
  `src/vehicle/params.ts`) are already data-driven (D2).
- Stale pointer corrected: `scripts/touch-check.mjs` contains no car
  literal (verified by grep) — the backlog pointer there is stale.
