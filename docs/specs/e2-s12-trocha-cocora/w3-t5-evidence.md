# E2-S12 T5 — Validation evidence

Implementation: `db38eed`. All new scenery is procedural and render-only, with no new asset downloads. Raised rocks, palms, ferns, and posts stay outside the marked corridor. Embedded ford cobbles, the red clay, the log treads and the ditch are vertex pigments on the unchanged analytic ground. The two desktop sun streaks are feathered ribbons combined in one fogged, depth-tested mesh. Water animation and wheel effects remain T6.

Adjacent ground tiles are batched without changing the mesh triangles. Mobile keeps the section boards, mist and full ground geometry but draws fewer, simpler plants, omits shafts and dynamic shadows, caps DPR at 1.25, and skips the car's duplicate outline passes. The fitted shell and articulated suspension remain visible. Leaving Cocora restores retained-world quality, including the current resize-derived DPR, fog and outlines.

## Deterministic gate

```text
# gate logs: /var/folders/jc/h7sw5n3d0m1dkqfw00ymkh240000gn/T//susplab-gate.BNK1dl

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
gate logs: /var/folders/jc/h7sw5n3d0m1dkqfw00ymkh240000gn/T//susplab-gate.BNK1dl
```

## Retained parity, physics, sections, mesh and scenery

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
  [PASS] e3-s1 rep 2: heap delta cero — Δ=0 B, 9000+360 en 36 ms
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
  [PASS] J25 Jimny warmup: steady heap
  [PASS] J25 Jimny rep 1: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J25 Jimny rep 2: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J25 Jimny rep 3: zero heap delta — Δ=0 B, 9000 substeps
  [PASS] J25 Jimny gauntlet exercises the intended paths — 0–103.23 km/h, shifts=2, 4H@ 94.99 km/h, 4L@ 0.79 km/h, climb=1.98 m, ABS=908, ESP=184, LSD=172, governor=60, HDC=233, hold=150 substeps, ramp lift with opposite tyre unloaded=480 mm
  [PASS] J27 Jimny median substep cost ≤ 1.25× Kwid (9000 substeps per sample) — Jimny 2.829 µs, Kwid 2.352 µs, 1.203× vs 1.25× budget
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
  [PASS] Cocora render chunks preserve all sampled vertices and triangle winding — 684110 triangles; 49 tiles → 16 draw batches in both tiers
  [PASS] Cocora rendered ground triangles agree with analytic contact in both tiers — 1159290 probes, 10584 shared edges, 0 misses; maximum 10.838 mm at (17.41, -18.66); seam Δ=0.00000 mm; S1–S7 max 4.36/6.46/3.90/3.31/10.84/9.03/5.86 mm
  [PASS] Cocora desktop scenery: repeatable instance matrices and colors, different seed changes placement — wax-palm-trunks=110, wax-palm-crowns=110, mossy-rocks=90, fern-clumps=380, weathered-fence-posts=37, ford-bank-cobbles=82; 73bdacd5a7e5b46b56ec0768d2b1855e6f161c19a35fee8ed2cc169d64263a65
  [PASS] Cocora desktop scenery: full prop footprints clear the corridor — 1620 instances × 3709 route probes; minimum ≥ 0.220 m after sampling guard
  [PASS] Cocora mobile scenery: repeatable instance matrices and colors, different seed changes placement — wax-palm-trunks=45, wax-palm-crowns=45, mossy-rocks=40, fern-clumps=120, weathered-fence-posts=26, ford-bank-cobbles=34; 4c1afa5248dba8a926ad658ebc8869bc7bde71e6944c3a6d9893d3c9b5a3f1e9
  [PASS] Cocora mobile scenery: full prop footprints clear the corridor — 622 instances × 3709 route probes; minimum ≥ 0.283 m after sampling guard
  [PASS] E2-S12 retained replays have movement and no resets — minimum displacement 3.874 m, 5/5 distinct checkpoints minimum, 0 resets
  [PASS] E2-S12 retained replays have movement and no resets — minimum displacement 3.874 m, 5/5 distinct checkpoints minimum, 0 resets
  [PASS] E2-S12 retained delegates and wheel samples are clear after Cocora — 16/16 active ford visits, 0 leaked checkpoints
  [PASS] E2-S12 exits from Cocora match every retained-world baseline — 16 exits × 5 checkpoints; mismatches: none
  [PASS] E2-S12 retained-world checkpoints match the pre-Cocora baseline — 16 replays × 5 checkpoints; mismatches: none
  [PASS] E2-S12 retained replay repeat and input-mutation teeth — repeat mismatches: none; mutated mismatches: monaco/sport
  [PASS] E2-S12 ordered samples, map winners, carve and obstacle placement match baseline — 90,601 surface probes, 10,201 carve/placement probes; mismatches: none
```

## Production preview

Launch used its private Vite production preview. Touch used the gate build via `LAUNCH_URL=http://127.0.0.1:4178/` with `pnpm preview`. Unexpected console/page errors: zero in both suites; the launch suite also exercised one deliberate error. Browser draw counts are whole rendered frames (including desktop shadows) at initial entry, during driving, on re-entry and at the four staged review views. They are not FPS or saturated T6 measurements.

### Launch

