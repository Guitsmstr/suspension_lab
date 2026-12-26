# Decisions (ADR log)

Format (gate-enforced): `## D# — title · yyyy-mm-dd · status`
Status: `accepted` | `pending` | `postponed` | `superseded`.

## D1 — Fixed-step 1/300 s physics decoupled from render · 2026-10-01 · accepted

The tire model is too stiff for frame-rate steps. `Vehicle.step` runs at `PHYSICS_DT = 1/300 s` with an accumulator, capped substeps, and a max-frame-dt clamp; render interpolates between substeps. Guarantees RNF-01 determinism.

## D2 — Single source for tunable parameters · 2026-10-01 · accepted

Every adjustable parameter is declared in `src/vehicle/params.ts` (`PARAM_SPECS`); the UI panel is generated from it and car presets apply through `ParamStore`. No orphan constants in UI or physics code.

## D3 — Analytic terrain shared by physics and mesh · 2026-10-01 · accepted

`Terrain.heightAt` is the single height source; the render mesh and road carving derive from it, so physics and visuals can never disagree (RNF-03).

## D4 — Adopt spec-driven development (GIV port) · 2026-10-14 · accepted

Port the SDD flow from `giv/page`: `docs/spec.md` source of truth, per-story `docs/specs/<story>/` artifacts, `sdd` coordinator runbook, spec-author/implementer/validator roles, `./scripts/validate.sh` gate with pre-commit hook, one branch per story, stakeholder gates via the `question` tool. Adaptations vs GIV: pillars are performance + correctness (no security pillar — no secrets/forms backends here); roles run through the available `subagent` tool (no model tiering, no `jev_route` task router); the gate runs typecheck + physics tests + build (browser suites stay per-story manual); docs/code/commits in English, UI copy in Spanish.

## D5 — Gate files bootstrap exemption · 2026-10-14 · accepted

`scripts/validate.sh` and `.githooks/*` are outside the `main` allowlist so the gate cannot be weakened casually — but that blocks the initial harness install itself. Exemption: those paths may be ADDED on `main` only when absent from HEAD (one-time bootstrap); any later change requires a story branch. Implemented in the branch-policy step; no `--no-verify` bypass was used to land the harness.

## D6 — Hot-path allocation discipline: out-params + class-owned scratch · 2026-10-14 · accepted

All step/frame-path code (`Vehicle.step`, `CameraRig.apply`, `CarMesh.update`/`updateArm`, `GroundTiles.update`, `Minimap.update`, `RaceDirector.update`+`paint`) writes into caller-owned storage via out-params and class-owned scratch temporaries allocated once at construction/module scope. No pools or free-lists. Enforced by the Layer A static allocation scan (`scripts/zero-alloc-scan.ts`, run via `pnpm test`): it fails on allocation syntax in the hot-path regions. Rationale: V8 escape analysis is JIT-dependent and untestable; source-level guarantees are the only enforceable form of RNF-02. From E3-S1 design §9 (proposed D6).

## D7 — Fixed-capacity race history: ring buffer, overwrite-oldest, CAP = 256 · 2026-10-14 · accepted

`RaceDirector` history is two `Float64Array(HISTORY_CAP)` (t, p) + `head`/`size` indices with `HISTORY_CAP = 256`, covering the 3 s wrong-way window to ~85 fps sustained. Push overwrites oldest when full — no `push`/`shift`. Wrong-way trigger (−12 m), clear (> −2 m), and the `speedKph > 5` gate are unchanged. From E3-S1 design §9 (proposed D7).

## D8 — Zero-alloc enforcement acceptance parameters: N = 9000, M = 360, 1e-6 m / 1e-9 rel · 2026-10-14 · accepted

Layer B runtime tripwire pins N = 9000 phased physics substeps (30 s @ 300 Hz) and M = 360 frames (6 s @ 60 fps, 120 per camera mode, arms hidden 0–179 / visible 180–359), asserting zero `heapUsed` delta across 3 repetitions under `node --expose-gc`, plus a trajectory/telemetry parity fixture within 1.0e-6 m absolute / 1e-9 relative (booleans exact). The static Layer A scan is authoritative; the heap tripwire is a backstop. From E3-S1 design §9 (proposed D8).

## D9 — Small-world surface index + unified query + wheel-slot memo + 240 budget · 2026-10-14 · accepted

Small-world surface queries run through a dedicated `SmallSurfaceIndex` uniform grid (CELL = 8 m > R_MAX 6.9 m, so a 3×3 block provably contains every candidate) reducing to min-array-index for exact legacy first-match parity, a unified `surfaceInfoAt(x, z, out)` returning kind + `mu = SURFACE_MU[kind]` in one evaluation (road → paddock → whoops → grass order unchanged), and Vehicle-owned 5-slot (4 wheels + center) `stepId` memoization so each position evaluates at most once per substep. Per-substep budget 240 = 5 slot evaluations × 48 candidates/query, enforced by an instrumented smoke test (typical ~15–30, observed max=120/mean=65.1) and a 90601-probe 100% parity sweep asserting the 48/query ceiling (observed max=35). Ring path untouched (`RingTerrain`/`SwitchableTerrain` inherit the sampler fallback). From E3-S2 design §8 (proposed D9).

## D10 — Data-driven car pipeline · 2026-10-14 · accepted

Every value previously keyed by car identity now lives in `CarSpec` (`src/vehicle/cars.ts`): suspension hardpoints + tire-width factor, visual scalars/builders/shell chains, and the engine loop per car. Selection resolves from data on cold paths only (`Vehicle.setCar` via `buildCornerDefs`, the `CarVisual` constructor plus the async `create` attach-registry walk, `GameAudio.setCar`); hot paths (`Vehicle.step`, `CarMesh.update`/`updateArm`, `GameAudio.update`) keep reading baked instance fields, so D6 holds (Layer A scan regions unchanged, Layer B N=9000/M=360 tripwire green). Car-related E2E expectations derive from the roster exposed on `window.__sim` plus live sim state; track-order and badge-string literals stay frozen for E3-S4. The data-drivenness gate is a test-only synthetic fourth car in the headless smoke suite that FAILs on any hardcoded branch; the shipped roster stays 3 with exact per-car personalities (T8 parity: headless corner dumps byte-identical both sides, per-car smoke values distinct, launch green with zero console/page errors; the kwid deep-fallback contour carry-over is recorded as sanctioned per design §4). From E3-S3 design §12 (proposed D10 — D10 was the next free number, used as proposed).

## D11 — Headless race-rules suite + literal-free E2E oracles + minimal blocking lint · 2026-10-15 · accepted

