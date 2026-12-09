# E2-S8 — Suzuki Jimny, 4th car · tasks

- Story: E2-S8 · Suzuki Jimny JB74 (4th car)
- Branch: `feat/e2-s8-suzuki-jimny` (the whole story lives on it; `git merge --no-ff` into `main` at converge)
- Approved basis: `docs/specs/e2-s8-suzuki-jimny/spec.md` (R1–R71, checks J1–J27) and `design.md` (§§0–16, verification map §14). ADRs D21–D28.
- Source of truth: `docs/spec.md` (RNF-01, RNF-02, RNF-04, RNF-05)
- Status: **approved by stakeholder 2026-12-08**
- Every task is one conventional commit and ends with `./scripts/validate.sh` (fix before moving on).
- **Parity line.** From T2 on, every task that touches `src/vehicle/`, `src/audio/` or the physics scripts ends with this check (design §10):
  - `E2S2_PARITY` (Tesla, 4x4), the D8 GOLDEN and `E2S8_KWID_PARITY` (T1) reproduce **bit-exactly**;
  - the Kwid K1–K22 printed values equal the T1 snapshot;
  - heap Δ = 0 B × 3 reps for the D8 Tesla and K22 Kwid workloads, plus the Jimny workload once T16 adds it.
  
  No fixture is ever re-captured (R66). A parity failure is a bug in the task, not a fixture to update.
- Model tiers: `[haiku]` mechanical/bookkeeping · `[sonnet]` routine code · `[opus]` Blender/3D or hard physics.
- Evidence is quoted from tooling output (README rule), never paraphrased.

## Waves

| Wave | Tasks | Notes |
|---|---|---|
| W0 | T1 | Kwid golden, before any `src/` change |
| W1 | T2 · T3 [P] | T3 is Blender/`scripts/jimny_build.py` only |
| W2 | T4 · T5 [P] · T6 [P] | T6 follows T3 (one Blender instance) |
| W3 | T7 | Jimny enters the roster |
| W4 | T8 | Rigid axles |
| W5 | T9 · T10 [P] | T10 follows T3 + T6 + T8 |
| W6 | T11 · T12 [P] | T12 follows T5 + T7 + T10 (`launch-check.mjs`) |
| W7 | T13 | Aids |
| W8 | T14 | UI, HUD, input, touch |
| W9 | T15 | Calibration |
| W10 | T16 | Determinism, allocation, cost, final parity |
| W11 | T17 | Full gate |
| W12 | T18 | ADR/backlog bookkeeping, validator and functional-review hand-off |

`[P]` tasks in one wave touch disjoint file sets, with two exceptions:
- `src/vehicle/cars.ts`: each task edits only its own named block of the Jimny entry (`visual`, `engineAudio`, `engine`/`transfer`).
- `scripts/physics-smoke.ts`: each task adds its own clearly delimited J-section.

Rebase conflicts in those files are mechanical.

**Blender tasks (T3, T6) and git.** `.blend` and `.blend1` files are gitignored (D12): the authoring sources live untracked in the main checkout's `modeling/cars/`. The rules for these tasks:
- **Checkout.** They run in the main checkout, never in a worktree, using the user's live Blender through the MCP.
- **What they commit.** Their deterministic build scripts, their `tasks.md` tick and the evidence they quote. The shipped GLBs are committed by T10.
- **Order.** They run one at a time (T3 → T6), because they share one Blender instance.

## Coverage mapping (R → tasks)

| Requirement | Tasks |
|---|---|
| R1–R4 engine | T7, T15 |
| R5–R8 gearbox, shifts, reverse | T7, T9, T15 |
| R9–R11 inertias, performance, drag | T7, T15 |
| R12–R20 transfer, modes, gating, notices, state | T9, T14 |
| R21 4L idle governor and engine braking | T11, T15 |
| R22 climbing | T9, T15 |
| R23 open differentials | T4, T7 |
| R24–R26 mass, geometry, wheels | T7 |
| R27–R31 rigid axles, opt-in, housings, travel, articulation | T4, T8, T15 |
| R32–R37 ride, roll, steering, grip, rollover, rough road | T4, T8, T15 |
| R38–R39 brakes | T7, T15 |
| R40–R47 aids (LSD, ESP in 4L, HHC, HDC, toggles, indicators, isolation) | T13, T14, T15 |
| R48–R55 visual (incl. visible axles, D28) | T3, T6, T10 |
| R56–R58 audio | T5, T12 |
| R59–R61 tach, garage copy | T7, T12, T14 |
| R62–R63 params, driveBias hiding | T14 |
| R64–R67 determinism, allocations, parity, cost | T1, every `src/` task's parity line, T16 |
| R68–R69 suites to 4 cars | T7, T10, T12, T14, T17 |
| R70–R71 docs/spec.md amendment, ADRs, gate | T17, T18 |

## Tasks

### W0

- [x] **T1 — Kwid golden on the unchanged tree** `[sonnet]` · `41f1f96`
  - Files:
    - `scripts/physics-smoke.ts`: extend `--capture-parity` to the Kwid, and add an assertion block that reads the new fixture;
    - `scripts/fixtures/e2s8-parity.ts` (new, generated): `E2S8_KWID_PARITY`.
  - Work (design §10 item 1):
    - Kwid on flat and world terrain, the same six sequences as `E2S2_PARITY`, at 1 s checkpoints, plus the K20 gauntlet hash list.
    - Also snapshot the printed K1–K22 values from this run into the fixture.
    - Capture twice; the two outputs must be byte-identical. Record the provenance (commit `bc1f1f3`, date, command) in the fixture header.
    - `E2S2_PARITY`, `E2S2_KWID_BASELINE` and the D8 GOLDEN are untouched.
  - Covers: R66, J26 (basis).
  - Evidence:
    - both capture outputs quoted, and their diff empty;
    - `pnpm test` green with the new block;
    - `git diff --stat` shows no `src/` change.
  - Commit: `test(e2-s8): record pre-story Kwid parity golden and K-series snapshot`

### W1

- [x] **T2 — Data model and legacy transcription** `[opus]` · `d96af7b`
  - Files:
    - `src/vehicle/cars.ts`: types `TravelSpec`, `RigidAxleSpec`, `DifferentialSpec`, `TransferSpec`, `EngineSpec.idleGovernor`, `TireSpec.surfaceGrip`, `AidsSpec.hdc`, `CarSpec.chassis`, `CarSpec.transfer`, `visual.blackRoof`, and the optional `EngineAudioSpec.synth` fields; exported `LEGACY_TRAVEL`, `LEGACY_RIGID`, `LEGACY_DIFF`;
    - `src/vehicle/suspension.ts`: export the travel constants so `LEGACY_TRAVEL` references the same numbers.
  - Work (design §2.1):
    - The Tesla, the 4x4 and the Kwid get the legacy values by reference: `rigid {null, null}`, `transfer null`, `idleGovernor null`, `surfaceGrip null`, `hdc null` (the Kwid too), `translationalMass 'sprung'`, `blackRoof false`.
    - Types and data only: no physics code reads the new fields yet.
  - Covers: R28, R62 (foundation).
  - Evidence: parity line; `pnpm typecheck`.
  - Commit: `refactor(vehicle): per-car travel, rigid-axle, differential and transfer data with legacy values`

