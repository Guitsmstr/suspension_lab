/** PC interface state (E4-S1): stored preferences and screen flow. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, SETTINGS_KEY, SettingsStore, parseSettings } from '../../src/ui/settings';
import { ScreenFlow } from '../../src/ui/screens';
import { onboardLabel } from '../../src/ui/onboardView';
import { CAR_ORDER } from '../../src/vehicle/cars';
import { CameraRig } from '../../src/render/cameraRig';
import { savedVolume } from '../../src/audio/gameAudio';

describe('settings', () => {
  it('uses the defaults when nothing usable is stored', () => {
    for (const raw of [null, '', '{', 'null', '7', '"high"', '[]']) assert.deepEqual(parseSettings(raw), DEFAULT_SETTINGS);
  });

  it('keeps valid fields and replaces only the invalid ones', () => {
    const got = parseSettings(JSON.stringify({ graphics: 'low', camera: 'drone', car: 'jimny', track: 'stadium', fps: 1, extra: true }));
    assert.deepEqual(got, { ...DEFAULT_SETTINGS, graphics: 'low', car: 'jimny' });
  });

  it('sends a player who last drove a retired track to Barranquilla', () => {
    for (const track of ['interlagos', 'baja']) assert.equal(parseSettings(JSON.stringify({ track })).track, 'monaco');
  });

  it('persists a change, notifies once and survives blocked storage', () => {
    const saved = new Map<string, string>();
    const store = new SettingsStore({ getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v) });
    const seen: string[] = [];
    store.onChange((key) => seen.push(key));
    store.set('graphics', 'low');
    store.set('graphics', 'low');
    assert.deepEqual(seen, ['graphics']);
    assert.equal(parseSettings(saved.get(SETTINGS_KEY) ?? null).graphics, 'low');
    const refuse = (): never => { throw new Error('blocked'); };
    const blocked = new SettingsStore({ getItem: refuse, setItem: refuse });
    blocked.set('map', false);
    assert.equal(blocked.get('map'), false);
  });
});

describe('view on board (E2-S18, E2-S20)', () => {
  it('offers the driver only in the cars with a cabin', () => {
    assert.deepEqual(CAR_ORDER.map(onboardLabel), ['Capó', 'Capó', 'Capó', 'Conductor', 'Conductor']);
  });

  it('keeps the camera saved before the cabin existed', () => {
    const got = parseSettings(JSON.stringify({ camera: 'hood', car: 'jimny' }));
    assert.deepEqual([got.camera, got.car], ['hood', 'jimny']);
  });

  it('names it in the C cycle and sits down only once the cabin is there', () => {
    const rig = new CameraRig();
    rig.nextMode();
    assert.deepEqual([rig.mode, rig.modeLabel(true), rig.modeLabel(false), rig.seated], ['hood', 'conductor', 'capó', false]);
    rig.seat = [0, 0, 0];
    assert.equal(rig.seated, true);
    rig.nextMode();
    assert.equal(rig.seated, false);
  });
});

describe('screen flow', () => {
  it('starts stopped on the start screen and has nowhere to go back to', () => {
    const flow = new ScreenFlow();
    flow.back();
    flow.tune();
    flow.pause();
    assert.deepEqual([flow.current, flow.stopped, flow.canResume], ['home', true, false]);
  });

  it('goes back exactly one step from every screen', () => {
    const flow = new ScreenFlow();
    flow.settings();
    flow.back();
    assert.equal(flow.current, 'home');
    flow.drive();
    assert.equal(flow.stopped, false);
    flow.back();
    flow.settings();
    assert.deepEqual([flow.current, flow.stopped], ['settings', true]);
    flow.back();
    assert.equal(flow.current, 'pause');
    flow.back();
    assert.equal(flow.current, 'driving');
    flow.home();
    flow.back();
    assert.equal(flow.current, 'driving');
  });

  it('keeps the car running while tuning, also when opened from pause', () => {
    const flow = new ScreenFlow();
    flow.drive();
    flow.pause();
    flow.tune();
    assert.deepEqual([flow.current, flow.stopped], ['tune', false]);
    flow.back();
    assert.equal(flow.current, 'driving');
  });
});

describe('saved volume', () => {
  it('is null on a first visit instead of zero, and clamps stored values', () => {
    assert.deepEqual([null, '', 'x', '0', '0.4', '9'].map(savedVolume), [null, null, null, 0, 0.4, 1]);
  });
});
