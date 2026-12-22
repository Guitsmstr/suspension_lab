# E2-S12 T6 — Validation evidence

Implementation: `267de8c`. Mud spray, water splash and dust share one fixed instanced pool. Tyre marks use one fixed ring buffer, the ford is one animated shader plane, and body mud is a per-car material variant detached on exit. Water spray is broken into droplets in the fragment shader.

**Scope of the runs.** The gate, browser and hardware runs below used the working tree with the not-yet-committed realistic Jimny shell (ADR D47), which has fewer meshes and no outline draws. The staged T6 tree alone was checked for typecheck and unit tests (52/52), not for browser draw calls or fps.

## Deterministic gate

```text
ok:   47 ADRs well-formed
ok:   all internal links resolve
ok:   no unresolved markers in tasks
ok:   pnpm typecheck
ok:   pnpm lint
ok:   pnpm test
ok:   pnpm build
```

## Parity, allocation, sections and effects

```text
▶ Cocora trial rules
✔ Cocora trial rules (3.438709ms)
✔ Cocora wheel emissions respond independently to speed, slip, contact and immersion (3.598833ms)
✔ Cocora desktop particle pool saturates, never grows and expires within one second (0.59725ms)
✔ Cocora desktop mud tracks drape, last 60 s, and overwrite the oldest only at capacity (1.5415ms)
✔ Cocora mobile particle pool saturates, never grows and expires within one second (0.218583ms)
✔ Cocora mobile mud tracks drape, last 60 s, and overwrite the oldest only at capacity (0.442458ms)
✔ Cocora mud variants bind once to a procedural car and detach to the original materials (13.919583ms)
✔ Cocora shell variants do not mutate or leak through shared loaded materials (16.466708ms)
ℹ tests 52
ℹ pass 52
ℹ fail 0
  [PASS] all 24 sequences hash bit-exactly — 132 checkpoints, mismatches: none
  [PASS] all 12 Kwid sequences and the K20 gauntlet hash bit-exactly — 13 keys, 96 checkpoints, mismatches: none
  [PASS] scan Layer A: src/world/cocora/cocoraWorld.ts :: CocoraWorld.countFrame — 9 líneas sin sintaxis de asignación
  [PASS] scan Layer A: src/world/cocora/terrain.ts :: CocoraTerrain.candidates — 3 líneas sin sintaxis de asignación
  [PASS] scan Layer A: src/world/cocora/terrain.ts :: CocoraTerrain.sampleHeight — 7 líneas sin sintaxis de asignación
  [PASS] scan Layer A: src/world/cocora/terrain.ts :: CocoraTerrain.project — 9 líneas sin sintaxis de asignación
  [PASS] scan Layer A: src/world/cocora/terrain.ts :: CocoraTerrain.heightAt — 4 líneas sin sintaxis de asignación
  [PASS] scan Layer A: src/world/cocora/terrain.ts :: CocoraTerrain.normalAt — 5 líneas sin sintaxis de asignación
  [PASS] scan Layer A: src/world/cocora/terrain.ts :: CocoraTerrain.surfaceInfoAt — 41 líneas sin sintaxis de asignación
  [PASS] barrido estático sin hallazgos — 72 regiones limpias
  [PASS] E2-S12 pinned legacy Stadium D9 workload matches original counters — 600 substeps, 51976 candidate visits, 3000 queries, peak 89/substep
  [PASS] T4 gear hold: pinned gear survives high rpm
▶ E2-S8 T8: rigid axles (J11–J14, J18, visual sync)
  [PASS] J18 rough terrain 60 s at 60 km/h: finite, no NaN reset, travel overshoot ≤ 1 mm, > 900 m driven — overshoot 0.000 mm, max |s| 114 mm, 1051 m driven, min housing clearance 156 mm
  [PASS] J18 Baja 60 s, whoops at 60 km/h: finite, no reset, travel overshoot ≤ 1 mm (R37) — 1.86 laps, max error 2.1 m, 7.8 s in whoops at 57–63 km/h, 0.000 mm overshoot
  [PASS] J24 Jimny gauntlet twice: 30 per-second state hashes identical — final fc1368231c97be5f / fc1368231c97be5f
  [INFO] J24 hashes: 9016a79828763154 e0891e538ba408f7 17bef473826007df 0ae68fdc95a324c8 71d6f65d637f0909 e84eacdce44188f8 b5ad5be973e5b31d 4fbebdbeb7e4c60a 25c50434c87218b8 5a1ff046c4085c8a bbcd10454dd8adc9 f55d32254cca60c1 a0f8750f3d095aab 8323bcfe63343ffa 266b4ef7642a810b 2c218f2d9858fa31 4418a8cadbf17e8e ffc07f89c68d1c15 ffe548534eaf4d9f 1410c12d412c3209 65362cde3e45f372 6e1def2b61b594d7 b97e746cf62c1840 1045de0022886ed4 2c399a234e5a9cef ecd9b632650357d6 3e1dcbb0f132029c 41bfed314be6ca9d 4014f331d309302d fc1368231c97be5f
  [PASS] J24 teeth: hashes vary along the run — 30/30 distinct
  [PASS] J25 Jimny rep 1: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J25 Jimny rep 2: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J25 Jimny rep 3: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J27 Jimny median substep cost ≤ 1.25× Kwid (9000 substeps per sample) — Jimny 2.837 µs, Kwid 2.349 µs, 1.208× vs 1.25× budget
  [PASS] every K line identical to the snapshot — 71/71 lines
▶ E2-S12: isolated Cocora materials and terrain
  [PASS] Cocora indexed terrain and material match exhaustive authored oracle — 191724 probes, 0 mismatches, all materials mask=15, 4/12 candidates/cell, maximum water depth=0.240 m
  [PASS] Cocora analytic grades, apron, seams and dry shore — route 185.39 m; 40% × 9 m, −30% × 13 m; seam Δ≤0.010 mm, normal Δ≤2.79e-5, min seam normal y=0.308 at 27.00/-2.90, wet centerline 7.37 m
  [PASS] Cocora non-neighboring shoulders are disjoint — conservative separation ≥0.300 m
  [PASS] Cocora resistance magnitude, direction, no load and impulse bounds — dry=-70.0 N, wet=-902.0 N, reverse=902.0 N, deeper=-1193.2 N, faster=-1942.0 N
  [PASS] Cocora matched unpowered coast shortens with rolling resistance and depth in both directions — forward 7.998/7.501/6.480/5.237 m; reverse 8.011/7.508/6.475/5.243 m (low/high rolling, shallow/deep)
  [PASS] Cocora wheel memo isolates mixed axles, ford immersion and dry transitions — mixed axle rock/gravel/rock/gravel; 2 crossings, step-local=true, per-wheel grip=true, airborne dry=true, all four immersed=true, dry after ford=true
  [PASS] Cocora D8 heap warmup settled — production terrain through SwitchableTerrain, staging outside windows
  [PASS] Cocora heap rep 1: 9,000 substeps through the delegate — Δ=0 B; peak 10/60 candidates/substep, 5–5 queries; moving loaded mud/rock/gravel/water=8320/8974/8968/8965; moving wet-wheel mask=15; resets=0
  [PASS] Cocora heap rep 2: 9,000 substeps through the delegate — Δ=0 B; peak 10/60 candidates/substep, 5–5 queries; moving loaded mud/rock/gravel/water=8320/8974/8968/8965; moving wet-wheel mask=15; resets=0
  [PASS] Cocora heap rep 3: 9,000 substeps through the delegate — Δ=0 B; peak 10/60 candidates/substep, 5–5 queries; moving loaded mud/rock/gravel/water=8320/8974/8968/8965; moving wet-wheel mask=15; resets=0
▶ E2-S12: fixed-step Cocora trial
  [PASS] Cocora S1 mud ramp: stock Jimny clears, stock Tesla stalls — 40% × 9 m; front-axle start s=14.003/13.986 m; Jimny 5.54 s; Tesla furthest s=13.315 m, ends at s=13.304 m / -0.003 m/s after 30 s; resets=0
  [PASS] Cocora S2 cross-ruts: brake LSD clears, TC-off stalls on the same trace — 25% throttle, zero steer; TC on 6.98 s, 350 active ticks/1500 N·m peak brake, axle twist 16.3°; TC off furthest s=39.315 m in 15 s; diagonal ≤0.00% at s=39.201/39.202 m (on/off), loads 6058/0/0/10877 N vs settled 2957/2957/2457/2457 N
  [PASS] Cocora S3 rock garden: pedal-free 4L idle crawl — 9 m section; 11.25 s with pedals released, 487 approach throttle ticks and crawl intent retained
  [PASS] Cocora S4 fog descent: HDC holds 3–7 km/h over final 5 m — −30% × 13 m; 4.95–5.01 km/h, 1126 HDC ticks, zero pedals
  [PASS] Cocora S5 opposite hairpins: forward stock steering, swept footprint inside — 27.62 s; min forward=1.229 m/s; min corner-to-edge=0.854 m
  [PASS] Cocora S6 two logs and ditch: stock clearance envelope — 9.43 s; relief 0.140/0.160/-0.230 m; min nose/belly/tail clearance 0.233/0.088/0.484 m; peak diff contact=0 N; resets=0
  [PASS] Cocora S7 marked ford: ≥4 m wet, ≤0.30 m deep, all wheels immersed — 8.16 s; 7.36 m continuously wet, max 0.240 m, wheel mask=15
  [PASS] Cocora continuous Jimny run from normal spawn — 123.38 s; 7/7 cleared, 7 clean, 14 points, 0 stuck, 0 trial/0 vehicle resets; max center offset per section 0.002/0.079/0.033/0.001/0.701/0.000/0.010 m
  [PASS] Cocora repeat hash: fixed-step pose, inputs and score across frame grouping — 130 checkpoints, 130 distinct; final acc139dc703bb8ef225833cbb9b4a1d01c6c9e868a914d895e0df423608381a5 / acc139dc703bb8ef225833cbb9b4a1d01c6c9e868a914d895e0df423608381a5
  [PASS] Cocora desktop effects preserve the no-effects route hash — 130 exact checkpoints; hash=acc139dc703bb8ef225833cbb9b4a1d01c6c9e868a914d895e0df423608381a5; mud/water/dust=446/216/4550; marks=204; peak particles=109
  [PASS] Cocora mobile effects preserve the no-effects route hash — 130 exact checkpoints; hash=acc139dc703bb8ef225833cbb9b4a1d01c6c9e868a914d895e0df423608381a5; mud/water/dust=446/216/4550; marks=128; peak particles=96
  [PASS] Cocora render chunks preserve all sampled vertices and triangle winding — 684110 triangles; 49 tiles → 16 draw batches in both tiers
  [PASS] Cocora rendered ground triangles agree with analytic contact in both tiers — 1159290 probes, 10584 shared edges, 0 misses; maximum 10.838 mm at (17.41, -18.66); seam Δ=0.00000 mm; S1–S7 max 4.36/6.46/3.90/3.31/10.84/9.03/5.86 mm
  [PASS] Cocora desktop scenery: repeatable instance matrices and colors, different seed changes placement — wax-palm-trunks=110, wax-palm-crowns=110, mossy-rocks=90, fern-clumps=380, weathered-fence-posts=37, ford-bank-cobbles=82; 73bdacd5a7e5b46b56ec0768d2b1855e6f161c19a35fee8ed2cc169d64263a65
  [PASS] Cocora desktop scenery: full prop footprints clear the corridor — 1620 instances × 3709 route probes; minimum ≥ 0.220 m after sampling guard
  [PASS] Cocora mobile scenery: repeatable instance matrices and colors, different seed changes placement — wax-palm-trunks=45, wax-palm-crowns=45, mossy-rocks=40, fern-clumps=120, weathered-fence-posts=26, ford-bank-cobbles=34; 4c1afa5248dba8a926ad658ebc8869bc7bde71e6944c3a6d9893d3c9b5a3f1e9
  [PASS] Cocora mobile scenery: full prop footprints clear the corridor — 622 instances × 3709 route probes; minimum ≥ 0.283 m after sampling guard
▶ E2-S12: retained-world compatibility
  [PASS] E2-S12 retained replays have movement and no resets — minimum displacement 3.874 m, 5/5 distinct checkpoints minimum, 0 resets
  [PASS] E2-S12 retained delegates and wheel samples are clear after Cocora — 16/16 active ford visits, 0 leaked checkpoints
  [PASS] E2-S12 exits from Cocora match every retained-world baseline — 16 exits × 5 checkpoints; mismatches: none
  [PASS] E2-S12 retained-world checkpoints match the pre-Cocora baseline — 16 replays × 5 checkpoints; mismatches: none
  [PASS] E2-S12 retained replay repeat and input-mutation teeth — repeat mismatches: none; mutated mismatches: monaco/sport
  [PASS] E2-S12 ordered samples, map winners, carve and obstacle placement match baseline — 90,601 surface probes, 10,201 carve/placement probes; mismatches: none
```

