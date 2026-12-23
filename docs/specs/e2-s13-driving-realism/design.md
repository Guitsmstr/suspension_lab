# E2-S13 — design (validated in a throwaway prototype)

- **Launch clutch** (`EngineSpec.launch {rpm, rise}`, `Drivetrain`): below `idle + (rpm − idle)·throttle` the engine holds that speed (9000 rpm/s rise) and its reflected inertia is off; it locks when the wheels catch up. Low range uses 35 % of the span. The idle governor is untouched.
- **Gear choice:** predicted rpm uses `min(wheel rpm, 1.1 × road rpm)`; near the limiter, an upshift is allowed once the next gear reaches launch rpm at road speed.
- **Traction control** (`DriverAids`): engine cut only when both wheels of an axle spin, never below a share of the estimated tyre grip, and with memory of the torque that broke traction. The brake LSD gains a build-up term. Its proportional gain is bounded by wheel inertia: without the engine coupled, the old gain oscillated and pinned the Kwid in 1st.
- **Low range:** the engine cut is now allowed in 4L (`tcsTorqueCutInLow`), superseding E2-S8 R41 on that point. The clutch gives enough torque to spin all four wheels on the mud ramp, and the cut stops at the tyre grip.
- **Water** (`FordWater`): 49×93 wave grid (25×47 in Baja) stepped at 60 Hz from wheel samples, standard material with sky environment, depth absorption, caustics and foam. One draw call. It sleeps when calm.
- **Sound:** filtered-noise splash layer in `gameAudio`, driven by wheel immersion and speed.

| Prototype, full throttle | Before | After |
|---|---|---|
| Ruts 4H, worst of 21 starts (8 s) | −1.8 m | 23.7 m |
| Jimny 4H asphalt, first second | 1.24 m | 2.17 m |
| Kwid asphalt, first second | 1.01 m | 1.93 m |
| Jimny 4H 0–100 km/h | 13.1 s | 12.4 s |
| Tesla 0–100 km/h asphalt (no traction control) | 4.9 s | about 5.0 s |

Follow-up (R12): the brake-LSD build-up became a tracking controller, see D52.

The gap seen in the prototype (Jimny 2H on grass, 8.1 s vs 7.7 s to 50 km/h) closed in T2 at 7.7 s. The crawl-speed wheelspin allowance was dropped: the sweep showed it made launches slower.
