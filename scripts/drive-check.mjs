/**
 * Paseo del Cocora (E2-S15 T5) in a real browser: select, load, drive, chapter
 * jump, reset, HUD texts, both graphics levels, leaving and returning.
 *
 *   CHECK_GPU=1 LAUNCH_URL=http://127.0.0.1:5173 node scripts/drive-check.mjs
 */
import { GL_ARGS } from './check-gl.mjs';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const URL = process.env.LAUNCH_URL ?? 'http://127.0.0.1:5173';
const OUT = '.launch';
const SLOW = { timeout: 60000 };

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ` — ${detail}` : ''}`);
}

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ args: GL_ARGS });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
const watch = (target) => {
  target.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  target.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
};
watch(page);
// Live GL objects, counted at the driver calls.
await page.addInitScript(() => {
  const live = window.__liveGl = { Buffer: 0, Texture: 0, VertexArray: 0, Framebuffer: 0 };
  const gl = WebGL2RenderingContext.prototype;
  for (const kind of Object.keys(live)) {
    const make = gl[`create${kind}`], drop = gl[`delete${kind}`];
    gl[`create${kind}`] = function () { live[kind]++; return make.call(this); };
    gl[`delete${kind}`] = function (object) { if (object) live[kind]--; return drop.call(this, object); };
  }
});
/** Files of the lazy chunk (dev server or build), to prove it is not fetched at boot. */
const driveFiles = [];
page.on('request', (r) => {
  if (/driveRun|world\/drive\/(land|route)/.test(r.url())) driveFiles.push(r.url());
});

const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
const booted = () => page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done'), null, SLOW);
const sim = (fn, arg) => page.evaluate(fn, arg);
const ready = () => page.waitForFunction(() => window.__sim.drive()?.busy === false
  && document.getElementById('track-loading').hidden, null, SLOW);
const text = (selector) => page.locator(selector).innerText();
const car = () => sim(() => {
  const { vehicle } = window.__sim, q = vehicle.quaternion;
  return {
    x: vehicle.position.x, y: vehicle.position.y, z: vehicle.position.z, speed: vehicle.velocity.length(),
    up: 1 - 2 * (q.x * q.x + q.z * q.z),
  };
});
const drive = () => sim(() => window.__sim.drive());
/** Drives forwards for a while with the throttle held. */
async function roll(ms) {
  await page.keyboard.down('w');
  await page.waitForTimeout(ms);
  await page.keyboard.up('w');
}

console.log(`\n▶ Paseo del Cocora en ${URL}`);
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await booted();
check('el arranque no descarga el mundo del Paseo', driveFiles.length === 0, driveFiles.join(' '));
const card = await text('#menu [data-track="paseo"]');
check('la pantalla de inicio ofrece el Paseo', card.includes('Paseo del Cocora') && card.includes('28 km') && card.includes('Paseo,'), card.replaceAll('\n', ' · '));
await page.locator('#menu [data-track="cocora"]').click();
check('la Trocha sigue ofreciéndose', await sim(() => window.__sim.trackId()) === 'cocora');

// Cancel: choosing another track before the world arrives keeps that track.
let release;
const held = new Promise((resolve) => { release = resolve; });
await page.route(/driveRun/, async (route) => { await held; await route.continue(); });
await page.locator('#menu [data-track="paseo"]').click();
await page.waitForSelector('#track-loading:not([hidden])');
check('se ve que el Paseo está cargando', (await text('#track-loading')).includes('Cargando el Paseo del Cocora')
  && await page.locator('#btn-drive').isDisabled());
await page.waitForTimeout(400);
await shot('60-paseo-loading');
await page.locator('#menu [data-track="monaco"]').click();
release();
await page.waitForTimeout(2000);
check('cambiar de pista cancela la carga', await sim(() => window.__sim.trackId() === 'monaco' && window.__sim.drive() === null
  && window.__sim.world().mode === 'small' && document.getElementById('track-loading').hidden));
await page.unroute(/driveRun/);

const select = async () => {
  if (!await page.locator('#menu').isVisible()) await page.keyboard.press('m');
  await page.locator('#menu [data-car="jimny"]').click();
  await page.locator('#menu [data-track="paseo"]').click();
  await ready();
};
await select();
const world = await sim(() => window.__sim.world());
check('mundo del Paseo activo y solo él', world.mode === 'paseo' && world.visible.join() === 'paseo' && world.trailSampler === false,
  `${world.mode} · ${world.visible}`);
let at = await drive();
let pose = await car();
check('el coche espera en la salida, en reposo y derecho', at.s < 40 && pose.speed < 0.3 && pose.up > 0.95, JSON.stringify({ at, pose }));
check('sin capítulo alcanzado no se ofrece continuar', await page.locator('#btn-continue').isHidden()
  && (await text('#btn-drive')) === 'Conducir');
await page.waitForTimeout(600);
await shot('61-paseo-start-screen');

await page.locator('#btn-drive').click();
await roll(1500);
await page.waitForSelector('#drive-card.show');
const chapterCard = await text('#drive-card');
check('tarjeta del capítulo al arrancar', chapterCard.includes('Capítulo 1 de 8') && chapterCard.includes('Potrero de las palmas'),
  chapterCard.replaceAll('\n', ' · '));
await page.waitForTimeout(900);
await shot('62-paseo-chapter-card');
await roll(3500);
at = await drive();
const line = await text('#drive-line');
check('línea de avance con km recorridos y por delante', /km recorridos/.test(line) && /km por delante/.test(line), line.replaceAll('\n', ' · '));
check('el coche avanza por el camino', at.driven > 20 && Math.abs(at.driven + at.left - 28056) < 1, JSON.stringify(at));
check('sin marcador ni crono', await page.locator('#lap-hud').isHidden() && await page.locator('#trial-hud').isHidden()
  && await page.locator('#trial-score').isHidden());
check('el mapa sigue al coche', await sim(() => window.__sim.minimap.following));
await shot('63-paseo-driving');

// Reset: back on the trail behind, at rest and level, without countdown.
const before = await drive();
/** Presses R and waits for the car to have been moved back. */
const reset = async () => {
  const from = (await drive()).s;
  await page.keyboard.press('r');
  await page.waitForFunction((s) => window.__sim.drive().s < s - 4, from, SLOW);
  await ready();
  await page.waitForTimeout(400);
};
await reset();
pose = await car();
at = await drive();
check('R devuelve al camino, unos metros atrás, en reposo', at.s < before.s - 4 && at.s > before.s - 90 && pose.speed < 0.5 && pose.up > 0.95
  && await page.locator('#countdown').isHidden(), `${before.s.toFixed(0)} → ${at.s.toFixed(0)} m, ${pose.speed.toFixed(2)} m/s, up ${pose.up.toFixed(3)}`);
const first = at.s;
await reset();
at = await drive();
check('repetir R retrocede más', at.s < first - 5, `${first.toFixed(0)} → ${at.s.toFixed(0)} m`);
check('lo recorrido se conserva', Math.abs(at.driven - before.driven) < 8, `${before.driven.toFixed(0)} → ${at.driven.toFixed(0)} m`);

// A fall recovers on its own.
await sim(() => { window.__sim.vehicle.position.y -= 200; });
await page.waitForTimeout(300);
await ready();
const fell = await car();
check('caerse recupera al coche', Math.abs(fell.y - pose.y) < 20 && fell.up > 0.95, `y=${fell.y.toFixed(1)}`);

// Cruise mode: taps choose a speed, the car keeps it, and it ends as expected.
const cruise = () => sim(() => ({ on: window.__sim.cruise.active, target: window.__sim.cruise.target, kph: window.__sim.vehicle.telemetry.speedKph,
  shown: document.getElementById('cruise').hidden ? '' : document.getElementById('cruise').innerText.replace(/\s+/g, ' ') }));
/** A tap that lasts at least two frames, however busy the machine is: the game reads the keys once per frame. */
const frames = () => sim(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done(0))); }));
const tap = async (key) => {
  await page.keyboard.down(key);
  await frames();
  await page.keyboard.up(key);
  await frames();
};
await tap('e');
let kept = await cruise();
check('E enciende el crucero y se ve', kept.on && kept.target === 0 && kept.shown === 'Crucero 0', JSON.stringify(kept));
for (let i = 0; i < 6; i++) await tap('w');
await page.waitForTimeout(4500);
kept = await cruise();
check('toques de W fijan la velocidad y se mantiene sola', kept.target === 8 && Math.abs(kept.kph - 8) < 1.5 && kept.shown === 'Crucero 8', JSON.stringify(kept));
await shot('63b-paseo-cruise');
await tap('s');
await tap('s');
await page.waitForTimeout(1500);
kept = await cruise();
check('toques de S la bajan', kept.target === 6 && Math.abs(kept.kph - 6) < 1.5, JSON.stringify(kept));
await page.keyboard.press('Escape');
await page.locator('#pause').waitFor({ state: 'visible' });
await tap('e');
await page.keyboard.press('Escape');
await frames();
check('la pausa no lo cambia', (await cruise()).on);
await tap(' ');
kept = await cruise();
check('el freno de mano lo apaga', !kept.on && kept.shown === '', JSON.stringify(kept));
await tap('e');
await reset();
check('volver al camino lo apaga', !(await cruise()).on);

// Chapter list from the pause menu, with the keyboard.
await page.keyboard.press('Escape');
await page.locator('#pause').waitFor({ state: 'visible' });
const pause = await text('#pause');
check('la pausa ofrece empezar desde un capítulo', pause.includes('Empezar desde') && pause.includes('Volver al camino'));
await shot('64-paseo-pause');
await page.locator('#pause [data-do="chapters"]').click();
const list = await page.locator('#chapters li').allInnerTexts();
check('ocho capítulos con km y altura', list.length === 8 && list.every((t) => /km \d/.test(t) && /m s\. n\. m\./.test(t)),
  list.map((t) => t.replaceAll('\n', ' ')).join(' | '));
await shot('65-paseo-chapters');
for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight']) await page.keyboard.press(key);
await page.keyboard.press('Enter');
await ready();
at = await drive();
pose = await car();
check('saltar a un capítulo coloca el coche en él', at.chapter === 'Páramo de frailejones' && at.s > 16548 && at.s < 16660 && pose.up > 0.95
  && await sim(() => window.__sim.screen()) === 'driving', `${at.chapter} · ${at.s.toFixed(0)} m`);
check('el capítulo queda recordado', await sim(() => window.__sim.settings.get('chapter')) === 5);
await roll(1500);
await page.waitForSelector('#drive-card.show');
await page.waitForTimeout(900);
await shot('66-paseo-jumped');

// Both graphics levels keep the run.
const high = await sim(() => ({ ...window.__sim.world() }));
await sim(() => window.__sim.settings.set('graphics', 'low'));
await page.waitForTimeout(800);
const low = await sim(() => ({ ...window.__sim.world() }));
check('nivel Baja sin sombras y con menos resolución', high.shadows && !low.shadows && low.dpr <= 1 && (await drive()).s > 16548);
await shot('67-paseo-low');
await sim(() => window.__sim.settings.set('graphics', 'high'));

// A long drive: the world streams past, and holds no more at the end than after the first time.
const devtools = await page.context().newCDPSession(page);
const heap = async () => {
  await devtools.send('HeapProfiler.collectGarbage');
  return (await devtools.send('Runtime.getHeapUsage')).usedSize / 1e6;
};
const toChapter = async (n) => {
  await page.keyboard.press('Escape');
  await page.locator('#pause [data-do="chapters"]').click();
  await page.locator(`#chapters [data-chapter="${n}"]`).click();
  await ready();
};
/** Carries the car along the trail at 144 km/h, and notes the most and least of what is there on the way. */
const carry = (metres) => sim((metres) => new Promise((done) => {
  const { vehicle, drive, drivePoint, world } = window.__sim, from = drive().s, start = performance.now(), seen = { draws: 0, solids: [Infinity, 0], late: 0 };
  let last = start;
  const frame = (now) => {
    const s = from + (now - start) * 0.04, p = drivePoint(s);
    if (now - last > 100) seen.late++;
    last = now;
    vehicle.position.set(p.x, p.y + 0.75, p.z);
    vehicle.velocity.set(Math.sin(p.yaw) * 40, 0, Math.cos(p.yaw) * 40);
    vehicle.omega.set(0, 0, 0);
    vehicle.quaternion.set(0, Math.sin(p.yaw / 2), 0, Math.cos(p.yaw / 2));
    const { solids } = drive();
    seen.draws = Math.max(seen.draws, world().drawCalls);
    seen.solids = [Math.min(seen.solids[0], solids), Math.max(seen.solids[1], solids)];
    if (s < from + metres) requestAnimationFrame(frame);
    else done(seen);
  };
  requestAnimationFrame(frame);
}), metres);
const laps = [];
for (let lap = 0; lap < 2; lap++) {
  const seen = [];
  for (const chapter of [0, 3, 5]) {
    await toChapter(chapter);
    seen.push(await carry(320));
  }
  await toChapter(0);
  await page.waitForTimeout(1500);
  laps.push({ seen, heap: await heap(), solids: (await drive()).solids, live: await sim(() => Object.values(window.__liveGl).join('/')) });
}
const ways = laps.flatMap(({ seen }) => seen);
// 220 and not 180: a plant that keeps its shape at every distance needs a draw for each band.
check('de camino no pasa de 220 dibujos por fotograma', ways.every(({ draws }) => draws > 40 && draws <= 220), ways.map(({ draws }) => draws).join(' '));
// The moor is the densest: some 8800 frailejones and stones around the car.
check('siempre hay sólidos alrededor, y no se amontonan', ways.every(({ solids: [least, most] }) => least > 0 && most < 11000), ways.map(({ solids }) => solids.join('–')).join(' '));
check('volver al mismo sitio encuentra lo mismo', laps[0].solids === laps[1].solids, laps.map(({ solids }) => solids).join(' → '));
check('un camino largo no acumula memoria', laps[1].heap - laps[0].heap < 6 && laps[1].live === laps[0].live,
  laps.map(({ heap, live }) => `${heap.toFixed(1)} MB ${live}`).join(' → '));
