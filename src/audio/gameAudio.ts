/**
 * Audio del juego (Web Audio): capas continuas —motor, rodadura, neumáticos,
 * viento— derivadas de la telemetría + one-shots de eventos (suspensión,
 * impactos, UI, cuenta atrás).
 *
 * El módulo solo LEE estado (telemetría, velocidad, inputs): la física no
 * depende de él. Los bucles se arrancan una sola vez y se modulan con
 * ganancias/playbackRate suavizados vía `setTargetAtTime` (sin asignaciones
 * por frame). Los one-shots crean nodos bajo demanda con cooldowns.
 *
 * Ficheros: `public/sfx/` (generados por scripts/gen-sounds.mjs, ver
 * `manifest.json` para ganancias y frecuencia base de cada bucle).
 */
import { WaterAudio, buildCeiling, type WaterLayer } from './water';
import type { StreamHearer } from './streamField';
import { CAR_ORDER, CARS, type CarId, type EngineAudioSpec, type EngineSynthSpec } from '../vehicle/cars';
import type { TrailWheelSample, Vehicle } from '../vehicle/vehicle';

const SFX_DIR = '/sfx';

type LoopName =
  | 'engine_offroad_loop'
  | 'engine_kwid_loop'
  | 'roll_asphalt_loop'
  | 'roll_dirt_loop'
  | 'roll_grass_loop'
  | 'tire_squeal_loop'
  | 'brake_squeal_loop'
  | 'wheelspin_loop'
  | 'scrape_loop'
  | 'wind_loop';

type OneShotName =
  | 'susp_bottomout'
  | 'susp_bottomout_heavy'
  | 'susp_clunk'
  | 'land_thump'
  | 'whoops_rumble'
  | 'impact_light'
  | 'impact_heavy'
  | 'impact_extreme'
  | 'rollover'
  | 'ui_click'
  | 'countdown_beep'
  | 'countdown_go';

/** Bucles de combustión derivados del roster: `engineLoop` no nulos únicos en orden `CAR_ORDER`. Solo suena el del coche activo (el EV va en silencio). */
export const ENGINE_LOOPS: LoopName[] = [];
for (const id of CAR_ORDER) {
  const loop: LoopName | null = CARS[id].engineLoop;
  if (loop !== null && !ENGINE_LOOPS.includes(loop)) ENGINE_LOOPS.push(loop);
}

const ALL_LOOPS: LoopName[] = [
  'engine_offroad_loop', 'engine_kwid_loop',
  'roll_asphalt_loop', 'roll_dirt_loop', 'roll_grass_loop',
  'tire_squeal_loop', 'brake_squeal_loop', 'wheelspin_loop', 'scrape_loop', 'wind_loop',
];

const ALL_ONESHOTS: OneShotName[] = [
  'susp_bottomout', 'susp_bottomout_heavy', 'susp_clunk', 'land_thump', 'whoops_rumble',
  'impact_light', 'impact_heavy', 'impact_extreme', 'rollover', 'ui_click', 'countdown_beep', 'countdown_go',
];

/** Ganancias estáticas de mezcla (equilibrio entre capas). */
const MIX = {
  engine: 0.55,
  roll: 0.6,
  squeal: 0.35,
  brake: 0.35,
  wheelspin: 0.35,
  scrape: 0.4,
  wind: 0.5,
  /** Shrubs against the body, on the grass rolling loop. */
  brush: 0.55,
  master: 0.9,
};

/** Share of the full wind loop at a standstill on the most open ridge. */
const RIDGE_WIND = 0.4;

/** Volumen persistido (localStorage) para no ensordecer al recargar. */
const VOLUME_KEY = 'sl-volume';
const DEFAULT_VOLUME = 0.8;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Stored master volume, or null when none is saved (a first visit is not muted). */
export function savedVolume(raw: string | null): number | null {
  if (raw === null || raw.trim() === '' || !Number.isFinite(Number(raw))) return null;
  return clamp(Number(raw), 0, 1);
}

/** Normalised engine rpm for the per-car audio map (pure, allocation-free). */
export function engineRpmN(ea: EngineAudioSpec, rpm: number): number {
  return clamp((rpm - ea.rpmIdle) / (ea.rpmMax - ea.rpmIdle), -0.1, 1.15);
}

/** Engine loop playbackRate for a given rpm (pure, allocation-free). */
export function engineRate(ea: EngineAudioSpec, rpm: number): number {
  return ea.rateMin + ea.rateSpan * Math.max(0, engineRpmN(ea, rpm));
}

