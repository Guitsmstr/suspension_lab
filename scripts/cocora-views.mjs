import { join } from 'node:path';

export function renderedFrame(page) {
  // Stats are read only after the new camera/world has actually rendered.
  return page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() =>
    requestAnimationFrame(() => resolve(window.__sim.world().drawCalls)))));
}

const straight = 93 + 2 * Math.PI * 4.2 + 9;
const views = [
  ['valley-ramp', 0, -83, -1.91, 1.34, 25],
  ['cross-axle', 0, -64.1, -0.56, 1.30, 5.8],
  ['logs-ditch', 16.8, 144.6 - straight - 14, -0.64, 0.90, 7.2],
  ['ford-bed', 16.8, 161.4 - straight - 14, -0.90, 0.86, 8.0],
];

/** Staged visual witnesses, not live trial runs or physics acceptance tests. */
export async function reviewCocora(page, check, shots, mobile = false) {
  const startPaused = await page.evaluate(() => window.__sim.paused());
  if (!startPaused) await page.keyboard.press('p');
  await page.waitForFunction(() => window.__sim.paused());
  const hud = await page.evaluate(() => ({ help: !document.getElementById('help').classList.contains('hidden'),
    panel: !document.getElementById('panel').classList.contains('collapsed') }));
  if (!mobile && hud.help) await page.keyboard.press('h');
  if (!mobile && hud.panel) await page.keyboard.press('o');
  const counts = [];
  for (const [view, x, z, azimuth, polar, distance] of views) {
    const pose = await page.evaluate(({ x, z, azimuth, polar, distance, view }) => {
      const { vehicle: v, cameraRig } = window.__sim;
      v.setSpawn(x, z, 0);
      const hold = { throttle: 0, brake: 0.45, steer: 0, handbrake: true };
      const crawl = { throttle: 0.25, brake: 0, steer: 0, handbrake: false };
      const range = v.requestTransfer(2);
      for (let i = 0; i < 600; i++) v.step(1 / 300, hold);
      if (view === 'cross-axle') {
        for (let i = 0; i < 4500 && v.position.z < -58.80; i++) v.step(1 / 300, crawl);
      }
      cameraRig.setView(azimuth, polar, distance);
      cameraRig.snapAtNextFrame();
      return { range, z: v.position.z, diagonal: Math.max(v.trailWheels[1].normalLoad, v.trailWheels[2].normalLoad) };
    }, { x, z, azimuth, polar, distance, view });
    if (!mobile && view === 'cross-axle') check('Cocora review: Jimny is on the unloaded diagonal',
      pose.range === 'ok' && Math.abs(pose.z + 58.80) < 0.05 && pose.diagonal <= 150,
      `z=${pose.z.toFixed(3)} m; larger unloaded-wheel load=${pose.diagonal.toFixed(1)} N`);
    counts.push(await renderedFrame(page));
    if (!mobile || view === 'valley-ramp') {
      const path = join(shots, `cocora-t5-${mobile ? 'mobile' : view}.png`);
      await page.screenshot({ path, scale: 'css' });
      console.log(`  Cocora review capture: ${path}`);
    }
  }
  if (!mobile && hud.help) await page.keyboard.press('h');
  if (!mobile && hud.panel) await page.keyboard.press('o');
  if (!startPaused) await page.keyboard.press('p');
  return counts;
}
