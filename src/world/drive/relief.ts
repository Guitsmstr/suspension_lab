import { hillHeight, LAND_BOUND } from './land';

/** Points along a side of the coarse height map that clouds rest on. */
export const RELIEF = 384;

/** Heights of all the land as half floats, row by row. */
export function buildRelief(out: Uint16Array): void {
  const cell = 2 * LAND_BOUND / RELIEF, float = new Float32Array(1), bits = new Uint32Array(float.buffer);
  for (let j = 0, k = 0; j < RELIEF; j++) for (let i = 0; i < RELIEF; i++) {
    float[0] = Math.max(0, hillHeight((i + 0.5) * cell - LAND_BOUND, (j + 0.5) * cell - LAND_BOUND));
    // Heights are positive and far below the largest half float.
    out[k++] = float[0] < 1e-3 ? 0 : ((bits[0] >>> 13) - (112 << 10)) & 0x7fff;
  }
}
