import { ESCAPE, predict, riceBits } from '../../src/world/drive/codec';

/** The writer of `unpack`: see `src/world/drive/codec.ts`. */
export function pack(values: Int32Array, width: number): string {
  const bytes: number[] = [];
  let held = 0, bits = 0, mean = 8;
  const bit = (b: number): void => {
    held = held * 2 + b;
    if (++bits === 8) { bytes.push(held); held = bits = 0; }
  };
  for (let i = 0; i < values.length; i++) {
    const e = values[i] - predict(values, i, width), v = e >= 0 ? 2 * e : -2 * e - 1, k = riceBits(mean), high = Math.floor(v / 2 ** k);
    for (let q = 0; q < Math.min(high, ESCAPE); q++) bit(1);
    // A run of ones that reaches the escape needs no other mark than its closing zero.
    bit(0);
    const [n, low] = high >= ESCAPE ? [31, v] : [k, v - high * 2 ** k];
    for (let q = n - 1; q >= 0; q--) bit(Math.floor(low / 2 ** q) % 2);
    mean += (v - mean) / 12;
  }
  while (bits !== 0) bit(0);
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}
