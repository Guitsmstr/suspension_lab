# E2-S2 — Realistic Renault Kwid · design

- Story: E2-S2 · Realistic Renault Kwid (Outsider 1.0 SCe, BR/CO market)
- Spec: `docs/specs/e2-s2-kwid-realism/spec.md` (approved; EARS R1–R47)
- Reference data: `docs/specs/e2-s2-kwid-realism/research.md` (cited as "research")
- Status: approved (stakeholder, 2026-11-22)
- Source of truth: `docs/spec.md` (RNF-01, RNF-02, RNF-04, RNF-05)
- Related ADRs: D1, D2, D6, D8, D10, D12. Proposes ADRs D14–D19 (§12; numbered D13–D18 in the proposal). Appended to `docs/decisions.md` by T19.

All line numbers refer to the tree at `89d5d3b`.

## 0. Baseline facts this design relies on (verified in-tree)

| Site | Current fact | Consequence |
|---|---|---|
| `src/vehicle/drivetrain.ts:12-41` | One global gear set (6 ratios, reverse 3.9, final 3.62), idle 900, redline 6800, shift 6250/2350, cooldown 0.45 s, cut 0.15 s at 12 % residual, 9-point torque curve peaking at 340 N·m | Every car shares the engine. The Kwid gets 340 × `enginePower` 0.35 ≈ 119 N·m (`cars.ts:290`) through a 6-speed. |
| `src/vehicle/drivetrain.ts:148` | Engine braking is a hard-coded `-18 N·m per 1000 rpm` | Too strong for a 1.0 L engine. It becomes per-car data. |
| `src/vehicle/vehicle.ts:109,112,795-799` | `MAX_BRAKE_TORQUE` 6400 N·m, per-wheel split 0.31/0.31/0.19/0.19, handbrake 4200 N·m, all global | Brakes become per-car data. |
| `src/vehicle/vehicle.ts:321,333` (`buildCornerDefs`) | Every car uses `FRONT_KINEMATICS`/`REAR_KINEMATICS` (`suspension.ts`) | R16 needs per-car axle kinematics. |
| `src/vehicle/cars.ts:303-307` | Kwid hardpoints are copied from the Tesla (`0.52/0.16/-0.1`, `0.54/0.18/0.1`) | R16: re-derive them from the Kwid track. |
| `src/vehicle/vehicle.ts:390-394` | `TireConfig.fzNominal` is 4000 N for every car | At the Kwid's ~1.6–2.4 kN wheel loads, `loadFactor` is 1.08–1.15, so effective μ is about 1.1 × `tireMu`. This is included in §4.6. |
| `src/vehicle/vehicle.ts:1084` (integration, `velocity += F·dt/sprungMass`) | Chassis translation uses **sprung mass only**. Unsprung masses carry no horizontal inertia. | The model accelerates and brakes about 14 % harder than the real mass would (825/719). This is included in every back-of-envelope check in §4. It is not fixed, because fixing it would change the Tesla and 4x4 (R41). See §11 and the risks. |
| `src/vehicle/vehicle.ts:902-914` | Ackermann: `R = L / tan δ`, inner `atan(L/(R − t/2))`, outer `atan(L/(R + t/2))` | Steer lock is derived from this in §4.5. |
| `src/audio/gameAudio.ts:389` | `rpmN = (rpm − 900)/(6800 − 900)`, `rate = 0.55 + 1.75·rpmN` | This hard-coded range becomes per-car data (R37). |
| `src/ui/panel.ts:278` | Tach fill `rpm / 6800` | This hard-coded range becomes per-car data (R38). |
| `src/ui/panel.ts:209-210` | Ride metrics use the global kinematics | The panel switches to the active car's kinematics. |
| `public/sfx/manifest.json` (`engine_kwid_loop`) | The loop's base firing frequency is 60 Hz at `playbackRate` 1 | The playback rate for the 1.5 order is `rpm/2400` (§7). |
| `scripts/kwid_wheels_export.py` (`--body`) | There is already an export path to `kwid_body.glb` (pointed at `kwid_outsider.blend`) in the game frame | The fitted-shell export reuses it (§6). |
| `scripts/zero-alloc-workload.ts:83-97` | D8 GOLDEN parity fixture (Tesla workload) | Kept untouched. It is one of the parity locks for R41. |

## 1. Architecture overview

1. **Car data (`src/vehicle/cars.ts`).** `CarSpec` gains `engine`, `gearbox`, `brakes`, `tire`, `aids`, `engineAudio` and `hud`, and `suspension` gains `kinematics`. The Tesla and 4x4 reference exported `LEGACY_*` constants that transcribe today's globals exactly. The Kwid gets its own sourced and derived values. Shared code never branches on identity (D10). Shared code only branches on data values whose legacy setting reproduces the legacy op order exactly. §8 explains why that preserves bit identity.
2. **Drivetrain (`src/vehicle/drivetrain.ts`).** `Drivetrain` is configured once per car through `configure(engine, gearbox)` (cold path). `updateInto` reads the stored config. It adds a throttle-scheduled shift map, a predicted-rpm hysteresis guard, an optional cruise upshift, a residual-plus-ramp torque cut, a cut when the direction changes, reflected engine inertia and a test-only gear hold. It stays zero-alloc.
3. **Driver aids (new `src/vehicle/aids.ts`).** A `DriverAids` class owned by `Vehicle` holds ABS, TCS, ESP and HSA state in preallocated scalars and `Float64Array`s. `Vehicle.step` calls it at three fixed points. When `spec.aids === null` (Tesla, 4x4) it is `null` and every call site is skipped.
4. **Tire (`src/vehicle/tire.ts`).** An optional anisotropic friction ellipse (`muLongScale`). At value 1 it takes the legacy expression path.
5. **UI (`src/vehicle/params.ts`, `src/ui/panel.ts`, `index.html`).** Three 0/1 toggle params, rendered as checkboxes and hidden for cars without aids. The tach range and red zone come from car data. A HUD aids indicator. Ride metrics use per-car kinematics.
6. **Audio (`src/audio/gameAudio.ts`).** The per-car rpm→rate map comes from `engineAudio`. For the Kwid only, a synthesized 1.5-order layer is added (nodes built on the cold path). A duck during the shift cut is driven by data.
7. **Visual (`public/assets/cars/`, `src/render/sportBody.ts`).** The Kwid Outsider is rebuilt in Blender and exported as `kwid_body.glb` plus a regenerated `kwid_wheels.glb`. `kwid_tripo.glb` is retired.
8. **Verification (`scripts/physics-smoke.ts`, `scripts/zero-alloc-*.ts`).** A golden bit hash per car is captured before any code change. New Kwid scenarios cover R1–R26. There is a Kwid aids allocation tripwire.

## 2. Data model (`src/vehicle/cars.ts`)

### 2.1 New types

```ts
export interface EngineSpec {
  /** Full-load torque curve, [rpm, N·m] ascending; linear interpolation, clamped at ends. */
  torqueCurve: ReadonlyArray<readonly [number, number]>;
  idleRpm: number;
  limiterRpm: number;        // fuel cut: at/above it the throttle branch is skipped (legacy "redline")
  overrevRpm: number;        // rpm clamp margin above the limiter (legacy 250)
  engineBrakePerKrpm: number;// closed-throttle drag, N·m per 1000 rpm (legacy 18)
  inertia: number;           // engine + flywheel + gearbox input, kg·m², reflected through the gear (legacy 0)
  declutchOnBrake: boolean;  // brake > 0.3 && throttle < 0.05 → reflected inertia and engine brake off (legacy false)
}
export interface GearboxSpec {
  ratios: readonly number[];          // forward gears, 1st first
  reverseRatio: number;
  finalDrive: number;
  efficiency: number;                 // legacy 0.92
  shiftUpRpm: readonly [number, number];   // [throttle 0, throttle 1], linear in throttle
  shiftDownRpm: readonly [number, number];
  hysteresisRpm: number;              // predicted-rpm guard (legacy 0)
  cooldown: number;                   // s (legacy 0.45)
  cutTime: number;                    // s of residual torque (legacy 0.15)
  cutResidual: number;                // legacy 0.12
  cutRamp: number;                    // s linear restore after the cut (legacy 0)
  reverseCut: boolean;                // cut on change of direction (legacy false)
  cruiseUpshiftAccel: number;         // m/s²; 0 = off (legacy 0)
}
export interface BrakeSpec {
  maxTorque: number;       // N·m total at full pedal (legacy 6400, × P.brakeStrength)
  shareFront: number;      // per front wheel (legacy 0.31)
  shareRear: number;       // per rear wheel (legacy 0.19)
  handbrakeTorque: number; // N·m per rear wheel (legacy 4200)
}
export interface TireSpec { muLongScale: number; } // legacy 1
export interface AidsSpec {
  abs: { lockSlip: number; reapplySlip: number; releaseRate: number; applyRate: number; minSpeed: number };
  tcs: { slip: number; torqueGain: number; torqueDownRate: number; torqueUpRate: number; brakeGain: number; brakeMax: number };
  esp: { understeerGradient: number; muRef: number; minSpeed: number;
         osThr: number; osThrRel: number; betaMax: number; osGain: number; osBrakeMax: number;
         usThr: number; usThrRel: number; usGain: number; usBrakeMax: number; torqueFloor: number };
  hsa: { minGrade: number; holdTime: number; holdTorque: number; releaseTime: number };
}
export interface EngineAudioSpec {
  rpmIdle: number; rpmMax: number; rateMin: number; rateSpan: number; // legacy 900/6800/0.55/1.75
  cutDuck: number;                                                     // 0 = no duck (legacy)
  synth: { order: number; halfOrderMix: number; rockDepthIdle: number; gain: number } | null;
}
export interface HudSpec { tachMinRpm: number; tachMaxRpm: number; redZoneRpm: number | null; }
```

