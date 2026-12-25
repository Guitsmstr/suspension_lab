/**
 * One share of the full-lap proof; `drive-lap.mjs` runs all of them.
 * Arguments: the car, then `lap <chapter> [cruise]`, `rest` or `audit <share> <shares>`. Prints JSON.
 */
import type { CarId } from '../src/vehicle/cars';
import { CHAPTERS } from '../src/world/drive/chapters';
import { OBSTACLES, RESTS } from '../src/world/drive/features';
import { DRIVE_LENGTH } from '../src/world/drive/route';
import { DriveTerrain } from '../src/world/drive/terrain';
import { driveTrail, solidsAlong } from './drive-driver';
import { cross, escapes, tour } from './drive-obstacles';

declare const process: { argv: string[] };
const [car, job, first, second] = process.argv.slice(2) as [CarId, ...string[]], index = Number(first), terrain = new DriveTerrain();

if (job === 'lap') {
  const from = CHAPTERS[index].start, length = (CHAPTERS[index + 1]?.start ?? DRIVE_LENGTH) - from;
  const solids = solidsAlong(terrain, from - 20, length + 60), [a, b] = [0, 1].map(() => driveTrail(terrain, from, length, { car, solids, cruise: second === 'cruise' }));
  console.log(JSON.stringify({ name: CHAPTERS[index].name, length, ...a, same: JSON.stringify(a) === JSON.stringify(b) }));
} else if (job === 'rest') {
  console.log(JSON.stringify(RESTS.map((r) => { const { mean, shake, jolt } = tour(terrain, r, car); return { ...r, mean, shake, jolt }; })));
} else {
  const share = OBSTACLES.filter((_, i) => i % Number(second) === index);
  console.log(JSON.stringify(share.map((ob) => {
    const trapped: string[] = [], solids = solidsAlong(terrain, ob.start - 20, ob.end - ob.start + 50);
    const runs = { '4H': cross(terrain, ob, { car, solids }), '4L': cross(terrain, ob, { car, mode: 2, solids }), '2H': cross(terrain, ob, { car, mode: 0, solids }), hard: cross(terrain, ob, { car, mode: 2, line: 'hard', solids }) };
    const spots = Object.values(runs).flatMap((r) => r.crossings.map((c) => c.worst));
    for (let s = ob.start + 1; s < ob.end; s += 1.5) for (const o of [-1, 0, 1]) spots.push([s, o]);
    for (const [s, o] of spots) if (escapes(terrain, s, o, car) === null) trapped.push(`${s.toFixed(1)}/${o.toFixed(1)}`);
    return { start: ob.start, kind: ob.kind, stuck: Object.entries(runs).filter(([, r]) => !r.passed).map(([mode]) => mode), spots: spots.length, trapped, knocks: Object.values(runs).reduce((n, r) => n + r.knocks.length, 0) };
  })));
}
