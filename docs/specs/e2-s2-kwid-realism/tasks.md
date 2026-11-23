# E2-S2 — Realistic Renault Kwid · tasks

- Story: E2-S2 · Realistic Renault Kwid (Outsider 1.0 SCe, BR/CO market)
- Branch: `feat/e2-s2-kwid-realism` (whole story lives on it; `git merge --no-ff` into `main` at converge)
- Approved basis: `docs/specs/e2-s2-kwid-realism/spec.md` (R1–R47) + `design.md` (§§0–13; scenarios K1–K22 in §9)
- Source of truth: `docs/spec.md` (RNF-01, RNF-02, RNF-04, RNF-05)
- Every task is one conventional commit and ends with `./scripts/validate.sh` (fix before moving on). From T2 on, every task also reproduces the T1 Tesla/4x4 hashes **bit-exactly** (design §8) unless the task says it touches only Kwid data.
- Model tiers: `[haiku]` mechanical/bookkeeping · `[sonnet]` routine code · `[opus]` Blender/3D or hard physics.
- Evidence is quoted from tooling output (README rule); never paraphrased.

## Waves

| Wave | Tasks | Notes |
|---|---|---|
| W0 | T1 | Baseline, before any `src/` change |
| W1 | T2 · T13 [P] · T15 [P] | T2 is `src/`; T13/T15 are `modeling/` only |
| W2 | T3 · T5 [P] · T11 [P] · T14 [P] | T14 follows T13 |
| W3 | T4 · T16 [P] | T16 follows T14 + T15 |
| W4 | T6 · T12 [P] | T12 follows T4 + T11 |
| W5 | T7a → T7 | Same Kwid entry in `cars.ts` as T6, so sequential |
| W6 | T8 | |
| W7 | T9 · T10 [P] | T10 follows T8 |
| W8 | T17 | Calibration |
| W9 | T18 | Determinism, alloc, final parity |
| W10 | T19 | ADRs, backlog, evidence |

`[P]` tasks in one wave touch disjoint file sets.