/** Loop gain multiplier during a shift cut (pure; 1 when the car has no duck, i.e. cutDuck 0). */
export function cutDuckFactor(ea: EngineAudioSpec, driveCut: number): number {
  return ea.cutDuck > 0 && driveCut < 0.5 ? ea.cutDuck : 1;
}

/** Synth layer gain multiplier during a shift cut. */
const SYNTH_CUT_DUCK = 0.25;
/** Shift-cut duck time constant [s]. */
const DUCK_TAU = 0.015;

/** Firing-order partial amplitudes (harmonics 1..5, odd ones emphasised for rasp). */
const FIRING_HARMONICS = [1, 0.55, 0.35, 0.2, 0.12];
/** Default odd-harmonic emphasis of the firing wave (E2-S2 Kwid). */
const ODD_EMPHASIS = 1.15;
/** Default low-pass cutoff `FILTER_BASE + FILTER_PER_RPM·rpm` [Hz]. */
const FILTER_BASE = 600;
const FILTER_PER_RPM = 0.6;
/** Default rpm where the idle rock has faded to its floor. */
const ROCK_FADE_RPM = 3000;
/** Rock depth floor above the fade rpm. */
const ROCK_FLOOR = 0.05;

/**
 * Firing-wave Fourier coefficients for a synth spec (cold; allocates). The
 * optional fields default to the E2-S2 constants (`FIRING_HARMONICS`, odd
 * emphasis 1.15), so a spec that omits them gets the same coefficients.
 */
export function synthWaveCoefficients(spec: EngineSynthSpec): { real: Float32Array<ArrayBuffer>; imag: Float32Array<ArrayBuffer> } {
  const harmonics = spec.harmonics ?? FIRING_HARMONICS;
  const odd = spec.oddEmphasis ?? ODD_EMPHASIS;
  const real = new Float32Array(harmonics.length + 1);
  const imag = new Float32Array(harmonics.length + 1);
  for (let i = 0; i < harmonics.length; i++) {
    imag[i + 1] = harmonics[i] * (i % 2 === 0 ? odd : 1);
  }
  return { real, imag };
}

/** Per-frame synth targets (caller-owned out param, no allocations). */
export interface SynthFrame {
  /** Firing-order frequency [Hz]. */
  fire: number;
  /** Sub-order oscillator frequency [Hz]. */
  sub: number;
  /** Crank-rate rock LFO frequency [Hz]. */
  rock: number;
  /** Rock depth (AM). */
  rockDepth: number;
  /** Low-pass cutoff [Hz]. */
  filter: number;
}

/**
 * Pure per-frame synth targets for `rpm` (allocation-free). With the optional
 * fields omitted every value is the same double as the E2-S2 expressions
 * (`fFire/3`, `600 + 0.6·rpm`, fade to 3000 rpm).
 */
export function synthFrameInto(ea: EngineAudioSpec, spec: EngineSynthSpec, rpm: number, out: SynthFrame): SynthFrame {
  const rps = Math.max(rpm, 0) / 60;
  const fFire = spec.order * rps;
  out.fire = fFire;
  out.sub = spec.subRatio === undefined ? fFire / 3 : fFire * spec.subRatio;
  out.rock = rps;
  const fade = spec.rockFadeRpm ?? ROCK_FADE_RPM;
  out.rockDepth = ROCK_FLOOR + (spec.rockDepthIdle - ROCK_FLOOR) * (1 - smoothstep(ea.rpmIdle, fade, rpm));
  out.filter = (spec.filterBase ?? FILTER_BASE) + (spec.filterPerRpm ?? FILTER_PER_RPM) * rpm;
  return out;
}

/** Recorded-loop gain multiplier of the synth spec (default 1). */
export function loopMixOf(ea: EngineAudioSpec): number {
  const spec = ea.synth;
  return spec === null || spec.loopMix === undefined ? 1 : spec.loopMix;
}

/** Soft-clip curve (tanh-like), built once on the cold path. */
function makeSoftClip(): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(2.2 * x);
  }
  return curve;
}

/** Cold-built engine synth chain (Kwid R36/R37, generalised by E2-S8 §7). */
export interface SynthRig {
  oscFire: OscillatorNode;
  oscHalf: OscillatorNode;
  oscRock: OscillatorNode;
  rockDepth: GainNode;
  half: GainNode;
  filter: BiquadFilterNode;
  out: GainNode;
}

