/**
 * Headless race-rules suite (E3-S4 T2, R1–R10).
 *
 * Runs under plain node (`node:test` + `node:assert/strict`, zero new
 * dependencies) over compiled output. Every test builds a fresh
 * `RaceDirector` + `setTrack` and drives `update(dt, x, z, speedKph)` with
 * fixed dt and positions sampled from the real
 * `trackCenterline(TRACKS.monaco, 400)` geometry — no mocks, no I/O,
 * no randomness, no wall-clock.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RaceDirector, fmtTime, tenthKey } from '../../src/world/race';
import { LEGACY_ROADS, TRACKS, trackCenterline } from '../../src/world/track';

// ---------------------------------------------------------------- stub seam

interface StubEl {
  textContent: string;
  hidden: boolean;
}

interface HudStub {
  time: StubEl;
  last: StubEl;
  best: StubEl;
  lap: StubEl;
  warn: StubEl;
  prevDocument: unknown;
}

const HUD_IDS = ['lap-time', 'lap-last', 'lap-best', 'lap-count', 'race-warn'] as const;

/** Installs a fake `document` before construction; the director is already
 * null-tolerant, so under the stub it paints into plain records. */
function freshDirector(): { dir: RaceDirector; hud: HudStub } {
  const els: Record<string, StubEl> = {};
  for (const id of HUD_IDS) els[id] = { textContent: '', hidden: true };
  const g = globalThis as unknown as { document?: unknown };
  const prevDocument = g.document;
  g.document = {
    getElementById: (id: string): StubEl | null => els[id] ?? null,
  };
  const dir = new RaceDirector();
  dir.setTrack(TRACKS.monaco);
  return {
    dir,
    hud: {
      time: els['lap-time'],
      last: els['lap-last'],
      best: els['lap-best'],
      lap: els['lap-count'],
      warn: els['race-warn'],
      prevDocument,
    },
  };
}

function releaseHud(hud: HudStub): void {
  const g = globalThis as unknown as { document?: unknown };
  if (hud.prevDocument === undefined) delete g.document;
  else g.document = hud.prevDocument;
}

// ------------------------------------------------------------ driving model

const CENTER = trackCenterline(TRACKS.monaco, 400);
const BAJA_PTS = trackCenterline(LEGACY_ROADS.baja, 400);
const N = CENTER.length; // 400 = SAMPLES; teleport threshold is N/4 = 100

/** Ten jumps of +40 samples: full forward lap, all 8 sectors, no teleport
 * (|dIdx| = 40 < 100). Lap time is exactly idx.length * dt. */
const FULL_LAP = [40, 80, 120, 160, 200, 240, 280, 320, 360, 0];
/** Forward lap that skips sector 5 (samples 250–299) with a +100 jump
 * (allowed: not > N/4), so the crossing is a cut, not a teleport. */
const CUT_LAP = [40, 80, 120, 160, 200, 300, 340, 380, 0];

interface XZ {
  x: number;
  z: number;
}

function driveOn(dir: RaceDirector, pts: XZ[], idx: number[], dt: number, speedKph = 30): void {
  for (const k of idx) {
    const p = pts[((k % pts.length) + pts.length) % pts.length];
    dir.update(dt, p.x, p.z, speedKph);
  }
}

function rangeBack(start: number, steps: number): number[] {
  const out: number[] = [];
  for (let i = 1; i <= steps; i++) out.push((((start - i) % N) + N) % N);
  return out;
}

function rangeFwd(start: number, steps: number): number[] {
  const out: number[] = [];
  for (let i = 1; i <= steps; i++) out.push((start + i) % N);
  return out;
}

function withDirector(fn: (dir: RaceDirector, hud: HudStub) => void): () => void {
  return () => {
    const { dir, hud } = freshDirector();
    try {
      fn(dir, hud);
    } finally {
      releaseHud(hud);
    }
  };
}

// ------------------------------------------------------------------- R1–R10

