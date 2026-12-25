/** Layout of the baked land, shared by the bake and the reader. */
export const NEAR = { n: 513, cell: 16, unit: 0.2 } as const;
export const FAR = { n: 257, cell: 64, unit: 1 } as const;
/** Forest, moor, floor, wet and rock, in this order, for the inner land and for all of it. */
export const MASK = { n: 257, cell: 32 } as const;
export const FAR_MASK = { n: 129, cell: 128 } as const;
export const CHANNELS = 5, LEVELS = 15;
/** Distance between the knots of a stream, and units of its position, level and widths [m]. */
export const STREAM_STEP = 4;
export const STREAM_UNITS = [0.01, 0.01, 0.01, 0.05, 0.05] as const;
