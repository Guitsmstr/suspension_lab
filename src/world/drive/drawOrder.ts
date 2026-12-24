/**
 * Order of drawing around the car. What stands in front goes first, so the
 * ground, whose pixels cost most, is only worked out where it shows.
 */
export const DRAWN = {
  /** Plants close by, then the two bands further off. */
  plants: -6,
  grass: -3,
  tufts: -2,
  /** The fine strip of the trail, which lies on the ground. */
  trail: -1,
} as const;