- [x] **T3 [P] — Blender: procedural Jimny body** `[opus]` · `65069c9`
  - Self-contained brief for a fresh agent with the Blender MCP. Start with `get_addon_status` and `get_scene_info`.
  - **Files:**
    - `scripts/jimny_build.py` (new, committed): deterministic. Run via `execute_blender_code` or `blender -b --python`, it wipes and rebuilds the scene from scratch.
    - `modeling/cars/jimny.blend` (new, gitignored).
    - No `src/` change.
  - **Read first:**
    - design §9.1–9.3 and §3.6;
    - spec R48–R51 and R55;
    - research "Dimensions" and "Visual cues";
    - the E2-S2 frame precedent in `docs/specs/e2-s2-kwid-realism/tasks.md` T13 evidence and in `scripts/kwid_wheels_export.py`.
  - **Frame:**
    - Blender frame as in the Kwid body: X width, −Y forward, Z up. The origin is the settled CoM; the ground is at z = −0.65.
    - The glTF export (+Y up) must give the game frame: X width, Y up, +Z forward. Prove it with a trial export to the scratchpad.
    - Axle lines are 1.0125 m ahead of and 1.2375 m behind the CoM (front share 0.55, wheelbase 2.25).
  - **Dimensions (± 3 %, R48):**
    - length 3.480 m without the spare, 3.645 m with it;
    - width 1.645 m without mirrors; height 1.720 m;
    - wheelbase 2.250 m; track 1.40 m;
    - overhangs ≈ 0.60 m front, ≈ 0.63 m rear (sum 1.23 m);
    - the bumper corners and mid-frame low point sit on the 37° approach, 28° breakover and 49° departure lines from the tyre contact patches (tyre radius 0.3465 m).
  - **Arches:** the inner clearance above each hub is ≥ 0.48 m (tyre 0.3465 + bump 0.11 + 0.025).
  - **Build:**
    - the steps in design §9.2 items 1–6 and 8, as quad-based geometry with controlled bevels;
    - no `generate_3d`, no imported assets.
  - **Material zones (exact names):**
    - `Paint`: Jungle Green; record its sRGB value for `cars.ts` `visual.paint`.
    - `Roof`: the roof panel only, exported in the Paint colour; T10 recolours it when `visual.blackRoof`.
    - `Black`: flares, bumpers, grille, skid plate, door handles, spare cover.
    - `Glass`, `Lamp`, `LampRed`.
  - **Budget:** body ≤ 50 k triangles; trial export ≤ 1.0 MB (the total budget, 1.6 MB, is shared with T6).
  - **Provenance (R50):** put a `LEEME` text block in the `.blend` and a header in `jimny_build.py` stating authorship (procedural, this project), the date and that no third-party geometry is used.
  - **Look acceptance (R49, R55):** `look` material previews from the front, front ¾, side, rear ¾ and rear. Each of cues 1–9 must be recognisable:
    1. boxy two-box body: flat sides, flat roof, upright windscreen;
    2. two round headlamps;
    3. a black grille with five vertical slots;
    4. a flat clamshell bonnet;
    5. black fender flares on all four arches, and black bumpers;
    6. roof drip rails;
    7. a 3-door body (one side door per side);
    8. a side-hinged rear door with a full-size spare and a half cover;
    9. rear lamps in the rear bumper.
    
    There must be no text, badge, emblem or logo anywhere. Cue 10 (the wheels) is T6.
  - Covers: R48, R49 (cues 1–9), R50, R51 (paint and roof zones).
  - **Evidence:**
    - a background read-back of the saved file quoted (length, width, height, wheelbase, overhangs, approach/breakover/departure angles, triangle count, material list);
    - the trial-export bounds and size;
    - the `look` set.
  - Commit: `feat(assets): procedural Jimny body build script with material zones`
  - Evidence (2026-12-08):
    - Tooling: the Blender MCP was unreachable (Blender not running, and the addon on disk is outdated: "expected protocol 19"). The build therefore ran headless, which the brief allows: `Blender 5.0.1 -b --factory-startup --python scripts/jimny_build.py -- --blend modeling/cars/jimny.blend --export <scratchpad>/jimny_body_trial.glb`. The `look` set was replaced by headless EEVEE renders of the saved file (front, front ¾, side, rear ¾, rear and a grille close-up; scratchpad only).
    - Blend frame: X width (+X = the car's left), −Y forward, Z up, origin at the CoM, ground z −0.65; axle lines y −1.0125 / +1.2375. The `LEEME` text and an embedded copy of `jimny_build.py` are in the blend.
    - Background read-back of the saved file (`-b modeling/cars/jimny.blend --python scripts/jimny_build.py -- --readback`):
      `READBACK length (no spare) 3.4935  with spare 3.7040` ·
      `READBACK width over flares (no mirrors) 1.6450  with mirrors 1.8500` ·
      `READBACK height 1.7200` ·
      `READBACK wheelbase 2.2500  overhang front 0.6060 rear 0.6375 (sum 1.2435)` ·
      `READBACK approach 38.22 deg  breakover 28.89 deg (low point y -0.100 h 0.2805)  departure 49.07 deg (bumper)  47.75 deg (incl. spare)` ·
      `READBACK triangles 9434  objects 15` ·
      `READBACK materials ['Black', 'Glass', 'Lamp', 'LampRed', 'Paint', 'Plate', 'Roof', 'Tyre']` ·
      `READBACK Paint sRGB #475E37`.
      All dimensions are within R48 ± 3 % (length +0.4 %, with the spare +1.6 %). The angles are measured from the contact patches, over body vertices beyond the tyre footprints. The bumper corners sit on the 37° / 49° lines (the indicators and plate stand 6 mm proud). The transfer skid is the 28° mid-frame low point (h 0.2805 = 1.125 · tan 14°).
    - Arches: a superellipse (n = 3), half-length 0.50, top 0.50 above the hub (≥ 0.4815). Black wheel wells from boolean cutters (front from |x| 0.40 for steering sweep, rear from 0.50). Flares reach |x| 0.8225.
    - Trial export (scratchpad; `export_yup`, no texcoords, normals on, apply): `jimny_body_trial.glb 333916 bytes`, `bounds x -0.9250..0.9250  y -0.3695..1.0700  z -2.0855..1.6185`, all nodes identity, NORMAL + POSITION only, no images, `KHR_materials_clearcoat` on Paint and Roof. Front is +Z and the ground is y −0.65, so this is the game frame with no transform. Nodes: `Body, Cabin, Bonnet, Grille, Lamps, BumperFront, BumperRear, Underbody, Flares, Glass, Trim, DripRails, Plates, Spare, SpareCover`.
    - Material zones:
      - `Paint`: Jungle Green, sRGB #475E37, for `visual.paint`.
      - `Roof`: the roof panel plus the drip rails, in the Paint colour.
      - `Black`: flares, bumpers, grille, skid plates, frame, mirrors, handles, hinges, seals, B-pillars and the spare cover.
      - `Glass`, `Lamp` and `LampRed`.
      - Two additions beyond the brief's list: `Plate` (blank plates, no text) and `Tyre` (the spare's A/T tyre, from the same `tyre_geometry` that T6 uses).
    - Cues 1–9 are visible in the renders:
      - boxy two-box body with an upright 19.5° windscreen;
      - two round headlamps;
      - a black grille with five vertical slots;
      - a clamshell bonnet slab whose skirts overlap the fenders;
      - black flares on all four arches, plus black bumpers;
      - drip rails;
      - one door per side;
      - a side-hinged tailgate (hinges on the right) carrying the full-size spare under a half cover;
      - vertical rear lamps in the rear bumper.
      
      There is no text, badge or emblem.
    - Note for T8/T10: the spare is the true rear low point at 47.8° (the bumper alone gives 49.1°). The body-fixed `chassisContacts` from §3.6 should include a spare-bottom point if J13 must hold at 49° on visuals.

