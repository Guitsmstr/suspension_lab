/**
 * Compact integers for the baked land and route: each value is predicted
 * from its neighbours and only the error is stored, in adaptive Rice codes.
 * Decoding is exact and the same on every machine.
 */

/** Reads `count` integers. Rows of `width` predict in two dimensions; width 0 is a line that runs on straight. */
export function unpack(text: string, count: number, width: number): Int32Array {
  const bytes = atob(text), out = new Int32Array(count);
  let at = 0, held = 0, bits = 0, mean = 8;
  const bit = (): number => {
    if (bits === 0) { held = bytes.charCodeAt(at++); bits = 8; }
    return (held >> --bits) & 1;
  };
  for (let i = 0; i < count; i++) {
    const k = riceBits(mean);
    let v = 0;
    while (bit() === 1) v++;
    if (v >= ESCAPE) { v = 0; for (let q = 0; q < 31; q++) v = v * 2 + bit(); }
    else for (let q = 0; q < k; q++) v = v * 2 + bit();
    mean += (v - mean) / 12;
    out[i] = predict(out, i, width) + (v % 2 === 0 ? v / 2 : -(v + 1) / 2);
  }
  return out;
}

/** Longest unary run; past it the value is stored whole. */
export const ESCAPE = 24;

export function riceBits(mean: number): number {
  let k = 0;
  while (k < 24 && (1 << k) < mean * 0.72) k++;
  return k;
}

export function predict(v: Int32Array, i: number, width: number): number {
  if (width === 0) return i === 0 ? 0 : i === 1 ? v[0] : 2 * v[i - 1] - v[i - 2];
  const x = i % width;
  if (i < width) return x === 0 ? 0 : v[i - 1];
  return x === 0 ? v[i - width] : v[i - 1] + v[i - width] - v[i - width - 1];
}
