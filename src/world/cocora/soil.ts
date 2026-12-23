import type { TrailKind } from '../surface';
import { LOGS_AND_DITCH, SHOULDER, STREAM_X, approachDistance, hillsHeight, smooth, streamDistance, valueNoise, type Projection } from './route';
import { CASCADE, shoreReach } from './stream';

/**
 * What covers the ground at a point, as shares in [0, 1]; grass is what the
 * first four leave. One mix for the ground that is seen and for what the
 * tyres raise from it. Visual only: grip comes from `TrailKind`.
 */
export interface Soil { clay: number; stones: number; pebbles: number; rock: number; bark: number; wet: number; /** 1 on the trail, 0 on the pasture. */ edge: number }

export function soilAt(x: number, z: number, kind: TrailKind | null, depth: number, at: Readonly<Projection>, out: Soil): void {
  const edge = smooth((at.halfWidth + SHOULDER * 0.33 + (valueNoise(x * 1.7, z * 1.7) - 0.5) * 0.9 - Math.sqrt(at.distanceSq)) / (SHOULDER * 0.66));
  const lead = 1 - smooth((approachDistance(x, z) + 0.5 + valueNoise(x * 1.7, z * 1.7)) / 0.9);
  let clay = 0, stones = 0, pebbles = 0, rock = 0, bark = 0, wet: number;
  const worn = valueNoise(x * 0.5 + 20, z * 0.5);
  const lane = smooth(1 - Math.abs(Math.abs(at.o) - 0.72 - 0.10 * Math.sin(z * 0.6)) / 0.52);
  if (kind === 'mud') { clay = 1; wet = 0.35 + 0.6 * lane; }
  else if (kind === 'rock') { rock = 0.75; stones = 0.25; wet = 0.12; }
  else if (at.s > 159.6 && at.s < 170.4) { pebbles = 1; wet = depth > 0 || Math.abs(at.s - 165) < 4.6 ? 0.9 : 0.4; }
  else { stones = 0.25 + 0.55 * worn; clay = 1 - stones; wet = 0.10 + 0.30 * lane * (1 - worn); }
  if (at.s > 137 && at.s < 152) {
    for (let i = 0; i < LOGS_AND_DITCH.length; i++) {
      const f = LOGS_AND_DITCH[i];
      const m = smooth((f[1] * 0.9 - Math.abs(at.s - f[0])) / (f[1] * 0.25)) * smooth((2.0 - Math.abs(at.o)) / 0.2);
      if (f[2] > 0) bark = Math.max(bark, m); else wet = Math.max(wet, 0.8 * m * smooth((valueNoise(x * 1.6, z * 1.6) - 0.28) * 3));
    }
  }
  // Grass keeps the crown between the wheel tracks where nothing scrapes it off.
  const crown = kind === 'gravel' && bark === 0 && Math.abs(at.s - 165) > 8 ? smooth((0.34 - Math.abs(at.o)) / 0.22) * smooth((worn - 0.35) * 5) * 0.85 : 0;
  const trail = Math.max(edge * (1 - crown), lead * (1 - edge));
  clay *= trail; stones *= trail; pebbles *= trail; rock *= trail; wet *= edge;
  const stream = x > CASCADE.x && x < STREAM_X[1] ? smooth((shoreReach(x, z) + 1.0 - streamDistance(x, z)) / 0.9) * (1 - edge) : 0;
  if (stream > 0) { pebbles += stream; wet = Math.max(wet, stream * smooth((shoreReach(x, z) + 0.45 - streamDistance(x, z)) / 0.5)); }
  // The rock step of the cascade, always wet.
  const face = smooth((CASCADE.x + 4.5 - x) / 1.5) * smooth((x - CASCADE.x + 1.5) / 1) * smooth((hillsHeight(CASCADE.x - 1, z) - hillsHeight(CASCADE.x + 3, z) - 1) / 1.5) * smooth((45 - Math.abs(z - CASCADE.z)) / 6);
  if (face > 0) { rock = Math.max(rock, face); pebbles *= 1 - face; wet = Math.max(wet, 0.75 * face); }
  out.clay = clay; out.stones = stones; out.pebbles = Math.min(1, pebbles); out.rock = rock;
  out.bark = bark; out.wet = wet; out.edge = edge;
}
