# E2-S2 — Realistic Renault Kwid (spec)

Status: draft (all clarifications resolved; awaiting stakeholder approval). Reference data and sources: `docs/specs/e2-s2-kwid-realism/research.md` (cited below as "research").

## Context and why

The Kwid today is a scaled-down generic car: it shares one global engine torque curve, a 6-speed automatic gear set, one redline, one brake torque/split, and suspension geometry copied from a much wider car. It has no ABS, traction control or ESP. Its audio and HUD assume a 900–6800 rpm engine. The stakeholder wants the Kwid to feel like the real car.

Reference vehicle (stakeholder, 2026-11-22): **Renault Kwid Outsider 1.0 SCe, Brazil/Colombia market** (B4D 3-cylinder, 999 cm³, 5-speed manual, FWD, 825 kg running weight). Scope: all four areas — (a) engine + gearbox, (b) chassis + suspension + tires, (c) brakes + driver aids, (d) visual + sound. The game keeps shifting automatically, but with a manual-gearbox-style torque interruption.

Product constraints that bound this story: RNF-01 (fixed-step determinism), RNF-02 (zero allocations in `Vehicle.step`), RNF-04 (clean console, green `pnpm test`, `pnpm check:launch`, `pnpm check:touch`), and D10 (per-car truth lives in car data, never in car-identity branches).

## User stories

- As a player choosing the Kwid, I want it to accelerate, shift, corner, brake, look and sound like a real 1.0 Kwid, so that it feels like a small, light, low-powered city car and not a shrunken sports car.
- As the stakeholder, I want each realism target to be checkable against published figures, so that "as realistic as possible" is verifiable and not subjective.
- As a player of the Tesla or the 4x4, I want my car to drive exactly as before.

## Tolerance policy

Targets come from research. OEM figures (confidence H) get a tight band; press-test figures (M) a wider band; estimates (L) the widest. Bands account for simulation simplifications (no wind, flat road, ideal grip). Sim scenarios are run on flat, dry asphalt with the standard load (driver-only mass is part of the 825 kg running weight).

## Requirements

### Area A — Engine and gearbox

R1: THE SYSTEM SHALL give the Kwid its own engine characteristics, independent of the Tesla and the 4x4 (maximum power, torque curve, idle and rev limit are per-car data).

R2: THE SYSTEM SHALL model the Kwid's peak power as 50 kW (68 cv) ±5 % at 5500 rpm ±250 rpm, and its peak torque as 92 N·m ±5 % at 4250 rpm ±250 rpm (gasoline figures, research "Engine"; gasoline is the reference fuel).

R3: THE SYSTEM SHALL shape the Kwid torque curve so that torque is nearly flat between 4000 and 5500 rpm and power at 5500 rpm does not exceed the peak-power target (consistent with research "Consistency check": about 87 N·m at 5500 rpm for 50 kW).

R4: THE SYSTEM SHALL give the Kwid an idle speed and a rev limiter, both above/below the power peak in a plausible way: idle between 750 and 1000 rpm, limiter above 5500 rpm and not above 6500 rpm (the real values are not published; research "Engine").

R5: THE SYSTEM SHALL give the Kwid exactly 5 forward gears and 1 reverse gear with ratios 3.769, 2.048, 1.290, 0.949, 0.791 and reverse 3.090, and a final drive of 4.214 (exact OEM values, research "Gearbox").

R6: THE SYSTEM SHALL keep gear selection automatic for the Kwid (no new player input), choosing the gear from speed, throttle and engine rpm, upshifting before the rev limiter under sustained full throttle, and never hunting between two gears at steady speed.

R7: WHEN the Kwid changes gear, THE SYSTEM SHALL interrupt drive torque to the wheels for a short, bounded period (manual-gearbox-style torque cut), with a target of 0.25 s (accepted band 0.15 s to 0.40 s), and restore torque smoothly afterwards without a rpm spike above the rev limiter.

R8: WHEN the player selects reverse and drives backwards, THE SYSTEM SHALL use the reverse ratio of R5 and the same torque interruption behaviour on the change of direction.

