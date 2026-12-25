import { lattice, smooth } from '../cocora/route';
import { CHAPTERS, chapterAt } from './chapters';
import { BARK, EARTH, PIT, STONE, type Lump } from './lumps';
import { OBSTACLES, RESTS, type Obstacle } from './obstacles';
import { DRIVE_LENGTH, fords, trailHalfWidth } from './route';
import { GAUGE, LINE } from './shapes';

/** Separate things to draw and collide with: they narrow a line or lie beside it. */
export interface LooseObject {
  /** Centre, in trail coordinates [m]. */
  readonly s: number;
  readonly o: number;
  /** Radius of a boulder, length of a log [m]. A log lies along the trail. */
  readonly size: number;
  readonly kind: 'boulder' | 'log';
}

type Dice = (from: number, to: number) => number;
/** Repeatable random numbers; one row of the lattice per seed. */
function dice(seed: number): Dice {
  let i = 0;
  return (from, to) => from + (to - from) * lattice(i++, seed * 101 + 7);
}

const TURN = 2 * Math.PI;

/**
 * Highest stone of a half width. A tyre rolls over what is shorter than its
 * footprint, but the wheel here touches at one point, so small stones stay
 * almost flush and only large ones stand up.
 */
const lowest = (wide: number): number => wide * (0.08 + 0.36 * smooth((wide - 0.12) / 0.22));

function stone(roll: Dice, s: number, o: number, radius: number, height: number, round = false): Lump {
  const wide = Math.max(0.1, radius * roll(round ? 0.75 : 0.55, 1));
  return {
    // Small ones are worn round; only large ones keep a flat top with steep sides.
    s, o, height: Math.min(height, lowest(wide)), made: STONE, turn: roll(0, TURN), long: Math.max(radius, wide), wide, flat: 1.1 + (round ? 0 : roll(0, 1) * Math.min(1, radius / 0.45)),
    leanLong: roll(-0.4, 0.4), leanWide: roll(-0.35, 0.35), lobes: round ? 0 : roll(-0.22, 0.22),
  };
}

interface Bed { /** Stones tried per square metre. */ density: number; radius: readonly [number, number]; /** Higher makes big ones rarer. */ rare: number; tall: readonly [number, number]; highest: number; round?: boolean }

/** Stones side by side, large and small mixed; only small ones lie on the easy line. */
function bed(ob: Obstacle, roll: Dice, b: Bed, out: Lump[]): void {
  const reach = ob.half + 0.7, first = out.length, tries = Math.round((ob.end - ob.start) * 2 * reach * b.density);
  for (let i = 0; i < tries; i++) {
    const s = roll(ob.start + 1.2, ob.end - 1.2), o = roll(-reach, reach), big = roll(0, 1) ** b.rare;
    const radius = b.radius[0] + (b.radius[1] - b.radius[0]) * big, height = Math.min(b.highest, radius * roll(b.tall[0], b.tall[1]));
    const near = Math.min(1, (s - ob.start) / 5, (ob.end - s) / 5);
    if (ob.side !== 0 && o * ob.side < 0.2 && height > 0.06) continue;
    let free = true;
    for (let k = first; k < out.length && free; k++) free = Math.hypot(out[k].s - s, out[k].o - o) > 0.8 * (out[k].long + radius);
    if (free) out.push(stone(roll, s, o, radius, height * (0.55 + 0.45 * near), b.round));
  }
}

const hole = (roll: Dice, s: number, o: number, long: number, wide: number, depth: number, flat: number): Lump => ({
  s, o, turn: roll(-0.12, 0.12), long, wide, height: -depth, flat, lobes: roll(-0.15, 0.15), made: PIT,
});

