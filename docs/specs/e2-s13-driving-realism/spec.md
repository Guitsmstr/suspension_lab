# E2-S13 · Driving realism: traction, launch and water — spec

Status: approved by the stakeholder 2026-12-22 (D51).

## Problem (measured on `1e94697`)

- **Two wheels in the air.** In 4H the brake LSD acts, but the traction control also cuts the engine to 0 %, so the Jimny stops. Full throttle from rest in the crossed ruts, 21 start points 0.5 m apart, 8 s: several points gain 2 m or less or roll back.
- **Soft launch.** Engine rpm is tied to the wheels, so every car starts at idle torque: 800–900 rpm for most of the first second.
- **Shifts on wheelspin.** The gearbox reads wheel speed as road speed. On grass the Tesla reaches 6th at 20 km/h.
- **Water.** A flat rectangle with light streaks; the car does not disturb it.

## Requirements

- **R1** WHEN one wheel of an axle spins and the other has grip, THE Jimny SHALL brake the spinning wheel without cutting the engine for it. Suzuki's Jimny page describes Brake LSD Traction Control this way: if two diagonal wheels lose grip, it brakes them and redistributes torque to the other two ([source](https://www.globalsuzuki.com/automobile/lineup/jimny/)).
- **R2** WHEN the Jimny starts from rest at any of the 21 rut points at full throttle, THE Jimny SHALL advance at least 5 m in 8 s in 4H and in 4L. At half throttle in 4L it SHALL advance at least 5 m.
- **R3** Traction control off SHALL still leave the Jimny stuck on a crossed axle (existing J10 teeth). 2H may still get stuck.
- **R4** WHEN the driver accelerates from rest, THE engine SHALL rev to its launch speed within 0.3 s and drive through a slipping clutch, in all four cars, forward and in reverse.
- **R5** At full throttle on asphalt the Kwid and the Jimny (4H) SHALL cover at least 1.5× their current distance in the first second. The 0–100 km/h bands already specified SHALL still hold.
- **R6** THE gearbox SHALL choose gears from road speed: no upshift caused by wheelspin alone, except away from the limiter when the next gear can pull.
- **R7** Traction control SHALL NOT cut the engine below what the tyres can take, in the Kwid and the Jimny. No car with traction control SHALL fail to launch on dirt or grass.
- **R8** THE ford SHALL show depth, sky reflection, light on the bed, waves and foam produced by the wheels and reflected at the banks, and round droplets with mist. THE wheels crossing it SHALL be heard.
- **R9** Baja and phones SHALL get a lighter version of the water. Alta SHALL hold 60 fps on the development Mac; Cocora draw-call limits (180 PC, 100 phone) stay.
- **R10** Water stays visual: physics SHALL be identical in Alta and Baja. Determinism and zero per-step allocations hold.
- **R11** THE rpm reading SHALL stay inside its panel with every drive warning lit.
- **R12** (stakeholder feedback, 2026-12-22) WHILE driven wheels hang in the air, THE Jimny SHALL hold them close to the speed of the wheel on the ground, like an electronic diff lock, so the grounded wheels keep pulling. At full throttle it SHALL cover at least 60 % of the distance of an ideal diff lock on 0–20 % grades. A brake lock absorbs as much torque as it passes on, so part throttle stays weaker than a mechanical lock.

## Accepted consequences

- All four cars change behaviour, so the frozen Tesla, 4x4 and Kwid parity recordings (E2-S2 R41, E2-S8 R66) are recaptured once, after the new checks pass.
- Existing checks that assume wheel-tied rpm (K8 reverse, J3 "traction control idle on asphalt launch"), a fixed launch (drift scenarios, Jimny gauntlet timing) or a strict slip limit at crawl speed (K16) are re-expressed for the new behaviour. Each change is listed in the evidence with its old and new condition; no check is deleted.

## Out of scope

A single-speed electric drivetrain for the Tesla, deep-water wading, flowing river beyond the ford, manual gear selection.
