# E2-S21 — Mirrors that show what is behind · Draft

Ordered directly by the stakeholder on 2026-12-24, without separate spec, design and task approval. This document was not reviewed by them; the result awaits their review. They asked for reflections in the mirrors, allowed photographs as a model for the shapes, and accepted a lower quality of the reflections to save cost.

As a driver, I want to see in the mirrors of my car what is really behind me.

## What the mirrors show (Jimny and Prado)

R1: WHILE in Conductor at the high graphics level, THE SYSTEM SHALL show in the inside mirror and in both door mirrors the world behind the car as it is at that moment, on every track.

R2: THE SYSTEM SHALL build each picture as a mirror does: what is on the left of the car stays on the left, the horizon lies where it belongs also on slopes and in bends, and the picture shifts when the driver turns or leans the head.

R3: THE SYSTEM SHALL show a wider view in the door mirrors, which are slightly convex, with a strip of the car's own flank at the inner edge. The inside mirror is flat and shows the rear window between the seats.

R4: THE SYSTEM SHALL give the three mirrors of each car the place, outline and frame that they have in photographs. Outside, both cars look as before.

## Cost

R5: THE SYSTEM SHALL draw at most one mirror picture per frame, only for mirrors that are in view, and none outside the driver's seat. The pictures leave the graphics memory with the driver.

R6: WHILE in the seat, the mirrors SHALL cost at most 1.0 ms of the typical frame and 1.2 ms at the 95th percentile, measured at 10.0 km and 12.7 km of the Paseo, Alta, 2560×1330 on the development PC.

R7: WHILE at the low graphics level, THE SYSTEM SHALL show the painted reflections of the earlier cabins, at no cost.

R8: Entering the seat and the first picture SHALL NOT wait for shaders. The console stays clean, physics is untouched, and nothing is allocated per frame (RNF-02/RNF-04). The limit of 220 draw calls holds for the main picture; the mirror picture is counted on its own.

## What is left out of the pictures

Grass, small and distant plants, spray, the ribbons of distant streams, and new shadows: the pictures use the shadow map of the last frame. Ground, trail, water and trees are drawn with fewer triangles. Plants thinner than about a pixel of the mirror are skipped.

## Acceptance evidence

Unit tests of the optics: middle, sides, law of reflection for several places of the head, flank and wider view of the convex glasses, level horizon in a leaning car. Launch check, per car: the pictures change after driving, one per frame, none at the low level or outside the seat, and their memory returns. Pictures beside photographs, and on moor, forest, slope, bend and asphalt.
