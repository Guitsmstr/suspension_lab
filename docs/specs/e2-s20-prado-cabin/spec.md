# E2-S20 — Prado driver's view and looking around · Draft

Ordered directly by the stakeholder on 2026-12-23, without separate spec, design and task approval. This document was not reviewed by them; the result awaits their review.

As a driver, I want the real Prado's cabin around me, and to turn my head with the mouse to enjoy the landscape through every window.

## Looking around (Jimny and Prado)

R1: WHILE in Conductor, WHEN the player drags with a mouse button held, THE SYSTEM SHALL turn the driver's head and never leave the seat. Right looks right and up looks up, within 150° to each side, 35° up and 50° down, with a soft stop. Cars without a cabin keep dragging into the free camera.

R2: WHEN looking beyond about 65° to a side, THE SYSTEM SHALL lean the eye towards that window and past its pillar without entering glass, pillar or headrest.

R3: WHILE the car stands still or a mouse button is held, THE SYSTEM SHALL keep the view where it was left. WHEN it drives above 8 km/h and the mouse was let go 2 s ago, THE SYSTEM SHALL turn gently back to the road. A double click, a camera change, a reset and a chapter jump look ahead again at once.

R4: WHILE in Conductor, THE SYSTEM SHALL zoom from 60° to 35° with the mouse wheel, and restore the lens on leaving. Nothing of this is saved.

R5: THE SYSTEM SHALL show a finished interior in every direction: seats, side walls, pillars, floor, whole roof lining and tailgate, without holes or body paint, and the landscape clearly through every window. Linings and plastics keep their own grey in every landscape, and the horizon stays level with the car whatever way one looks.

R6: THE SYSTEM SHALL name the control in Spanish («Ratón: mirar alrededor») only while it applies.

## The Prado's cabin

R7: WHEN selecting the Prado, THE SYSTEM SHALL offer Conductor in place of Capó in every menu, and load the cabin only with this car.

R8: THE SYSTEM SHALL present the interior of the Land Cruiser Prado 250 in the Panama TX-H trim, recognizable beside a photograph, with the bonnet and its raised edges in view and the outside look unchanged.

R9: WHILE driving, THE SYSTEM SHALL show only true values: wheel turn, speed, engine speed, gear, drive mode in the car's own words (4H, 4H BLOQ, 4L) and the selector's position.

R10: THE SYSTEM SHALL keep both cabins original, reproducible from a script and within 1.2 MB (Prado) and 900 KB (Jimny). Reference photographs shall not ship.

R11: ON every track in Alta and Baja, THE SYSTEM SHALL keep a clean console, deterministic physics and no allocations per frame (RNF-02/RNF-04).

## Trim shown

Panama, TX-H 2.8 diesel automatic, from the importer's catalogue: 12.3-inch centre screen, 7-inch instrument display, two-zone climate, leather seats, sunroof, electric front seats, no multi-terrain monitor and no wireless charger. The catalogue shows the dashboard of a higher trim, so the 7-inch display and the console follow the Australian GXL, which shares engine, gearbox and both screens. The brown leather of seats, console lid and door armrests is the stakeholder's choice, after Toyota's press photograph; it is not confirmed for the TX-H. Not confirmed for the TX-H: the exact keys of the console, silver or black bezels on the wheel, seat perforation, headliner colour and third row. The mode names are the game's (4H, 4H BLOQ, 4L); the car's keys read H4 and L4.

What the game cannot know is not invented: there is no P nor N, so the selector rests in D or R. The game burns no fuel and starts with a warm engine, so both side gauges stand still. The centre screen shows a still home page with generic icons.

## Acceptance evidence

Unit tests for the limits and the return of the view and for the names in the menus. Launch check: in each car, drag, zoom, double click and leave the seat; steer and accelerate and see wheel and instruments follow. Pictures in six directions on the moor and in the forest, and the Prado beside photographs from the same viewpoint.