Race rules (R1–R10) are proven by a `node:test` + `node:assert/strict` suite run headless as `node --test` over compiled output (`test:unit`; `test` runs unit-then-physics) with zero new dependencies — the same compile-then-run shape as the physics smoke. Observability is a cold/test-only contract: a per-test fake-`document` stub (`getElementById` returning `{ textContent, hidden }` records) proving painted text, plus additive scalar readonly getters on `RaceDirector` proving counting/semantics that `paint` throttles or hides; neither seam is called from any hot path (`update`/`paint` bodies byte-identical, D6 holds). The `tracks()` snapshot on `__sim` (built live from `TRACK_ORDER` + `TRACKS`, ring excluded) is the single track-content oracle for E2E: launch order/badges/counts/menu-pick derive from it with menu DOM as the independent cross-oracle, camera count derives from distinct observed `cameraRig.mode` values, and the touch visible set derives from the canonical control set minus sensor/tilt gating; behavior literals (camera bounds, throttle/steer values, timing/speed thresholds) stay literal per R15. Lint is an ESLint flat config (typescript-eslint recommended for `*.ts`, base recommended for `.mjs` scripts, `src/` + `scripts/` scope) wired as blocking `pnpm lint` (`--max-warnings=0` shape) in the gate; the lint toolchain is dev-only tooling, outside the zero-new-deps constraint that binds the unit runner. From E3-S4 design §9 (rejected: Vitest, jsdom, golden snapshots, warn-only lint), §7 (RNF-02: cold-only oracles, D7/D8 frozen), §8 (RNF-04: four suites green, zero console/page errors). T8 evidence: unit 22/22, Layer A 13 regions clean, Layer B heap Δ=0B ×3 + parity 0.00e+0, launch + touch validado, `all checks passed`.

## D12 — Compressed-first two-phase audio + per-car shell retention + staged loader + prod artifact exclusion · 2026-10-15 · accepted

Every sfx layer travels compressed: each of the 22 layers maps 1:1 by basename to checked-in `.opus` (primary — gapless loops, best ratio) + `.mp3` (fallback for browsers without Opus decode), same layer names, same `MIX` gains, same loop/oneshot semantics — only the transfer encoding changes. Encoding is reproducible via `scripts/encode-sfx.mjs` (ffmpeg wrapper, deterministic flags, skips up-to-date outputs) + `pnpm sfx:encode`; ffmpeg is a dev-machine prerequisite only, CI/Vercel never encode. `GameAudio.loadEssential(carId)` awaits only the active car's engine loop pre-first-frame (essential failure still throws into boot's `try` → `loader.fail`, FR-07 live); `GameAudio.loadDeferred()` loads everything else strictly post-first-frame via `requestAnimationFrame`, never throws (per-layer catch, silent degrade), and `ensureEngineLoop` lazily fetches a newly selected car's loop on switch. `CarVisual.create` keeps a per-car promise cache: boot preloads only the active car, the rest stay lazy, repeat switches re-mount the same instance with zero new `.glb` fetches (concurrent switches share one flight). The loader reports `BootStage` (`world` → `car` → `engine-audio` → `deferred-audio`) with Spanish labels; `finish()` no longer overwrites the status, so the fading screen leaves `Cargando audio ambiente…` while driving is already live and never blocked on deferred layers. Production output excludes authoring artifacts by construction: `vite.config.ts` sets `sourcemap: mode !== 'production'` (dev keeps maps) and `.blend`/`.blend1` sources relocate to `modeling/cars/` (Vite copies `public/` verbatim, so relocation is the mechanism); acceptance is a `dist/` checklist (zero `*.blend*`, zero `*.map`) plus a runtime `.wav`-fetch allowlist grep, not budgets. From E3-S5 design §10 (rejected: MP3-only, moving `.wav` masters, `public/` exclude plugin, `sourcemap: 'hidden'`, prefetch-all shells, caching parsed GLTF, awaiting deferred audio before `finish()`, byte/time budgets), §7 (RNF-02: hot-path bodies byte-identical, D6/D7/D8 frozen), §8 (RNF-04: four suites green, zero console/page errors).

## D13 — Wheel-centre velocity fix for all cars (rotation term counted once) · 2026-11-22 · accepted

The wheel-centre velocity in `Vehicle.step` (`src/vehicle/vehicle.ts`, about :897) started from `vAttach`, which already contains `ω × (pAttach − pos)`, and then added `ω × (pWheel − pos)` again. That double-counted the body rotation and roughly doubled turning slip, so every car turned at about twice its geometric radius. The defect predates E2-S2. It was found while calibrating the Kwid turning circle (K11: 17.8 m against the OEM 10 m). Stakeholder decision (2026-11-22): fix it for all cars inside E2-S2, not with a per-car legacy flag. The wheel-centre velocity now starts from the chassis velocity. Tesla/4x4 presets are retuned only as far as the pre-existing behavioural scenarios require. The T1 parity hashes and the E3-S1 D8 golden are re-captured once on the corrected physics and then frozen. E2-S2 spec R41 is amended to match. Rejected: a per-car `legacy` flag (keeps a known physics bug alive for two cars), and leaving the bug in place (the Kwid cannot reach its real turning circle or skidpad).

## D14 — Per-car powertrain, brake and tire data with legacy transcription · 2026-11-22 · accepted

Engine, gearbox, brakes and tire move into `CarSpec` (`src/vehicle/cars.ts`). The Tesla and 4x4 reference exact `LEGACY_*` constants, and bit-identity is proven by pre-story FNV state hashes (`scripts/fixtures/e2s2-parity.ts`). The Kwid gets its own OEM-based data. From E2-S2 design §12 (proposed as D13; renumbered because D13 is the wheel-centre velocity fix).

## D15 — Data-gated driver aids module (`DriverAids`) · 2026-11-22 · accepted

Driver aids live in `src/vehicle/aids.ts`, wired from `src/vehicle/vehicle.ts`. ABS uses a slip-hysteresis modulator, TCS a torque-plus-brake controller, ESP a bicycle-model yaw reference with outer-front/inner-rear braking, and HSA an edge-triggered 2 s hold. The module is `null` for cars without aids (the Tesla and 4x4), and the aids are toggled through 0/1 params rendered as checkboxes generated from `PARAM_SPECS` (D2). From E2-S2 design §12 (proposed as D14).

## D16 — Reflected engine inertia and anisotropic friction ellipse · 2026-11-22 · accepted

Reflected engine inertia (`drivetrain.ts`) and an anisotropic friction ellipse (`tire.ts`, `muLongScale`) are the physically correct levers that let the 0–100 km/h time (R10) and the grip and launch bands (R19, R22) coexist under the sprung-only translational model. Both are identity at their legacy values, so the Tesla and 4x4 paths stay bit-exact. From E2-S2 design §12 (proposed as D15).

## D17 — Per-axle suspension kinematics in car data · 2026-11-22 · accepted

Suspension kinematics are per axle and come from car data: MacPherson front and twist-beam rear for the Kwid. The Tesla and 4x4 reference the existing kinematics objects, unchanged. From E2-S2 design §12 (proposed as D16).

## D18 — Per-car engine audio map plus synthesized firing-order layer · 2026-11-22 · accepted

The engine rate map comes from per-car data (`src/audio/gameAudio.ts`). A Web Audio 1.5-order firing-order layer is built cold, changes only through `setTargetAtTime`, and a data-driven shift-cut duck is applied on gear changes. No new recordings are added. From E2-S2 design §12 (proposed as D17).

## D19 — Kwid asset rebuilt in Blender; `kwid_tripo.glb` retired · 2026-11-22 · accepted

The Kwid is `kwid_body.glb` plus regenerated wheels (`kwid_wheels.glb`, 165/70 R14) under an exact-dimension, no-logo, flat-material contract; the validator inspects the `.glb` node and material names. The Kwid payload is at most 1.55 MB. `kwid_tripo.glb` is retired: it carried the old proportions (bodyShiftZ −0.053, 1.42 m track) and about 1 MB of payload. From E2-S2 design §12 (proposed as D18).