/** Stones, wood and holes of one obstacle. */
function furnish(ob: Obstacle, out: Lump[], loose: LooseObject[]): void {
  const roll = dice(ob.seed), size = ob.size, length = ob.end - ob.start;
  const boulder = (s: number, side: number, inner: number): void => { const r = roll(0.35, 0.75); loose.push({ s, o: side * (inner + r), size: r, kind: 'boulder' }); };
  switch (ob.kind) {
    case 'crossed': {
      // A wheelbase apart, so one front and the opposite rear wheel hang together.
      const count = Math.floor((length - 4) / 2.25) + 1, from = ob.start + (length - (count - 1) * 2.25) / 2, flip = ob.seed % 2 === 0 ? 1 : -1;
      for (let i = 0; i < count; i++) {
        const s = from + i * 2.25 + roll(-0.07, 0.07), side = i % 2 === 0 ? flip : -flip, c = ob.side * LINE;
        out.push(hole(roll, s, c + side * (GAUGE + roll(-0.03, 0.06)), roll(1.05, 1.25), roll(0.56, 0.68), 0.29 * size * roll(0.92, 1.08), 1.5));
        // Spinning wheels dragged the soil out of it, and rain ran in from the edge.
        out.push(hole(roll, s + roll(0.7, 1.1) * (roll(0, 1) < 0.5 ? -1 : 1), c + side * (GAUGE + roll(-0.15, 0.2)), roll(0.7, 1.1), roll(0.35, 0.5), 0.09 * size, 1));
        if (roll(0, 1) < 0.5) out.push(hole(roll, s + roll(-0.4, 0.4), c + side * (GAUGE + roll(0.7, 1)), roll(0.4, 0.7), roll(0.5, 0.8), 0.10 * size, 1));
        out.push({ s: s + roll(-0.15, 0.15), o: c - side * (GAUGE + 0.05), turn: roll(-0.3, 0.3), long: roll(0.8, 1), wide: roll(0.5, 0.65), height: 0.09 * size, leanWide: roll(-0.3, 0.3), lobes: roll(-0.2, 0.2), made: EARTH });
      }
      break;
    }
    case 'stones':
      bed(ob, roll, { density: 3.2, radius: [0.13, 0.58], rare: 2.6, tall: [0.26, 0.46], highest: 0.17 * size }, out);
      for (let s = ob.start + 3; s < ob.end; s += roll(7, 15)) boulder(s, roll(0, 1) < 0.5 ? -1 : 1, ob.half + 0.35);
      break;
    case 'ledges':
      bed(ob, roll, { density: 0.8, radius: [0.10, 0.32], rare: 2, tall: [0.25, 0.4], highest: 0.09 * size }, out);
      for (const side of [-1, 1]) boulder(ob.start + roll(1, 4), side, ob.side === 0 ? 1.75 : ob.half + 0.2);
      break;
    case 'slabs': {
      // Broken plates of one bed of rock: all lean and point much the same way.
      const grain = roll(-0.9, 0.9), lean = roll(-0.4, 0.4), first = out.length;
      for (let i = 0; i < length * 5; i++) {
        const s = roll(ob.start + 2, ob.end - 2), o = roll(-ob.half, ob.half), long = 0.45 + 1.25 * roll(0, 1) ** 1.3, easy = o * ob.side < 0;
        if (out.slice(first).some((l) => Math.hypot(l.s - s, l.o - o) < 0.68 * (l.long + long))) continue;
        out.push({
          s, o, turn: grain + roll(-0.35, 0.35), long, wide: long * roll(0.55, 0.9), height: size * (easy ? 0.4 : 1) * Math.min(1, 0.5 + long / 2) * roll(0.09, 0.19),
          flat: roll(2, 3.4), leanLong: lean + roll(-0.25, 0.25), leanWide: roll(-0.4, 0.4), lobes: roll(-0.24, 0.24), made: STONE,
        });
      }
      boulder(ob.start + roll(2, 6), roll(0, 1) < 0.5 ? -1 : 1, ob.half + 0.2);
      break;
    }
    case 'cobbles': bed(ob, roll, { density: 11, radius: [0.12, 0.62], rare: 2.4, tall: [0.2, 0.32], highest: 0.11 * size, round: true }, out); break;
    case 'roots': {
      // Each tree beside the trail sends a fan of roots across.
      for (let s = ob.start + 2; s < ob.end - 2; s += roll(2.2, 3.6)) {
        const side = roll(0, 1) < 0.5 ? -1 : 1, count = Math.floor(roll(2, 4.99));
        for (let i = 0; i < count; i++) {
          const long = roll(0.8, 1.7), turn = side * (-Math.PI / 2 + roll(-0.75, 0.75)), wide = roll(0.13, 0.21), base = side * (ob.half + 0.3), at = s + roll(-0.7, 0.7);
          out.push({ s: at + Math.cos(turn) * long, o: base + Math.sin(turn) * long, turn, long, wide, height: size * wide * roll(0.4, 0.62), leanLong: -0.55, bend: roll(-0.3, 0.3), rod: true, flat: 1.3, made: BARK });
        }
      }
      break;
    }
    case 'logs': {
      const count = Math.floor((length - 4) / 3.4) + 1, pitch = (length - 4) / count;
      for (let i = 0; i < count; i++) {
        const s = ob.start + 2 + (i + 0.5) * pitch + roll(-0.3, 0.3), thick = size * roll(0.11, 0.155);
        // Half buried; the thin end points at the easy line.
        out.push({ s, o: roll(-0.3, 0.3), turn: Math.PI / 2 + roll(-0.22, 0.22), long: ob.half + roll(0.1, 0.5), wide: roll(0.23, 0.30), height: thick, leanLong: ob.side === 0 ? roll(-0.25, 0.25) : 0.5 * ob.side, bend: roll(-0.15, 0.15), rod: true, flat: 1.1, made: BARK });
        // Wheels dig a dip before and after it.
        for (const side of [-1, 1]) out.push(hole(roll, s + side * 0.75, side * GAUGE, 0.6, 0.42, 0.05, 1));
      }
      loose.push({ s: ob.start + roll(2, 6), o: (roll(0, 1) < 0.5 ? -1 : 1) * (ob.half + roll(0.9, 1.4)), size: roll(1.8, 3.2), kind: 'log' });
      break;
    }
    case 'potholes':
      for (let s = ob.start + 1.5; s < ob.end - 1.5; s += roll(0.5, 1.4)) {
        const r = 0.22 + 0.62 * roll(0, 1) ** 1.6;
        out.push(hole(roll, s, roll(-ob.half + 0.4, ob.half - 0.4), r, r * roll(0.7, 1), size * r * roll(0.12, 0.23), roll(0.8, 1.2)));
      }
      break;
    case 'gully':
      // The water left the stones it could not carry in the bed.
      for (let i = 0; i < length * 0.9; i++) {
        const r = roll(0.08, 0.2);
        out.push(stone(roll, roll(ob.start + 2, ob.end - 2), ob.side === 0 ? roll(-1.6, 1.6) : ob.side * roll(0.9, 1.8), r, r * roll(0.25, 0.4)));
      }
      if (ob.side !== 0) boulder(ob.start + roll(3, 8), ob.side, ob.half + 0.7);
      break;
    case 'moor':
      // Tussocks crowd in from both edges.
      for (let i = 0; i < length * 1.6; i++) {
        const r = roll(0.16, 0.34);
        out.push({ s: roll(ob.start + 1, ob.end - 1), o: (i % 2 === 0 ? -1 : 1) * roll(1.45, ob.half + 0.6), turn: roll(0, TURN), long: r, wide: r * roll(0.7, 1), height: r * roll(0.25, 0.42), lobes: roll(-0.2, 0.2), made: EARTH });
      }
      break;
    case 'mud': case 'ditch':
      for (let i = 0; i < length * 0.25; i++) { const r = roll(0.09, 0.2); out.push(stone(roll, roll(ob.start + 1, ob.end - 1), roll(-ob.half, ob.half), r, r * 0.3)); }
      break;
    case 'sideslope': case 'ripples': break;
  }
}

