import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { COCORA_SECTIONS, routePoint } from '../../src/world/cocora/route';
import { TrialDirector } from '../../src/world/cocora/trial';
import { TRIAL_SECTIONS, TrialCorridor, gateCrossing } from '../../src/world/cocora/trialGeometry';

const point = { x: 0, z: 0, yaw: 0, halfWidth: 0 };
function tick(trial: TrialDirector, s: number, offset = 0, speed = 1, throttle = 0, brake = 0, frozen = false): void {
  routePoint(s, offset, point);
  trial.step(point.x, point.z, speed, throttle, brake, frozen);
}
function fresh(): TrialDirector {
  const trial = new TrialDirector();
  const p = routePoint(13.75, 0, point);
  trial.start(p.x, p.z);
  return trial;
}
function move(trial: TrialDirector, a: number, b: number, offset = 0): void {
  const n = Math.ceil(Math.abs(b - a) / 0.25);
  for (let i = 0; i <= n; i++) tick(trial, a + (b - a) * i / n, offset);
}
function waitAtEntry(trial: TrialDirector, count: number, throttle = 0.2, brake = 0, frozen = false, speed = 0.349): void {
  for (let i = 0; i < count; i++) tick(trial, 14.25, 0, speed, throttle, brake, frozen);
}

describe('Cocora trial rules', () => {
  it('crosses by the intersection, not endpoint proximity; ignores backward and duplicate checkpoints', () => {
    const trial = fresh();
    tick(trial, 14.25);
    assert.equal(trial.gateIndex, 1);
    move(trial, 14.25, 20.25);
    assert.equal(trial.gateIndex, 2);
    move(trial, 20.25, 19.75);
    move(trial, 19.75, 20.25);
    assert.equal(trial.gateIndex, 2);
    move(trial, 20.25, 29.25);
    move(trial, 29.25, 28.75);
    move(trial, 28.75, 29.25);
    assert.equal(trial.cleared, 1);
    assert.equal(trial.clean, 1);
    assert.equal(trial.points, 2);
    const gate = TRIAL_SECTIONS[0].gates[0];
    assert.equal(gateCrossing(gate, 2.0, gate.z - 0.25, 0.1, 0.5, 1), 0.5);
    assert.equal(gateCrossing(gate, 2.13, gate.z - 0.25, 0.1, 0.5, 1), -1);
  });

  it('rejects entry from the exit, sideways bypass, and backing out before a retry', () => {
    const trial = fresh();
    trial.invalidate(0, -68.75);
    move(trial, 29.25, 13.75);
    assert.equal(trial.gateIndex, 0);
    assert.equal(trial.points, 0);
    tick(trial, 14.25);
    tick(trial, 13.75);
    assert.equal(trial.needsReentry, true);
    tick(trial, 14.25);
    move(trial, 14.25, 19);
    for (const o of [0.5, 1, 1.5, 2, 2.25]) tick(trial, 19, o);
    assert.equal(trial.needsReentry, true);
    move(trial, 19, 29.25, 2.25);
    for (const o of [2, 1.5, 1, 0.5, 0]) tick(trial, 29.25, o);
    assert.equal(trial.cleared, 0);
    move(trial, 29.25, 13.75);
    move(trial, 13.75, 29.25);
    assert.equal(trial.cleared, 1);
    assert.equal(trial.clean, 0);
    assert.equal(trial.points, 1);
  });

  it('does not award a premature exit if the previous pose was re-anchored past checkpoints', () => {
    const trial = fresh();
    tick(trial, 14.25);
    tick(trial, 28.75, 0, 0, 0, 0, true);
    tick(trial, 29.25);
    assert.equal(trial.cleared, 0);
    assert.equal(trial.needsReentry, true);
  });

  it('checks the entire swept segment at a curved inner edge', () => {
    const corridor = new TrialCorridor();
    const apex = COCORA_SECTIONS[4].checkpoints[0];
    const a = { ...routePoint(apex - 0.5, 2.499, point) };
    const b = { ...routePoint(apex + 0.5, 2.499, point) };
    assert.ok(corridor.contains(4, a.x, a.z, 0, 0, 0, 1));
    assert.ok(corridor.contains(4, b.x, b.z, 0, 0, 0, 1));
    assert.equal(corridor.contains(4, a.x, a.z, b.x - a.x, b.z - a.z, 0, 1), false);
  });

  it('does not count freeze ticks; needs exactly 1,500 consecutive eligible simulation ticks', () => {
    const trial = fresh();
    tick(trial, 14.25, 0, 0, 1, 0, true);
    assert.equal(trial.gateIndex, 0);
    tick(trial, 13.75);
    tick(trial, 14.25);
    waitAtEntry(trial, 1_499);
    waitAtEntry(trial, 1_800, 1, 0, true);
    assert.equal(trial.stuck, 0);
    waitAtEntry(trial, 1, 0.199);
    waitAtEntry(trial, 1_499);
    waitAtEntry(trial, 1, 0.2, 0.15);
    waitAtEntry(trial, 1_499);
    waitAtEntry(trial, 1, 0.2, 0, false, 0.35);
    waitAtEntry(trial, 1_499);
    assert.equal(trial.stuck, 0);
    waitAtEntry(trial, 1);
    assert.equal(trial.stuck, 1);
    waitAtEntry(trial, 1_600);
    assert.equal(trial.stuck, 1);
    tick(trial, 13.75);
    tick(trial, 14.25);
    waitAtEntry(trial, 1_500);
    assert.equal(trial.stuck, 2);
    move(trial, 14.25, 29.25);
    assert.equal(trial.points, 1);
  });

  it('invalidates teleports and counts only actual unfinished respawns', () => {
    const trial = fresh();
    tick(trial, 14.25);
    waitAtEntry(trial, 1_500);
    tick(trial, 21);
    assert.equal(trial.needsReentry, true);
    move(trial, 21, 29.25);
    assert.equal(trial.points, 0);
    trial.respawn(0, -84.25, false);
    assert.equal(trial.resets, 1);
    assert.equal(trial.stuck, 1);
    move(trial, 13.75, 29.25);
    assert.equal(trial.clean, 1);
    assert.equal(trial.points, 1);
    trial.respawn(0, -84.25, true);
    assert.equal(trial.resets, 2);
    assert.equal(trial.cleared, 0);
    assert.equal(trial.points, 0);
  });

  it('finishes seven clean clearances and seals them until deliberately restarted', () => {
    const trial = fresh();
    move(trial, 13.75, 171.25);
    assert.equal(trial.finished, true);
    assert.equal(trial.nextGate, null);
    assert.equal(trial.cleared, 7);
    assert.equal(trial.clean, 7);
    assert.equal(trial.points, 14);
    trial.respawn(0, -84.25, false);
    move(trial, 13.75, 171.25);
    assert.equal(trial.resets, 0);
    assert.equal(trial.points, 14);
    trial.respawn(0, -84.25, true);
    assert.equal(trial.finished, false);
    assert.equal(trial.points, 0);
    assert.equal(trial.resets, 0);
  });
});
