import { join } from 'node:path';
import { renderedFrame } from './cocora-views.mjs';

const straight = 93 + 2 * Math.PI * 4.2 + 9;
const fordZ = (station) => station - straight - 14;
const world = (page) => page.evaluate(() => window.__sim.world());

async function pause(page, paused) {
  await page.evaluate((on) => window.__sim.hold(on), paused);
  await page.waitForFunction((expected) => window.__sim.paused() === expected, paused);
}

async function stage(page, x, z, azimuth, polar, distance) {
  await pause(page, true);
  await page.evaluate(({ x, z, azimuth, polar, distance }) => {
    const { vehicle, cameraRig } = window.__sim;
    vehicle.setSpawn(x, z, 0);
    vehicle.requestTransfer(2);
    const hold = { throttle: 0, brake: 0.45, steer: 0, handbrake: true };
    for (let i = 0; i < 600; i++) vehicle.step(1 / 300, hold);
    cameraRig.setView(azimuth, polar, distance);
    cameraRig.snapAtNextFrame();
  }, { x, z, azimuth, polar, distance });
  return renderedFrame(page);
}

export function emptyEffects(world, attached = false) {
  const fx = world.trailEffects;
  return fx.live === 0 && fx.marks === 0 && fx.dirt === 0 && world.mudMaterial.attached === attached;
}

function samePools(a, b) {
  return ['particleMesh', 'markMesh', 'waterMesh'].every((key) => a.trailEffects[key] === b.trailEffects[key]);
}

export function reusedEffects(a, b) {
  return samePools(a, b) && JSON.stringify(a.mudMaterial.bindings) === JSON.stringify(b.mudMaterial.bindings);
}

