# E2-S22 — Cruise mode · Draft

Implementation ordered directly by the stakeholder on 2026-12-24 as something to try, without separate spec, design and task approval; document not reviewed, result pending their review.

As a player with a keyboard, whose pedals are all or nothing, I want the car to keep a gentle speed that I raise or lower a little at a time, so that I can drive the trail naturally.

R1: WHEN the player presses E while driving, THE SYSTEM SHALL switch the cruise mode on at the present speed, or off. Switched on at rest, the car waits.

R2: WHILE it is on, WHEN the throttle or brake key is tapped, THE SYSTEM SHALL raise or lower the kept speed by one step: 1 km/h up to 10, 2 up to 40, 5 above. The slowest speed is 3 km/h; one step below it the car stops and holds.

R3: WHILE a pedal key is held, THE SYSTEM SHALL change the speed steadily, faster the longer it is held, and keep the speed of the car when it is let go. Holding the brake shall end in firm braking and a stop, never in reverse.

R4: THE SYSTEM SHALL keep the speed on slopes with gradual pedals. The car's own limits stay: a climb too steep slows it.

R5: WHEN the handbrake is used, the car is reset, or the car, track or chapter changes, THE SYSTEM SHALL switch it off. A pause keeps it.

R6: THE SYSTEM SHALL show the kept speed beside the speedometer, and the key in the help and in Controles.

R7: Physics stays deterministic and free of allocations per step; with the mode off the car receives the keys as before.

Phones are out of scope (suspended by the stakeholder).

## Acceptance evidence

- `tests/unit/cruise.test.ts`: steps, slopes, taps, holding, stopping, override.
- `scripts/cruise-probe.ts`: every car on the flat and on slopes of ±20 %.
- `node scripts/drive-lap.mjs <car> cruise`: the whole Paseo driven through the mode.
- `scripts/drive-check.mjs`: real keys, indicator, pause, handbrake and reset.
