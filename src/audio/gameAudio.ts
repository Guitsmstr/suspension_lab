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
import { CAR_ORDER, CARS, type CarId, type EngineAudioSpec } from '../vehicle/cars';
import type { Vehicle } from '../vehicle/vehicle';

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
  master: 0.9,
};

/** Volumen persistido (localStorage) para no ensordecer al recargar. */
const VOLUME_KEY = 'sl-volume';
const DEFAULT_VOLUME = 0.8;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Normalised engine rpm for the per-car audio map (pure, allocation-free). */
export function engineRpmN(ea: EngineAudioSpec, rpm: number): number {
  return clamp((rpm - ea.rpmIdle) / (ea.rpmMax - ea.rpmIdle), -0.1, 1.15);
}

/** Engine loop playbackRate for a given rpm (pure, allocation-free). */
export function engineRate(ea: EngineAudioSpec, rpm: number): number {
  return ea.rateMin + ea.rateSpan * Math.max(0, engineRpmN(ea, rpm));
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
      try {
        const saved = Number(globalThis.localStorage?.getItem(VOLUME_KEY));
        if (Number.isFinite(saved)) this.volume = clamp(saved, 0, 1);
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
  private async fetchDecode(name: LoopName | OneShotName): Promise<AudioBuffer | null> {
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
    const engineTarget = paused ? 0 : MIX.engine * (0.42 + 0.58 * smoothstep(-0.1, 0.55, rpmN));
    const activeEngine = this.activeEngine;
    for (const name of ENGINE_LOOPS) {
      this.setLoop(name, name === activeEngine ? engineTarget : 0, rate);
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

    // ---- Scrape de bajos: rodado extremo ----
    const scrapeScore = Math.max(
      smoothstep(55, 75, Math.abs(t.roll)),
      smoothstep(38, 55, Math.abs(t.pitch)),
    );
    this.setLoop('scrape_loop', paused ? 0 : MIX.scrape * scrapeScore, 1);

    // ---- Viento: crece rápido con la velocidad ----
    this.setLoop('wind_loop', paused ? 0 : MIX.wind * Math.pow(clamp(speed / 42, 0, 1), 2.2), 1);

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
      if (accel > 22) {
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
  private setLoop(name: LoopName, gain: number, rate: number): void {
    const layer = this.loops.get(name);
    const ctx = this.ctx;
    if (!layer || !ctx) return;
    const now = ctx.currentTime;
    layer.gain.gain.setTargetAtTime(gain, now, 0.06);
    if (Math.abs(layer.rate - rate) > 0.001) {
      layer.rate = rate;
      layer.src?.playbackRate.setTargetAtTime(rate, now, 0.05);
    }
  }
}
