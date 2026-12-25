/**
 * The running water of the Paseo del Cocora around a listener. A grid over the
 * streams keeps the cost the same anywhere on the 28 km; falls sound louder.
 */
import { FALL_RUN, streamLevel, streams } from '../world/drive/water';
import { smooth } from '../world/cocora/route';
import { FADE_TO, hearInto, type StreamHearer, type WaterSource } from './streamField';

/** Spacing of the sources along a stream [m]. */
const STEP = 4;
const CELL = 32;
/** Metres of white water a fall counts for, per metre of drop. */
const FALL_WEIGHT = 9;
const STRIDE = 4096;

const sources: WaterSource[] = [];
for (const stream of streams) {
  const { curve, falls } = stream, at = { x: 0, z: 0, yaw: 0 };
  const add = (s: number, rapid: number, length: number): void => {
    curve.point(s, 0, at);
    sources.push({ x: at.x, y: streamLevel(stream, s), z: at.z, rapid, length });
  };
  for (let s = 0; s < curve.length; s += STEP) {
    const grade = streamLevel(stream, s) - streamLevel(stream, s + 1);
    add(s, smooth((grade - 0.03) / 0.12), STEP);
  }
  for (const fall of falls) add(fall.s + FALL_RUN, 1, FALL_WEIGHT * fall.drop);
}

/** For every square of ground, the sources that can be heard from it. */
const cells = new Map<number, number[]>();
const cellKey = (i: number, j: number): number => i * STRIDE + j;
sources.forEach((source, id) => {
  const reach = FADE_TO + CELL * Math.SQRT1_2;
  for (let i = Math.floor((source.x - reach) / CELL); i <= Math.floor((source.x + reach) / CELL); i++) {
    for (let j = Math.floor((source.z - reach) / CELL); j <= Math.floor((source.z + reach) / CELL); j++) {
      if (Math.hypot((i + 0.5) * CELL - source.x, (j + 0.5) * CELL - source.z) > reach) continue;
      const list = cells.get(cellKey(i, j));
      if (list) list.push(id);
      else cells.set(cellKey(i, j), [id]);
    }
  }
});

const NONE: readonly number[] = [];

/** Sources a query may visit at most. */
export const loopSourcesPerQuery = Math.max(...Array.from(cells.values(), (list) => list.length));

export const loopEarsInto: StreamHearer = (x, y, z, rightX, rightZ, out) => {
  const near = cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? NONE;
  hearInto(sources, near, x, y, z, rightX, rightZ, out);
  // A fall close by may add up to more than the loudest stream: hold it there.
  out.brookLeft = Math.min(1, out.brookLeft);
  out.brookRight = Math.min(1, out.brookRight);
  out.rapidLeft = Math.min(1, out.rapidLeft);
  out.rapidRight = Math.min(1, out.rapidRight);
  return out;
};
