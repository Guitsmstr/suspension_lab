# E2-S8 — Suzuki Jimny, 4th car (spec)

Status: **approved** (stakeholder, 2026-12-08; all clarifications resolved, see "Resolved decisions" at the end; ADR D21). Reference data, sources and the in-tree model gap analysis: `docs/specs/e2-s8-suzuki-jimny/research.md` (cited below as "research"). The E2-S2 Kwid story (`docs/specs/e2-s2-kwid-realism/`) is the precedent this spec mirrors.

## Context and why

The garage has a generic rally-raid "Todoterreno 4x4", but no real small off-roader. The stakeholder (2026-12-08) wants a **fourth car that is as close as possible to a Suzuki Jimny JB74**: 4th generation (2018+), 3-door, 1.5 K15B, 5-speed manual, ALLGRIP PRO part-time 4WD with low range, ladder frame and rigid axles front and rear. It should look, drive, crawl and sound like the real car.

Stakeholder decisions already taken (2026-12-08):

- The Jimny is added to the roster as the 4th car. The existing `sport` (Tesla), `offroad` ("Todoterreno 4x4") and `kwid` stay **bit-exact**, and their parity fixtures are not re-captured.
- Scope covers visual, physics, sound and HUD: the K15B torque curve; 5-speed manual ratios with automatic shifting by the game (Kwid precedent); part-time 4WD with low range; rigid axles with coil springs; A/T tyres 195/80 R15; the real mass, dimensions, track, ground clearance, off-road angles, turning circle and drag; and the real car's driver aids (ABS, ESP, traction control / brake LSD, hill hold, hill descent control).
- The 3D model must be original (no ripped commercial assets) and clearly read as a Jimny. This spec states the look criteria and does not prescribe a tool.
- The engine sound must be distinct from the Kwid's (inline 4, 1.5 L, naturally aspirated).

**Key finding (research, "Model gap analysis"):** the current suspension model **does not support rigid axles**. Every corner is an independent 1-DOF unsprung mass, coupled left-to-right only by the anti-roll-bar force. Camber follows each corner's own travel. Travel limits are global (170 mm total). Chassis contacts are body-fixed. The axle differential is a shared limited-slip, and there is no transfer case, low range, idle governor or hill descent control. This spec therefore requires each of these as a **new, opt-in, per-car capability** that leaves every car which does not declare it on today's code path, bit-exactly.

Product constraints: RNF-01 (fixed-step 1/300 s determinism), RNF-02 (zero allocations in `Vehicle.step`, 60 fps), RNF-03 (analytic terrain is the single height source), RNF-04 (clean console; `pnpm test`, `pnpm check:launch`, `pnpm check:touch` and `./scripts/validate.sh` green), RNF-05 (phone fit), D2 (single parameter source), D6/D8 (hot-path allocation discipline), D10 (per-car truth in car data, no identity branching), D12 (lazy per-car assets, payload rules).

## User stories

- As a player choosing the Jimny, I want it to feel like a real Jimny: slow and roll-prone on asphalt, a short-geared 1.5 that needs revs, and unstoppable off-road once I engage 4H or 4L. Its axles should articulate over rocks and ruts, and it should crawl in low range. The look and sound should be unmistakably a Jimny, not the Kwid.
- As a desktop and phone player, I want to switch between 2H, 4H and 4L, see which mode is engaged and be told when a change is not allowed, just as with the real transfer lever.
- As the stakeholder, I want every realism target checkable against published figures, with uncertain figures labelled as such.
- As a player of the Tesla, the 4x4 or the Kwid, I want my car to drive, sound and look exactly as before.

## Tolerance policy

As in E2-S2: OEM figures (research confidence **H**) get tight bands, press and test figures (**M**) wider bands, and estimates (**L**) the widest. Bands allow for simulation simplifications (no wind, ideal surfaces). Unless stated otherwise, scenarios run on flat, dry asphalt at the Jimny's default preset (R71), in 2H, with all default aids. Off-road scenarios use test-only analytic terrains (slopes, ramps, twist courses) defined in the headless suite. They are not game tracks, so RNF-03 is unaffected.

## Requirements

### Area A — Engine and gearbox

R1: THE SYSTEM SHALL give the Jimny its own engine characteristics (peak power, full-load torque curve, idle and rev limit) as per-car data, independent of the other three cars.

R2: THE SYSTEM SHALL model the Jimny's peak power as 75 kW ±5 % at 6,000 ±250 rpm, and its peak torque as 130 N·m ±5 % at 4,000 ±250 rpm (export K15B figures; research "Engine", H).

