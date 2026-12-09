/**
 * Punto de entrada: arranque por etapas con barra de progreso, captura de
 * errores visible, render y bucle de física a paso fijo.
 */
import * as THREE from 'three';
import { Input } from './input';
import { ParamStore } from './vehicle/params';
import { CARS, CAR_ORDER, type CarId } from './vehicle/cars';
import { Vehicle, type TransferMode } from './vehicle/vehicle';
import { Terrain } from './world/terrain';
import { buildEnvironment, followSun } from './world/environment';
import { buildScenery, type SceneryHandle } from './world/scenery';
import {
  TRACKS,
  TRACK_ORDER,
  TRACK_BOUND,
  RING_TRACK_ID,
  buildBoundary,
  buildTrack,
  enforceTrackBounds,
  makeTrackCarve,
  routeKeepOut,
  trackSpawn,
  type TrackHandle,
  type TrackId,
  type TrackMode,
  type TrackSurface,
} from './world/track';
import { RING_BOUND, RingWorld, SwitchableObstacles, SwitchableTerrain } from './world/ring/ringWorld';
import { ringSpawn } from './world/ring/ringDef';
import { CarVisual } from './render/carMesh';
import { CameraRig, type CameraMode } from './render/cameraRig';
import { Minimap } from './render/minimap';
import { RaceDirector } from './world/race';
import { Panel } from './ui/panel';
import { Menu } from './ui/menu';
import { TouchControls } from './ui/touchControls';
import { Loader, installErrorReporter } from './ui/loader';
import { GameAudio, buildSynthChain, synthFrameInto, type SynthFrame } from './audio/gameAudio';

/** Paso de física fijo (s): suficientemente pequeño para la rigidez de los neumáticos. */
const PHYSICS_DT = 1 / 300;
/**
 * Tope de subpasos por fotograma: con fps bajos permite ponerse al día y que la
 * simulación siga corriendo en tiempo real (el coste de CPU del modelo es bajo).
 */
const MAX_SUBSTEPS = 96;
/** Tope de tiempo por fotograma: evita saltos enormes al volver de una pestaña en segundo plano. */
const MAX_FRAME_DT = 0.25;

/** Estado expuesto para pruebas automáticas y depuración (ver scripts/launch-check.mjs). */
export interface SimDebug {
  vehicle: Vehicle;
  carVisual: CarVisual;
  camera: THREE.PerspectiveCamera;
  input: Input;
  params: ParamStore;
  cameraRig: CameraRig;
  minimap: Minimap;
  scenery: SceneryHandle;
  ring: RingWorld;
  trackMode: () => TrackMode;
  trackId: () => TrackId;
  carId: () => CarId;
  roster: () => CarId[];
  /**
   * Instantánea fría de los 4 circuitos pequeños en orden de rotación T:
   * solo para E2E (`page.evaluate`), nunca por fotograma. El anillo
   * (`RING_TRACK_ID`) queda fuera: la tecla T solo rota TRACK_ORDER.
   */
  tracks: () => Array<{ id: TrackId; badge: string; surface: TrackSurface }>;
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

    // ---------------- Mundo ----------------
    loader.setProgress(0.2, 'Generando terreno');
    loader.setStage('world');
    await nextPaint();

