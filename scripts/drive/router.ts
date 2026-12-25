import { smooth } from '../../src/world/cocora/route';
import { hillHeight } from '../../src/world/drive/land';
import { ponds, streams } from '../../src/world/drive/water';
import { CurveIndex, newHit } from '../../src/world/drive/curve';
import { fbm } from './grid';
import { PLAN, START, TRACED } from './waypoints';

/** Search lattice: cells of 12 m, 16 headings. */
const CELL = 12, N = 460, X0 = -1900, Z0 = -3050;
const MOVES = [[1, 0], [2, 1], [1, 1], [1, 2], [0, 1], [-1, 2], [-1, 1], [-2, 1], [-1, 0], [-2, -1], [-1, -1], [-1, -2], [0, -1], [1, -2], [1, -1], [2, -1]] as const;
/** Sections keep this far apart [m]; the search leaves room for smoothing. */
const APART = 58;

const cellX = (x: number): number => Math.round((x - X0) / CELL), cellZ = (z: number): number => Math.round((z - Z0) / CELL);

export interface Leg { chapter: number; path: [number, number][] }

/** Finds the trail as one polyline per chapter. */
export function findRoute(): Leg[] {
  const height = new Float32Array(N * N), side = new Float32Array(N * N), wild = new Float32Array(N * N), crest = new Float32Array(N * N), wet = new Uint8Array(N * N);
  const near = new CurveIndex(streams.map((s) => s.curve), 26, 24), hit = newHit();
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
    const x = X0 + i * CELL, z = Z0 + j * CELL, e = 10, r = 70;
    height[k] = hillHeight(x, z);
    side[k] = Math.hypot(hillHeight(x + e, z) - hillHeight(x - e, z), hillHeight(x, z + e) - hillHeight(x, z - e)) / (2 * e);
    crest[k] = smooth((height[k] - (hillHeight(x + r, z) + hillHeight(x - r, z) + hillHeight(x, z + r) + hillHeight(x, z - r)) / 4 - 2) / 12);
    wild[k] = 0.5 + 0.8 * fbm(x, z, 190, 2, 33);
    near.nearest(x, z, hit);
    wet[k] = ponds.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius + 16) ? 3 : hit.curve < 0 ? 0 : hit.distance < 9 ? 2 : 1;
  }
  const taken = new Float32Array(N * N).fill(1e9), own = new Float32Array(N * N), legs: Leg[] = [], search = new Search();
  let from: readonly [number, number] = START, heading = 12;
  PLAN.forEach((plan, chapter) => {
    const path: [number, number][] = [], apart = plan.apart ?? APART;
    own.fill(1e9);
    // The chapter before is still close behind; the rest of the trail keeps its full distance.
    if (chapter > 0) mark(own, legs[chapter - 1].path.slice(0, -12));
    for (const to of plan.via) {
      if (to[2] === TRACED) {
        const [x, z] = path[path.length - 1];
        if (Math.hypot(to[0] - x, to[1] - z) > 1) heading = Math.round((Math.atan2(to[1] - z, to[0] - x) / (Math.PI / 8) + 16)) % 16;
        path.push([to[0], to[1]]);
        mark(own, path.slice(0, Math.max(0, path.length - 14)));
        from = [to[0], to[1]];
        continue;
      }
      const last = chapter === PLAN.length - 1 && to === plan.via[plan.via.length - 1];
      const states = search.run(cellZ(from[1]) * N + cellX(from[0]), heading, cellZ(to[1]) * N + cellX(to[0]), to[2] / CELL, last ? 12 : -1, (a, b, d, length) => {
        const g = (height[b] - height[a]) / length, steep = Math.abs(g);
        const [dx, dz] = MOVES[d], mid = a + Math.trunc(dz / 2) * N + Math.trunc(dx / 2), over = Math.max(0, steep - plan.grade) / 0.05, wall = Math.max(0, steep - plan.steepest) / 0.03;
        // Steep side slopes ask for deep cuts; a stream is worth crossing once, not following.
        return length * (1 + 0.55 * over * over + 5 * wall * wall + 1.6 * Math.max(0, side[b] - 0.25) ** 2 * 4 + plan.wander * Math.max(0, wild[b]) + 2.4 * (plan.crest ?? 0) * (1 - crest[b])
          + (wet[b] === 3 ? 40 : wet[b] === 2 || wet[mid] === 2 ? 30 : wet[b] === 1 && !plan.waterside ? 0.8 : 0) + 14 * smooth((APART - taken[b]) / 24) + 14 * smooth((apart - own[b]) / 16)
          // Never across itself.
          + (Math.min(taken[b], own[b], taken[mid], own[mid]) < CELL ? 200 : 0));
      }, plan.turn ?? 1);
      heading = states[states.length - 1] % 16;
      for (const s of states.slice(path.length > 0 || legs.length > 0 ? 1 : 0)) { const k = Math.floor(s / 16); path.push([X0 + (k % N) * CELL, Z0 + Math.floor(k / N) * CELL]); }
      from = path[path.length - 1];
      // Only what lies well behind counts as another section.
      mark(own, path.slice(0, Math.max(0, path.length - 9)));
    }
    if (chapter > 0) mark(taken, legs[chapter - 1].path);
    legs.push({ chapter, path });
  });
  return legs;
}

