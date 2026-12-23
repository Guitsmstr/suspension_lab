# E2-S14 — Realistic Valle de Cocora · spec

Status: **approved by stakeholder 2026-12-22 (single combined gate)**.

## Context

The stakeholder wants the current Cocora scenery to look realistic first (2026-12-22). Its pieces will then dress a long scenic off-road drive, almost as long as the 28 km Nordschleife, without looking repeated. That drive is E2-S15 and gets its own spec.

- As a player, I want to recognise the valley: steep pasture, scattered wax palms, forested mountains with clouds on the slopes, a stony stream.
- As a player, I want the trail to look like earth, stones and mud, not plastic.
- As the author of the long drive, I want every visual piece to be generated from position, so it covers any length without a visible repeat.

## Requirements

- **R1** WHILE Cocora is visible, THE SYSTEM SHALL show a valley: pasture hills on both sides, mountains with native forest behind, clouds resting on the slopes, and no visible edge of the world from the trail.
- **R2** THE ground SHALL show photographic detail for pasture, clay, loose stones, river pebbles and rock, blended without straight borders, and without an obvious repeated tile from the driving camera.
- **R3** THE trail SHALL sit on the land instead of on an embankment, continue visibly before the start and after the finish, and keep worn wheel tracks with a grass crown where the ground is dry.
- **R4** Wax palms SHALL have ringed grey trunks, feather fronds that hang, a skirt of dead fronds, varied height, age and lean, and grow scattered rather than in rows.
- **R5** Grass SHALL grow as blades around the car, move with the wind, and stay off the wheel tracks, the stream and the rocks.
- **R6** The scene SHALL include native trees and shrubs along the stream and ravines, scanned mossy boulders, ferns, and barbed-wire fences on wooden posts.
- **R7** The ford SHALL be part of a stream that comes from the hillside and leaves along the valley. The simulated ford water of E2-S13 stays as it is.
- **R8** Height, grip and obstacles inside the marked corridor SHALL NOT change; existing drive recordings SHALL match without recapture. Ground outside the corridor does change shape.
- **R9** THE SYSTEM SHALL hold 60 fps on the development PC in Alta and Baja, stay within 180 draw calls on PC and 100 on phone, and add no per-frame allocations. Baja SHALL reduce blades, foliage and shadows, not the shape of the ground.
- **R10** Cocora assets SHALL weigh 5 MB or less, load only when Cocora is selected, and be CC0 or original, with credits listed. Other tracks SHALL NOT change.

## Accepted consequences

- Going off the trail meets real slopes. The stream outside the ford is visual only: no water drag there.
- The first entry to Cocora downloads up to 5 MB.
- Replaces E2-S12's "original meshes only" visual rule (R12 design §5) with CC0 scans plus original pieces.

## Out of scope

The long track, new obstacles, replacing the scored trial (decided for E2-S15), animals, houses, Willys jeeps, weather and time of day.
