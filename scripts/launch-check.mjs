/**
 * Validación del lanzamiento en un navegador real (headless).
 *
 *   pnpm check:launch           (private production preview)
 *   LAUNCH_URL=… pnpm check:launch   (explicit existing server)
 *
 * Comprueba que la app arranca sin errores, que la pantalla de carga avanza y
 * desaparece, que el bucle de render funciona, que la cámara se coloca detrás
 * del coche y que el coche responde al teclado. Guarda capturas en .launch/.
 */
import { GL_ARGS } from './check-gl.mjs';
import { chromium } from 'playwright';
import { mkdtempSync, rmSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, preview } from 'vite';
import { renderedFrame, reviewCocora } from './cocora-views.mjs';
import { emptyEffects, reusedEffects, reviewCocoraEffects } from './cocora-effects.mjs';

async function startPreview() {
  const outDir = mkdtempSync(join(tmpdir(), 'susplab-launch-'));
  // Also clean up on an uncaught test failure. The server runs in this process.
  process.once('exit', () => rmSync(outDir, { recursive: true, force: true }));
  const config = { build: { outDir }, logLevel: 'error' };
  await build(config);
  return preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
}

const server = process.env.LAUNCH_URL === undefined ? await startPreview() : null;
const URL = process.env.LAUNCH_URL ?? server.resolvedUrls.local[0];
const OUT = '.launch';
const COCORA_SHOTS = process.env.COCORA_SHOTS ?? OUT;

const findings = [];
let failures = 0;

function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ` — ${detail}` : ''}`);
}

await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({
  args: GL_ARGS,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

page.on('console', (msg) => {
  const type = msg.type();
  const text = `[${type}] ${msg.text()}`;
  if (type === 'error' || type === 'warning') {
    findings.push({ level: type === 'error' ? 'error' : 'warn', text });
    if (type === 'error') console.log(`  consola: ${text}`);
  }
});
page.on('pageerror', (err) => {
  findings.push({ level: 'error', text: `pageerror: ${err.message}` });
  console.log(`  pageerror: ${err.message}`);
});
page.on('requestfailed', (req) => {
  findings.push({ level: 'error', text: `request fallida: ${req.url()} (${req.failure()?.errorText})` });
  console.log(`  request fallida: ${req.url()}`);
});

console.log(`\n▶ Lanzamiento de ${URL}`);

// CPU ralentizada durante la carga para poder capturar la pantalla de progreso
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 12 });

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/01-boot.png` });

// --- 1. la pantalla de carga debe avanzar y desaparecer ---
const bootState = await page.evaluate(() => {
  const fill = document.getElementById('loader-fill');
  const status = document.getElementById('loader-status');
  const err = document.getElementById('loader-error');
  return {
    width: fill ? fill.style.width : '?',
    status: status?.textContent ?? '?',
    errorShown: err ? !err.hidden : true,
    errorMsg: document.getElementById('loader-error-msg')?.textContent ?? '',
  };
});
console.log(`  carga: ${bootState.width} · "${bootState.status}"`);
check('la barra de progreso se ha movido', bootState.width !== '0%', `ancho ${bootState.width}`);
check('sin error durante la carga', !bootState.errorShown, bootState.errorMsg);

await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

let loadingHidden;
try {
  await page.waitForFunction(
    () => document.getElementById('loading')?.classList.contains('done') === true,
    { timeout: 20000 },
  );
  loadingHidden = true;
} catch {
  loadingHidden = false;
}
check('la pantalla de carga desaparece', loadingHidden);
await page.screenshot({ path: `${OUT}/02-loaded.png` });

// E3-S5 R9/R10: fixture coche → URLs de modelo — mapa loader→URL en
// `src/render/sportBody.ts:14-20`, cadenas por coche en `src/vehicle/cars.ts`
// (sport 187-190, offroad 247 `[]`, kwid 309-314). Roster of 5 (E2-S19);
// la comprobación de cobertura falla en cerrado si aparece un id nuevo.
// Jimny: fitted shell (E2-S8 T10); its procedural body is only the R55 fallback.
const CAR_MODEL_URLS = {
  sport: ['/assets/cars/tesla.glb', '/assets/cars/sport.glb'],
  offroad: [],
  kwid: ['/assets/cars/kwid_body.glb', '/assets/cars/kwid_wheels.glb', '/assets/cars/kwid.glb'],
  jimny: ['/assets/cars/jimny_body.glb', '/assets/cars/jimny_wheels.glb', '/assets/cars/jimny_cabin.glb'],
  prado: ['/assets/cars/prado_body.glb', '/assets/cars/prado_wheels.glb', '/assets/cars/prado_cabin.glb'],
};

// --- 1b. E3-S5 R11: el cargador por etapas termina en la etiqueta de diferido ---
// `finish()` conserva el texto de la última etapa mientras `.done` funde la
// pantalla: la aserción de desaparición de arriba queda intacta.
const finalStatus = await page.evaluate(() => document.getElementById('loader-status')?.textContent ?? '?');
check('el cargador termina en audio ambiente (R11)', finalStatus === 'Cargando audio ambiente…',
  JSON.stringify(finalStatus));

// --- 1c. E3-S5 R9 spot: al primer fotograma, ningún modelo inactivo traído ---
// Las cáscaras viven bajo /assets/cars/ (la naturaleza va en /assets/nature/);
// las entradas persisten, así que leer tras `.done` refleja el primer fotograma.
const firstFrameRes = await page.evaluate(() => ({
  car: window.__sim.carId(),
  roster: window.__sim.roster(),
  glbs: performance.getEntriesByType('resource')
    .map((e) => e.name)
    .filter((u) => u.includes('/assets/cars/') && u.includes('.glb')),
}));
check('la fixture de modelos cubre el roster (R9)',
  firstFrameRes.roster.every((id) => id in CAR_MODEL_URLS), firstFrameRes.roster.join(','));
const firstFrameNonActive = firstFrameRes.roster
  .filter((id) => id !== firstFrameRes.car)
  .flatMap((id) => CAR_MODEL_URLS[id] ?? []);
const firstFrameLeaked = firstFrameRes.glbs
  .filter((u) => firstFrameNonActive.some((frag) => u.includes(frag)));
check('al primer fotograma ningún modelo inactivo se ha traído (R9)', firstFrameLeaked.length === 0,
  `${firstFrameRes.car}: ${firstFrameRes.glbs.length} .glb de coche` +
  `${firstFrameLeaked.length ? ` · filtrado ${firstFrameLeaked.join(' ')}` : ''}`);

