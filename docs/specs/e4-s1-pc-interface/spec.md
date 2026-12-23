# E4-S1 · PC interface — spec

Status: spec, design and tasks approved by the stakeholder on 2026-12-22. Visual reference: `mockup/index.html` (open in a browser; the white tab strip belongs to the mockup, not the game).

## Why

The stakeholder asked for menus, HUD and every on-screen element to be much friendlier on PC, and wants to choose the graphics level by hand. Today the game starts with four technical panels open over the road, the speed sits where the eye does not expect it, the menu does not pause the game, and graphics quality cannot be chosen.

## Stories

- As a new player I pick a car and a track by looking at them, and press one button to drive.
- As a driver I see only what I need while driving.
- As a tuner I still reach every slider and all telemetry, one key away.
- As a player on a modest PC I switch graphics to low in any track.

## Requirements

### Start and selection
- R1: WHEN the game finishes loading on a PC THE SYSTEM SHALL show the start screen with the selected car in view, and SHALL NOT start the lap timer or the trial until the player drives.
- R2: THE start screen SHALL show every car with its picture and every track with its outline, surface and length, and SHALL mark the selected ones.
- R3: WHEN a car is selected THE SYSTEM SHALL show its name, a one-line description, drive type, weight and what it is best for.
- R4: WHEN the player presses Conducir or Enter THE SYSTEM SHALL close the screen and start at the selected track's start line.
- R5: THE SYSTEM SHALL remember the last car, track, camera, graphics level and display options between visits, and SHALL fall back to defaults when a stored value is missing or invalid.

### Driving HUD
- R6: WHILE driving THE SYSTEM SHALL show speed, gear and rpm at the bottom right, the map at the bottom left and lap times at the top left, leaving the centre of the view free.
- R7: WHILE a driving aid or a 4x4 mode is active THE SYSTEM SHALL show it by the speed; inactive aids SHALL take no visual attention.
- R8: WHILE in the Cocora trial THE SYSTEM SHALL show progress over the seven sections, the current section and its hint at the top centre, and the score in place of lap times.
- R9: WHEN driving starts THE SYSTEM SHALL show the basic keys, and SHALL remove them after the player has driven for a few seconds.
- R10: Wrong-way, transfer refusal and countdown messages SHALL stay readable and SHALL NOT overlap another HUD element.

### Pause and settings
- R11: WHEN the player presses Esc or P while driving THE SYSTEM SHALL pause the simulation and sound and show: Continuar, Reiniciar, Cambiar coche o pista, Puesta a punto, Ajustes, Controles.
- R12: WHILE the start screen, pause or settings is open THE SYSTEM SHALL keep the simulation and timers stopped; driving keys SHALL NOT move the car.
- R13: Esc SHALL always go back exactly one step.
- R14: Settings SHALL contain Gráficos, Sonido, Cámara y pantalla, and Controles.

### Graphics level
- R15: THE player SHALL choose Alta or Baja by hand; THE SYSTEM SHALL NOT change the choice. First visit on PC: Alta.
- R16: WHEN the level changes THE SYSTEM SHALL apply it in every track without a page reload and without moving the car or resetting progress.
- R17: Baja SHALL disable shadows and car outlines, reduce resolution, and use the reduced Cocora scenery and effects that already exist.
- R18: The level SHALL NOT alter physics, obstacles, timing or score.
- R19: THE player SHALL be able to show a frames-per-second counter (off by default).

### Tuning
- R20: Tuning and telemetry SHALL be hidden at start. WHEN the player presses O THE SYSTEM SHALL open them in one side drawer while the car keeps running.
- R21: The drawer SHALL keep every current parameter, grouped in collapsible sections, explain common sliders in plain words, and offer Restaurar valores del coche.

### Quality
- R22: Every menu SHALL be usable by keyboard alone, with visible focus; text contrast SHALL be at least 4.5:1.
- R23: Screens SHALL work from 1280×720 to 2560×1440 without clipped or overlapping content.
- R24: Existing shortcuts SHALL keep working (R, C, P, T, V, M, L, N, O, H). H now opens Controles.
- R25: Phone and touch layouts and behaviour SHALL stay as they are, including their automatic low quality.

## Out of scope

Phone redesign, gamepad, key remapping, other languages, new cars or tracks, physics.