check('ningún parón de más de 100 ms por el camino', ways.every(({ late }) => late === 0), ways.map(({ late }) => late).join(' '));

// Remembered chapter after a reload: the start screen offers to carry on.
await toChapter(5);
await page.reload({ waitUntil: 'domcontentloaded' });
await booted();
await ready();
const carryOn = await text('#btn-continue');
check('la pantalla de inicio ofrece continuar', carryOn === 'Continuar en Páramo de frailejones'
  && (await text('#btn-drive')) === 'Conducir desde el inicio', carryOn);
await page.waitForTimeout(600);
await shot('68-paseo-continue');
await page.locator('#btn-continue').click();
await ready();
check('continuar empieza en el capítulo', (await drive()).chapter === 'Páramo de frailejones');
await page.keyboard.press('m');
await page.locator('#btn-drive').click();
await ready();
check('desde el inicio vuelve al kilómetro cero sin olvidar', (await drive()).s < 40
  && await sim(() => window.__sim.settings.get('chapter')) === 5);

// Other tracks as before, and coming back does not pile up GPU resources.
const leave = async (id) => {
  if (!await page.locator('#menu').isVisible()) await page.keyboard.press('m');
  await page.locator(`#menu [data-track="${id}"]`).click();
  await page.waitForFunction((want) => window.__sim.trackId() === want, id);
};
const counts = [];
for (let visit = 0; visit < 4; visit++) {
  await select();
  await page.locator('#btn-drive').click();
  await page.waitForTimeout(1500);
  await leave('monaco');
  await page.waitForTimeout(700);
  // Counted outside: how much of the streamed world was drawn inside depends on timing.
  counts.push(await sim(() => Object.values(window.__liveGl).join('/')));
}
check('salir y volver no acumula objetos en la GPU', counts.every((c) => c === counts[0]), counts.join(' → '));
const road = await sim(() => ({ ...window.__sim.world(), drive: window.__sim.drive(), far: window.__sim.camera.far,
  body: document.body.className, lap: document.getElementById('lap-hud').hidden, map: window.__sim.minimap.following }));
