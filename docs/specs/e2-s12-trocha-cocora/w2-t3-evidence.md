# E2-S12 T3 — Validation evidence

The trap uses opposed 0.35 m ruts on a 16% rising bench. The rise prevents the unloaded open differentials from coasting through on approach momentum. No car presets, coefficients, or retained fixtures changed. Both rut runs use exactly the same 25% throttle and zero steer from the same settled approach. The continuous stock Jimny run uses standard pedals, steering, transfer and HDC commands. Only the pre-run staging sets spawn; no resets, injected forces or pose changes occur during a run. The repeat comparison hashes tick inputs between checkpoints and hashes IEEE-754 pose/velocity and trial state at each second and section exit.

## Deterministic gate

```text
# gate logs: /var/folders/jc/h7sw5n3d0m1dkqfw00ymkh240000gn/T//susplab-gate.YRB4UM

== ADR format (docs/decisions.md) ==
ok:   46 ADRs well-formed

== Internal links (docs + AGENTS.md) ==
ok:   all internal links resolve

== Approved-spec hygiene (docs/specs/*/tasks.md) ==
ok:   no unresolved markers in tasks

== Typecheck ==
ok:   pnpm typecheck

== Lint ==
ok:   pnpm lint

== Tests ==
ok:   pnpm test

== Build ==
ok:   pnpm build

== Result ==
all checks passed
gate logs: /var/folders/jc/h7sw5n3d0m1dkqfw00ymkh240000gn/T//susplab-gate.YRB4UM
```

## Parity, geometry, heap and sections