    const params = new ParamStore();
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
    for (const mode of TRACK_ORDER) {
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
    let roadTimer = 0;
    const scheduleRoadRefresh = (): void => {
      window.clearTimeout(roadTimer);
      roadTimer = window.setTimeout(() => {
        const fresh = terrain.buildMesh(320, 320, makeTrackCarve(terrain));
        scene.remove(terrainMesh);
        terrainMesh.geometry.dispose();
        terrainMesh = fresh;
        terrainMesh.visible = !worldTerrain.useRing;
        scene.add(terrainMesh);
        for (const handle of tracks.values()) handle.refresh();
        boundary.refresh();
      }, 250);
    };
    params.onChange((key) => {
      if (key !== 'roughness') return;
      ring.terrain.setRoughness(params.get('roughness'));
      if (worldTerrain.useRing) {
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

    // ---------------- Vehículo ----------------
    loader.setProgress(0.64, 'Construyendo coche y suspensión');
    loader.setStage('car');
    await nextPaint();

    let carId: CarId = 'sport';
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
    scene.add(car.group);

    // Crono y reglas: vive del eje del circuito activo.
    const race = new RaceDirector();

    // ---------------- Entrada y UI ----------------
    loader.setProgress(0.82, 'Preparando panel de control');
    await nextPaint();

    const input = new Input();
    const cameraRig = new CameraRig();
    const minimapCanvas = document.getElementById('minimap') as HTMLCanvasElement | null;
    if (!minimapCanvas) throw new Error('No se encuentra el canvas #minimap en index.html');
    const minimap = new Minimap(minimapCanvas);
    const fwdMini = new THREE.Vector3();
    const helpEl = document.getElementById('help');
    let paused = false;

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

    const panel = new Panel(params, {
      onReset: () => {
        vehicle.reset();
        race.reset();
        startCountdown();
      },
      onPause: () => {
        paused = !paused;
        panel.setPaused(paused);
      },
      onCamera: () => {
        panel.setCameraLabel(cameraRig.nextMode());
        menu.refresh(carId, trackId, cameraRig.mode);
      },
      onHelp: () => helpEl?.classList.toggle('hidden'),
      onTrack: () => cycleTrack(),
      onCar: () => cycleCar(),
      onMenu: () => {
        menu.show();
        menu.refresh(carId, trackId, cameraRig.mode);
      },
      onCollapse: () => panel.toggleCollapsed(),
      onSound: () => {
        panel.setSoundLabel(!audio.toggleMuted());
      },
    });
    panel.setCameraLabel(cameraRig.modeLabel);
    panel.syncFromStore();

    // ---------------- Transfer case (E2-S8 R15–R19, design §8.2) ----------------
    // Cold paths only (key, touch chip, panel selector). The physics never reads
    // `P.transferMode`: every change goes through `Vehicle.requestTransfer`.
    const TRANSFER_LABELS = ['2H', '4H', '4L'] as const;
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
      touchControls?.setTransferLabel(TRANSFER_LABELS[mode]);
    };
    /** Requests a mode; a refusal shows the R15/R16 notice and leaves the mode. */
    const requestTransferMode = (mode: TransferMode): void => {
      const res = vehicle.requestTransfer(mode);
      if (res === 'refused-speed-4wd') panel.showNotice(NOTICE_TRANSFER_4WD);
      else if (res === 'refused-speed-low') panel.showNotice(NOTICE_TRANSFER_LOW);
      syncTransfer();
    };
    /** `L` key and touch chip: 2H → 4H → 4L → 2H; no effect without a transfer case (R17). */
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

    /** Reaparece el coche en la salida del circuito activo (cada mundo, la suya). */
    const spawnOnTrack = (): void => {
      if (trackId === RING_TRACK_ID) {
        const s = ringSpawn();
        vehicle.setSpawn(s.x, s.z, s.yaw);
        ring.ensureAround(s.x, s.z);
      } else {
        const s = trackSpawn(TRACKS[trackId]);
        vehicle.setSpawn(s.x, s.z, s.yaw);
      }
    };

    const applyTrack = (id: TrackId, teleport = true): void => {
      trackId = id;
      const isRing = trackId === RING_TRACK_ID;
      // Conmutación de mundos: solo uno visible y la física delega en el suyo.
      worldTerrain.useRing = isRing;
      worldObstacles.useRing = isRing;
      ring.group.visible = isRing;
      terrainMesh.visible = !isRing;
      scenery.group.visible = !isRing;
      boundary.group.visible = !isRing;
      for (const [mode, handle] of tracks) handle.group.visible = !isRing && mode === trackId;
      // El mundo grande necesita ver lejos (6 km de bbox) con calima; el
      // pequeño, precisión de profundidad de cerca.
      camera.far = isRing ? 6000 : 1200;
      camera.updateProjectionMatrix();
      if (scene.fog instanceof THREE.FogExp2) scene.fog.density = isRing ? 0.0006 : 0.0015;
      const def = TRACKS[trackId];
      // La Barranquilla va casi lisa por defecto; el usuario puede retocarla
      // con el slider después (el valor por circuito solo se aplica al entrar).
      if (def.defaultRoughness !== undefined) {
        params.set('roughness', def.defaultRoughness);
        panel.syncFromStore();
      }
      ring.terrain.setRoughness(params.get('roughness'));
      if (trackBadge) trackBadge.textContent = def.badge;
      panel.setTrackLabel(def.name);
      race.setTrack(def);
      minimap.setTrack(def);
      if (teleport) spawnOnTrack();
      menu.refresh(carId, trackId, cameraRig.mode);
    };
    const cycleTrack = (): void => {
      applyTrack(TRACK_ORDER[(TRACK_ORDER.indexOf(trackId) + 1) % TRACK_ORDER.length]);
    };

    // Generación: si se cambia de coche dos veces seguidas antes de que
    // termine la primera carga, la primera promesa queda obsoleta y NO debe
    // montar su visual (si no, el visual fantasma queda en la escena).
    let carGen = 0;
    const applyCar = (id: CarId): void => {
      void (async (): Promise<void> => {
        const gen = ++carGen;
        carId = id;
        const spec = CARS[carId];
        vehicle.setCar(id);
        audio.setCar(id);
        params.applyPreset(spec.preset);
        panel.syncFromStore();
        panel.setCar(spec);
        // A car selection starts in 2H (R19): store, selector and chip follow.
        touchControls?.setCapabilities({ transfer: spec.transfer !== null });
        syncTransfer();
        panel.setRideModel(
          vehicle.sprungMassFront,
          vehicle.sprungMassRear,
          spec.suspension.kinematics.front,
          spec.suspension.kinematics.rear,
        );
        panel.setCarLabel(spec.name);
        scene.remove(car.group);
        const next = await CarVisual.create(carId);
        if (gen !== carGen) return; // obsoleto: otro cambio lo superó
        car = next;
        scene.add(car.group);
        race.reset();
        // El 4x4 pisa más alto: se reaparece en el inicio del circuito activo
        // para asentar la nueva altura de rodaje.
        spawnOnTrack();
        if (carBadge) carBadge.textContent = spec.badge;
        menu.refresh(carId, trackId, cameraRig.mode);
        if (window.__sim) window.__sim.carVisual = car;
      })();
    };
    const cycleCar = (): void => {
      applyCar(CAR_ORDER[(CAR_ORDER.indexOf(carId) + 1) % CAR_ORDER.length]);
    };

    const applyCamera = (mode: CameraMode): void => {
      while (cameraRig.mode !== mode) cameraRig.nextMode();
      panel.setCameraLabel(cameraRig.modeLabel);
      menu.refresh(carId, trackId, cameraRig.mode);
    };

    const menu = new Menu({
      onSelectCar: (id) => applyCar(id),
      onSelectTrack: (id) => applyTrack(id),
      onSelectCamera: (mode) => applyCamera(mode),
      onClose: () => menu.hide(),
      onVolume: (v) => audio.setVolume(v),
    });
    menu.setVolume(audio.getVolume());
    document.getElementById('menu-fab')?.addEventListener('click', () => {
      menu.show();
      menu.refresh(carId, trackId, cameraRig.mode);
    });
    applyTrack(trackId, false);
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
      params,
      cameraRig,
      minimap,
      scenery,
      ring,
      trackMode: () => trackId,
      trackId: () => trackId,
      carId: () => carId,
      roster: () => CAR_ORDER,
      // Frío: una matriz pequeña por llamada, solo para `page.evaluate` en E2E.
      tracks: () => TRACK_ORDER.map((id) => ({ id, badge: TRACKS[id].badge, surface: TRACKS[id].surface })),
      // Cold audio-boot oracle (E2E only, allocates per call — never per frame).
      audio: () => ({
        engineReady: audio.isEngineReady(carId),
        deferredStarted: audio.deferredStarted,
        deferredDone: audio.deferredDone,
        firstFrameAt,
        deferredLoadedAt: audio.snapshotLoadedAt(),
      }),
      paused: () => paused,
      race,
      audioProbe: probeSynthPeak,
    };

    // Ratón: arrastrar orbita, rueda hace zoom. En táctil el arrastre NO saca
    // de la persecución (si no, sería imposible conducir): la órbita se elige
    // con 📷 o desde el menú.
    let dragging = false;
    let touchDrive = false;
    let lastX = 0;
    let lastY = 0;
    renderer.domElement.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    });
    window.addEventListener('pointerup', () => {
      dragging = false;
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      cameraRig.drag(e.clientX - lastX, e.clientY - lastY, !touchDrive);
      panel.setCameraLabel(cameraRig.modeLabel);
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

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    });

