# E2-S12 T4 — Validation evidence

Implementation: `30da151`. The selectable slot now opens Cocora; the hidden Stadium footprint still feeds the legacy surface, carve and keep-out generators in their original order. The D9 workload uses the pinned Stadium spawn. No retained fixtures or gates were changed.

Cocora now tests for a fall before the fixed substep, so contact projection cannot hide it from the trial. On the Jimny's non-finite path, a NaN obstacle query previously indexed a missing grid cell and threw before the vehicle could reach its safety reset. A missing cell now returns zero contacts; the existing reset counter lets the trial observe that recovery exactly once. The launch check injects both faults without using either in a trial replay.

## Deterministic gate

```text
# gate logs: /var/folders/jc/h7sw5n3d0m1dkqfw00ymkh240000gn/T//susplab-gate.qfi1e5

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
gate logs: /var/folders/jc/h7sw5n3d0m1dkqfw00ymkh240000gn/T//susplab-gate.qfi1e5
```

## Retained parity, physics, sections and mesh

```text
ℹ tests 45
ℹ pass 45
ℹ fail 0
  [PASS] all 24 sequences hash bit-exactly — 132 checkpoints, mismatches: none
  [PASS] all 12 Kwid sequences and the K20 gauntlet hash bit-exactly — 13 keys, 96 checkpoints, mismatches: none
  [PASS] barrido estático sin hallazgos — 61 regiones limpias
  [PASS] e3-s1 rep 1: heap delta cero — Δ=0 B, 9000+360 en 37 ms
  [PASS] e3-s1 rep 1: trayectoria determinista — hash=d9d91:dcee1 marcha=0
  [PASS] e3-s1 rep 1: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0
  [PASS] e3-s1 rep 1: cambios suben — marcha máx idx=2
  [PASS] e3-s1 rep 1: cambios bajan — mín avante tras máx idx=0
  [PASS] e3-s1 rep 1: reversa (gear -1 + R) — gearIndex=-1, reversing=true
  [PASS] e3-s1 rep 1: reversa recorre y para — 18.9 m atrás, para en 0.00 m/s
  [PASS] e3-s1 rep 1: cámaras 120/120/120 + init — chase/hood/orbit, chaseInit=true
  [PASS] e3-s1 rep 1: brazos ocultos sin trabajo — 0 updateArm en 0–179
  [PASS] e3-s1 rep 1: brazos visibles enlazan — 2880/2880 updateArm en 180–359
  [PASS] e3-s1 rep 1: tiles sin churn medido — 0 construye + 0 libera (pre-construidas)
  [PASS] e3-s1 rep 1: minimapa dibuja — 360 draws
  [PASS] e3-s1 rep 1: historial gira+avisa+limpia — head-cycle + cota + trigger 12 m + clear
  [PASS] e3-s1 rep 1: fmtTime con guarda — 61 formatos en 360 frames
  [PASS] e3-s1 rep 1: N+M completos — 9000 subpasos
  [PASS] e3-s1 rep 2: heap delta cero — Δ=0 B, 9000+360 en 37 ms
  [PASS] e3-s1 rep 2: trayectoria determinista — hash=d9d91:dcee1 marcha=0
  [PASS] e3-s1 rep 2: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0
  [PASS] e3-s1 rep 2: cambios suben — marcha máx idx=2
  [PASS] e3-s1 rep 2: cambios bajan — mín avante tras máx idx=0
  [PASS] e3-s1 rep 2: reversa (gear -1 + R) — gearIndex=-1, reversing=true
  [PASS] e3-s1 rep 2: reversa recorre y para — 18.9 m atrás, para en 0.00 m/s
  [PASS] e3-s1 rep 2: cámaras 120/120/120 + init — chase/hood/orbit, chaseInit=true
  [PASS] e3-s1 rep 2: brazos ocultos sin trabajo — 0 updateArm en 0–179
  [PASS] e3-s1 rep 2: brazos visibles enlazan — 2880/2880 updateArm en 180–359
  [PASS] e3-s1 rep 2: tiles sin churn medido — 0 construye + 0 libera (pre-construidas)
  [PASS] e3-s1 rep 2: minimapa dibuja — 360 draws
  [PASS] e3-s1 rep 2: historial gira+avisa+limpia — head-cycle + cota + trigger 12 m + clear
  [PASS] e3-s1 rep 2: fmtTime con guarda — 61 formatos en 360 frames
  [PASS] e3-s1 rep 2: N+M completos — 9000 subpasos
  [PASS] e3-s1 rep 3: heap delta cero — Δ=0 B, 9000+360 en 37 ms
  [PASS] e3-s1 rep 3: trayectoria determinista — hash=d9d91:dcee1 marcha=0
  [PASS] e3-s1 rep 3: paridad dorada — peorΔpos=0.00e+0 m, peorΔrel=0.00e+0, marcha=0
  [PASS] e3-s1 rep 3: cambios suben — marcha máx idx=2
  [PASS] e3-s1 rep 3: cambios bajan — mín avante tras máx idx=0
  [PASS] e3-s1 rep 3: reversa (gear -1 + R) — gearIndex=-1, reversing=true
  [PASS] e3-s1 rep 3: reversa recorre y para — 18.9 m atrás, para en 0.00 m/s
  [PASS] e3-s1 rep 3: cámaras 120/120/120 + init — chase/hood/orbit, chaseInit=true
  [PASS] e3-s1 rep 3: brazos ocultos sin trabajo — 0 updateArm en 0–179
  [PASS] e3-s1 rep 3: brazos visibles enlazan — 2880/2880 updateArm en 180–359
  [PASS] e3-s1 rep 3: tiles sin churn medido — 0 construye + 0 libera (pre-construidas)
  [PASS] e3-s1 rep 3: minimapa dibuja — 360 draws
  [PASS] e3-s1 rep 3: historial gira+avisa+limpia — head-cycle + cota + trigger 12 m + clear
  [PASS] e3-s1 rep 3: fmtTime con guarda — 61 formatos en 360 frames
  [PASS] e3-s1 rep 3: N+M completos — 9000 subpasos
  [PASS] K22 kwid rep 1: heap delta cero — Δ=0 B, 9000 subpasos
  [PASS] K22 kwid rep 1: ayudas y cambios activos — shifts=15, ABS=930, TCS=826, ESP=322, HSA=600 substeps
  [PASS] K22 kwid rep 2: heap delta cero — Δ=0 B, 9000 subpasos
  [PASS] K22 kwid rep 2: ayudas y cambios activos — shifts=15, ABS=930, TCS=826, ESP=322, HSA=600 substeps
  [PASS] K22 kwid rep 3: heap delta cero — Δ=0 B, 9000 subpasos
  [PASS] K22 kwid rep 3: ayudas y cambios activos — shifts=15, ABS=930, TCS=826, ESP=322, HSA=600 substeps
  [PASS] no substep exceeds the 240 budget — max=120/substep mean=65.4/substep over 5400 substeps; legacy before=4590 (9x510)
  [PASS] exactly 5 slot queries per substep (memo shape holds) — min=5 max=5 slot queries/substep; 0 means the index is bypassed, 9+ a wiring revert
  [PASS] legacy baseline exceeds budget (test has teeth) — before=4590 vs budget=240
  [PASS] E2-S12 pinned legacy Stadium D9 workload matches original counters — 600 substeps, 51976 candidate visits, 3000 queries, peak 89/substep
  [PASS] J18 rough terrain 60 s at 60 km/h: finite, no NaN reset, travel overshoot ≤ 1 mm, > 900 m driven — overshoot 0.000 mm, max |s| 114 mm, 1051 m driven, min housing clearance 156 mm
  [PASS] J18 Baja 60 s, whoops at 60 km/h: finite, no reset, travel overshoot ≤ 1 mm (R37) — 1.86 laps, max error 2.1 m, 7.8 s in whoops at 57–63 km/h, 0.000 mm overshoot
  [PASS] J24 Jimny gauntlet twice: 30 per-second state hashes identical — final fc1368231c97be5f / fc1368231c97be5f
  [PASS] J24 teeth: hashes vary along the run — 30/30 distinct
  [PASS] J25 Jimny warmup: steady heap
  [PASS] J25 Jimny rep 1: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J25 Jimny rep 2: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J25 Jimny rep 3: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J25 Jimny gauntlet exercises the intended paths — 0–103.23 km/h, shifts=2, 4H@ 94.99 km/h, 4L@ 0.79 km/h, climb=1.98 m, ABS=908, ESP=184, LSD=172, governor=60, HDC=233, hold=150 substeps, ramp lift with opposite tyre unloaded=480 mm
  [PASS] J27 Jimny median substep cost ≤ 1.25× Kwid (9000 substeps per sample) — Jimny 2.861 µs, Kwid 2.359 µs, 1.213× vs 1.25× budget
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
  [PASS] Cocora rendered ground triangles agree with analytic contact in both tiers — 1159290 probes, 10584 shared edges, 0 misses; maximum 10.838 mm at (17.41, -18.66); seam Δ=0.00000 mm; S1–S7 max 4.36/6.46/3.90/3.31/10.84/9.03/5.86 mm
  [PASS] E2-S12 retained replays have movement and no resets — minimum displacement 3.874 m, 5/5 distinct checkpoints minimum, 0 resets
  [PASS] E2-S12 retained replays have movement and no resets — minimum displacement 3.874 m, 5/5 distinct checkpoints minimum, 0 resets
  [PASS] E2-S12 retained delegates and wheel samples are clear after Cocora — 16/16 active ford visits, 0 leaked checkpoints
  [PASS] E2-S12 exits from Cocora match every retained-world baseline — 16 exits × 5 checkpoints; mismatches: none
  [PASS] E2-S12 retained-world checkpoints match the pre-Cocora baseline — 16 replays × 5 checkpoints; mismatches: none
  [PASS] E2-S12 retained replay repeat and input-mutation teeth — repeat mismatches: none; mutated mismatches: monaco/sport
  [PASS] E2-S12 ordered samples, map winners, carve and obstacle placement match baseline — 90,601 surface probes, 10,201 carve/placement probes; mismatches: none
```