`CarSpec` gains `engine`, `gearbox`, `brakes`, `tire`, `aids: AidsSpec | null`, `engineAudio` and `hud`. `CarSuspensionData` gains `kinematics: { front: AxleKinematics; rear: AxleKinematics }`. All fields are required, so a new car cannot silently inherit the Tesla's values. That is the D10 synthetic-car lesson: the "Synthetic fourth car" smoke at `physics-smoke.ts:1734` gets the new fields and keeps proving that one data entry is enough.

### 2.2 Legacy constants (Tesla and 4x4, exact transcription)

These live in `drivetrain.ts`, `vehicle.ts` and `suspension.ts` as exported `LEGACY_ENGINE`, `LEGACY_GEARBOX`, `LEGACY_BRAKES`, `LEGACY_TIRE` and `LEGACY_ENGINE_AUDIO`, plus the existing `FRONT_KINEMATICS`/`REAR_KINEMATICS` objects referenced by identity. Both the Tesla and the 4x4 point at the same objects, which is exactly what they share today.

| Field | Legacy value (source line) |
|---|---|
| `torqueCurve` | `[700,130],[1200,215],[2000,285],[3000,322],[4300,340],[5200,328],[6000,298],[6800,252],[7400,190]` (`drivetrain.ts:31-41`) |
| `idleRpm / limiterRpm / overrevRpm` | 900 / 6800 / 250 (`:17-18`, `:97`) |
| `engineBrakePerKrpm / inertia / declutchOnBrake` | 18 / 0 / false (`:148`) |
| `ratios / reverseRatio / finalDrive / efficiency` | `[3.55,2.2,1.6,1.22,1.0,0.82]` / 3.9 / 3.62 / 0.92 (`:12-16`) |
| `shiftUpRpm / shiftDownRpm` | `[6250,6250]` / `[2350,2350]` (`:19-20`) |
| `hysteresisRpm / cooldown` | 0 / 0.45 |
| `cutTime / cutResidual / cutRamp / reverseCut / cruiseUpshiftAccel` | 0.15 / 0.12 / 0 / false / 0 (`:27,29`) |
| `brakes` | 6400 / 0.31 / 0.19 / 4200 (`vehicle.ts:109,112,796-799`) |
| `tire.muLongScale` | 1 |
| `aids` | `null` |
| `engineAudio` | 900 / 6800 / 0.55 / 1.75 / cutDuck 0 / synth `null` (`gameAudio.ts:389-391`) |
| `hud` | 0 / 6800 / `null` (`panel.ts:278`) |

`enginePower` stays the per-car scalar on the curve: Tesla 1.65 and 4x4 1.15, unchanged. The Kwid uses 1.0, because its curve is in absolute N·m.

### 2.3 Kwid data (summary; derivations in §4)

| Group | Kwid value | Basis |
|---|---|---|
| `engine.torqueCurve` | `[850,58],[1500,66],[2000,72],[2500,77],[3000,82],[3500,86.5],[4000,90.5],[4250,92],[4500,91.5],[5000,89.5],[5500,86.8],[6000,78],[6200,74],[6700,55]` | R2/R3: peak torque 92 N·m at 4250 rpm, P(5500) = 86.8 × 576.0 = 49.99 kW (peak), 4000–5500 within 86.8–92 (≥ 0.94 of peak). P(5750) = 49.6 kW and P(6000) = 49.0 kW, so the power peak stays at 5500. |
| `engine.idleRpm / limiterRpm / overrevRpm` | 850 / 6200 / 150 | R4. Estimates, because neither is published. |
| `engine.engineBrakePerKrpm` | 3.5 | About 2.5 bar closed-throttle FMEP+PMEP × 0.999 L / 4π ≈ 20 N·m at 6000 rpm |
| `engine.inertia / declutchOnBrake` | 0.15 kg·m² / true | Flywheel + clutch about 0.11, crank and pistons about 0.02, gearbox input about 0.02 |
| `gearbox.ratios / reverse / final` | `[3.769,2.048,1.290,0.949,0.791]` / 3.090 / 4.214 | R5 (OEM) |
| `gearbox.efficiency` | 0.90 | FWD manual transaxle plus CV joints. Calibration lever (§4.7) |
| `gearbox.shiftUpRpm / shiftDownRpm` | `[2400, 5900]` / `[1300, 3000]` | R6. The full-throttle upshift is 300 rpm under the limiter. Kickdown at 3000. |
| `gearbox.hysteresisRpm / cooldown` | 500 / 0.6 s | R6 anti-hunt (§3.2) |
| `gearbox.cutTime / cutResidual / cutRamp / reverseCut` | 0.20 / 0.0 / 0.10 / true | R7/R8. The torque stays under 50 % for 0.20 + 0.05 = **0.25 s** |
| `gearbox.cruiseUpshiftAccel` | 0.25 m/s² | R11: reach 5th once 4th stops pulling (§3.2) |
| `brakes` | 3600 / 0.385 / 0.115 / 1500 | R21: 77 % front bias, vented discs / drums |
| `tire.muLongScale` | 1.20 | R19 + R22 (§4.6) |
| `mass / frontShare / comHeight` | 825 / 0.61 / 0.57 | R13/R14 (§4.1) |
| `wheelbase / track / wheelRadius` | 2.423 / 1.385 / 0.293 | R13/R15 |
| `unsprungFront / unsprungRear` | 28 / 25 kg | §4.1 |
| `wheelInertiaFront / Rear` | 0.55 / 0.50 kg·m² | R9 (§4.1) |
| `inertia [pitch, yaw, roll]` | `[850, 1000, 270]` | §4.2 |
| `dragArea / liftArea` | 0.74 / −0.10 (slight lift) | R11 (§4.7) |
| `suspension.front/rear` hardpoints | `{0.59, 0.27, −0.04}` / `{0.55, 0.14, −0.05}` | R16 (§4.4) |
| `suspension.kinematics` | `KWID_MACPHERSON` / `KWID_TWIST_BEAM` (§4.4) | R16 |
| `preset` | `fSpring 17.5, fBump 1500, fRebound 2350, fArb 3.5, rSpring 16, rBump 1200, rRebound 1850, rArb 2.5, fPreload 0, rPreload 0, tireMu 0.70, tireVertStiff 185, tireVertDamp 600, tireLoadSens 0.15, enginePower 1.0, driveBias 1, brakeStrength 1.0, steerLock 34, aidAbs 1, aidTcs 1, aidEsp 1` | §4 |
| `engineAudio` | rpm 850/6200, rateMin 850/2400 = 0.354, rateSpan 5350/2400 = 2.229, cutDuck 0.55, synth `{order 1.5, halfOrderMix 0.25, rockDepthIdle 0.3, gain 0.35}` | R36/R37 (§7) |
| `hud` | 850 / 6200 / redZone 5600 | R38 |
| `chassisContacts` | §4.3 table | R13 (ground clearance) |
| `visual` | paint `0xA8161C` (Vermelho Fogo, approximate, §6), `bodyShiftZ 0`, `suspHardY 0.27`, `springLen 0.55`, new `tireProfileKeep 1.0`, `shellChain [{loadKwidShell,'kwid'},{loadKwidProceduralBody,'sport'}]` | R30–R35 |

The `CarSpec` header comment (`cars.ts:9-15`) currently says "R13, 775 kg" and is stale. It gets replaced by an English summary of this table.

## 3. Drivetrain refactor (`src/vehicle/drivetrain.ts`)

### 3.1 Shape