export async function reviewCocoraEffects(page, check, shots, mobile) {
  const tier = mobile ? 'mobile' : 'desktop';
  const limit = mobile ? 100 : 180;
  const particleCap = mobile ? 96 : 256;
  const markCap = mobile ? 192 : 512;
  const before = await world(page);
  const startPaused = await page.evaluate(() => window.__sim.paused());
  const capture = async (label) => {
    const path = join(shots, `cocora-t6-${tier}-${label}.png`);
    await page.screenshot({ path, scale: 'css' });
    console.log(`  Cocora effects capture: ${path}`);
  };
  const driveTo = async (condition) => {
    await page.keyboard.down('w');
    try {
      await pause(page, false);
      await page.waitForFunction(condition, null, { timeout: 45000 });
      await pause(page, true);
    } catch (error) {
      const state = await page.evaluate(() => {
        const { vehicle: v, input, world } = window.__sim;
        return { pose: v.position.toArray(), speed: v.velocity.length(), range: v.transferMode,
          input: input.state, trial: world().trial, effects: world().trailEffects };
      });
      throw new Error(`Cocora review drive stalled: ${JSON.stringify(state)}`, { cause: error });
    } finally { await page.keyboard.up('w'); }
    await renderedFrame(page);
  };
  // A fixed-camera clean/dirty pair on the same pose. The live drive uses
  // ordinary inputs; only its starting position and review cameras are staged.
  if (!mobile) {
    await stage(page, 0, -72.9, -1.10, 1.30, 5.6);
    await capture('clean-car');
  }
  await stage(page, 0, -79.4, -0.65, 0.98, 6.7);
  const ramp = (await world(page)).trailEffects;
  await driveTo(() => window.__sim.vehicle.position.z > -65.3);
  const dirt = (await world(page)).trailEffects;
  if (!mobile) await capture('dust-and-marks');
  check(`Cocora ${tier}: live ramp drive lays marks, dirties the body and emits mud and dust`,
    dirt.mud > ramp.mud && dirt.dust > ramp.dust && dirt.marks > ramp.marks && dirt.dirt > 0,
    `mud=${dirt.mud - ramp.mud}; dust=${dirt.dust - ramp.dust}; marks=${dirt.marks}; dirt=${dirt.dirt.toFixed(3)}`);
  if (!mobile) {
    await stage(page, 0, -72.9, -1.10, 1.30, 5.6);
    await capture('muddy-car');
  }

  const rockCalls = await stage(page, 0, -40, -0.94, 1.25, 9.5);
  const approachCalls = await stage(page, 16.8, fordZ(159), -0.96, 1.05, 7.6);
  if (!mobile) await capture('wet-approach');
  await driveTo(() => window.__sim.world().trailEffects.water >= 15);
  const wet = (await world(page)).trailEffects;
  await capture('splash');
  await page.waitForFunction((phase) => window.__sim.world().trailEffects.waterPhase > phase + 0.20, wet.waterPhase);
  const later = (await world(page)).trailEffects;
  await capture('ford-flow');
  check(`Cocora ${tier}: wheel splash rinses the body and freezes on pause while the ford shader keeps flowing`,
    wet.water >= 15 && wet.live > 0 && later.live === wet.live && later.water === wet.water
    && later.waterPhase > wet.waterPhase && wet.dirt > 0 && wet.dirt < dirt.dirt && wet.marks >= dirt.marks
    && later.dirt === wet.dirt && later.marks === wet.marks,
    `splash emissions=${later.water}; live=${later.live}; water phase advanced; dirt ${dirt.dirt.toFixed(3)} → ${later.dirt.toFixed(3)}, marks retained`);

  // Structural stress, not a gameplay or FPS oracle. Feed a bounded sample
  // stream into the existing read-only Vehicle seam in this test tab only.
  // Saturate the ring on clay, then hold the Jimny in the ford and saturate
  // wet particles with four immersed samples. No production debug setter.
  const originalField = await page.evaluateHandle(() => Object.getOwnPropertyDescriptor(window.__sim.vehicle, 'trailWheels'));
  await page.evaluate(() => {
    const v = window.__sim.vehicle;
    const wheels = v.trailWheels;
    const out = wheels.map((sample) => ({ ...sample }));
    let tick = 0;
    Object.defineProperty(v, 'trailWheels', { configurable: true, get() {
      const path = (tick++ % 24) * 0.42;
      for (let i = 0; i < 4; i++) {
        Object.assign(out[i], { kind: 'mud', x: (i - 1.5) * 0.35, z: -77 + path,
          y: 0, speed: 15, slipSpeed: 8, normalLoad: 2700, depth: 0, immersion: 0 });
      }
      return out;
    } });
  });
  let saturated;
  try {
    await pause(page, false);
    await page.waitForFunction((cap) => window.__sim.world().trailEffects.marks === cap, markCap);
    await stage(page, 16.8, fordZ(165), -1.35, 1.28, 8.0);
    await page.evaluate((descriptor) => {
      const v = window.__sim.vehicle;
      // Reflect the settled contact samples, exaggerating only visual demand.
      const wet = descriptor.value.map((w) => ({ ...w, speed: 22, slipSpeed: 10 }));
      if (!wet.every((w) => w.immersion > 0)) throw new Error('Saturation requires four immersed wheels');
      Object.defineProperty(v, 'trailWheels', { configurable: true, value: wet });
    }, originalField);
    await pause(page, false);
    await page.waitForFunction(({ cap, from }) => {
      const fx = window.__sim.world().trailEffects;
      return fx.live === cap && fx.water >= from + 2 * cap;
    }, { cap: particleCap, from: later.water });
    await pause(page, true);
    await renderedFrame(page);
    saturated = await world(page);
    await capture('saturated-ford');
  } finally {
    await page.evaluate((descriptor) => Object.defineProperty(window.__sim.vehicle, 'trailWheels', descriptor), originalField);
    await originalField.dispose();
  }
  const fx = saturated.trailEffects;
  check(`Cocora ${tier}: saturated ford and whole-frame headless draw ceilings`,
    fx.peak === particleCap && fx.live === particleCap && fx.marks === markCap && fx.particleCap === particleCap
    && fx.markCap === markCap && fx.saturatedFrames > 0 && fx.saturatedPeak > 0 && fx.saturatedPeak <= limit
    && saturated.drawCalls <= limit && fx.framePeak <= limit && rockCalls <= limit && approachCalls <= limit && reusedEffects(before, saturated),
    `particles=${fx.live}/${particleCap}; marks=${fx.marks}/${markCap}; ford=${saturated.drawCalls}/${limit}; saturated max=${fx.saturatedPeak}/${limit}; visit max=${fx.framePeak}/${limit}; rock/approach=${rockCalls}/${approachCalls}; ${fx.saturatedFrames}/${fx.frames} saturated/total frames`);
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__sim.world().trial.resets > 0);
  const reset = await world(page);
  await pause(page, false);
  await renderedFrame(page);
  const countdown = await world(page);
  check(`Cocora ${tier}: respawn cleans the body and spray, retains marks, and countdown suppresses emission`,
    reset.trailEffects.dirt === 0 && reset.trailEffects.live === 0 && reset.trailEffects.marks === markCap
    && countdown.trailEffects.live === 0 && countdown.trailEffects.dirt === 0 && countdown.trailEffects.mud === 0
    && await page.evaluate(() => !document.getElementById('countdown').hidden) && reusedEffects(before, reset));
  await pause(page, startPaused);
  return saturated;
}

