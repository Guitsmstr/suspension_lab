# E2-S12 — Trocha del Cocora · spec

Status: **approved by stakeholder 2026-12-09 (single combined gate)**.

## Context and user stories

- As a Jimny driver, I want a low-speed trial where gearing, articulation, traction and clearance matter more than a fast lap.
- As a player on desktop or phone, I want to recognize the Valle de Cocora, Quindío, read the obstacles and see each tyre interact with the ground without sacrificing responsive driving.
- As a driver returning to Baja, an asphalt circuit or the Nürburgring, I want my car to behave exactly as before.

This story replaces the selectable Estadio Rallycross, not Baja Whoops. It does not rebalance the cars, fix E2-S3/E2-S9 or take on E3-S6. No new drivetrain modes, race modes on retained tracks, leaderboards, deformable terrain, flood damage or snorkel mechanics. Product baseline: [`docs/spec.md`](../../spec.md), FR-01–FR-07 and RNF-01–RNF-05; trial rules apply only here.

## A — World and terrain

R1: WHEN a player uses the track menu or track-cycle control, THE SYSTEM SHALL offer **Trocha del Cocora** in the former stadium slot, with a distinct trial label and open start-to-finish route; it SHALL not offer **Estadio Rallycross**. The retained track order and Nürburgring menu access remain unchanged.

R2: WHEN entering or leaving Cocora, THE SYSTEM SHALL switch the terrain, surface zones, obstacles, bounds, spawn, scenery and route display to the selected world as one transition. No shared-map road or prop shall answer Cocora queries. Switching car or resetting in Cocora shall use the Cocora start.

R3: THE SYSTEM SHALL make Cocora's visible driveable ground, including the ford bed, agree with its contact height: no more than 20 mm of mesh interpolation error in the marked corridor, with the same terrain and obstacles in both quality tiers. The animated water surface is not solid ground.

## B — Surfaces and physics

R4: WHEN a wheel crosses a Cocora surface boundary, THE SYSTEM SHALL use that wheel's current local grip and rolling resistance on the next physics step. Barro (mud), roca (rock), grava (gravel) and agua somera (shallow water) shall each have distinct values; an axle straddling a boundary shall see both surfaces.

R5: WHEN a wheel is wading, THE SYSTEM SHALL apply drag opposing motion and increasing with depth and speed, with zero water drag on the dry bank or when the wheel is above the water. The posted ford line shall have static water depth no greater than 0.30 m and be passable by the stock Jimny; the snorkel shall not affect grip, permitted depth or drag.

R6: WHILE rolling resistance or water drag acts, THE SYSTEM SHALL dissipate rather than add energy: at matched nonzero speed and load, the resistance shall oppose motion, and on a level unpowered coast from matched conditions a higher rolling coefficient or deeper water shall shorten coast distance. No resistance term may reverse velocity by itself in one substep.

## C — Sections, clean passage and HUD

R7: THE SYSTEM SHALL present these seven marked sections in order. Acceptance uses default car presets and the shipped trail geometry, at fixed physics steps; each positive run stays within the marked corridor and uses no resets, boosts, test steering mode or mid-section repositioning. Section fixtures may stage the car before the entry; an additional continuous run must link all seven from the normal spawn.

| # | Spanish section name | Acceptance check |
|---|---|---|
| 1 | Rampa de barro | From rest at the marked foot, the Jimny in 4L clears a sustained 40% grade (at least 8 m) within 30 s. The Tesla, at the same foot with the same full-throttle input and no run-up, does not cross the crest within 30 s; log furthest progress and stall or rollback. |
| 2 | Zanjas cruzadas | On the same line and throttle trace in 4L, the Jimny with TC on clears within 15 s and shows axle articulation and brake-LSD activity; TC off does not clear within 15 s. At the marked diagonal trap the unloaded pair must have ≤5% of the settled level per-corner tyre load each; do not fake it with a zero-grip material. |
| 3 | Jardín de rocas | With forward idle crawl armed in 4L by a short throttle input before entry, the Jimny crosses at least 6 m of uneven rock with both pedals released, within 25 s of entry. |
| 4 | Bajada de niebla | With HDC armed in 4L and pedals released, HDC engages on the 30% descent and speed stays within 3–7 km/h over the final 5 m of its constant-grade segment. |
| 5 | Curvas cerradas | The Jimny clears two consecutive opposite hairpins on a forward-only line, without leaving the corridor; the layout makes its short wheelbase and nominal 9.9 m turning circle useful. |
| 6 | Troncos y zanja | The Jimny clears at least two log steps and a ditch without grounding that requires a reset. The approach, crest and exit test the Jimny's approach, breakover and departure clearance; the logs and ditch must not be visual-only. |
| 7 | Vado del río | The Jimny enters and exits the marked stone ford (at least 4 m continuously wet on the marked line, depth ≤0.30 m), in 4L within 20 s; all four wheels encounter water. |