- `constructor(engine = LEGACY_ENGINE, gearbox = LEGACY_GEARBOX)`. The existing `new Drivetrain()` in `physics-smoke.ts:1087` keeps testing the legacy box unchanged.
- `configure(engine, gearbox)` is cold, called from `Vehicle.setCar`. It copies the curve into two class-owned `Float64Array`s (`curveRpm`, `curveNm`), sized once to the longest curve in `CARS` (`MAX_CURVE_POINTS = 16`) plus a `curveLen`, and stores references to the spec objects.
- `curveTorque` becomes a private method that interpolates with an indexed loop: `t0 + ((rpm − r0)/(r1 − r0))·(t1 − t0)`, the same expression and order as `:47-50`. Values from `Float64Array` are the same doubles, so the result is bit-identical. Removing tuple destructuring also removes the latent iterator allocation. The method joins the Layer A scan `REGIONS` (`scripts/zero-alloc-scan.ts:62`).
- `WheelTorques` gains `reflectedInertia` (kg·m² at the driven axle pair, 0 while declutched or in a cut) and `driveCut` (0..1 torque multiplier currently applied). Both are written in place.
- `holdGear = -1` is a public field and a test-only hook. When ≥ 0 the auto-shift is bypassed and `gearIndex` is pinned (R12). `Vehicle.setGearHold(i)` is the cold forwarder. Nothing in `src/main.ts` calls it.

### 3.2 Shift logic (R6)

For `t = clamp(throttle, 0, 1)`:

- `up = shiftUpRpm[0] + (shiftUpRpm[1] − shiftUpRpm[0])·t` and `down = …` in the same way. For legacy `[6250,6250]` this yields `6250 + 0·t = 6250` exactly.
- **Upshift** when `cooldown ≤ 0 && gear < top && rpm > up && rpm·r[g+1]/r[g] > down + hysteresisRpm`.
- **Cruise upshift** when `cruiseUpshiftAccel > 0 && cooldown ≤ 0 && gear < top && accelFilt < cruiseUpshiftAccel && rpm·r[g+1]/r[g] > down + hysteresisRpm + 500`. Here `accelFilt` is a first-order (τ = 1 s) filter on `d(drivenOmega)/dt · R`, held as class scalars, so there is no allocation.
- **Downshift** when `cooldown ≤ 0 && gear > 0 && rpm < down && rpm·r[g−1]/r[g] < up − hysteresisRpm`.
- Every shift sets `cooldown` and `shiftCut = cutTime + cutRamp`.

Legacy parity: with Tesla ratios, the predicted next-gear rpm at an upshift is at least `6250 × 2.2/3.55 = 3873 > 2350`. The predicted previous-gear rpm at a downshift is at most `2350 × 3.55/2.2 = 3792 < 6250`. Both guards are therefore always true for the Tesla and 4x4, and the decision sequence is identical. The parity hashes (§8) prove it.

Anti-hunt check for the Kwid at 60 km/h and throttle 0.2: in 4th the engine turns 2172 rpm and `down(0.2) = 1640`. An upshift to 5th predicts 1811, which is less than 1640 + 500, so it is blocked. Steady state stays in 4th. Kickdown at 80 km/h in 5th at full throttle: 2414 < 3000 drops to 4th (2896), then to 3rd (3937, which is below 5900 − 500).

At full throttle the shifts land at 41 / 76 / 120 / 163 km/h (5900 rpm), with post-shift rpm 3206 / 3716 / 4340 / 4918. In 4th the car stops pulling near 150 km/h, the cruise rule takes it into 5th, and vmax is reached in 5th at about 4600 rpm, below the limiter (R11).

### 3.3 Torque cut (R7, R8)

```
if (shiftCut > 0) {
  if (shiftCut > cutRamp) k = cutResidual;                      // legacy: cutRamp = 0 → always this branch
  else k = cutResidual + (1 − cutResidual)·(1 − shiftCut/cutRamp);
  crankTorque *= k;
}
```

For the legacy data `shiftCut` is set to `0.15 + 0 = 0.15`, and `shiftCut > 0` takes the residual branch exactly as at `:144`.

For the Kwid the torque is 0 for 0.20 s and then ramps linearly over 0.10 s. The gap below 50 % lasts 0.25 s.

Rpm stays kinematic from the wheels (rigid coupling), so it cannot spike. The clamp `limiterRpm + overrevRpm` (Kwid 6350) bounds it on overspeed. Torque restore never exceeds the full-load curve.

Reverse: `reverseCut` detects the change in `cfg.reverse` against a stored `prevReverse` flag and starts the same cut. The reverse branch (`:93-115`) applies the cut multiplier only when `reverseCut` is true. Legacy keeps `shiftCut = 0` there.

### 3.4 Reflected inertia and engine brake

`out.reflectedInertia = engine.inertia · (ratio·finalDrive)²`. It is 0 when `inertia === 0`, when `shiftCut > cutRamp` (clutch open), or when `declutchOnBrake` applies.

`Vehicle.step` adds `reflectedInertia · axleShare / 2` to each driven wheel's `c.wheelInertia`, using a local scalar. It writes `iw = refl > 0 ? c.wheelInertia + refl·share : c.wheelInertia` so that the legacy path does not even perform an add.

The engine brake becomes `−engine.engineBrakePerKrpm · (rpm/1000)`. With legacy 18 this is the same expression.

## 4. Kwid chassis numbers and derivations

### 4.1 Mass, geometry, radius (R13–R15)

- Mass 825 kg (OEM, driver included per the spec tolerance policy).
- Unsprung masses are estimates. Front MacPherson: wheel and tire 14, knuckle/hub/disc/caliper 9, half of strut, arm and driveshaft 5, total **28 kg**. Rear twist-beam: wheel and tire 14, drum/hub 6, beam share 5, total **25 kg**. Sprung mass = 825 − 56 − 50 = **719 kg**.
- `frontShare` 0.61 (R14 band 58–63 %): transverse engine ahead of a 2.423 m wheelbase. `frontAxleZ = 2.423·0.39 = +0.945`, `rearAxleZ = −1.478`. Front overhang tip at z = +1.649, rear tip at z = −2.082.
- `wheelRadius` 0.293 m, the unloaded radius of 165/70 R14 (177.8 + 115.5 mm). `tireVertStiff` 185 N/mm. Static front tire load (219.3 + 28)·9.81 = 2426 N gives 13.1 mm of deflection and a **loaded radius of 0.280 m**. Rear 1621 N gives 8.8 mm and 0.284 m. Both are within R15. The rolling kinematics use `wheelRadius`, the same as every car, which keeps the model to one radius (§11).
- `comHeight` 0.57: wheel center at static `yStatic = −0.57 + 0.293 = −0.277`. With about 13 mm of tire deflection the settled CoM sits at about 0.557 m (≈ 0.38 × 1.481 m height, typical for a tall B-segment crossover).
- `track` 1.385 m, one value for both axles: within ±3 % of 1387 and 1382 (§11).
- `wheelInertia` front 0.55 and rear 0.50: tire 7 kg at k ≈ 0.235 m (0.39), steel wheel and cover 7 kg at k ≈ 0.13 (0.12), disc or drum (0.02–0.04). These are lighter than the current 0.70/0.65 (R9).

### 4.2 Inertias (sprung body)

The scaling method reproduces the Tesla's own data, so the two cars are consistent with each other:

- Yaw: dynamic index ≈ 1, so `Iyy ≈ m_s·a·b = 719 × 0.945 × 1.478 = 1004`, giving **1000 kg·m²**. The Tesla's 3400 over its 1636 kg sprung mass gives the same index of about 1.0.
- Pitch: the Tesla ratio pitch/yaw is 0.82, giving **850 kg·m²**.
- Roll: the Tesla has `k_roll/track = sqrt(800/1636)/1.6 = 0.44`. For the Kwid `k = 0.44 × 1.385 = 0.61`, so `I = 719 × 0.372` ≈ **270 kg·m²**.

### 4.3 Chassis contacts (R13 clearance 185 mm, approach 24.1°, departure 41.7°)

The values are in the body frame, measured from the CoM at static (y of the ground ≈ −0.557):

| Point | (x, y, z) | Basis |
|---|---|---|
| front centre bumper | (0, −0.29, 1.55) | approach line: 0.605 × tan 24.1° = 0.270 above ground |
| front corners | (±0.55, −0.31, 1.50) | approach line at 0.555 m |
| sills front | (±0.72, −0.37, 0.45) | 185 mm clearance |
| sills rear | (±0.72, −0.37, −0.40) | 185 mm clearance |
| rear centre (spare well) | (0, −0.26, −1.80) | departure line at 0.32 m |
| rear corners | (±0.55, −0.14, −1.95) | departure line: 0.472 × tan 41.7° = 0.42 |

The read-back measures clearance with the existing `chassisClearance` helper (`physics-smoke.ts:109`) after the car settles on flat ground. The minimum over the sill and centre points must be 0.185 ± 0.005.

### 4.4 Suspension (R16, R17)

Per-car kinematics are added to `suspension.ts` as exported constants:

