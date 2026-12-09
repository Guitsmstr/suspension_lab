# JB74 body detail — implementation evidence

Blender body mesh read-back, measured at the settled ground plane (mm):

| Dimension | Before | After | JB74 |
|---|---:|---:|---:|
| Length without spare | 3493.5 | 3480 | 3480 |
| Length with spare | 3654 | 3645 | 3645 |
| Width over flares | 1645 | 1645 | 1645 |
| Mirror span | 1850 | 1850 | — |
| Height | 1720 | 1720 | 1720 |
| Wheelbase | 2250 | 2250 | 2250 |
| Front / rear overhang without spare | 606 / 637.5 | 600 / 630 | — |
| Front / rear track | 1400 / 1400 | 1400 / 1400 | 1395 / 1405 |

The track is measured between the wheel build's hub stations; the game uses a single 1400 mm track. Neither axle nor the physics contacts moved. Each outer extremity moved less than 10 mm. Bumper-limited departure including the spare: 49.07° → 49.35°.

In the previous `polish` side view the sill obscured the door bottom. The first cut moved it above the rocker; the straight rear view confirmed the hinge side and continuous aperture, but the handle still read as a flat bar and the quarter glass trim masked the B-pillar seam. The refinement split the pillar trim, gave the handle two feet and a finger space, defined the bonnet-to-wing channel and shortened the projecting spare bracket.

Previews: `/private/tmp/claude-501/s/710838018600/scratchpad/jimny/doors/`, `first_{side,rear}.png` and `jimny_{front34,rear34,side,rear,door}.png`. Headless GLB export: body 438124 bytes, wheels 322148 bytes (byte-identical), total 760272 bytes. `pnpm check:launch` passed with a clean console.