## Production preview

Launch used its private Vite production preview; touch used `LAUNCH_URL=http://127.0.0.1:4173/` with `pnpm preview` serving the gate's production build. Both suites reported zero unexpected console/page errors. Launch also exercised the deliberate visible error path.

### Launch

```text
  [PASS] Cocora: el mundo no se construye en el arranque
  [PASS] Cocora: siete tramos señalizados en el mundo aislado
  [PASS] Cocora: reemplaza al Estadio y se anuncia como prueba de habilidad — ⛰ Trocha del Cocora · prueba · Prueba de habilidad · Valle de Cocora, Quindío · 0.19 km · 4.2 m · Siete tramos entre barro, rocas y un vado.
  [PASS] Cocora: selección atómica; el refresco diferido no muestra terreno ajeno — mundos=cocora · límite=110 · cámara=350 m · inicio=(0.00, -91.97)
  [PASS] Cocora: avanza con W en 4L, minimapa abierto con puerta, HUD sin cronómetro — 7.05 m · mapa abierto=true · puerta=true · cronómetro oculto=true
  [PASS] Cocora: el HUD de la prueba no queda cubierto en escritorio — solapes=0
  Captura Cocora: .launch/cocora-desktop.png
  [PASS] Cocora: R y panel reinician una vez cada uno, conservando 4L — reinicios=2 · z=-92.00
  [PASS] Cocora: al cambiar de coche vuelve al inicio con prueba nueva y tracción 2H
  [PASS] Cocora: caída y estado no finito cuentan un reinicio cada uno
  [PASS] Cocora: pequeño → trocha → anillo → pequeño, dos ciclos sin fugas — mismo grupo=true · 51 nodos reutilizados
  [PASS] sin errores de consola ni de página — limpio
  pageerror: Fallo simulado para validar el aviso de error
  [PASS] el aviso de error aparece ante un fallo — Uncaught Error: Fallo simulado para validar el aviso de error
  [PASS] el aviso incluye detalles técnicos — 111 caracteres
Capturas guardadas en .launch/
✅ LANZAMIENTO VALIDADO
```

