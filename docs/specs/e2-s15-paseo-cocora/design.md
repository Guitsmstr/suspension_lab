# E2-S15 — design

A new world beside the ring and the Cocora trial, in `src/world/drive/`. It reuses the Cocora materials, water, air, foliage, grass, effects and sound.

## Layers

1. **Land** (`land.ts`): `landHeight(x, z)`, biome shares, streams. Pure functions of position for a region of a few kilometres: valley floors, pasture spurs, cloud forest, ridge, páramo.
2. **Route** (`route`): centreline baked by a script from authored control points: stations every metre or so with position, elevation, width and heading; constant-time projection through a grid. Elevation follows the land with cut and fill, within grade limits per chapter.
3. **Features** (`features.ts`): an authored list `{ kind, start, length, seed, … }` along the distance. Each kind is a pure relief and surface function in trail coordinates.
4. **Terrain** (`terrain.ts`): the one height used by physics and meshes: land, blended into route plus features. Same sampler interface as `CocoraTerrain`.
5. **Scenery** (`cells.ts`, `woods.ts`): deterministic plants and rocks per cell of the world. Physics (E2-S17 solids) and visuals read the same cells. Landmarks (`landmarks.ts`) are placed by hand.
6. **Streaming** (`jobs.ts`, `jobPool.ts`, `*View.ts`, `windows.ts`): ground tiles by distance, fine detail along the trail near the car, scenery cells, and windows for shade, grass, mist and light that follow the car. Workers build the pieces, uploads are bounded per frame, and buffers are pooled.
7. **Drive rules** (`driveProgress.ts`): chapter, distance, safe respawn point. No scoring.

## Decisions

- One height function, no level-dependent height, as in the rest of the project.
- Precise ruts and rocks need fine triangles only near the car; the far field is coarse and must not show cracks.
- The route is baked and checked in, so every machine drives the same trail.
- The drive has its own track id. The trial's tests and recordings stay valid.
- Recorded as D62 (baked land), D63 (streaming), D64 (cells and landmarks) and D65 (steady plants).