R3: THE SYSTEM SHALL shape the Jimny torque curve so that torque at 6,000 rpm is consistent with the power peak (about 119 N·m, 88–96 % of peak torque), power never exceeds 78.75 kW at any rpm, and torque at 2,000 rpm is 75–90 % of peak (long-stroke NA mid-range; research, L).

R4: THE SYSTEM SHALL give the Jimny an idle speed between 700 and 900 rpm and a rev limiter above 6,000 rpm and at most 6,600 rpm (not published; research, L).

R5: THE SYSTEM SHALL give the Jimny exactly 5 forward gears and 1 reverse gear with ratios 4.425, 2.304, 1.674, 1.190, 1.000 and reverse 5.151, and a final drive of 4.090 (research "Gearbox", H at 2 decimals, M at 3).

R6: THE SYSTEM SHALL keep gear selection automatic for the Jimny in every transfer range (2H, 4H, 4L), with no new gear input. It SHALL choose the gear from speed, throttle and rpm, upshift before the limiter under sustained full throttle, and never hunt between two gears at steady speed or on a steady grade (Kwid R6 behaviour).

R7: WHEN the Jimny changes gear, THE SYSTEM SHALL interrupt drive torque in the manual-gearbox style of Kwid R7 (target 0.25 s, accepted 0.15–0.40 s) and restore it without an rpm spike above the limiter.

R8: WHEN the player selects reverse, THE SYSTEM SHALL drive the Jimny through the reverse ratio multiplied by the active transfer ratio (R13), with the R7 torque interruption on the change of direction.

