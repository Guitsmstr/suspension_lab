import { lattice, smooth, valueNoise } from '../cocora/route';
import type { Obstacle } from './obstacles';

/** Ground of each obstacle without its stones, wood and holes. Everything here is C1 and allocation-free. */

/** Half the gauge of the wheel tracks, and offset of each of two lines side by side [m]. */
export const GAUGE = 0.71, LINE = 1.02;

const bump = (d: number, half: number): number => smooth(1 - (d < 0 ? -d : d) / half);
const rough = (s: number, o: number, long: number, seed: number): number => valueNoise(s / long + seed * 7.3, o / (0.8 * long) + seed) - 0.5;

/** Full inside, zero at both ends of the obstacle. */
export function ends(ob: Obstacle, s: number): number {
  return smooth((s - ob.start) / 2.4) * smooth((ob.end - s) / 2.4);
}

/** Full on the trail and just beside it, zero before the shoulder ends. */
export function edges(ob: Obstacle, o: number): number {
  return smooth((ob.half + 1.15 - (o < 0 ? -o : o)) / 1);
}

/** Share of the plain trail's wheel tracks that the obstacle leaves. */
export function tracksLeft(ob: Obstacle, s: number): number {
  return ob.kind === 'sideslope' || ob.kind === 'potholes' || ob.kind === 'ripples' || ob.kind === 'gully' ? 1 : 1 - 0.8 * ends(ob, s);
}

/** 1 on the hard line, 0 on the easy one. */
export function hardness(ob: Obstacle, o: number): number {
  return ob.side === 0 ? 1 : smooth((o * ob.side + 0.35) / 0.7);
}

/**
 * Pair of wheel tracks around `c`, 1 deep. The clay they squeeze up stands
 * outside them; between them axles have scraped it low.
 */
function tracks(o: number, c: number): number {
  const side = o - c, d = (side < 0 ? -side : side) - GAUGE;
  return -smooth((0.42 - (d < 0 ? -d : d)) / 0.32) + 0.5 * bump(d - 0.6, 0.3) - 0.25 * smooth(-d / 0.4);
}

const MUD_DEPTH = 0.12;
/** Depth of the tracks of a mud stretch on the line around `c`, in metres. */
function mudTracks(ob: Obstacle, s: number, o: number): number {
  const deep = MUD_DEPTH * ob.size * (0.55 + 0.9 * valueNoise(s / 4.3, ob.seed)), wander = (valueNoise(s / 5.7, ob.seed + 31) - 0.5) * 0.44;
  // In a deep pit nobody has scraped the ridge between the tracks on the hard line: axles hang on it.
  const hard = ob.side * LINE + 0.5 * wander, ridge = ob.size > 1.2 ? 0.22 * (ob.size - 1.1) * bump(o - hard, 0.5) : 0;
  if (ob.side === 0) return deep * tracks(o, wander);
  return ridge + deep * (1.15 * tracks(o, hard) + 0.4 * tracks(o, -ob.side * LINE - 0.5 * wander));
}

function mud(ob: Obstacle, s: number, o: number): number {
  return mudTracks(ob, s, o) + (rough(s, o, 1.7, ob.seed) * 0.09 + rough(s, o, 0.6, ob.seed + 3) * 0.035) * ob.size;
}

/** Offset of a washout's bed from the centreline. */
function gullyBed(ob: Obstacle, s: number): number {
  const wander = (valueNoise(s / 5.1, ob.seed) - 0.5) * 0.9 + (valueNoise(s / 1.3, ob.seed + 5) - 0.5) * 0.24;
  if (ob.side !== 0) return ob.side * (1.35 + 0.6 * wander);
  const t = (s - ob.start) / (ob.end - ob.start);
  return (ob.seed % 2 === 0 ? 1 : -1) * (2 * smooth(t) - 1) * (ob.half + 0.3) + wander;
}

/** 1 in the bed of the washout, 0 beyond its rim; the walls are uneven. */
function gullyCut(ob: Obstacle, s: number, o: number): number {
  const wide = Math.max(1, ob.size) * (0.30 + 0.30 * valueNoise(s / 2.7, ob.seed + 9)) + 0.16 * rough(s, o, 0.7, ob.seed), d = o - gullyBed(ob, s);
  return smooth(1.55 - (d < 0 ? -d : d) / wide);
}

