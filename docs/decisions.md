# Decisions (ADR log)

Format (gate-enforced): `## D# — title · yyyy-mm-dd · status`
Status: `accepted` | `pending` | `postponed` | `superseded`.

## D1 — Fixed-step 1/300 s physics decoupled from render · 2026-10-01 · accepted

The tire model is too stiff for frame-rate steps. `Vehicle.step` runs at `PHYSICS_DT = 1/300 s` with an accumulator, capped substeps, and a max-frame-dt clamp; render interpolates between substeps. Guarantees RNF-01 determinism.

## D2 — Single source for tunable parameters · 2026-10-01 · accepted

Every adjustable parameter is declared in `src/vehicle/params.ts` (`PARAM_SPECS`); the UI panel is generated from it and car presets apply through `ParamStore`. No orphan constants in UI or physics code.

## D3 — Analytic terrain shared by physics and mesh · 2026-10-01 · accepted

`Terrain.heightAt` is the single height source; the render mesh and road carving derive from it, so physics and visuals can never disagree (RNF-03).

## D4 — Adopt spec-driven development (GIV port) · 2026-10-14 · accepted

Port the SDD flow from `giv/page`: `docs/spec.md` source of truth, per-story `docs/specs/<story>/` artifacts, `sdd` coordinator runbook, spec-author/implementer/validator roles, `./scripts/validate.sh` gate with pre-commit hook, one branch per story, stakeholder gates via the `question` tool. Adaptations vs GIV: pillars are performance + correctness (no security pillar — no secrets/forms backends here); roles run through the available `subagent` tool (no model tiering, no `jev_route` task router); the gate runs typecheck + physics tests + build (browser suites stay per-story manual); docs/code/commits in English, UI copy in Spanish.

## D5 — Gate files bootstrap exemption · 2026-10-14 · accepted

`scripts/validate.sh` and `.githooks/*` are outside the `main` allowlist so the gate cannot be weakened casually — but that blocks the initial harness install itself. Exemption: those paths may be ADDED on `main` only when absent from HEAD (one-time bootstrap); any later change requires a story branch. Implemented in the branch-policy step; no `--no-verify` bypass was used to land the harness.

## D6 — Hot-path allocation discipline: out-params + class-owned scratch · 2026-10-14 · accepted

All step/frame-path code (`Vehicle.step`, `CameraRig.apply`, `CarMesh.update`/`updateArm`, `GroundTiles.update`, `Minimap.update`, `RaceDirector.update`+`paint`) writes into caller-owned storage via out-params and class-owned scratch temporaries allocated once at construction/module scope. No pools or free-lists. Enforced by the Layer A static allocation scan (`scripts/zero-alloc-scan.ts`, run via `pnpm test`): it fails on allocation syntax in the hot-path regions. Rationale: V8 escape analysis is JIT-dependent and untestable; source-level guarantees are the only enforceable form of RNF-02. From E3-S1 design §9 (proposed D6).

## D7 — Fixed-capacity race history: ring buffer, overwrite-oldest, CAP = 256 · 2026-10-14 · accepted

`RaceDirector` history is two `Float64Array(HISTORY_CAP)` (t, p) + `head`/`size` indices with `HISTORY_CAP = 256`, covering the 3 s wrong-way window to ~85 fps sustained. Push overwrites oldest when full — no `push`/`shift`. Wrong-way trigger (−12 m), clear (> −2 m), and the `speedKph > 5` gate are unchanged. From E3-S1 design §9 (proposed D7).

## D8 — Zero-alloc enforcement acceptance parameters: N = 9000, M = 360, 1e-6 m / 1e-9 rel · 2026-10-14 · accepted

Layer B runtime tripwire pins N = 9000 phased physics substeps (30 s @ 300 Hz) and M = 360 frames (6 s @ 60 fps, 120 per camera mode, arms hidden 0–179 / visible 180–359), asserting zero `heapUsed` delta across 3 repetitions under `node --expose-gc`, plus a trajectory/telemetry parity fixture within 1.0e-6 m absolute / 1e-9 relative (booleans exact). The static Layer A scan is authoritative; the heap tripwire is a backstop. From E3-S1 design §9 (proposed D8).

## D9 — Small-world surface index + unified query + wheel-slot memo + 240 budget · 2026-10-14 · accepted

Small-world surface queries run through a dedicated `SmallSurfaceIndex` uniform grid (CELL = 8 m > R_MAX 6.9 m, so a 3×3 block provably contains every candidate) reducing to min-array-index for exact legacy first-match parity, a unified `surfaceInfoAt(x, z, out)` returning kind + `mu = SURFACE_MU[kind]` in one evaluation (road → paddock → whoops → grass order unchanged), and Vehicle-owned 5-slot (4 wheels + center) `stepId` memoization so each position evaluates at most once per substep. Per-substep budget 240 = 5 slot evaluations × 48 candidates/query, enforced by an instrumented smoke test (typical ~15–30, observed max=120/mean=65.1) and a 90601-probe 100% parity sweep asserting the 48/query ceiling (observed max=35). Ring path untouched (`RingTerrain`/`SwitchableTerrain` inherit the sampler fallback). From E3-S2 design §8 (proposed D9).

## D10 — Data-driven car pipeline · 2026-10-14 · accepted

