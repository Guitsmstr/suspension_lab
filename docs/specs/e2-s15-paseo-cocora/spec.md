# E2-S15 — Paseo del Cocora: 28 km scenic off-road drive · spec

Status: **work authorised in advance by stakeholder 2026-12-23** ("build your proposal, start working from here, I expect to find you working without a block or with a playable version"). The stakeholder reviews the playable result before it reaches `main`.

## Context

The stakeholder wants a drive almost as long as the Nordschleife track, about 28 km, through Cocora landscapes. No scored tests: the land itself leads the car through deliberate obstacles. The ride is also a visual experience that must not look repeated. Decided 2026-12-22: it replaces the seven-section trial in the menu.

## The drive

A closed loop of 28 km (± 0.5), one direction suggested, in eight chapters. Each has its own landscape, light mood and main obstacle.

| # | Chapter (UI name) | km | Landscape | The land makes you |
|---|---|---|---|---|
| 1 | Potrero de las palmas | 0–3 | wide valley floor, wax palms, fences | warm up; ditches, first small ford |
| 2 | La quebrada | 3–6 | stream, cascades, gallery forest | cross the stream several times |
| 3 | Subida pedregosa | 6–9.5 | steep pasture and outcrops | climb loose rock, rock steps |
| 4 | Bosque de niebla | 9.5–13 | closed cloud forest, mist | mud, roots, logs, tight bends |
| 5 | Filo de los vientos | 13–16.5 | open ridge above the clouds | crossed ruts, side slopes |
| 6 | Páramo de frailejones | 16.5–19.5 | high moor, frailejones, ponds | soft ground, rock slabs, wheels in the air |
| 7 | Bajada de barro | 19.5–23.5 | hairpins back to the forest | long muddy descent, washouts |
| 8 | Río Quindío | 23.5–28 | broad stony river, palms again | wide ford, river stones, back home |

## Requirements

- **R1** THE SYSTEM SHALL offer a closed drivable loop of 27.5–28.5 km whose land is a function of world position and does not visibly repeat.
- **R2** Obstacles SHALL be part of the land, placed on purpose, varied in size and order: crossed ruts that lift wheels in at least four places, three stony climbs, five mud stretches, six fords, three log or root groups, two side slopes, two rock-step groups. Between them the trail SHALL give time to rest and look.
- **R3** The land SHALL make the intended line the natural one (banks, boulders, trees, ruts). THE SYSTEM SHALL NOT score, fail or invalidate the run.
- **R4** The Jimny SHALL be able to complete the whole loop in a sensible mode, proven by a headless driver. No place SHALL trap the car without a way out.
- **R5** WHEN the player resets, THE SYSTEM SHALL put the car back on the trail near where it was, on safe ground, facing forward.
- **R6** THE HUD SHALL show the chapter name on entry, distance driven and distance left. The pause menu SHALL let the player start from any chapter. The last chapter reached SHALL be remembered.
- **R7** Trees, palms and boulders SHALL be solid (E2-S17).
- **R8** THE SYSTEM SHALL keep 60 fps with display sync on the development PC in Alta and Baja, with no hitch over 33 ms while driving at up to 60 km/h, at most 220 draw calls, and bounded memory. (Was 180: plants and grass are now drawn in bands of distance with one shape each, so nothing changes its look within 70 m in Alta; the bands cost calls, not frame time.)
- **R9** Physics SHALL stay deterministic and allocation-free, with a query cost that does not grow with the length.
- **R10** Assets added SHALL weigh 4 MB or less, CC0 or original, loaded only here. Other tracks SHALL NOT change.
- **R11** Water sound, tyre effects, wind, mist and light of E2-S16 SHALL work along the whole loop.

## Notes on the result (2026-12-23)

The stakeholder has not reviewed the result yet. Measured on the development PC (Apple M4) with headless Chromium at 1440×900, pixel ratio 2, and its own 60 Hz clock, not on the player's screen.

- **R4** `node scripts/drive-lap.mjs jimny` and `prado`: whole lap in 68 min 24 s and 68 min 11 s, no reset, no solid struck, none of 99 obstacles traps the car. Three obstacles stop the Jimny in 2H; it gets over them in 4H.
- **R8** One lap at 60 km/h in Alta, in two rides, without a frame over 16.8 ms; 8 s at each of 12 places in Alta and Baja with the same result. The same while the head swings 140° to each side every two seconds in the moving cabin, in five chapters. At most 199 draw calls seen. Three rounds of the lap leave the same 213 geometries and 40 textures, with the heap at 147 MB.
- **R10** 1.7 MB added, counting the baked land and the growth of the shared pasture pictures. **Deviation:** the Cocora trial shares those pictures and the grass, so its turf looks slightly fuller. Its land and physics are the same.
- **Rests** Each of the 19 has a landmark, a tree in flower, cattle or water. Cattle graze 17 m or more from the trail and stand still.

## Out of scope

Phone (suspended by the stakeholder 2026-12-23), weather and time of day, traffic, animals up close, scoring.

## Open for the stakeholder's return

The old trial stays selectable next to the drive until the stakeholder accepts the drive; then it leaves the menu as decided.
