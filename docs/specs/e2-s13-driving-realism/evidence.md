# E2-S13 — evidence (2026-12-22, `bf9dae1`)

Physics suite, unit tests (61), launch, touch and ring suites: 0 failures.

| Full throttle from rest | Before (`1e94697`) | After |
|---|---|---|
| Crossed ruts 4H, worst of 21 starts, 8 s | −1.8 m | 23.8 m |
| Crossed ruts 4L, worst of 21 starts, 8 s | 35.1 m | 27.2 m |
| Mud ramp 4H, worst of 12 starts | 0.0 m (10 s) | 28.7 m (8 s) |
| Mud ramp 4L, worst of 12 starts | 10.9 m (10 s) | 38.7 m (8 s) |
| Jimny 4H asphalt, first second | 1.24 m | 2.17 m |
| Kwid asphalt, first second | 1.01 m | 1.93 m |
| Jimny 2H on grass, 0–50 km/h | 7.7 s | 7.7 s |

- Half throttle on the steepest part of the mud ramp still does not climb, in 4H or 4L, as before. The 40 % grade needs full throttle.
- Traction control off in 4H still gets stuck in the ruts (−1.5 m), as R3 asks.
- Ford at 1440×900@2x on the development Mac: median 16.7 ms, p95 16.7 ms, in Alta and Baja. The wave step costs 0.07 ms per frame on the CPU. Cocora draw calls 99 of 180 (PC), 69 of 100 (phone).
- Physics parity over 6000 steps: Cocora `c2a069a2` and Barranquilla `eed676f3`, identical in Alta and Baja.
- Splash layer rendered offline at full level: rms 0.09, peak 0.47. Its sound has not been judged by ear.

## Checks changed

| Check | Old condition | New condition |
|---|---|---|
| Tesla/4x4, Kwid, e3-s1, retained-world replays, D9 counters | recordings of the old physics | recaptured once; two captures byte-identical |
| K8 reverse ratio | every sample above idle | samples above launch rpm (clutch locked) |
| K3, J3 aids idle at full throttle | from 0.5 s of ground contact | traction control may act for 1.5 s more; ESP never |
| Moderate slide | 2.5 s of power | 4.5 s of power |
| Large slide | 4 s of power, fixed countersteer for 3 s | starts 20° sideways at 14 m/s; countersteer until straight, then modulated |
| Jimny gauntlet inputs | full brake to a stop; 0.7 s of throttle on the twist | eases the brake at 4 km/h (a full pedal selects reverse); releases earlier so the idle governor is covered |
| Cocora review pose | at z = −58.80 | first point in the trap with the diagonal unloaded |

One pre-commit run reported a single physics failure whose name was not kept; every later run passed, including two gates. The suite has a timing check (J27) that could vary with load, but the cause was not confirmed.

Not measured: a slow PC and a real phone.

## Follow-up: electronic diff lock (R12, D52)

Two diagonal wheels always without grip, full throttle, 5 s, against ideal locked axles:

| Case | Before R12 | After | Ideal lock |
|---|---|---|---|
| 4H, flat / 10 % / 20 % | 25.7 / 14.1 / 3.2 m | 26.0 / 14.3 / 3.2 m | 31.5 / 18.9 / 4.8 m |
| 4L, flat / 10 % / 20 % | 26.2 / 20.3 / 10.6 m | 27.9 / 21.0 / 12.8 m | 34.2 / 22.0 / 5.9 m |
| Speed gap, flat, 4H / 4L | 3.6 / 3.5 km/h | 0.7 / 0.8 km/h | 0 |

The ideal lock runs without traction control, so it spins and loses ground in 4L on 20 %. At 60 % throttle in 4H on 10 % the car covers 2.5 m against 22.1 m for the ideal lock: the brake absorbs half of the axle torque. Crossed ruts from rest, worst start: 4H 29.9 m, 4L 24.7 m. Mud ramp: 28.3 m and 37.9 m. Recordings recaptured again, two captures identical; launch and touch suites 0 failures.