Coordinator note (2026-11-22, T15 wheel budget): the T15 budget "at most 6 k triangles per set" is read per wheel. Each wheel set is 4 068 triangles, 16 272 for the four wheels, and the wheel GLB is 250 KB against the 450 KB limit. Accepted by the coordinator.

## D20 — Kwid drag area 0.80 compensates non-dissipative rolling resistance · 2026-11-22 · accepted

The Kwid ships `dragArea` 0.80 (Cd ≈ 0.40 × ≈ 2.0 m²), above the 0.70–0.75 range of E2-S2 design §4.7 step 4 and the ≈ 0.74 envelope estimate. Context (T17 calibration, design §4.7 note): the shared rolling-resistance term in `src/vehicle/vehicle.ts` is subtracted from the tire `fx` and the wheel spin balance feeds `fx·R` back, so on a rolling wheel the slip absorbs it and it dissipates no energy (measured at vmax: drive force 918 N against drag 923 N, nothing for the 112 N of rolling resistance). Inside the §4.7 ranges K6 stays ≥ 159.8 km/h and K7 ≤ 18.3 s, so Kwid-only data absorbs the missing loss: CdA 0.80, `efficiency` 0.88 and the torque curve below 4000 rpm lowered by about 7 % (peak and K2 unchanged). Consequence: the value is a calibration stand-in, not a measured Cd. When E2-S3 (rolling resistance as a wheel torque) lands, the Kwid `dragArea` reverts to ≈ 0.74 (and the curve to the §2.3 shape) and K3/K6/K7 are re-calibrated. Rejected: fixing the shared rolling-resistance code inside E2-S2 (changes the Tesla/4x4 physics and the parity hashes; out of scope).

## D21 — Suzuki Jimny JB74 as the 4th car; E2-S8 spec resolutions · 2026-12-08 · accepted

The garage gains a 4th car, a Suzuki Jimny JB74 (2018+, 3-door, 1.5 K15B, 5-speed manual, ALLGRIP PRO part-time 4WD with low range, rigid axles front and rear). It is added to `CAR_ORDER` after the Kwid. The existing "Todoterreno 4x4" is not turned into a Jimny, and the Tesla, the 4x4 and the Kwid stay bit-exact. No existing parity fixture is re-captured; a Kwid golden is captured on the unmodified tree before any shared-code change (E2-S8 spec R66). The rigid-axle suspension, per-car differentials and travel limits, transfer coupling with low range, an idle governor and hill descent control are all new, opt-in, per-car capabilities in car data (D10). Cars that do not declare them take today's code path.

Stakeholder resolutions (2026-12-08):
1. The Jimny crawls at idle in 4L with no pedals, through a Jimny-only idle governor (R21).
2. The body colour is Jungle Green; a black roof is optional (R51).
3. The engine sound is synthesized only, with no new recordings (R57, D18 precedent).
4. A/T 195/80 R15 tyres, instead of the OEM H/T fitment (R34).
5. Transfer controls (R15–R17, R42, R44): the `L` key cycles 2H → 4H → 4L; one touch button; a "Tracción" panel selector; 4L only when stopped; 2H↔4H below 100 km/h; ESP suspended in 4L. HDC is off by default and holds 10 km/h in 4H and 5 km/h in 4L.

Rejected:
- Retuning the generic 4x4 into a Jimny. It breaks that car's parity and loses a distinct garage entry.
- Faking rigid axles with zero camber gain on independent corners. That cannot reproduce axle roll, coaxial wheels or articulation.
- A new engine recording. The stakeholder chose synthesis.

From the E2-S8 spec (`docs/specs/e2-s8-suzuki-jimny/spec.md`).

## D22 — Opt-in rigid-axle suspension (2-DOF axle, vertical pre-pass) · 2026-12-08 · accepted

Cars may declare `suspension.rigid` per axle. A rigid axle is one unsprung body with heave and roll, integrated in a vertical pre-pass before the corner loop. Springs and dampers act at the coil seats (`springBase`), and wheel camber follows axle roll; the tyre receives road-relative camber. The travel clamp pivots the axle about the other wheel. The diff housings are axle-carried ground contacts. Per-car `suspension.travel` replaces the module travel constants through a same-shaped stop expression. Corners without a rigid axle run today's statements verbatim behind a baked boolean, so the Tesla, 4x4 and Kwid stay bit-exact. Rejected: zero camber gain on independent corners; a full multibody link model; integrating the axle inside the corner loop. From E2-S8 design §3.

## D23 — Transfer case: centre-lock velocity projection, effective final drive, 4L idle governor · 2026-12-08 · accepted

`CarSpec.transfer` (null for the other cars) adds 2H/4H/4L state on `Vehicle`. Mode requests come only from cold paths (key, touch, panel) and are gated by speed: 2H↔4H below 100 km/h, 4L only below 1 km/h. In 4H/4L, a momentum-conserving projection after wheel-spin integration equalises the front and rear carrier speeds while keeping the left/right differences; wind-up emerges from tyre slip. Low range rewrites the stored effective final drive (gearbox final × 2.002) on mode change only. In 4L, an idle governor holds idle while a drive-intent latch is set; the throttle sets the latch, and the brake, reverse or leaving 4L clear it. Rejected: a torsional spring centre coupling, which adds a stiff mode; a fixed 50/50 split, which is not a lock. From E2-S8 design §4.

## D24 — Per-car differential lock factor, A/T surface grip, total translational mass for rigid-axle cars · 2026-12-08 · accepted

`CarSpec.differential` passes the lock factor per axle: legacy 0.35 (equal to the old default argument), Jimny 0, open. `tire.surfaceGrip` scales μ on dirt and grass (Jimny A/T; null elsewhere). `chassis.translationalMass: 'total'` divides the horizontal force by the full mass for rigid-axle cars, because the links carry the axles with the body. `'sprung'` keeps the legacy expression. All three are identity at their legacy values. From E2-S8 design §3.7 and §5.

## D25 — Brake LSD, ESP suspension in low range, hill descent control in DriverAids · 2026-12-08 · accepted

The TCS brake path doubles as a brake LSD with Jimny gains. In 4L it is brake-only (no torque cut), and ESP is suspended (`espSuspended` drives the "ESP OFF" HUD flag). HDC (`aids.hdc`, null for the Kwid) is a PI controller producing an internal brake pedal, maxed with the driver's brake so ABS modulates it. It has its own slip cap below the ABS speed floor and is overridden by any pedal. Default off; it holds 10 km/h in 4H and 5 km/h in 4L. From E2-S8 design §6.

## D26 — Jimny asset: procedural Blender build via MCP, fitted-shell loader, ≤ 1.6 MB · 2026-12-08 · accepted

The Jimny is an original model built procedurally in Blender through the MCP from a checked-in, deterministic build script, `scripts/jimny_build.py`. Its source is `modeling/cars/jimny.blend` (not shipped, D12). The model has named material zones (`Paint`, `Roof`, `Black`, `Glass`, `Lamp`, `LampRed`, `Rim`, `Tyre`, `AxleBlack`), no logos or text, and it is exported by `scripts/jimny_export.py` to `jimny_body.glb` and `jimny_wheels.glb`, ≤ 1.6 MB total, loaded lazily. `generate_3d` is not used for shipped geometry (topology, material zones, licence clarity). The wheel and axle geometry is also original, built by `scripts/jimny_wheels_build.py`. Both GLBs are original work by the project author, all rights reserved, same terms as the rest of this repository. No separate asset licence or third-party generator terms apply; see [the companion notice](public/assets/cars/JIMNY-NOTICE.md). `loadKwidShell` is generalised into a fitted-shell loader with identical Kwid behaviour. A three.js procedural `'jimny'` builder is the fallback. The black roof is a data flag (`visual.blackRoof`, default `false`) that recolours the `Roof` zone; the choice is deferred to the functional review. From E2-S8 design §9.

