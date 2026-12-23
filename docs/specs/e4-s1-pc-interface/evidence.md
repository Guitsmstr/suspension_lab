# E4-S1 — evidence (2026-12-22)

Launch suite: 114 PASS, 0 FAIL. Touch suite (script unmodified): 42 PASS, 0 FAIL. Ring suite: 18 PASS, 0 FAIL.
One earlier launch run failed only "el bucle de render avanza — 2 fps" while three software-rendered suites ran at once; the run quoted here was alone.

```
  [PASS] PC: start screen open, clock stopped, driving keys do nothing (R1/R12) — {"screen":"home","paused":true,"clock":"0:00.0","x":-136.20168577219226,"z":8.895480185753609,"focus":"btn-drive"}
  [PASS] PC: Enter starts driving (R4)
  [PASS] PC: speed bottom right, map bottom left, laps top left (R6) — {"hud":[28,26],"map":[28,26],"laps":[28,24]}
  [PASS] PC: HUD boxes never overlap at 1280, 1440 and 2560 px (R10/R23)
  [PASS] PC: the HUD makes room for the drawer (R10/R23)
  [PASS] PC: a focused slider takes the arrow keys; restore brings the car values back (R21/R22) — 17.5 → 18; 17.5,0.74,0.1
  [PASS] PC: Esc pauses; car and clock stand still; the menu has its six entries (R11) — Continuar · Reiniciar · Cambiar coche o pista · Puesta a punto · Ajustes · Controles
  [PASS] PC: settings reached and Baja chosen with the keyboard alone, focus visible (R15/R22) — outline=solid
  [PASS] PC: Baja drops shadows, outlines and draws without moving the car (R16/R17) — draws 157 → 69
  [PASS] PC: the choice is stored for the next visit (R5) — {"graphics":"low","camera":"chase","map":true,"keyHelp":true,"fps":false,"car":"kwid","track":"monaco"}
  [PASS] PC: Alta restores the full picture (R16) — draws=157
  [PASS] PC: Esc goes back one step at a time (R13)
  [PASS] PC: H shows the controls (R24)
  [PASS] Cocora desktop: Baja and back to Alta mid-trial keep the run and rebuild the scenery (R16/R17/R18) — instances 809 → 310; draws=65
  [PASS] Cocora desktop: Jimny draw calls including shadows stay within 180 on first and repeat visits — first/drive=96/97; revisits=96/96; staged views=99/87/85/85; max=99/180
  [PASS] sin errores de consola ni de página — limpio
  [PASS] escritorio: sin errores de consola
  [PASS] móvil: sin errores de consola
  [PASS] Cocora mobile: Jimny draw calls stay within 100 on first and repeat visits — first/drive=63/64; revisit=68; staged views=69/57/56/56; max=69/100
  [PASS] móvil: sin errores de consola ni de página durante toda la visita a Cocora — 0 errores
```

Physics parity, 6000 steps with the same inputs in the browser, and frame times on the development Mac (GPU, 1440×900 at 2x; the display caps at 60 Hz):

```
cocora high hash 4c8911bc median ms 16.7 p95 16.7 draws 99 dpr 2
cocora low hash 4c8911bc median ms 16.7 p95 16.7 draws 68 dpr 1
monaco high hash d3bac808 median ms 16.7 p95 16.8 draws 114 dpr 2
monaco low hash d3bac808 median ms 16.7 p95 16.8 draws 61 dpr 1
```

Text contrast (R22), measured on rendered pixels at 1280×720 over three tracks and six screens, against the worst 2 % of each backdrop: 510 texts, lowest 5.0:1 (pause title over Baja).

Not measured: frame rate on a slow PC.