Every value previously keyed by car identity now lives in `CarSpec` (`src/vehicle/cars.ts`): suspension hardpoints + tire-width factor, visual scalars/builders/shell chains, and the engine loop per car. Selection resolves from data on cold paths only (`Vehicle.setCar` via `buildCornerDefs`, the `CarVisual` constructor plus the async `create` attach-registry walk, `GameAudio.setCar`); hot paths (`Vehicle.step`, `CarMesh.update`/`updateArm`, `GameAudio.update`) keep reading baked instance fields, so D6 holds (Layer A scan regions unchanged, Layer B N=9000/M=360 tripwire green). Car-related E2E expectations derive from the roster exposed on `window.__sim` plus live sim state; track-order and badge-string literals stay frozen for E3-S4. The data-drivenness gate is a test-only synthetic fourth car in the headless smoke suite that FAILs on any hardcoded branch; the shipped roster stays 3 with exact per-car personalities (T8 parity: headless corner dumps byte-identical both sides, per-car smoke values distinct, launch green with zero console/page errors; the kwid deep-fallback contour carry-over is recorded as sanctioned per design §4). From E3-S3 design §12 (proposed D10 — D10 was the next free number, used as proposed).

## D11 — Headless race-rules suite + literal-free E2E oracles + minimal blocking lint · 2026-10-15 · accepted

Race rules (R1–R10) are proven by a `node:test` + `node:assert/strict` suite run headless as `node --test` over compiled output (`test:unit`; `test` runs unit-then-physics) with zero new dependencies — the same compile-then-run shape as the physics smoke. Observability is a cold/test-only contract: a per-test fake-`document` stub (`getElementById` returning `{ textContent, hidden }` records) proving painted text, plus additive scalar readonly getters on `RaceDirector` proving counting/semantics that `paint` throttles or hides; neither seam is called from any hot path (`update`/`paint` bodies byte-identical, D6 holds). The `tracks()` snapshot on `__sim` (built live from `TRACK_ORDER` + `TRACKS`, ring excluded) is the single track-content oracle for E2E: launch order/badges/counts/menu-pick derive from it with menu DOM as the independent cross-oracle, camera count derives from distinct observed `cameraRig.mode` values, and the touch visible set derives from the canonical control set minus sensor/tilt gating; behavior literals (camera bounds, throttle/steer values, timing/speed thresholds) stay literal per R15. Lint is an ESLint flat config (typescript-eslint recommended for `*.ts`, base recommended for `.mjs` scripts, `src/` + `scripts/` scope) wired as blocking `pnpm lint` (`--max-warnings=0` shape) in the gate; the lint toolchain is dev-only tooling, outside the zero-new-deps constraint that binds the unit runner. From E3-S4 design §9 (rejected: Vitest, jsdom, golden snapshots, warn-only lint), §7 (RNF-02: cold-only oracles, D7/D8 frozen), §8 (RNF-04: four suites green, zero console/page errors). T8 evidence: unit 22/22, Layer A 13 regions clean, Layer B heap Δ=0B ×3 + parity 0.00e+0, launch + touch validado, `all checks passed`.

## D12 — Compressed-first two-phase audio + per-car shell retention + staged loader + prod artifact exclusion · 2026-10-15 · accepted

Every sfx layer travels compressed: each of the 22 layers maps 1:1 by basename to checked-in `.opus` (primary — gapless loops, best ratio) + `.mp3` (fallback for browsers without Opus decode), same layer names, same `MIX` gains, same loop/oneshot semantics — only the transfer encoding changes. Encoding is reproducible via `scripts/encode-sfx.mjs` (ffmpeg wrapper, deterministic flags, skips up-to-date outputs) + `pnpm sfx:encode`; ffmpeg is a dev-machine prerequisite only, CI/Vercel never encode. `GameAudio.loadEssential(carId)` awaits only the active car's engine loop pre-first-frame (essential failure still throws into boot's `try` → `loader.fail`, FR-07 live); `GameAudio.loadDeferred()` loads everything else strictly post-first-frame via `requestAnimationFrame`, never throws (per-layer catch, silent degrade), and `ensureEngineLoop` lazily fetches a newly selected car's loop on switch. `CarVisual.create` keeps a per-car promise cache: boot preloads only the active car, the rest stay lazy, repeat switches re-mount the same instance with zero new `.glb` fetches (concurrent switches share one flight). The loader reports `BootStage` (`world` → `car` → `engine-audio` → `deferred-audio`) with Spanish labels; `finish()` no longer overwrites the status, so the fading screen leaves `Cargando audio ambiente…` while driving is already live and never blocked on deferred layers. Production output excludes authoring artifacts by construction: `vite.config.ts` sets `sourcemap: mode !== 'production'` (dev keeps maps) and `.blend`/`.blend1` sources relocate to `modeling/cars/` (Vite copies `public/` verbatim, so relocation is the mechanism); acceptance is a `dist/` checklist (zero `*.blend*`, zero `*.map`) plus a runtime `.wav`-fetch allowlist grep, not budgets. From E3-S5 design §10 (rejected: MP3-only, moving `.wav` masters, `public/` exclude plugin, `sourcemap: 'hidden'`, prefetch-all shells, caching parsed GLTF, awaiting deferred audio before `finish()`, byte/time budgets), §7 (RNF-02: hot-path bodies byte-identical, D6/D7/D8 frozen), §8 (RNF-04: four suites green, zero console/page errors).