check('el circuito de asfalto vuelve como antes', road.mode === 'small' && road.visible.join() === 'small' && road.drive === null
  && road.far === 1200 && !road.body.includes('paseo') && !road.lap && !road.map, JSON.stringify(road.visible));
await leave('cocora');
await page.locator('#btn-drive').click();
check('la Trocha funciona como antes', await sim(() => window.__sim.world().mode === 'cocora' && window.__sim.world().trial !== null)
  && await page.locator('#trial-hud').isVisible() && await page.locator('#drive-line').isHidden());
check('consola limpia', errors.length === 0, errors.join(' | ').slice(0, 600));

// A world that cannot be fetched: said clearly, and the game goes on.
const broken = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await broken.route(/driveRun/, (route) => route.abort());
await broken.goto(URL, { waitUntil: 'domcontentloaded' });
await broken.waitForFunction(() => document.getElementById('loading')?.classList.contains('done'), null, SLOW);
await broken.locator('#menu [data-track="paseo"]').click();
await broken.waitForSelector('#track-loading.failed');
await broken.waitForTimeout(800);
await broken.screenshot({ path: `${OUT}/69-paseo-failed.png` });
check('el fallo de carga se explica y deja otra pista', (await broken.locator('#track-loading').innerText()).includes('No se ha podido cargar')
  && await broken.evaluate(() => window.__sim.trackId() === 'monaco' && !document.querySelector('#btn-drive').disabled));
await broken.locator('#track-loading button').click();
check('el aviso se cierra', await broken.locator('#track-loading').isHidden());

console.log(failures === 0 ? '✅ PASEO VALIDADO' : `❌ ${failures} COMPROBACIÓN(ES) FALLAN`);
await browser.close();
process.exit(failures === 0 ? 0 : 1);
