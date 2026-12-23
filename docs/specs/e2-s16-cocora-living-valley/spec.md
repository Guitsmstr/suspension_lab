# E2-S16 — Cocora: living valley, water sound and tyre effects · spec, design and tasks

Status: **accepted by stakeholder 2026-12-23**. The work was built as a drivable prototype outside the repository; the stakeholder then asked to send it to `main`. This document records what was accepted.

## Context

The stakeholder asked for real water sound (also over rocks), a stream that moves, a better distant landscape and rock, livelier grass, a review of the light, and one step up in graphics at the same frame rate. After seeing it, they asked for believable mountains and for dust that follows logic: none while the car creeps.

## Requirements

- **R1** WHILE a wheel is in the ford, THE SYSTEM SHALL play recorded water and wet-stone layers driven by speed, immersion, slip and load, with a splash when a wheel enters.
- **R2** THE stream SHALL be heard by distance and side, louder in the ravine, and silent far away, when paused and on every other track.
- **R3** Water sounds SHALL load only in Cocora, after the first frame.
- **R4** THE stream SHALL visibly flow, with foam at rocks and steep parts, an irregular wet shore and a cascade in the western ravine.
- **R5** Distant slopes SHALL read as forest, clearings and rock under mist, with rounded Andean ridges.
- **R6** Grass SHALL show gusts and part around the wheels.
- **R7** Cocora SHALL have its own light and reflections, restored on leaving.
- **R8** Dust SHALL need energy and dry soil: none below 9 km/h without slip, more with speed or wheelspin, almost none on rock, none on grass, damp ground or with wet tyres.
- **R9** Stones, clods, mud, spray, drips and wet prints SHALL follow slip, load, depth and distance rolled. Effects SHALL NOT write to the simulation.
- **R10** Corridor height, grip and recordings, and all other tracks, SHALL NOT change. 60 fps in Alta and Baja on the development PC; at most 180 draw calls on PC and 100 on phone.
- **R11** Cocora assets SHALL weigh 7 MB or less (raised from 5 MB in E2-S14), CC0 or original. Sounds SHALL be public domain or CC0, with credits.

## Design

- `src/audio/water.ts`: wheel layers and mix. `src/audio/streamField.ts`: the stream as a line of sources. They replace the synthesised `splash.ts`. A Cocora-only ceiling keeps the output under full scale.
- `air.ts`: sun, wind, haze, cloud shadows and gusts shared by every Cocora shader. `light.ts`: light setup, applied on entry and restored on exit. `shade.ts`: still shade beyond the live shadow area.
- `water.ts`, `stream.ts`: flowing water, foam, shore, cascade. The ford wave simulation is unchanged.
- `foliage.ts`, `scenery.ts`: near trees in 3D, far trees as rendered cards. `grass.ts`: two rings.
- `soil.ts`, `tyreRules.ts`: ground type and pure emission rules used by `wheelEffects.ts`.
- Bakes are reproducible with `scripts/cocora_{foliage,models,textures}.py`; sounds with `scripts/fetch-sfx.mjs --only water` and `pnpm sfx:encode`.

## Tasks

- [x] T1 — Water and stream sound (R1–R3).
- [x] T2 — Stream, landscape, foliage, grass and light (R4–R7).
- [x] T3 — Tyre effect rules (R8, R9).
- [x] T4 — Budgets, suites and evidence (R10, R11).