// --- 2. el bucle de render debe avanzar ---
const fps = await page.evaluate(async () => {
  let frames = 0;
  const t0 = performance.now();
  await new Promise((resolve) => {
    const tick = () => {
      frames++;
      if (performance.now() - t0 >= 1000) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return frames;
});
// Umbral >= 3 (no > 3): con SwiftShader por software y la máquina cargada
// el bucle avanza igual a 3 fps; lo que se valida es que avanza, no el rendimiento.
check('el bucle de render avanza', fps >= 3, `${fps} fps (render por software)`);

// --- 2b. E3-S5 R5/R6: orden de audio por etapas desde el oráculo __sim.audio ---
// El diferido arranca en fire-and-forget tras el fotograma 1: se espera a que
// termine (espera de estado, no aserción de tiempo) para probar valores finales.
try {
  await page.waitForFunction(() => window.__sim?.audio().deferredDone === true, { timeout: 20000 });
} catch {
  // se deja que las aserciones fallen con el estado real
}
const audioState = await page.evaluate(() => window.__sim.audio());
check('el motor está listo en el primer fotograma (R5)',
  audioState.engineReady === true && audioState.firstFrameAt > 0,
  `motor=${audioState.engineReady} primerFotograma=${Math.round(audioState.firstFrameAt)} ms`);
const deferredAts = Object.values(audioState.deferredLoadedAt);
check('todo el ambiente se trae tras el primer fotograma (R6)',
  audioState.deferredStarted === true && deferredAts.length > 0 &&
  deferredAts.every((t) => t > audioState.firstFrameAt),
  `${deferredAts.length} capas tras t=${Math.round(audioState.firstFrameAt)} ms`);

// --- 2c. E4-S1 R1/R4/R12: the PC game opens on the start screen, stopped ---
const screenIs = (want) => page.waitForFunction((s) => window.__sim.screen() === s, want, { timeout: 8000 })
  .then(() => true, () => false);
const homeState = () => page.evaluate(() => {
  const p = window.__sim.vehicle.position;
  return { screen: window.__sim.screen(), paused: window.__sim.paused(), clock: document.getElementById('lap-time').textContent,
    x: p.x, z: p.z, focus: document.activeElement?.id };
});
const homeBefore = await homeState();
await page.keyboard.down('w');
await page.waitForTimeout(700);
await page.keyboard.up('w');
const homeAfter = await homeState();
check('PC: start screen open, clock stopped, driving keys do nothing (R1/R12)',
  homeBefore.screen === 'home' && homeAfter.paused && homeAfter.clock === '0:00.0'
  && homeAfter.x === homeBefore.x && homeAfter.z === homeBefore.z && homeBefore.focus === 'btn-drive', JSON.stringify(homeAfter));
await page.screenshot({ path: `${OUT}/02b-start.png` });
await page.keyboard.press('Enter');
check('PC: Enter starts driving (R4)', await screenIs('driving') && !await page.evaluate(() => window.__sim.paused()));
await page.waitForTimeout(1200);

// --- 3. la cámara de persecución debe quedar DETRÁS del coche ---
const cam = await page.evaluate(() => {
  const sim = window.__sim;
  if (!sim) return null;
  const car = sim.vehicle.position;
  const q = sim.vehicle.quaternion;
  // adelante del coche en el mundo: +Z rotado por el cuaternión
  const fz = { x: 2 * (q.x * q.z + q.w * q.y), y: 2 * (q.y * q.z - q.w * q.x), z: 1 - 2 * (q.x * q.x + q.y * q.y) };
  const dx = sim.camera.position.x - car.x;
  const dy = sim.camera.position.y - car.y;
  const dz = sim.camera.position.z - car.z;
  return {
    behind: dx * fz.x + dy * fz.y + dz * fz.z,
    dist: Math.hypot(dx, dy, dz),
  };
});
check('el gancho de depuración existe', cam !== null);
if (cam) {
  check('la cámara queda detrás del coche', cam.behind < -2, `proyección ${cam.behind.toFixed(2)} m`);
  check('la cámara mantiene distancia', cam.dist > 4 && cam.dist < 14, `${cam.dist.toFixed(2)} m`);
}

// --- 4. el coche debe responder al teclado ---
await page.keyboard.down('w');
// Bajo render por software la entrega de la tecla puede tardar: esperar a
// que la simulación la vea en vez de muestrear a tiempo fijo.
try {
  await page.waitForFunction(() => window.__sim?.input.state.throttle === 1, { timeout: 3000 });
} catch {
  // Si expira, la aserción posterior sobre `inputState` lo detecta.
}
const inputState = await page.evaluate(() => window.__sim?.input.state ?? null);
check('el acelerador llega a la simulación', inputState?.throttle === 1, JSON.stringify(inputState));

const before = await page.evaluate(() => ({
  hud: document.getElementById('speed')?.textContent ?? '?',
  x: window.__sim ? window.__sim.vehicle.position.x : 0,
  z: window.__sim ? window.__sim.vehicle.position.z : 0,
}));
await page.waitForTimeout(2500);
await page.keyboard.up('w');
const after = await page.evaluate(() => ({
  hud: document.getElementById('speed')?.textContent ?? '?',
  x: window.__sim ? window.__sim.vehicle.position.x : 0,
  z: window.__sim ? window.__sim.vehicle.position.z : 0,
}));
const speedAfter = Number(after.hud);
const advanced = Math.hypot(after.x - before.x, after.z - before.z);
check('el coche acelera con W', Number.isFinite(speedAfter) && speedAfter > 10 && advanced > 1.5,
  `${before.hud} → ${after.hud} km/h · avance ${advanced.toFixed(1)} m`);
await page.screenshot({ path: `${OUT}/03-driving.png` });

// --- 3b. E4-S1 R6/R10/R23: HUD corners and no overlaps at three window sizes ---
const hudIds = ['hud', 'lap-hud', 'minimap', 'hud-pause', 'key-help', 'trial-hud', 'trial-score', 'fps', 'race-warn', 'hud-notice', 'panel'];
/** Visible HUD boxes that touch each other or leave the window. */
const hudClashes = () => page.evaluate((ids) => {
  const boxes = ids.map((id) => [id, document.getElementById(id)]).filter(([, el]) => el && !el.hidden)
    .map(([id, el]) => [id, el.getBoundingClientRect(), getComputedStyle(el).visibility])
    .filter(([, r, v]) => r.width > 0 && v === 'visible');
  const bad = boxes.filter(([, r]) => r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1).map(([id]) => `${id} outside`);
  boxes.forEach(([a, p], i) => boxes.slice(i + 1).forEach(([b, q]) => {
    if (p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom) bad.push(`${a}+${b}`);
  }));
  return { bad, count: boxes.length };
}, hudIds);
const SIZES = [[1280, 720], [2560, 1440], [1440, 900]];
const clashesAtSizes = async () => {
  const out = [];
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(350);
    const { bad, count } = await hudClashes();
    out.push(...bad.map((b) => `${width}×${height} ${b}`));
    if (count < 4) out.push(`${width}×${height}: only ${count} boxes`);
  }
  return out;
};
const corners = await page.evaluate(() => {
  const r = (id) => document.getElementById(id).getBoundingClientRect();
  return { hud: [innerWidth - r('hud').right, innerHeight - r('hud').bottom], map: [r('minimap').left, innerHeight - r('minimap').bottom],
    laps: [r('lap-hud').left, r('lap-hud').top] };
});
check('PC: speed bottom right, map bottom left, laps top left (R6)',
  Object.values(corners).flat().every((v) => v >= 0 && v < 40), JSON.stringify(corners));
// Every message at once is the worst case for the centre strip.
await page.evaluate(() => {
  for (const [id, text] of [['race-warn', 'Vuelta no válida — trazada incompleta'], ['hud-notice', 'Detén el vehículo para engranar o soltar la reductora (4L)']]) {
    const el = document.getElementById(id);
    el.textContent = text;
    el.hidden = false;
  }
  document.getElementById('key-help').hidden = false;
  window.__sim.settings.set('fps', true);
  window.__sim.hold(true);
});
const roadClashes = await clashesAtSizes();
await page.evaluate(() => {
  for (const id of ['race-warn', 'hud-notice', 'key-help']) document.getElementById(id).hidden = true;
  window.__sim.settings.set('fps', false);
  window.__sim.hold(false);
});
check('PC: HUD boxes never overlap at 1280, 1440 and 2560 px (R10/R23)', roadClashes.length === 0, roadClashes.join(' | '));

// --- 4b. la cámara no se aleja más del 5 % (+ retroceso con velocidad) ---
// A 33 km/h el retardo del suavizado la dejaría ~2 m atrás (+26 %); el tope lo impide.
// La persecución se retrasa con la velocidad (speed*0.05, tope 4 m): la cota lo incluye.
const camChase = await page.evaluate(() => {
  const s = window.__sim;
  const c = s.camera.position;
  const p = s.vehicle.position;
  const speed = s.vehicle.velocity.length();
  return { sep: Math.hypot(c.x - p.x, c.z - p.z), dist: s.cameraRig.distance, speed };
});
check('la cámara no se aleja más del 5% al acelerar', camChase.sep <= (camChase.dist + Math.min(4, camChase.speed * 0.05)) * 1.06,
  `separación ${camChase.sep.toFixed(2)} m con distancia ${camChase.dist.toFixed(2)} m a ${camChase.speed.toFixed(1)} m/s`);

// --- 5. maniobra: giro + frenada ---
// Turn measured relative to the car's own starting heading, so it holds for
// any spawn direction (the monaco spawn faces -Z; the old world-X check only
// passed when the car spun past 180°, see E2-S2/D13). Forward vector is +Z
// rotated by the quaternion; a right turn makes (f0 × f1).y negative.
const forward = () => page.evaluate(() => {
  const q = window.__sim.vehicle.quaternion;
  return [2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)];
});
const turnY = (f0, f1) => f0[1] * f1[0] - f0[0] * f1[1];
await page.keyboard.down('w');
const fwdBefore = await forward();
await page.keyboard.down('d');
// Loop until the turn shows up (max ~6 s): with software rendering at 3-5 fps
// simulated time per real second varies a lot; same threshold, wait only as needed.
let turn = 0;
for (let i = 0; i < 15 && !(turn < -0.02); i++) {
  await page.waitForTimeout(400);
  turn = turnY(fwdBefore, await forward());
}
await page.keyboard.up('d');
check('D gira a la derecha en el navegador', turn < -0.02,
  `giro relativo (f0×f1).y: ${turn.toFixed(3)}`);
await page.keyboard.down(' ');
await page.waitForTimeout(1200);
await page.keyboard.up(' ');
await page.keyboard.up('w');
await page.screenshot({ path: `${OUT}/04-maneuver.png` });

// --- 5b. marcha atrás: R (+cuenta atrás), mantener S, el coche retrocede y marca R ---
await page.keyboard.press('r');
// La R dispara la cuenta atrás (3,6 s de juego sin entrada): se espera a
// que termine antes de conducir, y de paso se valida el conteo.
try {
  await page.waitForFunction(() => document.getElementById('countdown')?.hidden === false, { timeout: 3000 });
} catch {
  // si no apareció, se sigue igual
}
check('R muestra la cuenta atrás', await page.evaluate(() => document.getElementById('countdown') !== null));
try {
  await page.waitForFunction(() => document.getElementById('countdown')?.hidden !== false, { timeout: 25000 });
} catch {
  // se deja que la prueba de reversa falle con el estado real
}
await page.waitForTimeout(400);
const revBefore = await page.evaluate(() => {
  const sim = window.__sim;
  const q = sim.vehicle.quaternion;
  const fx = 2 * (q.x * q.z + q.w * q.y);
  const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
  const p = sim.vehicle.position;
  return { fx, fz, x: p.x, z: p.z };
});
await page.keyboard.down('s');
await page.waitForTimeout(2500);
await page.keyboard.up('s');
const revAfter = await page.evaluate((before) => ({
  d: window.__sim.vehicle.position.x * before.fx + window.__sim.vehicle.position.z * before.fz
    - (before.x * before.fx + before.z * before.fz),
  gear: document.getElementById('gear')?.textContent ?? '?',
  reversing: window.__sim.vehicle.reversing,
}), revBefore);
check('S mantenido en parado da marcha atrás', revAfter.d < -1.5, `${revAfter.d.toFixed(1)} m`);
check('el HUD marca R en reversa', revAfter.gear === 'R' || revAfter.reversing === true,
  `marcha=${revAfter.gear} reversing=${revAfter.reversing}`);

// --- 5c. rugosidad al máximo: el terreno se reconstruye y nada se entierra ---
await page.keyboard.press('r');
await page.waitForTimeout(300);
await page.evaluate(() => window.__sim?.params.set('roughness', 2));
await page.waitForTimeout(2200);
const roughBack = await page.evaluate(() => window.__sim?.params.get('roughness') ?? -1);
check('la rugosidad se aplica en vivo', roughBack === 2, `roughness=${roughBack}`);
await page.screenshot({ path: `${OUT}/09-rough.png` });
await page.evaluate(() => window.__sim?.params.set('roughness', 1));
await page.waitForTimeout(1800);

const telemetry = await page.evaluate(() => {
  const grab = (id) => document.getElementById(id)?.textContent ?? '?';
  return {
    speed: grab('speed'),
    gear: grab('gear'),
    rpm: grab('rpm'),
    params: document.querySelectorAll('#params .param').length,
    wheelRows: document.querySelectorAll('#wheel-bars .wheel-row').length,
  };
});
check('panel de parámetros generado', telemetry.params >= 15, `${telemetry.params} sliders`);
check('telemetría de ruedas presente', telemetry.wheelRows === 4, `${telemetry.wheelRows} filas`);

// --- 5d. decoración del terreno cargada (assets CC0) ---
const scenery = await page.evaluate(() => {
  const s = window.__sim?.scenery;
  const car = window.__sim?.vehicle.position;
  return {
    instances: s?.instances ?? 0,
    obstacles: s?.obstacles?.obstacles?.length ?? 0,
    drawCalls: s ? s.group.children.length : 0,
    near: s && car ? s.countNear(car.x, car.z, 45) : 0,
  };
});
check('decoración instanciada', scenery.instances > 400, `${scenery.instances} piezas en ${scenery.drawCalls} draw calls`);
check('obstáculos sólidos publicados', scenery.obstacles > 40, `${scenery.obstacles} colisionadores`);
// La densidad junto al coche se verifica por salida en 5e (cada circuito).

// --- 5e. circuitos: T rota por los trazados del oráculo (cada uno con su ruta) ---
// A 3-5 fps por software un intervalo entre fotogramas puede superar los
// 300 ms fijos: se espera al cambio real de circuito tras cada pulsación
// (igual que en la apertura del menú) en vez de muestrear a tiempo fijo.
// Orden e insignias derivadas del `tracks()` vivo (R13): la rotación esperada
// es el orden del oráculo envuelto desde el id inicial; cada insignia debe
// igualar la del oráculo para el id actual.
const trackOracle = await page.evaluate(() => window.__sim.tracks());
const trailEntry = trackOracle.find((t) => t.id === 'cocora');
check('Cocora: el mundo no se construye en el arranque',
  await page.evaluate(() => window.__sim.world().trailGroup === null));
const oracleIds = trackOracle.map((t) => t.id);
const oracleBadges = new Map(trackOracle.map((t) => [t.id, t.badge]));
const rotationStart = await page.evaluate(() => window.__sim.trackId());
const seenTracks = [];
for (let i = 0; i < trackOracle.length; i++) {
  const prevTrack = await page.evaluate(() => window.__sim.trackId());
  await page.keyboard.press('t');
  try {
    await page.waitForFunction((p) => window.__sim.trackId() !== p, prevTrack, { timeout: 5000 });
  } catch {
    // se deja que el check falle con el estado real
  }
  await page.waitForTimeout(300);
  // The Paseo keeps the previous world and badge until its own has loaded.
  await page.waitForFunction(() => document.getElementById('track-loading').hidden, null, { timeout: 60000 });
  seenTracks.push(await page.evaluate(() => ({
    mode: window.__sim.trackId(),
    badge: document.getElementById('track-badge')?.textContent ?? '?',
    near: window.__sim.scenery.countNear(
      window.__sim.vehicle.position.x, window.__sim.vehicle.position.z, 45),
    trailMarkers: window.__sim.world().trailMarkers,
  })));
}
const seenIds = seenTracks.map((t) => t.mode).join(',');
const rotationStartIdx = oracleIds.indexOf(rotationStart);
const expectedRotation = oracleIds.map((_, i) => oracleIds[(rotationStartIdx + 1 + i) % oracleIds.length]).join(',');
check('solo quedan Barranquilla y las dos de Cocora, más el Nordschleife (E4-S2)', oracleIds.join() === 'monaco,cocora,paseo', oracleIds.join());
check('T rota por los circuitos del oráculo', seenIds === expectedRotation,
  `${seenIds} (esperado ${expectedRotation})`);
check('cada circuito trae su insignia del oráculo',
  seenTracks.every((t) => t.badge === oracleBadges.get(t.mode)),
  seenTracks.map((t) => t.badge).join(' | '));
// Ninguna salida en un vacío: el trazado más ralo por diseño marca el mínimo.
const smallSpawns = seenTracks.filter((t) => t.mode !== trailEntry?.id && t.mode !== 'paseo');
const minNear = Math.min(...smallSpawns.map((t) => t.near));
check('puntos de referencia en cada salida del mapa pequeño', minNear > 8,
  smallSpawns.map((t) => `${t.mode}=${t.near}`).join(' '));
check('Cocora: siete tramos señalizados en el mundo aislado',
  seenTracks.some((t) => t.mode === trailEntry?.id && t.trailMarkers === 7));

// --- 5g. garage: V cycles through the roster exposed on __sim ---
// Expectations derive from the live roster + sim state (R8); badge strings
// and track order stay literal-frozen for E3-S4 (R9). Each step waits for the
// real car switch: shell loads compile shaders and may take a while.
const waitCarId = async (id) => {
  try {
    await page.waitForFunction((c) => window.__sim?.carId() === c, id, { timeout: 5000 });
  } catch {
    // let the check below fail with the real state
  }
};
const roster = await page.evaluate(() => window.__sim.roster());
check('el garaje ofrece 5 coches con el Prado al final (E2-S19)',
  roster.join(',') === 'sport,offroad,kwid,jimny,prado', roster.join(','));
const startId = await page.evaluate(() => window.__sim.carId());
const startIdx = roster.indexOf(startId);
const comHeights = [await page.evaluate(() => window.__sim.vehicle.comHeight)];
for (let i = 1; i <= roster.length; i++) {
  const expected = roster[(startIdx + i) % roster.length];
  await page.keyboard.press('v');
  await waitCarId(expected);
  // External shells load live; procedural-only entries never attach. Either
  // outcome is valid (FR-03/FR-07): attached shell OR fallback body present.
  try {
    await page.waitForFunction(() => window.__sim?.carVisual?.externalAttached === true, { timeout: 8000 });
  } catch {
    // fallback path: asserted below from live state
  }
  const st = await page.evaluate(() => ({
    car: window.__sim.carId(),
    badge: document.getElementById('car-badge')?.textContent ?? '',
    comHeight: window.__sim.vehicle.comHeight,
    external: window.__sim.carVisual?.externalAttached === true,
    bodyParts: window.__sim.carVisual?.bodyGroup?.children?.length ?? 0,
  }));
  comHeights.push(st.comHeight);
  check(`V cambia al coche ${expected}`, st.car === expected, `${st.car}`);
  check(`insignia presente (${expected})`, typeof st.badge === 'string' && st.badge.trim().length > 0, st.badge);
  check(`altura de rodaje finita (${expected})`, Number.isFinite(st.comHeight), `CdM ${st.comHeight} m`);
  check(`carrocería presente (${expected})`, st.external === true || st.bodyParts > 0,
    `externa=${st.external} piezas=${st.bodyParts}`);
  await page.screenshot({ path: `${OUT}/05b-${expected}.png` });
}
check('la altura de rodaje varía entre coches',
  comHeights.every((h) => Number.isFinite(h)) && new Set(comHeights).size > 1,
  comHeights.map((h) => Number(h).toFixed(3)).join(' | '));
// La cáscara va en frame del cuerpo: si cuelga baja, las ruedas se entierran
// en los pasos y las faldillas rozan (el mínimo de la caja engaña porque el
// splitter/difusor cuelgan bajo el plano del suelo).
const bodyDrop = await page.evaluate(() => {
  const v = window.__sim?.carVisual;
  const ext = v?.bodyGroup.children[0];
  return ext ? ext.position.y : 99;
});
check('la cáscara no cuelga bajo el chasis', Math.abs(bodyDrop) < 0.05, `${(bodyDrop * 100).toFixed(0)} cm`);

// --- 5g-bis. E3-S5 R10: volver al coche reutiliza la instancia sin re-traer ---
// El bucle 5g termina en el coche inicial con todas las cáscaras en caché:
// salir y volver debe devolver el mismo objeto y cero fetches nuevos.
const retainedHandle = await page.evaluateHandle(() => window.__sim.carVisual);
const glbsBefore = await page.evaluate(() => performance.getEntriesByType('resource')
  .map((e) => e.name)
  .filter((u) => u.includes('/assets/cars/') && u.includes('.glb')));
const awayId = roster[(startIdx + 1) % roster.length];
await page.keyboard.press('v');
await waitCarId(awayId);
await page.waitForTimeout(800);
for (let k = 2; k <= roster.length; k++) {
  await page.keyboard.press('v');
  await waitCarId(roster[(startIdx + k) % roster.length]);
}
await page.waitForTimeout(800);
const sameShell = await page.evaluate((prev) => window.__sim.carVisual === prev, retainedHandle);
check('volver al coche reutiliza la misma instancia (R10)', sameShell === true);
await retainedHandle.dispose();
const glbsAfter = await page.evaluate(() => performance.getEntriesByType('resource')
  .map((e) => e.name)
  .filter((u) => u.includes('/assets/cars/') && u.includes('.glb')));
const refetched = glbsAfter.filter((u) => !glbsBefore.includes(u));
check('volver al coche no re-trae ningún .glb (R10)', refetched.length === 0,
  `${glbsAfter.length} .glb en total${refetched.length ? ` · nuevos ${refetched.join(' ')}` : ''}`);

// --- 5h. menú con M: garaje, circuitos y cámara ---
await page.keyboard.press('m');
// A 3-5 fps por software 300 ms fijos no bastan: la pulsación se procesa en
// el siguiente fotograma. Se espera a la apertura real como en el resto.
try {
  await page.waitForFunction(
    () => !document.getElementById('menu')?.classList.contains('hidden'),
    { timeout: 4000 },
  );
} catch {
  // se deja que el check falle con el estado real
}
const menuState = await page.evaluate(() => ({
  open: window.__sim.screen() === 'home' && !document.getElementById('menu').classList.contains('hidden'),
  paused: window.__sim.paused(),
  cars: [...document.querySelectorAll('#menu-cars .card')].map((el) => el.dataset.car),
  tracks: [...document.querySelectorAll('#menu-tracks .card')].map((el) => [el.dataset.track, el.querySelector('b').textContent]),
  images: [...document.querySelectorAll('#menu-cars img')].every((img) => img.complete && img.naturalWidth > 0),
  outlines: [...document.querySelectorAll('#menu-tracks path')].every((p) => p.getTotalLength() > 60),
  clipped: [...document.querySelectorAll('#menu .card :is(b, span)')].filter((el) => el.scrollWidth > el.clientWidth + 1).length,
}));
check('M abre el menú y detiene la simulación', menuState.open && menuState.paused);
check(`el menú ofrece los ${roster.length} coches con foto (R2)`,
  menuState.cars.join() === roster.join() && menuState.images, menuState.cars.join(' · '));
// Two live readings must agree: the cards against the `tracks()` oracle; the ring has its own entry.
check('el menú lista los circuitos del oráculo con su trazado (R2)',
  trackOracle.every((t) => menuState.tracks.some(([id, name]) => id === t.id && t.badge.includes(name)))
  && menuState.tracks.length === trackOracle.length + 1 && menuState.outlines && menuState.clipped === 0,
  menuState.tracks.map(([, name]) => name).join(' | '));
await page.screenshot({ path: `${OUT}/05c-menu.png` });
// Se elige el segundo coche de la lista + el primer tierra del oráculo.
const menuTargetCar = roster[1];
const menuTargetTrack = trackOracle.find((t) => t.surface === 'tierra')?.id ?? trackOracle[0].id;
await page.evaluate((id) => {
  document.querySelector(`#menu-cars [data-car="${id}"]`)?.click();
}, menuTargetCar);
await page.waitForTimeout(300);
await page.evaluate((id) => {
  document.querySelector(`#menu-tracks [data-track="${id}"]`)?.click();
}, menuTargetTrack);
await page.waitForTimeout(400);
const menuPick = await page.evaluate(() => ({
  car: window.__sim.carId(),
  track: window.__sim.trackId(),
}));
check('el menú cambia coche y circuito',
  menuPick.car === menuTargetCar && menuPick.track === menuTargetTrack,
  JSON.stringify(menuPick));
await page.keyboard.press('m');
// Como en la apertura: a 3-5 fps por software 300 ms fijos no bastan para
// que la pulsación se procese en el siguiente fotograma.
try {
  await page.waitForFunction(
    () => document.getElementById('menu')?.classList.contains('hidden'),
    { timeout: 4000 },
  );
} catch {
  // se deja que el check falle con el estado real
}
const menuClosed = await page.evaluate(() =>
  document.getElementById('menu')?.classList.contains('hidden') ?? false);
check('M cierra el menú', menuClosed);
// Se deja el coche siguiente en el circuito inicial para el resto de comprobaciones
await page.keyboard.press('v');
await page.waitForTimeout(300);
// From the menu's pick, past the Paseo (still loading is fine), back to the first track.
for (let i = oracleIds.indexOf(menuTargetTrack); i < oracleIds.length; i++) {
  await page.keyboard.press('t');
  await page.waitForTimeout(300);
}

// --- 5f. E4-S1 R20: tuning drawer with O, closed at start, car still running ---
const drawer = () => page.evaluate(() => ({
  shown: document.getElementById('params').offsetParent !== null,
  telemetry: document.querySelectorAll('#panel #wheel-bars .wheel-row').length,
  paused: window.__sim.paused(),
}));
const drawerBefore = await drawer();
await page.keyboard.press('o');
const drawerOpened = await screenIs('tune');
const drawerOpen = await drawer();
check('O abre la puesta a punto con la telemetría y el coche sigue en marcha (R20)',
  !drawerBefore.shown && drawerOpened && drawerOpen.shown && drawerOpen.telemetry === 4 && !drawerOpen.paused, JSON.stringify(drawerOpen));
await page.screenshot({ path: `${OUT}/05-tune.png` });
const drawerClashes = await clashesAtSizes();
check('PC: the HUD makes room for the drawer (R10/R23)', drawerClashes.length === 0, drawerClashes.join(' | '));
{
  const readTune = () => page.evaluate(() => ['fSpring', 'tireMu', 'roughness'].map((k) => window.__sim.params.get(k)));
  const factory = await readTune();
  await page.locator('#params [data-key="fSpring"] input').focus();
  const steerBefore = await page.evaluate(() => window.__sim.params.get('fSpring'));
  await page.keyboard.press('ArrowRight');
  const moved = await page.evaluate(() => window.__sim.params.get('fSpring'));
  await page.evaluate(() => window.__sim.params.set('tireMu', 0.5));
  await page.locator('#btn-restore').click();
  const restoredTune = await readTune();
  check('PC: a focused slider takes the arrow keys; restore brings the car values back (R21/R22)',
    moved > steerBefore && restoredTune.join() === factory.join(), `${steerBefore} → ${moved}; ${restoredTune.join()}`);
}
await page.keyboard.press('o');
check('O cierra la puesta a punto', await screenIs('driving') && !(await drawer()).shown);

// --- 5i. E4-S1 R11–R19: pause, settings, one-step Esc and graphics level ---
{
  const live = () => page.evaluate(() => {
    const p = window.__sim.vehicle.position;
    const w = window.__sim.world();
    return { x: p.x, z: p.z, clock: document.getElementById('lap-time').textContent, shadows: w.shadows, ink: w.contours, dpr: w.dpr, draws: w.drawCalls };
  });
  await page.keyboard.press('Escape');
  const paused = await screenIs('pause');
  const p0 = await live();
  await page.waitForTimeout(600);
  const p1 = await live();
  const items = await page.locator('#pause button:visible').allInnerTexts();
  check('PC: Esc pauses; car and clock stand still; the menu has its six entries (R11)',
    paused && p0.x === p1.x && p0.z === p1.z && p0.clock === p1.clock
    && ['Continuar', 'Reiniciar', 'Cambiar coche o pista', 'Puesta a punto', 'Ajustes', 'Controles'].every((t, i) => items[i]?.startsWith(t)),
    items.map((t) => t.split('\n')[0]).join(' · '));
  await page.screenshot({ path: `${OUT}/05d-pause.png` });
  // Keyboard only: Tab down to Ajustes, Enter, then across the sheet to Baja.
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  const inSettings = await screenIs('settings');
  const ring = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await renderedFrame(page);
  const low = await live();
  check('PC: settings reached and Baja chosen with the keyboard alone, focus visible (R15/R22)',
    inSettings && ring === 'solid' && await page.evaluate(() => window.__sim.settings.get('graphics')) === 'low', `outline=${ring}`);
  check('PC: Baja drops shadows, outlines and draws without moving the car (R16/R17)',
    p1.shadows && !low.shadows && !low.ink && low.dpr <= 1 && low.draws < p1.draws && low.x === p1.x && low.z === p1.z && low.clock === p1.clock,
    `draws ${p1.draws} → ${low.draws}`);
  await page.screenshot({ path: `${OUT}/05e-settings.png` });
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('suspension-lab:settings:v1')));
  check('PC: the choice is stored for the next visit (R5)', stored?.graphics === 'low' && stored.car === await page.evaluate(() => window.__sim.carId()), JSON.stringify(stored));
  await page.locator('[data-set="graphics"][data-value="high"]').click();
  await renderedFrame(page);
  const high = await live();
  check('PC: Alta restores the full picture (R16)', high.shadows && high.draws === p1.draws, `draws=${high.draws}`);
  await page.keyboard.press('Escape');
  const back1 = await screenIs('pause');
  await page.keyboard.press('Escape');
  check('PC: Esc goes back one step at a time (R13)', back1 && await screenIs('driving'));
  await page.keyboard.press('h');
  const keysOpen = await screenIs('settings') && await page.locator('#page-keys').isVisible();
  await page.keyboard.press('h');
  check('PC: H shows the controls (R24)', keysOpen && await screenIs('driving'));
}

