# E3-S2 — Spatial index for small-world surface queries · spec

- Story: E3-S2 · Spatial index for small-world surface queries (URGENT)
- Status: draft (awaiting stakeholder approval)
- Source of truth: `docs/spec.md` (RNF-01 determinism, RNF-02 performance, RNF-04 correctness)
- Related ADRs: D1 (fixed-step 1/300 s decoupled from render), D3 (analytic terrain shared by physics and mesh), D6 (hot-path allocation discipline)

## 1. Context and WHY

Every small-world surface question currently scans every road sample in
the world (~500 samples across all tracks): each fixed physics substep
needs about nine such answers (grip factor per wheel, surface kind per
wheel, surface kind under the car center) at 300 Hz — on the order of
one to two million sample-distance checks per second. Every new track
adds more samples, so the per-substep cost grows with content that has
nothing to do with where the car is driving.

This threatens RNF-02 (60 fps target, bounded per-substep cost) while
delivering no gameplay value: the answers are identical to what a
bounded lookup would return. This story bounds the per-substep query
cost, answers each position once per substep, and locks the improvement
with a strict enforcing test — without changing any surface the player
can feel or see.

## 2. Scope

IN (observable behavior, small-world tracks only, all cars and driving modes):

- The per-substep surface answers the physics needs: grip factor under
  each wheel, surface kind under each wheel, surface kind under the car
  center (HUD/telemetry).
- A single consistent per-position answer (kind + grip factor together).
- Elimination of repeated full-scan work for the same position within
  one substep (four wheels plus center).
- A strict enforcing smoke test that counts sample-distance evaluations
  per substep and fails over budget, evidencing before/after improvement.
- Full surface parity: byte-identical answers at every position.

OUT:

- Ring-world (Nordschleife) surface behavior: untouched, no observable change.
- Terrain heights: the height source stays the single analytic function (RNF-03); this story touches surface answers only, never heights.
- New surfaces, new tracks, handling tuning, or visual changes.
- Input, audio, tuning panel, garage/track switching, or race rules.

## 3. User stories

- US1 — Enthusiast driver: WHEN I drive across asphalt, dirt, grass,
  paddock, and whoops zones THEN I SHALL feel and see exactly the same
  grip, handling, and surface badge as before WHILE the frame pacing
  stays smooth because surface queries no longer scale with content.
- US2 — Developer adding a track: WHEN a new track adds more road
  samples THEN the per-substep surface cost SHALL NOT grow linearly with
  the total sample count, AND a green enforcing test SHALL prove the
  per-substep budget still holds.

## 4. Requirements (EARS)

### 4.1 Scope — small worlds only

- R1: WHEN driving on any small-world track or querying any small-world
  position THEN THE SYSTEM SHALL answer from the bounded small-world
  path, AND WHEN driving the ring world THEN surface behavior SHALL
  remain exactly as before (ring path untouched).

### 4.2 Unified single answer per position

- R2: WHEN the simulation or telemetry needs the surface at one ground
  position THEN THE SYSTEM SHALL provide the surface kind AND its grip
  factor from a single evaluation, as one consistent pair — never two
  independent full scans for the same position.
- R3: WHEN the grip factor is read for a position THEN IT SHALL equal
  the fixed table lookup on the resolved kind (asphalt 1.0, dirt 0.6,
  grass 0.4): the table values themselves SHALL NOT change.

### 4.3 No repeated work within one substep

- R4: WHEN several surface needs arise for the same wheel or center
  position within one fixed physics substep (grip + kind at one wheel,
  kind at center) THEN THE SYSTEM SHALL evaluate that position once and
  reuse the answer for the rest of the substep — repeated needs at the
  same position SHALL NOT repeat full-scan work.
- R5: WHEN the next fixed physics substep begins THEN all per-position
  answers from the previous substep SHALL be treated as stale: a car
  that moved onto a new surface SHALL observe the new surface in the new
  substep.

### 4.4 Bounded cost — strict enforcing test

- R6: WHEN the simulation advances one fixed physics substep THEN THE
  SYSTEM SHALL perform no more than a fixed budget of sample-distance
  evaluations in that substep, AND the per-substep cost SHALL NOT grow
  linearly with the total number of road samples (adding tracks SHALL
  NOT proportionally raise the cost). The exact budget number is an
  acceptance parameter fixed in the design phase.
- R7: WHEN the enforcing smoke test runs a representative driving
  workload (covering asphalt, dirt, grass, paddock, whoops, and overlap
  zones, exercising per-wheel grip, per-wheel kind, and center kind)
  THEN THE TEST SHALL count sample-distance evaluations per substep AND
  SHALL FAIL if any substep exceeds the R6 budget. The test SHALL report
  the counts so the before/after improvement is evidenced.

### 4.5 Parity — first-match priority preserved exactly

- R8: WHEN the surface is resolved at any ground position THEN THE
  SYSTEM SHALL return exactly the same kind as the legacy linear scan
  at that position — identical answers everywhere, including overlaps
  and exact ties. Nearest-sample semantics are expressly forbidden.
- R9: WHEN several road samples cover the same position THEN THE
  WINNING sample SHALL be the first match in array order (existing road
  priority: overlapping dirt never steals asphalt it shares with a road
  sample). The full fallback order SHALL be preserved exactly: road
  samples in array order first, then the paddock disc, then the whoops
  band, else grass.

### 4.6 Pillars — no observable change beyond speed

- R10: WHEN the simulation advances fixed physics substeps THEN THE
  SYSTEM SHALL perform zero managed-heap allocations in the surface
  query path within the substep (allocation discipline per D6).
- R11: WHEN the game runs its normal per-frame loop THEN the existing
  fixed-step behavior SHALL be preserved: fixed 1/300 s physics steps
  decoupled from render, capped substeps per frame, and a max-frame-dt
  clamp (RNF-02, RNF-01). Terrain heights SHALL remain the single
  analytic source for physics and mesh (RNF-03, D3).
- R12: WHEN the full validation runs THEN `pnpm test`,
  `pnpm check:launch`, and `pnpm check:touch` SHALL stay green AND the
  launch suite SHALL report zero console/page errors (RNF-04).

## 5. Acceptance

- The R7 smoke test exists, exercises all query kinds across all
  surface zones, counts per-substep evaluations, reports before/after
  numbers, and fails on any R6 budget breach.
- Surface answers are identical to the legacy scan at every probed
  position including overlaps and ties (R8–R9); grip values unchanged (R3).
- Per-substep cost no longer scales with total sample count (R6);
  substep surface queries allocate nothing (R10); fixed-step, heights,
  and the RNF-04 suites are intact (R11–R12).

## 6. Open questions

None. The stakeholder interview fixed scope (small-world samples only,
ring untouched), unification (one per-position answer carrying kind +
grip), repetition (evaluate once per wheel/center position per substep,
stale every substep), enforcement (strict failing smoke test over a
fixed per-substep budget), and parity (exact first-match-by-priority
answers including ties, never nearest-sample). The per-substep budget
number is left open on purpose — it is an acceptance parameter for the
design phase, not an ambiguity in WHAT is required.