R9: THE SYSTEM SHALL give the Kwid driven-wheel, engine and drivetrain inertias that are physically plausible for a 1.0 L, 825 kg car (lighter wheels than the current values; quick rpm settle after each shift). In-gear rpm rise follows the real car's modest torque and may be slower than the current over-powered Kwid; realism takes precedence (stakeholder decision 2026-11-22; qualitative check at functional review).

R10: WHEN driven by the standard 0–100 km/h scenario (flat, dry, full throttle from standstill, automatic shifting), THE SYSTEM SHALL reach 100 km/h in 12.5 to 15.5 s for the Kwid, centred on 14.0 s (OEM gasoline 14.0 s; press 13.1–14.9 s; research "Performance").

R11: WHEN driven at full throttle on flat road to terminal speed, THE SYSTEM SHALL cap the Kwid's top speed between 145 and 160 km/h, centred on 152 km/h (research: 152 km/h gasoline), limited by drag and not by the rev limiter in the top gear, which implies a drag area (Cd·A) of roughly 0.65–0.75 m² (research "Performance", confidence L).

R12: WHEN the Kwid accelerates from 80 to 120 km/h in 5th gear on flat road, THE SYSTEM SHALL take between 20 and 32 s (press reference about 26 s; research "Performance", confidence M).

### Area B — Chassis, suspension and tires

R13: THE SYSTEM SHALL describe the Kwid's mass and geometry with the OEM figures: total mass 825 kg ±3 %, wheelbase 2423 mm ±1 %, front/rear track about 1387/1382 mm ±3 %, ground clearance 185 mm ±5 mm, and front/rear overhang 704/604 mm (research "Mass and dimensions").

R14: THE SYSTEM SHALL place the Kwid's centre of mass so that front axle load is between 58 % and 63 % of the total (research estimate, confidence L: about 60–62 %).

R15: THE SYSTEM SHALL give the Kwid wheels and tires matching 165/70 R14: loaded rolling radius 0.28 m ±0.01 m and unloaded 0.293 m ±0.005 m, replacing the current 0.31 m (research "Wheels and tires").

R16: THE SYSTEM SHALL model the Kwid's front suspension as MacPherson (lower arms, struts) and its rear suspension as a twist-beam/rigid axle with coil springs and vertical dampers, each as per-car data, with suspension attachment points consistent with the Kwid's narrow track and not copied from a wider vehicle (research "Chassis").

R17: THE SYSTEM SHALL tune the Kwid's springs, dampers and anti-roll stiffness (not published) so that body roll and pitch under braking and cornering are visibly larger than the Tesla's and in keeping with a soft, tall, light city car, with ride frequencies between 1.0 and 1.6 Hz front and between 1.1 and 1.8 Hz rear. The final tune is confirmed in stakeholder functional review.

R18: THE SYSTEM SHALL give the Kwid electric power steering with a turning circle (diameter) of 10 m ±0.5 m at full lock, measured kerb-to-kerb by the steady-state low-speed scenario (research "Chassis").

R19: THE SYSTEM SHALL tune the Kwid's tire grip (per-car data) so that its limit of adhesion is that of an economy 165-wide tire: maximum steady-state lateral acceleration between 0.70 g and 0.90 g on dry asphalt.

R20: WHEN the Kwid is driven through the existing per-car balance scenario, THE SYSTEM SHALL keep understeer as its limit behaviour (the existing assertion for all cars remains satisfied for the Kwid).

### Area C — Brakes and driver aids

R21: THE SYSTEM SHALL give the Kwid its own brake system data (front brake torque, rear brake torque, front/rear bias), independent of the other cars, representing ventilated front discs and rear drums, with a front bias greater than 60 % (research "Chassis").

R22: WHEN the Kwid brakes from 100 km/h to standstill at full brake, in a straight line, on flat dry asphalt with ABS active, THE SYSTEM SHALL stop in 38 to 45 m (press: 41.5 m, research "Performance").

R23: THE SYSTEM SHALL provide an ABS for the Kwid that, WHEN the player brakes hard on a low-grip or dry surface, prevents sustained wheel lock-up on every wheel (slip ratio held below a lock threshold for the whole stop, except below 5 km/h) and keeps the car steerable.

R24: THE SYSTEM SHALL provide a traction control (TCS) for the Kwid that, WHEN a driven wheel slips beyond a threshold under power, reduces drive torque or applies brake to that wheel until grip is recovered, with no more than 15 % excess wheel speed over vehicle speed sustained over 0.5 s on dry asphalt at full throttle from standstill.