## D27 — Generalised engine synth spec with per-car cached waves · 2026-12-08 · accepted

`EngineAudioSpec.synth` gains optional `harmonics`, `oddEmphasis`, `subRatio`, `filterBase`, `filterPerRpm`, `rockFadeRpm` and `loopMix`. Their defaults equal today's constants, so the Kwid sounds and computes the same. The periodic wave is cached per car and swapped on car change (cold). The Jimny is a 2nd-order inline-4 layer (no half-orders) over the existing CC0 4-cylinder loop, re-mapped to the 2nd order, with no new recordings (D21). A test-only offline probe checks the peak: Jimny 100 Hz and Kwid 75 Hz at 3000 rpm. From E2-S8 design §7.

## D28 — Visible rigid axles (render only) · 2026-12-08 · accepted

Stakeholder resolution on the E2-S8 design: the Jimny draws its axle tubes and differential housings (`Axle_F`/`Axle_R` in `jimny_wheels.glb`, material `AxleBlack`). Each frame they are posed from the interpolated hub positions (midpoint plus roll angle), so heave and articulation are visible. The housing geometry matches the physics contact (`housingX`, `housingDrop`). The axle nodes are gated on `suspension.rigid`, so the other cars build nothing and pay no per-frame cost. The procedural fallback draws the same axles. The physics is unchanged. From E2-S8 design §9.5.

## D29 — Kinematic open differential for the Jimny (opt-in) · 2026-12-08 · accepted

T13 found that the shared torque split (`splitAxleTorqueInto`, lock 0) hands each wheel half the axle torque regardless of what the other wheel can react. A cross-axled Jimny with TCS off then drove 54.1 m instead of sitting, so J10/R41 could not pass and the brake LSD had nothing real to rescue. Stakeholder decision: model a real open differential (speed-sum constraint, equal side-shaft torque limited by the lower-reaction wheel) for the Jimny only, behind a per-car data flag that defaults off; Tesla, 4x4 and Kwid stay bit-exact. Rejected: relaxing J10 to informational (the Jimny would be more capable off-road than the real car). Implemented by new task T13b in `docs/specs/e2-s8-suzuki-jimny/tasks.md`.

## D30 — 40 % climb required only in 4L · 2026-12-08 · accepted

At 800 rpm the K15B gives about 88 N·m and there is no clutch-slip launch, so a 40 % climb from rest in 4H is out of reach (measured −57.5 m), while the design's 6.0 kN estimate assumed the 130 N·m peak. Stakeholder decision: the 40 % climb is asserted only in 4L (as a real driver would use it); 4H is printed as informational. Rejected for this story: a Jimny-only launch-rpm floor (it pre-empts E2-S7, launch rpm / clutch slip). Applied in T15.


## D31 — J10 cross-axle test uses μ 0 on the lifted diagonal · 2026-12-09 · accepted

With the kinematic open differential (D29, T13b) a diagonal pair on μ 0.02 still pushes the Jimny forward: each spinning wheel's sliding friction plus the equal torque it sends to its grip partner add up to ≈ 0.02·m·g ≈ 215 N, above the rolling resistance (0.014·m·g ≈ 150 N), so the TC-off "teeth" crept 2.3 m in 10 s, which is correct physics for that μ. Stakeholder decision: the J10 diagonal wheels represent truly lifted wheels, so the test sampler uses μ 0 there (TC off 0.003 m). Rejected: relaxing the < 0.3 m teeth threshold.

## D32 — Jimny TCS brake gain 2400 N·m per unit slip · 2026-12-09 · accepted

With the kinematic open differential the spinning wheel's left/right difference mode carries only the wheel inertia (I_w ≈ 1.2 kg·m²) instead of the per-wheel share of the 4L reflected engine inertia. The TCS brake is explicit and proportional on slip, so its per-step loop gain is brakeGain·dt·R/(I_w·vRef) ≈ brakeGain·0.0008; the design value 6000 gave ≈ 4.8 (> 2, unstable), a front-axle limit cycle that held the 4L HDC descent at 2.10 km/h, so HDC never engaged (J22 failed). Stakeholder decision: the Jimny `aids.tcs.brakeGain` is 2400 (loop gain ≈ 1.9 < 2); per-car data in `cars.ts`, so other cars are unchanged (bit-exact parity). Sweep, J10 TC on / TC off (μ 0) and J22 4L: 6000 → 4.63 m / 0.003 m / 2.10 km/h (fail); 2400 → 7.56 m / 0.003 m / 5.00 km/h; 1200 → 35.6 m / 0.003 m / 5.00 km/h. Supersedes the design §6.1 gain of 6000. Rejected for this story: brake-pressure dynamics in the TCS path (an aids redesign).

## D33 — Jimny spare kept above the 49° line by geometry; axle holder stretched to the hub distance · 2026-12-09 · accepted

Two implementation decisions inside E2-S8 design §9 (T10), both render-only. (1) The T3 spare sat 5 cm too far back: 3.704 m long with the spare (R48 3.645) and the true rear low point at 47.75°, below the 49° departure line of design §9.2. `scripts/jimny_build.py` now centres the spare 0.1175 m behind the tailgate skin (2 cm gap): 3.654 m with the spare (+0.25 %) and the departure is 49.07° both with and without it (bumper-limited). Rejected: a spare-bottom point in `chassisContacts` (a physics change for a modelling error; the real JB74 spare clears the 49° line). (2) The physics keeps each rigid-axle hub at its lateral station (`s` is vertical in the body frame), so the hub distance grows as 1/cos(roll); a rigid tube rotated by atan2 would leave its ends ≈ 9 mm off the hubs at the 9.3° J12 pose. The axle holder is scaled along its own axis by hubDistance/track (zero allocations), which keeps the tube ends on the hubs (smoke: 0.000 mm); the housing moves by < 2 mm. Rejected: rotating hub positions in the physics (parity).

## D34 — Jimny T15 calibration: dirt grip 1.22 and the J16 constant-steer ratio method · 2026-12-09 · accepted

Two decisions from the T15 calibration (E2-S8). (1) The J16 surface ratios (R34) are measured with a constant-steer ramp (ISO 4138 style: fixed steer for a 30 m circle, 0.08 m/s² speed ramp, max 0.5 s mean of v·r, stop at 15° body slip) on asphalt, dirt and grass for the Jimny and the Kwid. The asphalt band keeps the K12 30 m skidpad tracker (0.699 g), but that tracker cannot hold its line on dirt or grass: its slow integral mode diverges at low cornering stiffness (Kwid and Jimny both, ≈ 0.12 g readings). (2) The Jimny `tire.surfaceGrip.dirt` goes from the design §2.2 value 1.18 to 1.22, the same as grass. At vehicle level the rear-driven, tall Jimny keeps less of its tyre μ on dirt than the front-driven Kwid: with factor 1.0 its dirt ratio would be ×0.93 of the Kwid's, and 1.18 measured ×1.097 (< 1.10). With 1.22 it measures ×1.134 (grass ×1.286). The rest of the calibration stays inside the design and research ranges: `dragArea` 1.30 (top of the research Cd·A envelope 1.15–1.30, so no D20-style stand-in), driveline `efficiency` 0.88 (research top-speed check), torque below 3000 rpm +5 % (2500 rpm +3 %), `tireMu` 0.82, `steerLock` 32°. Other cars are untouched (bit-exact parity). Rejected: a lower bar for the dirt ratio, and a dirt factor above the grass one.

