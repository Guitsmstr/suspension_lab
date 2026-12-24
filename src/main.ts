/**
 * Punto de entrada: arranque por etapas con barra de progreso, captura de
 * errores visible, render y bucle de física a paso fijo.
 */
import * as THREE from 'three';
import { Input } from './input';
import { ParamStore } from './vehicle/params';
import { CARS, CAR_ORDER, type CarId, type CarSpec } from './vehicle/cars';
import { CruiseControl } from './vehicle/cruise';
import { Vehicle, type TransferMode } from './vehicle/vehicle';
import { Terrain } from './world/terrain';
import { applyMood, buildEnvironment, followSun } from './world/environment';
import { buildScenery, type SceneryHandle } from './world/scenery';
import {
  TRACKS,
  TRACK_ORDER,
  SMALL_ROAD_IDS,
  TRACK_BOUND,
  RING_TRACK_ID,
  buildBoundary,
  buildTrack,
  enforceTrackBounds,
  makeTrackCarve,
  routeKeepOut,
  trackSpawn,
  type TrackDef,
  type TrackHandle,
  type TrackId,
  type TrackMode,
  type TrackSurface,
} from './world/track';
import { RING_BOUND, RingWorld, SwitchableObstacles, SwitchableTerrain } from './world/ring/ringWorld';
import { COCORA_TRACK_ID, COCORA_VIEW } from './world/cocora/route';
import { PASEO_TRACK_ID } from './world/drive/card';
import type { DriveRun } from './world/drive/driveRun';
import { CocoraRun, FALL_DEPTH, type TrailHost, type TrailRun } from './world/trailRun';
import { DriveHud } from './ui/driveHud';
import { ChapterMenu } from './ui/chapterMenu';
import { TrackLoading } from './ui/trackLoading';
import { ringSpawn } from './world/ring/ringDef';
import { CarVisual } from './render/carMesh';
import { CarCabin } from './render/carCabin';
import type { Reflect } from './render/cabinMirrors';
import { DIRECT } from './render/layers';
import { CameraRig, type CameraMode } from './render/cameraRig';
import { Minimap } from './render/minimap';
import { RaceDirector } from './world/race';
import { Panel } from './ui/panel';
import { TrialHud } from './ui/trialHud';
import { Menu } from './ui/menu';
import { TouchControls, isTouchDevice } from './ui/touchControls';
import { DesktopHud } from './ui/desktopHud';
import { DRAWER_PX, TuneDrawer } from './ui/tuneDrawer';
import { StartScreen } from './ui/startScreen';
import { PauseMenu, SettingsScreen, type SettingsTab } from './ui/pauseScreens';
import { hasCabin } from './ui/onboardView';
import { ScreenFlow, type ScreenId } from './ui/screens';
import { SettingsStore, browserStorage } from './ui/settings';
import { Loader, installErrorReporter } from './ui/loader';
import { GameAudio, buildSynthChain, synthFrameInto, type SynthFrame } from './audio/gameAudio';

const KM = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });

/** Paso de física fijo (s): suficientemente pequeño para la rigidez de los neumáticos. */
const PHYSICS_DT = 1 / 300;
/**
 * Tope de subpasos por fotograma: con fps bajos permite ponerse al día y que la
 * simulación siga corriendo en tiempo real (el coste de CPU del modelo es bajo).
 */
const MAX_SUBSTEPS = 96;
/** Tope de tiempo por fotograma: evita saltos enormes al volver de una pestaña en segundo plano. */
const MAX_FRAME_DT = 0.25;
/** Pixel ratio cap of the low graphics level on PC. */
const LOW_DPR = 1;
/** One second at rest, brake on: the car settles before it is shown parked. */
const SETTLE_STEPS = 300;
const PARKED_DRIVE = { throttle: 0, brake: 0, steer: 0, handbrake: true } as const;
const COUNTDOWN_DRIVE = { throttle: 0, brake: 0, steer: 0, handbrake: false } as const;
type WorldId = 'small' | 'ring' | 'cocora' | 'paseo';

/** Estado expuesto para pruebas automáticas y depuración (ver scripts/launch-check.mjs). */
export interface SimDebug {
  vehicle: Vehicle;
  carVisual: CarVisual;
  camera: THREE.PerspectiveCamera;
  input: Input;
  cruise: CruiseControl;
  params: ParamStore;
  settings: SettingsStore;
  cameraRig: CameraRig;
  /** Cabin of the selected car once loaded, or null. */
  cabin: () => CarCabin | null;
  minimap: Minimap;
  scenery: SceneryHandle;
  ring: RingWorld;
  trackMode: () => TrackMode;
  trackId: () => TrackId;
  carId: () => CarId;
  roster: () => CarId[];
  /**
   * Cold snapshot of the T-key rotation, including Cocora but not the ring.
   */
  tracks: () => Array<{ id: TrackId; badge: string; surface: TrackSurface }>;
  world: () => {
    mode: WorldId; visible: WorldId[]; bound: number; dpr: number; shadows: boolean; fog: number; fogColor: number;
    drawCalls: number; contours: boolean;
    trailEffects: ReturnType<CocoraRun['world']['effectsSnapshot']> | null;
    mudMaterial: ReturnType<CarVisual['trailMudSnapshot']>;
    trailScenery: { reduced: boolean; instances: number; blades: number } | null;
    smallMesh: number; trailGroup: number | null; trailMeshes: number; trailMarkers: number; trailSampler: boolean; trailQueries: number;
    trial: { cleared: number; clean: number; stuck: number; resets: number; points: number } | null;
  };
  /** Cold snapshot of the Paseo, null while it is not the open world. */
  drive: () => { s: number; driven: number; left: number; busy: boolean; chapter: string; solids: number; geometries: number; textures: number } | null;
  /** Trail of the Paseo at metre `s`, for checks that carry the car along it. */
  drivePoint: (s: number) => { x: number; y: number; z: number; yaw: number } | null;
  /**
   * Cold touch-controls snapshot for E2E only (`page.evaluate`), same shape
   * as `tracks()`: registered `els` keys plus sensor/tilt gating state.
   * Assigned after the touch controls are constructed; never read per frame.
   */
  touch?: () => { keys: string[]; hasSensor: boolean; tiltOn: boolean; transfer: boolean };
  /**
   * Cold audio-boot oracle for E2E only (`page.evaluate`), never per frame
   * (E3-S4 `tracks()` precedent: allocates per call). `firstFrameAt` uses
   * `performance.now()`, the same clock as `GameAudio` decode timestamps.
   */
  audio: () => {
    engineReady: boolean;
    deferredStarted: boolean;
    deferredDone: boolean;
    firstFrameAt: number;
    deferredLoadedAt: Record<string, number>;
  };
  paused: () => boolean;
  /** Test only: stops the physics while keys and rendering go on, without opening a menu. */
  hold: (on: boolean) => void;
  /** Open PC screen, null on phones. */
  screen: () => ScreenId | null;
  race: RaceDirector;
  /**
   * Test-only spectral probe (E2-S8 R57, design §7): renders the car's synth
   * chain at a fixed `rpm` for 1 s on an `OfflineAudioContext` and returns
   * the strongest frequency in 20–400 Hz. Cold, allocates; never per frame.
   */
  audioProbe: (carId: CarId, rpm: number) => Promise<{ peakHz: number; fireHz: number } | null>;
}