    // ---------------- Bucle ----------------
    loader.setProgress(0.94, 'Calibrando física');
    await nextPaint();

    // Cuenta atrás al reiniciar: bloquea la entrada 3 s con aviso central.
    const countdownEl = document.getElementById('countdown');
    const countdown = { active: false, t: 0 };
    const COUNTDOWN_STEPS = ['3', '2', '1', '¡VAMOS!'];
    const COUNTDOWN_END = 3.6; // 3 s de conteo + 0,6 s de "¡VAMOS!"
    const startCountdown = (): void => {
      countdown.active = true;
      countdown.t = 0;
      audio.countdownBeep(0);
      if (countdownEl) {
        countdownEl.hidden = false;
        countdownEl.textContent = COUNTDOWN_STEPS[0];
      }
    };

    const clock = new THREE.Clock();
    let accumulator = 0;
    let firstFrame = true;
    let running = true;

    // Controles táctiles (solo se muestran en teléfono): botones + giro por
    // inclinación. En pantallas pequeñas el panel arranca contraído para dejar
    // ver la pista. La cámara ya arranca en persecución (3ª persona); en táctil
    // se garantiza por si algo la hubiera movido.
    const touch = new TouchControls(input, {
      onReset: () => {
        vehicle.reset();
        race.reset();
        startCountdown();
      },
      onPause: () => {
        paused = !paused;
        panel.setPaused(paused);
      },
      onMenu: () => {
        menu.show();
        menu.refresh(carId, trackId, cameraRig.mode);
      },
      onCamera: () => {
        panel.setCameraLabel(cameraRig.nextMode());
        menu.refresh(carId, trackId, cameraRig.mode);
      },
      onTransfer: () => cycleTransfer(),
    });
    touchControls = touch;
    touch.setCapabilities({ transfer: CARS[carId].transfer !== null });
    syncTransfer();
    touchDrive = touch.isTouch;
    if (touch.isTouch) {
      while (cameraRig.mode !== 'chase') cameraRig.nextMode();
      panel.setCameraLabel(cameraRig.modeLabel);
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

    const frame = (): void => {
      if (!running) return;
      requestAnimationFrame(frame);

      try {
        const dt = Math.min(clock.getDelta(), MAX_FRAME_DT);
        input.update(dt);

        if (input.consumePress('KeyR')) {
          vehicle.reset();
          race.reset();
          startCountdown();
        }
        if (input.consumePress('KeyP')) {
          paused = !paused;
          panel.setPaused(paused);
        }
        if (input.consumePress('KeyC')) {
          panel.setCameraLabel(cameraRig.nextMode());
          menu.refresh(carId, trackId, cameraRig.mode);
        }
        if (input.consumePress('KeyH')) helpEl?.classList.toggle('hidden');
        if (input.consumePress('KeyT')) cycleTrack();
        if (input.consumePress('KeyV')) cycleCar();
        if (input.consumePress('KeyL')) cycleTransfer();
        if (input.consumePress('KeyO')) panel.toggleCollapsed();
        if (input.consumePress('KeyN')) panel.setSoundLabel(!audio.toggleMuted());
        if (input.consumePress('KeyM')) {
          menu.toggle();
          menu.refresh(carId, trackId, cameraRig.mode);
        }
        if (input.consumePress('Escape') && menu.open) menu.hide();

        // Fase del render dentro del último subpaso de física (0..1): el dibujo
        // interpola con ella entre el penúltimo y el último subpaso. Si no hay
        // subpaso nuevo (pausa), ambos estados coinciden y no hay nada que
        // interpolar.
        let renderAlpha = 1;
        if (!paused) {
          accumulator += dt;
          let steps = 0;
          // En cuenta atrás la entrada se ignora (el coche espera clavado).
          const drive = countdown.active
            ? { throttle: 0, brake: 0, steer: 0, handbrake: false }
            : input.state;
          while (accumulator >= PHYSICS_DT && steps < MAX_SUBSTEPS) {
            vehicle.step(PHYSICS_DT, drive);
            accumulator -= PHYSICS_DT;
            steps++;
          }
          if (steps === MAX_SUBSTEPS) accumulator = 0;
          renderAlpha = Math.min(1, Math.max(0, accumulator / PHYSICS_DT));
          // Muro invisible: el mapa está cerrado (cada mundo, su límite).
          enforceTrackBounds(vehicle, worldTerrain.useRing ? RING_BOUND : TRACK_BOUND);

          // Crono y reglas (con el juego en marcha; congelado en cuenta atrás)
          if (!countdown.active) {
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
            if (countdown.t >= COUNTDOWN_END) {
              countdown.active = false;
              if (countdownEl) countdownEl.hidden = true;
            }
          }

          // Red de seguridad: si cae del mundo, reaparece (cota relativa al
          // terreno activo: el anillo vive a ~300-600 m absolutos).
          if (vehicle.position.y < worldTerrain.heightAt(vehicle.position.x, vehicle.position.z) - 30) {
            vehicle.reset();
          }
        }

        car.update(vehicle, dt, renderAlpha);
        cameraRig.apply(camera, vehicle, dt, renderAlpha);
        ring.update(vehicle.position.x, vehicle.position.z);
        fwdMini.set(0, 0, 1).applyQuaternion(vehicle.quaternion);
        minimap.update(vehicle.position.x, vehicle.position.z, fwdMini.x, fwdMini.z);
        followSun(env, car.group.position);
        panel.update(vehicle.telemetry);
        audio.update(dt, vehicle, { paused });

        renderer.render(scene, camera);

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
