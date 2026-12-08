# E2-S8 — Reference data: Suzuki Jimny JB74 (4th gen, 2018+, 3-door, 1.5 K15B, 5-speed manual)

Collected 2026-12-08. Reference vehicle: the export 3-door **JB74** (called "Jimny" in Europe, Oceania and Africa, and "Jimny Sierra" in Japan) with the 1.5 L K15B, 5-speed manual and ALLGRIP PRO part-time 4WD. Not the kei-car JB64 (R06A 660 cc turbo), not the 5-door JB74W/JC74, and not the 4-speed automatic.

Confidence: **H** = OEM spec sheet or a measured magazine data table that was read directly. **M** = press or test figure, or an OEM figure seen only through a search snippet (the page refused automated fetch). **L** = forum, aftermarket or blog source, or an engineering estimate or derivation.

## Sources

| Tag | Source | Read how |
|---|---|---|
| NZ | Suzuki New Zealand, *Jimny 3-Door Specifications*, https://www.suzuki.co.nz/Specifications/Jimny | fetched 2026-12-08 |
| AMS | auto motor und sport, *Suzuki Jimny (2018) im Test: Technische Daten* (test car 10/2018, 5MT), https://www.auto-motor-und-sport.de/test/suzuki-jimny-allgrip-gelaendewagen/technische-daten/ | fetched; the performance, weight and braking sections of the page were empty |
| AMS-s | auto motor und sport measured 0–100 km/h 12.8 s, top speed 145 km/h (1.5 Allgrip Comfort+) | search snippet only |
| CARSA | CAR (South Africa), *Suzuki Jimny 1,5 GLX Allgrip* road test, Feb 2019, https://www.pressreader.com/south-africa/car-south-africa/20190201/281668256151279 | search snippet (0–100 km/h 12.77 s measured); page returned 403 |
| DM | Daily Maverick, *Suzuki Jimny 1.5 GLX Allgrip: a baby 4x4 with a brave heart*, 2019-02-01, https://www.dailymaverick.co.za/article/2019-02-01-suzuki-jimny-1-5-glx-allgrip-a-baby-4x4-with-a-brave-heart/ | fetched |
| GS | Global Suzuki, *Jimny* lineup page, https://www.globalsuzuki.com/automobile/lineup/jimny/ | fetched (text only; spec tables are images) |
| SAU | Suzuki Australia, *ALLGRIP*, https://www.suzuki.com.au/allgrip/ | fetched |
| WIKI | Wikipedia, *Suzuki Jimny*, https://en.wikipedia.org/wiki/Suzuki_Jimny | fetched |
| TR | Manual transfer and final-drive ratios: Drive.com.au / CarAdvice 2019 manual off-road review (https://www.drive.com.au/reviews/2019-suzuki-jimny-manual-review-off-road/); Kompas 2018 Indonesian spec sheet; BigJimny forum thread "JB74 tcase gears" (https://www.bigjimny.com/index.php/forum/7-jimny-technical/66606-jb74-tcase-gears) | search snippets only (Drive returned 403) |
| HDC | Australian Jimny dealer brochure (resource.digitaldealer.com.au PDF) | search snippet only; the PDF was too large to fetch |
| OM | Jimny owner's manual copies (manualslib 1438912 / 1659456; the generation is not verified) | search snippets only (manualslib returned 403) |
| RTI | BigJimny build thread, stock JB74 RTI measurement, https://www.bigjimny.com/forum/8-my-jimny/66141-my-chiffon-ivory-jb74-sz5-blog-mods-build-thread?start=174 | search snippet |
| AXL | Ironman 4x4, *GVM upgrade for Suzuki Jimny JB74*, https://www.ironman4x4.com.au/blogs/news/gvm-upgrade-for-my-suzuki-jimny; BigJimny "front rear weight distribution" thread, https://www.bigjimny.com/forum/7-jimny-technical/67352-front-rear-weight-distribution | search snippets |
| OME | ARB Old Man Emu Jimny coils 3144 / 3146, https://www.arb.com.au/product/3144-old-man-emu-front-coil-spring-suzuki-jimny | search snippet (aftermarket rates, not OEM) |
| CD | Pedal Commander, *least aerodynamic cars* list, https://pedalcommander.com/en-pe/blogs/backyard/the-ultimate-list-of-the-least-aerodynamic-cars | search snippet |

## Engine: K15B 1.5 L, inline 4, 16V DOHC, VVT, multipoint injection, naturally aspirated

| Item | Value | Src | Conf |
|---|---|---|---|
| Displacement, bore × stroke | 1,462 cm³; 74.0 × 85.0 mm (long stroke) | NZ, AMS | H |
| Compression ratio | 10.0:1 | NZ, AMS | H |
| Max power | 75 kW (102 PS) @ 6,000 rpm | NZ, AMS | H |
| Max torque | 130 N·m @ 4,000 rpm | NZ, AMS | H |
| Max torque, alternative | 138 N·m @ 4,400 rpm (Wikipedia; probably a later or other-market K15B calibration). Not used. | WIKI | L |
| Idle, rev limiter, full-load curve | not published | — | — |

Consistency check: 75 kW at 6,000 rpm means 119.4 N·m at 6,000 rpm, so the torque curve falls to about 92 % of peak at the power peak. A long-stroke NA engine with VVT has a broad mid-range, so torque at 2,000 rpm is estimated at 75–90 % of peak (**L**). The limiter must sit above the 6,000 rpm power peak. An estimate of 6,200–6,600 rpm is plausible (**L**).

## Gearbox (5-speed manual) and transfer case (ALLGRIP PRO)

| Item | Value | Src | Conf |
|---|---|---|---|
| 1st / 2nd / 3rd / 4th / 5th | 4.425 / 2.304 / 1.674 / 1.190 / 1.000 (NZ and AMS print 4.42 / 2.30 / 1.67 / 1.19 / 1.00) | NZ, AMS (2 dp); TR (3 dp) | H (2 dp) / M (3 dp) |
| Reverse | 5.151 (5.15) | NZ, AMS / TR | H / M |
| Final drive (manual) | 4.090 (the automatic has 4.300) | NZ, AMS, TR | H |
| Transfer high (manual) | 1.000 (direct) | NZ, TR | H |
| Transfer low (manual) | 2.002. NZ truncates it to "2."; the 2.643 / 2.64 figures belong to the automatic, which has 1.320 high | TR, NZ | M |
| Drive system | part-time 4WD with low range (2H / 4H / 4L). There is **no centre differential**: in 4H and 4L the front and rear propshafts are locked together. | NZ, WIKI, SAU | H |
| Axle differentials | open, front and rear. "Brake LSD traction control" brakes a slipping wheel to send torque across the axle. | SAU, GS | H |
| 2H ↔ 4H | shift on the move below 100 km/h | DM, OM | M |
| 4H ↔ 4L | stopped vehicle, clutch pressed or gearbox in neutral | OM | M |
| Dry-pavement use of 4H / 4L | the manual warns against it (driveline wind-up, no centre differential) | OM | M |

Derived gearing, with loaded radius r ≈ 0.335 m (see Tyres):

| Gear | Overall (high) | km/h at 6,000 rpm (high) | Overall (low) | km/h at 6,000 rpm (low) |
|---|---|---|---|---|
| 1st | 18.10 | 41.9 | 36.23 | 20.9 |
| 2nd | 9.42 | 80.4 | 18.86 | 40.2 |
| 3rd | 6.85 | 110.6 | 13.71 | 55.3 |
| 4th | 4.87 | 155.6 | 9.74 | 77.8 |
| 5th | 4.09 | 185.2 | 8.19 | 92.5 |
| Reverse | 21.07 | — | 42.18 | — |

The crawl ratio (1st, low range) is **36.2:1**. At an 800 rpm idle that is about **2.8 km/h**.

## Tyres and wheels

| Item | Value | Src | Conf |
|---|---|---|---|
| Tyre size | 195/80 R15 (15" alloy or steel; full-size spare on the rear door with a half cover) | NZ | H |
| OEM tyre model | Bridgestone Dueler **H/T** (highway terrain) on the AMS test car. The stakeholder asked for **A/T** tyres (decision 2026-12-08), which differs from the OEM fitment. | AMS | H |
| Unloaded radius (derived) | (381 + 2 × 156) / 2 = **346.5 mm** | derived | H |
| Loaded radius (estimate) | ≈ 0.33–0.34 m (tall 80-series sidewall) | estimate | L |

## Mass and dimensions

| Item | Value | Src | Conf |
|---|---|---|---|
| Kerb weight | 1,095 kg (min; 1,110 kg higher trims); other sources give 1,065–1,135 kg | NZ; AMS-s and others | H |
| Gross vehicle weight | 1,435 kg; axle ratings 680 kg front / 880 kg rear | NZ / AXL | H / L |
| Weight distribution | not published. A forum estimate is about 55 % front. Engine longitudinal and behind the front axle, ladder frame: estimate **52–58 % front** | AXL | L |
| Length | 3,480 mm (3,645 mm including the spare wheel); Sierra trim 3,485 / 3,650 | NZ, AMS | H |
| Width | 1,645 mm (over the fender flares) | NZ, AMS | H |
| Height | 1,720 mm (NZ) / 1,705 mm (AMS) | NZ, AMS | H |
| Wheelbase | 2,250 mm | NZ, AMS, WIKI | H |
| Track front / rear | 1,395 / 1,405 mm | NZ, AMS | H |
| Overhangs | sum 1,230 mm (3,480 − 2,250); the front/rear split is not published | derived | M |
| Ground clearance | 210 mm (NZ) / 205 mm (AMS). On a rigid-axle car the lowest points are the **differential housings**, which move with the axles, not with the body. | NZ, AMS | H |
| Approach / breakover / departure | 37° / 28° / 49° (JX trim); 36° / 27° / 49° (Sierra trim); AMS 36° / 28° / 48° | NZ, AMS | H |
| CoM height | not published. Estimated at 0.60–0.70 m (≈ 0.37 × height; ladder frame plus tall body). Static stability factor T / 2h ≈ 1.0–1.17, low for a passenger car. | estimate | L |
| Drag | Cd ≈ 0.48 (blog; no OEM figure). Frontal area ≈ 1.645 × 1.72 × 0.85 ≈ 2.4 m², so Cd·A ≈ 1.15–1.30 m². | CD, derived | L |

Top-speed consistency check: 145 km/h = 40.3 m/s is about 4,700 rpm in 5th. That is below the power peak, so the car is drag-limited. At 4,700 rpm the engine gives ≈ 130 N·m ≈ 64 kW, and with ≈ 0.88 driveline efficiency ≈ 56 kW reaches the wheels. 56 kW / 40.3 m/s ≈ 1,400 N. Taking off ≈ 150 N rolling resistance leaves ≈ 1,250 N of aero drag, so Cd·A ≈ 1.26 m², consistent with the estimate above. Note (ADR D20): the shared rolling-resistance term dissipates no energy on rolling wheels, so the sim may need a higher Cd·A as a calibration stand-in until E2-S3 lands.

## Chassis

| Item | Value | Src | Conf |
|---|---|---|---|
| Frame | ladder frame, body-on-frame | GS, WIKI | H |
| Suspension front / rear | **3-link rigid axle with coil springs**, front and rear ("full-width rigid axles"; "when an obstacle pushes one wheel up, the axle presses the other wheel down") | NZ, GS, SAU | H |
| Anti-roll bars | not published | — | — |
| Spring rates | not published. Aftermarket "stock-height" OME coils are 25.5 N/mm front and 22 N/mm rear. | OME | L |
| Articulation | stock JB74 on a ramp: front wheel lifted **14 in ≈ 356 mm** (RTI 462), rear wheel **17.5 in ≈ 444 mm** (RTI 578) | RTI | L |
| Ride and roll character | "lots of body roll around corners"; "jittery over bumpy surfaces"; "live axles front and rear, soft damping and long wheel travel" | DM | M |
| Steering | recirculating ball, 20.1:1, 4.0 turns lock to lock | NZ, AMS | H |
| Turning circle | minimum turning radius 4.9 m, so a diameter of 9.8 m (tyre centreline); AMS Wendekreis 10.5 m | NZ / AMS | H |
| Brakes | solid front discs; leading/trailing rear drums | NZ | H |

Turning-circle derivation: 2 × 4.9 m at the tyre centreline plus one tyre width (0.195 m) gives about **10.0 m kerb-to-kerb**, the same convention as Kwid K11.

## Driver aids (all standard)

| Aid | Behaviour | Src | Conf |
|---|---|---|---|
| ABS + EBD + brake assist | standard | NZ | H |
| ESP | standard; an "ESP OFF" switch on the centre console | NZ, HDC | H / M |
| ESP in 4L | stability functions other than ABS are switched off in 4L, and the ESC OFF lamp lights | OM | L (generation not verified) |
| Brake LSD traction control | brakes the slipping wheels (e.g. diagonal wheels unloaded) and redistributes torque to the wheels with grip; listed for all modes | SAU, GS, HDC | H (function) / M (modes) |
| Hill hold control | standard, all drive modes; the hold time is not published (Suzuki HHC is typically about 2 s) | NZ, HDC | H / L (time) |
| Hill descent control | push-button switch; works in **4H and 4L**; active below ≈ 25 km/h; holds ≈ **10 km/h in 4H** and ≈ **5 km/h in 4L** | NZ, HDC | H (exists) / M (speeds) |

## Performance

| Item | Value | Src | Conf |
|---|---|---|---|
| 0–100 km/h | 12.77 s measured (CAR SA); 12.8 s measured (AMS) | CARSA, AMS-s | M |
| Top speed | 145 km/h | DM, AMS-s | M |
| 100–0 km/h braking | not found. Physics estimate on A/T tyres with ABS: about 40–46 m | estimate | L |
| Lateral grip | not found. 195-wide H/T or A/T tyres on a tall body: estimate 0.65–0.80 g, ESP-limited | estimate | L |

## Visual identity (for model acceptance)

These come from WIKI ("simple black grille with round headlamps", "flat clamshell bonnet", "roof edge drip rails", "pronounced fender flares"), from NZ (spare wheel on the rear door with a half cover) and from the stakeholder brief:

- a boxy two-box body: flat sides, flat roof, upright windscreen, short overhangs;
- two round headlamps; a black grille with **five vertical slots**; a clamshell bonnet;
- black plastic fender flares on all four arches, black bumpers, roof drip rails;
- 3-door body (two side doors); a **side-hinged** rear door carrying the full-size spare wheel;
- rear lamps set low, in the rear bumper;
- 15" wheels with tall 80-series sidewalls.

No trademarks are reproduced: no "SUZUKI" lettering, no "S" emblem, no "JIMNY" script (E2-S2 R31 precedent).

## Sound

The K15B is an inline 4 with an even 180° firing interval. The dominant firing order is **2× crank speed** (100 Hz at 3,000 rpm; ≈ 27 Hz at an 800 rpm idle). There are no 0.5 or 1.5 orders, so it is smoother and less raspy than the Kwid's 3-cylinder (1.5 order, 75 Hz at 3,000 rpm). The secondary (2nd-order) vertical shake of an inline 4 gives a hum and buzz under load. A long-stroke NA engine revs reluctantly near the top. Whether a balance shaft is fitted is not known (**L**). The in-tree `engine_kwid_loop` is a 4-cylinder recording (a Mini Cooper idle, `public/sfx/ATTRIBUTION.md`) with a synthesized 1.5-order layer on top. To sound distinct from the Kwid, the Jimny needs a different base and a 2nd-order layer.

## Model gap analysis (verified in-tree, 2026-12-08)

**Rigid axles are not supported today.** Evidence:

- Each corner is an independent 1-DOF unsprung mass moving along the body up-axis (`src/vehicle/vehicle.ts` "Esquinas" loop, around :890–980). Left and right wheels are coupled only by the anti-roll-bar force `arbRate · (s_i − s_{i^1})` (around :926–927). There is no axle body, no axle roll DOF and no shared unsprung inertia.
- Camber comes from each corner's own travel (`camberAt(kin, st.s)`, `src/vehicle/suspension.ts`, called at `vehicle.ts` around :995). On a rigid axle the camber relative to the ground does not follow body roll, and both wheels stay coaxial. The current model cannot express either.
- Suspension travel and stops are global constants: `BUMP_LIMIT 0.095`, `DROOP_LIMIT −0.075`, `BUMPSTOP_START` and `DROOPSTOP_START` in `src/vehicle/suspension.ts`, clamped in `vehicle.ts` around :973–978. That is 170 mm total, far short of the Jimny's articulation (356–444 mm of wheel lift on a ramp).
- Chassis contact points are body-fixed (`CarSpec.chassisContacts`). Contacts that ride on the axles (differential housings) do not exist.
- The axle differential is a fixed viscous-like limited slip (`splitAxleTorqueInto`, lockFactor 0.35, transfer capped at 45 %, `src/vehicle/drivetrain.ts` :466–483), shared by all cars. There is no per-car open differential.
- The front/rear split is a fixed torque share (`P.driveBias`, `vehicle.ts` around :784 and :830–860). There is no kinematic centre coupling (locked transfer), no transfer case and no low-range ratio in `GearboxSpec`.
- There is no idle governor: at zero throttle the drivetrain returns closed-throttle drag only, so the car cannot crawl at idle in gear.
- Aids (`src/vehicle/aids.ts`, D15) have ABS, TCS, ESP and HSA. There is no hill descent control, no brake-LSD-style cross-axle braking and no transfer-mode awareness.
- Roster-dependent test oracles are pinned to three cars: `scripts/physics-smoke.ts` around :2013 (`CAR_ORDER.length === 3`) and `scripts/launch-check.mjs` around :91–97 (`CAR_MODEL_URLS` fails closed on a new id).
- The Kwid has no bit-exact golden. `scripts/fixtures/e2s2-parity.ts` covers the Tesla and the 4x4 only (plus the pre-E2-S2 `E2S2_KWID_BASELINE` scalars), and the Kwid K20 check is run-twice determinism, not a fixed golden. To keep the Kwid bit-exact, a Kwid golden must be captured before any shared-code change.

Consequence: the rigid axle, per-car travel limits, axle-carried contacts, the per-car differential, transfer coupling and low range, the idle governor and hill descent control are all **new, opt-in, per-car capabilities**. Cars that do not declare them must take today's code path bit-exactly.