**Blender tasks (T13–T15) and git.** `.blend`/`.blend1` are gitignored by design (D12: authoring sources live untracked in the main checkout's `modeling/cars/`). T13–T15 therefore run in the main checkout, never in a worktree, using the user's live Blender through the MCP. Each one commits only its `tasks.md` tick and the evidence it quotes (dimension read-backs, triangle counts, material lists). The shipped artifacts (`kwid_body.glb`, `kwid_wheels.glb`) are committed by T16. The Blender tasks run one at a time (T13 → T15 → T14), because they share one Blender instance. Where two share `scripts/physics-smoke.ts`, each adds its own clearly delimited section; rebase conflicts are mechanical.

## Coverage mapping (R → tasks)

| Requirement | Tasks |
|---|---|
| R1–R4 engine | T2, T3, T6, T17 |
| R5–R8 gearbox, shifts, reverse | T3, T4, T6 |
| R9 inertias | T4, T6, T17 |
| R10–R12 performance | T6, T17 |
| R13–R16 mass, geometry, wheels, kinematics | T2, T7 |
| R17–R20 ride, steering, grip, balance | T5, T7, T17 |
| R21–R22 brakes | T2, T7, T17 |
| R23–R26, R29 aids | T8, T9, T17 |
| R27–R28, R38–R39 panel, HUD | T10 |
| R30–R35 visual | T13, T14, T15, T16 |
| R36–R37 audio | T11, T12 |
| R40–R41 data-driven, parity | T1, T2, T3, T4, T5, T18 |
| R42–R43 determinism, alloc | T4, T8, T9, T18 |
| R44–R47 gate, fps, payload, params | T10, T16, T18, T19 |

## Tasks

### W0

- [x] **T1 — Parity baseline: `stateHash` + golden fixture** `[sonnet]`
  - Files: `scripts/physics-smoke.ts` (add exported-in-file `stateHash`, six scripted sequences, a `--capture-parity` mode), `scripts/fixtures/e2s2-parity.ts` (new, generated).
  - Work: FNV-1a 64 over IEEE-754 bits per design §8.1; Tesla and 4x4, flat and small-world terrain, 1 s checkpoints; also record pre-story Kwid metrics (0–100, rpm rise rate in 1st, wheel spin-up) as the R9 baseline. Capture on the unmodified tree; a smoke assertion compares against the fixture.
  - Covers: R41, R42 (basis). Evidence: capture-mode output quoted; `pnpm test` shows the new parity block green on the unmodified `src/`; `git diff --stat` shows no `src/` change.
  - Commit: `test(e2-s2): record pre-story Tesla/4x4 parity hashes and Kwid baseline`

### W1

- [x] **T2 — Data model and legacy transcription** `[opus]`
  - Files: `src/vehicle/cars.ts` (types `EngineSpec`, `GearboxSpec`, `BrakeSpec`, `TireSpec`, `AidsSpec`, `EngineAudioSpec`, `HudSpec`; `suspension.kinematics`; exported `LEGACY_*`), `src/vehicle/vehicle.ts` (read brakes/tire/kinematics from spec, `buildCornerDefs`, `TireConfig`), `src/vehicle/suspension.ts` (export only if needed).
  - Work: design §2.1–2.2. All three cars, **including the Kwid**, reference the `LEGACY_*` values for now (Kwid numbers change only in T6/T7). `kinematics` are the same object references. `aids: null` everywhere.
  - Covers: R40, R41 (foundation). Evidence: K21 (T1 hashes bit-exact, including the unchanged Kwid metrics), D8 GOLDEN in `zero-alloc-workload.ts` unchanged, `pnpm test`.
  - Commit: `refactor(vehicle): per-car engine, gearbox, brake, tire and kinematics data with legacy constants`

- [x] **T13 [P] — Blender: fit the Tripo shell** `[opus]`
  - Files: `modeling/cars/kwid_outsider.blend` (new, from `kwid_tripo.glb`); no `src/` change.
  - Work: design §6 steps 1–2. Non-uniform fit to 3.731 × 1.579 × 1.481 m, wheelbase 2.423, overhangs 0.704/0.604, origin at CoM, ground y = −0.557, +Z forward; split material regions (Paint, Glass, Lamps, PlasticBlack, Grille); flatten the grille centre and any logo/text. Arches at least `wheelRadius + 0.12`.
  - Covers: R30, R31 (shell), R32 (paint region). Evidence: `look` screenshots from 4 angles; dimension read-back via `execute_blender_code` quoted; `scripts/shot_car.mjs` frames saved.
  - Commit: `feat(assets): fit Kwid Tripo shell to OEM dimensions and split material regions`
  - Evidence (2026-11-22):
    - Blend frame: X width, −Y forward, Z up, origin at CoM; glTF export with +Y up and no extra transform gives the game frame. A trial export (`export_yup`, `export_texcoords=False`, scratchpad only) has an identity node with POSITION bounds x ±0.9206, y −0.372…0.924, z −2.082…+1.649 (front = +Z). 20 608 tris, 603 KB, no images, NORMAL+POSITION only.
    - Background read-back of the saved file: `READBACK L 3.7310 W(no mirrors) 1.5790 W(mirrors) 1.8412 H 1.4810` · `front tip y -1.6490 rear tip y 2.0820 -> OH front 0.7040 rear 0.6040; ground clearance 0.1850` · `tris 20608`. The wheelbase is 2.423, with axles at −0.945/+1.478 (game z +0.945/−1.478) and hubs at z −0.277.
    - Fit: x ×1.0295; z ×0.8944, anchored at the Tripo hub and the roof; y ×1.00124 between the axles, plus a smooth quadratic ramp in the overhangs (end slope 1.237 front, 1.289 rear), because the Tripo overhangs were 0.629/0.528.
    - Arches: a radial remap around each hub, with topology unchanged. Face-sampled minimum radius in the tyre band: FL 0.4261, FR 0.4168, RL 0.4295, RR 0.4295 (≥ 0.413; tyre top at full bump is 0.388).
    - Removed: the 4 baked Tripo wheels, 8 baked hub/brake fragments, the roof antenna rod, the rear tailgate emblem disc and 3 tailgate studs. The grille-centre emblem (ring + triangle) is flattened onto the grille plane and capped by a plain plate. No badges, logos or text remain.
    - Materials (faces): Paint, Glass (backlight only), LampClear (headlamp cavities + fog lamps), LampRed, PlasticBlack (wheel wells, sills, lower bumpers, underbody, mirrors, rails, wipers), Grille, Interior (seats and cabin-side surfaces). The `LEEME` and `kwid_fit.py` texts in the blend document the frame and rebuild the file.
    - Screenshots: `look` material-preview from front, side, rear and 3/4, plus close-ups of the grille, headlamp and backlight. `shot_car.mjs` frames were not produced: the game still loads `kwid_tripo.glb` until T16 wires `kwid_body.glb`.
    - For T14/T16: the windscreen and side windows are open in the Tripo shell, so T14 must add `Glass` panes. Paint shows Tripo surface waviness under a metallic finish. `kwid_wheels_export.py --body` assumes the old `kwid.blend` frame; export `Body` as-is.

- [x] **T15 [P] — Blender: wheels 165/70 R14 with Flex Wheel covers** `[opus]`
  - Files: `modeling/cars/kwid_wheels.blend`.
  - Work: design §6 step 4 and part table: outer radius 0.293, bead 0.1778, width 0.165; `Wheel_*`/`Hub_*` contract; `CoverDark` + `CoverLight`; at most 6 k triangles per set.
  - Covers: R15 (visual), R31, R33. Evidence: dimension read-back quoted; `look` screenshots.
  - Commit: `feat(assets): rebuild Kwid wheels at 165/70 R14 with two-tone covers`
  - Evidence (2026-11-22):
    - Blend frame (scene `KwidWheels`, same as the legacy `kwid.blend` wheel contract): X length (+X forward), Y width (+Y left), Z up, origin at CoM, ground z −0.557, axle along Y. Hubs at x +0.945/−1.478, y ±0.6925 (track 1.385), z −0.277. The texts `LEEME_wheels` and `kwid_wheels_build.py` in the blend document the frame and rebuild the file.
    - Background read-back of the saved file (per corner, all four identical): `READBACK FL hub (0.9450,0.6925,-0.2770) R_out 0.2930 bead 0.1778 width 0.1650 coverR 0.1778 tris tyre 2496 cover 1572 set 4068 mats ['Rubber']+['CoverDark', 'CoverLight'] coverFaceDir −Y` · `READBACK total tris 16272`.
    - Nodes: `Wheel_FL/FR/RL/RR` (tyre, `Rubber`) and `Hub_FL/FR/RL/RR` (cover, `CoverDark` graphite + `CoverLight` silver). The cover is a steel-wheel barrel plus a 6-spoke two-tone cover: silver spokes and accent rings, dark recessed windows (16 mm), and a plain dark centre cap with no logo or text. The cover's max radius equals the bead (0.1778), so the loader's rim scale is 1. As in the legacy file, the cover faces point inward (left −Y, right +Y) and `loadKwidShell` flips them outward.
    - Tyre: rounded 70 % sidewall (max width at r 0.233), three circumferential grooves, and alternating shoulder dips (3.5 mm) as a geometry-only tread hint. No textures and no UVs.
    - Fit against the T13 body (rotated into this frame and not saved): the minimum body-vertex radius above each hub in the tyre band is FL/FR 0.4329 and RL/RR 0.4296. Clearance at `BUMP_LIMIT` 0.095 is 0.045/0.042 m. The tyre's outer face is at |y| 0.775, inside the 0.7895 body half-width.
    - Trial glb export (scratchpad only, mimicking `kwid_wheels_export.py`): 320 588 B (≤ 450 KB).
    - Screenshots: `look` material-preview of one wheel (front, tread and 3/4), a cover-face close-up, and the wheels on the T13 body in the blend orientation and in the game orientation (covers flipped temporarily).
    - For T16: `kwid_wheels_export.py` still reads `kwid.blend`. Point `SRC` at `kwid_wheels.blend`; the object names and frame match, and the exporter centres each part. With `tireProfileKeep` 1.0, the tyre is already at its true 70 % profile.

### W2

- [x] **T3 — Data-driven drivetrain core (legacy path)** `[opus]`
  - Files: `src/vehicle/drivetrain.ts`, `src/vehicle/vehicle.ts` (call `configure` in `setCar`).
  - Work: `Drivetrain.configure(engine, gearbox)` on the cold path; torque curve, ratios, idle, redline, shift thresholds, cooldown, engine-brake coefficient all read from data. Behavior for legacy data is the exact legacy expression order (design §3.1, §8.3). No new mechanics yet.
  - Covers: R1, R5, R40, R41. Evidence: K21 bit-exact; D8 GOLDEN; `pnpm test`.
  - Commit: `refactor(drivetrain): configure engine and gearbox from car data`

- [x] **T5 [P] — Tire anisotropic friction ellipse** `[opus]`
  - Files: `src/vehicle/tire.ts`, `src/vehicle/cars.ts` (`TireSpec.muLongScale` already typed in T2; wiring only).
  - Work: design §4.6 / ADR D16 (proposal D15). At `muLongScale === 1` the legacy expression path runs; no allocation.
  - Covers: R19, R22 (lever), R41. Evidence: K21 bit-exact; unit assertion of identity at 1 and ellipse shape at 1.2; D8 GOLDEN.
  - Commit: `feat(tire): optional longitudinal friction scale with legacy identity path`

- [x] **T11 [P] — Audio: per-car rate map and pure functions** `[sonnet]`
  - Files: `src/audio/gameAudio.ts` (cache `ea`, extract exported `engineRate`; remove `:389` 900/6800 constants), new `test/` or `scripts` unit per D11 style; no `vehicle`/`physics` files.
  - Work: design §7 "Per-car mapping". `node:test` sweep rpm 0–8000 step 1 for Tesla and 4x4 asserting `Object.is` equality with the legacy formula.
  - Covers: R37 (map), R40, R41. Evidence: unit output quoted; `pnpm test`.
  - Commit: `refactor(audio): drive engine rate from per-car engine audio data`

- [x] **T14 [P] — Blender: Outsider add-ons and materials** `[opus]`
  - Files: `modeling/cars/kwid_outsider.blend`.
  - Work: design §6 step 3 and parts table: `Cladding`, `SkiFront/Rear`, `RoofBars` (+ Citron accents), `Glass`, lamps, `Grille`/`Mirrors`/`Handles`; Vermelho Fogo `Paint`; flat materials, no textures, no badges/text; at most 50 k triangles.
  - Covers: R31, R32, R35. Evidence: `look` screenshots; node and material name list quoted (no brand strings); triangle count quoted.
  - Commit: `feat(assets): add Outsider cladding, skis, roof bars and materials to Kwid body`
  - Evidence (2026-11-22):
    - Rebuild: the embedded text `kwid_outsider_t14.py` runs once on the T13 state (right after `kwid_fit.py`). `LEEME` has a T14 section. All parts are separate objects at the origin with identity transforms, in the T13 frame.
    - Objects (tris) and materials: `Body` 9 560 (`Paint`, `Interior`, `PlasticBlack` for the wipers) · `Cladding` 10 340 (`PlasticBlack`) · `Glass` 2 837 (`GlassTint`) · `Grille` 809 (`Grille`) · `Handles` 952 · `Mirrors` 830 (both `PlasticBlack`) · `LightsFront` 1 984 (`LampClear`, `LampDRL`) · `LightsRear` 1 411 (`LampRed`) · `RoofBars` 798 (`SkiSilver`, `AccentCitron`) · `SkiFront` 408 · `SkiRear` 180 (both `SkiSilver`). `Proxy_*` are not exported.
    - Background read-back of the saved file: `READBACK L 3.7310 W(no mirrors) 1.5790 W(mirrors) 1.8412 H 1.4810` · `READBACK OH front 0.7040 rear 0.6040; ground clearance 0.1850` · `READBACK arch min radius (tyre band) FL 0.4300 FR 0.4300 RL 0.4296 RR 0.4296` (vertices and face centres with |x| 0.61–0.775 above the hub; ≥ 0.413) · `READBACK tris 30109` · `READBACK images 0 brand hits []` · `READBACK tex nodes [] nodes ['BSDF_PRINCIPLED', 'OUTPUT_MATERIAL']`.
    - Materials (Principled only, no textures): `Paint` #A8161C in a satin finish (metallic 0.25, roughness 0.38, coat 0.25 with coat roughness 0.18), `GlassTint` (alpha 0.65, blended), `LampDRL` (emission 2.5), `LampRed` (faint emission), `SkiSilver`, `AccentCitron` #C8D400, `PlasticBlack` (roughness 0.8), `Grille`, `LampClear`, `Interior`.
    - Glass: the windscreen and the four side windows get new panes. Rays cast along each window normal find the enclosed openings; a quadratic sheet is fitted to the surrounding frame and tucked 6–8 mm behind the frame skin. The panes are then merged at 3° and triangulated. The Tripo backlight is kept.
    - Waviness: two measures, and the geometry is not touched. The paint finish is satin, and the `Paint` corners carry bilateral-smoothed custom normals (radius 0.28 m, 24° crease guard). The dimensions above are unchanged.
    - Outsider parts: the Tripo roof rails were recoloured silver, with a Citron insert on the straight outer face. The Tripo lower front guard became `SkiFront`. `SkiRear` is a conforming silver insert on the rear bumper bar, kept inside the rear tip. `Cladding` collects the black wells, sills, bumpers and underbody, and adds modelled arch flares (65 mm, clamped to the 1.579 width), door protectors, and arch liners with inboard walls. Wrongly tagged roof, wheel-well and handle-recess faces were re-tagged. The asymmetric Tripo rear-door ovals were removed and their holes filled. The handles are symmetric copies of the front pull handle. No badges, logos or text.
    - Screenshots (`look`, material preview, with the T15 wheels linked temporarily and not saved): 4 angles, an oblique set, and close-ups of the front, the roof bars and the glass.
    - For T16: export every mesh object except `Proxy_*`, with `export_yup`, `export_texcoords=False` and normals on, so that the custom normals carry the paint smoothing. A trial export (scratchpad only) is 834 368 B (≤ 900 KB) with nodes `Body,Glass,LightsFront,LightsRear,Grille,Mirrors,Handles,RoofBars,SkiFront,Cladding,SkiRear`. It uses `KHR_materials_clearcoat` (Paint) and `KHR_materials_emissive_strength` (LampDRL), `GlassTint` is `BLEND`, and there are no images.

### W3

- [x] **T4 — Drivetrain mechanics: shift map, cut ramp, reflected inertia, gear hold** `[opus]`
  - Files: `src/vehicle/drivetrain.ts`, `src/vehicle/vehicle.ts` (telemetry `driveCut`, new `engineLoad`), `scripts/physics-smoke.ts` (synthetic-spec unit scenarios).
  - Work: design §3.2–3.4: throttle-scheduled shift map, predicted-rpm hysteresis guard, optional cruise upshift, residual-plus-ramp cut, cut on direction change, `refl > 0` guarded reflected inertia, per-car engine-brake, test-only `setGearHold`. All default to the legacy path for legacy data; exercised with a cold synthetic spec.
  - Covers: R6, R7, R8, R9, R43 (zero alloc). Evidence: K21 bit-exact; synthetic-spec checks of cut duration, no hunting and reverse ratio; Layer A scan includes `Drivetrain.curveTorque`; D8 GOLDEN.
  - Commit: `feat(drivetrain): throttle-scheduled shifts, torque-cut ramp and reflected engine inertia`

- [x] **T16 [P] — Export, loader and shell-chain wiring** `[sonnet]`
  - Files: `scripts/kwid_wheels_export.py` (ground ref −0.557, `--body`), `public/assets/cars/kwid_body.glb`, `public/assets/cars/kwid_wheels.glb`, `src/render/sportBody.ts` (`KWID_ASSET_URL`, `shellChain`), remove `kwid_tripo.glb`; keep `kwid.glb` as last fallback.
  - Work: design §6 "Export" and "Budget". Wheel/arch clearance over `BUMP_LIMIT` 0.095; D12 shell retention preserved.
  - Covers: R30, R33, R34, R35, R45. Evidence: `pnpm build` then `du` of `dist/assets/cars` quoted (≤ 1.55 MB Kwid total; body ≤ 900 KB; wheels ≤ 450 KB); `pnpm check:launch` clean console quoted with V-cycle zero re-fetch; `.launch/` screenshots.
  - Commit: `feat(render): load rebuilt Kwid body and R14 wheels; retire kwid_tripo.glb`
  - Done: `kwid_body.glb` 834 368 B, `kwid_wheels.glb` 250 228 B, `kwid.glb` 203 404 B (Kwid total 1 288 000 B, under 1.55 MB). `du -ak dist/assets/cars`: kwid_body 832 K, kwid_wheels 256 K, kwid 256 K (4 K blocks). `kwid_tripo.glb` removed. `shellChain` is now `loadKwidShell` then `loadKwidProceduralBody`; `loadKwidRaw`/`loadKwidBody` removed, `bodyShiftZ` 0, loader `PROFILE_KEEP` 1.0, glass does not cast shadows. `pnpm check:launch`: "sin errores de consola ni de página — limpio", "volver al coche no re-trae ningún .glb (R10) — 3 .glb en total", LANZAMIENTO VALIDADO. Screenshots `.launch/kwid-34.png`, `kwid-front.png`, `kwid-side.png`.

### W4

- [x] **T6 — Kwid powertrain data** `[opus]`
  - Files: `src/vehicle/cars.ts` (Kwid `engine`, `gearbox`, inertias, engine-brake, shift map), `scripts/physics-smoke.ts` (K1 ratios part, K2, K3 first pass, K4–K9).
  - Work: design §2.3, §3, §4.2/4.7: 50 kW @ 5500, 92 N·m @ 4250 curve, idle/limiter, ratios 3.769 / 2.048 / 1.290 / 0.949 / 0.791, reverse 3.090, final 4.214, lighter wheel inertia, `reflInertia`. First-pass numbers only; final tuning is T17.
  - Covers: R1–R9, R10–R12 (first pass). Evidence: K1 (ratios), K2, K4, K5, K8 pass; K3, K6, K7 printed and, if outside band, flagged for T17; K21 still bit-exact (Tesla/4x4 untouched).
  - Commit: `feat(kwid): OEM engine, 5-speed gearbox and drivetrain inertias`

- [x] **T12 [P] — Audio: synthesized firing-order layer and shift duck** `[sonnet]`
  - Files: `src/audio/gameAudio.ts`, `src/vehicle/cars.ts` (Kwid `engineAudio` values only, in a separate hunk from T6; coordinate by rebase).
  - Work: design §7: cold-built `ensureSynth()`, PeriodicWave at 1.5 order, 0.5 order sine, 1.0 order AM LFO, soft-clip + lowpass; `setTargetAtTime` only per frame; `cutDuck` loop ducking from `driveCut`; ramp to 0 on car switch.
  - Covers: R36, R37. Evidence: audio unit assertion that the 4x4 path is unchanged (`cutDuck` 0); `pnpm check:launch` clean console quoted; stakeholder listening review noted for T17/T19.
  - Commit: `feat(audio): Kwid three-cylinder synth layer and shift-cut duck`

### W5

- [x] **T7a — Fix double-counted rotation in wheel velocity (all cars), retune Tesla/4x4, re-baseline parity** `[opus]`
  - Files: `src/vehicle/vehicle.ts` (wheel-centre velocity starts from `this.velocity`, not `vAttach`), `src/vehicle/cars.ts` (Tesla/4x4 presets only if a behavioural scenario needs it), `scripts/fixtures/e2s2-parity.ts` and the `GOLDEN_*` arrays in `scripts/zero-alloc-workload.ts` (re-captured once, with provenance comments).
  - Work: amended R41 and ADR D13. Apply the one-line fix. Retune the Tesla/4x4 presets minimally until every pre-existing behavioural scenario passes again (balance understeer, counter-steer recovery, etc.), keeping their character. Then re-capture the fixtures on the corrected tree. Done on a tree WITHOUT the uncommitted T7 Kwid changes (stash them first, restore after).
  - Covers: R41 (amended), R42, R43. Evidence: before/after Tesla and 4x4 turning radius at full lock and 2 m/s; every pre-existing scenario PASS; new parity `mismatches: none`; D8 golden PASS; heap Δ = 0 B.
  - Commit: `fix(vehicle): stop double-counting body rotation in wheel-centre velocity`

- [x] **T7 — Kwid chassis, brakes, tires and suspension data** `[opus]`
  - Files: `src/vehicle/cars.ts` (mass, geometry, contacts, `wheelRadius` 0.293, inertias, MacPherson front and twist-beam rear kinematics, springs/dampers/ARB, steering lock, `BrakeSpec`, `TireSpec` incl. `tireMu`, `muLongScale`), `src/vehicle/suspension.ts` (per-axle kinematics objects only), `scripts/physics-smoke.ts` (K1 rest, K10, K11, K12, K13).
  - Work: design §2.3, §4.1, §4.3–4.6.
  - Covers: R13–R21. Evidence: K1, K10, K11, K12 (first pass), K13 pass; K21 bit-exact for Tesla/4x4 (kinematics objects distinct for the Kwid).
  - Commit: `feat(kwid): OEM mass, geometry, R14 tires, per-axle suspension, brakes and steering`

### W6

- [x] **T8 — DriverAids module: ABS and hill-start assist** `[opus]`
  - Files: `src/vehicle/aids.ts` (new), `src/vehicle/vehicle.ts` (construct in `setCar` when `spec.aids !== null`; the three hooks; telemetry `aidAbs/aidTcs/aidEsp/aidHsa`), `src/vehicle/params.ts` (`aidAbs`, `aidTcs`, `aidEsp` declarations only), `src/vehicle/cars.ts` (Kwid `aids` data), `scripts/zero-alloc-scan.ts` (`REGIONS`), `scripts/physics-smoke.ts` (K14, K15, K18, K19).
  - Work: design §5.1–5.2, §5.5.
  - Covers: R22, R23, R26, R29, R43. Evidence: K14 (with teeth), K15, K18, K19 pass; K21 bit-exact; Layer A scan includes `DriverAids.*`.
  - Commit: `feat(aids): ABS and hill-start assist for aid-equipped cars`
  - Notes: ABS `releaseRate` raised 15 → 60 /s and `applyRate` 5 → 3 /s (design §5.2 values let the slip exceed 0.3 for 47 ms on dry and 183 ms on grass). The model's low-speed velocity damper (`Vehicle.step`, `|v| < 0.05 m/s`) caps the free roll-back on an 8 % grade at about 2.5 cm/s, so K18 compares displacements and creep rates instead of a fixed 0.05 m bound. The tire's friction-ellipse clipping keeps lateral force on a locked wheel, so ABS-off still yaws on grass; the K15 teeth assert the lock-up instead of zero yaw.

### W7

- [x] **T9 [P] — DriverAids: traction control and ESP** `[opus]`
  - Files: `src/vehicle/aids.ts`, `src/vehicle/vehicle.ts` (`preDrive` wiring), `scripts/physics-smoke.ts` (K16, K17; K13 ESP-idle assertion).
  - Work: design §5.3–5.4 (torque plus brake TCS; bicycle-model yaw reference, outer-front/inner-rear braking, front-saturation gate).
  - Covers: R24, R25, R20, R43. Evidence: K16, K17 with teeth, K13, K3 (`ESP/TCS never active`) pass; K21 bit-exact.
  - Commit: `feat(aids): traction control and ESP`
  - Notes: TCS torque path integrates (falls at `torqueDownRate·min(1, torqueGain·Δκ)`, restores at `torqueUpRate`); the design's proportional target settled at ≈ 0.16 excess on grass, past R24's 0.15. `understeerGradient` measured 0.0009 (ESP-off ramp steer at 60 km/h, 0.26–0.39 g), not the 0.0015 estimate. ESP normalises yaw to the commanded turn direction and arms only after all four tires have been loaded for 0.3 s (airborne/landing suppression): the balance run (K13) starts inside the spawn drop, where the landing yaw kicks and the unloaded fronts' slip angles read as oversteer and understeer. K17 uses a sine with dwell (FMVSS 126 shape, 80 km/h, amplitude 0.8) instead of the handbrake yank: locked rears keep lateral force in this model, so the yank peaks at about 3.5° β with ESP off and has no teeth. K3 asserts TCS/ESP idle after the spawn drop settles (first 0.5 s with four loaded tires): `Vehicle.reset` spawns the Kwid about 0.44 m above its rest height (likely the chassis-contact ground term; pre-existing, out of scope), the driven wheels spin in the air and TCS cuts in, which moves K3 0–100 from 12.86 s to 13.68 s (still inside the band; T17 input). Layer A `REGIONS` gains `DriverAids.tractionControl` and `DriverAids.stability`.

- [x] **T10 [P] — Params, panel toggles, HUD aids/tach/gear** `[sonnet]`
  - Files: `src/vehicle/params.ts` (`kind`, group `'Ayudas a la conducción'`), `src/ui/panel.ts` (`buildParam` toggle, `setCar`, `setRideModel`, tach range, aids indicator, `setSprungMasses` removal), `index.html` (`#aids`, `#rpm-redline`), `src/main.ts:362-367`, `scripts/launch-check.mjs`, `scripts/touch-check.mjs`, pure `tachFill` + unit.
  - Work: design §5.6; Spanish labels (ABS, Control de tracción, ESP); `visibility: hidden` indicators that do not cover touch controls.
  - Covers: R27, R28, R38, R39, R46, R29. Evidence: `tachFill` `Object.is` unit for Tesla/4x4; `pnpm check:launch` lines quoted (`#aids` and `#rpm-redline` hidden for Tesla/4x4; Kwid gear 1–5/R shown; clean console); `pnpm check:touch` quoted with indicator rect not intersecting controls; `.launch/` screenshots.
  - Commit: `feat(ui): aid toggles, aid indicator, per-car tach scale and gear display`

### W8

- [x] **T17 — Calibration against the K bands** `[opus]`
  - Files: `src/vehicle/cars.ts` (Kwid numbers only), `docs/specs/e2-s2-kwid-realism/design.md` §4 note only if a derivation changes (coordinator-approved).
  - Work: design §4.7/§13 order: `tireMu` against K12, then `muLongScale` against K14, then engine/inertia against K3/K6/K7, then aid thresholds against K15–K17, K11. Record final values and measured results. No change to shared code.
  - Covers: R9–R12, R17–R19, R22–R25, R47. Evidence: full Kwid K1–K19 output quoted verbatim in the task notes; K9 and K10 values reported for stakeholder review; Tesla/4x4 hashes still bit-exact.
  - Commit: `tune(kwid): calibrate grip, power, brakes and aid thresholds to verification bands`
  - Notes: final values (before → after), all Kwid data in `cars.ts`:

    | Lever | Before | After | Oracle |
    |---|---|---|---|
    | `preset.tireMu` | 0.70 | 0.74 | K12 0.715 → 0.752 g |
    | `tire.muLongScale` | 1.20 | 1.15 | K14 39.64 → 40.91 m (press 41.5) |
    | `dragArea` (CdA) | 0.74 | 0.80 | K6 162.3 → 155.2 km/h |
    | `gearbox.efficiency` | 0.90 | 0.88 | K6/K7 |
    | torque curve 850–4000 rpm [N·m] | 58/66/72/77/82/86.5/90.5 | 55/61/66/71/76.5/83/89.5 | K7 17.3 → 21.4 s; K2 unchanged |
    | `aids.esp.muRef` | 1.0 | 0.75 | K15 (see below), K17 |
    | `engine.inertia` | 0.15 | 0.15 (unchanged) | K3 14.35 s |

    Root cause behind the drag and curve changes: the shared rolling-resistance term (`vehicle.ts:1027-1031`) is subtracted from the tire `fx`, and the wheel spin balance (`vehicle.ts:1050-1051`) feeds `fx·R` back, so on a rolling wheel the slip absorbs it and it dissipates no energy. At vmax the drive force is 918 N against 923 N of drag, with nothing for the 112 N of rolling resistance. Inside the §4.7 ranges (CdA ≤ 0.75, efficiency ≥ 0.88), K6 stays ≥ 159.8 km/h and K7 stays ≤ 18.3 s. A shared-code fix (rolling resistance as a wheel torque) is a follow-up. It would let CdA return to about 0.74 and the curve to the §2.3 shape. Design §4.7 has a T17 note. ESP `muRef` 1.0 asked for more yaw than the tires give (rCap above the K12 limit). On grass with `tireMu` 0.74, understeer braking on the inner rear, which ABS does not modulate (`aids.ts:365`), locked it for 690 ms (K15 FAIL). At `muRef` 0.75 (the measured K12 limit), the K17 ESP-on peak β falls from 7.0° to 4.1°, against 12.0° with ESP off. ABS, TCS and HSA thresholds needed no change. Spawn height: `Vehicle.reset` (`vehicle.ts:599-604`) takes `ground = max(heightAt − p.y)` over the chassis contacts and then adds `comHeight + 0.02`, so the contact depth (0.37 m for the Kwid sills) is counted on top of the CoM height. Shared code, and it is not derivable from Kwid data without breaking R13 clearance. Follow-up.
    K9 for stakeholder review: wheel inertia 0.55 / 0.50 kg·m², post-upshift settle 0.303 s, rpm rise in 1st 0 rpm/s in the first 0.25 s (the car is still in the spawn drop). K10: ride 1.31 / 1.50 Hz, roll 3.32° at 0.519 g (×1.55 the Tesla).
    `pnpm test:physics` (Tesla/4x4 parity: `[PASS] all 24 sequences hash bit-exactly — 132 checkpoints, mismatches: none`; D8 `paridad dorada — peorΔpos=0.00e+0 m`, `heap delta cero — Δ=0 B` ×3), Kwid block verbatim:

    ```
    ▶ E2-S2 T6: Kwid powertrain (K1 ratios, K2–K9)
      [PASS] K1 Kwid has its own engine and gearbox (not the legacy objects)
      [PASS] K1 5 forward ratios, reverse 3.090, final 4.214 (exact data)
      [PASS] K1 read-back: rpm / wheel rpm = ratio · final in every gear (± 1e-9) — max error 4.44e-16
      [PASS] K2 peak power 47.5–52.5 kW at 5250–5750 rpm — 49.99 kW @ 5500 rpm
      [PASS] K2 peak torque 87.4–96.6 N·m at 4000–4500 rpm — 92.00 N·m @ 4250 rpm
      [PASS] K2 torque nearly flat 4000–5500 (min/max ≥ 0.94) — 0.9435
      [PASS] K2 P(5500) ≤ 52.5 kW — 49.99 kW
      [PASS] K2 idle 750–1000 rpm, limiter in (5500, 6500] — idle 850, limiter 6200
      gears 1→2→3→4→5, upshifts at 39.8 / 73.9 / 118.1 / 150.8 km/h
      [IN  ] K3 0–100 km/h: 14.35 s (band 12.5–15.5)
      [PASS] K3 max rpm below the limiter up to 100 km/h, ≥ 2 upshifts — 5903 rpm, 2 upshifts
      [PASS] K3 ESP/TCS never active on the wheels over the 180 s full-throttle run (R24, R25) — 0 active substeps after settling at 1.21 s (spawn drop: 335 TCS substeps), ESP idle Infinity
      [PASS] R6 full throttle climbs 1→2→3→4→5 with no downshift — 1→2→3→4→5, 0 downshift(s)
      [PASS] K4 each upshift cut (driveCut < 0.5) within 0.25 ± 0.03 s — 0.253 / 0.253 / 0.253 / 0.253 s
      [PASS] K4 rpm ≤ limiter + overrev during cuts — 5903 rpm
      [IN  ] K6 terminal speed (Δv < 0.05 km/h over 5 s): 155.17 km/h (band 145–160)
      [PASS] K6 terminal speed in 5th, below the limiter — gear 5, 4738 rpm at the end, max 5903
      [PASS] K9 wheel inertia lighter than pre-story (0.70 / 0.65 kg·m²) — 0.55 / 0.5
      [PASS] K9 post-upshift rpm settle ≤ cut + ramp + 0.05 = 0.35 s — 0.303 / 0.303 / 0.303 / 0.303 s
      [info] K9 rpm rise in 1st (0–0.25 s): 0 rpm/s (pre-story 20279); wheel ω @0.5 s 1.09/1.08/1.27/1.27 (pre-story 8.23/8.26/2.00/1.98); 0–100 pre-story 9.25 s
      [PASS] K5 no hunting at 30 km/h: ≤ 1 gear change after 10 s — gear 2, 0 change(s), 32.1 km/h
      [PASS] K5 no hunting at 60 km/h: ≤ 1 gear change after 10 s — gear 4, 0 change(s), 61.1 km/h
      [PASS] K5 no hunting at 90 km/h: ≤ 1 gear change after 10 s — gear 5, 0 change(s), 89.0 km/h
      [PASS] K7 gear held in 5th — gear 5
      [IN  ] K7 80–120 km/h in 5th: 21.40 s (band 20–32)
      [PASS] K8 reverse: rpm / wheel rpm = 3.090 · 4.214 (± 1e-9) — 742 samples, max error 3.55e-15, 18.3 km/h back
      [PASS] K8 reverse: gear telemetry 0 (HUD "R") and driveCut dips on the direction change — min driveCut 0
    ▶ E2-S2 T7: Kwid chassis (K1 OEM read-back, K10–K13)
      [PASS] K1 mass 825 ±3 %, wheelbase 2.423 ±1 %, track within ±3 % of 1.387 / 1.382 — 825 kg, L 2.423 m, t 1.385 m
      [PASS] K1 contacts inside the 704 / 604 mm overhangs — z -1.95…1.55 in [-2.082, 1.649]
      [PASS] K1 front axle load 58–63 % (settled tire loads) — 61.6 % (2494/2494/1555/1555 N)
      [PASS] K1 settled ground clearance 0.185 ± 0.005 m — 0.1849 m
      [PASS] K1 loaded radius 0.27–0.29 m, unloaded 0.293 ± 0.005 m — loaded 0.2795 m (front deflection 13.5 mm), unloaded 0.293
      [PASS] K1 Kwid kinematics, hardpoints, brakes and tire are its own data (not the Tesla objects)
      [PASS] K1 brakes: front bias > 60 % (R21) — 77.0 % front, 3600 N·m, handbrake 1500 N·m
      [PASS] K10 ride frequency front 1.0–1.6 Hz, rear 1.1–1.8 Hz — 1.31 / 1.50 Hz; ζ bump 0.35/0.35, rebound 0.55/0.54
      [PASS] K10 steady 0.5 g roll > 1.4 × the Tesla’s — Kwid 3.30° @ 0.516 g, Tesla 2.14° @ 0.534 g (×1.54)
      [PASS] K11 turning circle (kerb-to-kerb) 10 ± 0.5 m — 10.04 m at 2.26 m/s, steerLock 34°
      [PASS] K12 skidpad max lateral 0.70–0.90 g (30 m radius) — 0.752 g at 14.93 m/s, ran wide (+6 m) at 134.9 s
      [PASS] K13 Kwid balance: understeer (aF − aR > 0.15°) and stable (β < 0.17 rad) — Δ=0.239°, β=4.2°
      [PASS] K13 Kwid balance with aids ON: ESP stays idle (R25) — aidEsp 1, ESP idle
    ▶ E2-S2 T8: driver aids (K14 ABS 100–0, K15 ABS on grass, K18 hill start, K19 no aids on others)
      [PASS] K14 Kwid ships aids data; the Tesla and the 4x4 have none (R29)
      [PASS] K14 ABS on: 100–0 km/h in 38–45 m (R22) — 40.91 m in 2.91 s, max |κ| 0.157, longest |κ|>0.3 0 ms, min front κ -0.157
      [PASS] K14 ABS on: no 50 ms window with |κ| > 0.30 above 5 km/h, ABS active (R23) — 40.91 m in 2.91 s, max |κ| 0.157, longest |κ|>0.3 0 ms, min front κ -0.157, active true
      [PASS] K14 / R25: ESP and TCS stay idle through the straight 100–0 stop — ESP/TCS idle
      [PASS] K14 teeth: ABS off locks the fronts (κ < −0.9) for > 50 ms and stops longer — 54.33 m in 3.93 s, max |κ| 1.000, longest |κ|>0.3 3760 ms, min front κ -1.000
      [PASS] K15 ABS on (grass + steer): no sustained lock, ABS active, car turns (|r| > 0.05 rad/s) — 55.90 m in 5.80 s, max |κ| 0.402, longest |κ|>0.3 7 ms, min front κ -0.342, mean |r| 0.206 rad/s
      [PASS] K15 teeth: ABS off locks the fronts on grass (κ < −0.9, > 50 ms) — 59.64 m in 6.17 s, max |κ| 1.000, longest |κ|>0.3 5840 ms, min front κ -1.000, mean |r| 0.197 rad/s
      [PASS] K18 8 % grade: held 1.9 s after release (displacement < 15 mm, hold active) — -5.9 mm at 1.9 s
      [PASS] K18 8 % grade: hold ends by 2.3 s and the car rolls back (rate > 3× the held creep) — held creep -3.1 mm/s, roll-back -23.8 mm/s after release
      [PASS] K18 3 % grade: no hold (below minGrade 5 %) — -6.3 mm at 1.9 s
      [PASS] K18 teeth: holdTime 0 clone rolls back > 3× further by 1.9 s — no HSA -43.3 mm vs HSA -5.9 mm
      [PASS] K18 throttle (0.5 at 0.5 s) releases the hold without roll-back and climbs — min -1.9 mm, +3.13 m at 4 s
      [PASS] K19 sport: aids null, aid telemetry stays Infinity, toggles change nothing — 100–0 47.0 m, hash 969080767b9310c2 / 969080767b9310c2
      [PASS] K19 offroad: aids null, aid telemetry stays Infinity, toggles change nothing — 100–0 46.9 m, hash 2fff167f6de53c0b / 2fff167f6de53c0b
    ▶ E2-S2 T9: driver aids (K16 traction control, K17 ESP)
      [PASS] K16 dry, TCS on: excess ≤ 0.15 except windows < 0.5 s (R24) — max excess 0.067, longest > 0.15 0.00 s, TCS idle, 124.1 m in 10 s
      [PASS] K16 grass, TCS on: excess ≤ 0.15 except windows < 0.5 s, TCS active (R24) — max excess 0.126, longest > 0.15 0.00 s, TCS active, 97.3 m in 10 s
      [PASS] K16 teeth: grass, TCS off exceeds 0.15 for ≥ 0.5 s and covers less ground — max excess 3.088, longest > 0.15 2.11 s, TCS idle, 63.9 m in 10 s
      [PASS] K17 ESP on: peak |β| > 3° below ESP off, |r| 1 s after < 35 % of peak, ESP active (R25) — peak |β| 4.1°, peak |r| 0.573 rad/s, |r| 1 s after 0.000 rad/s (0 %), ESP active
      [PASS] K17 teeth: ESP off still yaws ≥ 35 % of peak 1 s after the input — peak |β| 12.0°, peak |r| 0.704 rad/s, |r| 1 s after 0.286 rad/s (41 %), ESP idle
      [PASS] K17 gentle 0.3 g corner (40/60/80/100 km/h): ESP and TCS stay idle (R25) — lateral 0.31–0.33 g, active at none
    ```

### W9

- [x] **T18 — Determinism, allocation tripwire and final parity** `[sonnet]`
  - Files: `scripts/physics-smoke.ts` (K20, K21 final), `scripts/zero-alloc-workload.ts` (`runKwidAidsWorkload`), `scripts/zero-alloc-scan.ts` if regions are missing.
  - Work: design §8.5 and K20–K22: gauntlet twice with equal hashes; N = 9000 Kwid substeps with all aids and shifts active, zero `heapUsed` delta over 3 reps under `--expose-gc`. The D8 Tesla workload and GOLDEN stay untouched.
  - Covers: R41, R42, R43, R44, R45. Evidence: `pnpm test` quoted; `pnpm check:launch` and `pnpm check:touch` quoted; `./scripts/validate.sh` output quoted.
  - Commit: `test(e2-s2): Kwid determinism, aids allocation tripwire and final parity lock`

### W10

- [x] **T19 — ADRs D13–D18, backlog and evidence** `[haiku]`
  - Files: `docs/decisions.md` (append D13–D18 from design §12 in `## D# — title · date · status` format), `docs/backlog.md` (E2-S2 state and evidence), this file (checkboxes), spec and design `Status:` lines to `approved`.
  - Work: quote the T17/T18 tooling output; mark the stakeholder functional review (Kwid on `pnpm dev` and on phone via LAN: feel, look, sound, HUD) as the remaining gate before `done`.
  - Covers: R40 (traceability), Done gate. Evidence: `./scripts/validate.sh` quoted.
  - Commit: `docs(e2-s2): record ADRs D13-D18, backlog evidence and task completion`
  - Notes: the design §12 proposals were appended as ADRs D14–D19 (D13 already existed as the wheel-centre fix): proposal D13 → D14, D14 → D15, D15 → D16, D16 → D17, D17 → D18, D18 → D19. Spec and design `Status:` set to `approved`. T19 ticked; E2-S2 stays `in progress` until the stakeholder functional review (Kwid on `pnpm dev` and on the phone via LAN: feel, look, sound, HUD; Tesla/4x4 incl. the 30° 4x4 steer lock and the D13 handling change) and the validator report, then `done`.
  - T18 tooling output (`pnpm test`, run again at T19): `ℹ tests 33` / `ℹ pass 33` / `ℹ fail 0`; `[PASS] all 24 sequences hash bit-exactly — 132 checkpoints, mismatches: none` (K21); `[PASS] K20 Kwid aids gauntlet twice: 30 per-second state hashes identical (R42) — 30 hashes, final 200052a31911c867 / 200052a31911c867`; `[PASS] K20 teeth: hashes differ along the run (not a constant) — 29 distinct`; `[PASS] K22 kwid rep 1/2/3: heap delta cero — Δ=0 B, 9000 subpasos`; `[PASS] K22 kwid rep 1: ayudas y cambios activos — shifts=15, ABS=930, TCS=826, ESP=322, HSA=600 substeps`; `✅ TODAS LAS PRUEBAS PASAN`.
  - Coordinator note (T15 budget): "at most 6 k triangles per set" is read per wheel (4 068 triangles per wheel, 16 272 for four; GLB 250 KB ≤ 450 KB). Accepted by the coordinator; recorded in ADR D19.

## Post-validation fixes

Validator findings after T19, approved by the stakeholder, one commit each:

- **Upshift hunting on grades (MEDIUM, R6)** — `fix(drivetrain): prevent upshift hunting on grades`. On a 10 % grade at throttle 0.6 the Kwid hunted 2↔3, on 12 % at full throttle 3↔4 (the cruise and normal upshifts ignored the load). New `GearboxSpec.loadAwareUpshift` (legacy `false`, Kwid `true`): with throttle applied an upshift is only taken when the next gear, at the current throttle, still covers the filtered road-load estimate `F_wheel − m_eff·a` (τ 1 s), or the car would settle above `down(throttle) + hysteresisRpm` (grade term `m·g·sinGrade` from the velocity path held, the rest scaled with speed²). Closed throttle is not gated (lift-off upshifts unchanged). Allocation-free; `holdsInNextGear` and `nextGearForce` added to the Layer A regions (26 clean). Trade-off: on a steep grade at a fixed pedal the Kwid now holds the lower gear, which can sit at the limiter (10 % @ 0.6: 2nd at 6194 rpm), because the next gear cannot hold the grade.
  Evidence (`pnpm test`):
  ```
  [PASS] K5b no hunting on a 10 % grade @ throttle 0.6: ≤ 1 gear change in 60–150 s — 0 change(s), gears 1→2, gear 2 at 78.4 km/h, 6194 rpm
  [PASS] K5b teeth: load-aware gate off hunts on the 10 % grade @ throttle 0.6 (≥ 2 changes in 60–150 s) — 5 change(s), gears 1→2→3→2→3→2→3→2→3
  [PASS] K5b no hunting on a 12 % grade @ throttle 1.0: ≤ 1 gear change in 60–150 s — 0 change(s), gears 1→2→3, gear 3 at 114.8 km/h, 5740 rpm
  [PASS] K5b teeth: load-aware gate off hunts on the 12 % grade @ throttle 1.0 (≥ 2 changes in 60–150 s) — 3 change(s), gears 1→2→3→4→3→4→3
  [PASS] all 24 sequences hash bit-exactly — 132 checkpoints, mismatches: none
  [PASS] K22 kwid rep 1: heap delta cero — Δ=0 B, 9000 subpasos
  ```
  K3 14.35 s, K4 0.253 s cuts, K5 30/60/90 km/h 0 changes, K6 155.17 km/h in 5th, K7 21.40 s: unchanged and passing.
- **ESP kept ramping when switched off (LOW, R25)** — `fix(aids): release ESP immediately when switched off`. With `aidEsp` off the torque reduction snaps to 1 in the same substep. K17 gains `K17 ESP switched off mid-intervention: inactive within one substep` (pre-fix: torque 0.796 → 0.805, telemetry still active).
- **Cleanup (LOW)** — `chore(e2-s2): tighten K4 limiter check, red Kwid fallback paint, English comments`. K4 asserts rpm ≤ limiter during cuts (`5903 rpm`, R7), not limiter + overrev. Kwid fallback paint 0xa8161c (Vermelho Fogo, the GLB `Paint` sRGB, R32). New Spanish code comments translated; `PROFILE_KEEP` cites R30/R31.
- **Docs** — ADR D20 records the Kwid drag area 0.80 (revert to ≈ 0.74 under E2-S3).