// --- 5b. vista de órbita para revisar el coche en tres cuartos ---
// (la entrada es por flanco: hay que dejar pasar un fotograma entre pulsaciones)
await page.keyboard.press('c');
await page.waitForTimeout(400);
await page.keyboard.press('c');
await page.waitForTimeout(1500);
const camMode = await page.evaluate(() => window.__sim?.cameraRig.mode ?? '?');
console.log(`  cámara: ${camMode}`);
await page.screenshot({ path: `${OUT}/05-orbit.png` });

// --- 5c. panorama para revisar densidad de referencia y proporciones ---
await page.evaluate(() => window.__sim?.cameraRig.setView(Math.PI / 2, 1.22, 30));
await page.waitForTimeout(1800);
await page.screenshot({ path: `${OUT}/06-panorama.png` });

// --- 5d. vista frontal en tres cuartos para revisar el morro ---
await page.evaluate(() => {
  const sim = window.__sim;
  const q = sim.vehicle.quaternion;
  const fx = 2 * (q.x * q.z + q.w * q.y);
  const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
  sim.cameraRig.setView(Math.atan2(fz, fx) + 0.45, 1.32, 8.5);
});
await page.waitForTimeout(1800);
await page.screenshot({ path: `${OUT}/07-front.png` });

// --- 5e. E2-S2 T10 (R27/R28/R29/R38/R39): aids HUD, tachometer and gear per car ---
// Cycles cars with V (sport → offroad → kwid → jimny → prado) and reads the real DOM.
const hudAids = () => page.evaluate(() => {
  const vis = (id) => {
    const el = document.getElementById(id);
    return el ? getComputedStyle(el).visibility : 'missing';
  };
  const toggles = [...document.querySelectorAll('#params input[type=checkbox]')];
  return {
    car: window.__sim.carId(),
    abs: vis('aid-abs'), tc: vis('aid-tc'), esp: vis('aid-esp'),
    redline: vis('rpm-redline'),
    redLeft: document.getElementById('rpm-redline')?.style.left ?? '',
    toggleCount: toggles.length,
    togglesShown: toggles.filter((el) => el.parentElement?.offsetParent !== null).length,
    labels: [...document.querySelectorAll('#params .param')]
      // Visible toggles only (E2-S8: the HDC toggle is gated to cars with HDC).
      .filter((el) => el.querySelector('input[type=checkbox]') && el.offsetParent !== null)
      .map((el) => el.querySelector('.label')?.textContent),
  };
});
// E2-S8 T14 (R18/R63/R69): Jimny-only controls, read from the real DOM.
const readTransferUi = (ready) => {
  const shown = (key) => {
    const el = document.querySelector(`#params .param[data-key="${key}"]`);
    return el ? el.offsetParent !== null : false;
  };
  const badge = document.getElementById('transfer');
  const notice = document.getElementById('hud-notice');
  const state = {
    car: window.__sim.carId(),
    badge: badge && !badge.hidden && badge.offsetParent !== null ? badge.textContent : null,
    selector: shown('transferMode'),
    selectorValue: document.querySelector('#params .param[data-key="transferMode"] select')?.value ?? null,
    hdc: shown('aidHdc'),
    abs: shown('aidAbs'), tcs: shown('aidTcs'), esp: shown('aidEsp'),
    driveBias: shown('driveBias'),
    mode: window.__sim.vehicle.transferMode,
    notice: notice && !notice.hidden ? notice.textContent : null,
    espOff: getComputedStyle(document.getElementById('aid-espoff')).visibility,
  };
  if (ready?.freshNotice && state.notice === null) return false;
  if (ready?.mode !== undefined && (state.mode !== ready.mode || state.badge !== ready.badge)) return false;
  if (ready?.espOff !== undefined && state.espOff !== ready.espOff) return false;
  if (ready?.selectorValue !== undefined && state.selectorValue !== ready.selectorValue) return false;
  return state;
};
const transferUi = () => page.evaluate(readTransferUi);
const transferTimeout = 15000;
const waitForTransferUi = async (ready) => {
  const snapshot = await page.waitForFunction(readTransferUi, ready, { timeout: transferTimeout });
  try {
    return await snapshot.jsonValue();
  } finally {
    await snapshot.dispose();
  }
};
const switchCar = async (id) => {
  const roster = await page.evaluate(() => window.__sim.roster());
  let current = await page.evaluate(() => window.__sim.carId());
  for (let i = 0; i < roster.length; i++) {
    // Car ID changes before the async visual swap and its final respawn.
    await page.waitForFunction((want) => window.__sim.carVisual.carId === want,
      current, { timeout: transferTimeout });
    if (current === id) return;
    const next = roster[(roster.indexOf(current) + 1) % roster.length];
    await page.keyboard.press('v');
    await page.waitForFunction((want) => window.__sim.carId() === want, next, { timeout: transferTimeout });
    current = next;
  }
  throw new Error(`Could not select car ${id}`);
};
// The aid and transfer controls live in the drawer: keep it open, every section unfolded.
await page.keyboard.press('o');
await screenIs('tune');
await page.evaluate(() => document.querySelectorAll('#panel details').forEach((d) => { d.open = true; }));
await page.keyboard.press('r');
for (const id of ['sport', 'offroad']) {
  await switchCar(id);
  const h = await hudAids();
  check(`${id}: #aids y #rpm-redline ocultos, sin interruptores de ayudas (R29/R38)`,
    h.car === id && h.abs === 'hidden' && h.tc === 'hidden' && h.esp === 'hidden'
    && h.redline === 'hidden' && h.togglesShown === 0,
    `abs=${h.abs} tc=${h.tc} esp=${h.esp} redline=${h.redline} interruptores visibles=${h.togglesShown}/${h.toggleCount}`);
}
await switchCar('kwid');
{
  const h = await hudAids();
  check('kwid: marcador de zona roja visible al 88.8 % (R38)',
    h.car === 'kwid' && h.redline === 'visible' && Math.abs(parseFloat(h.redLeft) - 88.785) < 0.05,
    `redline=${h.redline} left=${h.redLeft}`);
  check('kwid: interruptores ABS / Control de tracción / ESP visibles (R27)',
    h.togglesShown === 3 && JSON.stringify(h.labels) === JSON.stringify(['ABS', 'Control de tracción', 'ESP']),
    `${h.togglesShown} visibles: ${h.labels.join(', ')}`);
  const on = await page.evaluate(() => ['aidAbs', 'aidTcs', 'aidEsp'].map((k) => window.__sim.params.get(k)));
  check('kwid: ABS, TCS y ESP activados por defecto (R27)', on.every((v) => v === 1), on.join(','));
  // Drive and sample the gear: only 1–5 or R, with more than one distinct value.
  const gears = new Set();
  await page.keyboard.down('w');
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(250);
    gears.add(await page.evaluate(() => document.getElementById('gear')?.textContent ?? '?'));
  }
  await page.keyboard.up('w');
  const gearList = [...gears].sort();
  check('kwid: la marcha del HUD es 1–5 o R (R39)',
    gearList.length >= 2 && gearList.every((g) => /^[1-5R]$/.test(g)), `vistas=[${gearList.join(',')}]`);
  const rpmFill = await page.evaluate(() => document.getElementById('rpm-fill')?.style.width ?? '');
  check('kwid: la barra de rpm se escala con su rango (R38)', parseFloat(rpmFill) >= 0 && parseFloat(rpmFill) <= 100, rpmFill);
  await page.screenshot({ path: `${OUT}/09-kwid-hud.png` });
  const u = await transferUi();
  check('kwid: sin indicador de tracción, selector «Tracción» ni HDC; reparto visible (R63/R69)',
    u.badge === null && !u.selector && !u.hdc && u.driveBias, JSON.stringify(u));
  await page.keyboard.press('l');
  await page.waitForTimeout(300);
  const after = await transferUi();
  check('kwid: la tecla L no tiene efecto (R17)', after.mode === 0 && after.notice === null && after.badge === null,
    `modo=${after.mode} aviso=${after.notice}`);
}
// E2-S8 T7 (R59): the Jimny's tach range and red zone come from its own data.
await switchCar('jimny');
{
  const h = await hudAids();
  const want = ((6000 - 800) / (6400 - 800)) * 100;
  check('jimny: marcador de zona roja visible al 92.9 % (R59)',
    h.car === 'jimny' && h.redline === 'visible' && Math.abs(parseFloat(h.redLeft) - want) < 0.05,
    `redline=${h.redline} left=${h.redLeft}`);
  await page.screenshot({ path: `${OUT}/09b-jimny-hud.png` });
  // E2-S8 T14 (R17/R18/R19/R45/R63/R69): transfer badge, selector, HDC and aid toggles.
  const u = await transferUi();
  check('jimny: indicador «2H» junto a la marcha y selector «Tracción» en 2H (R18/R19)',
    u.badge === '2H' && u.selector && u.selectorValue === '0' && u.mode === 0, JSON.stringify(u));
  check('jimny: interruptores HDC, ABS, TC y ESP visibles; reparto oculto (R45/R63)',
    u.hdc && u.abs && u.tcs && u.esp && !u.driveBias, JSON.stringify(u));
  const on = await page.evaluate(() => ['aidAbs', 'aidTcs', 'aidEsp', 'aidHdc'].map((k) => window.__sim.params.get(k)));
  check('jimny: ABS, TC y ESP activados por defecto; HDC desactivado (R45)', on.join(',') === '1,1,1,0', on.join(','));
  // Pause physics, not input or rendering: the exact scripted speed then survives
  // until the frame that consumes L, even under slow software rendering.
  const setPaused = async (want) => {
    await page.evaluate((on) => window.__sim.hold(on), want);
    await page.waitForFunction((paused) => window.__sim.paused() === paused, want, { timeout: transferTimeout });
  };
  const wasPaused = await page.evaluate(() => window.__sim.paused());
  await setPaused(true);
  const seedSpeed = async (kmh) => {
    await page.evaluate((v) => window.__sim.vehicle.velocity.set(0, 0, v), kmh / 3.6);
    await page.waitForFunction((want) => Math.abs(window.__sim.vehicle.velocity.length() * 3.6 - want) < 1e-6,
      kmh, { timeout: transferTimeout });
  };
  const stopped = () => page.waitForFunction(() => window.__sim.vehicle.velocity.length() < 0.2,
    undefined, { timeout: transferTimeout });
  const observeShift = async (ready) => {
    await page.waitForFunction((mode) => window.__sim.vehicle.transferMode === mode,
      ready.mode, { timeout: transferTimeout });
    // The HUD gets transfer and aid telemetry from the next physics step.
    await setPaused(false);
    return waitForTransferUi(ready);
  };
  const shiftWithL = async (ready) => {
    await page.keyboard.press('l');
    return observeShift(ready);
  };
  const rejectL = async (kmh) => {
    // Read the first freshly visible notice in the polling frame, not after a
    // fixed delay or from an earlier refusal. Assert its exact text below.
    await page.locator('#hud-notice').waitFor({ state: 'hidden', timeout: transferTimeout });
    await seedSpeed(kmh);
    const [state] = await Promise.all([waitForTransferUi({ freshNotice: true }), page.keyboard.press('l')]);
    return state;
  };
  const r15 = await rejectL(110);
  check('jimny: 2H→4H a 110 km/h rechazado con el aviso de R15',
    r15.mode === 0 && r15.badge === '2H' && r15.notice === 'Reduce a menos de 100 km/h para cambiar la tracción',
    `modo=${r15.badge} aviso=«${r15.notice}»`);
  await page.screenshot({ path: `${OUT}/09c-jimny-notice.png` });
  await seedSpeed(60);
  const to4h = await shiftWithL({ mode: 1, badge: '4H' });
  check('jimny: 2H→4H en marcha por debajo de 100 km/h (R15)', to4h.mode === 1 && to4h.badge === '4H',
    `modo=${to4h.badge}`);
  await setPaused(true);
  const r16 = await rejectL(30);
  check('jimny: 4H→4L en marcha rechazado con el aviso de R16',
    r16.mode === 1 && r16.notice === 'Detén el vehículo para engranar o soltar la reductora (4L)',
    `modo=${r16.badge} aviso=«${r16.notice}»`);
  await page.keyboard.press('r');
  await stopped();
  const low = await shiftWithL({ mode: 2, badge: '4L', selectorValue: '2', espOff: 'visible' });
  check('jimny: 4L parado; selector, indicador y «ESP OFF» lo reflejan (R16/R18/R46)',
    low.mode === 2 && low.badge === '4L' && low.selectorValue === '2' && low.espOff === 'visible', JSON.stringify(low));
  // Seed a nonzero speed so the stopped predicate proves that R really ran.
  await setPaused(true);
  await seedSpeed(30);
  await page.keyboard.press('r');
  await stopped();
  const kept = await transferUi();
  check('jimny: reiniciar (R) conserva la tracción (R19)', kept.mode === 2 && kept.badge === '4L', `modo=${kept.badge}`);
  await page.screenshot({ path: `${OUT}/09d-jimny-4l.png` });
  // Panel selector: routed through requestTransfer (back to 2H while stopped).
  await page.selectOption('#params .param[data-key="transferMode"] select', '0', { timeout: transferTimeout });
  const viaPanel = await observeShift({ mode: 0, badge: '2H', espOff: 'hidden' });
  check('jimny: el selector «Tracción» del panel cambia el modo (R17)',
    viaPanel.mode === 0 && viaPanel.badge === '2H' && viaPanel.espOff === 'hidden', JSON.stringify(viaPanel));
  await shiftWithL({ mode: 1, badge: '4H' });
  await setPaused(wasPaused);
}
// E2-S8 T12 (R57): offline spectral probe of each car's synth chain at 3000 rpm.
{
  const probe = await page.evaluate(async () => ({
    jimny: await window.__sim.audioProbe('jimny', 3000),
    kwid: await window.__sim.audioProbe('kwid', 3000),
  }));
  const jz = probe.jimny?.peakHz ?? NaN;
  const kz = probe.kwid?.peakHz ?? NaN;
  check('jimny: síntesis de 4 cilindros con fundamental a 100 ± 5 Hz a 3000 rpm (R57)', Math.abs(jz - 100) <= 5,
    `pico=${jz} Hz (orden de encendido ${probe.jimny?.fireHz} Hz)`);
  check('kwid: síntesis con fundamental a 75 ± 5 Hz a 3000 rpm (R57)', Math.abs(kz - 75) <= 5,
    `pico=${kz} Hz (orden de encendido ${probe.kwid?.fireHz} Hz)`);
}
// E2-S8 T14 (R17/R19): leaving the Jimny hides its controls; selecting it again starts in 2H.
{
  const before = await page.evaluate(() => window.__sim.vehicle.transferMode);
  await switchCar('sport');
  const sp = await transferUi();
  check('sport: sin controles del Jimny tras cambiar de coche (R63)',
    sp.badge === null && !sp.selector && !sp.hdc && sp.espOff === 'hidden', JSON.stringify(sp));
  await switchCar('jimny');
  const back = await transferUi();
  check('jimny: al volver a elegirlo arranca en 2H (R19)',
    before === 1 && back.mode === 0 && back.badge === '2H' && back.selectorValue === '0',
    `antes=${before} ahora=${back.badge}`);
}
// E2-S19: the Prado has its own files, transfer names and HUD.
{
  await switchCar('prado');
  await page.waitForFunction(() => window.__sim.carVisual.externalAttached && window.__sim.cabin(), undefined, { timeout: transferTimeout });
  const u = await transferUi();
  const options = await page.evaluate(() => [...document.querySelectorAll('#params .param[data-key="transferMode"] option')]
    .map((o) => o.textContent).join(','));
  check('prado: full-time 4x4 reads «4H», with «4H BLOQ» and «4L» in the selector (E2-S19)',
    u.car === 'prado' && u.badge === '4H' && u.mode === 0 && options === '4H,4H BLOQ,4L' && u.hdc && !u.driveBias,
    `${u.badge} [${options}]`);
  const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name));
  check('prado: its three models load when chosen (E2-S19/S20)',
    CAR_MODEL_URLS.prado.every((url) => loaded.some((name) => name.endsWith(url))));
  await page.screenshot({ path: `${OUT}/09f-prado-hud.png` });
  await switchCar('jimny');
}

