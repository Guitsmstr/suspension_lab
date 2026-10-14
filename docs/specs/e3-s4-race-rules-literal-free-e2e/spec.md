# E3-S4 — Race rules coverage + literal-free E2E · spec

- Story: E3-S4 · Race rules coverage + literal-free E2E (HIGH)
- Status: draft (awaiting stakeholder approval)
- Source of truth: `docs/spec.md` (FR-04 tracks, FR-06 race, RNF-02 performance, RNF-04 correctness)
- Related ADRs: D4 (SDD), D6/D7/D8 (hot-path allocation discipline — must not regress)

## 1. Context and WHY

The race rules engine has zero tests, and the world-switching
delegates have only indirect coverage: no unit-test runner exists at
all, and no lint is configured (the gate reports "no lint
configured"). Meanwhile the end-to-end suites assert content literals
— track order, badge strings, menu counts, touch button counts — so
every new track, car, or control breaks expectations by hand-editing
instead of by app change.

This threatens correctness and content velocity: the lap/validity/
wrong-way rules that decide every displayed time are unverified, and
the E2E suites punish content work instead of protecting it. This
story pins the full race-rules behavior headlessly, proves the
world-switch delegates route correctly, derives every content-keyed
E2E expectation from the app, and wires a dependency-free unit-test
command plus lint into the deterministic gate — without changing
anything the player can see, hear, or drive.

## 2. Scope

IN (observable behavior):

- The full race-rules behavior: lap counting, the 8-sector validity
  rule with invalid-lap handling, wrong-way trigger and clear,
  reset and track-switch semantics, and time-formatting edge cases.
- Light delegation coverage for the world-switch wrappers: active-
  world routing and the empty/unset fallback on each side.
- Every content-keyed E2E expectation in the launch and touch suites
  derived from the app and live simulation state instead of literals
  (track order, badge strings, menu counts, touch control counts).
- A unit-test command that runs headlessly (the race rules touch the
  document only through already-null-tolerant lookups) and is
  enforced by the deterministic gate.
- A lint command covering application and script sources, enforced
  by the deterministic gate (the gate already invokes it when the
  command exists).

OUT:

- Build hygiene and payload work (E3-S5).
- Structural refactors: the world-switch wrappers keep their current
  shape — full rework is deferred to E3-S6, which also owns
  race-state publication, distance-based sampling, and DOM decoupling.
- Mobile robustness (E3-S7).
- Any change to handling, visuals, audio, track content, or HUD copy:
  no product change.
- Behavior assertions that are not content-keyed (camera modes,
  throttle/steer values, timing thresholds): they keep asserting
  literal behavior, since they verify conduct, not content.

Adopted stakeholder constraints (2026-10-14, binding): the unit
runner is the platform built-in with zero new dependencies; lint is
the minimal recommended TypeScript rule set; derivation covers all
content literals; race-rules coverage is full (laps, 8-sector/
invalid, wrong-way trigger/clear, reset/setTrack, formatting edges);
world-switch coverage stays light in this story.

## 3. User stories

- US1 — Driver trusting the chrono: WHEN I complete laps, cut the
  track, reverse, reset, or switch circuits THEN every displayed
  time, lap count, validity notice, and wrong-way warning SHALL follow
  the rules below, AND a headless unit suite SHALL prove each rule.
- US2 — Developer adding content: WHEN I add a track, car, or touch
  control THEN the launch and touch suites SHALL follow automatically
  from the app's data and live state, never from edited literals.
- US3 — Developer committing: WHEN I run the deterministic gate THEN
  the unit suite and lint SHALL run as blocking steps — red tests or
  lint violations SHALL fail the gate before build-affecting work
  lands.

## 4. Requirements (EARS)

### 4.1 Lap counting and validity

- R1: WHEN the car crosses the start/finish line forward having
  visited all 8 track sectors during the lap with a lap time above
  the minimum THEN the lap SHALL count: the lap counter SHALL
  advance, the last-lap time SHALL update, and the best-lap time
  SHALL update when the lap beats it.
- R2: WHEN the car crosses the line forward WITHOUT having visited
  all 8 sectors (cutting across ground leaves sectors unvisited) or
  with a lap time at or below the minimum THEN the lap SHALL NOT
  count toward last/best times AND a visible invalid-lap notice
  SHALL appear for a few seconds.
- R3: WHEN the car's nearest-track position jumps discontinuously
  (respawn, menu switch — a step larger than a quarter of the sampled
  centerline) THEN the lap in progress SHALL be marked dirty so the
  next line crossing does not count, AND backward progress along the
  unwrapped centerline SHALL never advance the lap count.
- R4: WHEN the player resets onto the start THEN in-progress lap
  state SHALL clear (progress, visited sectors, wrong-way history
  and warnings, lap counter, current-lap clock) while previously
  recorded lap times SHALL remain undisturbed.
- R5: WHEN the player switches tracks THEN the centerline SHALL
  recalibrate to the new circuit AND all recorded lap times SHALL
  clear, since times from another circuit never apply.

### 4.2 Wrong-way warning

- R6: WHEN the car loses ground along the unwrapped centerline by
  more than the sustained-reverse threshold within the trailing time
  window while moving above the minimum speed THEN the
  wrong-way warning SHALL appear.
- R7: WHEN the wrong-way warning is showing AND the car recovers to
  near-zero net loss over the trailing window THEN the warning
  SHALL clear without player action.

### 4.3 Time display

- R8: WHEN a lap time is absent or not a finite number THEN the
  display SHALL show the placeholder mark, never a numeric
  artifact.
- R9: WHEN a finite time is displayed THEN it SHALL read
  minutes without leading zero, two-digit seconds with leading
  zero, and one decimal — including across the minute rollover
  (same displayed tenth, different text) and the seconds-padding
  boundary.
- R10: WHEN the current-lap clock runs THEN the displayed text
  SHALL change exactly when the displayed tenth changes: no stale
  digit lingering for frames, no skipped digit at rounding
  boundaries.

### 4.4 World-switch delegation (light, in-story)

- R11: WHEN the physics or obstacle layer queries the world through
  the switching wrappers THEN the query SHALL reach the currently
  active world (small or streaming) and reflect track switches, so
  heights, normals, grip, surface identity, and nearby obstacles
  always come from the world the player is driving.
- R12: WHEN the active side has no obstacle sampler THEN obstacle
  queries SHALL report zero nearby obstacles instead of failing,
  AND terrain queries with no active world SHALL fail loudly rather
  than return heights from the wrong world.

### 4.5 Literal-free E2E expectations

- R13: WHEN the launch suite checks anything keyed by content
  identity or order (circuit rotation order, per-circuit badge
  strings, menu car/circuit/camera counts, menu track selection)
  THEN every expectation SHALL be derived from the app's track data
  and live simulation state (track identity, badge text, counts
  read live) instead of literals, AND adding a circuit SHALL NOT
  require editing any expectation.
- R14: WHEN the touch suite checks the control layout THEN the
  expected button presence SHALL be derived from the app's control
  set instead of a literal minimum count, AND adding a control
  SHALL NOT require editing the expectation.
- R15: WHEN the suites assert behavior rather than content (camera
  modes, throttle/steer values, timing and distance thresholds)
  THEN literal assertions SHALL remain: they verify conduct, not
  content, and are explicitly out of the derivation rule (R13–R14).

### 4.6 Runner and lint in the gate

- R16: WHEN the developer runs the standard test command THEN the
  headless unit suite SHALL run with zero new dependencies and
  SHALL cover R1–R12, AND the deterministic gate SHALL run it as a
  blocking step so failing rules fail the gate.
- R17: WHEN the developer runs the standard lint command THEN it
  SHALL check application and script sources under the minimal
  recommended TypeScript rule set, AND the deterministic gate
  SHALL run it as a blocking step — violations fail the gate,
  never warn-and-pass.

### 4.7 Pillars — performance and correctness

- R18: WHEN the simulation advances frames THEN the race-rules
  per-frame work SHALL add no new managed-heap allocations and no
  new hot-path cost: the allocation discipline (D6) SHALL hold and
  the fixed-capacity history behavior (D7) with its acceptance
  parameters (D8) SHALL stay green (RNF-02).
- R19: WHEN the full validation runs THEN the unit suite, the
  headless physics suite, the launch suite, and the touch suite
  SHALL all stay green AND the browser suites SHALL report zero
  console/page errors (RNF-04).

## 5. Acceptance

- Every rule in §4.1–§4.3 is proven by a headless unit test that
  fails if the rule regresses: valid laps count with correct
  last/best, cut and too-short laps invalidate with notice,
  teleports dirty the lap, backward progress never counts, reset
  preserves recorded times, track switch clears them, wrong-way
  triggers and clears per rule, and displayed times format and
  refresh exactly per R8–R10.
- The world-switch wrappers route every query to the active world
  with the specified empty/unset fallbacks (R11–R12); deeper
  rework stays deferred to E3-S6.
- Both E2E suites contain zero content-keyed literals: track
  order, badge strings, menu counts, and touch control counts all
  derive from the app, while behavior assertions keep their
  literals (R13–R15).
- The unit-test command runs dependency-free and headless, the
  lint command checks application and script sources, and both run
  as blocking gate steps (R16–R17).
- No new per-step/per-frame allocations or hot-path work; all
  suites green with zero console/page errors (R18–R19).

## 6. Open questions

None. The stakeholder interview fixed the runner (platform built-in,
zero new dependencies), the lint scope (minimal recommended
TypeScript rules over application and script sources, blocking in
the gate), the derivation scope (all content literals from the app
and live state), the race-rules depth (full: laps, 8-sector/
invalid, wrong-way trigger/clear, reset/setTrack, formatting edges),
and the world-switch depth (light delegation now, full rework in
E3-S6). Pillar constraints (RNF-02 allocation discipline per
D6/D7/D8, RNF-04 green suites) are binding with no open markers.

## 7. Evidence pointers (re-verified in-tree at story start; input for design)

Rules under test (line numbers current as of writing; design SHALL
re-verify):

- Race rules today: `src/world/race.ts` — `fmtTime` placeholder and
  `m:ss.s` format; lap close and validity gate (sectors size, dirty
  flag, minimum time) with invalid-lap notice; teleport-dirty on
  large index jumps; unwrapped progress; wrong-way trigger/clear
  with the speed gate over the fixed-capacity history; `reset`
  preserving recorded times vs `setTrack` clearing them; per-frame
  update and tenth-gated paint.
- World-switch delegates: `src/world/ring/ringWorld.ts` —
  `SwitchableTerrain`/`SwitchableObstacles` active-world routing
  and empty/unset fallbacks.
- E2E content literals: `scripts/launch-check.mjs` — circuit order
  expectation; per-circuit badge-string expectations; menu
  car/circuit/camera count expectations plus the hardcoded track
  pick in menu selection. (Backlog pointer `:431` has drifted; the
  menu-count literals now sit with the road/dirt/camera count
  expectations; car-count derivation from the roster already landed
  in E3-S3 and stays.) `scripts/touch-check.mjs` — touch button
  count literal.
- Gate wiring: `scripts/validate.sh` — the lint and test steps
  already invoke the standard commands when they exist (falling
  back to "no lint configured" / "no tests configured" today);
  `package.json` scripts block — test runs only the headless
  physics suite today; no unit-test command, no lint command.
- Prior-story style reference: `docs/specs/e3-s3-car-pipeline/spec.md`.