```text
ℹ tests 45
ℹ pass 45
ℹ fail 0
  [PASS] all 24 sequences hash bit-exactly — 132 checkpoints, mismatches: none
  [PASS] all 12 Kwid sequences and the K20 gauntlet hash bit-exactly — 13 keys, 96 checkpoints, mismatches: none
  [PASS] barrido estático sin hallazgos — 59 regiones limpias
  [PASS] e3-s1 rep 1: heap delta cero — Δ=0 B, 9000+360 en 37 ms
  [PASS] e3-s1 rep 1: trayectoria determinista — hash=d9d91:dcee1 marcha=0
  [PASS] e3-s1 rep 1: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0
  [PASS] e3-s1 rep 2: heap delta cero — Δ=0 B, 9000+360 en 37 ms
  [PASS] e3-s1 rep 2: trayectoria determinista — hash=d9d91:dcee1 marcha=0
  [PASS] e3-s1 rep 2: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0
  [PASS] e3-s1 rep 3: heap delta cero — Δ=0 B, 9000+360 en 37 ms
  [PASS] e3-s1 rep 3: trayectoria determinista — hash=d9d91:dcee1 marcha=0
  [PASS] e3-s1 rep 3: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0
  [PASS] K22 kwid rep 1: heap delta cero — Δ=0 B, 9000 subpasos
  [PASS] K22 kwid rep 2: heap delta cero — Δ=0 B, 9000 subpasos
  [PASS] K22 kwid rep 3: heap delta cero — Δ=0 B, 9000 subpasos
  [PASS] no substep exceeds the 240 budget — max=120/substep mean=65.4/substep over 5400 substeps; legacy before=4590 (9x510)
  [PASS] exactly 5 slot queries per substep (memo shape holds) — min=5 max=5 slot queries/substep; 0 means the index is bypassed, 9+ a wiring revert
  [PASS] legacy baseline exceeds budget (test has teeth) — before=4590 vs budget=240
  [PASS] E2-S12 pinned legacy Stadium D9 workload matches original counters — 600 substeps, 51976 candidate visits, 3000 queries, peak 89/substep
  [PASS] J18 rough terrain 60 s at 60 km/h: finite, no NaN reset, travel overshoot ≤ 1 mm, > 900 m driven — overshoot 0.000 mm, max |s| 114 mm, 1051 m driven, min housing clearance 156 mm
  [PASS] J18 Baja 60 s, whoops at 60 km/h: finite, no reset, travel overshoot ≤ 1 mm (R37) — 1.86 laps, max error 2.1 m, 7.8 s in whoops at 57–63 km/h, 0.000 mm overshoot
  [PASS] J24 Jimny gauntlet twice: 30 per-second state hashes identical — final fc1368231c97be5f / fc1368231c97be5f
  [PASS] J24 teeth: hashes vary along the run — 30/30 distinct
  [PASS] J25 Jimny rep 1: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J25 Jimny rep 2: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J25 Jimny rep 3: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J27 Jimny median substep cost ≤ 1.25× Kwid (9000 substeps per sample) — Jimny 2.857 µs, Kwid 2.358 µs, 1.212× vs 1.25× budget
  [PASS] every K line identical to the snapshot — 71/71 lines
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
  [PASS] Cocora S1 mud ramp: stock Jimny clears, stock Tesla stalls — 40% × 9 m; front-axle start s=14.003/13.986 m; Jimny 5.54 s; Tesla furthest s=13.315 m, ends at s=13.304 m / -0.003 m/s after 30 s; resets=0
  [PASS] Cocora S2 cross-ruts: brake LSD clears, TC-off stalls on the same trace — 25% throttle, zero steer; TC on 6.98 s, 350 active ticks/1500 N·m peak brake, axle twist 16.3°; TC off furthest s=39.315 m in 15 s; diagonal ≤0.00% at s=39.201/39.202 m (on/off), loads 6058/0/0/10877 N vs settled 2957/2957/2457/2457 N
  [PASS] Cocora S3 rock garden: pedal-free 4L idle crawl — 9 m section; 11.25 s with pedals released, 487 approach throttle ticks and crawl intent retained
  [PASS] Cocora S4 fog descent: HDC holds 3–7 km/h over final 5 m — −30% × 13 m; 4.95–5.01 km/h, 1126 HDC ticks, zero pedals
  [PASS] Cocora S5 opposite hairpins: forward stock steering, swept footprint inside — 27.62 s; min forward=1.229 m/s; min corner-to-edge=0.854 m
  [PASS] Cocora S6 two logs and ditch: stock clearance envelope — 9.43 s; relief 0.140/0.160/-0.230 m; min nose/belly/tail clearance 0.233/0.088/0.484 m; peak diff contact=0 N; resets=0
  [PASS] Cocora S7 marked ford: ≥4 m wet, ≤0.30 m deep, all wheels immersed — 8.16 s; 7.36 m continuously wet, max 0.240 m, wheel mask=15
  [PASS] Cocora continuous Jimny run from normal spawn — 123.38 s; 7/7 cleared, 7 clean, 14 points, 0 stuck, 0 trial/0 vehicle resets; max center offset per section 0.002/0.079/0.033/0.001/0.701/0.000/0.010 m
  [PASS] Cocora repeat hash: fixed-step pose, inputs and score across frame grouping — 130 checkpoints, 130 distinct; final acc139dc703bb8ef225833cbb9b4a1d01c6c9e868a914d895e0df423608381a5 / acc139dc703bb8ef225833cbb9b4a1d01c6c9e868a914d895e0df423608381a5
  [PASS] E2-S12 retained replays have movement and no resets — minimum displacement 3.874 m, 5/5 distinct checkpoints minimum, 0 resets
  [PASS] E2-S12 retained replays have movement and no resets — minimum displacement 3.874 m, 5/5 distinct checkpoints minimum, 0 resets
  [PASS] E2-S12 retained delegates and wheel samples are clear after Cocora — 16/16 active ford visits, 0 leaked checkpoints
  [PASS] E2-S12 exits from Cocora match every retained-world baseline — 16 exits × 5 checkpoints; mismatches: none
  [PASS] E2-S12 retained-world checkpoints match the pre-Cocora baseline — 16 replays × 5 checkpoints; mismatches: none
  [PASS] E2-S12 retained replay repeat and input-mutation teeth — repeat mismatches: none; mutated mismatches: monaco/sport
  [PASS] E2-S12 ordered samples, map winners, carve and obstacle placement match baseline — 90,601 surface probes, 10,201 carve/placement probes; mismatches: none
```

## Production preview

Both suites reported zero unexpected console/page errors. Launch additionally exercised one deliberate page error. T3 does not change playable browser worlds; no visual review was required.

```text
  [PASS] sin errores de consola ni de página — limpio
  pageerror: Fallo simulado para validar el aviso de error
  [PASS] el aviso de error aparece ante un fallo — Uncaught Error: Fallo simulado para validar el aviso de error
Capturas guardadas en .launch/
✅ LANZAMIENTO VALIDADO
  [PASS] escritorio: sin errores de consola
  [PASS] móvil: sin errores de consola
✅ TÁCTIL VALIDADO
```

Suite captures:

- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/01-boot.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/02-loaded.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/03-driving.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/04-maneuver.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/05-collapsed.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/05-orbit.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/05b-jimny.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/05b-kwid.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/05b-offroad.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/05b-sport.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/05b2-kwid.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/05c-menu.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/06-panorama.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/07-front.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/08-error.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/09-kwid-hud.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/09-rough.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/09b-jimny-hud.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/09c-jimny-notice.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/launch/09d-jimny-4l.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/touch/10-touch.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/touch/11-touch-menu.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t3/touch/12-touch-jimny.png`