/** Distance from each cell to the trail so far, up to `APART`. */
function mark(taken: Float32Array, path: readonly (readonly [number, number])[]): void {
  const r = Math.ceil(APART / CELL);
  for (const [x, z] of path) {
    const i = cellX(x), j = cellZ(z);
    for (let q = Math.max(0, j - r); q <= Math.min(N - 1, j + r); q++) for (let p = Math.max(0, i - r); p <= Math.min(N - 1, i + r); p++) {
      taken[q * N + p] = Math.min(taken[q * N + p], Math.hypot(p - i, q - j) * CELL);
    }
  }
}

type Cost = (from: number, to: number, direction: number, length: number) => number;

/** A* over place and heading, so bends cost and reversing takes room. */
class Search {
  private readonly best = new Float32Array(N * N * 16);
  private readonly parent = new Int32Array(N * N * 16);
  private readonly stamp = new Int32Array(N * N * 16);
  private round = 0;

  run(start: number, heading: number, goal: number, within: number, arrive: number, cost: Cost, turn: number): number[] {
    const { best, parent, stamp } = this, round = ++this.round, gx = goal % N, gz = Math.floor(goal / N);
    const heap: [number, number][] = [];
    const push = (k: number, s: number): void => {
      let q = heap.length;
      heap.push([k, s]);
      while (q > 0 && heap[(q - 1) >> 1][0] > k) { heap[q] = heap[(q - 1) >> 1]; q = (q - 1) >> 1; }
      heap[q] = [k, s];
    };
    const pop = (): [number, number] => {
      const top = heap[0], end = heap.pop()!;
      if (heap.length > 0) {
        let q = 0;
        for (;;) {
          let m = 2 * q + 1;
          if (m >= heap.length) break;
          if (m + 1 < heap.length && heap[m + 1][0] < heap[m][0]) m++;
          if (heap[m][0] >= end[0]) break;
          heap[q] = heap[m]; q = m;
        }
        heap[q] = end;
      }
      return top;
    };
    const first = start * 16 + heading;
    best[first] = 0; parent[first] = -1; stamp[first] = round;
    push(0, first);
    while (heap.length > 0) {
      const [key, s] = pop(), k = Math.floor(s / 16), d0 = s % 16, i = k % N, j = Math.floor(k / N), at = best[s];
      if (Math.hypot(gx - i, gz - j) <= within && (arrive < 0 || Math.min((d0 - arrive + 16) % 16, (arrive - d0 + 16) % 16) <= 1)) {
        const path = [];
        for (let q = s; q >= 0; q = parent[q]) path.push(q);
        return path.reverse();
      }
      if (key > at + Math.hypot(gx - i, gz - j) * CELL + 1e-3) continue;
      for (let t = -3; t <= 3; t++) {
        const d = (d0 + t + 16) % 16, a = i + MOVES[d][0], b = j + MOVES[d][1];
        if (a < 1 || b < 1 || a >= N - 1 || b >= N - 1) continue;
        const to = b * N + a, length = Math.hypot(MOVES[d][0], MOVES[d][1]) * CELL, sum = at + cost(k, to, d, length) + turn * (3 * Math.abs(t) + 5 * t * t), n = to * 16 + d;
        if (stamp[n] === round && best[n] <= sum) continue;
        best[n] = sum; parent[n] = s; stamp[n] = round;
        push(sum + Math.hypot(gx - a, gz - b) * CELL, n);
      }
    }
    throw new Error('The trail cannot reach its next place');
  }
}
