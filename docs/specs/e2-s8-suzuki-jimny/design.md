# E2-S8 — Suzuki Jimny, 4th car · design

- Story: E2-S8 · Suzuki Jimny JB74 (4th car)
- Spec: `docs/specs/e2-s8-suzuki-jimny/spec.md` (approved 2026-12-08; EARS R1–R71; checks J1–J27)
- Reference data: `docs/specs/e2-s8-suzuki-jimny/research.md` (cited as "research")
- Status: **approved** (stakeholder, 2026-12-08; visible axle tubes and housings added per §9.5; black roof deferred to functional review)
- Source of truth: `docs/spec.md` (RNF-01 … RNF-05)
- Related ADRs: D1, D2, D3, D6, D8, D10, D12, D13–D21. Proposes D22–D28 (§13).
- Precedent: `docs/specs/e2-s2-kwid-realism/design.md` (cited as "Kwid design")

Line numbers refer to the tree at `b96e72d`.

## 0. Baseline facts this design relies on (verified in-tree)

| Site | Current fact | Consequence |
|---|---|---|
| `src/vehicle/vehicle.ts:889-997` ("Esquinas" loop) | Each corner integrates its own 1-DOF unsprung mass along the body up-axis: `sddot = (fTz − fSus)/m − g + aBase`. Left and right are coupled only by `fArb = arbRate·(s_i − s_{i^1})` (`:926-927`). | A rigid axle is a new path (§3). The legacy statements must stay byte-identical in order for cars that do not opt in. |
| `src/vehicle/suspension.ts:72-77`, `vehicle.ts:973-978` | `BUMP_LIMIT 0.095`, `DROOP_LIMIT −0.075`, stop starts `0.055/−0.05`, `STOP_STIFFNESS 2.6e6` are module constants | Per-car travel data (§3.5); the legacy data references the same numbers. |
| `vehicle.ts:995` | `st.camber = camberAt(kin, st.s)`, body-relative, per corner | Rigid corners derive camber from axle roll (§3.3). |
| `vehicle.ts:1013-1021` | The tyre receives `st.camber` (body-relative) | Rigid corners pass road-relative camber (§3.3); legacy unchanged. |
| `vehicle.ts:1087-1105` | Lateral tyre force acts at `groundY + kin.rollCenter`; longitudinal force at the anti-geometry height | Reused unchanged for rigid axles: the roll centre is the lateral-link height (data). |
| `vehicle.ts:1109-1140` | Chassis contacts are body-fixed points with penalty springs (`BODY_K`, `BODY_C`, `BODY_FMAX`) | The diff housings need axle-carried contacts (§3.6). |
| `vehicle.ts:784-860` | `frontShare = P.driveBias`. Torque is split by fixed share, then per axle by `splitAxleTorqueInto(…, lockFactor = 0.35 default)`. Engine rpm comes from the mean of the driven wheels' ω. | Transfer modes and the centre lock (§4). Per-car `lockFactor` (§5). |
| `src/vehicle/drivetrain.ts:466-483` | `splitAxleTorqueInto(axleTorque, ωL, ωR, out, iLeft, lockFactor = 0.35)`. `shift = clamp(Δω·lockFactor·45, ±0.45·|T|)`. | With `lockFactor` 0 it is an exact open differential (equal torque). With 0.35 passed explicitly it equals the default, so the legacy path is bit-exact. |
| `drivetrain.ts:85-149, 252-296, 368` | `finalDrive` is stored once in `configure` and multiplies every rpm and torque expression | The transfer ratio becomes a stored "effective final drive", rewritten only on a mode change (cold, §4.2). |
| `vehicle.ts` integration (Kwid design §0, `velocity += F·dt/sprungMass`) | Chassis translation uses **sprung mass only** | The Jimny's unsprung share is 17 % (185/1095), against the Kwid's 13 %. §3.7 fixes this for rigid-axle cars only, gated by data. |
| `src/vehicle/aids.ts` (D15) | ABS, TCS, ESP and HSA. TCS has a brake path per wheel (`brakeGain`, `brakeMax`). `preDrive` receives `frontShare`. `null` for the Tesla and 4x4. | Brake LSD, ESP suspension in 4L and HDC are additions gated by data (§6). |
| `src/ui/panel.ts:47, 76-79, 189-193` | `aidPanelEls` are hidden when `spec.aids === null` | Generalised to capability gating (§8.3). |
| `index.html:1106-1108` | `MARCHA <b id="gear">` · rpm; `#aids` holds `#aid-abs/#aid-tc/#aid-esp` | Add `#transfer`, `#aid-hdc`, `#aid-espoff` and `#hud-notice` (§8). |
| `src/ui/touchControls.ts` `TOUCH_CONTROL_KEYS` | Canonical touch set; E2E derives its expectations from `__sim.touch()` | Add the `transfer` chip with a capability gate (§8.4). |
| `src/audio/gameAudio.ts:101-135, 338-392, 514-534` | The synth rig is built once. The wave uses `FIRING_HARMONICS` (odd emphasis 1.15). The sub-order is `fFire/3`, the filter `600 + 0.6·rpm`, the rock fade ends at 3000 rpm. All are constants. | The synth spec is generalised with defaults equal to these constants; the wave is swapped on car change (§7). |
| `public/sfx/ATTRIBUTION.md` | `engine_kwid_loop` is a CC0 Mini Cooper **4-cylinder** idle | It is a valid inline-4 base for the Jimny (§7). No new recording (D21). |
| `src/render/sportBody.ts:286-372`, `scripts/kwid_wheels_export.py` | Kwid fitted shell (`kwid_body.glb` + `kwid_wheels.glb`): Blender in the game frame, export script, loader that hangs wheels on hubs | Generalised into a fitted-shell loader for the Jimny (§9). |
| `scripts/physics-smoke.ts:2013-2020`, `scripts/launch-check.mjs:91-97` | Roster pinned to 3; `CAR_MODEL_URLS` fails closed on a new id | Extended to 4 (R68). Assertions about the old cars are untouched. |
| `scripts/fixtures/e2s2-parity.ts` | Golden hashes for the Tesla and 4x4 only. The Kwid has run-twice determinism (K20) but no golden. | **Task 1** captures a Kwid golden on the unmodified tree (§10). |

## 1. Architecture overview

1. **Car data (`src/vehicle/cars.ts`).** `CarId` gains `'jimny'`, and `CAR_ORDER` becomes `['sport', 'offroad', 'kwid', 'jimny']`. New optional capabilities in `CarSpec` (all `null` or legacy references for the other three cars):
   - `suspension.rigid` (per axle);
   - `suspension.travel` (per axle);
   - `differential`;
   - `transfer`;
   - `engine.idleGovernor`;
   - `tire.surfaceGrip`;
   - `aids.hdc` and `aids.lowRange`;
   - `chassis.translationalMass`;
   - extra `engineAudio.synth` fields.
   
   Shared code branches only on these data values (D10).
2. **Suspension (`src/vehicle/vehicle.ts`, `src/vehicle/suspension.ts`).** A **vertical pre-pass** integrates each rigid axle as a 2-DOF unsprung body (heave `z`, roll `φ`) before the corner loop. In the corner loop, rigid corners take a branch that reuses the pre-pass results; independent corners run today's statements unchanged.
3. **Driveline (`src/vehicle/drivetrain.ts`, `vehicle.ts`).** The transfer case (2H/4H/4L) is state on `Vehicle`. The drivetrain uses an effective final drive. A **centre-lock projection** equalises front and rear carrier speeds after wheel-spin integration in 4H/4L. Each axle has its own differential lock factor. An idle governor is added, latched on drive intent.
4. **Aids (`src/vehicle/aids.ts`).** Brake LSD reuses the TCS brake path with Jimny gains and no torque cut in 4L. ESP is suspended in 4L. A new HDC controller produces an internal brake demand that goes through the ABS-modulated pedal path.
5. **UI (`src/vehicle/params.ts`, `src/ui/panel.ts`, `index.html`, `src/main.ts`, `src/ui/touchControls.ts`).** New params `transferMode` (select) and `aidHdc` (toggle). Panel controls are gated by capability. The HUD gets a transfer badge, HDC and "ESP OFF" indicators and a transient Spanish notice. The `L` key and a touch chip are added.
6. **Audio (`src/audio/gameAudio.ts`).** The synth spec is generalised (harmonics, sub-order, filter, rock fade, loop mix). The Jimny gets a 2nd-order inline-4 layer over the existing 4-cylinder loop, re-mapped to the 2nd order.
7. **Visual (`public/assets/cars/jimny_*.glb`, `src/render/sportBody.ts`, `src/render/carMesh.ts`).** An original model built procedurally in Blender through MCP and exported under a dimension, no-logo, flat-material contract, plus a three.js procedural fallback builder `'jimny'`.
8. **Verification.** Kwid golden first. J1–J27 in `scripts/physics-smoke.ts`, a Jimny workload in `scripts/zero-alloc-workload.ts`, launch/touch suite extensions and an offline audio probe.

