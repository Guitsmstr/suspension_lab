# E4-S1 · PC interface — design

## Structure

- `index.html` keeps the current ids that `race.ts`, `Panel`, `TrialHud` and the suites use (`speed`, `gear`, `rpm-fill`, `lap-time`, `params`, `menu`, …). PC styles move to `src/ui/desktop.css`, scoped to `body.desktop`; the `body.touch` rules are not edited.
- `src/ui/settings.ts` — versioned, validated `localStorage` record (graphics, camera, map, key help, fps, last car and track) with change listeners. Volume keeps its existing key.
- `src/ui/screens.ts` — one state machine: `home | driving | pause | settings | tune`, with a back stack. It is the only owner of "is the game stopped"; `main.ts` derives `paused` from it. On touch it stays in `driving`.
- `Menu` becomes the start screen on PC; same selection callbacks. Car pictures are small static images captured from the game; track outlines are SVG paths built once from `trackCenterline` / the Cocora route.
- `Panel` keeps generating sliders from `PARAM_SPECS`; groups become `<details>`. An optional `help` text joins `ParamSpec`. Restore calls `params.applyPreset` for the active car and preserves the transfer mode.
- Emoji badges are no longer drawn on PC; the data stays because phone uses it.

## Graphics level

A single `reduced` value replaces the `touchDrive` checks used for quality: touch → always reduced in Cocora, as today; PC → the setting. It drives pixel ratio (cap 2 / 1), shadows, contours and Cocora scenery. `CocoraWorld` receives `reduced` at construction, so a level change there rebuilds only its visual parts (scenery, shafts, water, effects) and disposes the old ones; terrain, obstacles and `TrialDirector` are kept (R16, R18).

## Pillars

- **RNF-02:** no change to `Vehicle.step`. HUD writes only when the shown value changes; the fps counter writes twice per second. No CSS blur over the live canvas. The first frame does not wait for car pictures.
- **RNF-04:** unit tests for settings (missing, corrupt, old version) and for the screen state machine; launch suite updated to enter through the start screen and to check R1, R4, R11–R13, R15–R16, R20 and overlaps at 1280×720, 1440×900 and 2560×1440. The touch suite must pass unmodified. Physics parity hash compared in Alta and Baja.

## Alternatives rejected

- A UI framework: adds payload and a second render path for five screens.
- Keeping the game running behind menus: the car drifts and laps are lost while choosing.
- Automatic quality: the stakeholder wants manual control.
- A third, medium level: more combinations to test with no request for it; can be added later.