```text
  [PASS] Cocora: el mundo no se construye en el arranque
  [PASS] cada circuito trae su insignia del oráculo — 🛣 Interlagos Mini · asfalto | 🏜 Baja Whoops · tierra | ⛰ Trocha del Cocora · prueba | 🏁 Barranquilla · asfalto
  [PASS] Cocora: siete tramos señalizados en el mundo aislado
  [PASS] el menú lista los circuitos del oráculo — 🏁 Barranquilla · asfalto | 🛣 Interlagos Mini · asfalto / 🏜 Baja Whoops · tierra | ⛰ Trocha del Cocora · prueba
  [PASS] jimny: 2H→4H a 110 km/h rechazado con el aviso de R15 — modo=2H aviso=«Reduce a menos de 100 km/h para cambiar la tracción»
  [PASS] jimny: 4H→4L en marcha rechazado con el aviso de R16 — modo=4H aviso=«Detén el vehículo para engranar o soltar la reductora (4L)»
  [PASS] Cocora: reemplaza al Estadio y se anuncia como prueba de habilidad — ⛰ Trocha del Cocora · prueba · Prueba de habilidad · Valle de Cocora, Quindío · 0.19 km · 4.2 m · Siete tramos entre barro, rocas y un vado.
  [PASS] Cocora desktop: fog and full quality active with the Jimny — instances=809; shafts=true; shadows=true; DPR=1
  [PASS] Cocora: selección atómica; el refresco diferido no muestra terreno ajeno — mundos=cocora · límite=110 · cámara=350 m · inicio=(0.00, -91.97)
  [PASS] Cocora: avanza con W en 4L, minimapa abierto con puerta, HUD sin cronómetro — 7.10 m · mapa abierto=true · puerta=true · cronómetro oculto=true
  [PASS] Cocora: el HUD de la prueba no queda cubierto en escritorio — solapes=0
  Captura Cocora: .launch/cocora-desktop.png
  [PASS] Cocora: R y panel reinician una vez cada uno, conservando 4L — reinicios=2 · z=-92.00
  [PASS] Cocora: al cambiar de coche vuelve al inicio con prueba nueva y tracción 2H
  [PASS] Cocora: caída y estado no finito cuentan un reinicio cada uno
  Cocora review capture: .launch/cocora-t5-valley-ramp.png
  [PASS] Cocora review: Jimny is on the unloaded diagonal — z=-58.799 m; larger unloaded-wheel load=0.0 N
  Cocora review capture: .launch/cocora-t5-cross-axle.png
  Cocora review capture: .launch/cocora-t5-logs-ditch.png
  Cocora review capture: .launch/cocora-t5-ford-bed.png
  [PASS] Cocora desktop: Jimny draw calls including shadows stay within 180 on first and repeat visits — first/drive=162/162; revisits=162/162; staged views=165/154/151/151; max=165/180
  [PASS] Cocora desktop: normal fog, shadows and DPR restored on ring and small worlds
  [PASS] Cocora: pequeño → trocha → anillo → pequeño, dos ciclos sin fugas — mismo grupo=true · 35 nodos reutilizados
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
  [PASS] Cocora mobile: fog and reduced scenery active with the Jimny — instances=310; shafts=false; fog=0.013
  [PASS] móvil Cocora: calidad reducida, física aislada y prueba nueva — DPR 1.5 → 1.25; sombras=false · tramos=7
  [PASS] móvil Cocora: GAS mueve el Jimny y el selector llega a 4L — 6.02 m · 4L
  [PASS] móvil Cocora: HUD, minimapa y panel libres en 390×844 — {"hits":0,"targets":12,"inView":true,"lapHidden":true,"collapsed":true,"openMap":true,"dpr":1.25}
  Captura Cocora: .launch/cocora-portrait.png
  [PASS] móvil Cocora: HUD, minimapa y panel libres en 844×390 — {"hits":0,"targets":12,"inView":true,"lapHidden":true,"collapsed":true,"openMap":true,"dpr":1.25}
  Captura Cocora: .launch/cocora-landscape.png
  [PASS] móvil Cocora: ↺ conserva 4L y vuelve a la salida — z=-92.00 · reinicios=1
  [PASS] móvil Cocora: al salir se restauran DPR, sombras y cronómetro — DPR=1.5 · sombras=true
  Cocora review capture: .launch/cocora-t5-mobile.png
  [PASS] Cocora mobile: Jimny draw calls stay within 100 on first and repeat visits — first/drive=69/68; revisit=74; staged views=75/64/62/62; max=75/100
  [PASS] Cocora mobile: fog, shadows and resize-derived DPR restore on both exits; scenery reused — DPR 1.5 → 1.25 → 1.5; shadows=true; outlines=true; same group=true
  [PASS] móvil: sin errores de consola ni de página durante toda la visita a Cocora — 0 errores
✅ TÁCTIL VALIDADO
```

## Visual review

- Valley/ramp vista and marked red-clay line: `.launch/cocora-t5-valley-ramp.png`

- Articulated Jimny with the unloaded diagonal: `.launch/cocora-t5-cross-axle.png`

- Two log treads and ditch: `.launch/cocora-t5-logs-ditch.png`

- Ford bed pigments and cobble banks: `.launch/cocora-t5-ford-bed.png`

- Low-tier landscape ramp with the touch controls: `.launch/cocora-t5-mobile.png`

- Playable HUD and minimap views: `.launch/cocora-desktop.png`, `.launch/cocora-portrait.png`, `.launch/cocora-landscape.png`

The T5 review views are staged snapshots, not gameplay replays; the visible trial HUD can still show the first section. The physics suite separately confirms the complete live route and its negative controls. These are headless captures, not device performance measurements or stakeholder sign-off.