/** Offline render length and rate of `__sim.audioProbe`. */
const PROBE_RATE = 48000;
const PROBE_SECONDS = 1;

/**
 * `__sim.audioProbe` body: builds the car's synth chain with `buildSynthChain`
 * on an `OfflineAudioContext`, holds the per-frame targets at `rpm`, renders
 * 1 s and scans 20–400 Hz in 1 Hz bins (Goertzel over the last 0.75 s).
 */
async function probeSynthPeak(carId: CarId, rpm: number): Promise<{ peakHz: number; fireHz: number } | null> {
  const ea = CARS[carId].engineAudio;
  const spec = ea.synth;
  if (spec === null) return null;
  const ctx = new OfflineAudioContext(1, PROBE_RATE * PROBE_SECONDS, PROBE_RATE);
  const rig = buildSynthChain(ctx, spec, ctx.destination);
  const f: SynthFrame = { fire: 0, sub: 0, rock: 0, rockDepth: 0, filter: 0 };
  synthFrameInto(ea, spec, rpm, f);
  rig.oscFire.frequency.value = f.fire;
  rig.oscHalf.frequency.value = f.sub;
  rig.oscRock.frequency.value = f.rock;
  rig.rockDepth.gain.value = f.rockDepth;
  rig.filter.frequency.value = f.filter;
  rig.out.gain.value = spec.gain;
  const data = (await ctx.startRendering()).getChannelData(0);
  const start = Math.floor(data.length * 0.25);
  const n = data.length - start;
  let peakHz = 0;
  let peakPow = -1;
  for (let hz = 20; hz <= 400; hz++) {
    const w = (2 * Math.PI * hz) / PROBE_RATE;
    const c = 2 * Math.cos(w);
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < n; i++) {
      const s0 = data[start + i] + c * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    const pow = s1 * s1 + s2 * s2 - c * s1 * s2;
    if (pow > peakPow) {
      peakPow = pow;
      peakHz = hz;
    }
  }
  return { peakHz, fireHz: f.fire };
}

declare global {
  interface Window {
    __sim?: SimDebug;
  }
}