| | `KWID_MACPHERSON` (front) | `KWID_TWIST_BEAM` (rear) |
|---|---|---|
| motionRatio / slope | 0.92 / −0.05 (strut nearly at the wheel) | 0.88 / −0.04 (coil on the beam, damper vertical) |
| camberStatic | −0.009 rad (−0.5°) | −0.017 rad (−1.0°) |
| camberGain | −0.30 rad/m (poor MacPherson gain) | −0.15 rad/m |
| rollCenter | 0.09 m | 0.25 m (twist-beam RC is high) |
| antiGeometry | 0.15 | 0.20 |

Hardpoints are derived from track/2 = 0.6925 m instead of being copied from the Tesla:

- **Front strut top**: about 0.10 m inboard of the wheel centre, giving `lateral 0.59`. It sits 0.55 m above the hub (−0.277 + 0.55), giving `height 0.27`. Caster of about 4° puts it 0.04 m aft (`axleOffset −0.04`, with z = axleZ + offset and body +Z forward).
- **Rear damper top**: vertical damper about 0.14 m inboard (`lateral 0.55`), 0.42 m above the hub (`height 0.14`), 0.05 m aft of the axle (`axleOffset −0.05`).

The visual `suspHardY` follows the front height (0.27). `springLen` 0.55 is set so the static spring `scale.y` is 1.00 ± 0.05.

**Springs from ride frequency**: the target is f_F = 1.30 Hz and f_R = 1.50 Hz (R17: 1.0–1.6 and 1.1–1.8; rear stiffer for flat ride). Corner sprung mass is 719·0.61/2 = 219.3 kg front and 140.2 kg rear.

- `k_w,F = (2π·1.30)²·219.3 = 14 630 N/m`, so the spring is `k_w/MR² = 14 630/0.8464`, giving **17.5 N/mm**. Read-back: `rideMetrics` gives 1.31 Hz.
- `k_w,R = (2π·1.50)²·140.2 = 12 450`, so the spring is `/0.7744`, giving **16.0 N/mm**. Read-back gives 1.50 Hz.

The slider minimum of 15 N/mm is respected.

**Dampers**: the target is ζ ≈ 0.35 in bump and 0.55 in rebound (comfort city car).

- Front critical damping is `2·sqrt(14 812·219.3) = 3604`. That gives bump `0.35·3604/0.8464 = 1490`, set to **1500**, and rebound **2350**.
- Rear critical damping is 2636. That gives bump **1200** and rebound **1850**.

The current 2600/4000 is ζ ≈ 0.6/0.9, far too stiff for this car.

**Anti-roll**: in this model the spring, damper and ARB forces react at the hardpoint. The roll arm is therefore `lateral`, not t/2. The ARB force is `k·(s_i − s_j)`.

- Roll stiffness: springs `k_w·t·lat` give F 12 104 and R 9 438. ARBs `2·k·t·lat` at **fArb 3.5** and **rArb 2.5** N/mm (the twist-beam torsion) give 5 720 and 3 809. The total is 31 071 N·m/rad, 57 % front.
- Roll moment: `m_s·g·(h − h_RC) = 719·9.81·(0.557 − 0.152) = 2857 N·m/g`.
- The roll gradient is about **5.3°/g**. The Tesla by the same arithmetic is 3.1°/g, so the Kwid rolls about 1.7× more (R17, visibly larger).
- Pitch: front anti-dive 0.15 versus the Tesla's 0.35, softer springs and less inertia give visibly more dive. The final tune happens at the stakeholder review (R17).

Wheel-hop stability at `dt = 1/300`: `sqrt((185 000 + 12 450)/25) = 89 rad/s`, so `ω·dt = 0.30`. That is inside the current envelope (the Tesla is about 0.31).

### 4.5 Steering lock (R18)

The kerb-to-kerb diameter is traced by the outer edge of the outer front tire. Using the Ackermann at `vehicle.ts:902-914`, the outer wheel centre radius is `sqrt((R + t/2)² + L²)` with `R = L/tan δ`. Adding the tire half-width of 0.0825 m:

```
5.0 = sqrt((R + 0.6925 + 0.0825)² + 2.423²) → R + 0.775 = 4.374 → R = 3.599 m
δ = atan(2.423 / 3.599) = 33.96° → steerLock = 34°
```

The tolerance of ±0.5 m on the diameter maps to δ ∈ [32.0°, 36.4°]. Full lock is available below `STEER_FULL_LOCK_SPEED` (6 m/s). Low-speed tire slip grows the radius by about 1–2 %, which is within the band.

### 4.6 Tire grip (R19, R20, R22): why a longitudinal scale is needed

The model's lateral limit is set by the front axle on a front-heavy car. At a_y, with load transfer through the roll centres and the power-law `loadFactor` (`fzNominal` 4000):

- Front tires at 0.85 g: 4163 / 773 N, giving `loadFactor` 0.994 / 1.28. Capacity `5127·μ` against the demand `m_s·0.61·a = 438.6·a`. So `a_max ≈ 11.7·μ m/s² ≈ 1.19·μ g`.
- The R19 band 0.70–0.90 g, centred at 0.83 g, gives **`tireMu` 0.70**. The `tireMu` slider minimum moves from 0.8 to 0.6 (`params.ts:128`); Tesla and 4x4 values are unaffected.
- Braking with the same μ: Σ(F_z·loadFactor) = 8713·μ, over a translational mass of 719 kg (sprung only, §0), with ABS efficiency of about 0.93. At μ_x = 0.70 that is 7.9 m/s², giving **49 m** from 100 km/h. That fails R22 (38–45 m).
- Real tires do peak higher in braking than in steady cornering: there is no camber/slip-angle penalty and the contact patch is longitudinal. `muLongScale` 1.20 gives μ_x = 0.84 and 9.4 m/s² mean deceleration, **41.0 m plus about 1 m** of slip build-up, which hits the centre of R22.
- Traction: in 1st, the drive force `92·15.88·0.90/0.293` ≈ 4490 N, against a mass that includes reflected inertia (`719 + 2.1/r² + 0.15·252/r²` ≈ 1186 kg). That gives 3.8 m/s², so the front axle needs about 2.7 kN against a capacity of about 3.9 kN. There is no wheelspin on dry ground, and TCS stays idle (R24).

Implementation in `tire.ts:79-91`:

```
if (cfg.muLongScale === 1) { legacy lines unchanged }
else { Dx = D·sx; fx0 = Dx·sin(CX·atan(bx)); combined = hypot(fx0/sx, fy0)/D; slopeFx uses Dx }
```

This is an elliptical capacity with semi-axes Dx and D. `cornerTireCfg[i].muLongScale` is set in `setCar` (cold path).

R20 (understeer): the front axle saturates first (front capacity margin is 11.7·μ against 12.4·μ at the rear), and the roll stiffness is 57 % front against 61 % front weight. The existing balance scenario (`physics-smoke.ts:1120-1160`) at 12 m/s and steer 0.25 demands about 0.7 g against the Kwid's about 0.83 g limit. It is expected to keep `aF − aR > 0.15°` with aids ON. See also the ESP risk.

### 4.7 Performance checks (R10–R12)