/**
 * Builds the synth chain for `spec` into `dest` (cold; pure, any context, so
 * an `OfflineAudioContext` probe can render the same graph). Chain: (fire
 * PeriodicWave -> AM gain <- crank-rate LFO) + sub-order sine -> soft-clip ->
 * lowpass -> layer gain -> dest. Oscillators start at 0 Hz, layer gain 0.
 */
export function buildSynthChain(ctx: BaseAudioContext, spec: EngineSynthSpec, dest: AudioNode, wave?: PeriodicWave): SynthRig {
  const coeffs = wave === undefined ? synthWaveCoefficients(spec) : null;
  const oscFire = ctx.createOscillator();
  oscFire.setPeriodicWave(wave ?? ctx.createPeriodicWave(coeffs!.real, coeffs!.imag));
  oscFire.frequency.value = 0;
  const oscHalf = ctx.createOscillator();
  oscHalf.type = 'sine';
  oscHalf.frequency.value = 0;
  const oscRock = ctx.createOscillator();
  oscRock.type = 'sine';
  oscRock.frequency.value = 0;

  const am = ctx.createGain();
  am.gain.value = 1;
  const rockDepth = ctx.createGain();
  rockDepth.gain.value = 0;
  oscRock.connect(rockDepth);
  rockDepth.connect(am.gain);
  const half = ctx.createGain();
  half.gain.value = spec.halfOrderMix;

  const shaper = ctx.createWaveShaper();
  shaper.curve = makeSoftClip();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = FILTER_BASE;
  const out = ctx.createGain();
  out.gain.value = 0;

  oscFire.connect(am);
  am.connect(shaper);
  oscHalf.connect(half);
  half.connect(shaper);
  shaper.connect(filter);
  filter.connect(out);
  out.connect(dest);
  oscFire.start();
  oscHalf.start();
  oscRock.start();
  return { oscFire, oscHalf, oscRock, rockDepth, half, filter, out };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

interface LoopLayer {
  src: AudioBufferSourceNode | null;
  gain: GainNode;
  rate: number;
}

export class GameAudio {
  private mutedFlag = false;
  private volume = DEFAULT_VOLUME;
  private readonly ctx: AudioContext | null;
  private readonly master: GainNode | null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loops = new Map<LoopName, LoopLayer>();
  private ready = false;
  private carId: CarId = 'sport';
  /** Per-car engine audio data, cached on the cold path (`setCar` / `loadEssential`). */
  private ea: EngineAudioSpec = CARS.sport.engineAudio;
  /** Motor del coche activo, resuelto una vez en `setCar` (vía fría); null = EV en silencio. */
  private activeEngine: LoopName | null = null;
  /** Synth layer, built once by `ensureSynth()` (cold); null until needed / without a context. */
  private synth: SynthRig | null = null;
  /** Stream and ford of the Cocora valley; null without an audio context. */
  private water: WaterAudio | null = null;
  private waterOn = false;
  private exposure = 0;
  /** Output of the valley mix, built on the first visit. */
  private ceiling: AudioNode | null = null;
  /** Cold per-spec cache of firing waves; the rig swaps wave on `setCar` only when it differs. */
  private readonly waves = new Map<EngineSynthSpec, PeriodicWave>();
  private activeWave: PeriodicWave | null = null;
  /** Per-frame synth targets (preallocated out param for `synthFrameInto`). */
  private readonly frame: SynthFrame = { fire: 0, sub: 0, rock: 0, rockDepth: 0, filter: 0 };
  /**
   * Cold-only: per-layer decode timestamps (same clock as `performance.now()`)
   * for the post-first-frame ordering oracle (`__sim.audio`, wired in T7).
   * Written only by `loadDeferred`; never read on the frame path.
   */
  private readonly loadedAt = new Map<string, number>();
  /**
   * Cold-only: deferred-phase lifecycle for the `__sim.audio` oracle (E2E).
   * Set once each inside `loadDeferred`; never read on the frame path.
   */
  private deferredStartedFlag = false;
  private deferredDoneFlag = false;

  // Estado derivado para detectar eventos (sin asignaciones por frame)
  /** Time left in which a solid hit already sounded [s]. */
  private solidHold = 0;
  private prevVx = 0;
  private prevVz = 0;
  private prevContact = [true, true, true, true];
  private readonly cooldown = new Map<string, number>();
  private latSlip = 0;
  private lockSlip = 0;
  private spinSlip = 0;

  constructor() {
    const Ctor: typeof AudioContext | undefined =
      typeof AudioContext !== 'undefined'
        ? AudioContext
        : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) {
      this.ctx = null;
      this.master = null;
      return;
    }
    try {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = MIX.master;
      this.master.connect(this.ctx.destination);
      this.water = new WaterAudio(this.ctx, this.master, async (name) => {
        const buffer = await this.fetchDecode(name);
        if (buffer) this.loadedAt.set(name, performance.now());
        return buffer;
      });
      try {
        this.volume = savedVolume(globalThis.localStorage?.getItem(VOLUME_KEY) ?? null) ?? this.volume;
      } catch {
        // sin almacenamiento: volumen por defecto
      }
      this.applyMaster();
    } catch {
      this.ctx = null;
      this.master = null;
    }
  }

  /**
   * Cold-only: fetch+decode one layer, Opus primary with same-basename MP3
   * fallback. Returns null on any failure; never throws, never logs.
   */
  private async fetchDecode(name: LoopName | OneShotName | WaterLayer): Promise<AudioBuffer | null> {
    const ctx = this.ctx;
    if (!ctx) return null;
    for (const ext of ['opus', 'mp3'] as const) {
      try {
        const res = await fetch(`${SFX_DIR}/${name}.${ext}`);
        if (!res.ok) continue;
        return await ctx.decodeAudioData(await res.arrayBuffer());
      } catch {
        continue;
      }
    }
    return null;
  }

  /**
   * Cold-only: create gain+source for an already-decoded loop buffer.
   * Extracted from `load()` (loop-start body): same nodes, same silence-first gain.
   */
  private startLoop(name: LoopName): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const buffer = this.buffers.get(name);
    if (!buffer) return;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.master);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(gain);
    src.start();
    this.loops.set(name, { src, gain, rate: 1 });
  }

  /**
   * Cold-only (boot, pre-first-frame): load+start the active car's engine loop.
   * Silent EVs (`engineLoop === null`) resolve immediately. Essential failure
   * throws outward so boot's try → `loader.fail` stays the visible path (FR-07).
   */
  async loadEssential(carId: CarId): Promise<void> {
    this.ea = CARS[carId].engineAudio;
    this.ensureSynth();
    const loop: LoopName | null = CARS[carId].engineLoop;
    if (loop === null) return;
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const buf = await this.fetchDecode(loop);
    if (!buf) throw new Error(`GameAudio: essential engine loop "${loop}" failed to load`);
    this.buffers.set(loop, buf);
    this.startLoop(loop);
    this.ready = true;
  }

  /**
   * Cold-only (post-first-frame fire-and-forget): load every layer not already
   * decoded. Never throws and never touches the loader — per-layer catch with
   * silent degrade; records `loadedAt` per decoded layer.
   */
  async loadDeferred(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    this.deferredStartedFlag = true;
    if (this.waterOn) void this.water?.enter();
    const pending: (LoopName | OneShotName)[] = [...ALL_LOOPS, ...ALL_ONESHOTS].filter(
      (name) => !this.buffers.has(name),
    );
    await Promise.all(
      pending.map(async (name) => {
        try {
          const buf = await this.fetchDecode(name);
          if (!buf) return;
          this.buffers.set(name, buf);
          this.loadedAt.set(name, performance.now());
          if ((ALL_LOOPS as readonly string[]).includes(name)) this.startLoop(name as LoopName);
        } catch {
          // deferred audio never blocks driving: silent degrade
        }
      }),
    );
    this.deferredDoneFlag = true;
    this.ready = true;
  }

  /**
   * Cold-only (car switch): lazily fetch+decode+start an engine loop that was
   * never loaded. Never throws — the switch-time path must not break driving.
   */
  async ensureEngineLoop(carId: CarId): Promise<void> {
    const loop: LoopName | null = CARS[carId].engineLoop;
    if (loop === null || this.buffers.has(loop)) return;
    try {
      const buf = await this.fetchDecode(loop);
      if (!buf) return;
      this.buffers.set(loop, buf);
      this.startLoop(loop);
    } catch {
      // lazy switch-time path: silent degrade
    }
  }

  /** Reanuda el contexto tras el primer gesto del usuario (política de autoplay). */
  unlock(): void {
    void this.ctx?.resume().catch(() => undefined);
  }

  /**
   * Cold-only oracle accessors for the E2E `__sim.audio` snapshot (wired in
   * `src/main.ts`): derived from `buffers`/`loadedAt`/phase flags, never read
   * on the frame path. Each call allocates (E2E-only, same precedent as
   * `tracks()`).
   */
  get deferredStarted(): boolean {
    return this.deferredStartedFlag;
  }

  get deferredDone(): boolean {
    return this.deferredDoneFlag;
  }

  /** Cold-only: copy of the per-layer decode timestamps (allocates per call). */
  snapshotLoadedAt(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [name, at] of this.loadedAt) out[name] = at;
    return out;
  }

  /** Cold: the active context's firing wave for `spec`, built once per spec. */
  private waveFor(ctx: AudioContext, spec: EngineSynthSpec): PeriodicWave {
    let wave = this.waves.get(spec);
    if (wave === undefined) {
      const { real, imag } = synthWaveCoefficients(spec);
      wave = ctx.createPeriodicWave(real, imag);
      this.waves.set(spec, wave);
    }
    return wave;
  }

  /**
   * Cold-only: build the synth chain the first time the active car's
   * `engineAudio.synth` is non-null (`buildSynthChain`). Nodes are created
   * once and never stopped; per-frame code only schedules `setTargetAtTime`
   * on their params. Later car switches swap the cached firing wave and the
   * sub-order mix of the same rig (`applySynthSpec`).
   */
  private ensureSynth(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.ea.synth === null) return;
    if (this.synth) {
      this.applySynthSpec(ctx, this.ea.synth);
      return;
    }
    try {
      const wave = this.waveFor(ctx, this.ea.synth);
      this.synth = buildSynthChain(ctx, this.ea.synth, this.master, wave);
      this.activeWave = wave;
    } catch {
      this.synth = null; // silent degrade: the recorded loop still plays
    }
  }

  /**
   * Cold (track change): water exists only in the trail worlds, each with its own
   * streams, and loads after the first frame like the other layers (D12).
   */
  setWater(hear: StreamHearer | null): void {
    const on = hear !== null;
    if (hear && this.water) this.water.hear = hear;
    if (on === this.waterOn || !this.ctx || !this.master) return;
    this.waterOn = on;
    // Landings and engine alone already reach full scale. Water comes on top, so only here the output has a ceiling.
    if (on) this.ceiling ??= buildCeiling(this.ctx, this.ctx.destination);
    this.master.disconnect();
    this.master.connect(on ? this.ceiling! : this.ctx.destination);
    if (!on) this.water?.leave();
    else if (this.deferredStartedFlag) void this.water?.enter();
  }

  /** Wind of an exposed place, heard even at a standstill [0, 1]. */
  setExposure(exposure: number): void {
    this.exposure = exposure;
  }

  /** Per frame, only in a trail world. `ear` is the camera; `rightX`/`rightZ` its right on the ground. */
  updateWater(dt: number, wheels: readonly Readonly<TrailWheelSample>[], ear: Readonly<{ x: number; y: number; z: number }>,
    rightX: number, rightZ: number, paused: boolean): void {
    this.water?.update(dt, wheels, ear, rightX, rightZ, !paused && !this.mutedFlag);
  }

  /** Cold (car switch): per-car wave and sub-order mix on the existing rig. */
  private applySynthSpec(ctx: AudioContext, spec: EngineSynthSpec): void {
    const synth = this.synth;
    if (!synth) return;
    try {
      const wave = this.waveFor(ctx, spec);
      if (wave !== this.activeWave) {
        synth.oscFire.setPeriodicWave(wave);
        this.activeWave = wave;
      }
      synth.half.gain.setTargetAtTime(spec.halfOrderMix, ctx.currentTime, 0.03);
    } catch {
      // silent degrade: keep the previous wave
    }
  }

  /**
   * Cold-only: true once the given car's engine loop is decoded (silent EVs
   * with `engineLoop === null` are trivially ready).
   */
  isEngineReady(carId: CarId): boolean {
    const loop: LoopName | null = CARS[carId].engineLoop;
    return loop === null || this.buffers.has(loop);
  }

  setCar(id: CarId): void {
    if (id === this.carId) return;
    this.carId = id;
    this.ea = CARS[id].engineAudio;
    this.activeEngine = CARS[id].engineLoop;
    this.ensureSynth();
    // Synth layer: ramp to 0 (not stopped) when leaving a synth car.
    if (this.synth && this.ctx && this.ea.synth === null) {
      this.synth.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
    }
    // Los bucles de motor de los demás coches se apagan YA: no deben quedar
    // congelados con la última ganancia que tuvieron (se superponían).
    for (const name of ENGINE_LOOPS) {
      if (name !== this.activeEngine) this.setLoop(name, 0, this.loops.get(name)?.rate ?? 1);
    }
    void this.ensureEngineLoop(id);
  }

  setMuted(muted: boolean): void {
    this.mutedFlag = muted;
    this.applyMaster();
  }

  toggleMuted(): boolean {
    this.setMuted(!this.mutedFlag);
    return this.mutedFlag;
  }

  /** Volumen maestro 0..1 (persistido). 0 equivale a silenciar. */
  setVolume(v: number): void {
    this.volume = clamp(v, 0, 1);
    try {
      globalThis.localStorage?.setItem(VOLUME_KEY, String(this.volume));
    } catch {
      // sin almacenamiento: solo sesión
    }
    this.applyMaster();
  }

  getVolume(): number {
    return this.volume;
  }

  isMuted(): boolean {
    return this.mutedFlag;
  }

  private applyMaster(): void {
    if (this.master && this.ctx) {
      const target = this.mutedFlag || this.volume <= 0 ? 0 : MIX.master * this.volume;
      this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
    }
  }

  // -------------------------------------------------------------------------
  // One-shots
  // -------------------------------------------------------------------------

  private play(name: OneShotName, gain = 1, rate = 1, cooldown = 0): boolean {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.ready || this.mutedFlag) return false;
    const now = ctx.currentTime;
    const until = this.cooldown.get(name) ?? 0;
    if (now < until) return false;
    const buffer = this.buffers.get(name);
    if (!buffer) return false;
    if (cooldown > 0) this.cooldown.set(name, now + cooldown);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(this.master);
    src.start();
    return true;
  }

  /** Click de UI (botones, sliders, teclas). */
  click(): void {
    this.play('ui_click', 0.5);
  }

  /** Paso de cuenta atrás: 0..2 = bip, 3 = salida. */
  countdownBeep(step: number): void {
    if (step >= 3) this.play('countdown_go', 0.8);
    else this.play('countdown_beep', 0.8);
  }

  // -------------------------------------------------------------------------
  // Actualización por frame
  // -------------------------------------------------------------------------

  update(dt: number, vehicle: Vehicle, opts: { paused: boolean }): void {
    const ctx = this.ctx;
    if (!ctx || !this.ready) return;
    const t = vehicle.telemetry;
    const speed = t.speed;
    const paused = opts.paused;

    // ---- Motor: tono por rpm (buclado por encendido) + carga ----
    // Solo el bucle del coche activo recibe ganancia; los otros dos se escriben
    // a 0 cada frame (si no, conservan la última ganancia y se superponen).
    const rpmN = engineRpmN(this.ea, t.rpm);
    const rate = this.ea.rateMin + this.ea.rateSpan * Math.max(0, rpmN);
    const cutF = cutDuckFactor(this.ea, t.driveCut);
    const engineTarget = paused ? 0 : MIX.engine * (0.42 + 0.58 * smoothstep(-0.1, 0.55, rpmN)) * cutF * loopMixOf(this.ea);
    const activeEngine = this.activeEngine;
    for (let i = 0; i < ENGINE_LOOPS.length; i++) {
      const name = ENGINE_LOOPS[i];
      this.setLoop(name, name === activeEngine ? engineTarget : 0, rate, cutF < 1 ? DUCK_TAU : 0.06);
    }

    // ---- Synth de orden de encendido (solo coches con `ea.synth`) ----
    const synth = this.synth;
    if (synth) {
      const spec = this.ea.synth;
      const now = ctx.currentTime;
      if (spec === null || paused) {
        synth.out.gain.setTargetAtTime(0, now, 0.03);
      } else {
        const f = synthFrameInto(this.ea, spec, t.rpm, this.frame);
        synth.oscFire.frequency.setTargetAtTime(f.fire, now, 0.03);
        synth.oscHalf.frequency.setTargetAtTime(f.sub, now, 0.03);
        synth.oscRock.frequency.setTargetAtTime(f.rock, now, 0.03);
        // Rocking: full depth at idle, fading to 0.05 by `rockFadeRpm`.
        synth.rockDepth.gain.setTargetAtTime(f.rockDepth, now, 0.06);
        synth.filter.frequency.setTargetAtTime(f.filter, now, 0.05);
        const load = clamp(t.engineLoad, 0, 1);
        const target = MIX.engine * spec.gain * (0.35 + 0.65 * load) * (t.driveCut < 0.5 ? SYNTH_CUT_DUCK : 1);
        synth.out.gain.setTargetAtTime(target, now, t.driveCut < 0.5 ? DUCK_TAU : 0.05);
      }
    }

    // ---- Rodadura: superficie cruzada + volumen por velocidad ----
    const surface = t.surface;
    const rollMaster = paused ? 0 : MIX.roll * smoothstep(0.6, 14, speed);
    this.setLoop('roll_asphalt_loop', rollMaster * (surface === 'asphalt' ? 1 : 0.06), 0.85 + 0.35 * smoothstep(0, 30, speed));
    this.setLoop('roll_dirt_loop', rollMaster * (surface === 'dirt' ? 1 : 0.06), 0.85 + 0.35 * smoothstep(0, 30, speed));
    this.setLoop('roll_grass_loop', rollMaster * (surface === 'grass' ? 1 : 0.06), 0.85 + 0.35 * smoothstep(0, 30, speed));

    // ---- Neumáticos: slip por eje (máximo de las 4 ruedas) ----
    // lateral (deriva) → derrape · longitudinal negativo (bloqueo) → freno ·
    // longitudinal positivo (patinada) → wheelspin. Tres timbres distintos.
    let latScore = 0;
    let lockScore = 0;
    let spinScore = 0;
    let land = -1;
    let landVel = 0;
    let bottom = -1;
    let bottomVel = 0;
    let clunk = 0;
    for (let i = 0; i < t.wheels.length; i++) {
      const w = t.wheels[i];
      const lat = Math.abs(w.slipAngle) / 6;
      const lock = Math.max(0, -w.slipRatio) / 0.25;
      const spin = Math.max(0, w.slipRatio) / 0.25;
      if (lat > latScore) latScore = lat;
      if (lock > lockScore) lockScore = lock;
      if (spin > spinScore) spinScore = spin;
      // contacto: aterrizajes
      if (w.contact && !this.prevContact[i] && Math.abs(w.travelVel) > 0.35) {
        if (Math.abs(w.travelVel) > landVel) {
          land = i;
          landVel = Math.abs(w.travelVel);
        }
      }
      this.prevContact[i] = w.contact;
      // topes de suspensión
      if (w.travel > 75 && w.travelVel > 0.12 && w.travelVel > bottomVel) {
        bottom = i;
        bottomVel = w.travelVel;
      }
      if (w.travel < -65 && w.travelVel < -0.25 && -w.travelVel > clunk) {
        clunk = -w.travelVel;
      }
    }
    // suavizado independiente por eje para modular las ganancias
    const k = clamp(dt * 12, 0, 1);
    this.latSlip += (latScore - this.latSlip) * k;
    this.lockSlip += (lockScore - this.lockSlip) * k;
    this.spinSlip += (spinScore - this.spinSlip) * k;

    // El derrape habla antes (desde slip 0.6): el slip medido se satura
    // rapidísimo, así que casi todo el rango útil es chirrido pleno. En
    // tierra apenas insinúa y en hierba calla.
    const latGain = smoothstep(0.6, 1.4, this.latSlip);
    const lockGain = smoothstep(0.6, 1.4, this.lockSlip);
    const spinGain = smoothstep(0.6, 1.4, this.spinSlip);
    const speedFactor = smoothstep(2, 9, speed);
    // Rate casi fijo en 1.0 (como en la página de audición): el pitch por
    // slip lo hacía sonar distinto al sample original.
    // TODO(pendiente): ataque de derrape — one-shot al iniciar el slide por
    // encima de este loop (el "arrancón" completo vive en sfx-candidates/c7).
    const squealSurface = surface === 'asphalt' ? 1 : surface === 'dirt' ? 0.12 : 0;
    this.setLoop('tire_squeal_loop', paused ? 0 : MIX.squeal * latGain * speedFactor * squealSurface, 1 + 0.3 * clamp(this.latSlip - 1, 0, 1));
    // Bloqueo de frenada: el loop OGA anterior, más brillante y estable.
    this.setLoop('brake_squeal_loop', paused ? 0 : MIX.brake * lockGain * speedFactor * squealSurface, 1);
    // Patinada en vacío: domina en parado (quemada) y cede con la velocidad.
    this.setLoop('wheelspin_loop', paused ? 0 : MIX.wheelspin * spinGain * (1 - 0.75 * speedFactor), 1);

    // ---- Barrido en suelo suelto: bloquear o derrapar en tierra/hierba ----
    // barrea material en vez de chirriar (el chirrido agudo solo existe con
    // agarre de asfalto). Sin esta capa, bloquear en tierra a 80 km/h quedaba
    // casi mudo: el wheelspin se atenúa con la velocidad y el brake_squeal va
    // al 12 % fuera del asfalto. Se suma sobre la rodadura base (setTargetAtTime
    // admite dos escrituras por frame: gana la última).
    if (!paused && (surface === 'dirt' || surface === 'grass')) {
      const scrub = Math.max(lockGain, latGain) * speedFactor;
      if (scrub > 0.001) {
        const rate = 0.85 + 0.35 * smoothstep(0, 30, speed);
        if (surface === 'dirt') {
          this.setLoop('roll_dirt_loop', rollMaster + MIX.roll * 0.9 * scrub, rate);
        } else {
          this.setLoop('roll_grass_loop', rollMaster + MIX.roll * 0.6 * scrub, rate);
        }
      }
    }

    // Foliage brushing the body (E2-S17): the grass loop, faster and louder.
    if (!paused && vehicle.brush > 0) {
      const brush = vehicle.brush * smoothstep(0.3, 5, speed);
      this.setLoop('roll_grass_loop', rollMaster * (surface === 'grass' ? 1 : 0.06) + MIX.brush * brush, 1.35);
    }

    // ---- Scrape de bajos: rodado extremo ----
    const scrapeScore = Math.max(
      smoothstep(55, 75, Math.abs(t.roll)),
      smoothstep(38, 55, Math.abs(t.pitch)),
    );
    this.setLoop('scrape_loop', paused ? 0 : MIX.scrape * scrapeScore, 1);

    // ---- Viento: crece rápido con la velocidad ----
    this.setLoop('wind_loop', paused ? 0 : MIX.wind * Math.max(Math.pow(clamp(speed / 42, 0, 1), 2.2), RIDGE_WIND * this.exposure * this.exposure), 1);

    // ---- Eventos puntuales ----
    if (!paused) {
      if (land >= 0) {
        this.play('land_thump', clamp(0.35 + landVel * 0.65, 0.35, 1), 0.94 + 0.12 * Math.min(1, landVel), 0.15);
      }
      if (bottom >= 0) {
        const heavy = bottomVel > 0.55;
        this.play(heavy ? 'susp_bottomout_heavy' : 'susp_bottomout', clamp(0.3 + bottomVel * 1.1, 0.3, 1), 0.96 + 0.08 * Math.min(1, bottomVel), 0.15);
      }
      if (clunk > 0) {
        this.play('susp_clunk', clamp(0.3 + clunk * 0.8, 0.3, 1), 1, 0.15);
      }

      // Impactos: aceleración horizontal del chasis (Δv por frame).
      // Tres niveles: pow seco (normal), pow grave grande (fuerte) y choque
      // largo estruendoso solo para lo extremo.
      const dvx = vehicle.velocity.x - this.prevVx;
      const dvz = vehicle.velocity.z - this.prevVz;
      const accel = Math.sqrt(dvx * dvx + dvz * dvz) / Math.max(dt, 1e-4);
      // Trunks and boulders are stiff: any hit is a sharp Δv, so their level
      // follows the closing speed instead (E2-S17).
      const strike = vehicle.takeImpact();
      this.solidHold = Math.max(0, this.solidHold - dt);
      if (strike > 0) {
        this.solidHold = 0.4;
        const name = strike > 11 ? 'impact_extreme' : strike > 5 ? 'impact_heavy' : 'impact_light';
        this.play(name, clamp(0.35 + strike / 14, 0.4, 1), name === 'impact_heavy' ? 0.82 : 1, 0.16);
      }

      if (accel > 22 && this.solidHold === 0) {
        const gain = clamp(0.45 + accel / 120, 0.45, 1);
        if (accel > 95) {
          this.play('impact_extreme', gain, 0.94 + 0.12 * Math.random(), 0.6);
        } else if (accel > 55) {
          this.play('impact_heavy', gain, 0.78 + 0.08 * Math.random(), 0.16);
        } else {
          this.play('impact_light', gain, 0.96 + 0.08 * Math.random(), 0.16);
        }
      }

      // Vuelco
      if (Math.abs(t.roll) > 72 && speed > 2) {
        this.play('rollover', 0.9, 1, 3);
      }
    }
    this.prevVx = vehicle.velocity.x;
    this.prevVz = vehicle.velocity.z;
  }

  /** Fija objetivo de ganancia/tono de un bucle (suavizado, sin allocs). */
  private setLoop(name: LoopName, gain: number, rate: number, tau = 0.06): void {
    const layer = this.loops.get(name);
    const ctx = this.ctx;
    if (!layer || !ctx) return;
    const now = ctx.currentTime;
    layer.gain.gain.setTargetAtTime(gain, now, tau);
    if (Math.abs(layer.rate - rate) > 0.001) {
      layer.rate = rate;
      layer.src?.playbackRate.setTargetAtTime(rate, now, 0.05);
    }
  }
}