## D35 — J7 wind-up measured with a virtual shaft dynamometer · 2026-12-09 · accepted

The stock engine and its torque cut cannot hold 2 m/s at full lock in 4H. The J7 test drives the shaft with a speed-feedback torque source, downstream of the engine torque cut, retaining the default brake aids, tyres, differentials and transfer physics. It measures the applied torque only after settling, requires both runs to hold 2 m/s within 0.02 m/s, and checks the R14 ratio. This is a test fixture, not a change to vehicle behaviour.

## D36 — Rigid wheel roll follows the rendered hub line · 2026-12-09 · accepted

The rendered axle and its wheels share the same roll from the interpolated hubs, including the visual tyre-deflection offset. Front wheels steer about the rolled up axis. The independent wheel render path and side-relative tyre camber in the physics are unchanged.

## D37 — Brake LSD uses same-axle slip in the drive direction · 2026-12-09 · accepted

The R41 brake LSD reuses the TCS brake path, but applies it only to excess drive slip over the axle peer. The Jimny opts in through aid data. In reverse, signed drive torque determines the slip direction and the reverse accelerator does not count as service braking for TCS. Low range still has no engine torque cut; legacy TCS keeps its original behavior.

## D38 — Procedural Jimny fallback dimensions are car data · 2026-12-09 · accepted

The fallback uses CarSpec for ground height, axle stations, tyre radius, body proportions and overhangs. The render builder retains only the primitive styling and offsets from those dimensions; it does not set the physical geometry.

## D39 — R44 pedal deadband and HDC slip protection without ABS · 2026-12-09 · accepted

This reconciles R44 with E2-S8 design §6.3. “Pressed” means throttle or brake input at or above 0.05: smaller inputs do not cancel HDC, so keyboard, touch and tilt noise cannot override it. At the threshold either pedal cancels HDC in the same substep. The engagement logic is unchanged.

HDC uses ABS where available. With ABS switched off at any speed, or below its speed floor, HDC limits its own per-wheel brake torque using `slipCap`. It retains pressure modulation and bounds the one-step brake impulse so HDC does not drive wheel speed past the slip limit. The driver’s brake request remains independent and unmodulated with ABS off. This fallback is Jimny-only; legacy cars retain their brake behavior.

## D40 — Guard the post-LSD 4H climb measurement · 2026-12-09 · accepted

D37 (`1b1a83b`) changed the 4H reading from 20.0 m at 24.7 s to 9.3 m at 40 s. The old brake path braked both wheels on each axle even at equal slip (about 225 N·m per wheel at 0.05 s). The peer-aware LSD correctly does not: it cannot transfer torque between equally slipping wheels. The remaining high-range engine torque cut acts on the initial common slip, extending rollback before the car recovers; once settled the LSD is idle and the torque factor is 1. Restoring common-slip braking reaches 20.0 m but fails the J10 equal-slip check, and forcing forward-only slip still gives 9.3 m and breaks reverse J10. Keep D37 and guard the current measurement at 9.0 m; D30 still requires the 20 m climb only in 4L.

## D41 — Exercise Baja whoops on the real dirt course · 2026-12-09 · accepted

J18 keeps its straight 60 km/h rock stress run and adds a continuous 60-second Baja run using the shipped centerline and analytic heights. The test targets 60 km/h over the whoops and slows for the bends to stay on the course. It forces dirt grip because the shared road surface lookup can report asphalt where tracks overlap. Production surface lookup is unchanged.

## D42 — Refine the Jimny silhouette within the existing body asset · 2026-12-09 · accepted

Keep the stakeholder-approved green roof and the D33 spare. Use a 7° windscreen rake, a rounded rear quarter window, black sill and rolled bonnet lip to define the side profile. Model the five grille slot surrounds in the existing Black and Lamp zones so their edges catch light without textures or a new material. The wheel asset and physics remain unchanged.

## D43 — E2-S10 Jimny body detail: spec-only SDD for a visual-only asset pass · 2026-12-09 · accepted

The stakeholder asked for clearly readable JB74 side doors and tailgate plus a dimension and shape correction of the Jimny model. Because the change is visual only (build scripts and GLBs, no physics, gameplay or `src/vehicle/` changes), the stakeholder approved the spec `docs/specs/e2-s10-jimny-body-detail/spec.md` and waived the design and tasks gates. The gate (`./scripts/validate.sh`, launch check) still applies, and so do the asset constraints of D26/D33 (zone names, ≤ 1.6 MB, departure angle ≥ 49°, original work). Implemented by a `pi` subagent (`openai/gpt-6.2-astra`, thinking medium).

## D44 — E2-S11 Jimny accessories: spec-only SDD for a visual-only asset pass · 2026-12-09 · accepted

The stakeholder asked for the accessories a Jimny usually carries, and chose all four offered sets: rear ladder + roof rack, snorkel, side steps + mud flaps, and a front bar with tow hooks and auxiliary lamps. The change is visual only (build script and GLB). As with D43, the stakeholder approved the spec `docs/specs/e2-s11-jimny-accessories/spec.md` and waived the design and tasks gates. The accessories must keep the visual approach (≥ 37°), breakover (≥ 28°) and departure (≥ 49°) angles, so they do not visibly clip terrain that the unchanged physics contacts clear.

## D55 — Jimny rear ladder on the right side (stakeholder correction) · 2026-12-09 · superseded

The stakeholder corrected E2-S11 R1: mount the ladder on the fixed right rear quarter (−X when looking forward from behind). Both feet stay forward of the tailgate and the rails return to the right rack perimeter. This keeps the hinges, lamps and spare clear without moving them.

Recorded on `main` as D45 while the Cocora branch used the same number; renumbered at the merge of 2026-12-23. Superseded by D48: the rebuilt body carries the ladder on the right, on the tailgate hinge side.

## D45 — Trocha del Cocora replaces Estadio Rallycross as an isolated trial world · 2026-12-09 · accepted

The stakeholder asked for a trail where the Jimny shines as a crawler and climber, not a racer. Estadio Rallycross is replaced by "Trocha del Cocora", a Colombian coffee-region trial course with its own world. Like the ring, it has its own terrain sampler, surface index, obstacles and bounds, so retained tracks and every car keep bit-exact parity and the trail does not depend on the E2-S9 overlapping-surface bug. Baja Whoops is kept because J18 uses it. The trail has seven sections, each with automated acceptance: mud ramp, cross-axle ruts, rock garden, HDC descent, hairpins, log steps + ditch, and a ford of at most 0.30 m. It adds the surfaces mud, rock, gravel and shallow water. Scoring rewards clean passage, not time. The effects are render-only, bounded and pooled, with a reduced mobile tier. Process (efficiency, stakeholder 2026-12-09): one story with spec, design and tasks approved in a single combined gate, and six sequential tasks by one `pi` worker (`openai/gpt-6.2-sol`, thinking medium). Artifacts: `docs/specs/e2-s12-trocha-cocora/`.