## 2. Data model (`src/vehicle/cars.ts`)

### 2.1 New and extended types

```ts
export type CarId = 'sport' | 'offroad' | 'kwid' | 'jimny';

export interface TravelSpec {          // per axle; legacy = the suspension.ts constants
  bump: number; droop: number;         // hard limits of wheel travel s [m]
  bumpStopStart: number; droopStopStart: number;
  stopStiffness: number;               // N/m² (quadratic)
}
export interface RigidAxleSpec {       // null = independent corners (today)
  axleMass: number;                    // whole unsprung assembly incl. wheels/brakes/housing [kg]
  rollInertia: number;                 // about the axle centre, longitudinal axis [kg·m²]
  springBase: number;                  // lateral spacing of the coil seats [m] (< track)
  housingDrop: number;                 // diff-housing bottom below the axle centre [m]
  housingX: number;                    // lateral offset of the housing [m]
}
// CarSuspensionData gains:
//   travel: { front: TravelSpec; rear: TravelSpec };           // LEGACY_TRAVEL for the 3 cars
//   rigid: { front: RigidAxleSpec | null; rear: RigidAxleSpec | null };  // LEGACY_RIGID = {null,null}

export interface DifferentialSpec { front: number; rear: number }  // lockFactor; LEGACY_DIFF = 0.35/0.35

export interface TransferRange { ratio: number; efficiency: number }
export interface TransferSpec {        // CarSpec.transfer: TransferSpec | null
  high: TransferRange;                 // 4H (and 2H) — ratio 1.000
  low: TransferRange;                  // 4L — ratio 2.002
  onTheFlyMaxSpeed: number;            // 2H↔4H [m/s] (100 km/h)
  lowShiftMaxSpeed: number;            // into/out of 4L [m/s] (1 km/h)
  espOffInLow: boolean;                // R42
  tcsTorqueCutInLow: boolean;          // R41 (false: brake-only in 4L)
  idleGovernorInLow: boolean;          // R21
}
// EngineSpec gains: idleGovernor: { maxThrottle: number; gain: number } | null  (legacy null)
// TireSpec gains:   surfaceGrip: { dirt: number; grass: number } | null       (legacy null)
// AidsSpec gains:   hdc: { targetHigh; targetLow; maxSpeed; minSinGrade; kp; ki; iMax; brakeMax; slipCap } | null
// CarSpec gains:    chassis: { translationalMass: 'sprung' | 'total' }        (legacy 'sprung')
// EngineAudioSpec.synth gains optional: harmonics, oddEmphasis, subRatio, filterBase,
//                   filterPerRpm, rockFadeRpm, loopMix — defaults = today's constants
```

The legacy values are exported constants (`LEGACY_TRAVEL`, `LEGACY_RIGID`, `LEGACY_DIFF`), shared by reference by the Tesla, the 4x4 and the Kwid (Kwid design §2.2 pattern).

### 2.2 Jimny data (summary; derivations in §3–§7)

