# E2-S12 T1 — Validation evidence

## Deterministic gate

```text
# gate logs: /var/folders/jc/h7sw5n3d0m1dkqfw00ymkh240000gn/T//susplab-gate.CVjsED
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
gate logs: /var/folders/jc/h7sw5n3d0m1dkqfw00ymkh240000gn/T//susplab-gate.CVjsED
```

## Physics and parity

```text
  [PASS] all 24 sequences hash bit-exactly — 132 checkpoints, mismatches: none
  [PASS] all 12 Kwid sequences and the K20 gauntlet hash bit-exactly — 13 keys, 96 checkpoints, mismatches: none
  [PASS] e3-s1 rep 1: heap delta cero — Δ=0 B, 9000+360 en 38 ms
  [PASS] e3-s1 rep 1: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0
  [PASS] e3-s1 rep 2: heap delta cero — Δ=0 B, 9000+360 en 37 ms
  [PASS] e3-s1 rep 2: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0
  [PASS] e3-s1 rep 3: heap delta cero — Δ=0 B, 9000+360 en 37 ms
  [PASS] e3-s1 rep 3: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0
  [PASS] K22 kwid rep 1: heap delta cero — Δ=0 B, 9000 subpasos
  [PASS] K22 kwid rep 2: heap delta cero — Δ=0 B, 9000 subpasos
  [PASS] K22 kwid rep 3: heap delta cero — Δ=0 B, 9000 subpasos
  [PASS] no substep exceeds the 240 budget — max=120/substep mean=65.4/substep over 5400 substeps; legacy before=4590 (9x510)
  [PASS] exactly 5 slot queries per substep (memo shape holds) — min=5 max=5 slot queries/substep; 0 means the index is bypassed, 9+ a wiring revert
  [PASS] E2-S12 pinned legacy Stadium D9 workload matches original counters — 600 substeps, 51976 candidate visits, 3000 queries, peak 89/substep
  [PASS] J18 rough terrain 60 s at 60 km/h: finite, no NaN reset, travel overshoot ≤ 1 mm, > 900 m driven — overshoot 0.000 mm, max |s| 114 mm, 1051 m driven, min housing clearance 156 mm
  [PASS] J18 Baja 60 s, whoops at 60 km/h: finite, no reset, travel overshoot ≤ 1 mm (R37) — 1.86 laps, max error 2.1 m, 7.8 s in whoops at 57–63 km/h, 0.000 mm overshoot
  [PASS] J24 Jimny gauntlet twice: 30 per-second state hashes identical — final fc1368231c97be5f / fc1368231c97be5f
  [PASS] J24 teeth: hashes vary along the run — 30/30 distinct
  [PASS] J25 Jimny rep 1: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J25 Jimny rep 2: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J25 Jimny rep 3: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J27 Jimny median substep cost ≤ 1.25× Kwid (9000 substeps per sample) — Jimny 2.846 µs, Kwid 2.346 µs, 1.213× vs 1.25× budget
  [PASS] every K line identical to the snapshot — 71/71 lines
  [PASS] E2-S12 retained replays have movement and no resets — minimum displacement 3.874 m, 5/5 distinct checkpoints minimum, 0 resets
  [PASS] E2-S12 retained replays have movement and no resets — minimum displacement 3.874 m, 5/5 distinct checkpoints minimum, 0 resets
  [PASS] E2-S12 retained-world checkpoints match the pre-Cocora baseline — 16 replays × 5 checkpoints; mismatches: none
  [PASS] E2-S12 retained replay repeat and input-mutation teeth — repeat mismatches: none; mutated mismatches: monaco/sport
  [PASS] E2-S12 ordered samples, map winners, carve and obstacle placement match baseline — 90,601 surface probes, 10,201 carve/placement probes; mismatches: none
  [FAIL] E2-S12 retained-world checkpoints match the pre-Cocora baseline — 16 replays × 5 checkpoints; mismatches: monaco/sport, interlagos/sport, baja/sport, nurburgring/sport, monaco/offroad, interlagos/offroad, baja/offroad, nurburgring/offroad, monaco/kwid, interlagos/kwid, baja/kwid, nurburgring/kwid, monaco/jimny, interlagos/jimny, baja/jimny, nurburgring/jimny
```

The negative run temporarily changed the canonical phase-2 throttle from 0.49 to 0.50; the edit was reverted.

## Production preview

```text
  [PASS] escritorio: sin errores de consola
  [PASS] móvil: sin errores de consola
✅ TÁCTIL VALIDADO
  [PASS] sin errores de consola ni de página — limpio
  pageerror: Fallo simulado para validar el aviso de error
  [PASS] el aviso de error aparece ante un fallo — Uncaught Error: Fallo simulado para validar el aviso de error
Capturas guardadas en .launch/
✅ LANZAMIENTO VALIDADO
```

Zero unexpected console/page errors; one deliberate launch `pageerror`. Suite captures (no visual review required):

- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/01-boot.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/02-loaded.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/03-driving.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/04-maneuver.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/05-collapsed.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/05-orbit.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/05b-jimny.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/05b-kwid.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/05b-offroad.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/05b-sport.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/05c-menu.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/06-panorama.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/07-front.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/08-error.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/09-kwid-hud.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/09-rough.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/09b-jimny-hud.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/09c-jimny-notice.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/launch/09d-jimny-4l.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/touch/10-touch.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/touch/11-touch-menu.png`
- `/private/tmp/claude-501/s/710838018600/scratchpad/cocora/t1/touch/12-touch-jimny.png`