## D46 — Synchronize Jimny launch checks with the simulation · 2026-12-09 · accepted

The launch harness pauses physics while scripting transfer-case speeds, but still sends the real keyboard and panel inputs. It waits for car activation, the observed speed or stop, and the resulting mode or fresh notice. It resumes physics after an accepted shift so the next step can publish HUD telemetry. Fixed delays could sample before the frame that consumed L, and physics could change the scripted speed before that frame. The launch check builds and serves an isolated production preview on an ephemeral loopback port unless `LAUNCH_URL` explicitly selects an existing server. The deterministic gate is unchanged.

## D47 — Realistic Jimny: rebuilt shell and no ink outline · 2026-12-22 · accepted

The stakeholder asked for a realistic Jimny and explicitly waived the approval gates for this change. It is visual only: no physics, contacts or gameplay change, and the provenance rules of D26 still hold (procedural, unbranded, ≤ 1.6 MB). `scripts/jimny_build.py` now cuts real window apertures with tinted alpha-blended glass over a modelled cabin, presses the body side from a cross-section, rakes the windscreen 17° (supersedes the 7° of D42), drops the front door sill line, makes the bonnet flush with the wings, and builds headlamps from a bezel, bowl, projector and clear dome. The round indicators move from the bumper ends to beside the headlamps, as on the JB74 (supersedes that part of E2-S10 R4); the bumper ends carry fog lamps. The front bar is narrower so it does not cover the headlamps. The wheels are gunmetal twin-spoke alloys instead of steel discs. The paint is darkened to #33442B because the scene exposure washed #475E37 out to pastel.

`visual.outline` is new per-car data: the Jimny sets it to false and skips the ink hull and edge lines; the other cars keep them. Rejected: a downloaded or generated model (licence, topology and material zones, D26).

## D48 — Jimny rear ladder on the hinge side · 2026-12-22 · accepted

The stakeholder noticed that the ladder sat on the side where the tailgate opens. Photographs of the JB74 confirm that, seen from behind, the hinges are on the right and the handle on the left, and that ladders bolt next to the right-hand hinges. The ladder moves to the right and becomes the narrow type, so its rails clear the spare. This supersedes "on the left of the tailgate" in E2-S11 R1. The spare moves 8 cm towards the hinges, the gate handle becomes a recessed unit on the free side, and the rear lamps become horizontal, all as on the reference car. Visual only.

## D49 — Jimny profile matched to a JB74 side photograph · 2026-12-22 · accepted

The stakeholder asked for the profile to be compared with a photo. A real JB74 side view and the model were scaled by the wheelbase and overlaid. The rebuilt profile takes from it: a small quarter window between broad body-coloured pillars, wide trapezoidal flares, a 24° windscreen (supersedes the 17° of D47), a longer and lower door, vented cowl corners, the nose and tail set back from low protruding bumpers, a spare 17.5 cm lower, a wing repeater, a fuel flap and five forked-spoke alloys. The exposed front door hinges of E2-S10 R1 are removed, because the real car shows none.

The low rear bumper does not meet the 49° departure limit as this repository measured it, from the contact patch (41.5°). It meets it by the tyre-tangent definition (50.0°), which is the one now used for the E2-S10 R3 and E2-S11 R3 departure limits (supersedes that part of D33). Physics contacts are unchanged, so on steep exits the visual bumper can touch terrain that the physics clears.

## D50 — PC interface redesign, manual graphics level, stacked branch · 2026-12-22 · accepted

The stakeholder approved the E4-S1 mockup and plan. The PC game opens on a start screen, menus stop the simulation, tuning and telemetry move to a drawer, and graphics is a manual Alta/Baja choice (default Alta) that applies in every track; there is no automatic level on PC. Phone layout and its automatic low quality in Cocora do not change. As an exception to hard rule 7, also approved, `feat/e4-s1-pc-interface` is cut from `feat/e2-s12-trocha-cocora` because the story changes the Cocora HUD; E2-S12 must merge first.

## D51 — Slipping launch clutch, road-speed shifting, grip-aware traction control, simulated ford water · 2026-12-22 · accepted

The stakeholder reported that the Jimny stops with two wheels in the air, that cars pull away softly and shift on wheelspin, and that the ford looks unreal. Measurements confirmed all of it (`docs/specs/e2-s13-driving-realism/spec.md`). The engine now revs through a launch clutch in all four cars, gears follow road speed, traction control never cuts below the estimated grip and leaves single spinning wheels to the brakes (in low range too, superseding the brake-only rule of D25), and the ford runs a small visual wave simulation. This changes every car, so the frozen parity recordings of E2-S2 R41 and E2-S8 R66 are recaptured once. As an exception to hard rule 7, also approved, `feat/e2-s13-driving-realism` is cut from `feat/e4-s1-pc-interface`; E2-S12 and E4-S1 merge first.

## D52 — Jimny brake LSD tracks the grounded wheel like an electronic diff lock · 2026-12-22 · accepted

The stakeholder asked for the lifted wheels to behave as if a diff lock were engaged. Suzuki's Jimny page describes Brake LSD Traction Control: if two diagonal wheels lose grip, it brakes them and redistributes torque to the other two (https://www.globalsuzuki.com/automobile/lineup/jimny/). Suzuki publishes no thresholds or timing; owners and testers describe a real lag, so the numbers here are ours. The pressure now tracks the torque that keeps the free wheel within about 1 km/h of its peer, building at up to 12 000 N·m/s. It stays a brake: it absorbs as much torque as it passes on, so at part throttle it is weaker than a mechanical lock, as in the real car. An engine-side compensation was not added because no source describes one.

## D53 — Cocora drawn from world position with CC0 photographic layers · 2026-12-22 · accepted

The stakeholder approved a realistic Valle de Cocora whose pieces can later dress a drive of about 28 km (E2-S14). Hills, soil, grass, forest and palms are functions of world position, so they do not repeat and need no hand-placed tile. Textures, boulders and ferns are CC0 Poly Haven scans; palms, trees, clouds and grass are original. This replaces the "original meshes only" visual rule of E2-S12. The marked corridor keeps its exact height and grip, so no recording was recaptured.

At full Retina density the valley took 18–20 ms per frame uncapped, over the 16.7 ms budget, even after gating the shader and drawing ground and sky last. Alta in Cocora therefore caps pixel density at 1.5 (2 elsewhere). The browser suites still render in software by default; `CHECK_GPU=1` uses the Mac's GPU, because the launch suite takes 7.5 minutes in software with the new valley. The software wait for the first Cocora drive grew from 18 s to 120 s for that reason.

E2-S15, the long drive, will replace the scored seven-section trial in the menu (stakeholder, 2026-12-22).

## D54 — Living Cocora: own light, recorded water, rule-driven tyre effects · 2026-12-23 · accepted