function gully(ob: Obstacle, s: number, o: number): number {
  const deep = 0.32 * ob.size * (0.6 + 0.7 * valueNoise(s / 3.4, ob.seed + 17));
  // Rills run beside it and join it; the ground leans towards it.
  const rill = bump(o - gullyBed(ob, s) * 0.25 + 1.1 * rough(s, 0, 4, ob.seed + 2), 0.38);
  return -deep * gullyCut(ob, s, o) - 0.05 * ob.size * rill + rough(s, o, 1.2, ob.seed) * 0.06;
}

/** Distance along the trail from the middle of the nearest drain; `part` tells its number. */
function drain(ob: Obstacle, s: number, o: number): number {
  const count = ob.end - ob.start > 13 ? 2 : 1, pitch = (ob.end - ob.start) / count;
  const skew = (lattice(ob.seed, 3) - 0.5) * 0.7, u = s - ob.start + skew * o + 0.7 * (valueNoise(o * 0.9 + 20, ob.seed) - 0.5);
  const i = Math.max(0, Math.min(count - 1, Math.floor(u / pitch)));
  return u - (i + 0.5) * pitch;
}

function ditch(ob: Obstacle, s: number, o: number): number {
  const d = drain(ob, s, o), far = d < 0 ? -d : d, down = -d * ob.climb;
  const deep = ob.size * (0.22 + 0.07 * (valueNoise(o * 0.8, ob.seed + 4) - 0.5));
  return -deep * smooth((1.3 - far) / 1.05) + 0.07 * ob.size * bump(down - 1.6, 0.65) + rough(s, o, 0.9, ob.seed) * 0.04;
}

/** Rock steps: a short riser, then a tread that gives the height back. */
function ledges(ob: Obstacle, s: number, o: number): number {
  const count = Math.round((ob.end - ob.start) / 4.4), pitch = (ob.end - ob.start) / count;
  const skew = (lattice(ob.seed, 5) - 0.5) * 0.5, u = (s - ob.start + skew * o + 1.5 * (valueNoise(o * 0.7 + 9, s / 8 + ob.seed) - 0.5) + 0.10 * (valueNoise(o * 3.1, ob.seed + 1) - 0.5)) / pitch + 0.6 * (valueNoise(s / 6.5, ob.seed + 11) - 0.5);
  const i = Math.floor(u), t = ob.climb > 0 ? u - i : 1 - u + i, hard = hardness(ob, o);
  const riser = (0.07 + 0.05 * lattice(i, ob.seed + 2)) + 0.24 * (1 - hard), tall = ob.size * (0.14 + 0.07 * lattice(i, ob.seed)) * (ob.side === 0 ? 1 : 0.55 + 0.7 * hard);
  return tall * (smooth(t / riser) - smooth((t - riser) / (1 - riser))) + rough(s, o, 0.8, ob.seed) * 0.05 + rough(s, o, 2.1, ob.seed + 6) * 0.07;
}

/** Leans the bed; flat again beyond the trail. */
function sideslope(ob: Obstacle, s: number, o: number): number {
  const x = Math.max(-1, Math.min(1, o / 3));
  return -ob.side * 0.24 * ob.size * 2 * x * (1.5 - 0.5 * x * x) + rough(s, o, 1.4, ob.seed) * 0.05;
}

function ripples(ob: Obstacle, s: number, o: number): number {
  const phase = s / 0.95 + 1.3 * valueNoise(s / 2.6 + ob.seed, o / 1.5);
  return 0.034 * ob.size * Math.sin(2 * Math.PI * phase) * (0.25 + 0.75 * valueNoise(s / 5, o / 1.1 + ob.seed));
}

function moor(ob: Obstacle, s: number, o: number): number {
  return (rough(s, o, 2.7, ob.seed) * 0.26 + rough(s, o, 0.9, ob.seed + 8) * 0.06) * ob.size + 0.045 * ob.size * tracks(o, (valueNoise(s / 6, ob.seed) - 0.5) * 0.5);
}

