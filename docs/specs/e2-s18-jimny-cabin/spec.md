# E2-S18 — Jimny driver's view · Draft

Implementation ordered directly by the stakeholder on 2026-12-23, without separate spec, design and task approval; result pending their review

As a Jimny driver, I want to judge trail obstacles over the bonnet from the left seat and read the controls without leaving the cabin.

R1: WHEN selecting the Jimny, THE SYSTEM SHALL replace Capó with Conductor in the pause menu, phone menu and C cycle, retaining the saved camera slot and keyboard and mouse controls. Other cars shall retain Capó and existing behavior.

R2: WHILE in Conductor, THE SYSTEM SHALL show the road, bonnet edge, front wings, dashboard top and wheel at a natural seated field of view without cabin clipping, distant depth flicker or visible placeholder geometry.

R3: THE SYSTEM SHALL present a recognizable JB74 interior with an upright screw-detailed dashboard, square twin-dial cluster with centre display, passenger grab handle, centre screen, three climate knobs, round vents, three-spoke wheel, both levers, A pillars, headlining, visors, mirror, door cards, window lines, front seats, thin windscreen surround and wipers. Dark grey plastics shall have realistic highlights and softened edges. The exterior shall remain unchanged without protrusions.

R4: WHILE driving, THE SYSTEM SHALL reflect actual steering, speed, engine speed, gear and transfer state in the wheel, needles, levers and 2H/4H/4L indicator.

R5: WHILE moving, THE SYSTEM SHALL gently damp body pitch and roll at the driver's eye without excessive oscillation on rough trails. At rest the view shall settle and remain stable.

R6: WHEN leaving Conductor, THE SYSTEM SHALL restore normal camera clipping distances. Cabin resources shall load only for the Jimny and be released when no longer needed.

R7: THE SYSTEM SHALL use an original reproducible cabin asset of at most 700 KB (900 KB since E2-S20, which finishes the rear) with documented provenance. Reference photos shall not ship.

R8: ON every track in Alta and Baja, THE SYSTEM SHALL maintain a clean console, deterministic physics and allocation-free per-frame cabin animation (RNF-02/RNF-04).

## Acceptance evidence

Verify labels and saved settings with unit tests. In a browser, enter Conductor, steer and accelerate, verify wheel and needle movement, then verify camera planes on exit. Compare straight-ahead and full-lock captures on Cocora in both presets against cabin photographs. Run the repository gate and launch suite.