await page.keyboard.press('o');
await screenIs('driving');
// --- 5e2. E2-S18/S20: driver's view of the Jimny and of the Prado ---
{
  const seat = () => page.evaluate(() => {
    const { cabin, camera, cameraRig, vehicle, carVisual } = window.__sim;
    const c = cabin();
    const { gauges, cluster } = c?.controls ?? {};
    const shell = [];
    carVisual.bodyGroup.traverse((o) => { if (['Interior', 'InteriorTrim', 'Seat', 'Glass'].includes(o.material?.name)) shell.push(o.visible); });
    return { mode: cameraRig.mode, shown: c?.visible ?? null, near: camera.near, far: camera.far, fov: camera.fov, shell,
      wheel: c?.steeringWheel.rotation.z, // engine and road speed as the car shows them, both growing
      dials: gauges ? [-gauges.tach.rotation.z, -gauges.speedo.rotation.z] : cluster && [-cluster.pointer.rotation.z, cluster.shown.speed],
      gear: !cluster || (cluster.shown.gear === vehicle.telemetry.gear && cluster.shown.mode === vehicle.transferMode),
      steer: vehicle.cornerStates[0].steer, option: document.querySelector('#settings [data-value="hood"] b').textContent };
  });
  const reach = (test, arg) => page.waitForFunction(test, arg, { timeout: 20000 }).then(() => true, () => false);
  /** Presses C until the chase camera is back, one mode at a time. */
  const chase = async () => {
    for (;;) {
      const mode = await page.evaluate(() => window.__sim.cameraRig.mode);
      if (mode === 'chase') return;
      await page.keyboard.press('c');
      await reach((was) => window.__sim.cameraRig.mode !== was, mode);
    }
  };
  /** E2-S20: the mouse turns the driver's head, zooms, and a double click looks ahead again. */
  const lookAround = async (car) => {
    const view = () => page.evaluate(() => {
      const { cameraRig: { mode, head }, camera } = window.__sim;
      return { mode, yaw: +head.yaw.toFixed(3), pitch: +head.pitch.toFixed(3), fov: +camera.fov.toFixed(1),
        hint: !document.getElementById('key-help-look').hidden };
    });
    const { width, height } = page.viewportSize();
    await page.mouse.move(width * 0.6, height * 0.3);
    await page.mouse.down();
    await page.mouse.move(width * 0.6 - 300, height * 0.3 + 60, { steps: 6 });
    const turned = await reach(() => window.__sim.cameraRig.head.yaw > 0.9);
    // The neck trails the body for a moment after a bend; then the horizon lies level with the car.
    await page.evaluate(() => { window.__levelFrames = 0; });
    const level = await reach(() => {
      const { camera, carVisual } = window.__sim;
      const across = camera.position.clone().set(1, 0, 0).applyQuaternion(camera.quaternion);
      const up = camera.position.clone().set(0, 1, 0).applyQuaternion(carVisual.group.quaternion);
      window.__levelFrames = Math.abs(across.dot(up)) < 0.003 ? window.__levelFrames + 1 : 0;
      return window.__levelFrames > 20;
    });
    await page.mouse.up();
    await page.mouse.wheel(0, -400);
    await reach(() => window.__sim.camera.fov < 50);
    const aside = await view();
    await page.screenshot({ path: `${OUT}/09g-${car}-look.png` });
    await page.mouse.dblclick(width * 0.6, height * 0.3);
    const back = await reach(() => Math.abs(window.__sim.cameraRig.head.yaw) < 0.01 && window.__sim.camera.fov > 59.9);
    const ahead = await view();
    check(`${car}: dragging turns the driver's head, level with the car and without leaving the seat; double click looks ahead (E2-S20)`,
      turned && back && aside.mode === 'hood' && ahead.mode === 'hood' && aside.pitch < -0.1 && aside.fov < 50 && aside.hint && level,
      JSON.stringify({ level, aside, ahead }));
  };
  /** E2-S21: what the mirrors have done over `frames` frames, and the picture of the one on the driver's door in 16 by 16 greys. */
  const mirrors = (frames = 30) => page.evaluate(async (frames) => {
    const { mirrors } = window.__sim.cabin(), own = Object.getPrototypeOf(mirrors).draw, from = mirrors.pictures;
    mirrors.draw = function (renderer, ...rest) { window.__renderer = renderer; own.call(this, renderer, ...rest); };
    await new Promise((done) => { const next = () => (frames-- > 0 ? requestAnimationFrame(next) : done()); next(); });
    const renderer = window.__renderer, { target, drawn } = mirrors.mirrors.find((m) => m.glass.name === 'MirrorLeft'), { width, height } = target;
    const data = new Uint8Array(width * height * 4), greys = new Array(256).fill(0);
    if (drawn) renderer.readRenderTargetPixels(target, 0, 0, width, height, data);
    for (let i = 0; i < width * height; i++) greys[Math.floor((i % width) * 16 / width) + 16 * Math.floor(Math.floor(i / width) * 16 / height)] += data[i * 4 + 1] * 256 / (width * height);
    return { pictures: mirrors.pictures - from, draws: mirrors.draws, live: mirrors.mirrors.filter((m) => m.glass.material === m.live).length, textures: renderer?.info.memory.textures, greys };
  }, frames);
  const apart = (a, b) => a.greys.reduce((sum, v, i) => sum + Math.abs(v - b.greys[i]), 0) / 256;
  for (const car of ['jimny', 'prado']) {
    if (car !== 'jimny') await switchCar(car);
    await reach(() => window.__sim.cabin() !== null);
    await chase();
    await renderedFrame(page);
    const outside = await seat();
    await page.keyboard.press('c');
    const entered = await reach(() => window.__sim.cabin()?.visible);
    const inside = await seat();
    check(`${car}: C enters the driver's view, with the cabin in place of the plain boxes (E2-S18 R1/R2, E2-S20)`,
      entered && inside.mode === 'hood' && inside.option === 'Conductor' && inside.near < outside.near && inside.far === outside.far
      && outside.shown === false && outside.shell.length >= 3 && outside.shell.every(Boolean) && !inside.shell.some(Boolean), JSON.stringify(inside));
    const parked = await mirrors();
    await page.keyboard.down('d');
    await page.keyboard.down('w');
    const moving = await reach(() => window.__sim.cabin().steeringWheel.rotation.z > 0.5 && window.__sim.vehicle.telemetry.speedKph > 12);
    await renderedFrame(page);
    const driven = await seat();
    await page.screenshot({ path: `${OUT}/09e-${car}-driver.png` });
    await page.keyboard.up('w');
    await page.keyboard.up('d');
    check(`${car}: steering wheel and instruments follow the car (E2-S18 R4, E2-S20 R9)`,
      moving && driven.steer < 0 && driven.gear && driven.dials.every((v, i) => v > inside.dials[i] + 0.05), JSON.stringify(driven));
    const turned = await mirrors();
    await page.evaluate(() => window.__sim.settings.set('graphics', 'low'));
    const low = await mirrors();
    await page.evaluate(() => window.__sim.settings.set('graphics', 'high'));
    const again = await mirrors();
    await lookAround(car);
    await page.keyboard.press('c');
    await reach(() => !window.__sim.cabin().visible);
    const left = await seat(), away = await mirrors();
    const tell = ({ greys, ...rest }) => ({ ...rest, grey: Math.round(greys.reduce((a, b) => a + b) / 256) });
    check(`${car}: the mirrors show what is behind, one picture a frame; none at the low level or outside the seat (E2-S21)`,
      [parked, turned, again].every((m) => m.pictures > 20 && m.pictures <= 31 && m.draws > 5 && m.live >= 2) && apart(parked, turned) > 4
      && [low, away].every((m) => m.pictures === 0 && m.live === 0) && away.textures < again.textures,
      JSON.stringify({ apart: +apart(parked, turned).toFixed(1), parked: tell(parked), turned: tell(turned), low: tell(low), again: tell(again), away: tell(away) }));
    check(`${car}: leaving the seat restores the camera planes and the shell (E2-S18 R6)`,
      left.near === outside.near && left.far === outside.far && left.fov === outside.fov && left.shell.every(Boolean), JSON.stringify(left));
  }
  await switchCar('sport');
  const other = await seat();
  check('sport: no cabin, and the view on board is still «Capó» (E2-S18 R1/R6)', other.shown === null && other.option === 'Capó', JSON.stringify(other));
  await switchCar('jimny');
  await chase();
}
// E2-S12 T4: exercise the menu, closed/open map, delegates, reset and re-entry.
{
  const menuForWorld = async () => {
    if (!await page.locator('#menu').isVisible()) await page.keyboard.press('m');
    await page.locator('#menu').waitFor({ state: 'visible' });
  };
  const select = async (id) => {
    await menuForWorld();
    await page.locator(`#menu [data-track="${id}"]`).click();
    await page.waitForFunction((expected) => window.__sim.trackId() === expected, id);
    await page.locator('#btn-drive').click();
  };
  const snap = () => page.evaluate(() => {
    const sim = window.__sim;
    const p = sim.vehicle.position;
    return {
      ...sim.world(), track: sim.trackId(), far: sim.camera.far, mode4wd: sim.vehicle.transferMode,
      x: p.x, z: p.z, cameraDistance: sim.camera.position.distanceTo(p), openMap: sim.minimap.openRoute,
      clock: document.getElementById('lap-time').textContent,
      lapHidden: document.getElementById('lap-hud').hidden, hudHidden: document.getElementById('trial-hud').hidden,
      warnHidden: document.getElementById('race-warn').hidden, rough: sim.params.get('roughness'),
    };
  });
  await menuForWorld();
  const oldMenuEntry = await page.locator('#menu [data-track="stadium"]').count();
  const card = await page.locator('#menu [data-track="cocora"]').innerText();
  check('Cocora: reemplaza al Estadio y se anuncia como prueba de habilidad',
    !!trailEntry && !oracleIds.includes('stadium') && oldMenuEntry === 0 && card.includes('Prueba 4x4')
    && card.includes('Trocha del Cocora'), card.replaceAll('\n', ' · '));
  await select('monaco');
  const smallBefore = await snap();
  await menuForWorld();
  const nextRoughness = await page.evaluate(() => {
    const store = window.__sim.params;
    const value = store.get('roughness') === 1.35 ? 0.85 : 1.35;
    store.set('roughness', value);
    // In one browser task: the pending timer cannot execute before selection.
    document.querySelector('#menu [data-track="cocora"]').click();
    return value;
  });
  await page.waitForFunction(() => window.__sim.trackId() === 'cocora');
  await page.locator('#btn-drive').click();
  await page.waitForFunction((old) => window.__sim.world().smallMesh !== old, smallBefore.smallMesh);
  const entered = await snap();
  const initialCalls = await renderedFrame(page);
  check('Cocora desktop: fog and full quality active with the Jimny', await page.evaluate(() => window.__sim.carVisual.carId) === 'jimny'
    && entered.trailScenery?.blades > 20000 && !entered.trailScenery.reduced && entered.trailScenery.instances > 600
    && entered.shadows && entered.contours && entered.dpr === smallBefore.dpr && entered.fog !== smallBefore.fog && entered.fogColor !== smallBefore.fogColor,
    `instances=${entered.trailScenery?.instances}; blades=${entered.trailScenery?.blades}; shadows=${entered.shadows}; DPR=${entered.dpr}`);
  check('Cocora: selección atómica; el refresco diferido no muestra terreno ajeno',
    entered.mode === 'cocora' && entered.visible.join() === 'cocora' && entered.trailSampler && entered.bound === 110
    && entered.far === 6000 && entered.smallMesh !== smallBefore.smallMesh && entered.rough === nextRoughness
    && Math.abs(entered.x) < 0.08 && Math.abs(entered.z + 92) < 0.08 && entered.cameraDistance < 32,
    `mundos=${entered.visible} · límite=${entered.bound} · cámara=${entered.far} m · inicio=(${entered.x.toFixed(2)}, ${entered.z.toFixed(2)})`);
  const shift = async (mode) => {
    await page.waitForFunction(() => window.__sim.vehicle.velocity.length() < 0.12);
    await page.keyboard.press('l');
    await page.waitForFunction((expected) => window.__sim.vehicle.transferMode === expected, mode);
  };
  await page.keyboard.down('Space');
  try {
    await shift(1);
    await shift(2);
  } finally { await page.keyboard.up('Space'); }
  await page.keyboard.down('w');
  try {
    await page.waitForFunction((z) => window.__sim.vehicle.position.z > z + 6, entered.z, { timeout: 120000 });
  } finally { await page.keyboard.up('w'); }
  const driven = await snap();
  const gatePaint = await page.evaluate(() => {
    const canvas = document.getElementById('minimap');
    const rgb = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < rgb.length; i += 4) if (rgb[i] === 255 && rgb[i + 1] === 196 && rgb[i + 2] === 77 && rgb[i + 3] === 255) return true;
    return false;
  });
  check('Cocora: avanza con W en 4L, minimapa abierto con puerta, HUD sin cronómetro',
    driven.z - entered.z > 6 && driven.mode4wd === 2 && driven.openMap && gatePaint && !driven.hudHidden
    && driven.lapHidden && driven.warnHidden && driven.clock === entered.clock && driven.trial.resets === 0,
    `${(driven.z - entered.z).toFixed(2)} m · mapa abierto=${driven.openMap} · puerta=${gatePaint} · cronómetro oculto=${driven.lapHidden}`);
  const hudOverlap = await page.evaluate(() => {
    const hud = document.getElementById('trial-hud').getBoundingClientRect();
    return ['trial-score', 'hud', 'hud-pause', 'minimap'].filter((id) => {
      const r = document.getElementById(id).getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.left < hud.right && r.right > hud.left && r.top < hud.bottom && r.bottom > hud.top;
    });
  });
  const trailClashes = await clashesAtSizes();
  const steps = await page.locator('.trial-steps i').evaluateAll((els) => els.map((el) => el.className || '-').join(''));
  check('Cocora: el HUD de la prueba no queda cubierto en escritorio', hudOverlap.length === 0 && trailClashes.length === 0
    && steps === 'now------', `solapes=${hudOverlap.length} ${trailClashes.join(' | ')} · ${steps}`);
  await mkdir(COCORA_SHOTS, { recursive: true });
  const desktopShot = join(COCORA_SHOTS, 'cocora-desktop.png');
  await page.screenshot({ path: desktopShot });
  console.log(`  Captura Cocora: ${desktopShot}`);

  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__sim.world().trial?.resets === 1);
  await page.keyboard.press('Escape');
  await page.locator('#pause [data-do="restart"]').click();
  await page.waitForFunction(() => window.__sim.world().trial?.resets === 2);
  const reset = await snap();
  check('Cocora: R y el menú de pausa reinician una vez cada uno, conservando 4L',
    reset.mode4wd === 2 && reset.trial.resets === 2 && reset.trial.points === 0 && Math.abs(reset.z + 92) < 0.08,
    `reinicios=${reset.trial.resets} · z=${reset.z.toFixed(2)}`);
  await switchCar('sport');
  const sport = await snap();
  await switchCar('jimny');
  const jimny = await snap();
  check('Cocora: al cambiar de coche vuelve al inicio con prueba nueva y tracción 2H',
    [sport, jimny].every((s) => s.trial.resets === 0 && Math.abs(s.z + 92) < 0.08 && s.mode4wd === 0));
  // Fault injection verifies both runtime respawn hooks. It is not a trial replay.
  await page.evaluate(() => { window.__sim.vehicle.position.y = -300; });
  await page.waitForFunction(() => window.__sim.world().trial?.resets === 1);
  await page.evaluate(() => { window.__sim.vehicle.velocity.x = NaN; });
  await page.waitForFunction(() => window.__sim.world().trial?.resets === 2);
  check('Cocora: caída y estado no finito cuentan un reinicio cada uno',
    (await snap()).trial.resets === 2);

  let repeated = true, qualityRestored = true;
  const revisitCalls = [];
  let trailGroup = entered.trailGroup;
  for (let i = 0; i < 2; i++) {
    await select('nurburgring');
    const ring = await snap();
    await select('monaco');
    const small = await snap();
    repeated &&= ring.visible.join() === 'ring' && ring.far === 6000 && ring.bound === 3900 && ring.fog === 0.0006
      && small.visible.join() === 'small' && small.far === 1200 && small.bound === 148 && small.fog === 0.0015
      && [ring, small].every((s) => !s.trial && !s.trailSampler && !s.openMap && !s.lapHidden && s.hudHidden && s.shadows)
      && ring.trailQueries === small.trailQueries;
    await select('cocora');
    const visit = await snap();
    repeated &&= visit.visible.join() === 'cocora' && visit.trailGroup === trailGroup && visit.trailMeshes === entered.trailMeshes
      && visit.trial.resets === 0 && visit.openMap && visit.lapHidden;
    trailGroup = visit.trailGroup;
    qualityRestored &&= [ring, small].every((s) => s.dpr === smallBefore.dpr && s.shadows === smallBefore.shadows
      && s.fogColor === smallBefore.fogColor)
      && JSON.stringify(visit.trailScenery) === JSON.stringify(entered.trailScenery);
    revisitCalls.push(await renderedFrame(page));
  }
  // E4-S1 R16–R18: the level changes mid-trial; the run, terrain and obstacles stay.
  {
    const before = await snap();
    await page.evaluate(() => window.__sim.settings.set('graphics', 'low'));
    const lowCalls = await renderedFrame(page);
    const low = await snap();
    await page.evaluate(() => window.__sim.settings.set('graphics', 'high'));
    await renderedFrame(page);
    const high = await snap();
    check('Cocora desktop: Baja and back to Alta mid-trial keep the run and rebuild the scenery (R16/R17/R18)',
      low.trailScenery.reduced && low.trailScenery.blades < before.trailScenery.blades / 4 && !low.shadows && low.trailGroup === before.trailGroup
      && JSON.stringify(low.trial) === JSON.stringify(before.trial) && low.trailSampler && lowCalls <= 100
      && JSON.stringify(high.trailScenery) === JSON.stringify(before.trailScenery) && high.trailMeshes === before.trailMeshes && high.shadows,
      `instances ${before.trailScenery.instances} → ${low.trailScenery.instances}; draws=${lowCalls}`);
  }
  const views = await reviewCocora(page, check, COCORA_SHOTS);
  const desktopCounts = [initialCalls, driven.drawCalls, ...revisitCalls, ...views];
  check('Cocora desktop: Jimny draw calls including shadows stay within 180 on first and repeat visits',
    desktopCounts.every((calls) => calls > 0 && calls <= 180),
    `first/drive=${initialCalls}/${driven.drawCalls}; revisits=${revisitCalls.join('/')}; staged views=${views.join('/')}; max=${Math.max(...desktopCounts)}/180`);
  check('Cocora desktop: normal fog, shadows and DPR restored on ring and small worlds', qualityRestored);
  const saturated = await reviewCocoraEffects(page, check, COCORA_SHOTS, false);
  await select('monaco');
  const off = await snap();
  await renderedFrame(page);
  const stillOff = await snap();
  await select('cocora');
  const revisit = await snap();
  check('Cocora desktop: world exit clears marks and detaches mud; the retained world does not tick effects',
    emptyEffects(off) && off.trailEffects.waterPhase === stillOff.trailEffects.waterPhase
    && off.trailEffects.frames === stillOff.trailEffects.frames && emptyEffects(revisit, true) && reusedEffects(saturated, revisit));
  await select('monaco');
  check('Cocora: pequeño → trocha → anillo → pequeño, dos ciclos sin fugas', repeated,
    `mismo grupo=${trailGroup === entered.trailGroup} · ${entered.trailMeshes} nodos reutilizados`);
}