The stakeholder drove towards one more step in graphics and sound for Cocora (E2-S16) and asked to send the prototype to `main`. Cocora now sets its own sun, reflections and haze on entry and restores the shared ones on exit, because the race-track sky did not match its overcast. The synthesised splash of D51 gives way to public-domain recordings that load only in Cocora. Dust and spray follow pure rules of speed, slip, load and soil, because the trail and the grass both report `gravel` and dust appeared as soon as a wheel moved.

The Cocora asset limit rises from 5 to 7 MB. The far mountains change shape; hills within 112 m and the corridor do not. No free recording of a car in water was good enough, so the wash is built from a person wading and the splashes from a bathtub.

## D56 — Solid scenery: the car's outline against cylinders, one placement list · 2026-12-23 · accepted

The stakeholder found it unreal to drive through boulders and whole forests and asked for simple collisions (E2-S17). Cocora gets a new contact: a box of the car's real dimensions against vertical cylinders, as a capped penalty force with damping, friction and a correction of deep penetration. The small tracks keep their point contacts, so their recordings stay bit-exact. Solids live in a spatial hash filled and emptied by area, ready for the long drive (E2-S15). Where things stand comes from one list that does not depend on the graphics level; the low level draws every prop the car can reach and thins only the rest.

Trunks and boulders stop the car, shrubs only drag, fence posts break and stand again on reset. Because any hit on a stiff trunk is a sharp change of speed, the impact sound follows the closing speed instead of the measured acceleration. The high level looks as before; the low level draws more trees, palms and rocks than it did.

## D58 — Driver's seat replaces the bonnet view in the Jimny · 2026-12-23 · accepted

The stakeholder ordered a driver's view from inside the Jimny in place of the bonnet view (E2-S18), directly and without the usual approval of spec, design and tasks; the result awaits their review. The saved camera value stays `hood`, so stored settings keep working; only the car's `driverEye` decides whether that slot is the seat or the bonnet. The cabin is a separate model that replaces the plain boxes and tinted front glass only while seated, so the outside look and its cost do not change.

The mirrors are painted, not live: the Paseo draws only what the main camera sees, so a live mirror would show missing land and need a second pass over the world. The steering wheel turns 9 times the road wheels' angle, about 290° at full lock; the real car needs far more, which a keyboard would spin through in an instant. The head trails the body's pitch and roll by 0.16 s and at most 3°, and never trails the heading.

## D59 — Prado 250: panels computed from measured curves, normals in 16 bits · 2026-12-23 · accepted

The stakeholder ordered a white Land Cruiser Prado 2026 that looks the same as the photographs (E2-S19). The body is not sculpted: `scripts/prado_build.py` holds curves measured on Toyota Panama's turntable pictures through a calibrated camera, and trims each panel out of those surfaces, so a correction is a number in the script and the model can be rebuilt from nothing. The visual target is the Panama TX-H with rectangular lamps, in white; European white pictures serve for paint and light only.

The body has more curvature than the other cars, so its normals are stored as 16-bit integers (`KHR_mesh_quantization`, read natively by three.js) to stay inside 1.3 MB. Brake calipers are separate nodes that the current wheel loader ignores. The car is not in the garage yet; driving it is a later story. D57 and D58 belong to branches in progress.

## D60 — The Prado drives as the Panama TX-H 2.8 diesel · 2026-12-23 · accepted

The finished model became the fifth car (`prado`) on a direct order; no spec, design or task document for this step was approved by the stakeholder.

- **Trim.** 2.8 turbo diesel with 8-speed automatic and permanent 4WD, the trim the model depicts. Data and sources in `docs/specs/e2-s19-prado/research.md`. Roll stiffness, tyre grip and driveline efficiency are calibrated to published figures or plausible ranges.
- **Transfer.** Keys and selector give `4H`, `4H BLOQ`, `4L`. `TransferSpec` now carries the labels and the mode-0 front torque share; locking the centre switches VSC off, as on the car. The downhill control works from mode 0.
- **Other data fields.** Governed top speed (`speedLimit`), per-car camera framing, and the GLB calipers follow the hub without spinning.
- **Proof driver.** The full-lap driver takes the Prado through bends at 1.4 m/s² (2.4 for the Jimny): faster, it runs wide in the 7 m downhill hairpin near 22.2 km, leaves the trail and cannot get back by itself.

## D61 — The mouse turns the driver's head; cabins are finished all round · 2026-12-23 · accepted

The stakeholder asked to look around inside the cabin to enjoy the landscape (E2-S20), by direct order and with the result awaiting their review. In a car with a cabin, dragging no longer jumps to the free camera: it turns the head, up to 150° to each side. The pointer stays free, because the HUD and the menus use it. The view returns to the road by itself only when the car drives and the mouse was let go for 2 s; standing still it stays, so one can contemplate.

Three choices follow from that. The damping of pitch and roll belongs to the car's frame, so it feels the same whatever way one looks. The look into the bend fades out while looking aside. Privacy glass is drawn lighter from the seat (30 % instead of 80 %) than from outside: the outside value hides the simple parts, but from inside it would hide the landscape. The Jimny's cabin gets a rear bench, side walls, tailgate and floor; its limit rises from 700 to 900 KB.

Inside both cabins the light from the surroundings keeps only a fifth of its colour. The meadow of Cocora turned the grey lining olive over half the picture once one could look up; in a real cabin that light bounces between grey surfaces first. Polished parts and mirrors keep the full colour, and the windows are untouched, so the cabin still belongs to its place.

For the Prado's own cabin:

