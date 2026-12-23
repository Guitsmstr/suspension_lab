/** Paseo del Cocora rules and interface data (E2-S15 T5). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loopEarsInto, loopSourcesPerQuery } from '../../src/audio/loopStreams';
import type { StreamEars } from '../../src/audio/streamField';
import { parseSettings } from '../../src/ui/settings';
import { ScreenFlow } from '../../src/ui/screens';
import { PASEO_CHAPTERS, PASEO_OUTLINE, PASEO_TRACK } from '../../src/world/drive/card';
import { CHAPTERS, chapterAt } from '../../src/world/drive/chapters';
import { DriveProgress, MAX_GAIN, REPEAT_BACK, RESET_BACK, loopDelta, safeSpot, wrapLoop } from '../../src/world/drive/driveProgress';
import { DRIVE_LENGTH, drivePoint, nearestDistance } from '../../src/world/drive/route';
import { streamLevel, streams } from '../../src/world/drive/water';

const drive = (p: DriveProgress, to: number, step = 5): void => {
  while (Math.abs(loopDelta(p.s, to, p.length)) > 1e-9) {
    const d = loopDelta(p.s, to, p.length);
    p.update(wrapLoop(p.s + Math.sign(d) * Math.min(step, Math.abs(d)), p.length), true);
  }
};

describe('drive progress', () => {
  it('wraps distances and takes the short way round', () => {
    assert.equal(wrapLoop(-5, 100), 95);
    assert.equal(wrapLoop(205, 100), 5);
    assert.equal(loopDelta(95, 5, 100), 10);
    assert.equal(loopDelta(5, 95, 100), -10);
  });

  it('counts forward driving only: not reversing, not shortcuts, not places off the trail', () => {
    const p = new DriveProgress(1000);
    p.start(100);
    drive(p, 200);
    assert.equal(p.driven, 200);
    assert.equal(p.left, 800);
    drive(p, 150);
    assert.equal(p.driven, 200);
    drive(p, 220);
    assert.equal(p.driven, 220);
    p.update(220 + MAX_GAIN * 8, true);
    assert.equal(p.driven, 220);
    drive(p, p.s + 10);
    assert.equal(p.driven, 230);
    p.update(NaN, false);
    assert.equal(p.driven, 230);
  });

  it('starts again after a whole lap and never goes negative from the start line', () => {
    const p = new DriveProgress(1000);
    p.start(0);
    drive(p, 990);
    assert.equal(p.driven, 0);
    p.start(0);
    for (let s = 5; s <= 1010; s += 5) p.update(s % 1000, true);
    assert.equal(p.driven, 10);
    assert.equal(p.left, 990);
  });

  it('resets just behind where the car left the trail, further back when it fails again', () => {
    const p = new DriveProgress(1000);
    p.start(0);
    drive(p, 300);
    p.update(310, false);
    const first = p.resetTarget();
    assert.equal(first, 300 - RESET_BACK);
    p.placed(first);
    drive(p, first + 10);
    const second = p.resetTarget();
    assert.equal(second, first - REPEAT_BACK);
    p.placed(second);
    assert.equal(p.resetTarget(), second - REPEAT_BACK);
    assert.equal(p.driven, 310);
    drive(p, 500);
    assert.equal(p.resetTarget(), 500 - RESET_BACK);
    assert.equal(p.driven, 500);
  });

  it('takes the first good spot in the asked direction, else the least bad one', () => {
    const spot = { s: 0, o: 0 };
    safeSpot(100, -1, 1000, (s) => (s <= 94 ? 0 : 1), spot);
    assert.deepEqual(spot, { s: 94, o: 0 });
    safeSpot(100, 1, 1000, (s, o) => (s === 104 && o === 1 ? 0 : 1), spot);
    assert.deepEqual(spot, { s: 104, o: 1 });
    safeSpot(100, 1, 1000, (s) => Math.abs(s - 130) + 1, spot);
    assert.deepEqual(spot, { s: 130, o: 0 });
  });
});

describe('paseo interface data', () => {
  it('matches the baked trail: chapter names, length and outline', () => {
    assert.deepEqual([...PASEO_CHAPTERS], CHAPTERS.map((c) => c.name));
    assert.ok(Math.abs(PASEO_TRACK.lengthMeters - DRIVE_LENGTH) < 500);
    const at = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 0 };
    for (let i = 0; i < PASEO_OUTLINE.length; i += 2) {
      const [x, z] = [PASEO_OUTLINE[i], PASEO_OUTLINE[i + 1]];
      drivePoint(nearestDistance(x, z), 0, at);
      assert.ok(Math.hypot(at.x - x, at.z - z) < 30, `outline point ${i / 2} is off the trail`);
    }
  });

  it('chooses every chapter by distance and opens each on its own ground', () => {
    CHAPTERS.forEach((c, i) => {
      assert.equal(chapterAt(c.start), i);
      assert.equal(chapterAt(c.spawns[0]), i);
    });
    assert.equal(chapterAt(DRIVE_LENGTH - 1), CHAPTERS.length - 1);
  });

  it('remembers a valid chapter and opens the list only from the pause menu', () => {
    assert.equal(parseSettings('{"chapter":5,"track":"paseo"}').chapter, 5);
    assert.equal(parseSettings('{"chapter":8}').chapter, 0);
    const flow = new ScreenFlow();
    flow.chapters();
    assert.equal(flow.current, 'home');
    flow.drive();
    flow.pause();
    flow.chapters();
    assert.deepEqual([flow.current, flow.stopped], ['chapters', true]);
    flow.back();
    assert.equal(flow.current, 'pause');
  });
});

describe('stream sound of the loop', () => {
  const ears = (): StreamEars => ({ brookLeft: 0, brookRight: 0, rapidLeft: 0, rapidRight: 0, distance: 0 });
  const loudness = (e: StreamEars): number => e.brookLeft + e.brookRight + e.rapidLeft + e.rapidRight;
  const at = { x: 0, z: 0, yaw: 0 };

  it('is heard beside every stream and not far from them', () => {
    for (const stream of streams) {
      const s = stream.curve.length / 2;
      stream.curve.point(s, 0, at);
      const out = loopEarsInto(at.x, streamLevel(stream, s) + 2, at.z, 1, 0, ears());
      assert.ok(loudness(out) > 0.2 && out.distance < 6, stream.name);
    }
    assert.equal(loudness(loopEarsInto(7000, 0, 7000, 1, 0, ears())), 0);
  });

  it('makes a waterfall louder than the calm stream', () => {
    const stream = streams.find((s) => s.falls.length > 0)!;
    const fall = stream.falls[0];
    stream.curve.point(fall.s, 0, at);
    const out = loopEarsInto(at.x, streamLevel(stream, fall.s) + 1, at.z, 1, 0, ears());
    assert.ok(out.rapidLeft + out.rapidRight > out.brookLeft + out.brookRight);
  });

  it('visits a bounded number of sources anywhere', () => {
    assert.ok(loopSourcesPerQuery < 200, String(loopSourcesPerQuery));
  });
});