Back-of-envelope longitudinal model (script recomputed during design): rigid coupling, the §2.3 curve, `efficiency` 0.90, engine inertia 0.15 reflected while engaged, cut 0.20 + ramp 0.10, shifts at 5900, translational mass 719 kg (the model's quirk), wheel inertia 2.1 kg·m², rolling resistance 0.014·825·g, CdA 0.74, no tire slip:

| Check | Envelope result | Band |
|---|---|---|
| 0–100 km/h | **13.2–13.3 s** (two shifts, 1→2 at 41, 2→3 at 76 km/h) | 12.5–15.5 (R10) |
| vmax | **153 km/h in 5th at about 4600 rpm** (limiter 6200 not reached). CdA 0.70 gives 157, 0.78 gives 151. | 145–160 (R11) |
| 80–120 in 5th (gear held) | **23.2 s** | 20–32 (R12) |
| Drag check | Wheel power at 152 km/h in 5th: 91 N·m × 480 rad/s × 0.9 = 39 kW. Resistance: (0.5·1.225·0.74·42.2² + 113)·42.2 ≈ 39 kW. | equilibrium |

CdA 0.74 corresponds to Cd ≈ 0.37 × A ≈ 2.0 m² (1.579 × 1.481 × 0.85). That is inside the R11 range of 0.65–0.75.

Calibration procedure, applied in this order with the scenario of §5 as the oracle and every final value recorded in `tasks.md` evidence:

1. `gearbox.efficiency` within 0.88–0.92
2. `engine.inertia` within 0.12–0.20
3. `cutTime` within the R7 band
4. CdA within 0.70–0.75

Without reflected inertia the envelope gives 10.4 s (R10 fails). That is why the inertia term is in the design.

**T17 calibration note.** The envelope's rolling-resistance term (113 N) does not exist in the running model: `vehicle.ts` subtracts it from the tire `fx`, and the wheel spin balance feeds `fx·R` back, so on a rolling wheel the slip adjusts and the term dissipates no energy (measured at vmax: drive force 918 N against drag 923 N, nothing for rolling resistance). Kwid-only data absorbs it: CdA 0.80 (Cd ≈ 0.40 × 2.0 m², above the 0.70–0.75 range of step 4), `efficiency` 0.88, and the torque curve below 4000 rpm lowered by about 7 % (§2.3 points 850–4000 rpm: 55 / 61 / 66 / 71 / 76.5 / 83 / 89.5 N·m; the peak and K2 are unchanged). `tireMu` 0.74 and `muLongScale` 1.15 replace §4.6's 0.70 and 1.20 (K12, K14), and ESP `muRef` 0.75 follows the measured K12 limit. Final values and measurements are in `tasks.md` T17.

## 5. Driver aids (`src/vehicle/aids.ts`, `src/vehicle/vehicle.ts`)

### 5.1 Structure and hooks

`DriverAids` is constructed in `Vehicle.setCar` only when `spec.aids !== null` (cold path). It owns:

- `absPressure: Float64Array(4)` (1 = full pedal)
- `tcsBrake: Float64Array(4)`, `espBrake: Float64Array(4)`, `slipPrev: Float64Array(4)`
- scalars `tcsTorque`, `espTorque`, `betaPrev`, `hsaTimer`, `hsaRelease`, `brakePrev`
- four activity scalars `absIdle`, `tcsIdle`, `espIdle`, `hsaIdle`: seconds since the last intervention. They are set to 0 while active and incremented by `dt` otherwise.

Its methods take scalars or the `Vehicle`'s own preallocated objects and write only into these fields. They join the Layer A scan `REGIONS`.

Hook points in `Vehicle.step`, all guarded by `if (aids)`:

1. **Before the drivetrain** (after `vehicle.ts:758`): `aids.preDrive(dt, P, input, speed, fwdSpeed, sigma, omega.y, steerInput, muEst, grade)` runs TCS and ESP from the previous substep's `slipPrev`, the yaw rate and the sideslip. It produces `torqueFactor = min(tcsTorque, espTorque)`. `dtv.driveTorque` is multiplied by it before the axle split. It also computes HSA state.
2. **Inside the corner loop**, after `kappaTarget` (`:925`) and before the brake integration (`:976`): `brakeTorque = aids.wheelBrake(i, dt, brakeTorque, kappaTarget, vLong, isDriven)`. This applies ABS pressure, adds TCS, ESP and HSA brake torque, and stores `slipPrev[i] = kappaTarget`. Instantaneous slip (`kappaTarget`) is used instead of the filtered `st.kappa`, because ABS needs the undelayed signal.
3. **Telemetry**: `aidAbs/aidTcs/aidEsp/aidHsa` (the idle seconds) are copied into new `VehicleTelemetry` fields, initialized in the constructor. For cars without aids they stay at `Infinity`.

Toggles: `P.aidAbs`, `P.aidTcs` and `P.aidEsp` (0/1) gate each subsystem inside `DriverAids`. HSA is always on when `spec.aids` is present (standard on the car; the spec names no toggle). Determinism holds because there is no randomness, no wall clock, and the order of evaluation is fixed (wheels 0..3).

### 5.2 ABS (R22, R23)

This is a per-wheel two-threshold hysteresis pressure modulator (simplified Bosch three-phase). The data is `lockSlip 0.14` (just past the Pacejka peak `KAPPA_PEAK` 0.115), `reapplySlip 0.07`, `releaseRate 15 /s`, `applyRate 5 /s`, `minSpeed 1.39 m/s` (5 km/h).

```
if (!P.aidAbs || driverBrake ≤ 0 || speed < minSpeed) p[i] = 1;
else if (κ < −lockSlip)  p[i] = max(0, p[i] − releaseRate·dt);
else if (κ > −reapplySlip) p[i] = min(1, p[i] + applyRate·dt);
brake_i = driverBrake_i · p[i] (+ handbrake, unmodulated)
active ⇔ any p[i] < 0.999 while braking
```

Slip oscillates around the peak (about 93 % efficiency, used in §4.6), the fronts keep lateral capacity, and the car stays steerable. The ABS "speed" is the true wheel-frame `vLong`. Real systems estimate it; the simplification is noted. The handbrake stays unmodulated, as a deliberate drift tool.

### 5.3 TCS (R24)

The data is `slip 0.10`, `torqueGain 4`, `torqueDownRate 20 /s`, `torqueUpRate 2.5 /s`, `brakeGain 4000 N·m per unit slip`, `brakeMax 600 N·m`.

- Engine path: `κmax = max κ over driven wheels (slipPrev)`. `target = clamp(1 − torqueGain·(κmax − slip), 0, 1)`. `tcsTorque` moves toward the target, rate-limited quickly down and slowly up.
- Brake path, which works like a limited-slip effect on split-μ: `tcsBrake[i] = clamp(brakeGain·(κ_i − slip − 0.03), 0, brakeMax)` on each driven wheel.
- Active when `tcsTorque < 0.99` or any `tcsBrake > 0`. TCS is off when `!P.aidTcs`, in reverse, or when the driver is braking.

### 5.4 ESP (R25)

Yaw reference from the linear bicycle model with a friction cap:

```
r_ref = v·δ / (L + K_us·v²),  δ = steerInput (bicycle angle, vehicle.ts:724)
r_ref = clamp(r_ref, ±muRef·muSurf·g / v)
```

`K_us` (`understeerGradient`) is calibrated by the implementer from a ramp-steer run with ESP off at 0.3 g. The expected value is about 0.0015 rad/(m/s²), and the measured value is recorded. `muRef` 1.0 is the model's achievable lateral g at this `tireMu`, not `tireMu` itself (§4.6). Using `tireMu` would make every near-limit corner look like oversteer.

Signals are normalised to the steering direction, using the sign convention proven by the existing direction scenarios (`physics-smoke.ts:279-300`): `rN` is the actual yaw rate and `rRefN` the reference, both positive toward the turn. β comes from `sigma` (`vehicle.ts:707`).

- **Oversteer**: `e = rN − rRefN − (osThr 0.06 + osThrRel 0.12·rRefN)`, or `|β| > betaMax 0.10 rad` with |β| growing. The response brakes the **outer front** wheel (outer and inner are chosen by the same `sign(steer) vs sign(c.x)` rule as the Ackermann at `:912`) with `min(osGain 6000·e, osBrakeMax 1800)` N·m, and sets `espTorque → max(torqueFloor 0.3, 1 − 2e)`.
- **Understeer**: `e = rRefN − rN − (usThr 0.10 + usThrRel 0.30·rRefN)` and front |α| > 0.8·`ALPHA_PEAK`. The response brakes the **inner rear** wheel with `min(usGain 3000·e, usBrakeMax 700)` and applies the same engine reduction.
- ESP is inactive below 15 km/h (`minSpeed 4.17 m/s`), in reverse, and when `!P.aidEsp`. The thresholds are chosen so the balance scenario (e ≈ 0.10 against a threshold of 0.30) and gentle corners stay below the activation line.

### 5.5 Hill-start assist (R26)

The data is `minGrade 0.05`, `holdTime 2.0 s`, `holdTorque 1200 N·m` (total; holds up to about 45 % grade, since `825·g·0.2·0.293 = 474 N·m` at 20 %), `releaseTime 0.2 s`.

- Grade: `grade = fwdWorld.y / sqrt(1 − fwdWorld.y²)`, already available in the step.
- Trigger: a falling edge of `input.brake` (from > 0.1 to ≤ 0.1, using `brakePrev`), with `|v| < 0.3 m/s` and `|grade| > minGrade`. This edge works whether or not the auto-R selector (`vehicle.ts:744`) has engaged reverse, because only the pedal edge matters.
- While `hsaTimer > 0`, each wheel gets `holdTorque/4`. The hold is released early, with a linear ramp over `releaseTime`, when the commanded drive torque at the wheels exceeds `0.9·m·g·|sin θ|` in the uphill direction, or immediately when drive is commanded downhill.
- There is no HUD indicator; R28 names only ABS, TC and ESP.

### 5.6 Params and panel (R27, R28, R46)

`PARAM_SPECS` gains a group `'Ayudas a la conducción'` with three toggles: `aidAbs` 'ABS', `aidTcs` 'Control de tracción', `aidEsp` 'ESP'. Each is `{min 0, max 1, step 1, def 0}`. The global default is 0, and the Kwid preset sets 1.

`ParamSpec` gains an optional `kind?: 'range' | 'toggle'`. `Panel.buildParam` renders a checkbox labelled 'Activado'/'Desactivado' when `kind === 'toggle'`, writing 0/1 through `ParamStore.set`.

The new cold `Panel.setCar(spec)` does three things:

1. Hides the aids group when `spec.aids === null`. The Tesla and 4x4 never show it (R29). The stale values have no effect, because their `aids` is `null`.
2. Stores the `hud` range.
3. Replaces `setSprungMasses` with `setRideModel(sprungF, sprungR, kinF, kinR)`, so `updateTuneSummary` (`panel.ts:209-210`) uses the active car's kinematics. For the Tesla these are the same objects, so the output is identical.

`src/main.ts:362-367` calls the new methods.

HUD (`index.html:1074`): a new `<div class="aids" id="aids"><span id="aid-abs">ABS</span><span id="aid-tc">TC</span><span id="aid-esp">ESP</span></div>` inside `#hud`, below the rpm bar. Each span uses `visibility: hidden` (not `display: none`), so its rect stays measurable. `Panel.update` shows a span while `telemetry.aidX < 0.4 s`, which is a latch against flicker computed in physics time. It writes `style.visibility` only when the state changes, so there is no per-frame string churn. Phone: the `body.touch #hud` rules place it in the HUD block, which `touch-check` already keeps clear of the controls. `touch-check.mjs` gains a rect-intersection assertion against `#touch-controls` children (RNF-05).

Tach (R38): `fill = (rpm − tachMinRpm)/(tachMaxRpm − tachMinRpm)`. For legacy `0/6800` this is `rpm/6800` bit-for-bit. When `redZoneRpm !== null` (Kwid), a `#rpm-redline` overlay is positioned once in `setCar` at `(5600 − 850)/(6200 − 850) = 88.8 %`. For the Tesla and 4x4 it is hidden, so their HUD is unchanged.

Gear (R39): `panel.ts:275` already renders `t.gear <= 0 ? 'R' : gear`. With five ratios the Kwid shows 1–5 and R, and a smoke assertion covers it.

## 6. Visual pipeline (R30–R35)

**Source and tooling (stakeholder decision 2026-11-22: build on the existing model, do not rebuild from scratch).** The base is the existing Tripo shell `public/assets/cars/kwid_tripo.glb` (single mesh, about 23.7 k triangles, one flat material, no textures). Its silhouette is the authentic part and is kept. Implementers use the Blender MCP (`execute_blender_code`, `look`) and work in a new `modeling/cars/kwid_outsider.blend` (D12 location; the existing `kwid.blend` stays as the source of the procedural fallback `kwid.glb`). Steps:

1. Import the Tripo shell. Fit it to the frame contract and the target dimensions below by non-uniform scaling and placement only, with no topology rework.
2. Split the shell into material regions by face selection: paint, glass, lamps, black plastic, grille. The grille centre and any embossed logo or brand text are flattened or removed (R31).
3. Model the Outsider add-on parts as separate objects on top of the shell: roof bars with Citron accents, front and rear skis, and cladding where the Tripo shell lacks it.
4. Rebuild the wheels in `modeling/cars/kwid_wheels.blend` at 165/70 R14 with two-tone Flex Wheel covers, keeping the `Wheel_*`/`Hub_*` contract.

Region boundaries on a generated mesh can be less crisp than on a hand-built model. Implementers verify with `look` and `scripts/shot_car.mjs` screenshots before export. The procedural fallback `kwid.glb` is kept unchanged as the last `shellChain` step. Everything is licence-clean: the Tripo shell was produced for this project and the add-ons are modelled in-house. The `LEEME` text inside the blend gets an update.

**Export.** Export uses `scripts/kwid_wheels_export.py`: wheels go to `kwid_wheels.glb`, and `--body` sends the body to `kwid_body.glb`. The script header's ground reference changes from `y=-0.55` to `y = −0.557` (settled CoM, §4.1). `KWID_ASSET_URL` in `src/render/sportBody.ts:16` points at `kwid_body.glb`. `kwid_tripo.glb` stops shipping once `kwid_body.glb` replaces it, and the Kwid `shellChain` loses the `loadKwidRaw`/`loadKwidBody` steps. The fallback order stays `kwid_body` → `kwid.glb` → `loadKwidProceduralBody`. `bodyShiftZ` becomes 0, because the fitted body is aligned to the physics hubs. `PROFILE_KEEP` (`sportBody.ts:345`) becomes the per-car `visual.tireProfileKeep`, with the Kwid at 1.0: the wheels are modelled at their true 70 % profile.

**Frame contract (body).** The game frame is X = width, Y = up, Z = length (+Z forward). The origin is at the CoM. The ground is at y = −0.557. Axles are at z = +0.945 / −1.478 and hubs at y = −0.277.

**Target dimensions** (R30, each ±3 %): length 3.731, width 1.579 (no mirrors), height 1.481, wheelbase 2.423, overhangs 0.704 / 0.604, ground clearance 0.185. The wheel arch radius must be at least `wheelRadius + 0.12`, which is the `archR` at `carMesh.ts:165`. Wheels must clear the arch through `BUMP_LIMIT` 0.095 m (R33).

**Parts and names.** Children of the body root use free names. Wheels follow the existing contract, `Wheel_{FL,FR,RL,RR}` and `Hub_{…}`, read by `loadKwidShell` at `sportBody.ts:345,356`.

| Object | Material(s) | Notes |
|---|---|---|
| `Body` (fitted Tripo shell, paint region) | `Paint` (Vermelho Fogo, sRGB about #A8161C, metallic 0.4, clearcoat; calibrate to the catalogue swatch) | Main shell. Single colour, no selector (R32). |
| `Cladding` | `PlasticBlack` (rough 0.8) | Wheel-arch flares, sills, lower bumpers, door protectors |
| `SkiFront`, `SkiRear` | `SkiSilver` | Outsider skid plates |
| `RoofBars` | `PlasticBlack` + `AccentCitron` (about #C8D400) | Longitudinal bars with Citron accents |
| `Glass` | `GlassTint` (transmission/opacity 0.35) | Windscreen, sides, backlight |
| `LightsFront`, `LightsRear` | `LampClear`, `LampDRL` (emissive), `LampRed` | Split DRL-over-headlamp layout, rear clusters |
| `Grille`, `Mirrors`, `Handles` | `PlasticBlack` | **No badges, logos or brand text** (R31). The grille centre is a plain surface. |
| `Wheel_*` | `Rubber` | 165/70 R14: outer radius 0.293, bead 0.1778, width 0.165. Centred on the hub, axle along +Z (exporter frame). |
| `Hub_*` | `CoverDark`, `CoverLight` | Two-tone Flex Wheel cover (dark graphite with silver spokes) |

**Budget** (R35, R45; D12 has no byte budgets, but this story must not grow the payload):

- Body at most 50 k triangles and at most 900 KB `.glb`
- Each wheel set at most 6 k triangles, the set at most 450 KB
- Flat materials only, no textures, no Draco (the loader has none)

The Kwid total drops from 1.68 MB (`kwid_tripo` 1.03 + wheels 0.45 + `kwid.glb` 0.20) to at most 1.55 MB. Verification uses `pnpm build` plus `du` on `dist/assets/cars`, the shell-retention behaviour of D12 (per-car promise cache, no new fetch on re-select, checked by the existing launch V-cycle), and `scripts/shot_car.mjs` screenshots for the stakeholder.

## 7. Audio (`src/audio/gameAudio.ts`) (R36, R37)

**Per-car mapping.** `setCar` and `loadEssential` cache `this.ea = CARS[id].engineAudio`. `update` computes `rpmN = clamp((rpm − ea.rpmIdle)/(ea.rpmMax − ea.rpmIdle), −0.1, 1.15)` and `rate = ea.rateMin + ea.rateSpan·max(0, rpmN)`. For the 4x4 this is bit-identical to `:389-390`, and the same expression is extracted as an exported pure function `engineRate(ea, rpm)` for the unit test.

For the Kwid the rate is exactly `rpm/2400`. That puts the loop's 60 Hz base firing tone on the true 1.5 order: 21 Hz at idle, 75 Hz at 3000 rpm, 155 Hz at the limiter. The hard-coded 900/6800 at `gameAudio.ts:389` and `panel.ts:278` are removed (R37/R38).

**Synth layer** (Kwid only, `ea.synth !== null`). Nodes are built once in a cold `ensureSynth()` after the context exists:

- `OscillatorNode` A with a `PeriodicWave` at the firing frequency `f = 1.5·rpm/60`. Harmonics 1, 0.55, 0.35, 0.2, 0.12, with a slight odd-harmonic emphasis for rasp.
- `OscillatorNode` B, a sine at `f/3` (the 0.5 order, cylinder-to-cylinder unevenness), with gain `halfOrderMix`.
- `OscillatorNode` C as an LFO at the 1.0 order (`rpm/60`) driving a `GainNode` amplitude modulation. Depth is `rockDepthIdle` at idle, fading to 0.05 by 3000 rpm. This is the audible rocking couple with no balance shaft.
- A `WaveShaperNode` (a soft-clip curve built once) followed by a `BiquadFilterNode` lowpass at `600 + 0.6·rpm` Hz, then the layer gain into `master`.

Per frame the code only calls `setTargetAtTime` on `frequency`, `gain` and `detune`, with τ of 0.02–0.06 s, the same pattern as `setLoop` (`:532-541`). It creates no nodes, arrays or closures, so there are no per-frame allocations.

Gain follows load (`telemetry.engineLoad`, a new field: crank torque / full-load torque). On car switch the layer is ramped to 0, not stopped.

**Shift cut** (R37). `telemetry.driveCut < 0.5` ducks the loop to `ea.cutDuck` (0.55) and the synth to 0.25, with τ = 0.015 s. Together with the kinematic rpm drop, every shift is a clear gap with a pitch fall. With `cutDuck` 0 the 4x4 is unchanged.

There are no new recordings and no new files (R37, D12).

## 8. Parity strategy (R41) and determinism (R42)

1. **Baseline first (task 1, before any `src/` change).** Add `stateHash(v)` to `physics-smoke.ts`: FNV-1a 64 (two `Math.imul` 32-bit lanes) over the raw IEEE-754 bits of position, quaternion, velocity, omega, and per-corner `s, sdot, wheelOmega, kappa, alpha, tireLoad`, plus `rpm` and `gear`. It writes into one preallocated `Float64Array` with a `Uint32Array` view.
   - Run six scripted sequences per car for the Tesla and 4x4 on flat ground and on the small-world terrain: 12 s full throttle, 30→0 m/s braking, a 4 s sustained corner at 15 m/s with steer 0.3, the balance sequence of `:1120-1160`, 3 s of reverse, and a handbrake turn at 15 m/s.
   - Hash at 1 s checkpoints. Record the pre-story Kwid metrics too (0–100, rpm rise rate in 1st, wheel spin-up), as the R9 comparison baseline.
   - Commit the constants as `scripts/fixtures/e2s2-parity.ts`, captured on the unmodified tree.
2. **Every later task** must reproduce the Tesla and 4x4 hashes **bit-exactly**. That is stricter than the spec's "within the existing tolerances". The existing D8 GOLDEN (`zero-alloc-workload.ts:83-97`) stays green unchanged as a second, independent lock.
3. **Why bit-identity holds by construction:**
   - The legacy data reproduces each original expression with the same operands in the same order: `6250 + 0·t`, `brakeBase·0.31`, `rpm − 0` over `6800 − 0`, `−18·(rpm/1000)`.
   - The new branches select the legacy expression whenever the data value is the legacy one (`muLongScale === 1`, `cutRamp` 0, `refl > 0` guard, `aids === null`).
   - The kinematics objects are the same references.
   - The predicted-rpm guards are provably always true for the legacy ratios (§3.2).
4. **Audio and HUD parity.** `engineRate` and `tachFill` are pure exported functions. A `node:test` unit (D11 style) sweeps rpm 0–8000 in 1 rpm steps for the Tesla and 4x4 data and asserts `Object.is` equality with the legacy formula. A launch-check assertion covers `#aids` and `#rpm-redline` staying hidden for the Tesla and 4x4.
5. **Determinism (R42).** Run the Kwid "aids gauntlet" twice: 0–100, ABS stop, grass launch, handbrake-provoked ESP event, HSA hold. The two hashes must be identical. Everything runs under `node --predictable` as today (`pnpm test`).

## 9. Verification: new headless scenarios (`scripts/physics-smoke.ts`)

A new section `E2-S2 · Kwid`. A `FlatSampler` (`heightAt = 0`, `surfaceInfoAt` → asphalt μ 1) gives the flat dry road, `SlopeSampler(grade)` gives `heightAt = grade·z`, and `GrassSampler` gives μ 0.4. All scenarios use the Kwid default preset with aids at their defaults unless stated (R47).

| # | Scenario | Assertion (R) |
|---|---|---|
| K1 | OEM read-back | ratios, reverse and final exact; mass, wheelbase, track, overhang-derived contacts; `frontShare` measured from settled tire loads within 58–63 %; settled clearance 0.185 ± 0.005; loaded radius `wheelRadius − mean front deflection` within 0.27–0.29; unloaded radius 0.293 ± 0.005; per-car kinematics are not the Tesla objects (R5, R13–R16, R21, R40) |
| K2 | Engine curve sweep 850→6200 | peak power 47.5–52.5 kW at 5250–5750; peak torque 87.4–96.6 N·m at 4000–4500; min/max over 4000–5500 ≥ 0.94; P(5500) ≤ 52.5 kW; idle within 750–1000; limiter within (5500, 6500] (R1–R4) |
| K3 | 0–100 km/h, flat | 12.5 ≤ t ≤ 15.5 s; max rpm < limiter; ≥ 2 upshifts; ESP and TCS never active (R6, R10, R25) |
| K4 | Shift gap | in K3, each upshift's `driveCut < 0.5` duration within 0.15–0.40 s (target 0.25 ± 0.03); rpm ≤ limiter + overrev during restore (R7) |
| K5 | No hunting | 60 s at 60 km/h held by a P controller on throttle: ≤ 1 gear change after 10 s; also at 30 and 90 km/h (R6) |
| K6 | vmax, 180 s full throttle | terminal speed (Δv < 0.05 km/h over 5 s) within 145–160; gear 5; rpm < limiter (R11) |
| K7 | 80–120 in 5th | `setGearHold(4)`, 20 ≤ t ≤ 32 s (R12) |
| K8 | Reverse | rpm / wheel rpm = 3.090·4.214 ± 1e-9; gear telemetry 0 (HUD "R"); `driveCut` dips on the direction change (R8, R39) |
| K9 | R9 response | lighter wheel inertia than baseline; post-upshift rpm settle within cut + ramp + 0.05 s; unloaded-wheel spin-up during the cut faster than the pre-story Kwid baseline. Reported, then stakeholder review. |
| K10 | Ride read-back | `rideMetrics` with Kwid kinematics: f_F within 1.0–1.6, f_R within 1.1–1.8; steady 0.5 g roll angle > 1.4 × Tesla's at the same demand (R17) |
| K11 | Turning circle | 2 m/s, full lock, 8 s: the outer-front tire outer-edge path diameter (max chord over one loop) is 10 ± 0.5 m (R18) |
| K12 | Skidpad | constant 30 m radius tracked by a steer P controller, speed ramped 0.05 m/s²; max over 0.5 s windows of `speed·yawRate` within 0.70–0.90 g (R19) |
| K13 | Balance | the existing per-car loop (`:1128-1160`) runs for the Kwid with aids ON; additionally `aidEsp` stays idle there (R20, R25) |
| K14 | 100→0 ABS | flat, full brake, straight: 38 ≤ d ≤ 45 m; no 50 ms window with \|κ\| > 0.30 above 5 km/h; ABS active; teeth: with `aidAbs` 0, fronts lock (κ < −0.9) (R22, R23) |
| K15 | ABS on grass + steer | 20 m/s, full brake, steer 0.3: ABS on gives \|yaw rate\| > 0.05 rad/s and no lock; ABS off gives fronts locked and yaw about 0 (R23) |
| K16 | TCS | dry, full throttle from rest: excess `(ωR − v)/max(v, 1.2)` never > 0.15 for > 0.5 s. Grass: TCS on meets the same limit; TCS off exceeds it (teeth) (R24) |
| K17 | ESP | 60 km/h steady corner, handbrake yank 0.4 s: ESP on has peak \|β\| < ESP-off peak − 3°, and \|r\| 1 s after release < 35 % of peak; `aidEsp` active. Gentle 0.3 g corner and K3/K14 show no activation (R25) |
| K18 | HSA | `SlopeSampler(0.08)`: stop with brake, release, 1.9 s later displacement < 0.05 m; at 2.3 s the car rolls back; on 3 % no hold; teeth via a cold test-only clone of the Kwid spec with `hsa.holdTime 0` (R26) |
| K19 | No aids on others | Tesla and 4x4 `aids === null`; telemetry aid fields stay `Infinity` through K14/K16-style inputs (R29) |
| K20 | Determinism | gauntlet run twice gives equal `stateHash` (R42) |
| K21 | Parity | §8 Tesla/4x4 golden hashes bit-exact (R41) |
| K22 | Alloc tripwire | new `runKwidAidsWorkload` in `scripts/zero-alloc-workload.ts`: N = 9000 Kwid substeps driving the gauntlet (all aids and shifts active), zero `heapUsed` delta over 3 reps under `--expose-gc`. The D8 Tesla workload and its GOLDEN stay untouched. Layer A `REGIONS` gains `DriverAids.*`, `Drivetrain.curveTorque` and the new `tireForces` branch (R43) |

The existing balance scenario (`physics-smoke.ts:1120-1160`) keeps its loop over all three cars, unchanged. The existing cut scenario (`:1084-1118`) stays as the legacy-box test.

## 10. Pillar sections

### 10.1 RNF-02: performance

- **Zero allocations in `Vehicle.step`.**
  - All new state is preallocated once: `Float64Array`s and scalars in `DriverAids`, the curve arrays in `Drivetrain`, new `WheelTorques`/telemetry fields initialised in constructors. This is the D6 idiom.
  - No closures, no tuple destructuring (the curve loop is indexed), no `Math.max(...spread)`, no strings in the step.
  - Enforced statically by the Layer A scan (`scripts/zero-alloc-scan.ts`) over the extended `REGIONS`, and at runtime by the K22 tripwire plus the unchanged D8 workload.
- **CPU.** The aids add about 40 flops per wheel plus one division for `r_ref` per substep, and nothing at all for the Tesla and 4x4 (`aids === null`). The curve lookup is at most 14 segments, linear as today. At 300 Hz × a few substeps this is negligible next to the existing tire and contact work.
- **Render.** The new body has at most 50 k triangles and no textures (§6). The Kwid shell payload drops by at least 130 KB. The tach red-zone overlay is positioned once per car switch. The HUD aids indicator mutates the DOM only on state change.
- **Audio.** Three oscillators, a waveshaper and a biquad, built once, with `setTargetAtTime` per frame only (no per-frame allocations, as `gameAudio.ts:7-9` already requires).

### 10.2 RNF-04: correctness

- **Suites.** `pnpm test` (unit + physics smoke, including K1–K22 and the existing balance, cut, steering, sinkage and Nordschleife scenarios), `pnpm check:launch` (clean console and page, Kwid selection V-cycle, `#aids`/`#rpm-redline` hidden for Tesla/4x4), `pnpm check:touch` (aids indicator rect does not intersect `#touch-controls`), and `./scripts/validate.sh` must all be green at converge.
- **Asset failure.** If `kwid_body.glb` is missing or fails to parse, the `shellChain` falls back to `kwid.glb` (procedural) and then to the built-in procedural body. Load failures are caught and return `null`, so no console error is raised (`sportBody.ts:316-327` pattern).
- **Audio failure.** If the context is missing, `ensureSynth` is a no-op. Synth construction is wrapped in the same silent-degrade policy as deferred layers (D12).
- **Physics robustness.** The NaN safety net (`vehicle.ts:1146`) stays. The aid outputs are clamped: brake torques ≤ data caps, torque factor in [floor, 1], ABS pressure in [0, 1]. They cannot inject energy: brakes use the existing non-reversing ω update at `:976-981`. The "Estabilidad con parámetros extremos" scenario (`:873`) is extended to the Kwid.

## 11. Alternatives considered

| Alternative | Decision |
|---|---|
| Branch on `carId === 'kwid'` for gearbox and aids | Rejected: D10 forbids identity branches. All behaviour is data-gated. |
| Fix the sprung-only translational mass for all cars (`vehicle.ts:1084`) | Rejected: it changes the Tesla and 4x4 (R41) and their vertical coupling. The 14 % quirk is absorbed in the Kwid calibration (§4.6/4.7) and logged as tech debt. |
| Clutch-slip launch model (engine rpm floor at about 2800 below lock) | Rejected: the envelope gives 12.2 s for 0–100, below the R10 band, and it adds state. |
| A full engine rotational DOF with a slipping clutch | Rejected for this story: largest R9 benefit, but a new stiff DOF at 300 Hz and a deep op-order change. Could be a follow-up story. |
| Single μ, tuned between R19 and R22 | Rejected: at any single μ, lateral within 0.70–0.90 g means 47–52 m stops (§4.6). Anisotropic `muLongScale` is physically motivated and legacy-neutral. |
| Separate `rollingRadius` field | Rejected: 0.293 unloaded plus 185 N/mm tire stiffness produces the 0.280 loaded radius natively. |
| Per-axle track | Rejected: 1.385 is within ±3 % of both 1.387 and 1.382, and it avoids touching `buildCornerDefs` x-placement. |
| ESP as a full observer/MPC, or a PID on β | Rejected: a hysteresis threshold on a bicycle-model reference is deterministic, cheap and standard. |
| HUD toggles as 0/1 range sliders | Rejected: a checkbox (`kind: 'toggle'`) is the right affordance and stays generated from `PARAM_SPECS` (D2). |
| New recorded engine audio | Out of scope (spec). |
| Rebuild the Kwid from primitives in Blender | Rejected by the stakeholder (2026-11-22): it loses the authentic Tripo silhouette. Fitting and segmenting the existing shell keeps it and is less work. |
| Regenerate with AI or import a Sketchfab model | Rejected: licence and brand-mark risk (R31/R35), and it may cost credits. |
| Keep `kwid_tripo.glb` as a mid fallback | Rejected: it carries the old proportions (bodyShiftZ −0.053, 1.42 m track) and 1 MB of payload. |

## 12. ADR proposals (appended to `docs/decisions.md` as D14–D19 by T19; proposal numbers kept in brackets)

- **D14 [proposal D13] — Per-car powertrain, brake and tire data with legacy transcription.** Engine, gearbox, brakes and tire move into `CarSpec`. The Tesla and 4x4 reference exact `LEGACY_*` constants, and bit-identity is proven by pre-story FNV state hashes.
- **D15 [proposal D14] — Data-gated driver aids module (`DriverAids`).** ABS uses a slip-hysteresis modulator, TCS a torque-plus-brake controller, ESP a bicycle-model yaw reference with outer-front/inner-rear braking, and HSA an edge-triggered 2 s hold. It is `null` for cars without aids and toggled through 0/1 params rendered as checkboxes.
- **D16 [proposal D15] — Reflected engine inertia and anisotropic friction ellipse.** These are the physically correct levers that let R10 and R19/R22 coexist under the sprung-only translational model. Both are identity at their legacy values.
- **D17 [proposal D16] — Per-axle suspension kinematics in car data.** MacPherson and twist-beam for the Kwid. The Tesla and 4x4 reference the existing objects.
- **D18 [proposal D17] — Per-car engine audio map plus synthesized firing-order layer.** The rate map comes from data. A Web Audio 1.5-order layer (cold-built nodes, `setTargetAtTime` only) and a data-driven shift-cut duck. No new recordings.
- **D19 [proposal D18] — Kwid asset rebuilt in Blender; `kwid_tripo.glb` retired.** `kwid_body.glb` plus regenerated wheels with an exact-dimension, no-logo, flat-material contract. Kwid payload is at most 1.55 MB.

## 13. Risks

| Risk | Mitigation |
|---|---|
| **R9 against R10 tension.** Realistic reflected engine inertia (needed for 0–100 ≈ 13–14 s) makes in-gear rpm rise *slower* than the current over-powered Kwid (about 119 N·m through a 6-speed). | K9 measures the proxies (lighter wheels, quick post-shift settle) and the stakeholder judges at the functional review. If it is rejected, the follow-up is the engine-DOF alternative (§11). **Flag to the coordinator.** |
| ESP fights the R20 understeer assertion or K12's limit, because understeer intervention near 0.7–0.85 g reduces `aF − aR` or caps the skidpad. | Generous understeer threshold (0.10 + 0.30·r_ref), `muRef` set to the model's real limit, front-saturation gate. K13 asserts ESP is idle in the balance scenario. Fallback: understeer ESP is disabled by data (`usGain 0`), oversteer ESP is kept. |
| Tire model limits at 0.7–0.9 g. Pacejka plus `fzNominal` 4000 gives the Kwid a +8–15 % load factor. There is no camber-thrust nuance from the MacPherson. Lateral g depends on roll-centre heights. | `tireMu` is calibrated against K12 (not against theory), then `muLongScale` against K14, in that order. |
| Envelope over-optimism: the real sim adds tire slip and drag on wheel loads, so it is probably slower. | Calibration levers and ranges (§4.7). The K3 band has about 0.7 s of margin below the envelope. |
| Cruise upshift does not trigger, so vmax ends in 4th at about 160 km/h, at the band edge. | K6 asserts gear 5. `cruiseUpshiftAccel` and its +500 rpm margin are tunable data. |
| ABS limit-cycle at 300 Hz with I_eff changes (declutch on brake). | Declutch removes reflected inertia during hard braking. The release/apply rates are bounded. K14 window check. |
| HSA interplay with the auto-R selector (`vehicle.ts:744`): holding the brake at standstill engages R, so the pedal becomes reverse throttle. | The trigger is the pedal edge, independent of R state. K18 covers forward-uphill and reverse-downhill. |
| Visual wheels outside the arches with the softer, longer travel. | The arch radius rule and the K10/`Visual sincronizado` extension at `BUMP_LIMIT`; stakeholder screenshots. |
| Payload or shell-retention regression from the asset swap. | `du` check against 1.55 MB; launch V-cycle zero re-fetch (D12). |
| Brand or trademark leakage in the model. | Contract table forbids badges and text; the validator inspects the `.glb` node and material names. |
