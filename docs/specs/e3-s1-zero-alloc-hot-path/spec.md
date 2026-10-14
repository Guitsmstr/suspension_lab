# E3-S1 — Zero allocations in the hot path · spec

- Story: E3-S1 · RNF-02 real: zero allocations in the hot path (URGENT)
- Status: draft (awaiting stakeholder approval)
- Source of truth: `docs/spec.md` (RNF-02 performance, RNF-04 correctness, RNF-01 determinism)
- Related ADRs: D1 (fixed-step 1/300 s decoupled from render)

## 1. Context and WHY

RNF-02 requires a 60 fps target with zero allocations inside the physics
step, capped substeps, and a max-frame-dt clamp. The shipped product
violates the zero-allocation half: every fixed physics substep allocates
(~3.000 objects/s at 300 Hz), and every rendered frame allocates in the
camera, car visual, ground streaming, minimap, and race-history paths.
These allocations create GC pressure exactly where frame timing is
tightest, risking jank on typical hardware and phones, and no test
enforces the requirement — so regressions land silently.

This story makes the hot path allocation-free and locks it with an
enforcing test, without changing anything the player can feel or see.

## 2. Scope

IN (observable behavior, all driving modes and tracks):

- The fixed physics substep path (suspension, tires, drivetrain torque
  computation and split, brakes, aero, integration, telemetry snapshot).
- The per-frame render path (chase / hood / orbit camera, car visual
  update including hidden suspension arms, streaming ground update,
  minimap draw, race-director update).
- The race wrong-way history window (bounded recent-history behavior).
- A strict enforcing test that fails on hot-path allocation.
- Full behavior preservation (trajectories, handling, HUD, race rules).

OUT:

- New physics features, handling tuning, or visual changes.
- Frame-rate optimizations other than allocation removal (e.g. query
  complexity, draw-call counts — those belong to E3-S2/E3-S5).
- Changes to input, audio, tuning panel, or garage/track switching.

## 3. User stories

- US1 — Enthusiast driver: WHEN I drive flat-out through a bumpy corner
  THEN I SHALL feel the same car as before (identical handling and
  telemetry) WHILE the frame pacing stays smooth because the hot path no
  longer pressures the garbage collector.
- US2 — Developer tuning the model: WHEN I change a setup slider or car
  preset THEN I SHALL observe identical trajectories for identical inputs
  (within float tolerance) AND a green enforcing test proving the hot path
  still allocates nothing.

## 4. Requirements (EARS)

### 4.1 Physics substep — zero allocations

- R1: WHEN the simulation advances one fixed physics substep under any
  combination of throttle, brake, steer, handbrake, reverse, gear shift,
  surface, and obstacle contact THEN THE SYSTEM SHALL perform zero
  managed-heap allocations in the substep path.
- R2: WHEN the drivetrain computes rpm, gear, drive torque, and engine
  braking during a substep THEN THE SYSTEM SHALL report the results
  WITHOUT allocating per-substep result containers.
- R3: WHEN drive or engine-brake torque is split across the wheels of an
  axle during a substep THEN THE SYSTEM SHALL deliver all four wheel
  values WITHOUT allocating per-substep containers.
- R4: WHEN brake torques are derived per wheel during a substep THEN THE
  SYSTEM SHALL produce all four wheel values WITHOUT allocating
  per-substep containers.

### 4.2 Per-frame render — zero allocations

- R5: WHEN one frame is rendered in chase, hood, or orbit camera mode
  THEN THE SYSTEM SHALL perform zero managed-heap allocations in the
  camera path.
- R6: WHEN one frame of the car visual is updated WHILE the suspension
  linkage visuals are hidden THEN THE SYSTEM SHALL perform zero
  managed-heap allocations for the hidden linkage work.
- R7: WHEN one frame of the car visual is updated WHILE the suspension
  linkage visuals are visible THEN THE SYSTEM SHALL perform zero
  managed-heap allocations in the linkage update.
- R8: WHEN one streaming-ground update runs for a frame (build-budgeted
  tile streaming plus release of distant tiles, excluding the bounded
  cost of newly built tile geometry itself) THEN THE SYSTEM SHALL perform
  zero managed-heap allocations for candidate bookkeeping, ordering, and
  per-frame callbacks in that update.
- R9: WHEN one minimap draw runs for a frame THEN THE SYSTEM SHALL
  perform zero managed-heap allocations in the minimap path.

### 4.3 Race history — bounded, allocation-free

- R10: WHEN the race director records per-frame progress samples THEN THE
  SYSTEM SHALL retain only a fixed-capacity recent window: once full, the
  oldest sample is overwritten, and the stored history NEVER grows beyond
  its capacity no matter how long the session runs.
- R11: WHEN the wrong-way warning is evaluated THEN THE SYSTEM SHALL
  detect sustained reverse progress over the required recent window
  exactly as before (same trigger and clear thresholds), using only the
  bounded history from R10.

### 4.4 Enforcement — strict smoke test

- R12: WHEN the enforcing smoke test runs a configured number N of
  physics substeps followed by a configured number M of full frames
  (covering all camera modes and the race-history window) THEN THE TEST
  SHALL FAIL if any hot-path allocation covered by R1–R11 occurs.
- R13: WHEN the enforcing smoke test runs THEN IT SHALL exercise gear
  shifts, reverse engagement, all three camera modes, hidden and visible
  suspension visuals, ground streaming movement, minimap draws, and a
  wrong-way window rollover, so that every allocation site in scope is
  actually executed.

### 4.5 Parity and pillars — no observable change

- R14: WHEN identical inputs (including car, track, setup, and input
  sequence) are simulated before and after this story THEN THE RESULTING
  trajectories, wheel/gear/rpm telemetry, lap times, and wrong-way
  decisions SHALL be identical within float tolerance — no observable
  physics or handling change.
- R15: WHEN the full validation runs THEN `pnpm test`,
  `pnpm check:launch`, and `pnpm check:touch` SHALL stay green AND the
  launch suite SHALL report zero console/page errors (RNF-04).
- R16: WHEN the game runs its normal per-frame loop THEN the existing
  fixed-step behavior SHALL be preserved: fixed 1/300 s physics steps
  decoupled from render, capped substeps per frame, and a max-frame-dt
  clamp (RNF-02, RNF-01).

## 5. Acceptance

- The R12 smoke test exists, runs the N-substep/M-frame workload from
  R13, and fails if any R1–R11 allocation is reintroduced.
- Trajectories and race outcomes are unchanged within float tolerance
  (R14); the RNF-04 suites are green with zero console errors (R15).
- Frame pacing is at parity or better; nothing in this story may trade
  correctness or determinism for speed (RNF-02/RNF-04, RNF-01).

## 6. Open questions

None. The stakeholder interview fixed scope (full hot path: physics
substep plus per-frame render), enforcement (strict failing smoke test
over N substeps/frames), race history (fixed-capacity overwrite-oldest
semantics), and parity (100% behavior preservation within float
tolerance). Thresholds left open on purpose — the exact N/M counts and
the float-tolerance value are acceptance parameters for the design phase,
not ambiguities in WHAT is required.
