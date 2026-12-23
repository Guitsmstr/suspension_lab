# E2-S17 — Solid scenery in Cocora · evidence

Date: 2026-12-23. Status: implemented, pending stakeholder review. No independent validation run.

## Gate and suites

- `./scripts/validate.sh`: all checks pass (unit, physics, zero-allocation scan, build).
- Production build on the GPU (`CHECK_GPU=1`): `launch-check.mjs`, `touch-check.mjs`, `ring-check.mjs` pass.
- One browser check changed: the low level in Cocora now allows up to 2000 scenery instances (was 1400), because it draws every prop the car can hit (R6). It draws 1605.
- Retained-world parity and the Cocora trial are unchanged. The high level's instance matrices and colours are identical to the previous build.

## What is solid

606 rigid cylinders (trunks, palms, boulders, reachable billboard trees), 290 shrubs, 50 fence posts. The nearest one is 1.07 m outside the marked corridor.

## Headless measurements (flat ground, `scripts/solid-scenery.ts`)

| Scenario | Deepest overlap | Result |
|---|---|---|
| Thick trunk, 4 cars, 5 to 80 km/h | 0.02 to 0.13 m | stops; yaw rate under 0.11 rad/s; rise under 3 mm |
| Off-centre, 20 / 80 km/h (Jimny) | 0.06 / 0.13 m | deflects; yaw rate 2.1 / 4.5 rad/s |
| Thin trunk between former hull points | 0.12 m | stopped |
| Boulder, 20 km/h | 0.09 m | stopped |
| Stone under the clearance, 4 cars | none | straddled |
| Crawl touch, then reverse | 0.01 m | at rest, reverses away |
| Throttle against a trunk | 0.05 m | at rest, no jitter |
| Wedge of two trunks | 0.07 m | at rest |
| Shrub, coasting from 6 m/s | — | 2.9 m/s after it against 3.8 m/s without |
| Post at 40 km/h | — | breaks, stands again on reset; a gentle lean does not break it |
| Same hit twice | — | identical state |

Hit reported to the audio at 5 / 20 / 40 / 80 km/h: 1.1 / 5.3 / 11.0 / 22.1 m/s closing speed (light, heavy, heavy to extreme, extreme). Heard sound was not checked by ear.

## Step cost

Jimny driving in the densest forest (47 rigid and soft solids within 8 m), node, median of 9 runs: 6.40 µs per step without solids, 6.75 µs with them (+0.35 µs; the frame budget of 5 steps grows by under 2 µs).

## Screenshots

Car stopped against a palm, a boulder and at a forest edge, and after running through a fence, in both graphics levels: contact matches the drawing and the broken posts lie with their wire down. The images are session files and are not committed.

## Limits

- The trail's section signs are not solid.
- A grove billboard is one trunk and a circle of foliage; its other painted trunks can be driven through.
- Boulders are upright cylinders: the car can stop a few centimetres from a sloped face or slightly inside it.
- Car outlines are boxes from real dimensions; rounded corners and mirrors are not modelled.
- Stones between the underside and about 7 cm above it lift the car without moving the wheels over them.