R9: THE SYSTEM SHALL give the Jimny physically plausible engine, driveline and wheel inertias for a 1.5 L engine and 195/80 R15 wheels (heavier wheels than the Kwid's), with a quick rpm settle after each shift.

R10: WHEN driven by the standard 0–100 km/h scenario in 2H (flat, dry, full throttle from rest, automatic shifting), THE SYSTEM SHALL bring the Jimny to 100 km/h in 11.5–14.0 s, centred on 12.8 s (measured 12.77 s and 12.8 s; research "Performance", M).

R11: WHEN driven at full throttle on flat road to terminal speed, THE SYSTEM SHALL cap the Jimny's top speed between 138 and 150 km/h, centred on 145 km/h (research, M). Top speed SHALL be reached in 5th gear and be limited by drag, not by the rev limiter (implied Cd·A ≈ 1.15–1.30 m², research L). A higher drag area used only as a calibration stand-in for the non-dissipative rolling resistance (ADR D20 precedent) is acceptable if it is recorded in an ADR.

### Area B — Part-time 4WD, transfer case and low range

R12: THE SYSTEM SHALL give the Jimny three transfer modes, as per-car data:
- **2H**: rear-wheel drive only; the front axle rolls free.
- **4H**: front and rear driven through a 1.000 transfer ratio.
- **4L**: front and rear driven through the 2.002 low-range ratio.

R13: WHILE in 4H or 4L, THE SYSTEM SHALL couple the front and rear axles with **no centre differential**. The mean front-axle and mean rear-axle wheel speeds SHALL stay kinematically tied (within 1 % whenever both axles have tyre contact and speed > 1 m/s), and drive torque SHALL flow to whichever axle has grip rather than being split by a fixed share.

R14: WHILE in 4H or 4L on a high-grip surface, THE SYSTEM SHALL exhibit driveline wind-up as an emergent consequence of R13: at 2 m/s and full steering lock on dry asphalt, the drive torque needed to hold speed SHALL be at least 10 % higher in 4H than in 2H (research: the owner's manual warns against 4H/4L on dry pavement).

R15: WHEN the player requests a change between 2H and 4H, THE SYSTEM SHALL perform it whether the car is stopped or moving below 100 km/h. AT or above 100 km/h it SHALL refuse the change and show the Spanish notice "Reduce a menos de 100 km/h para cambiar la tracción" (research, M).

R16: WHEN the player requests a change into or out of 4L, THE SYSTEM SHALL perform it only while the car is stopped (speed below 1 km/h); the game operates the clutch, so no clutch or neutral input is needed. Otherwise it SHALL refuse the change and show the Spanish notice "Detén el vehículo para engranar o soltar la reductora (4L)" (research, M).

R17: THE SYSTEM SHALL let the player select the transfer mode:
- **Desktop:** the `L` key cycles 2H → 4H → 4L → 2H. Each step obeys R15/R16, and a refused step leaves the mode unchanged.
- **Phone:** a touch button labelled with the current mode ("2H" / "4H" / "4L") cycles the same way. It is shown only on coarse-pointer devices and only while the active car has a transfer case, and it SHALL NOT cover the steering, gas, brake or handbrake controls (RNF-05).
- **Panel:** a "Tracción" selector with options "2H", "4H" and "4L" in the "Tren motriz" group, under the same rules and shown only for cars with a transfer case.
- **Help overlay:** lists "L — tracción 2H / 4H / 4L" in Spanish.

The `L` key and the touch button SHALL have no effect for cars without a transfer case.

R18: WHILE the Jimny is active, THE SYSTEM SHALL show the engaged transfer mode ("2H", "4H" or "4L") in the HUD next to the gear indicator at all times. For the other cars no transfer indicator SHALL appear.

R19: WHEN the Jimny is selected in the garage, THE SYSTEM SHALL start it in 2H. WHEN the player resets the car (R), THE SYSTEM SHALL keep the current transfer mode.

R20: THE SYSTEM SHALL give the Jimny a crawl ratio in 1st gear in 4L of 36.23:1 (4.425 × 2.002 × 4.090, ±0.1 %), read back through the running drivetrain, and a reverse ratio in 4L of 42.18:1 (±0.1 %).

R21: WHILE the Jimny is in 4L, in a forward gear, with drive intent latched (the throttle has been applied since the last stop), THE SYSTEM SHALL keep the engine at idle through a Jimny-only idle governor when throttle and brake are released, so that in 1st on flat ground it crawls forward at 2.4–3.2 km/h (a real manual car with the clutch released). Cars without the governor keep today's no-creep behaviour bit-exactly. WHEN the brake is pressed, THE SYSTEM SHALL declutch the governor and clear the latch, so that after a brake stop the Jimny stays still until the throttle is pressed again (this keeps the existing "brake at standstill selects reverse" behaviour intact; no creep in reverse, 2H or 4H). WHILE descending a 30 % dirt grade in 4L 1st with throttle and brake released (HDC off), the engine braking SHALL hold the Jimny below 8 km/h.

R22: WHEN the Jimny starts from rest at full throttle up a 40 % (21.8°) dirt slope, THE SYSTEM SHALL climb it in 4L and in 4H, reaching the top of a 20 m slope without sliding back. In 2H it SHALL fail to climb (wheelspin or roll-back), which is the teeth of the 4WD benefit.

R23: THE SYSTEM SHALL model the Jimny's front and rear axle differentials as **open** (per-car differential data). Every other car SHALL keep its current shared limited-slip behaviour bit-exactly.

### Area C — Chassis, rigid axles and tyres

R24: THE SYSTEM SHALL describe the Jimny with the OEM figures (research "Mass and dimensions", H):
- total mass 1,095 kg ±3 %;
- wheelbase 2,250 mm ±1 %;
- track 1,395 / 1,405 mm ±2 % (a single modelled track value is acceptable if it is within ±2 % of both);
- ground clearance 210 mm ±5 mm (R29);
- approach / breakover / departure angles 37° / 28° / 49°, each ±1.5°.

R25: THE SYSTEM SHALL place the Jimny's centre of mass so that the front axle carries 52–58 % of the static load and the CoM height is 0.60–0.70 m (research, L).

R26: THE SYSTEM SHALL give the Jimny 195/80 R15 wheels and tyres: unloaded rolling radius 0.3465 m ±0.005 m and loaded radius 0.33–0.34 m at static load (research "Tyres").

R27: THE SYSTEM SHALL model both Jimny axles as **rigid (solid) axles** located by links and sprung by coil springs (research "Chassis", H), with these observable properties:
- **(a) Coaxial wheels.** Both wheels of an axle stay coaxial and parallel. Their camber relative to the axle is identical and fixed.
- **(b) Axle roll.** When one wheel of an axle moves up relative to the body, the axle rolls and the other wheel moves down relative to the body ("when an obstacle pushes one wheel up, the axle presses the other wheel down", research GS).
- **(c) Camber unaffected by body roll.** On flat ground, body roll does not change wheel camber relative to the road: in a steady 0.4 g corner with body roll ≥ 2°, |camber relative to the road| ≤ 0.5° on every wheel.
- **(d) One unsprung body.** The axle, both wheels, hubs, brakes and differential housing form one unsprung body with heave and roll freedom, a combined mass and a roll inertia.
- **(e) Per-axle lateral load transfer.** Lateral load transfer per axle follows a per-car roll-centre height set by the axle's lateral location.
- **(f) Spring base narrower than track.** Spring-base roll stiffness acts at the spring spacing, which is narrower than the track.

R28: THE SYSTEM SHALL make the rigid axle an **opt-in, per-axle property of car data**. Every car that does not declare it, today the Tesla, the 4x4 and the Kwid, SHALL keep its independent-corner suspension behaviour bit-exactly (R66).

R29: THE SYSTEM SHALL model the Jimny's lowest points as the front and rear **differential housings carried by the axles**, giving 210 mm ±5 mm of clearance under the housings independent of body roll or heave. Body and frame low points SHALL reproduce the R24 approach, breakover and departure angles. Every car without rigid axles SHALL keep its body-fixed contacts unchanged.

R30: THE SYSTEM SHALL give the Jimny its own suspension travel range and bump/droop stops as per-car data, large enough for R31. The other cars SHALL keep the shared travel limits and stops bit-exactly.

R31: WHEN one Jimny wheel is driven slowly up a 20° ramp (RTI-style articulation test), THE SYSTEM SHALL let that wheel rise before any other tyre unloads below 5 % of its static load:
- front wheel: 300–420 mm (stock reference ≈ 356 mm);
- rear wheel: 380–500 mm (stock reference ≈ 444 mm).

(Research "Chassis", RTI, L.)

R32: THE SYSTEM SHALL tune the Jimny's springs and dampers (rates not published) for ride frequencies of 1.1–1.5 Hz front and 1.2–1.7 Hz rear (research, L), and for a steady-state body-roll gradient at 0.4 g at least 1.2 times the Kwid's (press: "lots of body roll"). The final tune is confirmed in the stakeholder functional review.

R33: THE SYSTEM SHALL give the Jimny recirculating-ball steering data with a turning circle (diameter, kerb-to-kerb, outer-front tyre outer edge) of 10.0 m ±0.5 m at full lock, measured by the Kwid K11 low-speed method (OEM minimum radius 4.9 m at the tyre centreline; research "Chassis").

R34: THE SYSTEM SHALL tune the Jimny's A/T tyre grip (per-car data) so that:
- the maximum steady-state lateral acceleration on dry asphalt is 0.65–0.80 g (research, L);
- the A/T tyre's grip on dirt and on grass, each relative to its asphalt grip, is at least 10 % higher than the same ratio for the other cars' road tyres (per-car surface response; the shared surface table stays unchanged for the other cars).

R35: WHEN the Jimny is driven through the existing per-car balance scenario, THE SYSTEM SHALL keep understeer as its limit behaviour.

R36: WHILE ESP is on (2H or 4H), THE SYSTEM SHALL NOT let the Jimny roll over in the skidpad, turning-circle or sine-with-dwell scenarios on flat dry asphalt. With ESP off, or in 4L, a rollover in an extreme manoeuvre is allowed as emergent physics but SHALL never produce non-finite state.

R37: THE SYSTEM SHALL keep the Jimny's rigid-axle suspension numerically stable over rough terrain: in a 60 s run at 60 km/h over the Baja dirt track whoops and over obstacle rocks, no state value is non-finite and no wheel exceeds its travel limits by more than 1 mm.

### Area D — Brakes and driver aids

R38: THE SYSTEM SHALL give the Jimny its own brake data representing solid front discs and leading/trailing rear drums, with a front bias greater than 60 % (research "Chassis").

R39: WHEN the Jimny brakes from 100 km/h to standstill at full pedal, in a straight line on flat dry asphalt with ABS on, THE SYSTEM SHALL stop it in 38–48 m (no published figure; research estimate, L).

R40: THE SYSTEM SHALL provide ABS for the Jimny with the behaviour of Kwid R23 (no sustained lock-up above 5 km/h; the car remains steerable) in every transfer mode.

R41: THE SYSTEM SHALL provide a **brake-LSD traction control** for the Jimny. WHEN a driven wheel spins relative to the other wheel on its axle, it brakes the spinning wheel so that torque reaches the wheel with grip, in all transfer modes. WHEN the Jimny, in 4L at partial throttle, has two diagonal wheels on near-zero grip (or unloaded), it SHALL move forward at least 3 m within 10 s with traction control on. With traction control off it SHALL move less than 0.3 m (teeth). In 2H and 4H, traction control MAY also reduce engine torque, as Kwid R24 does.

R42: THE SYSTEM SHALL provide ESP for the Jimny in 2H and 4H with the behaviour of Kwid R25 (corrects yaw/sideslip divergence; no activation in normal driving). WHILE in 4L, ESP stability intervention SHALL be suspended whatever the toggle state, while ABS and traction control remain active (research "Driver aids", OM, L).

R43: WHEN the Jimny is stopped on a slope steeper than 5 % and the brake is released with drive or reverse intent, THE SYSTEM SHALL hold it for up to 2 s in every transfer mode (hill hold control, Kwid R26 behaviour; hold time research L).

R44: THE SYSTEM SHALL provide **hill descent control (HDC)** for the Jimny:
- **Engagement:** WHILE HDC is armed AND the transfer is in 4H or 4L AND speed is below 25 km/h AND the car is descending AND neither throttle nor brake is pressed, it brakes the wheels automatically, without lock-up (ABS-modulated).
- **Target speeds:** 10 km/h in 4H (accepted 7–13 km/h) and 5 km/h in 4L (accepted 3–7 km/h) (research "Driver aids", M).
- **Driver override:** throttle or brake input overrides HDC while it is applied.
- **2H:** HDC does nothing while in 2H, even when armed.

R45: THE SYSTEM SHALL let the player toggle the Jimny's aids individually from the existing tuning panel with Spanish labels. Defaults follow the real car:
- "ABS": ON;
- "Control de tracción": ON (covers brake LSD);
- "ESP": ON;
- "Control de descenso (HDC)": OFF (the real HDC is a push-button that starts off).

R46: WHILE an aid is intervening, THE SYSTEM SHALL show a discreet HUD indicator ("ABS", "TC", "ESP" or "HDC"). WHILE the Jimny is in 4L, it SHALL show a static "ESP OFF" indicator. Otherwise no aid indicator appears. On phone no indicator SHALL cover the driving controls (RNF-05).

R47: THE SYSTEM SHALL NOT add HDC, brake LSD or transfer-mode behaviour to the Tesla, the 4x4 or the Kwid, and SHALL NOT add aids to the Tesla or the 4x4 (data-gated, D15).

### Area E — Visual model

R48: THE SYSTEM SHALL present a Jimny body whose proportions match the OEM dimensions, each ±3 % (research "Mass and dimensions"):
- length 3,480 mm (3,645 mm including the spare wheel);
- width 1,645 mm over the flares;
- height 1,720 mm;
- wheelbase 2,250 mm;
- track 1,395 / 1,405 mm;
- 195/80 R15 wheels, outer diameter 693 mm.

R49: THE SYSTEM SHALL present a model that clearly reads as a Jimny JB74. Every one of these cues SHALL be visible and recognisable in the standard screenshot set (front, front ¾, side, rear ¾, rear):
1. boxy two-box body: flat sides, flat roof, upright windscreen;
2. two round headlamps;
3. a black grille with five vertical slots;
4. a flat clamshell bonnet;
5. black plastic fender flares on all four arches, and black bumpers;
6. roof drip rails;
7. a 3-door body (one side door per side);
8. a side-hinged rear door carrying a full-size spare wheel with a half cover;
9. rear lamps set in the rear bumper;
10. 15" wheels with a chunky A/T tread and tall sidewalls.

The model SHALL NOT display badges, logos or brand lettering ("SUZUKI", the "S" emblem, "JIMNY" script).

R50: THE SYSTEM SHALL use an original, licence-clean Jimny model authored for this project, whether procedural, generated or hand-modelled, and no ripped or commercial third-party asset. Its provenance and licence terms (including any generator's output terms) SHALL be recorded alongside the asset and in an ADR.

R51: THE SYSTEM SHALL render the Jimny in one fixed body colour, with no colour selector: **Jungle Green**. A black roof (two-tone) is allowed; whether the shipped model has it is settled at the stakeholder functional review.

R52: THE SYSTEM SHALL animate the Jimny's wheels from the physics axle state. Each axle's wheel pair SHALL stay visibly coaxial and parallel through articulation (R27a), and the wheels SHALL stay on the ground and inside the arches and flares across the full travel range of R30/R31.

R53: THE SYSTEM SHALL keep the existing camera behaviours for the Jimny (interior, hood and dashboard cameras are out of scope).

R54: THE SYSTEM SHALL load the Jimny assets lazily per D12: not fetched at boot unless the Jimny is the active car, cached per car, with zero new fetches on repeat switches. They SHALL total at most 1.6 MB (Kwid precedent, D19: ≤ 1.55 MB), with zero `*.blend*` and zero `*.map` in `dist/`.

R55: IF the Jimny model fails to load, THEN THE SYSTEM SHALL fall back to a procedural Jimny body that keeps the R48 proportions and cues 1–5 and 8 of R49, with no console or page error beyond the existing handled fallback path.

### Area F — Sound, HUD and garage

R56: THE SYSTEM SHALL produce a Jimny engine sound with an inline-4 character:
- dominant firing order at 2× crank speed (100 Hz at 3,000 rpm; about 27 Hz at an 800 rpm idle);
- even firing, with no 0.5 or 1.5 order content;
- a smoother idle than the Kwid's 3-cylinder, and an audible strained hum near the limiter (research "Sound").

R57: THE SYSTEM SHALL make the Jimny engine sound clearly distinct from the Kwid's: the spectral check shows its dominant partial at 2× crank where the Kwid's is at 1.5×, and the stakeholder confirms by listening. Sound source: a synthesized (Web Audio) inline-4 layer, optionally mixed with an existing in-tree loop, with **no new recordings** (Kwid D18 precedent).

R58: THE SYSTEM SHALL map the Jimny's engine sound to its own rpm range (idle to the R4 limiter), with a clearly audible cut at gear changes (R7), and SHALL NOT use another car's rpm mapping.

R59: THE SYSTEM SHALL scale the HUD tachometer to the Jimny's own rev range, with the red-zone marker from per-car data (Kwid R38 mechanism).

R60: THE SYSTEM SHALL show the Jimny's current gear (1–5 or "R") in the HUD, together with the transfer mode of R18.

R61: THE SYSTEM SHALL list the Jimny as the 4th garage entry, after the Kwid, and include it in the `V` car cycle (sport → offroad → kwid → jimny). Its Spanish UI copy is:
- name: "Jimny";
- badge: "🚙 Jimny · 4x4";
- blurb: "Todoterreno compacto con chasis de largueros, ejes rígidos y reductora. Lento en asfalto, imparable en el monte."

Car switching SHALL keep the FR-03 behaviour: live shell recompilation, preset applied, respawn at the active track start.

### Cross-cutting

R62: THE SYSTEM SHALL keep every Jimny-specific value as car data, with no branching on car identity in shared code (D10). This covers engine, gearbox, transfer, differentials, rigid-axle geometry, travel limits, axle contacts, tyres and per-surface response, brakes, aids, sound range, rev scale and visual parameters.

R63: THE SYSTEM SHALL declare every new tunable in the single parameter source (`PARAM_SPECS`, D2). Every new panel control SHALL be shown only for cars that have the corresponding capability: the transfer selector, the HDC toggle, and the aid toggles as today. For cars with a transfer case, the transfer mode SHALL govern the front/rear drive split, and the generic "Reparto de tracción al eje del." slider SHALL be hidden.

R64: THE SYSTEM SHALL keep the simulation deterministic (RNF-01). Identical inputs SHALL produce identical Jimny trajectories, including through transfer-mode changes, low range, brake LSD, HDC, hill hold, gear shifts and full articulation.

R65: THE SYSTEM SHALL perform zero heap allocations inside `Vehicle.step` for every car, including the Jimny with rigid axles, transfer coupling, the idle governor, brake LSD, ESP, ABS, hill hold and HDC active (RNF-02, D6).

R66: THE SYSTEM SHALL keep the Tesla, the 4x4 and the Kwid bit-exact:
- The `E2S2_PARITY` hashes and the E3-S1 D8 golden SHALL pass unchanged.
- A **Kwid golden** (per-second state hashes over the parity sequences on flat and world terrain, plus the K20 gauntlet) SHALL be captured on the unmodified tree **before any shared-code change** and pass bit-exactly for the rest of the story.
- Every existing Kwid K1–K22 check SHALL keep passing with identical reported values, and `E2S2_KWID_BASELINE` stays untouched.

No existing fixture may be re-captured in this story. A shared-code defect found during the story is logged in `docs/backlog.md`, not fixed here, unless the stakeholder decides otherwise.

R67: THE SYSTEM SHALL keep the per-substep physics cost of the Jimny within 1.25× the Kwid's (median over a fixed headless benchmark of 9,000 substeps on the same terrain), and keep the 60 fps target on typical hardware with the Jimny model and audio (RNF-02).

R68: THE SYSTEM SHALL produce zero console and page errors in the launch suite, and `pnpm test`, `pnpm check:launch`, `pnpm check:touch` and `./scripts/validate.sh` SHALL be green at converge (RNF-04). The roster-dependent oracles (the 3-car roster assertion in the smoke suite and the per-car model-URL fixture in the launch suite) SHALL be extended to the 4-car roster. Every assertion about the existing three cars SHALL stay unchanged.

R69: THE SYSTEM SHALL extend the launch and touch suites so that:
- with the Jimny active, the transfer indicator, the "Tracción" selector, the HDC toggle and the aid toggles are visible and the ABS, TC and ESP toggles default ON;
- the touch transfer button is visible on phone and hidden on desktop;
- with the Kwid active, none of the Jimny-only controls appear.

R70: THE SYSTEM SHALL amend `docs/spec.md` at converge: scope item 2 ("Garage: 4 cars", adding a Jimny 4x4 with part-time 4WD), FR-01 (`L` key), FR-02 (transfer touch button) and FR-03 (4-car cycle). It SHALL also record ADRs in `docs/decisions.md` for the rigid-axle model, the transfer/centre coupling, the per-car differential and surface response, HDC, the Jimny asset, and any calibration stand-in.

R71: THE SYSTEM SHALL apply the verification bands of R10, R11, R14, R20–R22, R31–R34, R39, R41 and R44 at the Jimny's default preset only.

## Acceptance and verification

Headless checks are prefixed **J** (the Kwid precedent used K). They live in `scripts/physics-smoke.ts` and `scripts/zero-alloc-workload.ts`. Test terrains are analytic samplers in the test code.

| Check | Requirement(s) | Verification |
|---|---|---|
| J1 | R1, R5, R12, R20, R24–R26, R62 | Parameter read-back: ratios, final drive, transfer ratios and the 36.23 / 42.18 overall ratios (rpm ÷ wheel rpm ± 0.1 %); mass, wheelbase, track; settled front-axle share; CoM height; unloaded and loaded radius; per-car objects are not shared with the other cars. |
| J2 | R2–R4 | Full-load sweep idle → limiter through the drivetrain: peak power and torque bands, P(6000), T(2000) / T_peak, idle, limiter. |
| J3 | R6, R7, R10 | 0–100 km/h in 2H: 11.5 ≤ t ≤ 14.0 s; ≥ 2 upshifts; each cut 0.15–0.40 s; rpm ≤ limiter; ESP and TC idle. |
| J4 | R6 | No hunting: P speed controller at 30, 60 and 90 km/h on flat ground and on a steady 8 % grade, ≤ 1 gear change after 10 s. Repeated in 4L at 15 km/h. |
| J5 | R11 | 180 s full throttle: terminal speed (Δv < 0.05 km/h over 5 s) within 138–150 km/h, in 5th, rpm < limiter. |
| J6 | R8 | Reverse in 2H and 4L: ratio read-back; `driveCut` dips on the change of direction. |
| J7 | R13, R14 | 4H split-μ: rear axle on μ ≈ 0.05, front on dry. Front and rear mean wheel speeds within 1 %, and the car accelerates; in 2H it does not. Wind-up: hold torque at 2 m/s, full lock, 4H ≥ 1.10 × 2H. |
| J8 | R15–R19 | Transfer state machine: 2H↔4H accepted at 0 and 90 km/h and refused at 110 km/h; 4L accepted only below 1 km/h; refusals leave the mode unchanged and raise the notice; selection starts in 2H; reset keeps the mode. |
| J9 | R21, R22 | 40 % dirt slope from rest: 4L and 4H climb 20 m; 2H fails. 30 % dirt descent in 4L 1st, no pedals, HDC off: speed < 8 km/h. Idle crawl in 4L 1st on flat ground after a throttle blip, no pedals: 2.4–3.2 km/h; after a brake stop: stays still (< 0.05 m in 5 s); 2H/4H: no creep. |
| J10 | R23, R41 | Cross-axle test on a twist terrain: diagonal wheels on μ ≈ 0. 4L at partial throttle: TC on gives ≥ 3 m in 10 s; TC off gives < 0.3 m (open differentials). The Kwid, Tesla and 4x4 differential outputs are unchanged (parity). |
| J11 | R27a–c | Steady 0.4 g corner: body roll ≥ 2°, \|camber vs road\| ≤ 0.5° on all four wheels, both wheels of each axle parallel (Δcamber ≤ 1e-6 rad). |
| J12 | R27b, R27d, R30, R31 | 20° ramp RTI test: front lift 300–420 mm and rear lift 380–500 mm before any other tyre falls below 5 % of its static load; the opposite wheel on the same axle drops relative to the body. |
| J13 | R29 | Clearance under the housings 210 ± 5 mm at rest and unchanged (± 5 mm) at a 4° body roll. Contact-geometry angles 37° / 28° / 49° ± 1.5°. |
| J14 | R32 | Ride-frequency read-back (front 1.1–1.5 Hz, rear 1.2–1.7 Hz); roll gradient at 0.4 g ≥ 1.2 × the Kwid's. |
| J15 | R33 | Turning circle at 2 m/s, full lock: 10.0 ± 0.5 m kerb-to-kerb (K11 method). |
| J16 | R34, R35 | Skidpad on asphalt: 0.65–0.80 g. Dirt and grass grip ratios ≥ 1.10 × the Kwid's ratios. The existing balance scenario stays understeer. |
| J17 | R36 | Skidpad, turning circle and sine-with-dwell with ESP on: no rollover (roll < 45°, all four tyres back on the ground after the manoeuvre). ESP-off runs stay finite. |
| J18 | R37 | 60 s at 60 km/h over the Baja whoops and rocks: finite state, travel overshoot ≤ 1 mm. |
| J19 | R38–R40 | 100→0 km/h with ABS: 38–48 m, no 50 ms window with \|κ\| > 0.30 above 5 km/h; ABS off locks the fronts (teeth). Repeated in 4H. |
| J20 | R42 | Sine-with-dwell at 60 km/h in 2H: ESP reduces peak \|β\| versus ESP off by ≥ 3°. In 4L: ESP never active and the "ESP OFF" flag is set. |
| J21 | R43 | Slope-hold test on an 8 % grade: held 1.9 s and rolling at 2.3 s; no hold on 3 %. Run in 2H, 4H and 4L. |
| J22 | R44 | 30 % dirt descent, HDC armed: 4H settles at 7–13 km/h, 4L at 3–7 km/h, no wheel lock, brake overrides. 2H or above 25 km/h: HDC inactive. |
| J23 | R45–R47 | Defaults read-back; `aids === null` for the Tesla and the 4x4; the Kwid aids spec unchanged (no HDC). |
| J24 | R64 | Jimny gauntlet (0–100, transfer changes, 4L climb, cross-axle, HDC descent, ABS stop, ramp articulation) run twice: per-second state hashes identical. |
| J25 | R65 | Layer A scan covers the new hot-path regions. Layer B: 9,000 Jimny gauntlet substeps, heap Δ = 0 B over 3 reps under `--expose-gc`. |
| J26 | R66 | `E2S2_PARITY` and the D8 golden pass bit-exact. The new Kwid golden passes bit-exact. Kwid K1–K22 values are identical to the story-start run. |
| J27 | R67 | Headless benchmark: Jimny median substep time ≤ 1.25 × Kwid. |
| — | R17, R18, R46, R48–R61, R63, R68, R69 | `pnpm check:launch` / `pnpm check:touch` (roster of 4, Jimny controls, phone layout, zero console/page errors); a GLB inspection (bounding box against R48 ± 3 %, no logo or badge nodes, payload ≤ 1.6 MB); the standard screenshot set for R49; the audio spectral check for R56/R57. |
| — | R21, R32, R49, R51, R56, R57 | **Stakeholder functional review** (driving-affecting story): the Jimny on `pnpm dev` and on a phone via LAN, covering feel, roll, crawl, the transfer UX, look, sound and HUD. The Tesla, the 4x4 and the Kwid are spot-checked as unchanged. |

## Out of scope

- The 5-door Jimny (JB74W/JC74), the kei JB64 (R06A turbo), the 4-speed automatic and its 1.320 / 2.643 transfer, and the later 138 N·m calibration.
- Off-road tracks or a trial area built for the Jimny (candidate follow-up story). The existing dirt tracks, whoops and obstacles are the in-game terrain.
- Manual gear input by the player, a clutch pedal or clutch-slip model (E2-S7), and engine stalling.
- Driveline damage or transfer-case failure from 4H on dry pavement. Only the wind-up feel of R14 is in scope.
- Rigid axles, open differentials, low range or HDC for any other car. The rigid-axle capability is built so that the "Todoterreno 4x4" could opt in later, but this story does not change it.
- Interior, hood or dashboard cameras; a colour selector; a transfer-case gear-whine layer (candidate polish follow-up).
- Fixing the shared defects already in the backlog: E2-S3 rolling resistance, E2-S4 spawn height and E2-S5 rear ARB sign. The Jimny calibrates around them (as D20 did), and each stand-in is recorded in an ADR.

## Resolved decisions (2026-12-08)

- R21: the Jimny crawls at idle in 4L with no pedals pressed, through a Jimny-only idle governor.
- R51: the body colour is Jungle Green; a black roof is optional.
- R57: the engine sound is synthesized only, as for the Kwid; no new recordings.
- R34: A/T 195/80 R15 tyres confirmed (instead of the OEM H/T fitment).
- R15–R17, R42, R44: transfer controls confirmed as written. The `L` key cycles 2H → 4H → 4L; one touch button; a "Tracción" panel selector; 4L only when stopped; 2H↔4H below 100 km/h; ESP suspended in 4L. HDC is off by default and holds 10 km/h in 4H and 5 km/h in 4L.