- **One cabin class.** `CarCabin` loads, hides the plain shell, turns the wheel and frees the files; each car adds only its instruments (`JimnyControls`, `PradoControls`). A third cabin is a model and one small class.
- **Trim.** Panama TX-H, with the Australian GXL where the catalogue shows a higher trim. Details and doubts are in the [spec](specs/e2-s20-prado-cabin/spec.md#trim-shown).
- **Brown seats.** The stakeholder chose the brown leather of the press photograph over the black of the first version: seats, console lid and door armrests, with tonal stitching. The wheel and selector stay black. The plain seats seen from outside through the tinted glass remain dark.
- **Eye** at 0.395 m to the left and 1.52 m above the road (body frame 0.395, 0.812, −0.196): 11 cm further back and 4 cm lower than first proposed, where the seat and wheel of the photographs put the driver's head.
- **Gear shown as D plus the number engaged**, or R. The game has no P nor N, so they never light up.
- **Printed signs** travel as a list inside the model; the game paints them once on a sheet. No picture ships and the words stay sharp.
- **Positions in 16 bits.** Each mesh is stored as fractions of its reach, less than 0.1 mm away from the original. It saves 14 %: 1.14 MB for the Prado and 767 KB for the Jimny.
- **The simple interior of the body has its own material** (`InteriorTrim`), so it can hide from the seat. The outside look is unchanged.

## D62 — Paseo del Cocora: land and trail baked once, one height for all · 2026-12-23 · pending

The drive (E2-S15) needs 28 km of land that does not repeat, that erodes like a real valley, and that is the same on every machine. Noise alone gives hills without rivers, and eroding the land at start costs seconds. So valleys, crests, rivers, cover and waypoints are authored in `scripts/drive/`, `node scripts/bake-drive.mjs` erodes the land and lays the trail, and the result is checked in as text: 386 KB of land and 22 KB of trail. The land covers ±8 km, on a 16 m grid near the trail and a 64 m grid beyond.

Fine ground, wheel tracks and obstacles are added from world position by one function that physics, meshes and plants share. The drawn trail lies within 2 cm of the ground the wheels feel (unit test over every obstacle and the lap). A change of the authored files needs a new bake, and moves everything placed by distance: features, rests, views and landmarks.

## D63 — Paseo del Cocora: pieces built by workers and lent buffers · 2026-12-23 · pending

The world is far larger than what fits in memory at the needed detail, and the stakeholder felt hitches when pieces were built on the main thread. Every piece (ground tile, trail piece, shade and grass block, far trees, water) is now a job that depends on its number alone: any thread gives the same bytes. Up to three workers run the jobs, and the main thread uploads a bounded amount per frame. Buffers are lent out and come back, so a long drive does not fill the heap. Without workers the same code runs in the main thread, which is how the tests use it.

Shaders and shapes are all met while the loading screen is up. The price is a longer entry (1.3 s on the development PC, against a limit of 4 s), and maps that travel with the car instead of one map of the valley.

## D64 — Paseo del Cocora: plants, solids and landmarks from their place alone · 2026-12-23 · pending

Each plant and stone follows from its place on a lattice, in cells of 36 m. Drawing, shade and collisions read the same cells, so nothing is solid without being seen, and both graphics levels have the same solids. A cell puts its solids into the store of D56 before the car arrives and takes them out behind it. The cost of a query does not grow with the length of the drive.

What makes a kilometre recognisable is placed by hand instead: farmhouses, cabins, a refuge, shrines, a cross, footbridges, cattle, chapter boards, trees in flower and large boulders (`landmarks.ts`). Every rest stretch has at least one. Sight lines to them and to the listed views keep the lattice plants out. The landmarks are shapes made in code with one material, so they add no files. Cattle graze 17 m or more from the trail and stand still, because animals up close are out of scope.

## D65 — Paseo del Cocora: a plant keeps one shape at every distance · 2026-12-23 · pending

The stakeholder accepted some loss of frame rate so that things stop changing as one drives past. Swapping models by distance was the cause. Each plant now has one shape: with distance its leaves narrow away one by one while the others widen, and the wood stays. Far trees are pictures baked from the same shapes at start, so they have the same form and colour. Grass follows one rule from the wheels to the hills and lies along the slope.

Plants are drawn in bands of distance with one instanced mesh each. That costs draw calls, not frame time, so the limit of R8 goes from 180 to 220. When the camera is inside the car nothing outside fades to give a clear view; that fade serves the chase camera only.

## D66 — Mirrors draw the world behind the car, one small picture per frame · 2026-12-24 · pending

The stakeholder asked for reflections in the mirrors of the Jimny and the Prado (E2-S21), allowed photographs as a model for their shapes and accepted lower quality to save cost. By direct order; the result awaits their review.

- **Optics.** The camera stands where the driver's eye appears behind the glass and looks through a window of the size of the glass. So the picture shifts with the head like a real one, and the horizon needs no special care. Each glass is taken as adjusted by its driver: the inside one shows the rear window, the door mirrors the land behind with a strip of the flank. Convex door mirrors (radius 1.4 m) bring that eye closer to the glass, which widens the view.
- **One picture per frame, in turns.** Only mirrors in view count, and the one that has waited longest goes next. With two in view each is renewed every other frame. Drawing all of them every few frames would cost the same on average, but unevenly, and that is felt as judder.
- **Own lists for the Paseo.** That world lists what the player's view shows, so behind the car there is almost nothing to draw. Ground, trail, plants, cards and water got a second and coarser list for the mirrors, on a layer of its own (`src/render/layers.ts`). Filling the one list twice per frame was rejected: the same buffers would go to the GPU twice, and a mistake would show in the main picture.
- **Same shaders as the screen.** The pictures are drawn as three.js draws for a headset: already tone-mapped, in the format of the canvas. No shader is compiled for them, and the glass only shows the values. This leans on `isXRRenderTarget`, an internal flag of three.js, which must be checked when the library is updated.
- **Left out:** grass, ferns, small and distant plants, spray and distant streams, and shadows of its own (those of the last frame are used).
- **Baja keeps the painted reflections**, in the vertex colours of the glass. They also serve until the first picture is there. The pictures leave the graphics memory with the driver.
- **Shapes from photographs.** The Prado's inside mirror hangs 2 cm higher and is narrower below, and its door glass lies deep in the frame. The Jimny's inside mirror also narrows below; its door glass is a sixth wider and higher, and the shell swells towards the door. That last change is in the body, so it shows outside too.
- **Entering the seat** compiled the cabin's shaders in the first frame. They are now compiled when the cabin loads (`compileAhead`, shared with the Paseo).

## D67 — Cruise mode: the pedals choose a speed · 2026-12-24 · pending

Ordered directly by the stakeholder as an experiment (E2-S22): keyboard pedals are all or nothing, which is tiring and unnatural on a 28 km trail. Keeping a *throttle* share was the alternative; on a trail that climbs and falls all the time it would need constant correction, so the mode keeps a *speed*.

- **Key E**, next to W, switches it. The same W and S then move the chosen speed: a tap by one step, holding steadily. No new keys to learn while driving, and Shift stays with the steering test.
- **Emergency.** Holding S brakes harder with time, and the handbrake ends the mode.
- **Controller.** A proportional and integral foot in `src/vehicle/cruise.ts`, stepped with the physics ahead of `Vehicle.step`, which does not know about it. Near rest the brake stays below the share that selects reverse, and the handbrake holds the car.

## D68 — Four tracks: Interlagos Mini and Baja Whoops retired · 2026-12-25 · accepted

The stakeholder keeps four tracks: Barranquilla, the Nordschleife and both versions of Cocora, the short Trocha and the long Paseo. This replaces the plan of 2026-12-22 to drop the Trocha once the Paseo was accepted.

The retired roads leave the menu, the `T` key, saved settings (which fall back to Barranquilla) and the scene. Like the Stadium before them, they stay as data in `LEGACY_ROADS`, because they shaped the ground, surfaces and scenery of the map that Barranquilla shares. Removing that footprint would change how Barranquilla drives and break its parity baselines.

## D69 — The Prado loses speed to its tyres; checked against road tests · 2026-12-25 · accepted

The stakeholder asked whether 167 km/h was too slow for the Prado and ordered its behaviour checked against real data and corrected where needed. It was right: Toyota gives 169 km/h and tests report 165 to 170. Acceleration, braking and lateral grip also matched the measured figures.

Coasting did not. The shared rolling-resistance term enters both the chassis and the wheel spin equation, so on a rolling wheel it cancels out, and the Prado took 20 s to fall from 100 to 80 km/h. `TireSpec.rollingDrag` now applies the loss as a torque on the wheel. Only the Prado has it (1.2 %, an estimate): correcting the shared term would change the other four cars, whose drag and parity baselines were calibrated without it. The trails of Cocora keep their own resistance.

Driveline efficiency had been hiding the missing loss, so it rises from 0.77 to 0.83, and the governor moves so that the car settles at 169 km/h.

## D70 — The first motorcycle will be a Yamaha Ténéré 700 · 2026-12-26 · accepted

When the garage expands to motorcycles, the first is the Ténéré 700, not the Africa Twin. It has less bodywork, a tubular frame and a distinctive front, so a model built by script should come closer to the original, and it suits Cocora. Nothing is built now (backlog E2-S24).