### W2

- [x] **T4 — Per-car travel, differential, surface grip and translational mass hooks** `[opus]` · `d0f9047`
  - Files:
    - `src/vehicle/vehicle.ts`: bake `diffFront`/`diffRear`, travel and capability booleans on `setCar`; pass `lockFactor` explicitly into the four `splitAxleTorqueInto` calls (`:830-860`); add the `surfaceGrip` μ branch (`:900-904`) and the `translationalMass` integration branch;
    - `src/vehicle/suspension.ts`: `stopForceFor(s, travel)`, same expression shape.
  - Work (design §3.5, §3.7, §5): data-only refactors behind legacy-identity values. The independent-corner clamp reads the baked legacy limits. There is no rigid-axle code yet.
  - Covers: R23, R30, R34 (plumbing), R66.
  - Parity: **parity line** (the critical one: legacy values must give bit-identical arithmetic). Also Layer A scan clean.
  - Commit: `refactor(vehicle): per-car differential lock, travel limits, surface grip and translational mass`

- [x] **T5 [P] — Audio: generalised synth spec and per-car wave cache** `[sonnet]` · `86d6f3e`
  - Files: `src/audio/gameAudio.ts` (read the optional synth fields with defaults equal to `FIRING_HARMONICS`, 1.15, 1/3, 600, 0.6, 3000 and 1; cold `Map` wave cache; `setPeriodicWave` on `setCar`; factor out `buildSynthChain(ctx: BaseAudioContext, spec, dest)`).
  - Work (design §7): the Kwid spec omits the new fields, so its per-frame values are the same doubles as today.
  - Covers: R57, R58 (mechanism).
  - Evidence:
    - the existing audio unit tests are unchanged and green;
    - a new unit test shows the Kwid wave coefficients and per-frame `engineRate`/filter values equal the pre-change constants;
    - the parity line holds (`gameAudio.update` stays in the Layer A regions).
  - Commit: `refactor(audio): data-driven synth harmonics, sub-order, filter and loop mix`

