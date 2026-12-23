import type { TrailKind } from '../surface';

export const MAX_IMMERSION = 0.30;

export const MATERIALS = {
  mud: { mu: 0.38, rolling: 0.045, waterDrag: 0 },
  rock: { mu: 0.95, rolling: 0.018, waterDrag: 0 },
  gravel: { mu: 0.70, rolling: 0.028, waterDrag: 0 },
  shallowWater: { mu: 0.55, rolling: 0.032, waterDrag: 260 },
} as const satisfies Record<TrailKind, { mu: number; rolling: number; waterDrag: number }>;