/** Height of the obstacle's ground over the plain bed [m]. */
export function groundShape(ob: Obstacle, s: number, o: number): number {
  const fade = ends(ob, s) * edges(ob, o);
  if (fade <= 0) return 0;
  switch (ob.kind) {
    case 'mud': return fade * mud(ob, s, o);
    case 'gully': return fade * gully(ob, s, o);
    case 'ditch': return fade * ditch(ob, s, o);
    case 'ledges': return fade * ledges(ob, s, o);
    case 'sideslope': return fade * sideslope(ob, s, o);
    case 'ripples': return fade * ripples(ob, s, o);
    case 'moor': return fade * moor(ob, s, o);
    case 'stones': return fade * (rough(s, o, 1.9, ob.seed) * 0.15 + rough(s, o, 0.6, ob.seed + 4) * 0.02) * ob.size;
    case 'crossed': case 'slabs': case 'roots': case 'logs': return fade * rough(s, o, 1.3, ob.seed) * 0.07;
    case 'potholes': return fade * rough(s, o, 1.1, ob.seed) * 0.05;
    // Only upwards: the fords are deep enough.
    case 'cobbles': return fade * ((rough(s, o, 2.3, ob.seed) + 0.5) * 0.10 + (rough(s, o, 1.1, ob.seed + 2) + 0.5) * 0.04);
  }
}

/** What the ground of an obstacle is made of, as shares in [0, 1]. */
export interface FeatureSoil {
  /** Bare firm earth. */
  clay: number;
  /** Gravel and small loose stones. */
  stones: number;
  /** Solid stone: boulder tops, ledges and slabs. */
  rock: number;
  bark: number;
  /** Water in the ground, from damp to puddles. */
  wet: number;
  /** Deep soft clay or peat. */
  mud: number;
}

/** Soil of the obstacle's ground; stones, wood and puddles come on top. */
export function groundSoil(ob: Obstacle, s: number, o: number, out: FeatureSoil): void {
  const patch = valueNoise(s / 1.4 + ob.seed, o / 1.1), fade = smooth(2.2 * ends(ob, s) * edges(ob, o) - 0.9 * patch);
  let mudShare = 0, stones = 0.3, wet = 0.2, rock = 0;
  switch (ob.kind) {
    case 'mud': {
      const low = Math.max(0, -mudTracks(ob, s, o)) / (MUD_DEPTH * ob.size);
      mudShare = ob.side === 0 ? 1 : 0.55 + 0.45 * hardness(ob, o);
      wet = 0.45 + 0.5 * smooth(low - 0.25);
      stones = 0;
      break;
    }
    case 'moor': mudShare = 0.6 + 0.4 * smooth((patch - 0.25) * 3); wet = 0.45 + 0.45 * smooth((0.45 - valueNoise(s / 2.7 + ob.seed * 7.3, o / 2.16 + ob.seed)) * 5); stones = 0; break;
    case 'gully': { const cut = gullyCut(ob, s, o); stones = 0.2 + 0.6 * cut * smooth(patch * 2 - 0.4); wet = 0.2 + 0.5 * cut; break; }
    case 'ditch': { const d = drain(ob, s, o); wet = 0.25 + 0.65 * bump(d, 1.1); stones = 0.15 + 0.4 * bump(d, 1.1) * patch; break; }
    case 'ledges': rock = smooth((patch - 0.12) * 5); stones = 0.7; wet = 0.12; break;
    case 'stones': stones = 0.5 + 0.4 * patch; wet = 0.12; break;
    case 'slabs': stones = 0.6; wet = 0.2; break;
    case 'cobbles': stones = 0.9; wet = 0.3; break;
    case 'roots': case 'logs': stones = 0.05; wet = 0.35 + 0.3 * patch; break;
    case 'crossed': stones = 0.15 + 0.25 * patch; wet = 0.25; break;
    case 'potholes': case 'ripples': case 'sideslope': stones = 0.25 + 0.3 * patch; wet = 0.15; break;
  }
  const firm = fade * (1 - mudShare) * (1 - rock);
  out.mud = fade * mudShare;
  out.rock = fade * rock;
  out.stones = firm * stones;
  out.clay = firm * (1 - stones);
  out.bark = 0;
  out.wet = fade * wet;
}