R25: THE SYSTEM SHALL provide an ESP/ESC for the Kwid that, WHEN yaw rate or sideslip angle diverges from the driver's steering intent beyond a threshold, applies individual-wheel braking and/or engine torque reduction to restore the intended path, and SHALL NOT intervene during normal driving (no activation in the standard acceleration, braking and gentle-corner scenarios).

R26: WHEN the Kwid is stopped on a slope steeper than 5 % and the brake pedal is released while the car is in drive/reverse intent, THE SYSTEM SHALL hold the car stationary for up to 2 s to allow throttle application (hill-start assist, standard on the real car).

R27: THE SYSTEM SHALL give ABS, TCS and ESP a default state of ON for the Kwid, as on the real car, AND SHALL let the player toggle ABS, TCS and ESP individually from the existing tuning panel, with Spanish labels (for example "ABS", "Control de tracción", "ESP").

R28: WHILE an aid is actively intervening, THE SYSTEM SHALL show a discreet indicator in the HUD ("ABS", "TC" or "ESP"), AND SHALL show no indicator otherwise; on phone the indicator SHALL NOT cover the driving controls (RNF-05).

R29: THE SYSTEM SHALL NOT add ABS, TCS, ESP or hill-start assist to the Tesla or the 4x4 (aids are a Kwid-only capability driven by per-car data).

### Area D — Visual and sound

R30: THE SYSTEM SHALL present a Kwid body model whose proportions match the OEM dimensions (length 3731 mm, width 1579 mm, height 1481 mm, wheelbase 2423 mm, overhangs 704/604 mm, each ±3 %) and whose wheel/tire size matches 165/70 R14 (research "Mass and dimensions").

R31: THE SYSTEM SHALL present the Kwid as an Outsider-trim model rebuilt with: OEM proportions (R30), 165/70 R14 wheels with two-tone "Flex Wheel" covers, black cladding/protections, roof bars with Citron-style accents, and front and rear skis, AND SHALL NOT display badges, logos or brand text (no trademark reproduction).

R32: THE SYSTEM SHALL render the Kwid in one fixed body colour, "Vermelho Fogo" (fire red) from the Renault Brazil catalogue palette, with no colour selector.

R33: THE SYSTEM SHALL keep the Kwid's suspension animation (wheel travel, body roll and pitch) consistent with the physics-model suspension values and ride geometry of R16–R17 (visual wheels stay on the ground and inside the wheel arches across the full travel range).

R34: THE SYSTEM SHALL keep the existing camera behaviours for the Kwid and the other cars; interior, hood and dashboard cameras are out of scope.

R35: THE SYSTEM SHALL allow the existing Kwid asset to be replaced or regenerated (Kwid only), with licence-clean content, within the current payload budget and preserving the loading and shell-retention behaviour of D12.

R36: THE SYSTEM SHALL produce a Kwid engine sound with a 3-cylinder character: dominant firing order at 1.5 times crank speed (75 Hz at 3000 rpm), an uneven raspy tone, and an idle with perceptible rocking (research "Sound").

R37: THE SYSTEM SHALL map the Kwid's engine sound to the Kwid's own rpm range (idle to limiter of R4), by mixing the existing Kwid loop with a synthesized (Web Audio) firing-order layer at 1.5 times crank frequency, with a clearly audible cut at gear changes (R7), using no new recordings, AND SHALL NOT use the other cars' 900–6800 rpm mapping.

R38: THE SYSTEM SHALL scale the HUD tachometer (rpm bar) to the active car's own rev range (Kwid: idle to its limiter), with the scale and redline marker read from per-car data.

R39: THE SYSTEM SHALL show the current gear number (1–5 or R) in the HUD for the Kwid, with "R" for reverse (the simulation has no neutral state).

### Cross-cutting

R40: THE SYSTEM SHALL keep all Kwid-specific values (engine, gearbox, mass, geometry, tire, brakes, aids, sound range, rev scale, visual flags) as car data, with no branching on car identity in shared code (D10).