/** Cede el control al navegador para que la barra de progreso se pinte. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function errorMessage(err: unknown): { message: string; stack: string } {
  if (err instanceof Error) return { message: err.message, stack: err.stack ?? '' };
  return { message: String(err), stack: '' };
}

async function boot(): Promise<void> {
  const loader = new Loader();
  installErrorReporter(loader);

  try {
    // ---------------- Renderer ----------------
    loader.setProgress(0.06, 'Creando renderizador WebGL');
    loader.setStage('world');
    await nextPaint();

    const container = document.getElementById('view');
    if (!container) throw new Error('No se encuentra el contenedor #view en index.html');

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.45;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 1200);
    camera.position.set(0, 3, -8);
    camera.layers.enable(DIRECT);

    // ---------------- Mundo ----------------
    loader.setProgress(0.2, 'Generando terreno');
    loader.setStage('world');
    await nextPaint();

    const params = new ParamStore();
    const settings = new SettingsStore(browserStorage());
    /** PC only: which screen is open and whether the simulation is stopped. */
    const flow = new ScreenFlow();
    const desktop = isTouchDevice() ? null : new DesktopHud(() => flow.pause());
    const terrain = new Terrain(params);
    // La malla del terreno va esculpida bajo las calzadas: la hierba nunca
    // asoma por la pista (ver `makeTrackCarve`).
    let terrainMesh = terrain.buildMesh(320, 320, makeTrackCarve(terrain));
    scene.add(terrainMesh);

    loader.setProgress(0.28, 'Cargando vegetación y rocas');
    loader.setStage('world');
    await nextPaint();

    const keepOut = routeKeepOut();
    const scenery: SceneryHandle = await buildScenery(terrain, (done, total) => {
      loader.setProgress(0.28 + 0.14 * (done / total), `Cargando vegetación y rocas (${done}/${total})`);
    }, undefined, keepOut);
    scene.add(scenery.group);

    loader.setProgress(0.44, 'Trazando circuitos y barreras');
    loader.setStage('world');
    await nextPaint();

    const tracks = new Map<TrackMode, TrackHandle>();
    for (const mode of SMALL_ROAD_IDS) {
      const handle = buildTrack(TRACKS[mode], terrain);
      handle.group.visible = mode === 'monaco';
      tracks.set(mode, handle);
      scene.add(handle.group);
    }
    const boundary = buildBoundary(terrain);
    scene.add(boundary.group);

    loader.setProgress(0.455, 'Trazando el Nordschleife 1:1');
    loader.setStage('world');
    await nextPaint();

    const ring = new RingWorld((done, total) => {
      loader.setProgress(0.455 + 0.02 * (done / total), `Trazando el Nordschleife 1:1 (${done}/${total})`);
    });
    scene.add(ring.group);

    // Si cambia la rugosidad en vivo, la altura analítica cambia: hay que
    // reconstruir la malla del terreno ADEMÁS de calzadas y barreras. Antes
    // solo se reconstruían las calzadas, así que la física (nueva altura) y
    // la hierba renderizada (altura vieja) discrepaban: la pista quedaba bajo
    // la hierba y el coche parecía hundido en ella. Rebote para no hacerlo
    // a cada tick del slider.
    let activeWorld: WorldId = 'small';
    let activeBound = TRACK_BOUND;
    /** The Cocora trial is kept once built; the Paseo is built on each visit and freed on leaving. */
    let cocoraRun: CocoraRun | null = null;
    let driveRun: DriveRun | null = null;
    /** The run of the open world, or null on the road circuits. */
    let trail: TrailRun | null = null;
    /** Track whose world is still on the way; the simulation waits for it. */
    let loading: TrackId | null = null;
    let trackGen = 0;
    let touchDrive = false;
    let roadTimer = 0;
    const scheduleRoadRefresh = (): void => {
      window.clearTimeout(roadTimer);
      roadTimer = window.setTimeout(() => {
        const fresh = terrain.buildMesh(320, 320, makeTrackCarve(terrain));
        scene.remove(terrainMesh);
        terrainMesh.geometry.dispose();
        terrainMesh = fresh;
        terrainMesh.visible = activeWorld === 'small';
        scene.add(terrainMesh);
        for (const handle of tracks.values()) handle.refresh();
        boundary.refresh();
      }, 250);
    };
    params.onChange((key) => {
      if (key !== 'roughness') return;
      ring.terrain.setRoughness(params.get('roughness'));
      if (activeWorld === 'ring') {
        // En el anillo la rugosidad solo mueve las colinas (la pista manda):
        // se re-mallan las teselas visibles en vez del mundo pequeño.
        ring.refreshTiles();
        ring.ensureAround(vehicle.position.x, vehicle.position.z);
      } else {
        scheduleRoadRefresh();
      }
    });

    loader.setProgress(0.48, 'Compilando cielo, sol y sombras');
    loader.setStage('world');
    await nextPaint();

    const env = buildEnvironment(scene, renderer);
    const fog = scene.fog as THREE.FogExp2;
    const retainedFogColor = fog.color.clone();
    /**
     * Visual level (E4-S1 R15–R18): the player's choice on PC; phones keep
     * their automatic reduced level in Cocora.
     */
    const reducedGraphics = (): boolean =>
      touchDrive ? trail !== null : settings.get('graphics') === 'low';
    const setPixelRatio = (): void => {
      const cap = !reducedGraphics() ? (trail ? COCORA_VIEW.desktopDpr : 2) : touchDrive ? COCORA_VIEW.mobileDpr : LOW_DPR;
      const ratio = Math.min(window.devicePixelRatio, cap);
      if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    };

    // ---------------- Vehículo ----------------
    loader.setProgress(0.64, 'Construyendo coche y suspensión');
    loader.setStage('car');
    await nextPaint();

    let carId: CarId = desktop ? settings.get('car') : 'sport';
    let trackId: TrackId = 'monaco';
    // La física delega en el mundo activo: el coche no se reconstruye al
    // cambiar entre el mapa de 320 m y el anillo 1:1.
    const worldTerrain = new SwitchableTerrain();
    worldTerrain.small = terrain;
    worldTerrain.ring = ring.terrain;
    const worldObstacles = new SwitchableObstacles();
    worldObstacles.small = scenery.obstacles;
    worldObstacles.ring = ring.obstacles;
    const vehicle = new Vehicle(params, worldTerrain, worldObstacles, carId);
    params.applyPreset(CARS[carId].preset);
    {
      const s = trackSpawn(TRACKS[trackId]);
      vehicle.setSpawn(s.x, s.z, s.yaw);
    }

    let car = await CarVisual.create(carId);
    let carMounted = true;
    /** Only while a car that has one is selected (E2-S18). */
    let cabin: CarCabin | null = null;
    scene.add(car.group);

    // Crono y reglas: vive del eje del circuito activo.
    const race = new RaceDirector();
    if (desktop) race.lapText = (closed) => `Vuelta ${closed + 1}`;
    const trialHud = new TrialHud();
    const driveHud = new DriveHud();
    const trackLoading = new TrackLoading();
    const lapHud = document.getElementById('lap-hud')!;

    // ---------------- Entrada y UI ----------------
    loader.setProgress(0.82, 'Preparando panel de control');
    await nextPaint();

    const input = new Input();
    const cameraRig = new CameraRig();
    if (desktop) cameraRig.mode = settings.get('camera');
    const minimapCanvas = document.getElementById('minimap') as HTMLCanvasElement | null;
    if (!minimapCanvas) throw new Error('No se encuentra el canvas #minimap en index.html');
    const minimap = new Minimap(minimapCanvas);
    if (desktop) minimap.markerScale = 1.9;
    const fwdMini = new THREE.Vector3();
    const helpEl = document.getElementById('help');
    /** Phone pause button; on PC `flow` decides. */
    let touchPaused = false;
    let held = false;
    const isPaused = (): boolean =>
      held || loading !== null || trail?.busy === true || (desktop ? flow.stopped : touchPaused);
    /** Pedals that choose a speed (E2-S22); the `E` key switches them. */
    const cruise = new CruiseControl();
    const ahead = new THREE.Vector3();
    const forwardSpeed = (): number => vehicle.velocity.dot(ahead.set(0, 0, 1).applyQuaternion(vehicle.quaternion));

    const togglePause = (): void => {
      if (desktop) {
        if (flow.current === 'pause') flow.drive();
        else flow.pause();
      } else touchPaused = !touchPaused;
      panel.setPaused(isPaused());
    };

    // ---------------- Audio ----------------
    // El audio solo lee estado (telemetría): la física no depende de él.
    // Essential engine loop loads pre-frame inside boot's try (failure stays
    // visible via loader.fail); the rest degrades silently post-frame.
    const audio = new GameAudio();
    loader.setStage('engine-audio');
    await audio.loadEssential(carId);
    const unlockAudio = (): void => audio.unlock();
    window.addEventListener('keydown', unlockAudio, { once: true });
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    params.onChange(() => audio.click());

    const countdownEl = document.getElementById('countdown');
    const countdown = { active: false, t: 0 };
    const COUNTDOWN_STEPS = ['3', '2', '1', '¡VAMOS!'];
    const COUNTDOWN_END = 3.6;
    const clearCountdown = (): void => {
      countdown.active = false;
      if (countdownEl) countdownEl.hidden = true;
    };
    const manualReset = (): void => {
      cruise.off();
      cameraRig.head.centre(true);
      if (trail) {
        trail.restart();
        if (!trail.countdown) return clearCountdown();
      } else {
        vehicle.reset();
        race.reset();
      }
      countdown.active = true;
      countdown.t = 0;
      audio.countdownBeep(0);
      if (countdownEl) {
        countdownEl.hidden = false;
        countdownEl.textContent = COUNTDOWN_STEPS[0];
      }
    };

    const tuneDrawer = desktop ? new TuneDrawer(() => flow.back(), () => restoreTune()) : null;
    const panel = new Panel(params, {
      onReset: manualReset,
      onPause: togglePause,
      onCamera: () => nextCamera(),
      onHelp: () => helpEl?.classList.toggle('hidden'),
      onTrack: () => cycleTrack(),
      onCar: () => cycleCar(),
      onMenu: () => {
        menu.show();
        refreshMenu();
      },
      onCollapse: () => panel.toggleCollapsed(),
      onSound: () => {
        panel.setSoundLabel(!audio.toggleMuted());
      },
    });
    const showCameraLabel = (): void => {
      const seat = hasCabin(carId);
      panel.setCameraLabel(cameraRig.modeLabel(seat));
      desktop?.setSeated(seat && cameraRig.mode === 'hood');
    };
    showCameraLabel();
    panel.syncFromStore();
    if (desktop) panel.telemetryVisible = false;

    // ---------------- Transfer case (E2-S8 R15–R19, design §8.2) ----------------
    // Cold paths only (key, touch chip, panel selector). The physics never reads
    // `P.transferMode`: every change goes through `Vehicle.requestTransfer`.
    const NOTICE_TRANSFER_4WD = 'Reduce a menos de 100 km/h para cambiar la tracción';
    const NOTICE_TRANSFER_LOW = 'Detén el vehículo para engranar o soltar la reductora (4L)';
    /** Touch controls, assigned once they are built (after the first `applyCar`). */
    let touchControls: TouchControls | null = null;
    /** Echo guard: writing the mode back into the store must not re-request it. */
    let transferEcho = false;
    /** Mirrors the engaged mode into the store, the panel selector and the touch chip. */
    const syncTransfer = (): void => {
      const mode = vehicle.transferMode;
      transferEcho = true;
      params.set('transferMode', mode);
      transferEcho = false;
      panel.syncFromStore();
      touchControls?.setTransferLabel(vehicle.transfer?.labels[mode] ?? '');
    };
    /** Requests a mode; a refusal shows the R15/R16 notice and leaves the mode. */
    const requestTransferMode = (mode: TransferMode): void => {
      const res = vehicle.requestTransfer(mode);
      if (res === 'refused-speed-4wd') panel.showNotice(NOTICE_TRANSFER_4WD);
      else if (res === 'refused-speed-low') panel.showNotice(NOTICE_TRANSFER_LOW);
      syncTransfer();
    };
    /** `L` key and touch chip: next transfer mode (2H → 4H → 4L, Prado 4H → locked → 4L); no effect without a transfer case (R17). */
    const cycleTransfer = (): void => {
      if (vehicle.transfer === null) return;
      requestTransferMode(((vehicle.transferMode + 1) % 3) as TransferMode);
    };
    // Panel selector: the store change is routed through `requestTransfer`.
    params.onChange((key, value) => {
      if (key !== 'transferMode' || transferEcho) return;
      if (vehicle.transfer === null) {
        syncTransfer();
        return;
      }
      requestTransferMode(Math.max(0, Math.min(2, Math.round(value))) as TransferMode);
    });

    // ---------------- Garaje y circuitos ----------------
    const trackBadge = document.getElementById('track-badge');
    const carBadge = document.getElementById('car-badge');

    /** Behind the start screen time stands still: let the car sit on its springs. */
    const settle = (): void => {
      if (desktop && flow.stopped) for (let i = 0; i < SETTLE_STEPS; i++) vehicle.step(PHYSICS_DT, PARKED_DRIVE);
    };
    const trailHost: TrailHost = {
      vehicle,
      camera,
      park: (x, z, yaw) => {
        vehicle.setSpawn(x, z, yaw);
        settle();
      },
      snapCamera: () => cameraRig.snapAtNextFrame(),
    };

    /** Reaparece el coche en la salida del circuito activo (cada mundo, la suya). */
    const spawnOnTrack = (chapter = 0): void => {
      cruise.off();
      if (loading !== null) return;
      if (trail) {
        trail.start(chapter);
        return;
      }
      if (trackId === RING_TRACK_ID) {
        const s = ringSpawn();
        vehicle.setSpawn(s.x, s.z, s.yaw);
        ring.ensureAround(s.x, s.z);
      } else {
        const s = trackSpawn(TRACKS[trackId as TrackDef['id'] & TrackId]);
        vehicle.setSpawn(s.x, s.z, s.yaw);
      }
      settle();
    };

    /** Cold: applies the visual level to the live scene without touching the run. */
    const applyGraphics = (): void => {
      const reduced = reducedGraphics();
      if (!touchDrive) {
        cocoraRun?.world.setReduced(reduced);
        driveRun?.world.setReduced(reduced);
      }
      renderer.shadowMap.enabled = env.sun.castShadow = !reduced;
      car.setContoursVisible(!reduced);
      if (cabin) cabin.mirrors.live = !reduced;
      setPixelRatio();
    };
    settings.onChange((key) => {
      if (key === 'graphics') applyGraphics();
    });

    const applyTrackRoughness = (): void => {
      const def = TRACKS[trackId];
      if ('defaultRoughness' in def && def.defaultRoughness !== undefined) {
        params.set('roughness', def.defaultRoughness);
        panel.syncFromStore();
      }
    };

    /** Factory values for the active car and track; the engaged 4x4 mode stays (R21). */
    const restoreTune = (): void => {
      transferEcho = true;
      params.reset();
      params.applyPreset(CARS[carId].preset);
      transferEcho = false;
      applyTrackRoughness();
      syncTransfer();
    };

    const refreshMenu = (): void => {
      if (menu instanceof StartScreen) menu.refresh(carId, trackId, settings.get('chapter'), loading !== null);
      else menu.refresh(carId, trackId, cameraRig.mode);
    };

    /** Publishes the world of `id`, which must be built already. */
    const showTrack = (id: TrackId, teleport: boolean): void => {
      const before = trail;
      const isRing = id === RING_TRACK_ID;
      if (id === COCORA_TRACK_ID && !cocoraRun) {
        // Phones always take the reduced level in the valley.
        cocoraRun = new CocoraRun(trailHost, renderer, touchDrive || reducedGraphics(), trialHud);
        scene.add(cocoraRun.world.group);
      }
      const next = id === COCORA_TRACK_ID ? cocoraRun : id === PASEO_TRACK_ID ? driveRun : null;
      const small = !isRing && !next;
      trail = next;
      loading = null;
      trackLoading.hide();
      trackGen++;
      trackId = id;
      settings.set('track', id);
      activeWorld = small ? 'small' : isRing ? 'ring' : next === driveRun ? 'paseo' : 'cocora';
      activeBound = next?.world.bounds ?? (isRing ? RING_BOUND : TRACK_BOUND);
      // Publish both delegates, visibility, and quality before the spawn reads ground.
      worldTerrain.useRing = worldObstacles.useRing = isRing;
      worldTerrain.selectCocora(next?.world.terrain ?? null);
      worldObstacles.cocora = next?.world.obstacles;
      if (before || next) {
        before?.world.clearVisit();
        next?.world.clearVisit();
        if (before) before.world.group.visible = false;
        if (next) next.world.group.visible = true;
        if (carMounted) car.bindTrailMud(next?.world.effects.dirt ?? null);
      }
      if (before && before === driveRun && next !== driveRun) {
        scene.remove(driveRun.world.group);
        driveRun.dispose();
        driveRun = null;
      }
      ring.group.visible = isRing;
      terrainMesh.visible = scenery.group.visible = boundary.group.visible = small;
      for (const [mode, handle] of tracks) handle.group.visible = small && mode === id;
      // The Paseo is seen out to the skyline of its own mountains.
      camera.far = next && next === driveRun ? 12000 : next ? COCORA_VIEW.far : isRing ? 6000 : 1200;
      camera.updateProjectionMatrix();
      fog.density = next ? COCORA_VIEW.fogDensity : isRing ? 0.0006 : 0.0015;
      if (next) fog.color.setHex(COCORA_VIEW.fogColor);
      else fog.color.copy(retainedFogColor);
      applyMood(env, scene, renderer, next?.mood ?? env.base);
      applyGraphics();
      const def = TRACKS[id];
      // La Barranquilla va casi lisa por defecto; el usuario puede retocarla
      // con el slider después (el valor por circuito solo se aplica al entrar).
      applyTrackRoughness();
      ring.terrain.setRoughness(params.get('roughness'));
      if (trackBadge) trackBadge.textContent = def.badge;
      panel.setTrackLabel(def.name);
      trialHud.select(id === COCORA_TRACK_ID);
      lapHud.hidden = next !== null;
      if (next) document.getElementById('race-warn')!.hidden = true;
      driveHud.select(id === PASEO_TRACK_ID);
      audio.setWater(next?.ears ?? null);
      audio.setExposure(0);
      if (next) next.setMinimap(minimap);
      else {
        const road = def as TrackDef;
        race.setTrack(road);
        minimap.setTrack(road);
      }
      if (teleport) spawnOnTrack();
      if (next || before) {
        clearCountdown();
        cameraRig.snapAtNextFrame();
      }
      refreshMenu();
    };

    /** The Paseo could not be loaded or prepared: says so and stays on a track that works. */
    const paseoFailed = (error: unknown, fallback: TrackId): void => {
      console.warn('Paseo del Cocora:', errorMessage(error).message);
      loading = null;
      trackId = fallback;
      showTrack(fallback, true);
      trackLoading.fail('No se ha podido cargar el Paseo del Cocora. Recarga la página para volver a intentarlo.');
    };

    /** Fetches and builds the Paseo, then opens it unless another track was chosen meanwhile. */
    const loadPaseo = async (): Promise<void> => {
      const previous = trackId === PASEO_TRACK_ID ? 'monaco' : trackId;
      const gen = ++trackGen;
      loading = trackId = PASEO_TRACK_ID;
      settings.set('track', trackId);
      if (trackBadge) trackBadge.textContent = TRACKS[PASEO_TRACK_ID].badge;
      trackLoading.wait('Cargando el Paseo del Cocora…');
      refreshMenu();
      let run: DriveRun | null = null;
      try {
        const { DriveRun } = await import('./world/drive/driveRun');
        if (gen !== trackGen) return;
        run = new DriveRun(trailHost, renderer, reducedGraphics(), {
          hud: driveHud, loading: trackLoading, settings,
          notice: (text) => panel.showNotice(text),
          failed: (error) => paseoFailed(error, previous),
        });
        await run.prepare();
      } catch (error) {
        run?.dispose();
        if (gen === trackGen) paseoFailed(error, previous);
        return;
      }
      if (gen !== trackGen) return run.dispose();
      driveRun = run;
      scene.add(run.world.group);
      showTrack(PASEO_TRACK_ID, true);
    };

    const applyTrack = (id: TrackId, teleport = true): Promise<void> => {
      if (id === PASEO_TRACK_ID && !driveRun) return loading === id ? Promise.resolve() : loadPaseo();
      // Choosing anything else gives up a world still on the way.
      trackLoading.hide();
      showTrack(id, teleport);
      return Promise.resolve();
    };
    const cycleTrack = (): void => {
      let next = TRACK_ORDER[(TRACK_ORDER.indexOf(trackId) + 1) % TRACK_ORDER.length];
      // The Paseo is a PC drive.
      if (next === PASEO_TRACK_ID && !desktop) next = TRACK_ORDER[0];
      void applyTrack(next);
    };

    // Generación: si se cambia de coche dos veces seguidas antes de que
    // termine la primera carga, la primera promesa queda obsoleta y NO debe
    // montar su visual (si no, el visual fantasma queda en la escena).
    let carGen = 0;
    const clearCabin = (): void => {
      cabin?.dispose();
      cabin = null;
      cameraRig.seat = null;
    };
    const fitCabin = async (visual: CarVisual, spec: CarSpec, gen: number): Promise<void> => {
      const loaded = await CarCabin.load(visual, spec);
      await loaded?.warm(renderer, camera, scene);
      if (gen !== carGen) return loaded?.dispose();
      cabin = loaded;
      if (loaded) loaded.mirrors.live = !reducedGraphics();
      if (loaded) cameraRig.seat = spec.driverEye;
    };
    const applyCar = (id: CarId): void => {
      void (async (): Promise<void> => {
        const gen = ++carGen;
        const selectedWorld = trackGen;
        const selectedTrail = trail;
        carId = id;
        settings.set('car', id);
        const spec = CARS[carId];
        vehicle.setCar(id);
        audio.setCar(id);
        params.applyPreset(spec.preset);
        panel.syncFromStore();
        panel.setCar(spec);
        // A car selection starts in mode 0 (R19): store, selector and chip follow.
        touchControls?.setCapabilities({ transfer: spec.transfer !== null });
        syncTransfer();
        panel.setRideModel(
          vehicle.sprungMassFront,
          vehicle.sprungMassRear,
          spec.suspension.kinematics.front,
          spec.suspension.kinematics.rear,
        );
        panel.setCarLabel(spec.name);
        desktop?.setTransfer(spec.transfer !== null);
        if (selectedTrail && loading === null) {
          selectedTrail.carChanged();
          clearCountdown();
        }
        showCameraLabel();
        clearCabin();
        car.bindTrailMud(null);
        scene.remove(car.group);
        carMounted = false;
        const next = await CarVisual.create(carId);
        if (gen !== carGen) return; // obsoleto: otro cambio lo superó
        car = next;
        if (trail) car.bindTrailMud(trail.world.effects.dirt);
        car.setContoursVisible(!reducedGraphics());
        scene.add(car.group);
        carMounted = true;
        if (spec.driverEye) void fitCabin(car, spec, gen);
        // A world switch already spawned the new car; the async visual mount
        // must never reset a run that started while it was loading.
        if (selectedWorld === trackGen && !selectedTrail) {
          race.reset();
          spawnOnTrack();
        }
        if (carBadge) carBadge.textContent = spec.badge;
        refreshMenu();
        if (window.__sim) window.__sim.carVisual = car;
      })();
    };
    const cycleCar = (): void => {
      applyCar(CAR_ORDER[(CAR_ORDER.indexOf(carId) + 1) % CAR_ORDER.length]);
    };

    const nextCamera = (): void => {
      cameraRig.nextMode();
      showCameraLabel();
      settings.set('camera', cameraRig.mode);
      refreshMenu();
    };

    const applyCamera = (mode: CameraMode): void => {
      while (cameraRig.mode !== mode) cameraRig.nextMode();
      settings.set('camera', mode);
      showCameraLabel();
      refreshMenu();
    };

    /** Starts a clean run from the start of the selected track (R4), or from a chapter of the Paseo. */
    const startDriving = (chapter = 0): void => {
      if (loading !== null) return;
      flow.drive();
      clearCountdown();
      trail?.world.clearVisit();
      spawnOnTrack(chapter);
      race.reset();
      cameraRig.snapAtNextFrame();
      if (settings.get('keyHelp')) desktop?.startKeyHelp();
    };

    let settingsTab: SettingsTab = 'graphics';
    const openSettings = (tab: SettingsTab): void => {
      settingsTab = tab;
      flow.settings();
    };

    let menu: Menu | StartScreen;
    if (desktop) {
      menu = new StartScreen({
        onSelectCar: (id) => applyCar(id),
        onSelectTrack: (id) => void applyTrack(id),
        onDrive: startDriving,
        onSettings: () => openSettings('graphics'),
        onControls: () => openSettings('keys'),
      });
    } else {
      const phoneMenu = new Menu({
        onSelectCar: (id) => applyCar(id),
        onSelectTrack: (id) => void applyTrack(id),
        onSelectCamera: (mode) => applyCamera(mode),
        onClose: () => phoneMenu.hide(),
        onVolume: (v) => audio.setVolume(v),
      });
      phoneMenu.setVolume(audio.getVolume());
      menu = phoneMenu;
    }
    document.getElementById('menu-fab')?.addEventListener('click', () => {
      menu.show();
      refreshMenu();
    });
    // A remembered Paseo loads behind the loading screen.
    if (desktop && settings.get('track') === PASEO_TRACK_ID) loader.setProgress(0.9, 'Cargando el Paseo del Cocora');
    await applyTrack(desktop ? settings.get('track') : trackId, false);
    applyCar(carId);
    {
      // applyCar reaparece el coche; se deja sobre la salida del circuito inicial
      spawnOnTrack();
    }
    // Cold E2E timestamp (same `performance.now()` clock as the audio decode
    // stamps): written once at `finish()`, read only by `__sim.audio`.
    let firstFrameAt = 0;
    window.__sim = {
      vehicle,
      carVisual: car,
      camera,
      input,
      cruise,
      params,
      settings,
      cameraRig,
      cabin: () => cabin,
      minimap,
      scenery,
      ring,
      trackMode: () => trackId,
      trackId: () => trackId,
      carId: () => carId,
      roster: () => CAR_ORDER,
      // Frío: una matriz pequeña por llamada, solo para `page.evaluate` en E2E.
      tracks: () => TRACK_ORDER.map((id) => ({ id, badge: TRACKS[id].badge, surface: TRACKS[id].surface })),
      world: () => {
        const visible: WorldId[] = [];
        if (terrainMesh.visible || scenery.group.visible || boundary.group.visible
          || Array.from(tracks.values()).some((handle) => handle.group.visible)) visible.push('small');
        if (ring.group.visible) visible.push('ring');
        const cocora = cocoraRun?.world;
        if (cocora?.group.visible) visible.push('cocora');
        if (driveRun?.world.group.visible) visible.push('paseo');
        const trial = cocoraRun?.trial;
        let trailNodes = 0;
        cocora?.group.traverse(() => { trailNodes++; });
        return {
          mode: activeWorld, visible, bound: activeBound, dpr: renderer.getPixelRatio(), shadows: renderer.shadowMap.enabled,
          fog: fog.density, fogColor: fog.color.getHex(), smallMesh: terrainMesh.id, trailGroup: cocora?.group.id ?? null,
          drawCalls: renderer.info.render.calls, contours: car.contoursVisible,
          trailEffects: cocora?.effectsSnapshot() ?? null, mudMaterial: car.trailMudSnapshot(),
          trailScenery: cocora ? {
            reduced: cocora.reduced,
            instances: cocora.group.getObjectByName('cocora-scenery')?.children.reduce((n, obj) =>
              n + (obj instanceof THREE.InstancedMesh ? obj.count : 0), 0) ?? 0,
            blades: cocora.grass.blades,
          } : null,
          trailMeshes: cocora ? trailNodes - 1 : 0,
          trailMarkers: cocora?.group.getObjectByName('cocora-section-markers')?.children.filter((o) => o.name.startsWith('cocora-board-')).length ?? 0,
          trailSampler: !!worldTerrain.trailSurfaceInfoAt && worldObstacles.cocora === cocora?.obstacles,
          trailQueries: cocora?.terrain.queries ?? 0,
          trial: activeWorld === 'cocora' && trial ? {
            cleared: trial.cleared, clean: trial.clean, stuck: trial.stuck, resets: trial.resets, points: trial.points,
          } : null,
        };
      },
      drive: () => (driveRun && trail === driveRun ? {
        s: driveRun.progress.s, driven: driveRun.progress.driven, left: driveRun.progress.left, busy: driveRun.busy,
        chapter: driveRun.where().chapter, solids: driveRun.world.obstacles.size,
        geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
      } : null),
      drivePoint: (s) => driveRun ? { ...driveRun.pointAt(s) } : null,
      // Cold audio-boot oracle (E2E only, allocates per call — never per frame).
      audio: () => ({
        engineReady: audio.isEngineReady(carId),
        deferredStarted: audio.deferredStarted,
        deferredDone: audio.deferredDone,
        firstFrameAt,
        deferredLoadedAt: audio.snapshotLoadedAt(),
      }),
      paused: isPaused,
      hold: (on) => {
        held = on;
      },
      screen: () => (desktop ? flow.current : null),
      race,
      audioProbe: probeSynthPeak,
    };

    // Ratón: arrastrar orbita, rueda hace zoom; at the driver's seat both belong to the
    // head, and a double click looks ahead again (E2-S20). En táctil el arrastre NO saca
    // de la persecución (si no, sería imposible conducir): la órbita se elige
    // con 📷 o desde el menú.
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    renderer.domElement.addEventListener('pointerdown', (e) => {
      dragging = cameraRig.head.held = true;
      lastX = e.clientX;
      lastY = e.clientY;
    });
    window.addEventListener('pointerup', () => {
      dragging = cameraRig.head.held = false;
    });
    renderer.domElement.addEventListener('dblclick', () => cameraRig.head.centre());
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      cameraRig.drag(e.clientX - lastX, e.clientY - lastY, !touchDrive);
      showCameraLabel();
      lastX = e.clientX;
      lastY = e.clientY;
    });
    renderer.domElement.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        cameraRig.zoom(e.deltaY);
      },
      { passive: false },
    );

    /** Keeps the car centred in the part of the window the drawer leaves free. */
    const placeView = (): void => {
      const { innerWidth: w, innerHeight: h } = window;
      camera.aspect = w / h;
      if (flow.current === 'tune') camera.setViewOffset(w, h, DRAWER_PX / 2, 0, w, h);
      else camera.clearViewOffset();
    };

    window.addEventListener('resize', () => {
      placeView();
      renderer.setSize(window.innerWidth, window.innerHeight);
      setPixelRatio();
    });

    // ---------------- Bucle ----------------
    loader.setProgress(0.94, 'Calibrando física');
    await nextPaint();

    const updateWaterSound = (dt: number, paused: boolean): void => {
      const q = camera.quaternion;
      audio.updateWater(dt, vehicle.trailWheels, camera.position, 1 - 2 * (q.y * q.y + q.z * q.z), 2 * (q.x * q.z - q.w * q.y), paused);
    };
    const reflectRun: Reflect = (behind) => trail?.reflect?.(behind);
    const clock = new THREE.Clock();
    let accumulator = 0;
    let firstFrame = true;
    let running = true;

    // Controles táctiles (solo se muestran en teléfono): botones + giro por
    // inclinación. En pantallas pequeñas el panel arranca contraído para dejar
    // ver la pista. La cámara ya arranca en persecución (3ª persona); en táctil
    // se garantiza por si algo la hubiera movido.
    const touch = new TouchControls(input, {
      onReset: manualReset,
      onPause: togglePause,
      onMenu: () => {
        menu.show();
        refreshMenu();
      },
      onCamera: () => nextCamera(),
      onTransfer: () => cycleTransfer(),
    });
    touchControls = touch;
    touch.setCapabilities({ transfer: CARS[carId].transfer !== null });
    syncTransfer();
    touchDrive = touch.isTouch;
    if (touch.isTouch) {
      while (cameraRig.mode !== 'chase') cameraRig.nextMode();
      showCameraLabel();
      if (window.innerWidth < 860) panel.toggleCollapsed();
    }
    // Cold oracle for E2E (`page.evaluate` only): registered control keys plus
    // sensor/tilt gating state. Render loop untouched.
    if (window.__sim) {
      window.__sim.touch = () => ({
        keys: touch.controlKeys(),
        hasSensor: touch.hasSensor,
        tiltOn: touch.tiltEnabled,
        transfer: touch.capabilities.transfer,
      });
    }

    if (desktop) {
      const hud = desktop;
      const chapterMenu = new ChapterMenu((chapter) => startDriving(chapter), () => flow.back());
      const pauseMenu = new PauseMenu({
        onChapters: () => flow.chapters(),
        onResume: () => flow.back(),
        onRestart: () => {
          flow.drive();
          manualReset();
        },
        onHome: () => flow.home(),
        onTune: () => flow.tune(),
        onSettings: openSettings,
      });
      const settingsScreen = new SettingsScreen(settings, {
        volume: () => audio.getVolume(),
        setVolume: (v) => audio.setVolume(v),
        muted: () => audio.isMuted(),
        setMuted: (muted) => audio.setMuted(muted),
      }, applyCamera, () => flow.back());
      const showScreen = (): void => {
        const now = flow.current;
        document.body.dataset.screen = now;
        input.menuOpen = flow.stopped;
        if (cameraRig.showcase !== (now === 'home')) {
          cameraRig.showcase = now === 'home';
          cameraRig.snapAtNextFrame();
        }
        if (now === 'home') menu.show();
        else menu.hide();
        const paseo = trail !== null && trail === driveRun ? driveRun : null;
        if (now === 'pause') {
          const here = paseo?.where();
          const place = here ? `. ${here.chapter}, km ${KM.format(here.km)}` : '';
          pauseMenu.show(`${CARS[carId].name} en ${TRACKS[trackId].name}${place}`, paseo !== null);
        } else pauseMenu.hide();
        if (now === 'chapters' && paseo) chapterMenu.show(paseo.chapters(), paseo.where().chapter);
        else chapterMenu.hide();
        if (now === 'settings') settingsScreen.show(settingsTab);
        else settingsScreen.hide();
        const tuning = now === 'tune';
        tuneDrawer?.setOpen(tuning);
        panel.telemetryVisible = tuning;
        placeView();
        if (!flow.stopped && document.activeElement instanceof HTMLElement) document.activeElement.blur();
        refreshMenu();
      };
      flow.onChange(showScreen);
      showScreen();
      hud.setMap(settings.get('map'));
      hud.setFps(settings.get('fps'));
      settings.onChange((key) => {
        if (key === 'map') hud.setMap(settings.get('map'));
        else if (key === 'fps') hud.setFps(settings.get('fps'));
        else if (key === 'keyHelp' && !settings.get('keyHelp')) hud.hideKeyHelp();
      });
    }

    /** PC shortcuts per screen; whatever a screen does not use is dropped. */
    const desktopKeys = (): void => {
      if (input.consumePress('Escape')) flow.back();
      if (input.consumePress('KeyM')) {
        if (flow.current === 'home') flow.back();
        else flow.home();
      }
      if (input.consumePress('KeyO')) {
        if (flow.current === 'tune') flow.back();
        else flow.tune();
      }
      if (input.consumePress('KeyH')) {
        if (flow.current === 'settings') flow.back();
        else openSettings('keys');
      }
      if (!flow.stopped) return;
      if (input.consumePress('KeyN')) panel.setSoundLabel(!audio.toggleMuted());
      const pause = input.consumePress('KeyP');
      const restart = input.consumePress('KeyR');
      const car = input.consumePress('KeyV');
      const track = input.consumePress('KeyT');
      input.clearPresses();
      if (pause) togglePause();
      if (restart && flow.current === 'pause') {
        flow.drive();
        manualReset();
      }
      if (flow.current !== 'home') return;
      if (car) cycleCar();
      if (track) cycleTrack();
    };

    const frame = (): void => {
      if (!running) return;
      requestAnimationFrame(frame);

      try {
        const dt = Math.min(clock.getDelta(), MAX_FRAME_DT);
        input.update(dt);

        if (desktop) desktopKeys();
        if (input.consumePress('KeyR')) manualReset();
        if (input.consumePress('KeyP')) togglePause();
        if (input.consumePress('KeyC')) nextCamera();
        if (input.consumePress('KeyH')) helpEl?.classList.toggle('hidden');
        if (input.consumePress('KeyT')) cycleTrack();
        if (input.consumePress('KeyV')) cycleCar();
        if (input.consumePress('KeyL')) cycleTransfer();
        if (input.consumePress('KeyE') && !isPaused() && !countdown.active) cruise.toggle(forwardSpeed());
        if (input.consumePress('KeyO')) panel.toggleCollapsed();
        if (input.consumePress('KeyN')) panel.setSoundLabel(!audio.toggleMuted());
        if (input.consumePress('KeyM')) {
          if (menu.open) menu.hide();
          else menu.show();
          refreshMenu();
        }
        if (input.consumePress('Escape') && menu.open) menu.hide();

        // Fase del render dentro del último subpaso de física (0..1): el dibujo
        // interpola con ella entre el penúltimo y el último subpaso. Si no hay
        // subpaso nuevo (pausa), ambos estados coinciden y no hay nada que
        // interpolar.
        let renderAlpha = 1;
        const paused = isPaused();
        const run = trail;
        if (!paused) {
          accumulator += dt;
          let steps = 0;
          // En cuenta atrás la entrada se ignora (el coche espera clavado).
          while (accumulator >= PHYSICS_DT && steps < MAX_SUBSTEPS) {
            // Contact projection can lift a fallen car above the safety threshold
            // within one step. Recover first so the run sees the respawn, not the projection.
            if (run?.recoverFall()) cruise.off();
            else {
              const priorResets = vehicle.resetCount;
              const drive = countdown.active ? COUNTDOWN_DRIVE : cruise.active ? cruise.step(PHYSICS_DT, input.state, forwardSpeed()) : input.state;
              vehicle.step(PHYSICS_DT, drive);
              run?.step(PHYSICS_DT, priorResets, drive.throttle, drive.handbrake ? 1 : drive.brake, countdown.active);
            }
            accumulator -= PHYSICS_DT;
            steps++;
          }
          if (steps === MAX_SUBSTEPS) accumulator = 0;
          renderAlpha = Math.min(1, Math.max(0, accumulator / PHYSICS_DT));
          // Muro invisible: el mapa está cerrado (cada mundo, su límite).
          if (!run) enforceTrackBounds(vehicle, activeBound);

          // Crono y reglas (con el juego en marcha; congelado en cuenta atrás)
          if (!run && !countdown.active) {
            race.update(dt, vehicle.position.x, vehicle.position.z, vehicle.telemetry.speedKph);
          }

          if (countdown.active) {
            countdown.t += dt;
            const step = Math.min(COUNTDOWN_STEPS.length - 1, Math.floor(countdown.t));
            const shown = COUNTDOWN_STEPS[step];
            if (countdownEl && countdownEl.textContent !== shown) {
              countdownEl.textContent = shown;
              audio.countdownBeep(step);
            }
            if (countdown.t >= COUNTDOWN_END) clearCountdown();
          }

          // Red de seguridad: si cae del mundo, reaparece (cota relativa al
          // terreno activo: el anillo vive a ~300-600 m absolutos).
          if (!run && vehicle.position.y < worldTerrain.heightAt(vehicle.position.x, vehicle.position.z) - FALL_DEPTH) {
            vehicle.reset();
          }
        }

        if (carMounted) car.update(vehicle, dt, renderAlpha);
        cameraRig.apply(camera, vehicle, dt, renderAlpha);
        if (cabin) {
          cabin.visible = cameraRig.seated;
          if (cabin.visible) cabin.update(vehicle, dt);
        }
        ring.update(vehicle.position.x, vehicle.position.z);
        fwdMini.set(0, 0, 1).applyQuaternion(vehicle.quaternion);
        minimap.update(vehicle.position.x, vehicle.position.z, fwdMini.x, fwdMini.z, run?.gate ?? null);
        followSun(env, carMounted ? car.group.position : vehicle.position);
        panel.update(vehicle.telemetry);
        desktop?.setCruise(cruise.active ? Math.round(cruise.target) : -1);
        desktop?.update(dt, !paused, vehicle.telemetry.speedKph);
        audio.update(dt, vehicle, { paused });

        // Before the world lists what the main view shows: both use the same places and lights.
        if (cabin?.visible && !run?.busy) cabin.mirrors.draw(renderer, scene, camera, run?.reflect ? reflectRun : null);
        if (run) {
          run.frame(dt, paused);
          audio.setExposure(run.exposure);
          updateWaterSound(dt, paused);
          if (run === driveRun) driveRun.world.relight(env, scene, renderer);
        }
        renderer.render(scene, camera);
        if (run && run === cocoraRun) cocoraRun.world.countFrame(renderer.info.render.calls);

        if (firstFrame) {
          firstFrame = false;
          firstFrameAt = performance.now();
          loader.setStage('deferred-audio');
          loader.finish();
          // Deferred fetch starts strictly after frame 1 renders:
          // fire-and-forget — never blocks driving, never fails visibly.
          requestAnimationFrame(() => void audio.loadDeferred());
        }
      } catch (err) {
        running = false;
        // Mismo caso de "sonido congelado": si el bucle muere, el audio se
        // quedaría con las últimas ganancias. Silencio total.
        audio.setMuted(true);
        const { message, stack } = errorMessage(err);
        loader.fail(`Error en el bucle de simulación: ${message}`, stack);
      }
    };

    frame();
  } catch (err) {
    const { message, stack } = errorMessage(err);
    loader.fail(`No se ha podido iniciar la simulación: ${message}`, stack);
  }
}

void boot();