- [x] **T6 [P] — Blender: A/T wheels and visible axles** `[opus]` · `96d93a4`
  - Self-contained brief for a fresh agent with the Blender MCP. It runs after T3, in the same Blender instance.
  - **Files:**
    - `scripts/jimny_wheels_build.py` (new, committed, deterministic);
    - `modeling/cars/jimny_wheels.blend` (new, gitignored).
  - **Read first:**
    - design §9.2 item 7, §9.3 and §9.5;
    - the Kwid wheel contract in `docs/specs/e2-s2-kwid-realism/tasks.md` T15 evidence;
    - `scripts/kwid_wheels_export.py`.
  - **Frame:** the same as the Kwid wheels file: X length (+X forward), Y width (+Y left), Z up. The origin is the CoM, the ground is at z = −0.65, and the axle runs along Y. Hubs:
    - x = +1.0125 (front) and −1.2375 (rear);
    - y = ±0.70;
    - z = −0.315 (loaded radius 0.335).
  - **Wheel (R26, R34, cue 10):**
    - 195/80 R15: outer radius 0.3465, bead radius 0.1905, width 0.195;
    - a steel wheel with lugs;
    - an A/T tread: two staggered rows of blocks plus shoulder lugs, as geometry, with tall sidewalls;
    - ≤ 8 k triangles per wheel.
    
    Nodes `Wheel_FL/FR/RL/RR` (tyre) and `Hub_FL/FR/RL/RR` (rim), as in the Kwid contract. The rim's max radius equals the bead.
  - **Axles (D28):**
    - nodes `Axle_F` and `Axle_R`, each with its origin at the axle centre on the hub line;
    - a tube of radius 0.04 m (front) / 0.045 m (rear) spanning hub to hub minus the wheel offset;
    - a differential housing at `housingX` +0.12 (front) / 0 (rear), with its bottom 0.125 m below the axle centre (ground clearance 0.21 m at static ride);
    - ≤ 1.5 k triangles each.
  - **Materials (exact names):** `Tyre`, `Rim`, `AxleBlack`. No text, logos or brand lettering on the tyre sidewalls.
  - **Budget:** trial export ≤ 0.6 MB, so that body + wheels ≤ 1.6 MB.
  - **Fit check:** against the T3 body (rotated into this frame, not saved), the tyre top at full bump must stay ≥ 0.025 m below the arch. Each tyre's outer face must sit inside the flare's outer face.
  - **Look acceptance:**
    - one wheel from the front, tread and ¾ views;
    - wheels plus axles under the T3 body from a low side camera and a low rear camera;
    - the axle tube visually reaches both hubs and the housing reads as a differential "pumpkin".
  - **Provenance:** a `LEEME_wheels` text block plus the script header (as in T3).
  - Covers: R26 (visual), R49 cue 10, R50, D28 (geometry).
  - **Evidence:** a background read-back quoted (hub positions, radii, width, triangle counts per node, material lists, housing-bottom offset), the trial-export size and the `look` set.
  - Commit: `feat(assets): procedural Jimny A/T wheels and rigid-axle meshes`
  - Evidence (2026-12-08):
    - Tooling: the build ran headless, as in T3 (the MCP was unreachable): `Blender 5.0.1 -b --factory-startup --python scripts/jimny_wheels_build.py -- --blend modeling/cars/jimny_wheels.blend --export <scratchpad>/jimny_wheels_trial.glb`. The tyre comes from the shared `tyre_geometry` in `scripts/jimny_build.py`, and the spare uses the same builder. The `LEEME_wheels` text and an embedded copy of the script are in the blend.
    - Blend frame: X length (+X forward), Y width (+Y = the car's left), Z up, origin at the CoM, ground z −0.65, axles along Y.
    - Background read-back of the saved file (`-b modeling/cars/jimny_wheels.blend --python scripts/jimny_wheels_build.py -- --readback --fit modeling/cars/jimny.blend`):
      - `READBACK Wheel_FL  origin (1.0125, 0.7, -0.315)  Rmax 0.3465  Rmin 0.1905  width 0.1950  tris  3384  mats ['Tyre']`. FR, RL and RR are identical at (1.0125, −0.7), (−1.2375, ±0.7), all at z −0.315.
      - `READBACK Hub_FL    origin (1.0125, 0.7, -0.315)  Rmax 0.1905  Rmin 0.0000  width 0.1540  tris  1268  mats ['Rim']`. The rim's max radius equals the bead.
      - `READBACK Hub_FL face towards -Y (inward)`, `Hub_FR face towards +Y (inward)` (RL and RR the same). This is the Kwid convention: the loader flips the face outward.
      - `READBACK Axle_F    origin (1.0125, 0.0, -0.315)  span y -0.6650..0.6650  bottom 0.1250 below centre (at y 0.120)  ground clearance 0.2100  tris   708  mats ['AxleBlack']`.
      - `READBACK Axle_R    origin (-1.2375, 0.0, -0.315)  span y -0.6650..0.6650  bottom 0.1250 below centre (at y 0.000)  ground clearance 0.2100  tris   708  mats ['AxleBlack']`.
      - `READBACK total tris 20024`, so a wheel is 4652 triangles (≤ 8 k).
    - Wheel: a 195/80 R15 A/T tyre with two staggered rows of centre blocks (32 pitches) and alternating long/short shoulder lugs that wrap onto the tall sidewall. No sidewall lettering. The steel wheel has a stamped disc with six through-vents (the brake drum shows through), a hub boss and five lug nuts on the 139.7 mm PCD.
    - Axles: the tube (r 0.04 front / 0.045 rear) runs to |y| 0.635, then the knuckle or axle end and a drum/backing plate reach |y| 0.665, inside the rim cavity. The housing is a squashed sphere with a cover (the front faces forward, the rear backwards), a pinion snout and a yoke flange. `housingX` is lateral (design §2.1), so the front housing sits at +Y 0.12 here (the car's left, = game +X).
    - Fit check against the T3 body (loaded and rotated into this frame, not saved):
      - `READBACK FIT FL bump 0.100: min body radius in tyre band 0.4000  clearance 0.0535  arch top above tyre top 0.0535  tyre outer |y| 0.7975 vs flare 0.8225`;
      - `READBACK FIT RL bump 0.110: min body radius in tyre band 0.3900  clearance 0.0435 ...` (FR and RR the same).
      
      Every clearance is ≥ 0.025, and each tyre's outer face is inside the flare.
    - Trial export (scratchpad; default settings as in `kwid_wheels_export.py`): `jimny_wheels_trial.glb 580660 bytes` (≤ 0.6 MB), materials `['Tyre', 'Rim', 'AxleBlack']`, no images. With the body's 333 916 B the total is 914 576 B (≤ 1.6 MB).
    - Look set (headless EEVEE renders, scratchpad only, with rims rotated 180° to emulate the loader's flip): one wheel from the front, the tread and ¾; the car with wheels and axles from front ¾, rear ¾, side, a low side camera, a low rear camera and from below. The tube visibly reaches both hubs, and the housings read as differential pumpkins.
    - For T10: `kwid_wheels_export.py` exports only `Wheel_*`/`Hub_*`; `jimny_export.py` must also keep `Axle_F`/`Axle_R` with their origin on the axle centre, not re-centred on the bounding box (the housing makes the box asymmetric).

### W3

- [x] **T7 — Jimny roster entry and base data** `[opus]` · `2ad63fd`
  - **Files:**
    - `src/vehicle/cars.ts`: `CarId` gets `'jimny'`; `CAR_ORDER` gets `'jimny'` last; the Jimny entry with the design §2.2 data for mass, geometry, wheels, engine curve (§4.1), gearbox, brakes, tyre, preset, `differential {0, 0}`, `hud`, `name`, `badge` and `blurb` (R61 Spanish copy), and `engineAudio` with the Kwid synth for now. For now it also has `rigid {null, null}`, `transfer null`, `aids` as the Kwid's with `hdc null`, and a `visual` placeholder `bodyBuilder: 'offroad'` with no `shellChain`.
    - `scripts/physics-smoke.ts`: the 3-car roster assertion (`:2013`) becomes 4.
    - `scripts/launch-check.mjs`: `CAR_MODEL_URLS` gets `jimny: []`.
  - **Work (design §2.2, §4.1, §8.5):**
    - cold read-back checks J1 (ratios, mass, wheelbase, track, radius, no shared objects with other cars) and J2 (engine sweep);
    - J3 and J5 are measured but not asserted (calibration is T15).
  - Covers: R1–R7, R10, R23–R26, R38, R59–R61, R68.
  - **Evidence:** J1 and J2 output quoted; the parity line; `pnpm check:launch` shows a roster of 4 and zero console errors.
  - Commit: `feat(e2-s8): add Suzuki Jimny to the garage with OEM powertrain data`

### W4

- [x] **T8 — Rigid-axle model** `[opus]` · `beea5c2`
  - **Files:**
    - `src/vehicle/vehicle.ts`: the `stepRigidAxles` pre-pass; per-corner scratch arrays; the `rigid` corner branch reusing `fTz`, `F_sus` and `groundY`; road-relative camber; the pivoting travel clamp; housing contacts and `applyObstacleContacts`;
    - `src/vehicle/cars.ts`: the Jimny `suspension` block with rigid, travel and kinematics data (§2.2), `chassisContacts` (§3.6) and `translationalMass 'total'`;
    - `scripts/physics-smoke.ts`: the J11–J14 and J18 sections plus the "Visual sincronizado" range;
    - `scripts/zero-alloc-scan.ts`: a `stepRigidAxles` region.
  - **Work (design §3.1–3.8):**
    - **Legacy path:** corners without a rigid axle run today's statements verbatim behind the baked boolean.
    - **Ramp sampler:** add `RampSampler` (test-only).
  - **Covers:** R27–R33, R37, J11–J14, J18 (bands checked; final tuning in T15).
  - **Parity:** the parity line (the highest-risk task). It runs before any other Jimny physics so that a regression is isolated.
  - Commit: `feat(vehicle): opt-in rigid-axle suspension with axle-carried housing contacts`

### W5

- [x] **T9 — Transfer case, effective final drive and centre lock** `[opus]` · `2a5a65c`
  - **Files:**
    - `src/vehicle/vehicle.ts`: `transferMode`, `requestTransfer(mode): TransferResult`, the effective `frontShare`, the centre-lock projection after spin integration, mode reset on `setCar` and kept on `reset`;
    - `src/vehicle/drivetrain.ts`: `setTransfer(ratio, efficiency)`, cold;
    - `src/vehicle/cars.ts`: the Jimny `transfer` block;
    - `scripts/physics-smoke.ts`: J1 transfer read-back (36.23, 42.18), J6, J7, J8 and J9 climbing;
    - `scripts/zero-alloc-scan.ts`: the projection region.
  - **Work:** design §4.2–4.4 and §4.6. Add the `MuPatchSampler` and `SlopeSampler(kind)` (test-only).
  - **Covers:** R8, R12–R16 (codes), R19, R20, R22, J6–J8, J9 (climb part).
  - **Parity:** the parity line (`transfer === null` path untouched).
  - Commit: `feat(vehicle): part-time transfer case with low range and centre-lock coupling`

- [x] **T10 [P] — Jimny asset export, fitted-shell loader, procedural fallback and visible axles** `[opus]` · `3ff366f`
  - **Files:**
    - `scripts/jimny_export.py` (new; headless, mirrors `scripts/kwid_wheels_export.py`);
    - `public/assets/cars/jimny_body.glb` and `jimny_wheels.glb` (new);
    - `src/render/sportBody.ts`: extract `loadFittedShell`; `loadKwidShell` stays a thin wrapper with identical behaviour; add `loadJimnyShell`;
    - `src/render/carMesh.ts`: the `'fitted'` attach (`'kwid'` kept as an alias); the `'jimny'` procedural builder (R55 cues 1–5 and 8); the `Roof` recolour on `visual.blackRoof`; per-frame axle posing from the hub positions with class temporaries, gated on `suspension.rigid`;
    - `src/vehicle/cars.ts`: the Jimny `visual` block only (paint sRGB from T3, `bodyBuilder 'jimny'`, `shellChain`, `blackRoof false`);
    - `scripts/launch-check.mjs`: `CAR_MODEL_URLS.jimny`;
    - `scripts/physics-smoke.ts`: the visual-sync check for axle tube ends on the hubs ± 5 mm at the J12 pose.
  - **Work:** design §9.3–9.5 and D28. Lazy per-car load (D12), no re-fetch on repeat switches, and no `.blend` or `.map` in `dist/`.
  - **Covers:** R48–R55, D28, R68.
  - **Evidence:**
    - GLB inspection quoted: node and material names, bounding box vs R48 ± 3 %, no text or emblem nodes, `Axle_F`/`Axle_R` housing bottom ± 5 mm, total size ≤ 1.6 MB;
    - `scripts/shot_car.mjs` five-view set plus a low-camera J12 ramp frame;
    - `pnpm check:launch` green;
    - the Kwid shell unchanged (launch Kwid model check green);
    - the parity line (render only, so hashes are trivially equal).
  - Commit: `feat(render): Jimny fitted shell, procedural fallback and articulated axles`
  - Done 2026-12-09 (evidence):
    - Tooling: the Blender MCP was unreachable (`Could not connect to Blender at localhost:9876`); every step ran headless with `Blender 5.0.1 -b --factory-startup`. The body was rebuilt after the spare fix (D33): `READBACK length (no spare) 3.4935  with spare 3.6540` · `READBACK approach 38.22 deg  breakover 28.89 deg (low point y -0.100 h 0.2805)  departure 49.07 deg (bumper)  49.07 deg (incl. spare)`.
    - GLB inspection (`scripts/jimny_export.py`):
      - `INSPECT jimny_body.glb  333928 bytes  nodes 15  triangles 9434` · `nodes ['Body', 'Bonnet', 'BumperFront', 'BumperRear', 'Cabin', 'DripRails', 'Flares', 'Glass', 'Grille', 'Lamps', 'Plates', 'Spare', 'SpareCover', 'Trim', 'Underbody']` · `materials ['Black', 'Glass', 'Lamp', 'LampRed', 'Paint', 'Plate', 'Roof', 'Tyre']` · `images 0  textures 0` · `branding/text nodes: none` · `bounds x -0.9250..0.9250  y -0.3695..1.0700  z -2.0355..1.6185` · `height 1.7200 above ground (R48 1.720)  length incl. spare 3.6540 (R48 3.645)`; the width over the flares is 1.6450 (T3 read-back; the 1.85 m box includes the mirrors).
      - `INSPECT jimny_wheels.glb  322148 bytes  nodes 10  triangles 20024` · `materials ['AxleBlack', 'Rim', 'Tyre']` · `branding/text nodes: none` · `Axle_F origin (glTF) [1.0125, -0.315, 0]  housing bottom 0.1250 below the axle centre` · `Axle_R origin (glTF) [-1.2375, -0.315, 0]  housing bottom 0.1250 below the axle centre`.
      - `INSPECT total payload 656076 bytes (0.656 MB, budget 1.6 MB)`.
    - Smoke: `[PASS] Visual sincronizado (Jimny): los tubos de los ejes rígidos llegan a los bujes ± 5 mm en la pose J12 — max error 0.000 mm at axle roll up to 9.3°` · `[PASS] Tesla, 4x4 and Kwid build no axle visuals (D10 gating)`.
    - Parity line: `[PASS] all 24 sequences hash bit-exactly — 132 checkpoints, mismatches: none` · `[PASS] all 12 Kwid sequences and the K20 gauntlet hash bit-exactly — 13 keys, 96 checkpoints, mismatches: none` · `[PASS] e3-s1 rep 1: paridad dorada — peorΔpos=0.00e+0 m` (reps 2 and 3 the same) · `[PASS] K22 kwid rep 1: heap delta cero — Δ=0 B, 9000 subpasos` (× 3) · `[PASS] every K line identical to the snapshot — 71/71 lines` · `✅ TODAS LAS PRUEBAS PASAN`.
    - `pnpm check:launch`: `[PASS] carrocería presente (kwid) — externa=true piezas=1` · `[PASS] carrocería presente (jimny) — externa=true piezas=1` · `[PASS] al primer fotograma ningún modelo inactivo se ha traído (R9)` · `[PASS] sin errores de consola ni de página — limpio` · `✅ LANZAMIENTO VALIDADO`. `dist/` holds no `.blend` and no `.map`.
    - In-game screenshots (scratchpad, for the functional review): front ¾, rear ¾, side, plus low rear and front frames paused on Baja Whoops with the rear axle rolled 8.4° (`pose {"frontRollDeg":-2.5,"rearRollDeg":-8.37,...}`, zero console errors).
    - Decisions (D33): the spare moved forward 5 cm so it clears the 49° line (geometry, not a physics contact); the axle holder is stretched along its axis to the hub distance. `visual.blackRoof` stays `false` (the shell's `Roof` and the fallback roof recolour to `#1C1D1E` when `true`).

### W6

- [x] **T11 — 4L idle governor and engine braking** `[opus]` · `f458781`
  - **Files:**
    - `src/vehicle/drivetrain.ts`: the `driveIntent` latch and governor law, enabled only in 4L;
    - `src/vehicle/vehicle.ts`: pass mode, brake and reverse state;
    - `src/vehicle/cars.ts`: Jimny `engine.idleGovernor` and `engineBrakePerKrpm`;
    - `scripts/physics-smoke.ts`: the J9 crawl, brake-stop and descent sections, and the J4 15 km/h 4L case;
    - `scripts/zero-alloc-scan.ts`: the governor region.
  - **Work:** design §4.5. Add `DescentSampler` (test-only). Check explicitly that holding the brake at standstill still selects reverse.
  - **Covers:** R9, R21, J4 (4L case), J9.
  - **Parity:** the parity line (`idleGovernor === null` path untouched).
  - Commit: `feat(drivetrain): Jimny 4L idle governor with drive-intent latch`

- [x] **T12 [P] — Audio: Jimny inline-4 synth and spectral probe** `[sonnet]` · `04c38e5`
  - **Files:**
    - `src/vehicle/cars.ts`: the Jimny `engineAudio` block only (design §7 values: rate map rpm/1800, `loopMix` 0.55);
    - `src/main.ts`: `__sim.audioProbe(carId, rpm)`, test-only, using `buildSynthChain` on an `OfflineAudioContext`;
    - `scripts/launch-check.mjs`: probe assertions.
  - **Work:** design §7. There are no new audio files.
  - **Covers:** R56–R58.
  - **Evidence:**
    - launch-check probe quoted: Jimny @ 3000 rpm at 100 ± 5 Hz and Kwid at 75 ± 5 Hz;
    - zero console errors;
    - parity line.
  - Commit: `feat(audio): Jimny inline-4 engine synthesis with offline spectral probe`

### W7

- [x] **T13 — Aids: brake LSD, ESP in 4L, HDC and hill hold** `[opus]` · `a28c694`
  - **Files:**
    - `src/vehicle/aids.ts`: `lowRange` flag, the TCS torque factor held at 1 in 4L when `tcsTorqueCutInLow` is false, the ESP skip and `espSuspended`, the HDC controller and its slip cap, `hdcActive` telemetry;
    - `src/vehicle/vehicle.ts`: `max(input.brake, hdcPedal)`, only when `hdcSpec !== null`;
    - `src/vehicle/params.ts`: `aidHdc` toggle (default 0, capability `hdc`);
    - `src/vehicle/cars.ts`: the Jimny `aids` block (TCS gains, ESP `muRef`, HSA `holdTorque` 1700, HDC data);
    - `scripts/physics-smoke.ts`: J10, J17, J19–J23;
    - `scripts/zero-alloc-scan.ts`: HDC and low-range regions.
  - **Work:** design §6.
  - **Covers:** R40–R47, J10, J17, J19–J23.
  - **Parity:** the parity line (the Kwid `hdc === null`; the Tesla and 4x4 `aids === null`).
  - Commit: `feat(aids): brake LSD, ESP suspension in low range and hill descent control`

### W8

- [x] **T13b — Kinematic open differential (Jimny-only, opt-in)** `[opus]` · `7b481c6`
  - Added 2026-12-08 by stakeholder decision (ADR D29) after T13 found J10 (R41) blocked: with diff lock 0, `splitAxleTorqueInto` (`src/vehicle/drivetrain.ts`) gives each wheel half the axle torque whatever the opposite wheel can react, so with TCS off the Jimny drove 54.1 m with a diagonal pair at μ≈0 instead of sitting (< 0.3 m).
  - Scope: a per-car opt-in data flag (e.g. `diff.kinematicOpen: true`, default false) for the Jimny's front and rear open axles. Model the open diff as a speed-sum constraint: both side shafts get the same torque, and that torque is limited by what the lower-reaction wheel resists (tire fx·R plus its spin inertia), so a free wheel spins up (≈2× carrier speed) and the grip wheel gets ≈0 drive. Keep it allocation-free and deterministic (fixed 1/300 s step, class scratch state), with no new per-step branching cost for cars without the flag. The centre lock (T9) and the brake LSD (T13) act on top: brake torque on the spinning wheel raises the reaction and so the torque sent to the grip wheel — that is how the brake LSD must rescue J10.
  - Tests: the J10 teeth line becomes a real assertion (TCS off: displacement < 0.3 m; TCS on: passes as today, ≥ the spec's threshold). Re-run J7, J9, J17, J19–J23 and report any band moves for T15.
  - Parity: Tesla, 4x4 and Kwid hashes bit-exact (24 sequences, Kwid 12 + K20 gauntlet, golden Δpos = 0), heap Δ = 0 B, K-snapshot 71/71 identical. `./scripts/validate.sh` green.
  - **Covers:** R41, J10.

- [x] **T14 — Params, panel, HUD, `L` key and touch chip** `[sonnet]` · `8e445d0`
  - **Files:**
    - `src/vehicle/params.ts`: `kind: 'select'`, `options`, `capability`; the `transferMode` select ("Tracción", group "Tren motriz"); `driveBias` capability `noTransfer`; aid toggles capability `aids`;
    - `src/ui/panel.ts`: capability gating replaces `aidPanelEls`; the select control routes through `requestTransfer`; the `#transfer` badge; `#aid-hdc`; `#aid-espoff`; `#hud-notice` (2.5 s) with the R15/R16 Spanish copy;
    - `index.html`: the markup;
    - `src/main.ts`: `KeyL` → `cycleTransfer()`, the echo guard, the help line "L — tracción 2H / 4H / 4L";
    - `src/ui/touchControls.ts`: the `transfer` chip in `TOUCH_CONTROL_KEYS`, `setCapabilities`, `TouchActions.onTransfer`, and gating reported in `__sim.touch()`;
    - `scripts/launch-check.mjs` and the touch check script: Jimny controls visible, Kwid shows none of them, the chip hidden on desktop and visible on phone, no overlap with the steer, pedal and handbrake controls.
  - **Work:** design §8.
  - **Covers:** R15–R18, R45, R46, R59, R62, R63, R69.
  - **Evidence:** `pnpm check:launch` and `pnpm check:touch` quoted, including the refusal notice text from a scripted 110 km/h `L` press; the parity line.
  - Commit: `feat(ui): transfer selector, HDC toggle, HUD transfer and aid indicators, L key and touch chip`
  - **Evidence (2026-12-09):**
    - Parity line: `[PASS] all 24 sequences hash bit-exactly — 132 checkpoints, mismatches: none` · `[PASS] all 12 Kwid sequences and the K20 gauntlet hash bit-exactly — 13 keys, 96 checkpoints, mismatches: none` · `[PASS] e3-s1 rep 1: paridad dorada — peorΔpos=0.00e+0 m` (reps 2 and 3 the same) · `[PASS] K22 kwid rep 1: heap delta cero — Δ=0 B, 9000 subpasos` (× 3) · `[PASS] every K line identical to the snapshot — 71/71 lines` · `✅ TODAS LAS PRUEBAS PASAN`.
    - `pnpm check:launch`: `[PASS] jimny: 2H→4H a 110 km/h rechazado con el aviso de R15 — modo=2H aviso=«Reduce a menos de 100 km/h para cambiar la tracción»` · `[PASS] jimny: 4H→4L en marcha rechazado con el aviso de R16 — modo=4H aviso=«Detén el vehículo para engranar o soltar la reductora (4L)»` · `[PASS] jimny: indicador «2H» junto a la marcha y selector «Tracción» en 2H (R18/R19)` · `[PASS] jimny: ABS, TC y ESP activados por defecto; HDC desactivado (R45) — 1,1,1,0` · `[PASS] jimny: 4L parado; selector, indicador y «ESP OFF» lo reflejan (R16/R18/R46)` · `[PASS] jimny: reiniciar (R) conserva la tracción (R19) — modo=4L` · `[PASS] jimny: al volver a elegirlo arranca en 2H (R19) — antes=1 ahora=2H` · `[PASS] kwid: sin indicador de tracción, selector «Tracción» ni HDC; reparto visible (R63/R69)` · `[PASS] kwid: la tecla L no tiene efecto (R17) — modo=0 aviso=null` · `[PASS] sin errores de consola ni de página — limpio` · `✅ LANZAMIENTO VALIDADO`.
    - `pnpm check:touch`: `[PASS] escritorio: sin controles táctiles — tc=false body.touch=false` · `[PASS] móvil: Jimny muestra el botón de tracción «2H» (R17) — coche=jimny etiqueta=2H` · `[PASS] móvil: el botón de tracción no cubre dirección, pedales ni freno de mano (RNF-05) — chip=[194,661,230,691] solapes=0` · `[PASS] móvil: tocar el botón cambia a 4H — modo=1 etiqueta=4H` · `[PASS] móvil: aviso de R16 arriba y sin tapar los controles (RNF-05)` · `[PASS] móvil: Kwid sin botón de tracción ni indicador (R17/R69) — coche=kwid visible=false` · `✅ TÁCTIL VALIDADO`.
    - Notes: the help line lives in `index.html` (`#help` markup), not `src/main.ts`. The panel selector writes the store; a `main.ts` listener routes it through `requestTransfer` and writes back the engaged mode under an echo guard, so a refused selection reverts. Group headers hide when all their controls are gated.

### W9

- [x] **T15 — Calibration against the J bands** `[opus]` · `9c96491`
  - Stakeholder resolution 2026-12-08 (ADR D30): the 40 % climb is required only in 4L; the 4H 40 % climb is printed as informational (`[MEAS]`), not asserted. No launch-rpm floor or clutch-slip model in this story (that stays in E2-S7). Also assert J19/J22 stopping distances (currently only printed, all in band), and record the 4H full-lock wind-up crawl (0.94 m/s) and the J20 4L 61° sideslip as calibration notes.
  - T13b band moves (kinematic open diff + TCS gain 2400, ADRs D29/D31/D32), before → after: J3 2H 0–100 14.05 → 14.04 s; J7 wind-up 4H 1.02 → 1.05 m/s, 2H ratio 0.0613 → 0.0606 (×16.31 → ×16.49); J9 4L 40 % climb 7.0 → 6.7 s, 4H −57.7 → −56.1 m; J9 4L descent peak 7.33 → 7.40 km/h; J4 4L 17.0 → 17.1 km/h; J10 TC on 47.87 → 7.56 m (μ 0 diagonal); J20 2H β on/off 4.9°/22.9° → 4.8°/22.6°, 4L 61.4° → 62.2°. Unchanged: J5, J17 tilts, J19, J21, J22 (4H 10.00 / 4L 5.00 km/h), J23.
  - **Files:**
    - `src/vehicle/cars.ts`: Jimny data only;
    - `scripts/physics-smoke.ts`: tighten J3, J5, J9, J11–J16, J19 and J22 from "measured" to "asserted".
  - **Work:**
    - Tune within the design §2.2 / §3.8 / §4 ranges: torque curve below 3000 rpm ± 5 %, `dragArea` up to ≈ 1.40 (an ADR note in the D20 style if it is above 1.30), springs, `springBase`, travel and stops, `steerLock`, `tireMu`, ESP `muRef`, the HDC gains and `engineBrakePerKrpm`.
    - Record every final value with the band it closes.
  - **Covers:** R3, R10, R11, R21, R22, R31–R36, R39, R44, J2–J5, J9, J11–J17, J19, J22.
  - **Evidence:** every J line quoted. The parity line holds because these are Jimny-data-only changes.
  - Commit: `tune(e2-s8): calibrate Jimny against the J acceptance bands`
  - Evidence (2026-12-09):
    - Final values (Jimny data only) and the band each closes: torque curve 800/1500/2000/2500 rpm → 92.4/102.9/111.3/116.4 N·m (+5 %, 2500 +3 %; J2 T(2000)/T_peak 0.856, J3); `gearbox.efficiency` 0.86 → 0.88 (research top-speed check; J3); `dragArea` 1.26 → 1.30 (top of the research 1.15–1.30 envelope, no D20 stand-in; J5); `tireMu` 0.78 → 0.82 (J16 asphalt); `steerLock` 33 → 32 (J15); `tire.surfaceGrip.dirt` 1.18 → 1.22 (J16 dirt ratio, ADR D34). Unchanged: springs, `springBase`, travel and stops (J12 front 410 / rear 421 mm; front and rear lifts move together with the rear droop, so no gain toward the 356/444 references), ESP `muRef` 0.72 (= measured limit 0.70–0.72 g), HDC gains, `engineBrakePerKrpm` 15.
    - J lines: `[PASS] J3 0–100 km/h in 2H: 11.5–14.0 s (R10, centred on 12.8 s) — 13.66 s` · `[PASS] J3 ≥ 2 upshifts below 100 km/h, each cut 0.15–0.40 s, rpm ≤ limiter (R6, R7) — 2 upshifts, cuts 0.253 / 0.253 / 0.253 / 0.253 s, max 6103 rpm` · `[PASS] J3 ESP and TC idle on the wheels over the 180 s full-throttle run (R10) — 0 active substeps after settling at 1.15 s (spawn drop: 182 TC substeps)` · `[PASS] J5 terminal speed (Δv < 0.05 km/h over 5 s) 138–150 km/h (R11, centred on 145) — 146.77 km/h` · `[PASS] J5 terminal speed in 5th, below the limiter (drag-limited, R11) — gear 5, 4668 rpm` · `[PASS] J4 no hunting at 30/60/90 km/h on flat ground … — 0/0/0 change(s)` · `[PASS] J4 … on an 8 % grade … — 0/0/0 change(s)` · `[PASS] J4 4L no hunting at 15 km/h … — 17.1 km/h` · `[PASS] J9 40 % dirt: 4L climbs 20 m from rest (R22) — 4L 20.0 m in 6.3 s` · `[MEAS] J9 40 % dirt, 4H from rest (informational, D30): 20.0 m after 24.7 s` · `[PASS] J9 40 % dirt: 2H fails (R22)` · `[PASS] J9 30 % dirt descent in 4L 1st, no pedals: < 8 km/h (R21) — peak 7.38 km/h` · `[PASS] J11 … 3.67° @ 0.420 g`, camber max 0.153°, Δcamber 0 · `[PASS] J12 front 410 mm, rear 421 mm` · `[PASS] J13 206.1 / 208.6 mm; 36.6° / 27.5° / 49.1°` · `[PASS] J14 1.42 / 1.49 Hz; roll gradient ×1.36 the Kwid's` · `[PASS] J15 turning circle (kerb-to-kerb) 10.0 ± 0.5 m (R33) — 9.93 m at 2.26 m/s, steerLock 32°` · `[PASS] J16 asphalt skidpad 0.65–0.80 g (R34; 30 m, K12 method) — 0.699 g at 14.45 m/s` · `[PASS] J16 dirt grip ratio ≥ 1.10 × the Kwid’s (R34, constant steer) — Jimny 0.531/0.721 g = 0.736, Kwid 0.489/0.753 g = 0.649 (×1.134)` · `[PASS] J16 grass grip ratio … (×1.286)` · `[PASS] J16 balance run: understeer … — Δ=0.323°, β=2.6°` · `[PASS] J17 … skidpad max tilt 5.4° @ ≤ 0.70 g, turning circle 1.4°, sine with dwell 6.5°` · `[PASS] J18 overshoot 0.000 mm` · `[PASS] J19 2H ABS 100–0 km/h: 38–48 m (R39) — 43.26 m` · `[PASS] J19 4H ABS 100–0 km/h: 38–48 m (R39) — 41.56 m` · `[PASS] J22 HDC 4H 30 % dirt descent settles at 7–13 km/h (R44) — 10.00 km/h` · `[PASS] J22 HDC 4L 30 % dirt descent settles at 3–7 km/h (R44) — 5.00 km/h`. Other moves: J7 wind-up 4H 1.16 m/s (×17.74), J10 TC on 30.23 m, J20 2H β 4.3°/19.7°, 4L 58.2°.
    - Calibration notes (comments at J7 and J20 in `scripts/physics-smoke.ts`): the 4H full-lock wind-up crawl (0.94 m/s at T13, 1.05 after T13b, 1.16 now) is expected centre-lock binding; the J20 4L sideslip (61° at T13, 62° after T13b, 58° now) is the R36-allowed loss of control with ESP suspended.
    - Method notes: J3 is timed from the spawn drop like the Kwid K3 (a settled start would give ≈ 13.3 s); J16 ratios use a constant-steer ramp because the 30 m tracker diverges on dirt and grass (ADR D34).
    - Parity line: `[PASS] all 24 sequences hash bit-exactly — 132 checkpoints, mismatches: none` · `[PASS] all 12 Kwid sequences and the K20 gauntlet hash bit-exactly — 13 keys, 96 checkpoints, mismatches: none` · `[PASS] e3-s1 rep 1: paridad dorada — peorΔpos=0.00e+0 m` (reps 2 and 3 the same) · `[PASS] K22 kwid rep 1: heap delta cero — Δ=0 B, 9000 subpasos` (× 3) · `[PASS] every K line identical to the snapshot — 71/71 lines` · `✅ TODAS LAS PRUEBAS PASAN`. `./scripts/validate.sh`: `all checks passed`. `pnpm check:launch`: `[PASS] sin errores de consola ni de página — limpio` · `✅ LANZAMIENTO VALIDADO`.

### W10

- [x] **T16 — Determinism, allocation tripwire, cost and final parity** `[sonnet]`
  - **Files:**
    - `scripts/physics-smoke.ts`: J24, the J24 teeth check (hashes vary along the run), J26 final and J27;
    - `scripts/zero-alloc-workload.ts`: `runJimnyWorkload`, 9000 gauntlet substeps with every Jimny feature active: transfer changes, governor, HDC, ABS, LSD, the ramp articulation;
    - `scripts/zero-alloc-scan.ts`: any missing regions.
  - **Work:** design §10 item 4 and §11.1. The D8 Tesla workload and the K22 Kwid workload stay untouched.
  - **Covers:** R64–R67, J24–J27.
  - **Evidence:**
    - J24 hash lists equal;
    - Layer B Δ = 0 B × 3 for all three workloads;
    - J27 quoted with both medians;
    - all goldens bit-exact.
  - Commit: `ee95649` — `test(e2-s8): Jimny determinism, allocation tripwire, cost bound and final parity lock`
  - Evidence:
    - J24: `[PASS] J24 Jimny gauntlet twice: 30 per-second state hashes identical — final 02cfcd18698f22f4 / 02cfcd18698f22f4` · `[PASS] J24 teeth: hashes vary along the run — 30/30 distinct`
    - `[INFO] J24 hashes: 9016a79828763154 e0891e538ba408f7 17bef473826007df 0ae68fdc95a324c8 71d6f65d637f0909 e84eacdce44188f8 b5ad5be973e5b31d 4fbebdbeb7e4c60a 25c50434c87218b8 5a1ff046c4085c8a bbcd10454dd8adc9 f55d32254cca60c1 a0f8750f3d095aab 8323bcfe63343ffa 266b4ef7642a810b 2c218f2d9858fa31 4418a8cadbf17e8e ffc07f89c68d1c15 ffe548534eaf4d9f 6d839e7e101aa1ea c90b5eed595183e9 67724c8651633522 039689390aac0765 be9b10949c40b658 7d57d2c459e060b0 ecd9b632650357d6 3e1dcbb0f132029c 41bfed314be6ca9d fb72c6ab863428e7 02cfcd18698f22f4`
    - J25: `[PASS] barrido estático sin hallazgos — 36 regiones limpias` · `[PASS] J25 Jimny rep 1: zero heap delta — Δ=0 B, 9000 substeps` · `[PASS] J25 Jimny rep 2: zero heap delta — Δ=0 B, 9000 substeps` · `[PASS] J25 Jimny rep 3: zero heap delta — Δ=0 B, 9000 substeps`
    - `[PASS] J25 Jimny gauntlet exercises the intended paths — 0–103.23 km/h, shifts=2, 4H@ 94.99 km/h, 4L@ 0.79 km/h, climb=1.07 m, ABS=908, ESP=184, LSD=210, governor=60, HDC=221, hold=150 substeps, ramp lift with opposite tyre unloaded=480 mm`
    - J26: `[PASS] all 24 sequences hash bit-exactly — 132 checkpoints, mismatches: none` · `[PASS] all 12 Kwid sequences and the K20 gauntlet hash bit-exactly — 13 keys, 96 checkpoints, mismatches: none` · `[PASS] e3-s1 rep 1: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0` (reps 2 and 3 identical) · `[PASS] every K line identical to the snapshot — 71/71 lines`
    - Legacy heap: `[PASS] e3-s1 rep 1: heap delta cero — Δ=0 B, 9000+360 en 37 ms` · `[PASS] K22 kwid rep 1: heap delta cero — Δ=0 B, 9000 subpasos` (both Δ=0 B in reps 2 and 3)
    - J27: `[PASS] J27 Jimny median substep cost ≤ 1.25× Kwid (9000 substeps per sample) — Jimny 2.786 µs, Kwid 2.320 µs, 1.201× vs 1.25× budget`
    - `./scripts/validate.sh`: `all checks passed`.

### W11

- [x] **T17 — Full gate** `[sonnet]`
  - Files: `docs/spec.md` (R70 amendment: a 4-car roster, the Jimny capabilities, and the Jimny rows in the requirement tables), plus fixes only if a suite fails.
  - Work:
    - run `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm check:launch`, `pnpm check:touch` and `./scripts/validate.sh` (full, not `--staged`) on a clean tree;
    - confirm `dist/` has no `.blend` or `.map` and the Jimny GLBs are lazy (no boot fetch while the Kwid is active).
  - Covers: R68–R71.
  - Evidence: each command's summary output quoted.
  - Commit: `93f19f6` — `docs(e2-s8): amend product spec for the Jimny and record full-gate evidence`
  - Evidence (full run from clean tracked tree at `c84b168`):
    - `pnpm typecheck`: `$ tsc --noEmit` (exit 0).
    - `pnpm test`: `✅ TODAS LAS PRUEBAS PASAN`.
    - `pnpm build`: `✓ built in 154ms`.
    - `pnpm check:launch`: `[PASS] al primer fotograma ningún modelo inactivo se ha traído (R9) — sport: 1 .glb de coche` · `[PASS] sin errores de consola ni de página — limpio` · `✅ LANZAMIENTO VALIDADO`.
    - `pnpm check:touch`: `[PASS] escritorio: sin controles táctiles — tc=false body.touch=false` · `[PASS] móvil: el botón de tracción no cubre dirección, pedales ni freno de mano (RNF-05) — chip=[194,661,230,691] solapes=0` · `[PASS] móvil: Kwid sin botón de tracción ni indicador (R17/R69) — coche=kwid visible=false` · `✅ TÁCTIL VALIDADO`.
    - `./scripts/validate.sh` (full): `all checks passed`.
    - Distribution: `[PASS] dist/: 0 .blend or .map files`.
    - Playwright request probe (boot car changed only in the served response, no source changes): `[PASS] Kwid boot: 0 Jimny GLB requests` · `[PASS] Jimny selected: requested jimny_body.glb and jimny_wheels.glb`.

### W12

- [ ] **T18 — Bookkeeping, validator and functional-review hand-off** `[haiku]`
  - Files:
    - `docs/backlog.md`: E2-S8 stays `in progress`, with evidence links;
    - this file: checkboxes and evidence;
    - `docs/decisions.md`: only for decisions taken during implementation, such as a D20-style drag note from T15 or a coordinator budget note.
  - Work: hand the branch to the `validator` role (`.opencode/agents/validator.md`) with pointers to the spec, design, this file and the T16/T17 evidence.
  - Stakeholder functional review, on `pnpm dev` and on a phone via LAN:
    - **Jimny:** feel and roll; 4L crawl; transfer UX (key, chip, selector, notices); HDC; look (five views, articulating axles, black-roof decision via `visual.blackRoof`); sound versus the Kwid; HUD.
    - **Other cars:** the Tesla, 4x4 and Kwid spot-checked as unchanged.
  - E2-S8 becomes `done` only after both reports and the merge per hard rule 7.
  - Covers: R70 (traceability), Done gate.
  - Evidence: `./scripts/validate.sh` quoted.
  - Commit: `docs(e2-s8): backlog evidence and task completion; hand off to validation`
