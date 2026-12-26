# Specification — Suspension Lab

> Version: 0.1 · Date: 2026-10-14 · Status: in iteration
>
> Process: **spec-driven development**. This document is the product's source of truth. Decisions are recorded in [`decisions.md`](decisions.md) and pending work in [`backlog.md`](backlog.md).

## 1. Context

- **Product:** a browser driving game built around a real-time multi-body suspension simulation — four wheel contacts, independent or solid-axle suspension, per-wheel travel/load telemetry, and live tunable setup.
- **Stack:** Vite + TypeScript + three.js, pnpm. Deploys to Vercel (static `dist/`).
- **Strategy:** feel-first realism (body roll/pitch, surface feedback, granular skid audio) over arcade handling; every tunable parameter exposed in-app.

## 2. Users

- **Primary:** driving/physics enthusiasts on desktop (keyboard + mouse) and on phones (touch + tilt steering).
- **Secondary:** the developer tuning the model via telemetry and setup sliders.

## 3. Problem

Arcade web racers fake weight transfer. Suspension Lab simulates it: spring/damper/kinematics per corner, surface-dependent grip, load-sensitive audio — and shows it happening live.

## 4. Scope

### In

1. Real-time rigid-body vehicle with per-wheel tire grip (Pacejka-style), independent corner suspension or linked solid axles depending on the car.
2. Garage: 4 cars (sport/Tesla-like, offroad 4x4, Kwid FWD, and Suzuki Jimny JB74 4x4 with part-time 4WD), each with distinct mass, aero, and drivetrain.
3. Tracks, four in all: Barranquilla (asphalt, small world), Nürburgring Nordschleife 1:1 (streaming world), and two in the Valle de Cocora, the short Trocha (4x4 trial) and the 28 km Paseo (PC only).
4. Desktop input (keyboard/mouse orbit+zoom) and phone input (touch buttons + accelerometer tilt steering, phone-only UI).
5. PC start screen, pause and settings with a manual graphics level (Alta/Baja); live tuning drawer generated from `PARAM_SPECS` with telemetry; driving HUD, minimap, race director (laps/timers), granular game audio.
6. Deterministic validation: headless physics suite, launch suite, touch suite.

### Out

- Multiplayer or networked leaderboards.
- Visual damage modeling.
- Custom user content (tracks/cars) upload.

## 5. Functional requirements

- **FR-01 — Driving:** keyboard drive (WASD/arrows, space handbrake, shift test mode, R reset with countdown, C camera, Esc or P pause, T track, V car, M start screen, O tuning drawer, H controls, N sound, L transfer-mode cycle on transfer-equipped cars).
- **FR-02 — Phone driving:** touch buttons (steer/gas/brake/handbrake/reset/pause/menu/camera/fullscreen) visible on coarse-pointer devices only; tilt-to-steer with permission flow, center calibration, and invert toggle; persisted chase camera while driving. The transfer button is visible only on coarse-pointer devices with a transfer-equipped car selected, shows the current mode, and follows the keyboard cycle without covering driving controls.
- **FR-03 — Garage:** V cycles through the 4 cars. Switching rebuilds the visual shell live, applies the setup preset, and respawns at the active track start.
- **FR-04 — Tracks:** track switch swaps the active world (small 320 m, streaming ring, Trocha or Paseo del Cocora), respawns the car, and updates badge/minimap/race director.
- **FR-05 — Tuning:** every adjustable parameter declared in `src/vehicle/params.ts`; panel sliders generated from `PARAM_SPECS`; presets per car.
- **FR-06 — Race:** lap counting, last/best times, surface badge, wrong-way warning, countdown on reset.
- **FR-07 — Failure visibility:** any boot or loop exception surfaces a visible error panel with technical details (never a mute loader).

### Jimny-specific requirements

The [E2-S8 story specification](specs/e2-s8-suzuki-jimny/spec.md) defines the detailed requirements and acceptance bands.

| Area | Requirement |
| --- | --- |
| Powertrain (R1–R14, R20–R22) | Model the K15B engine, five-speed gearbox with automatic gear selection, and part-time 4WD: 2H rear drive, 4H locked four-wheel drive, and 4L locked four-wheel drive with low range and forward idle crawl. |
| Transfer controls (FR-01, FR-02; R15–R19, R63) | Cycle 2H → 4H → 4L → 2H by keyboard or phone, or select a mode in the tuning panel. Changes between 2H and 4H require less than 100 km/h; engaging or leaving 4L requires less than 1 km/h. Refusals display a notice and retain the current mode. The HUD shows the engaged mode. Selecting the Jimny starts it in 2H; resetting preserves the mode. The generic drive-split slider is hidden. |
| Suspension and grip (R23–R37) | Use coil-sprung solid axles front and rear with articulated travel, axle-mounted differential housing contacts, and all-terrain tires with per-surface grip. Independent suspension remains unchanged on the other three cars. |
| Driver aids (R38–R47) | Default ABS, brake-LSD traction control, and ESP to on; suspend ESP in 4L and show its status. Provide hill-start hold and an off-by-default hill descent control toggle for 4H and 4L. |
| Presentation (R48–R61) | Use lazy-loaded fitted Jimny body and wheel assets, a procedural fallback, visible articulated axles, a K15B engine sound, and matching gear and rpm HUD information. |
| Verification (R64–R71) | Keep existing-car trajectories bit-exact and Jimny runs deterministic. Evaluate Jimny calibration bands at its default preset; enforce zero per-step allocations, the 1.25× Kwid substep cost limit, and passing four-car launch and touch suites. |

## 6. Non-functional requirements

- **RNF-01 — Simulation determinism:** physics runs at a fixed `1/300 s` step decoupled from render; identical inputs produce identical trajectories.
- **RNF-02 — Performance:** 60 fps target on typical hardware; zero allocations inside `Vehicle.step`; capped substeps per frame with a max-frame-dt clamp.
- **RNF-03 — Physics/render agreement:** the analytic terrain function is the single height source for physics and mesh; road carving never leaves grass above asphalt.
- **RNF-04 — Correctness:** zero console/page errors in the launch suite; `pnpm test`, `pnpm check:launch`, and `pnpm check:touch` green before a story converges.
- **RNF-05 — Phone fit:** on coarse-pointer devices the HUD, minimap, panel, and menu compress to small-button layouts that never cover the driving controls.