### Touch

```text
  [PASS] escritorio: sin errores de consola
  [PASS] móvil: sin errores de consola
  [PASS] móvil Cocora: disponible en el menú de tierra
  [PASS] móvil Cocora: calidad reducida, física aislada y prueba nueva — DPR 1.5 → 1.25; sombras=false · tramos=7
  [PASS] móvil Cocora: GAS mueve el Jimny y el selector llega a 4L — 7.32 m · 4L
  [PASS] móvil Cocora: HUD, minimapa y panel libres en 390×844 — {"hits":0,"targets":12,"inView":true,"lapHidden":true,"collapsed":true,"openMap":true,"dpr":1.25}
  Captura Cocora: .launch/cocora-portrait.png
  [PASS] móvil Cocora: HUD, minimapa y panel libres en 844×390 — {"hits":0,"targets":12,"inView":true,"lapHidden":true,"collapsed":true,"openMap":true,"dpr":1.25}
  Captura Cocora: .launch/cocora-landscape.png
  [PASS] móvil Cocora: ↺ conserva 4L y vuelve a la salida — z=-92.00 · reinicios=1
  [PASS] móvil Cocora: al salir se restauran DPR, sombras y cronómetro — DPR=1.5 · sombras=true
  [PASS] móvil: sin errores de consola ni de página durante toda la visita a Cocora — 0 errores
✅ TÁCTIL VALIDADO
```

## Captures and visual review

The desktop Cocora capture shows the first section board and entry stripe, the Spanish trial HUD and an open minimap with its next gate. The portrait and landscape captures show the trial HUD, open minimap and collapsed panel clear of the driving controls; the touch suite also checked their rectangles. These are headless browser captures, not reference-device performance or stakeholder approval.

- `.launch/01-boot.png`
- `.launch/02-loaded.png`
- `.launch/03-driving.png`
- `.launch/04-maneuver.png`
- `.launch/05-collapsed.png`
- `.launch/05-orbit.png`
- `.launch/05b-jimny.png`
- `.launch/05b-kwid.png`
- `.launch/05b-offroad.png`
- `.launch/05b-sport.png`
- `.launch/05c-menu.png`
- `.launch/06-panorama.png`
- `.launch/07-front.png`
- `.launch/08-error.png`
- `.launch/09-kwid-hud.png`
- `.launch/09-rough.png`
- `.launch/09b-jimny-hud.png`
- `.launch/09c-jimny-notice.png`
- `.launch/09d-jimny-4l.png`
- `.launch/cocora-desktop.png`
- `.launch/10-touch.png`
- `.launch/11-touch-menu.png`
- `.launch/12-touch-jimny.png`
- `.launch/cocora-portrait.png`
- `.launch/cocora-landscape.png`