| Field | Value | Basis |
|---|---|---|
| mass / frontShare / comHeight | 1095 kg / 0.55 / 0.65 m | R24, R25; research (H / L / L) |
| wheelbase / track | 2.25 / 1.40 m | R24 (1.40 is within ±2 % of both 1.395 and 1.405) |
| wheelRadius | 0.3465 m (loaded ≈ 0.335 m via `tireVertStiff` ≈ 190) | R26 |
| rigid front / rear | axleMass 97 / 88 kg; rollInertia 38 / 34 kg·m²; springBase 0.95 m; housingDrop 0.125 m; housingX +0.12 / 0 | estimates: wheels 2 × 22 kg, hubs/brakes, housing, shafts. 0.125 = 0.335 − 0.21 (R29) |
| unsprungFront / unsprungRear | 48.5 / 44 kg per corner (= axleMass/2) | consistency with `buildCornerDefs` static loads |
| travel front / rear | bump 0.10 / 0.11, droop −0.11 / −0.13, stops at 0.07 / −0.08 (rear 0.08 / −0.10), k 3.2e6 | first estimate; calibrated against J12 (R31) |
| kinematics front / rear | motionRatio 1.0 (coil on the axle), slope 0, camberStatic 0, camberGain 0 (unused by rigid corners), rollCenter 0.45 / 0.48 m, antiGeometry 0.25 / 0.35 | Panhard/3-link height; trailing-link anti-squat |
| springs / dampers / ARB | fSpring 20, rSpring 18 N/mm; fArb 0, rArb 0 (none published) | ride ≈ 1.42 / 1.50 Hz (§3.8) |
| inertia [pitch, yaw, roll] | [880, 950, 330] kg·m² (sprung 910 kg box estimate × 0.75) | §3.8 |
| dragArea / liftArea | 1.26 m² start (stand-in up to ≈ 1.40 allowed, ADR, D20) / −0.15 | R11; research top-speed check |
| differential | front 0, rear 0 (open) | R23 |
| transfer | high {1.000, 1.0}; low {2.002, 0.97}; 100 km/h; 1 km/h; espOffInLow true; tcsTorqueCutInLow false; idleGovernorInLow true | R12–R21, D21 |
| engine | curve §4.1; idle 800; limiter 6400; overrev 150; engineBrakePerKrpm 11; inertia 0.19; declutchOnBrake true; idleGovernor {maxThrottle 0.5, gain 2.0} | R2–R4, R9, R21 |
| gearbox | ratios 4.425/2.304/1.674/1.190/1.000; R 5.151; final 4.090; efficiency 0.86; shiftUp [2200, 6100]; shiftDown [1200, 2600]; hysteresis 500; cooldown 0.6; cut 0.2 + ramp 0.1; reverseCut; cruiseUpshift 0.25; loadAwareUpshift | R5–R8; the Kwid map pattern (`cars.ts:403-418`) |
| brakes | maxTorque 5000, shareFront 0.34 (68 % front), shareRear 0.16, handbrake 1800 | R38, R39 |
| tire | muLongScale 1.10; surfaceGrip {dirt 1.18, grass 1.22} | R34 (A/T) |
| preset | tireMu 0.78, tireVertStiff 190, tireVertDamp 750, steerLock 33°, enginePower 1.0, aids ABS/TC/ESP 1, aidHdc 0, transferMode 0 | R33, R34, R45 |
| chassis.translationalMass | `'total'` | §3.7 |
| aids | ABS as Kwid; TCS brakeGain 6000, brakeMax 1500 (brake LSD), slip 0.12; ESP muRef 0.72, understeer gradient measured in T-calibration; HSA as Kwid (2 s); HDC §6.3 | R40–R44 |
| engineAudio | rpmIdle 800, rpmMax 6400, rateMin 800/1800, rateSpan 5600/1800, cutDuck 0.55, synth §7 | R56–R58 |
| hud | tach 800–6400, redZone 6000 | R59 |
| visual | bodyBuilder `'jimny'`, wheelStyle `'steel-lugs'`, paint Jungle Green (sRGB from the model's `Paint` material), blackRoof `false` (§16), shellChain `[{loader: 'loadJimnyShell', attach: 'fitted'}]` | §9 |
| name / badge / blurb | "Jimny" / "🚙 Jimny · 4x4" / the R61 Spanish copy | R61 |

## 3. Rigid-axle model (R27–R31, R37)

### 3.1 State and equations

Each rigid axle *a* has `z_a`, `ż_a` (heave of the axle centre along body up, the same sign convention as `s`) and `φ_a`, `φ̇_a` (axle roll relative to the body). These live in a preallocated `Float64Array(8)` on `Vehicle`. Wheel travel for corner *i* at lateral position `x_i = ±t/2` is:

```
s_i = z_a + x_i·φ_a        ṡ_i = ż_a + x_i·φ̇_a
```

The coil seat on that side sits at `x_s = ±b/2` (b = `springBase`), so spring and damper deflection is `s_i^seat = z_a + x_s·φ_a`. Per corner:

- `F_sus,i = k·(s_i^seat + preload) + staticLoad + damper(ṡ_i^seat) + stop_i(s_i) + arb·(s_i − s_j)`;
- `Fz_i` = tyre vertical force (same expression as today: penetration, `tireVertStiff`, `tireVertDamp`, soft-ground multiplier).

Axle equations (semi-implicit Euler, the same convention as the corner equation at `:968`):

```
z̈ = (ΣFz_i − ΣF_sus,i + F_housing,up)/m_a − g + mean(aBase_i)
φ̈ = (Σ x_i·Fz_i − Σ x_s,i·F_sus,i)/I_a + (aBase_L − aBase_R)/t
```

`stop_i` and the ARB act at the wheel (`x_i`); springs and dampers act at the seat (`x_s`). Afterwards `s_i`, `ṡ_i` and `sddot` are written back to both `cornerStates`, so telemetry, render interpolation (`:679, :707`) and the visual read the same fields as today.

Coaxial wheels, axle roll and the narrower spring base (R27a, b, f) follow by construction. One unsprung body with roll inertia (R27d) is the state above. The roll centre (R27e) is `kin.rollCenter` at the existing force-application site.

### 3.2 Where it runs: vertical pre-pass plus a corner branch

- **Pre-pass.** Before the corner loop (after the brake/axle parameter hoist at `:874-887`), `stepRigidAxles(dt, q)` runs for each axle with `rigid !== null`. For each of its two corners it computes `pWheel` (from the pre-step `s`), `vAttach` / `aBase` (and updates `c.vAttachPrev`), the surface slot (memo, E3-S2), `groundY`, the tyre vertical force and `F_sus,i`. It integrates the axle, applies the travel clamp (§3.5), and stores `fTz`, `F_sus`, `groundY` and the contact flag into per-corner scratch fields (`Float64Array(4)` each).
- **Corner loop.** `const rigid = c.rigid` (a baked boolean field on the corner def). `if (!rigid)` runs **the existing statements verbatim** (spring, damper, stop, ARB, vertical tyre, unsprung integration, clamp, `camberAt`). `else` reads the stored `fTz`, `F_sus` and `groundY`, sets `st.camber` per §3.3, and continues into the shared tangential part (steer, slip, tyre forces, spin, application). `pWheel` and `vWheel` are recomputed at the loop top as today (post-integration `s` for rigid corners). That is a consistent semi-implicit ordering for the new path only.
- **Force on the body.** The body receives `F_sus,i` along body up at the **coil seat** (`hardpoint.x = ±b/2`; `suspension.front.lateral = 0.475`). That is the existing application code at `:1074-1078` with the rigid corner's hardpoint.

For the Tesla, 4x4 and Kwid, `rigid === false` on every corner. The only added instruction is one predictable branch on a constant boolean, and the arithmetic sequence is unchanged, which keeps them bit-exact (§10).

### 3.3 Camber (R27a, c)

Body-relative camber for a rigid corner is `camber_i = camberStatic − atan((s_i − s_j)/t)`: the compressing wheel tilts its top inward, the other outward, and the two stay parallel. The **tyre** receives road-relative camber, `camber_i + side_i·ρ`, where `ρ = asin(rightWorld · groundNormal)` is the body roll over the contact normal. ρ is computed once per step only when the car has a rigid axle. On flat ground in a corner, `camber_i ≈ −ρ_rel` cancels the body roll, so road-relative camber stays near 0 (J11 asserts ≤ 0.5°). Legacy corners keep passing body-relative `camberAt` (unchanged).

### 3.4 Steering

Front steering stays the existing Ackermann (`:983-993`). Bump steer and Panhard lateral scrub are not modelled (§11).

### 3.5 Travel limits and stops (R30)

`stopForce(s)` gains a per-corner twin `stopForceFor(s, travel)` with the same expression shape (`x = s − start; k·x·|x|`). Independent corners call it with the `LEGACY_TRAVEL` values: the same doubles in the same operations, so results are bit-identical. Clamping:

- **Independent corners:** the existing clamp against `c.bump` / `c.droop` (legacy values).
- **Rigid axles:** after integration, if a wheel exceeds its limit, the clamp pivots the axle about the **other** wheel, re-solving `z` and `φ` so the offending wheel sits on the limit while the other wheel's `s` is preserved. The velocity component into the limit is zeroed (`ṡ_i = 0`, `ṡ_j` preserved). If both wheels exceed, `z` is clamped and φ kept.

Initial Jimny travel is front +0.10/−0.11 and rear +0.11/−0.13. Calibration target J12: front lift 300–420 mm, rear 380–500 mm. A ramp lift is roughly the sum of front and rear relative articulation plus tyre deflection. Stops engage about 30 mm before each limit.

### 3.6 Axle-carried contacts (R29)

Per rigid axle, a housing point at body-frame `(housingX, yStatic + z_a − housingDrop, axleZ)` is rotated by `φ_a` about the axle centre (only `housingX ≠ 0` moves) and transformed to world. It uses the existing penalty contact expression (`BODY_K`, `BODY_C`, `BODY_FMAX`, terrain normal):

- the normal force's component along body up feeds `F_housing,up` in the axle heave equation;
- the tangential friction goes to the chassis accumulators, as body contacts do;
- `applyObstacleContacts` is called for the housing point, so rocks hit the differential.

The Jimny's body-fixed `chassisContacts` encode the frame and bumper low points:

- **Approach 37° / departure 49°:** bumper corners at overhangs ≈ 0.60 / 0.63 m (front/rear split estimated; the sum of 1.23 m is exact) are placed on those lines from the tyre contact patches.
- **Breakover 28°:** mid-wheelbase frame clearance h = (L/2)·tan 14° = 0.28 m.

J13 checks the geometry. Cars without rigid axles have no housing points.

### 3.7 Translational mass (data-gated physics fix)

For rigid-axle cars the links carry the axles horizontally with the body, so the axle mass belongs to the body's horizontal inertia. With `chassis.translationalMass === 'total'`, the integration splits the accumulated force: the component along body up is divided by `sprungMass` (the axle heave is separate) and the rest by `mass`. `'sprung'` keeps the legacy single expression (Tesla, 4x4, Kwid: bit-exact). Without this the Jimny would accelerate and brake about 20 % too hard (1095/910), and every performance band would need compensating fudges (Kwid design §0, §11). ADR D24.

### 3.8 Derivations (first estimates, calibrated in implementation)

- **Ride.** Front sprung per side = (1095·0.55 − 97)/2 ≈ 252 kg. With the coil on the axle (MR 1) and 20 N/mm, f = √(20000/252)/2π ≈ 1.42 Hz. Rear: (1095·0.45 − 88)/2 ≈ 202 kg at 18 N/mm gives 1.50 Hz (R32 bands 1.1–1.5 / 1.2–1.7). Aftermarket stock-height coils (25.5 / 22 N/mm, research L) would give 1.59 / 1.66 Hz.
- **Roll.** The coil roll stiffness per axle is k·b²/2: 20000·0.95²/2 ≈ 9.0 kN·m/rad front and 8.1 rear, 17.1 total. The roll moment at 0.4 g is 910·3.92·(0.65 − 0.46) ≈ 680 N·m, giving ≈ 2.3° (≈ 5.7°/g) before tyre compliance, about 1.1–1.3 × the Kwid's 5.3°/g. If J14 needs more, the lever is `springBase` (0.90) or roll-centre height. A damper on the seat path gives ζ ≈ 0.3/0.5 with fBump ≈ 1900 and fRebound ≈ 3000.
- **Axle roll mode.** Tyre roll stiffness ≈ k_t·t²/2 = 190e3·0.98 ≈ 186 kN·m/rad; I_a ≈ 38 kg·m², so about 11 Hz, well below the 150 Hz Nyquist of the 300 Hz step. Heave/hop is about √((2·190e3 + 2·20e3)/97)/2π ≈ 10.5 Hz.
- **Steering lock.** Kerb-to-kerb 10.0 m means outer-front edge radius 5.0 m and centreline radius 4.9 m. With L = 2.25 and t/2 = 0.70, the bicycle radius is ≈ 3.65 m, so δ ≈ 31.6°. Start `steerLock` at 33° (the Kwid needed +2° over geometry for slip) and calibrate with J15. The real car allows about 35.8° (4 turns, 20.1:1).
- **Inertias.** Sprung 910 kg box (L 3.48, W 1.645, H 1.72) × 0.75 gives pitch ≈ 860, yaw ≈ 840 and roll ≈ 320. The table rounds to [880, 950, 330] because the engine and frame sit long and low, raising yaw.

## 4. Driveline: transfer case, centre lock, low range, idle governor (R12–R22)

### 4.1 Engine curve (R2–R4)

`[800, 88], [1500, 98], [2000, 106], [2500, 113], [3000, 120], [3500, 126], [4000, 130], [4500, 129], [5000, 127], [5500, 124], [6000, 119.4], [6400, 108], [6800, 80]` gives:

- peak 130 N·m @ 4000 rpm;
- 75.0 kW @ 6000 rpm;
- T(2000)/T_peak = 0.815;
- P_max = 75.0 kW (≤ 78.75);
- limiter 6400.

The parts below 3000 rpm may move ±5 % in calibration (J3), as the Kwid's did (D20 note).

### 4.2 Transfer state and the effective final drive

- **State.** `Vehicle.transferMode` (0 = 2H, 1 = 4H, 2 = 4L) exists only when `spec.transfer !== null`.
- **Requests.** `Vehicle.requestTransfer(mode): TransferResult` is called from cold paths only (key, touch, panel). It returns `ok | refused-speed-4wd | refused-speed-low`, checking `|v| < onTheFlyMaxSpeed` (2H↔4H) or `|v| < lowShiftMaxSpeed` (any change touching 4L).
- **Drivetrain hook.** On acceptance, `Drivetrain.setTransfer(ratio, efficiency)` rewrites the stored effective final drive (`gearbox.finalDrive × ratio`) and the efficiency multiplier. This happens on the event, not per substep.
- **Legacy path.** Cars without a transfer never call it and keep `finalDrive` exactly as configured.
- **Mode lifecycle.** `setCar` resets the mode to 2H (R19); `reset()` keeps it.

### 4.3 Drive split and the centre lock (R13, R14)

`frontShare` in `step` becomes `transfer === null ? P.driveBias : (mode === 0 ? 0 : 0.5)`. The legacy expression is `P.driveBias` read exactly as today. The 0.5 pre-split only seeds the torque. The **centre-lock projection** runs after all four wheels' spin integration (after the corner loop, before body integration), only when `transfer !== null && mode > 0`:

```
I_F = iw_FL + iw_FR ;  I_R = iw_RL + iw_RR            (iw incl. reflected inertia share, :1046)
ω_F = (ω_FL + ω_FR)/2 ; ω_R = (ω_RL + ω_RR)/2
ω_c = (I_F·ω_F + I_R·ω_R)/(I_F + I_R)
ω_FL += ω_c − ω_F ; ω_FR += ω_c − ω_F ; ω_RL += ω_c − ω_R ; ω_RR += ω_c − ω_R
```

This is a momentum-conserving velocity constraint on the **differential carriers**: the left/right differences, which the open axle differentials allow, are preserved. Torque reaches whichever axle can react to it, and the front/rear mean speeds are equal by construction (J7 checks within 1 %). **Wind-up (R14)** emerges because the front axle travels a larger radius than the rear in a turn: locked carrier speeds force longitudinal tyre slip of opposite sign front and rear, which shows up as extra torque to hold speed (J7 ≥ 1.10×). There is no torsional compliance state, so no stiff mode is added. The iw values are recomputed in the projection with the same formula as `:1046` (scalars, no allocation).

### 4.4 Low range and reverse (R8, R20)

Overall ratios come from the effective final drive: 1st low = 4.425·4.090·2.002 = 36.23; reverse low = 5.151·4.090·2.002 = 42.18. J1/J6 read them back as rpm ÷ wheel rpm. Reflected engine inertia scales with the square (0.19·36.23² ≈ 249 kg·m² in 1L). It enters the implicit spin denominator as today, which only makes the wheels stiffer and more stable.

### 4.5 Idle governor (R21)

- **Data and drive-intent latch.** `EngineSpec.idleGovernor` (Jimny {maxThrottle 0.5, gain 2.0}) is enabled only while `transfer.idleGovernorInLow && mode === 2`. The latch `driveIntent` (a scalar on `Drivetrain`) is:
  - set when throttle > 0.05 and not reversing;
  - cleared when brake > 0.05, when reversing, or when the transfer leaves 4L.
- **Governor law.** While latched, in a forward gear, with throttle < governor demand: `thrGov = min(maxThrottle, gain·max(0, idle − rpmRaw)/idle)` and `throttleEff = max(throttle, thrGov)`.
- **Equilibrium.** In 1L on flat ground, rolling resistance ≈ 150 N needs `thrGov ≈ 0.019`, so rpmRaw sits about 1 % under idle: 2.77 km/h (band 2.4–3.2).
- **Grades.** On a 40 % grade the 0.5 cap supplies about 44 N·m of crank torque, which is enough to hold a crawl.
- **Shift and reverse interplay.** The auto-box stays in 1st (rpm < the throttle-0 downshift threshold 1200, already in 1st). After a brake stop the latch is clear, so the car stays still, and holding the brake still selects R through the existing selector (`:798-804`), unaffected.
- **Static lock.** The static-friction lock (`:1063-1070`) does not fire while the governor drives (`driveTorque > 1e-3`).
- **Descent.** `engineBrakePerKrpm` 11 gives ≈ 25 N·m at 2300 rpm. At a 30 % grade in 1L that holds under 8 km/h (≈ 28 N·m needed at 8 km/h), calibrated by J9.

### 4.6 Climbing (R22)

On 40 % dirt (μ_eff ≈ 0.6·0.78·1.18 ≈ 0.55 > 0.40 = tan 21.8°): 4H and 4L have four-wheel grip and climb. 2H puts only the rear axle (≈ 45 % static, ≈ 55 % on the grade) on 0.55, giving ≈ 0.30 < 0.40, so it fails. In 4H 1st the wheel torque is 130·18.1·0.86/0.335 ≈ 6.0 kN against ≈ 4.0 kN of grade load, so climbing is traction-limited only.

## 5. Per-car differential and tyre surface response (R23, R34)

- **Differential.** The four `splitAxleTorqueInto` calls (`:830-860`) pass `this.diffFront` / `this.diffRear` as `lockFactor`. These are baked on `setCar` from `spec.differential`: legacy 0.35, which equals the default parameter, so the call is bit-identical; Jimny 0, an open differential. The engine-brake split uses the same factors.
- **Surface grip.** At the μ site (`:900-904`), `if (this.surfaceGrip !== null)` multiplies `cfg.mu` by `surfaceGrip[kind]` (dirt/grass; 1 otherwise). The `null` branch keeps the existing single expression.

## 6. Aids: brake LSD, ESP in 4L, HDC (R40–R47)

### 6.1 Brake LSD (R41)

- **Reuse.** The existing TCS brake path already brakes any driven wheel whose slip exceeds the threshold, independently per wheel. With open differentials it acts as a brake LSD.
- **Jimny gains.** `brakeGain` 6000 and `brakeMax` 1500 N·m, because 1L wheel torque reaches about 1 kN per wheel.
- **Driven-wheel set.** `preDrive` receives the effective `frontShare` (0 or 0.5), so in 4H/4L all four wheels are candidates.
- **Low range.** New `aids.lowRange` flag set by `Vehicle` when mode is 2. With `tcsTorqueCutInLow === false`, the TCS torque factor is held at 1 in 4L (brake-only, keeps momentum).
- **Teeth.** With `aidTcs` 0, open differentials send equal torque to the unloaded diagonal wheels and the car sits (J10).

### 6.2 ESP in 4L (R42)

When `espOffInLow && lowRange`, the ESP branch in `preDrive` and `wheelBrake` is skipped (state decays as when toggled off). ABS and TC still run. Telemetry `espSuspended` drives the static "ESP OFF" HUD flag.

### 6.3 Hill descent control (R44)

`aids.hdc` (Jimny): targetHigh 10/3.6, targetLow 5/3.6, maxSpeed 25/3.6, minSinGrade 0.03, kp 0.35 /(m/s), ki 0.25, iMax 0.4, brakeMax 0.6 (pedal-equivalent), slipCap 0.10.

- **Engagement.** Armed (`P.aidHdc`) AND mode ≥ 1 AND `|v| < maxSpeed` AND moving downhill (`sinGrade` along the velocity < −minSinGrade) AND throttle < 0.05 AND brake < 0.05.
- **Control law.** `hdcPedal = clamp(kp·e + ki·∫e, 0, brakeMax)` with e = |v| − target; anti-windup; reset when disengaged.
- **Brake path.** `Vehicle` uses `max(input.brake, hdcPedal)` for `brakeBase` **only when `aids?.hdcSpec !== null`**; the other cars keep the existing expression. The demand therefore goes through ABS modulation.
- **Below the ABS floor.** ABS has a `minSpeed` floor of 1.39 m/s, under the 5 km/h 4L target, so HDC also caps its own per-wheel demand when |κ| > slipCap (no lock at crawl, J22).
- **Driver override.** Throttle or brake input disengages HDC immediately (driver override).

### 6.4 Hill hold (R43)

The Kwid HSA is unchanged (2 s, 5 %). For the Jimny it works in every mode. The hold torque is scaled to mass: 1095·g·0.45·0.3465 ≈ 1680 N·m total, so `holdTorque` is 1700.

### 6.5 Defaults and indicators (R45, R46)

- **Preset.** aidAbs/aidTcs/aidEsp 1, aidHdc 0.
- **Telemetry.** New fields: `hdcActive` (an "intervening" timer like the others), `espSuspended` and `transferMode`.
- **Other cars.** The Kwid's `aids.hdc` is `null` (unchanged behaviour); the Tesla and 4x4 keep `aids === null` (R47).

## 7. Audio synthesis (R56–R58; D21: no new recordings)

- **Generalised synth spec.** Fields with defaults equal to today's constants:
  - `harmonics` (default `FIRING_HARMONICS`) and `oddEmphasis` (1.15);
  - `subRatio` (1/3: the sub-order oscillator at `fFire·subRatio`);
  - `filterBase` 600 and `filterPerRpm` 0.6;
  - `rockFadeRpm` 3000;
  - `loopMix` 1 (a multiplier on the recorded loop's gain).
  
  The Kwid spec omits them, so its per-frame values are the same doubles as today.
- **Wave per car.** The `PeriodicWave` is built per car spec on first use and cached in a cold `Map`. `setCar` calls `oscFire.setPeriodicWave(cached)` only when the wave differs (cold path; the rig is still built once).
- **Jimny synth.** `order 2`; `halfOrderMix 0` (no 0.5/1.5 content); harmonics `[1, 0.6, 0.3, 0.45, 0.15]` with `oddEmphasis 1.0` (even firing; the 2nd harmonic of the 2nd order is the 4th crank order, giving the inline-4 buzz under load); `rockDepthIdle 0.08` (smooth idle); `filterBase 450`; `filterPerRpm 0.75` (opens harder near the limiter, the "strained hum"); `gain 0.8`; `loopMix 0.55`.
- **Base loop.** `engineLoop` is `'engine_kwid_loop'` (a CC0 4-cylinder recording, already loaded or lazily fetched per D12, **zero new payload**). It is re-mapped to the 2nd order: rate = rpm/1800, so `rateMin = 800/1800` and `rateSpan = 5600/1800`. The Kwid maps the same loop to the 1.5 order.
- **Distinctness.** It comes from: no half-orders; a 2nd- versus 1.5-order fundamental (100 vs 75 Hz at 3000 rpm); a different spectral tilt and filter; synth-dominant mixing.
- **Fallback.** If the listening review still finds it too close, set `loopMix` to 0 (pure synthesis); that is a data change only.
- **Spectral probe (R57).** A pure `buildSynthChain(ctx: BaseAudioContext, spec, dest)` is factored out and used by both `ensureSynth` and a test-only `__sim.audioProbe(carId, rpm)`. The probe renders 1 s on an `OfflineAudioContext` in the page, runs a small DFT over 20–400 Hz and returns the peak frequency. Launch-check asserts Jimny @ 3000 rpm → 100 ± 5 Hz and Kwid → 75 ± 5 Hz.

## 8. HUD, panel, input and touch (R15–R19, R45–R46, R59–R61, R63, R69)

### 8.1 HUD (`index.html`, `src/ui/panel.ts`)

- **Gear line.** `MARCHA <b id="gear">1</b> <span id="transfer" hidden>2H</span> · <span id="rpm">`. Text is taken from the precomputed `['2H', '4H', '4L']` and written only when the mode changes.
- **Aid indicators.** `#aids` gains `<span id="aid-hdc">HDC</span>` (shown while intervening) and `<span id="aid-espoff">ESP OFF</span>` (static while `espSuspended`).
- **Notice.** `#hud-notice` is a transient Spanish line (2.5 s), written from the cold request path:
  - "Reduce a menos de 100 km/h para cambiar la tracción";
  - "Detén el vehículo para engranar o soltar la reductora (4L)".
  
  On phone it sits top-centre, clear of `#touch-controls`.
- **Tach.** The tach uses the Kwid R38 mechanism (`hud` data).

### 8.2 Input (`src/main.ts`)

`if (input.consumePress('KeyL')) cycleTransfer();` sits next to `KeyV` (`:571`). `cycleTransfer()` requests `(mode + 1) % 3`. On refusal it shows the notice and leaves the mode. On success it syncs the `transferMode` param without echo; a guard flag prevents listener recursion. It is a no-op when `spec.transfer === null`. The help overlay gains "L — tracción 2H / 4H / 4L".

### 8.3 Params and panel (`src/vehicle/params.ts`, `src/ui/panel.ts`)

- **New `ParamSpec` fields.** `kind: 'select'` with `options: string[]`, and `capability?: 'aids' | 'transfer' | 'hdc' | 'noTransfer'`.
- **New params.**
  - `transferMode` (select, def 0, options "2H"/"4H"/"4L", label "Tracción", group "Tren motriz", capability `transfer`);
  - `aidHdc` (toggle, def 0, label "Control de descenso (HDC)", group "Ayudas a la conducción", capability `hdc`).
- **Existing params.** `driveBias` gets capability `noTransfer`; the three aid toggles get `aids` (replacing the ad-hoc `aidPanelEls`, same behaviour).
- **Visibility.** `setCar` toggles visibility per capability from car data (cold).
- **Physics reads.** The physics never reads `P.transferMode` in the step; the panel change routes through `requestTransfer` like the key.

### 8.4 Touch (`src/ui/touchControls.ts`)

- **Chip.** `TOUCH_CONTROL_KEYS` gains `'transfer'`, a `.tc-chip` in the `tc-sys` row labelled with the current mode. It calls `TouchActions.onTransfer` (wired to `cycleTransfer`).
- **Visibility.** A capability gate (`setCapabilities({ transfer: boolean })`, cold on car switch) hides it for cars without a transfer.
- **E2E snapshot.** `__sim.touch()` reports the gate, so `check:touch` derives the expected visible set (canonical set minus sensor/tilt gating minus capability gating). It also asserts that the chip's rect does not intersect the steer/pedal/handbrake rects (RNF-05), and that the chip is hidden on desktop.

### 8.5 Garage

`CAR_ORDER` gains `'jimny'`, so the menu, the `V` cycle and the badge follow from the roster (D10, D11).

## 9. 3D model pipeline (R48–R55)

### 9.1 Authoring: Blender via MCP, procedural first

- **Build script.** The Jimny is modelled **procedurally** with `execute_blender_code` from a checked-in, deterministic build script, `scripts/jimny_build.py`. Re-running it rebuilds the scene from scratch. The `.blend` lives in `modeling/cars/jimny.blend` (outside `public/`, never in `dist/`, D12).
- **Why procedural over `generate_3d`:**
  - clean quad-based topology with controlled bevels;
  - exact dimensions from the research table;
  - named material zones (paint, black plastic, glass, lamps, roof), which make the colour and the optional black roof a material swap;
  - no third-party or generator licence ambiguity (R50);
  - no credits spent.
  
  `generate_3d` is not used for shipped geometry.
- **Feedback loop.** Each build step is checked with `look` (front, ¾, side, rear) against the R49 cue list. Stakeholder screenshots come at the end.

### 9.2 Modelling plan

The build runs in the game frame: X = width, Y = up, Z = forward, origin at the settled CoM. The ground is at `y = −(settled CoM height)`, ≈ −0.65.

1. **Blueprint.** Box guides for length 3.48 (3.645 with spare), width 1.645, height 1.72, wheelbase 2.25, tracks 1.395/1.405, overhangs ≈ 0.60/0.63, and the 37°/28°/49° lines.
2. **Body.** A two-box shell from a bevelled cube with inset side panels: flat sides with a slight tumblehome, an upright windscreen (≈ 18° rake), a flat roof with **drip rails** (extruded edge strips), and a clamshell bonnet (a separate shallow-wedge panel with a shut line).
3. **Front.** Two **round headlamps** (cylinders with an inset lens and reflector disc) in body-colour pods. A black grille panel with **five vertical slot cut-outs** (boolean, then cleanup). A black bumper with a skid plate.
4. **Flares and bumpers.** **Black flares** are extruded arch outlines with thickness, sized for the full articulation (arch top ≥ hub + r + bump + 25 mm). Black front and rear bumpers; **rear lamps set into the rear bumper**.
5. **Doors and glass.** 3-door shut lines (one side door per side). A **side-hinged rear door** panel with hinge blocks. Glass as separate flat dark material.
6. **Spare.** A full-size spare (the same tyre mesh as the wheels) on the rear door with a **half cover** (black disc segment).
7. **Wheels (`jimny_wheels.glb`).** A 15" steel wheel with lugs, plus a 195/80 R15 **A/T tyre** with modelled tread blocks (two staggered rows plus shoulder lugs) and tall sidewalls. Node names are `Wheel_FL/FR/RL/RR` and `Hub_*` as in the Kwid contract.
8. **No branding.** No text, no logos, no emblems (R49).

### 9.3 Export contract and budget (D19 pattern)

- **Export.** `scripts/jimny_export.py` (headless Blender, mirroring `scripts/kwid_wheels_export.py`) exports `jimny_body.glb` (all meshes except `Proxy_*`, normals, no UVs, no textures, flat materials) and `jimny_wheels.glb`.
- **Budget.** Body ≤ 50 k triangles; ≤ 8 k triangles per wheel (A/T tread); **total payload ≤ 1.6 MB**, target ≈ 1.1 MB like the Kwid's 834 + 250 KB. `KHR_mesh_quantization` is allowed if needed (GLTFLoader supports it natively); there is no Draco (no decoder in the bundle).
- **Materials.** Named materials `Paint` (Jungle Green, sRGB recorded in `cars.ts` `visual.paint`), `Roof` (exported in Paint colour; the loader recolours it black when `visual.blackRoof` is `true`, decided at functional review), `Black`, `Glass`, `Lamp`, `LampRed`, `Rim`, `Tyre` and `AxleBlack`.
- **Validator inspection.** Node and material names, the bounding box against R48 ±3 %, the absence of any text or emblem node, and the payload size.

### 9.4 Runtime

- **Loader.** `sportBody.ts` gains `loadJimnyShell(wheelRadius)`. It is a thin call into a generalised `loadFittedShell(bodyUrl, wheelsUrl, wheelRadius)` extracted from `loadKwidShell`; the Kwid wrapper keeps identical behaviour and URLs.
- **Attach kind.** A new attach kind `'fitted'` maps to the same attach routine (`attachKwidShell` renamed `attachFittedShell`, with `'kwid'` kept as an alias so Kwid data and the launch fixture are untouched).
- **Lazy load.** Loading follows D12: per-car promise cache, nothing fetched at boot unless the Jimny is active, zero re-fetch on repeat switches.
- **Procedural fallback (R55).** `bodyBuilder: 'jimny'` in `carMesh.ts` builds a three.js procedural Jimny from boxes and cylinders with the R48 proportions and cues 1–5 and 8. That covers the round lamps, five-slot grille, black flares and bumpers, and the spare on the rear door. It is shown until the shell attaches, and kept if loading fails (null return, no console error, the `sportBody.ts` catch pattern).
- **Visual axles.** Wheels follow `st.s`, `st.steer` and the rigid camber of §3.3, so each pair stays coaxial with no carMesh change beyond the arch radius (`archR`) and the travel range used by the "Visual sincronizado" smoke.
- **Launch fixture.** `CAR_MODEL_URLS` gains `jimny: ['/assets/cars/jimny_body.glb', '/assets/cars/jimny_wheels.glb']`.

### 9.5 Visible rigid axles (stakeholder resolution 2026-12-08)

Both rigid axles are drawn under the Jimny: an axle tube between the hubs and the differential housing (the "pumpkin"), so articulation is visible. This is **render only**; the physics is unchanged.

- **Geometry.** The meshes live in `jimny_wheels.glb` as `Axle_F` and `Axle_R`. Each is one node holding the tube (radius ≈ 0.04 m front, 0.045 m rear, from hub to hub minus the wheel offset) and the housing. The housing is a squashed sphere plus a cover, centred at `housingX` (+0.12 front, 0 rear) with its bottom at `housingDrop` 0.125 below the axle centre, so it matches the §3.6 physics contact. The node origin is the axle centre on the hub line. Material: `AxleBlack` (dark grey satin). Budget ≤ 1.5 k triangles per axle, inside the §9.3 wheel-file share.
- **Pose, per frame, zero allocations.** From the interpolated left and right hub positions that the wheel pivots already use (render `s` per corner):
  - the node position is the midpoint of the two hubs;
  - the rotation about the body's longitudinal axis is `atan2(y_L − y_R, x_L − x_R)`, the axle roll relative to the body.
  
  It reuses class temporaries in `carMesh.ts`. The tube does not steer; the front knuckles steer on the wheel pivots as today. Because the wheel pairs are coaxial by construction (§3.1, §3.3), the tube ends stay on the hubs through full articulation.
- **Gating.** The axle nodes attach only when the car data declares `suspension.rigid` on that axle (capability, D10). The Tesla, 4x4 and Kwid build no axle nodes and pay no per-frame cost.
- **Fallback.** The `'jimny'` procedural builder (§9.4) adds two cylinders and two spheres with the same pose code, so the articulation also shows before or without the GLB.
- **Checks.** The asset inspection checks `Axle_F`/`Axle_R` and the housing-bottom offset (±5 mm vs `housingDrop`). The "Visual sincronizado" smoke asserts that the tube ends stay within 5 mm of the hub centres at the J12 full-articulation pose. A low-camera `shot_car.mjs` frame on the J12 ramp goes into the functional-review set.

## 10. Parity strategy and determinism (R64–R66)

1. **Task 1, before any `src/` change: Kwid golden.**
   - Extend `--capture-parity` to the Kwid with the same six sequences on flat and world terrain, plus the K20 gauntlet hash list.
   - Write it to a new `scripts/fixtures/e2s8-parity.ts` (`E2S8_KWID_PARITY`), captured on the unmodified tree, two runs byte-identical, with provenance in the header.
   - `E2S2_PARITY`, `E2S2_KWID_BASELINE` and the D8 GOLDEN are untouched.
   - Also snapshot the Kwid K1–K22 printed values from the story-start run into the fixture, for the "identical values" check (J26).
2. **Every later task.** It must pass all three goldens bit-exactly. No re-capture is allowed (R66).
3. **Why bit-identity holds by construction.** The new behaviour sits behind data that is `null`, `false` or the legacy value for the three cars:
   - `rigid === false` → the verbatim corner statements;
   - `LEGACY_TRAVEL` → the same constants through the same-shaped stop expression;
   - `lockFactor` 0.35 → equals the default argument;
   - `transfer === null` → `frontShare = P.driveBias`, no projection, `finalDrive` never rewritten;
   - `surfaceGrip === null`, `idleGovernor === null`, `hdc === null` → existing expressions;
   - `translationalMass 'sprung'` → the existing integration expression;
   - the audio synth defaults → the same constants.
   
   Each added branch is a test on a baked instance field (no Map or string lookup in the step).
4. **Determinism.** The Jimny gauntlet (J24) runs under `node --predictable` twice: 0–100, 2H→4H at speed, a stop and 4L, the 40 % climb, cross-axle, the HDC descent, an ABS stop and a ramp articulation. The two hash lists must be identical. The projection, governor and HDC use fixed-order scalar arithmetic only.

## 11. Pillar sections

### 11.1 RNF-02: performance

- **Zero allocations.**
  - All new state is preallocated at construction or `setCar`: axle state `Float64Array(8)`, per-corner scratch `Float64Array(4)` × 4, scalar fields for the transfer, governor latch, HDC integrator and baked capability booleans.
  - There are no closures, strings or tuples in the step. The notice and labels are written only from cold paths. HUD strings are precomputed constants.
  - The Layer A scan (`scripts/zero-alloc-scan.ts`) `REGIONS` gains `stepRigidAxles`, the centre-lock projection, `Drivetrain` governor code, `DriverAids` HDC/low-range code and `GameAudio.update`'s synth branch.
  - Layer B gains `runJimnyWorkload` (9000 gauntlet substeps, heap Δ = 0 B × 3 reps; J25). The D8 Tesla workload and the Kwid K22 workload are untouched.
- **CPU (J27, ≤ 1.25 × Kwid).**
  - The rigid pre-pass recomputes no terrain queries: `groundY` and the surface slot are computed once per wheel and reused by the corner branch.
  - It adds 2 `heightAt` calls (housings) and about 60 flops per axle.
  - The projection is about 20 flops. Legacy cars pay one constant branch per corner and per feature.
- **Render.** Body ≤ 50 k triangles, wheels ≤ 8 k each, axles ≤ 1.5 k each, no textures. The axle pose costs 2 transforms per frame (Jimny only). The fallback builder runs once per car build. HUD DOM writes happen only on state change.
- **Audio.** No new nodes beyond the existing rig. The wave swap is cold. `setTargetAtTime` is the only per-frame call.
- **Payload.** Jimny assets ≤ 1.6 MB, lazy (D12). Zero new audio bytes.

### 11.2 RNF-04: correctness

- **Suites.** These must be green at converge:
  - `pnpm test`: unit, physics smoke with J1–J27, all K-series and the parity goldens;
  - `pnpm check:launch`: 4-car roster, Jimny controls visible, Kwid shows no Jimny controls, audio probe, zero console/page errors;
  - `pnpm check:touch`: transfer chip gating and no overlap;
  - `./scripts/validate.sh`.
- **Numerical safety.** The NaN net stays. The rigid clamp zeroes only the velocity component into the limit. HDC and LSD outputs are clamped to their data caps and go through the non-reversing brake update (`:1056-1060`). The projection conserves momentum, so it cannot inject energy. J18 runs rough terrain at 60 km/h; the extreme-parameter stability scenario is extended to the Jimny.
- **Failure paths.**
  - A missing or bad GLB keeps the procedural fallback.
  - A missing AudioContext makes the synth a no-op (D12 silent degrade).
  - A refused transfer request leaves the state unchanged and shows the notice.
- **Known shared defects (not fixed here, R66).** E2-S3 rolling resistance (drag stand-in, ADR), E2-S4 spawn drop (J13 measures after settle) and E2-S5 rear-ARB sign (the Jimny has no ARB).

## 12. Alternatives considered

| Alternative | Decision |
|---|---|
| Fake rigid axles with camberGain 0 on independent corners | Rejected: no axle roll coupling, no coaxial wheels, and camber follows the body roll (R27b, c fail). |
| A full multibody axle with links (Panhard, trailing arms) as constraints | Rejected: adds stiff constraint DOFs at 300 Hz and lateral scrub for little game-visible gain. A 2-DOF axle captures articulation, camber and roll stiffness. |
| Integrate the axle inside the corner loop at the second corner of the pair | Rejected: corner 0 would use stale partner forces, and the loop order gets fragile. The pre-pass is clean and keeps legacy statements verbatim. |
| Centre coupling as a torsional spring-damper (wind-up angle state) | Rejected: a stiff mode against 249 kg·m² reflected inertia in 1L. The velocity projection is exact, unconditionally stable and still yields wind-up through tyre slip. |
| Fixed 50/50 torque split in 4H/4L | Rejected: not a locked centre. An unloaded axle would still take half the torque (R13 fails). |
| Engine-torque traction control in 4L | Rejected by spec (brake-only keeps momentum, R41). |
| Keep the sprung-only translational mass for the Jimny | Rejected: a 20 % error forces fudges across R10, R11 and R39. Fixed data-gated, so the other cars are untouched. |
| Per-axle track values | Rejected: 1.40 is within ±2 % of both (R24) and avoids touching `buildCornerDefs` placement. |
| `generate_3d` or imported models for the body | Rejected: messy topology, no material zones, licence and brand ambiguity (R50). |
| Reuse the offroad procedural builder as the fallback | Rejected: it does not read as a Jimny (R55 cues). |
| New engine recording | Rejected by stakeholder (D21). |
| A separate key per mode (e.g. 2/4/L) | Rejected by stakeholder (D21: `L` cycles). |

## 13. ADR proposals (D22–D28, appended at design approval)

- **D22 — Opt-in rigid-axle suspension (2-DOF axle, vertical pre-pass).** Per-axle `rigid` data; coil seats at `springBase`; road-relative camber; pivoting travel clamp; axle-carried housing contacts. Legacy corners are verbatim.
- **D23 — Transfer case with centre-lock velocity projection, effective final drive and a 4L idle governor.** Mode is state on `Vehicle`; requests from cold paths with speed gates; the projection conserves momentum; the governor is latched on drive intent and cleared by the brake.
- **D24 — Per-car differential lock factor, A/T surface grip, and total translational mass for rigid-axle cars.** All identity at their legacy values.
- **D25 — Brake LSD, ESP suspension in low range, and hill descent control in `DriverAids`.** HDC is an internal ABS-modulated pedal with its own low-speed slip cap.
- **D26 — Jimny asset: procedural Blender build via MCP, fitted-shell loader, ≤ 1.6 MB.** `generate_3d` is not used for shipped geometry; the build script is checked in; there is a three.js procedural fallback.
- **D27 — Generalised synth spec (harmonics, sub-order, filter, loop mix) with per-car cached waves.** The Kwid's defaults are unchanged; Jimny 2nd order over the re-mapped 4-cylinder loop; offline spectral probe.
- **D28 — Visible rigid axles (render only).** Axle tubes and differential housings in `jimny_wheels.glb`, posed per frame from the hub positions; capability-gated; the housing matches the physics contact; procedural fallback.

## 14. Verification map (J1–J27)

Test terrains are analytic samplers in `scripts/physics-smoke.ts` (test-only; RNF-03 unaffected):

- `SlopeSampler(grade, kind)` extends the existing Kwid one with a surface kind;
- `RampSampler(20°, wheel)` puts a ramp strip under one wheel's track;
- `MuPatchSampler(patches)` sets μ ≈ 0.02 under chosen wheels (split-μ and cross-axle);
- `DescentSampler(−0.30, 'dirt')`.

| Check | Scenario | Pass condition |
|---|---|---|
| J1 | read-back (cold) | ratios, final, transfer 1.000/2.002, 36.23 / 42.18 via rpm ÷ wheel rpm ± 0.1 %; mass, wheelbase, track; settled front share 0.52–0.58; CoM 0.60–0.70; radius 0.3465 ± 0.005 unloaded, 0.33–0.34 loaded; objects not shared with other cars |
| J2 | full-load sweep 800 → 6400 | P_peak 71.25–78.75 kW @ 5750–6250; T_peak 123.5–136.5 @ 3750–4250; T(6000)/T_peak 0.88–0.96; T(2000)/T_peak 0.75–0.90; idle 700–900; limiter (6000, 6600] |
| J3 | 0–100 km/h in 2H, flat | 11.5–14.0 s; ≥ 2 upshifts; cuts 0.15–0.40 s; rpm ≤ limiter; ESP and TC idle |
| J4 | P speed controller | 30/60/90 km/h flat and 8 % grade, and 15 km/h in 4L: ≤ 1 gear change after 10 s |
| J5 | 180 s full throttle | terminal speed 138–150 km/h, gear 5, rpm < limiter |
| J6 | reverse in 2H and 4L | ratio read-back; `driveCut` dip on the change of direction |
| J7 | split-μ in 4H; wind-up | front/rear carrier speeds within 1 %, a > 0; 2H stuck; hold torque at 2 m/s full lock 4H ≥ 1.10 × 2H |
| J8 | transfer state machine | accept 2H↔4H at 0/90 km/h, refuse at 110; 4L only < 1 km/h; refusal keeps mode and raises the notice code; `setCar` → 2H; `reset` keeps mode |
| J9 | 4L crawl, climb, descent | crawl 2.4–3.2 km/h after a throttle blip; stays still after a brake stop (< 0.05 m in 5 s); no creep in 2H/4H; 40 % dirt 20 m climb in 4H and 4L, 2H fails; 30 % descent 4L 1st < 8 km/h |
| J10 | cross-axle, 4L, partial throttle | TC on ≥ 3 m in 10 s; TC off < 0.3 m; legacy cars' diff outputs covered by parity |
| J11 | 0.4 g steady corner | body roll ≥ 2°; \|road camber\| ≤ 0.5°; Δcamber within each pair ≤ 1e-6 rad |
| J12 | 20° ramp under FL, then RL | lift 300–420 mm (front) / 380–500 mm (rear) before any tyre < 5 % static load; the opposite same-axle wheel drops vs body |
| J13 | settled geometry | housing clearance 210 ± 5 mm, unchanged ± 5 mm at 4° roll; approach/breakover/departure lines 37/28/49 ± 1.5° |
| J14 | ride and roll | `rideMetrics`-equivalent for the rigid axle: front 1.1–1.5 Hz, rear 1.2–1.7 Hz; roll gradient at 0.4 g ≥ 1.2 × Kwid |
| J15 | 2 m/s full lock | kerb-to-kerb 10.0 ± 0.5 m (K11 method) |
| J16 | skidpad and surface; balance | asphalt 0.65–0.80 g; dirt and grass grip ratios ≥ 1.10 × Kwid's; balance loop: understeer |
| J17 | rollover guard | skidpad, turning circle, sine-with-dwell with ESP on: roll < 45° and all tyres loaded after; ESP off: finite state |
| J18 | rough terrain | Baja whoops plus rocks 60 s at 60 km/h: finite, overshoot ≤ 1 mm |
| J19 | 100 → 0 ABS, 2H and 4H | 38–48 m; no 50 ms window \|κ\| > 0.30 above 5 km/h; ABS off locks the fronts |
| J20 | sine-with-dwell 60 km/h | ESP on reduces peak \|β\| ≥ 3° vs off; in 4L ESP never active and `espSuspended` is set |
| J21 | 8 % slope hold in 2H, 4H, 4L | held 1.9 s, rolling at 2.3 s; no hold on 3 % |
| J22 | 30 % descent with HDC | 4H 7–13 km/h, 4L 3–7 km/h, no lock; brake or throttle override; 2H or > 25 km/h inactive |
| J23 | aids defaults and isolation | ABS/TC/ESP 1, HDC 0; Tesla/4x4 `aids === null`; Kwid `aids.hdc === null` |
| J24 | determinism | Jimny gauntlet twice: identical per-second hashes |
| J25 | allocations | Layer A regions clean; Layer B 9000 Jimny substeps Δ = 0 B × 3 |
| J26 | parity | `E2S2_PARITY`, D8 GOLDEN, `E2S8_KWID_PARITY` bit-exact; Kwid K1–K22 values equal to the story-start snapshot |
| J27 | cost | median substep time, 9000 substeps, same terrain: Jimny ≤ 1.25 × Kwid (reported with both values) |
| launch / touch | browser | 4-car roster; Jimny `#transfer`, "Tracción", HDC and aid toggles visible, ABS/TC/ESP on; Kwid shows none of the Jimny controls; audio probe 100 ± 5 / 75 ± 5 Hz; touch chip visible on phone, hidden on desktop, no overlap; zero console/page errors |
| asset | GLB inspection | bounding box vs R48 ± 3 %; no text or emblem nodes; `Axle_F`/`Axle_R` present, housing bottom ± 5 mm; axle tube ends on hubs ± 5 mm at the J12 pose; ≤ 1.6 MB; five-view screenshot set via `scripts/shot_car.mjs` for the R49 cues |

## 15. Risks

| Risk | Mitigation |
|---|---|
| Restructuring the hottest loop (pre-pass plus branch) breaks the other cars' parity | Kwid golden captured first. Three goldens are checked on every task. Legacy statements are kept verbatim behind a constant boolean. Task ordering puts the data-only refactors (travel, diff, `frontShare`) before the rigid path, each proven bit-exact on its own. |
| Centre-lock projection interacts with the static-friction lock or tyre relaxation at crawl speed (limit cycles) | The projection runs after spin integration, before body integration; the governor keeps `driveTorque > 0`, so no static lock. J9 and J10 watch for oscillation (wheel-ω variance). Fallback: a heavily damped implicit coupling term. |
| Tall CoM (SSF ≈ 1.08) and lots of roll make the Jimny roll over at the grip limit | ESP `muRef` set to the measured limit; J17 rollover guard; `tireMu` calibrated to the low end of 0.65–0.80 if needed. ESP-off rollovers are allowed by spec. |
| HDC at 5 km/h sits under the ABS speed floor (1.39 m/s) | HDC's own slip cap (§6.3); J22 checks for no lock on dirt. |
| The articulation band (J12) depends on travel, stops, tyre deflection and the spawn-drop defect (E2-S4) | The ramp test starts from a settled car; travel is a data lever; the bands are L-confidence and wide. |
| Total translational mass changes the vertical/horizontal coupling for the Jimny only | Data-gated; J3/J5/J19 calibrate; ADR D24 records it. |
| Sound too close to the Kwid (same base loop) | Different order, no half-orders, synth-dominant mix, spectral probe; fallback `loopMix 0`; stakeholder listening. |
| The procedural model reads as a "toy" rather than a Jimny | Exact-dimension blueprint, bevels, the cue checklist with `look` reviews at each stage, the five-view stakeholder gate before converge. The build script lets iteration be cheap. |
| Drag-area stand-in (E2-S3) | Allowed by R11 with an ADR (D20 precedent). Expected ≈ 1.3–1.4 m². |
| The roster change ripples into E2E literals | Only the 3-car roster assertion and `CAR_MODEL_URLS` change (R68). Everything else derives from `__sim` (D11). |

## 16. Resolved questions (2026-12-08)

- **Visible axle beams.** Yes: tubes and differential housings are drawn and follow the axle heave and roll (§9.5, D28). Render only.
- **Black roof.** Deferred to the functional review. The model ships a `Roof` material zone, and the car data carries a flag `visual.blackRoof` (default `false`, so the roof uses Paint). Switching to two-tone is a data change that recolours the `Roof` material at load (D21, D26).