describe('race rules (R1–R10)', () => {
  it(
    'R1: valid laps count with correct last/best',
    withDirector((dir, hud) => {
      driveOn(dir, CENTER, FULL_LAP, 2); // exactly 20 s
      assert.equal(dir.laps, 1);
      assert.equal(dir.lastLap, 20);
      assert.equal(dir.bestLap, 20);
      driveOn(dir, CENTER, FULL_LAP, 1); // exactly 10 s, beats the best
      assert.equal(dir.laps, 2);
      assert.equal(dir.lastLap, 10);
      assert.equal(dir.bestLap, 10);
      assert.equal(hud.lap.textContent, 'V2');
      assert.equal(hud.last.textContent, fmtTime(10));
      assert.equal(hud.best.textContent, fmtTime(10));
      assert.equal(hud.warn.hidden, true);
    }),
  );

  it(
    'R2: cut lap (unvisited sectors) invalidates with notice, last stays null',
    withDirector((dir, hud) => {
      driveOn(dir, CENTER, CUT_LAP, 1); // 9 s > 5 s, only 7 sectors
      assert.equal(dir.laps, 1);
      assert.equal(dir.lastLap, null);
      assert.equal(dir.bestLap, null);
      assert.equal(dir.isDirty, false);
      assert.ok(dir.warnMessage.includes('Vuelta no válida'));
      assert.equal(dir.warnExpiry, dir.now + 3);
      assert.equal(hud.warn.hidden, false);
      assert.equal(hud.warn.textContent, dir.warnMessage);
    }),
  );

  it(
    'R2: below-minimum lap time (2.5 s) invalidates with notice',
    withDirector((dir, hud) => {
      driveOn(dir, CENTER, FULL_LAP, 0.25); // exactly 2.5 s, all sectors
      assert.equal(dir.laps, 1);
      assert.equal(dir.lastLap, null);
      assert.equal(dir.bestLap, null);
      assert.ok(dir.warnMessage.includes('Vuelta no válida'));
      assert.equal(hud.warn.hidden, false);
    }),
  );

  it(
    'R2: at-minimum lap time (exactly 5 s) invalidates — gate is strict `> 5`',
    withDirector((dir, hud) => {
      driveOn(dir, CENTER, FULL_LAP, 0.5); // exactly 5.0 s, all sectors
      assert.equal(dir.laps, 1);
      assert.equal(dir.lastLap, null);
      assert.equal(dir.bestLap, null);
      assert.ok(dir.warnMessage.includes('Vuelta no válida'));
      assert.equal(hud.warn.hidden, false);
    }),
  );

  it(
    'R3: teleport (dIdx > N/4) dirties the lap so the next crossing does not count',
    withDirector((dir, hud) => {
      driveOn(dir, CENTER, [40, 80, 120, 160, 200], 1);
      assert.equal(dir.isDirty, false);
      assert.equal(dir.progressUnits, 200);
      const p = CENTER[0]; // dIdx = -200, |dIdx| = 200 > 100
      dir.update(1, p.x, p.z, 30);
      assert.equal(dir.isDirty, true);
      assert.equal(dir.progressUnits, 200);
      // Finish the lap (crossing on the last update so the notice is live).
      driveOn(dir, CENTER, [40, 80, 120, 160, 200], 1);
      assert.equal(dir.laps, 1);
      assert.equal(dir.lastLap, null);
      assert.equal(dir.bestLap, null);
      assert.equal(dir.isDirty, false);
      assert.ok(dir.warnMessage.includes('Vuelta no válida'));
      assert.equal(hud.warn.hidden, false);
    }),
  );

  it(
    'R3: backward progress never advances the lap count',
    withDirector((dir) => {
      driveOn(dir, CENTER, rangeBack(0, N), 0.05, 30); // full loop backwards
      assert.equal(dir.progressUnits, -N);
      assert.equal(dir.laps, 0);
      assert.equal(dir.lastLap, null);
      assert.equal(dir.bestLap, null);
    }),
  );

  it(
    'R4: reset clears in-progress state but preserves recorded times',
    withDirector((dir, hud) => {
      driveOn(dir, CENTER, FULL_LAP, 2); // valid 20 s lap
      assert.equal(dir.lastLap, 20);
      assert.equal(dir.bestLap, 20);
      driveOn(dir, CENTER, [40, 80], 1); // partial in-progress lap
      driveOn(dir, CENTER, rangeBack(80, 70), 0.05, 30); // force wrong-way
      assert.equal(dir.isWrongWay, true);
      // Unwrapped progress keeps counting across laps: 400 (lap) + 80 − 70.
      assert.equal(dir.progressUnits, 410);
      dir.reset();
      assert.equal(dir.laps, 0);
      assert.equal(dir.progressUnits, 0);
      assert.equal(dir.sectorCount, 0);
      assert.equal(dir.isWrongWay, false);
      assert.equal(dir.isDirty, false);
      assert.equal(dir.now, dir.lapStartTime);
      assert.equal(dir.lastLap, 20);
      assert.equal(dir.bestLap, 20);
      assert.equal(dir.warnExpiry, 0);
      assert.equal(hud.warn.hidden, true);
      assert.equal(hud.lap.textContent, 'V0');
    }),
  );

  it(
    'R5: setTrack recalibrates and clears recorded times',
    withDirector((dir) => {
      driveOn(dir, CENTER, FULL_LAP, 2);
      assert.equal(dir.laps, 1);
      assert.equal(dir.lastLap, 20);
      dir.setTrack(LEGACY_ROADS.baja);
      assert.equal(dir.lastLap, null);
      assert.equal(dir.bestLap, null);
      assert.equal(dir.laps, 0);
      assert.equal(dir.progressUnits, 0);
      assert.equal(dir.sectorCount, 0);
      assert.equal(dir.isWrongWay, false);
      driveOn(dir, BAJA_PTS, FULL_LAP, 1); // full lap on the new circuit
      assert.equal(dir.laps, 1);
      assert.equal(dir.lastLap, 10);
      assert.equal(dir.bestLap, 10);
    }),
  );

  it(
    'R6: wrong-way triggers past −12 m above 5 km/h',
    withDirector((dir) => {
      driveOn(dir, CENTER, rangeBack(0, 2), 0.05, 30); // ~−10 m net: no warn
      assert.equal(dir.isWrongWay, false);
      driveOn(dir, CENTER, rangeBack(N - 2, 68), 0.05, 30); // ~−350 m net
      assert.equal(dir.isWrongWay, true);
    }),
  );

  it(
    'R6: no wrong-way at or below the 5 km/h gate despite sustained reverse',
    withDirector((dir) => {
      for (const speed of [5, 0]) {
        const fresh = freshDirector();
        try {
          driveOn(fresh.dir, CENTER, rangeBack(0, 70), 0.05, speed);
          assert.equal(fresh.dir.isWrongWay, false, `speed ${speed} km/h`);
        } finally {
          releaseHud(fresh.hud);
        }
      }
      void dir;
    }),
  );

  it(
    'R7: wrong-way clears once the car recovers past −2 m net',
    withDirector((dir) => {
      driveOn(dir, CENTER, rangeBack(0, 70), 0.05, 30);
      assert.equal(dir.isWrongWay, true);
      driveOn(dir, CENTER, rangeFwd((N - 70) % N, 70), 0.05, 30);
      assert.equal(dir.isWrongWay, false);
    }),
  );

  it('R8: non-finite and null times show the placeholder', () => {
    for (const v of [null, NaN, Infinity, -Infinity]) assert.equal(fmtTime(v), '—');
  });

  it('R9: finite times read m:ss.s', () => {
    const table: Array<[number, string]> = [
      [0, '0:00.0'],
      [5, '0:05.0'],
      [61.05, '1:01.0'],
      [65.25, '1:05.3'],
      [125.7, '2:05.7'],
      [0.05, '0:00.1'],
      [0.15, '0:00.1'],
      [9.95, '0:09.9'],
    ];
    for (const [t, want] of table) assert.equal(fmtTime(t), want, `fmtTime(${t})`);
  });

  it('R9: minute rollover keeps the tenth but changes the text', () => {
    assert.equal(fmtTime(59.99), '0:60.0');
    assert.equal(fmtTime(60), '1:00.0');
    assert.equal(fmtTime(119.99), '1:60.0');
    assert.equal(fmtTime(120), '2:00.0');
    // The minute is packed into the key so the guard follows the text.
    assert.notEqual(tenthKey(59.99), tenthKey(60));
    assert.notEqual(tenthKey(119.99), tenthKey(120));
  });

  it('R9: seconds pad flips at rest = 10', () => {
    assert.equal(fmtTime(9.99), '0:010.0');
    assert.equal(fmtTime(10), '0:10.0');
    assert.notEqual(tenthKey(9.99), tenthKey(10));
  });

  it('R9: .x5 tie boundaries agree between key and text', () => {
    for (const tie of [0.05, 0.15, 0.25, 2.25, 9.95, 10.05, 59.95]) {
      const pts = [tie - 0.002, tie - 0.001, tie, tie + 0.001, tie + 0.002].sort((a, b) => a - b);
      for (let i = 1; i < pts.length; i++) {
        const keyChanged = tenthKey(pts[i]) !== tenthKey(pts[i - 1]);
        const textChanged = fmtTime(pts[i]) !== fmtTime(pts[i - 1]);
        assert.equal(keyChanged, textChanged, `tie ${tie}: ${pts[i - 1]} → ${pts[i]}`);
      }
    }
  });

  it(
    'R10: displayed text changes exactly when the displayed tenth changes',
    withDirector((dir, hud) => {
      const DT = 0.001;
      const STEPS = 11000; // 11 s: crosses the rest<10 pad flip at 10 s
      let prevKey = tenthKey(0);
      let prevText = fmtTime(0);
      let transitions = 0;
      for (let i = 0; i < STEPS; i++) {
        dir.update(DT, CENTER[0].x, CENTER[0].z, 0);
        const current = dir.now - dir.lapStartTime;
        const key = tenthKey(current);
        const shown = hud.time.textContent;
        assert.equal(key !== prevKey, shown !== prevText, `stale/skipped digit at t=${current}`);
        assert.equal(shown, fmtTime(current), `stale digit at t=${current}`);
        if (shown !== prevText) transitions++;
        prevKey = key;
        prevText = shown;
      }
      assert.ok(transitions > 100, `expected >100 tenth transitions, saw ${transitions}`);
    }),
  );
});
