# E2-S14 — design

Status: **approved by stakeholder 2026-12-22 (single combined gate)**. A working prototype in a scratch copy backs every point; see `mockup/before-after.jpg` (left: current game, right: prototype).

## Pieces (`src/world/cocora/`)

| Piece | Approach |
|---|---|
| `route.ts` | `hillsHeight` becomes the valley: value noise, spurs, ridged mountains, a blend that brings the land up to the trail, and the stream bed. `corridorHeight` is untouched. Pure, deterministic, no allocation. |
| `groundMesh.ts`, `groundMaterial.ts` | Vertex weights (clay, stones, pebbles, rock, wetness, forest, bark) replace vertex colours. One `MeshStandardMaterial` shader blends five CC0 layers with explicit gradients, skips absent layers, mixes two scales, and draws cattle steps and cut banks from slope. |
| `valley.ts` | One graded mesh from the driving area to 3.6 km, same height function and same edge spacing, so no seam. |
| `grass.ts` | One instanced tuft grid that wraps around the car. The GPU derives each tuft from its world cell and reads height and density from a texture. Cost is fixed for any track length. |
| `scenery.ts` | Palms in near and far detail, leaf-card trees, fences with wire, instanced scanned rocks and ferns. |
| `sky.ts` | Cocora dome with broken overcast and up to 90 drifting cloud banks. Replaces the two sun shafts. |
| `fordWater.ts` | A static ribbon with the same water material carries the stream on both sides. |
| `scripts/cocora_textures.py`, `scripts/cocora_models.py` | Reproducible bake: original frond, leaf and cloud textures; decimated Poly Haven rocks and ferns. |

Sources: Poly Haven (CC0), credited in `public/assets/cocora/LICENSE.md`. Reference photographs from Wikimedia Commons were only looked at; none is shipped.

## Performance (RNF-02)

Final figures are in `evidence.md`; Alta caps pixel density at 1.5 (D53). Prototype on the development PC, 1440 × 900 at 1×: median and p95 about 16.7 ms in Alta and Baja while driving; at most 131 draw calls in Alta and 90 in Baja; assets 4.4 MB. The display caps at 60 Hz, so spare headroom is unknown. Not measured: a slower PC, a phone, 2× pixel density. T6 measures GPU time and density 2×, and reduces blades first if needed. Only two uniforms are written per frame.

## Correctness (RNF-04)

Prototype against the physics suite: all driving, recording and mesh-agreement checks pass (20 mm limit). The scenery check fails because it expects exactly six batches; T3 updates it and extends the clearance probe to the new trees. The memory checks also failed because this run lacked `--expose-gc`; they run in full at every task.

## Reuse in the long drive (E2-S15)

Hills, soil, grass, forest and palms depend only on world position, so they do not repeat. What E2-S15 must add: streaming of ground tiles and height windows (as the Nordschleife does), a route many kilometres long, and obstacle recipes (crossed ruts, stony climb, ford, mud, logs) with varied size and order.

## Alternatives rejected

- Downloaded whole scenes or tree models: 0.3–17 million polygons each, unusable in real time.
- Repeating one hand-made valley tile: the repeat is visible within minutes.
- Photographic backdrop: breaks as soon as the car moves through the valley.