R41: THE SYSTEM SHALL correct the shared wheel-centre velocity defect (the body rotation term ω×r was added twice, roughly doubling turning slip for every car; found in T7, stakeholder decision 2026-11-22: fix for all cars in this story). After the fix, the Tesla and the 4x4 SHALL keep their character: every pre-existing behavioural smoke scenario (acceleration, braking, cornering, per-car understeer balance, counter-steer spin recovery, rest, landing, etc.) SHALL pass for them, with their presets retuned only where needed. Their audio, HUD rev scale and gear display SHALL stay unchanged. The pre-story parity fixtures (T1 hashes, E3-S1 D8 golden) SHALL be re-captured once on the corrected physics, with provenance noted, and SHALL hold bit-exactly for the rest of the story. The Tesla and the 4x4 are included in the stakeholder functional review.

R42: THE SYSTEM SHALL keep the simulation deterministic: identical inputs produce identical Kwid trajectories (RNF-01), including through gear shifts and aid interventions.

R43: THE SYSTEM SHALL perform zero heap allocations inside `Vehicle.step` for every car, including with ABS, TCS, ESP, hill-start assist and gear-shift logic active (RNF-02).

R44: THE SYSTEM SHALL produce zero console and page errors in the launch suite, and `pnpm test`, `pnpm check:launch`, `pnpm check:touch` and `./scripts/validate.sh` SHALL be green when the story converges (RNF-04).

R45: THE SYSTEM SHALL run at a sustained 60 fps target on typical hardware with the new Kwid model and audio, and SHALL NOT enlarge the payload beyond the current build budget (D12 payload exclusion rules still apply).

R46: THE SYSTEM SHALL make the Kwid's tunable parameters available through the existing parameters panel only where they already are for other cars, and any new tunable SHALL be declared in the single parameter source.

R47: THE SYSTEM SHALL apply the verification bands of R10–R12, R18, R19 and R22 at the Kwid's default preset parameters only.

## Acceptance and verification

| Requirement(s) | Verification |
|---|---|
| R1–R8, R10–R12 | Headless smoke scenarios: 0–100 km/h, top speed, 80–120 in 5th, gear ratio read-back, shift torque-gap measurement, reverse. |
| R9, R17 | Smoke scenario (rpm response time, ride-frequency read-back) plus stakeholder functional review. |
| R13–R16, R18–R20 | Headless: parameter read-back against the OEM table, turning-circle scenario, steady-state skidpad (lateral g), existing balance scenario. |
| R21–R27, R29 | Headless: 100–0 km/h stop, lock-up check on a hard stop, throttle traction scenario, sudden-steer ESP scenario, slope-hold scenario; with aids off vs on (R27 debug flag). |
| R28, R30–R39 | Stakeholder functional review (visual, sound, HUD), plus `pnpm check:launch` / `pnpm check:touch` for HUD layout and clean console. |
| R40–R41 | Headless non-regression: Tesla/4x4 results bit- or tolerance-identical to pre-story baseline; code review for identity branching. |
| R42–R46 | Existing determinism, heap-delta and launch suites. |

Driving-affecting story: done requires a stakeholder functional review of the Kwid on `pnpm dev` (and phone via LAN), per `docs/specs/README.md`.

## Out of scope

- Ethanol-fuel variant behaviour and fuel selection.
- ABS/TC/ESP on the Tesla or 4x4.
- Interior, hood or dashboard cameras.
- Start & Stop, TPMS, other trims (Zen, Intense, Climber), the electric Kwid E-Tech.
- Weather, wind, altitude effects on power (Colombia).
- Manual gear input by the player.

## Resolved decisions (2026-11-22)

- Fuel: gasoline (68 cv, 92 N·m); R10/R11 centred on 14.0 s and 152 km/h.
- Aids: ABS, TCS and ESP individually toggleable from the tuning panel (default ON); HUD indicator only while intervening; hill-start assist in scope (2 s hold); no aids on Tesla/4x4.
- Visual: rebuilt Outsider model, no badges or brand text, fixed "Vermelho Fogo" colour, asset replacement approved, no interior/hood camera.
- Sound: synthesized 1.5x firing-order layer plus the existing loop, no new recordings.
- Shift torque cut target 0.25 s; ride-frequency bands adopted; turning circle is kerb-to-kerb; bands apply at default Kwid parameters; HUD gear shows 1–5 and R (no neutral).