R8: WHEN a player crosses the current section's entry, ordered checkpoints and exit in the forward course direction while staying in its corridor, THE SYSTEM SHALL count exactly one clearance. Skipping, entering at the exit, reversing across a gate or leaving the marked corridor and rejoining at the exit shall not award clearance. Ordinary reversing inside a section to reposition is allowed.

R9: WHEN a player commands throttle ≥20% while moving below 0.35 m/s for five consecutive simulation seconds inside an armed section, THE SYSTEM SHALL flag that section as stuck once for the current traversal. Pausing, countdowns, and intentional stops with pedals released shall not trigger this penalty.

R10: WHILE Cocora is selected, THE SYSTEM SHALL show the active section and relevant driving hint, cleared/total, clean clearances, stuck events, resets and points in Spanish, with no lap clock or lap records. Award 2 points for a clean clearance, 1 for a clearance after a stuck event or abandoned traversal of that section, and subtract 1 per reset (floor 0); time never affects points. Display completion after section 7 (e.g. **Prueba completada**). A clean run is 14 points, seven clean sections and zero resets.

R11: WHEN the player resets or is automatically respawned during an unfinished trial, THE SYSTEM SHALL count one reset, restart from the beginning, and clear section progress but retain cumulative stuck/reset counts. When a finished run is restarted or the player changes car or leaves the trail, the next run starts fresh. Pause and countdown shall freeze trial progress; teleporting must not count as a gate crossing.

## D — Scenery and look

R12: WHILE Cocora is visible, THE SYSTEM SHALL show a recognizable Colombian cloud-forest trail: wet red-clay ramp, tall wax palms, layered mist, moss-covered rocks, wooden fence posts and a stony river ford. Visual review shall include a ramp-to-valley view and a ford view, with a readable corridor and marker boards at every section on both tiers.

R13: THE SYSTEM SHALL use original assets for Cocora, with reproducible procedural placement and no downloaded or commercial assets. Identical level data and seed shall reproduce placement; no decorative prop may block the marked driving line unintentionally.

## E — Effects

R14: WHEN tyres move or spin on mud, water or dry gravel/rock, THE SYSTEM SHALL show local mud spray, water splash or dust at the emitting wheels, increasing with speed and slip up to a cap. At equal speed with higher slip (and at equal slip with higher speed) emission shall increase below saturation; a stationary, non-spinning wheel shall emit nothing.

R15: WHEN a moving tyre leaves a muddy section, THE SYSTEM SHALL retain its laid tyre marks without fading for at least 60 s in the same trail visit unless the mark budget overwrites the oldest ones. WHEN driving through mud, THE SYSTEM SHALL progressively dirty the car, including lower bodywork, and retain the accumulated dirt on dry ground. A respawn cleans the car; leaving the trail clears trail marks and dirt without leaking to other worlds.

R16: WHILE the ford and cloud forest are visible, THE SYSTEM SHALL animate the water with visible flow or ripples without changing its physical depth, show cloud-forest fog on both tiers, and show visible light shafts on desktop.

## F — Mobile and performance

R17: WHEN using phone controls, THE SYSTEM SHALL select reduced visual quality automatically but preserve all seven obstacles, physics, scoring, splash/dust, marks and mud buildup. At 390 × 844 CSS px and in landscape at 844 × 390, trial HUD, minimap and collapsed panel shall not cover driving controls; the existing Jimny transfer selector and touch driving shall remain usable.

R18: WHILE Cocora runs, THE SYSTEM SHALL target 60 fps desktop and 30 fps mobile on hardware-accelerated reference runs; over the benchmark route the full rendered frame shall stay within 180 desktop / 100 mobile draw calls and trail effects shall stay within 256/96 live particles and 512/192 tyre marks (desktop/mobile). Desktop and mobile tier limits shall also hold at the wet ford with saturated effects.

R19: THE SYSTEM SHALL retain fixed 1/300 s physics, the existing frame clamp and substep cap, and zero physics-step allocations (heap Δ 0 B in three warmed 9,000-step runs, plus source scan). New trail frame and step hot paths shall create no per-frame or per-step application objects.

## G — Cross-cutting

R20: WHEN replaying retained-track inputs for Tesla, 4x4, Kwid and Jimny, THE SYSTEM SHALL reproduce baseline state checkpoints bit-exactly without re-capturing prior goldens. Baja Whoops and J18 geometry and behavior shall remain unchanged; the legacy small-world surface winners and lookup budget shall remain unchanged. Identical Cocora input replays shall produce identical vehicle and trial results regardless of render tier.

R21: THE SYSTEM SHALL pass `./scripts/validate.sh`, `pnpm check:launch` and `pnpm check:touch`, with zero unexpected console/page errors, including entering, driving and leaving Cocora. The existing deliberate failure check shall continue to surface its visible error message. Desktop and phone functional review is required before the story is done.

## Open questions

None. Geometry and surface values in the design are proposed calibration inputs; the acceptance criteria above govern tuning.
