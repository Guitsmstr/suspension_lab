import { LOOSE_OBJECTS, OBSTACLES, obstacleAt } from '../src/world/drive/features';
import { DRIVE_LENGTH, drivePoint, wrapDistance } from '../src/world/drive/route';
import { SPECIES } from '../src/world/drive/species';
import { DriveTerrain } from '../src/world/drive/terrain';
import { plantCell, plantSolids } from '../src/world/drive/cells';
import { SPANS, fenceSpan } from '../src/world/drive/fences';
import { DT, cellsAlong, park, place, solidsAlong, spot } from './drive-driver';
import { CLEAR, cross } from './drive-obstacles';

type Report = (name: string, pass: boolean, details: string) => void;

/** Obstacles with loose boulders or logs that the gate drives past; `drive-lap.mjs` does them all. */
const PAST = [3840, 7970, 10150, 12700, 15650];

/** What stands along the whole lap: nothing scattered on the trail, and the rocks of an obstacle leave its way free. */
function checkClear(terrain: DriveTerrain, report: Report): void {
  const q = spot(), wrong: string[] = [];
  let solids = 0, flank = 0;
  for (const [i, j] of cellsAlong(0, DRIVE_LENGTH)) for (const p of plantCell(terrain, i, j)) for (const c of plantSolids([p])) {
    solids++;
    terrain.project(c.x, c.z, q);
    if (q.span < 0) continue;
    const from = Math.sqrt(q.distanceSq) - c.radius;
    if (from >= q.halfWidth) continue;
    const { s, o } = q, loose = LOOSE_OBJECTS.some((l) => Math.abs(l.s - s) < 2 && Math.abs(l.o - o) < 1);
    if (loose && obstacleAt(s) >= 0 && from >= CLEAR) flank++;
    else wrong.push(`${SPECIES[p.species].id} at ${s.toFixed(0)}/${o.toFixed(1)}`);
  }
  let posts = 0;
  for (let k = 0; k < SPANS; k++) for (const p of fenceSpan(terrain, k)) {
    posts++;
    terrain.project(p.x, p.z, q);
    // Clear of this stretch, and of any other that passes near.
    if (q.span < 0 || Math.sqrt(q.distanceSq) < q.halfWidth + 1.5) wrong.push(`post at ${q.s.toFixed(0)}`);
  }
  report('Drive: nothing solid stands on the trail', posts > 2000 && solids > 50000 && wrong.length === 0, wrong.length > 0 ? wrong.slice(0, 8).join('; ') : `${solids} solids and ${posts} fence posts along the lap; ${flank} belong to rocks that flank an obstacle and leave its way free`);
}

/** Each loose object stops a car aimed at it; and a car on either line of its obstacle never touches it. */
function checkLoose(terrain: DriveTerrain, report: Report): void {
  // On the bare land, where no obstacle holds the car back before it gets there.
  const bare = new DriveTerrain(false);
  const missed = LOOSE_OBJECTS.filter(({ s, o }) => {
    const aim = drivePoint(s, o, place()), v = park(bare, s - 6, 0, 1, solidsAlong(bare, wrapDistance(s - 20), 40), aim);
    for (let i = 0; i < 5 / DT; i++) {
      v.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
      if (v.takeImpact() > 0) return false;
    }
    return true;
  });
  report('Drive: loose boulders and logs stop a car', missed.length === 0, missed.length > 0 ? missed.map((l) => `${l.kind} at ${l.s.toFixed(0)}`).join('; ') : `${LOOSE_OBJECTS.length} tried`);

  const runs = PAST.flatMap((start) => {
    const ob = OBSTACLES.find((o) => o.start === start)!, solids = solidsAlong(terrain, start - 12, ob.end - start + 30);
    return (['easy', 'hard'] as const).map((line) => ({ ob, line, trip: cross(terrain, ob, { line, mode: 2, solids }) }));
  });
  const bad = runs.filter(({ trip }) => !trip.passed || trip.knocks.length > 0);
  report('Drive: both lines of an obstacle pass its loose objects untouched', bad.length === 0, bad.length > 0 ? bad.map(({ ob, line }) => `${ob.start} ${line}`).join('; ') : `${runs.length} crossings`);
}

export function runDriveWorld(report: Report): void {
  const terrain = new DriveTerrain();
  checkClear(terrain, report);
  checkLoose(terrain, report);
}