/** Mean distance between the small irregularities of each chapter [m]. */
const PACE = [20, 15, 10, 11, 16, 14, 11, 18];
const WOODED = [false, true, false, true, false, false, true, false];

/**
 * Single stones, holes, roots and rills between the obstacles, so no stretch is
 * a road. On the long rests they are fewer, longer and lower, and stones lie
 * clear of the wheel tracks, where traffic would have pushed them.
 */
function litter(out: Lump[]): void {
  const roll = dice(977);
  let next = 0, rest = 0;
  for (let s = 26; s < DRIVE_LENGTH - 12; ) {
    const chapter = chapterAt(s), half = trailHalfWidth(s), side = roll(0, 1) < 0.5 ? -1 : 1, pick = roll(0, 1);
    while (next < OBSTACLES.length && OBSTACLES[next].end + 4 < s) next++;
    const free = (next === OBSTACLES.length || s < OBSTACLES[next].start - 4) && !fords.some((f) => Math.abs(f.s - s) < 22)
      && !CHAPTERS[chapter].spawns.some((p) => Math.abs(p - s) < 6);
    while (rest < RESTS.length && RESTS[rest].end < s) rest++;
    const calm = rest < RESTS.length && s > RESTS[rest].start + 15 && s < RESTS[rest].end - 25, low = calm ? 0.5 : 1, long = calm ? 1.7 : 1;
    if (free && pick < 0.36) {
      for (let i = 0; i < 3; i++) { const r = roll(0.12, 0.32); out.push(stone(roll, s + roll(-1, 1), side * (calm ? (i === 0 ? roll(0, 0.25) : roll(1.3, half + 0.3)) : roll(0.2, half)), r, Math.min(0.08, r * roll(0.25, 0.4)))); }
    } else if (free && pick < 0.68) {
      for (let i = 0; i < 2; i++) { const r = roll(0.35, 0.7); out.push(hole(roll, s + 1.6 * long * i, side * roll(0.45, 1), r * long, r * roll(0.65, 0.95), low * roll(0.04, 0.09), calm ? 1 : 1.2)); }
    } else if (free && pick < 0.84 && WOODED[chapter]) {
      const reach = calm ? roll(0.7, 1) : roll(0.9, 1.6), wide = roll(0.13, 0.19);
      out.push({ s, o: side * (half + 0.3 - reach), turn: side * (-Math.PI / 2 + roll(-0.5, 0.5)), long: reach, wide, height: 0.4 * low * wide, leanLong: -0.5, bend: roll(-0.3, 0.3), rod: true, flat: 1.3, made: BARK });
    } else if (free) {
      out.push({ s, o: roll(-0.4, 0.4), turn: Math.PI / 2 + roll(-0.45, 0.45), long: half, wide: long * roll(0.5, 0.8), height: -low * roll(0.05, 0.1), leanLong: roll(-0.4, 0.4), bend: roll(-0.35, 0.35), rod: true, made: PIT });
    }
    s += (calm ? 1.6 : 1) * PACE[chapter] * roll(0.5, 1.5);
  }
}

export function scatter(): { lumps: Lump[]; loose: LooseObject[] } {
  const lumps: Lump[] = [], loose: LooseObject[] = [];
  for (const ob of OBSTACLES) furnish(ob, lumps, loose);
  litter(lumps);
  return { lumps, loose };
}