## Browser suites (production preview)

```text
  [PASS] Cocora desktop: fog and full quality active with the Jimny — instances=809; shafts=true; shadows=true; DPR=1
  [PASS] Cocora desktop: Jimny draw calls including shadows stay within 180 on first and repeat visits — first/drive=88/89; revisits=88/88; staged views=91/79/77/77; max=91/180
  [PASS] Cocora desktop: normal fog, shadows and DPR restored on ring and small worlds
  [PASS] Cocora desktop: live ramp drive lays marks, dirties the body and emits mud and dust — mud=390; dust=186; marks=138; dirt=1.000
  [PASS] Cocora desktop: wheel splash freezes on pause while the ford shader keeps flowing — splash emissions=20; live=74; water phase advanced; dirt/marks retained
  [PASS] Cocora desktop: saturated ford and whole-frame headless draw ceilings — particles=256/256; marks=512/512; ford=79/180; saturated max=79/180; visit max=91/180; rock/approach=82/79; 6/138 saturated/total frames
  [PASS] Cocora desktop: respawn cleans the body and spray, retains marks, and countdown suppresses emission
  [PASS] Cocora desktop: world exit clears marks and detaches mud; the retained world does not tick effects
  [PASS] sin errores de consola ni de página — limpio
launch 0
  [PASS] desktop: Jimny active without a touch transfer button (R69)
  [PASS] escritorio: sin errores de consola
  [PASS] móvil: sin errores de consola
  [PASS] Cocora mobile: fog and reduced scenery active with the Jimny — instances=310; shafts=false; fog=0.013
  [PASS] Cocora mobile: Jimny draw calls stay within 100 on first and repeat visits — first/drive=59/60; revisit=64; staged views=65/53/52/52; max=65/100
  [PASS] Cocora mobile: live ramp drive lays marks, dirties the body and emits mud and dust — mud=390; dust=208; marks=86; dirt=1.000
  [PASS] Cocora mobile: wheel splash freezes on pause while the ford shader keeps flowing — splash emissions=20; live=74; water phase advanced; dirt/marks retained
  [PASS] Cocora mobile: saturated ford and whole-frame headless draw ceilings — particles=96/96; marks=192/192; ford=54/100; saturated max=54/100; visit max=65/100; rock/approach=59/54; 9/98 saturated/total frames
  [PASS] Cocora mobile: respawn cleans the body and spray, retains marks, and countdown suppresses emission
  [PASS] Cocora mobile: fog, shadows and resize-derived DPR restore on both exits; scenery reused — DPR 1.5 → 1.25 → 1.5; shadows=true; outlines=true; same group=true
  [PASS] Cocora mobile: exit clears spray, marks and dirt; a revisit reuses the trail buffers and shell variants
  [PASS] móvil: sin errores de consola ni de página durante toda la visita a Cocora — 0 errores
touch 0
```

Captures: `.launch/cocora-t6-desktop-{clean-car,dust-and-marks,muddy-car,wet-approach,splash,ford-flow,saturated-ford}.png` and `.launch/cocora-t6-mobile-{splash,ford-flow,saturated-ford}.png`.

## Hardware run — desktop

Apple M4, headless Chromium with the Metal backend, production build, 1440×900 CSS px at device scale 2, 10 s per view. The present rate is capped at the 60 Hz clock.

```text
ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version) 153.0.8010.12
ramp cocora jimny dpr 2 frames 600 median fps 59.9 p95 ms 16.7 max draws 91 live 0 marks 0
rock cocora jimny dpr 2 frames 600 median fps 59.9 p95 ms 16.7 max draws 81 live 0 marks 0
ford cocora jimny dpr 2 frames 600 median fps 59.9 p95 ms 16.7 max draws 78 live 256 marks 0
ALL median fps 59.9 p95 16.7 errors 0
```

The particle pool was saturated at the ford; the mark buffer was empty in this run. Mark saturation is covered only by the structural browser checks above.

## Pending

- Hardware fps on a midrange phone (R18, target ≥ 29 fps median): **not measured**; no device was available.
- Independent validator review and the stakeholder's functional approval on desktop and phone.
