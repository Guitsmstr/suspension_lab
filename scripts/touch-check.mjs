/** Sonda rápida de controles táctiles: escritorio oculto, móvil visible y conduce. */
import { chromium } from 'playwright';

const URL = process.env.LAUNCH_URL ?? 'http://127.0.0.1:5173';
let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ` — ${detail}` : ''}`);
}

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

// --- 1. Escritorio: sin controles táctiles ni errores ---
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  try {
    await page.waitForFunction(
      () => document.getElementById('loading')?.classList.contains('done') === true,
      { timeout: 25000 },
    );
  } catch { /* el check lo dirá */ }
  const st = await page.evaluate(() => ({
    done: document.getElementById('loading')?.classList.contains('done'),
    tc: document.getElementById('touch-controls'),
    touchCls: document.body.classList.contains('touch'),
  }));
  check('escritorio: carga completa', st.done === true);
  check('escritorio: sin controles táctiles', st.tc === null && st.touchCls === false,
    `tc=${!!st.tc} body.touch=${st.touchCls}`);
  check('escritorio: sin errores de consola', errors.length === 0, errors.join(' | '));
  await page.close();
}

// --- 2. Móvil emulado: controles visibles y conducen ---
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  try {
    await page.waitForFunction(
      () => document.getElementById('loading')?.classList.contains('done') === true,
      { timeout: 25000 },
    );
  } catch { /* el check lo dirá */ }
  const st = await page.evaluate(() => ({
    done: document.getElementById('loading')?.classList.contains('done'),
    tc: !!document.getElementById('touch-controls'),
  }));
  // Visible-set equality (R14): live DOM `[data-tc]` keys must equal the
  // app's canonical control set minus the currently-gated keys (`tilt`
  // hidden without sensor, `cal`/`inv` hidden until tilt is on). The full
  // DOM set must equal the registered set exactly (template/registry
  // agreement); the visible subset must equal it minus gating.
  const vis = await page.evaluate(() => {
    const snap = window.__sim?.touch?.();
    const all = [...document.querySelectorAll('#touch-controls [data-tc]')]
      .map((el) => el.dataset.tc).sort();
    const visible = [...document.querySelectorAll('#touch-controls [data-tc]:not(.hidden)')]
      .map((el) => el.dataset.tc).sort();
    return { snap, all, visible };
  });
  const gated = new Set();
  if (vis.snap && !vis.snap.hasSensor) gated.add('tilt');
  if (vis.snap && !vis.snap.tiltOn) { gated.add('cal'); gated.add('inv'); }
  const expected = (vis.snap?.keys ?? []).filter((k) => !gated.has(k)).sort();
  const registered = [...(vis.snap?.keys ?? [])].sort();
  check('móvil: carga completa', st.done === true);
  check('móvil: controles visibles = conjunto canónico menos gating',
    st.tc === true && vis.snap !== undefined
    && JSON.stringify(vis.all) === JSON.stringify(registered)
    && JSON.stringify(vis.visible) === JSON.stringify(expected),
    `visibles=[${vis.visible.join(',')}] esperados=[${expected.join(',')}]`);
  check('móvil: sin errores de consola', errors.length === 0, errors.join(' | '));

  // Cámara por defecto: persecución (3ª persona trasera)
  const camMode = await page.evaluate(() => window.__sim?.cameraRig.mode);
  check('móvil: cámara en persecución', camMode === 'chase', String(camMode));

  // Arrastrar en táctil NO saca de la persecución
  await page.evaluate(() => {
    const c = document.querySelector('#view canvas');
    c?.dispatchEvent(new PointerEvent('pointerdown', { clientX: 195, clientY: 400, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 100, clientY: 400, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  });
  await page.waitForTimeout(400);
  const camAfterDrag = await page.evaluate(() => window.__sim?.cameraRig.mode);
  check('móvil: el arrastre no rompe la persecución', camAfterDrag === 'chase', String(camAfterDrag));

  // ☰ abre el menú compacto
  await page.locator('[data-tc="menu"]').click();
  await page.waitForTimeout(400);
  const menuOpen = await page.evaluate(() =>
    !document.getElementById('menu')?.classList.contains('hidden'));
  check('móvil: ☰ abre el menú', menuOpen === true);
  await page.screenshot({ path: '.launch/11-touch-menu.png' });
  await page.locator('#btn-drive').click();
  await page.waitForTimeout(400);

  // 📷 rota la cámara (chase → hood)
  await page.locator('[data-tc="cam"]').click();
  await page.waitForTimeout(400);
  const camAfterBtn = await page.evaluate(() => window.__sim?.cameraRig.mode);
  check('móvil: 📷 cambia la cámara', camAfterBtn === 'hood', String(camAfterBtn));
  await page.locator('[data-tc="cam"]').click();
  await page.waitForTimeout(300);
  await page.locator('[data-tc="cam"]').click();
  await page.waitForTimeout(400);
  const camBack = await page.evaluate(() => window.__sim?.cameraRig.mode);
  check('móvil: 📷 vuelve a persecución', camBack === 'chase', String(camBack));

  // ⛶ existe (en headless no puede entrar en pantalla completa real)
  const full = await page.evaluate(() => !!document.querySelector('[data-tc="full"]'));
  check('móvil: botón ⛶ presente', full === true);

  // Disposición móvil: HUD arriba-izquierda, minimapa arriba-derecha
  const layout = await page.evaluate(() => {
    const hud = document.getElementById('hud')?.getBoundingClientRect();
    const mini = document.getElementById('minimap')?.getBoundingClientRect();
    const vw = window.innerWidth;
    return {
      hudLeft: Math.round(hud?.left ?? -1),
      hudTop: Math.round(hud?.top ?? -1),
      miniRight: Math.round(vw - (mini?.right ?? vw)),
      miniTop: Math.round(mini?.top ?? -1),
      miniBottom: Math.round(mini?.bottom ?? -1),
    };
  });
  check('móvil: velocidad arriba a la izquierda', layout.hudLeft <= 16 && layout.hudTop < 140,
    `izq=${layout.hudLeft} sup=${layout.hudTop}`);
  check('móvil: minimapa arriba a la derecha (lejos de pedales)',
    layout.miniRight <= 16 && layout.miniTop < 140 && layout.miniBottom < 400,
    `der=${layout.miniRight} sup=${layout.miniTop} inf=${layout.miniBottom}`);

  // E2-S2 R28 (RNF-05): el indicador de ayudas (ABS/TC/ESP, medible aunque
  // esté oculto con visibility) no se solapa con ningún control táctil.
  const aidsRects = await page.evaluate(() => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
    const aids = ['aids', 'aid-abs', 'aid-tc', 'aid-esp']
      .map((id) => document.getElementById(id)).filter(Boolean).map(r);
    const controls = [...document.querySelectorAll('#touch-controls [data-tc]')]
      .filter((el) => el.offsetParent !== null).map(r);
    return { aids, controls };
  });
  const overlaps = aidsRects.aids.flatMap((a) => aidsRects.controls.filter(
    (c) => a.l < c.r && a.r > c.l && a.t < c.b && a.b > c.t));
  const aidsBox = aidsRects.aids[0];
  check('móvil: el indicador de ayudas no cubre los controles táctiles (R28)',
    aidsRects.aids.length === 4 && aidsRects.controls.length > 0 && aidsBox.b - aidsBox.t > 0 && overlaps.length === 0,
    `#aids=[${aidsBox.l.toFixed(0)},${aidsBox.t.toFixed(0)},${aidsBox.r.toFixed(0)},${aidsBox.b.toFixed(0)}] controles=${aidsRects.controls.length} solapes=${overlaps.length}`);

  // GAS táctil → throttle 1 en la sim
  await page.evaluate(() => window.__sim?.input.update?.(0.016));
  const gas = await page.locator('[data-tc="gas"]');
  await gas.dispatchEvent('pointerdown');
  await page.waitForFunction(() => window.__sim?.input.state.throttle === 1, { timeout: 3000 })
    .catch(() => undefined);
  const thro = await page.evaluate(() => window.__sim?.input.state.throttle);
  check('móvil: GAS acelera', thro === 1, `throttle=${thro}`);

  // El coche avanza con el GAS mantenido
  const before = await page.evaluate(() => ({ x: window.__sim.vehicle.position.x, z: window.__sim.vehicle.position.z }));
  await page.waitForTimeout(2500);
  const after = await page.evaluate(() => ({
    hud: document.getElementById('speed')?.textContent,
    x: window.__sim.vehicle.position.x, z: window.__sim.vehicle.position.z,
  }));
  await gas.dispatchEvent('pointerup');
  const adv = Math.hypot(after.x - before.x, after.z - before.z);
  check('móvil: el coche avanza con GAS', Number(after.hud) > 10 && adv > 1.5,
    `${after.hud} km/h · ${adv.toFixed(1)} m`);

  // ◀ táctil → steer negativo
  const left = await page.locator('[data-tc="left"]');
  await left.dispatchEvent('pointerdown');
  await page.waitForTimeout(600);
  const steer = await page.evaluate(() => window.__sim?.input.state.steer);
  await left.dispatchEvent('pointerup');
  check('móvil: ◀ gira a la izquierda', steer < -0.2, `steer=${steer?.toFixed(2)}`);

  // Tilt simulado: activar y empujar una muestra por software
  const tiltOk = await page.evaluate(() => {
    const sim = window.__sim;
    if (!sim) return 'sin sim';
    sim.input.tilt.enabled = true;
    sim.input.tilt.active = true;
    sim.input.tilt.steer = 0.8;
    sim.input.update(0.5);
    return sim.input.state.steer;
  });
  check('móvil: el tilt dirige la dirección', typeof tiltOk === 'number' && tiltOk > 0.2,
    `steer=${typeof tiltOk === 'number' ? tiltOk.toFixed(2) : tiltOk}`);

  await page.screenshot({ path: '.launch/10-touch.png' });
  await ctx.close();
}

console.log(failures === 0 ? '✅ TÁCTIL VALIDADO' : `❌ ${failures} FALLO(S)`);
await browser.close();
process.exit(failures === 0 ? 0 : 1);
