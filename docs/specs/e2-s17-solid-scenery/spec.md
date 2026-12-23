# E2-S17 — Solid scenery in Cocora · spec, design and tasks

Status: **work authorised in advance by stakeholder 2026-12-23** ("build your proposal, start working from here, I expect to find you working without a block or with a playable version"). The stakeholder reviews the playable result before it reaches `main`.

## Context

In Cocora the car drives through boulders and whole forests. The stakeholder wants simple, believable collisions, not a complex system.

The engine already repels hull and axle points from vertical cylinders (`ObstacleField`), used on the small tracks. Cocora's field is empty. The few hull points would also let a thin trunk pass between them.

## Requirements

- **R1** WHEN the car meets a trunk, a palm or a fence post, THE SYSTEM SHALL stop or deflect it at every point of its outline, without passing through at any speed the car can reach.
- **R2** WHEN the car meets a boulder higher than its clearance, THE SYSTEM SHALL stop or deflect it. Stones the car can straddle or climb SHALL NOT act as walls.
- **R3** WHILE the car pushes through shrubs, THE SYSTEM SHALL slow it a little and let it pass.
- **R4** A hit SHALL sound and feel in proportion to its speed. A gentle touch SHALL NOT launch, spin or shake the car, and the car SHALL be able to reverse away.
- **R5** A weak fence post MAY give way; if it does, it SHALL fall and stop blocking.
- **R6** Solids SHALL match what is drawn, in both graphics levels: the physics SHALL NOT depend on the level.
- **R7** The marked corridor SHALL stay free. Existing recordings and every other track SHALL NOT change.
- **R8** The query SHALL allocate nothing, cost the same however many solids exist, and keep the simulation deterministic. It SHALL accept solids added and removed by area, for the long drive.

## Design

- The car outline is a box in its own frame. Each nearby solid is a vertical cylinder (radius, base, top). The closest point of the box to the axis gives depth and normal; a penalty force with damping and friction acts there. Vertical overlap decides whether it applies.
- Placement of solid pieces moves out of the drawing code into one deterministic list that both physics and visuals read. The low level draws every solid.
- Shrubs are soft circles with drag only.

## Tasks

- [x] T1 — Box against cylinder contact, with headless tests (R1, R2, R4, R8).
- [x] T2 — Shared placement, solids in Cocora, shrub drag, posts (R3, R5–R7).
- [x] T3 — Impact sound check, suites, evidence.