// --- 6. sin errores de consola ni de página ---
const errors = findings.filter((f) => f.level === 'error');
check('sin errores de consola ni de página', errors.length === 0,
  errors.length ? errors.map((e) => e.text).join(' | ') : 'limpio');

// --- 7. si algo falla en ejecución debe verse el aviso ---
await page.evaluate(() => {
  setTimeout(() => {
    throw new Error('Fallo simulado para validar el aviso de error');
  }, 0);
});
await page.waitForTimeout(700);
const errState = await page.evaluate(() => ({
  visible: document.getElementById('loader-error')?.hidden === false,
  msg: document.getElementById('loader-error-msg')?.textContent ?? '',
  details: document.getElementById('loader-error-stack')?.textContent?.length ?? 0,
}));
check('el aviso de error aparece ante un fallo', errState.visible, errState.msg);
check('el aviso incluye detalles técnicos', errState.details > 20, `${errState.details} caracteres`);
await page.screenshot({ path: `${OUT}/08-error.png` });

console.log(`\nTelemetría final: ${telemetry.speed} km/h · marcha ${telemetry.gear} · ${telemetry.rpm} rpm`);
console.log(`Capturas guardadas en ${OUT}/`);
console.log(failures === 0 ? '✅ LANZAMIENTO VALIDADO' : `❌ ${failures} COMPROBACIÓN(ES) FALLAN`);

await browser.close();
await server?.close();
process.exitCode = failures === 0 ? 0 : 1;
