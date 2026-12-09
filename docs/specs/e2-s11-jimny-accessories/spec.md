# E2-S11 — Jimny off-road accessories

Status: approved by stakeholder 2026-12-09. Design and tasks waived (visual-only change; see ADR D44). References: `docs/specs/e2-s10-jimny-body-detail/spec.md`, `docs/specs/e2-s8-suzuki-jimny/research.md`, ADRs D26, D33 and D43.

- R1. Rear ladder and roof rack: a black rear ladder on the right rear quarter as seen from behind (stakeholder correction, 2026-12-09; D45). The ladder mounts to the fixed body and leaves the gate free to swing. It shall not cover the tailgate hinges (right side), the tail lamps or the spare wheel. It climbs to a low black roof rack (perimeter frame plus crossbars) mounted on the drip rails. The green roof stays visible between the bars.
- R2. Snorkel: a black raised air intake running up the right A-pillar, from the front wing to above the roofline, with a forward-facing head.
- R3. Side steps and mud flaps: black side steps under both doors, plus black mud flaps behind each wheel. The steps and flaps shall not reduce the breakover angle below 28°, and the flaps shall not reduce the departure angle below 49° (D33).
- R4. Front bar and hooks: a black tubular front bar with two red tow hooks and two round auxiliary lamps. The approach angle measured on the visual shall stay at or above 37°.
- R5. Constraints:
  - Visual only. No change to physics, gameplay or `src/vehicle/`. The accessories live in `jimny_body.glb`, built by `scripts/jimny_build.py`.
  - Existing material zone names are kept. New zones are allowed only if needed: `RedHook` for the tow hooks, with the auxiliary lamps using `Lamp`.
  - Green roof, wheelbase, axle origins and game-frame orientation are unchanged.
  - Total GLB size is at most 1.6 MB.
  - Original, unbranded, text-free work.
- R6. Evidence:
  - Renders: front 3/4, rear 3/4, side and straight rear.
  - Measurements: approach, breakover and departure angles, plus overall height with the rack and snorkel.
  - GLB byte counts.
  - Passing `pnpm check:launch` and `./scripts/validate.sh`.
