import { STREAM_X, smooth, streamLevel, streamZ } from '../world/cocora/route';

/** Spacing of the sound sources along the stream [m]. */
const STEP = 2;
/** Half-width of the noisy water: keeps the level finite when standing in it [m]. */
const CORE = 3;
/** The stream fades out of hearing between these distances [m]. */
const FADE_FROM = 45, FADE_TO = 95;
/** Power of the steep ravine against the same length of flat stream. */
const RAPID_POWER = 4;
/** Share of a source on one side that still reaches the far ear: 1 would silence it. */
const SIDE = 0.85;
/** Power of an endless straight stream heard from its middle, so gains stay within 0..1. */
const FULL_POWER = Math.PI / CORE;

/** The stream as a line of sources: position and share of white water [0, 1]. */
const SOURCES: readonly { x: number; y: number; z: number; rapid: number }[] = (() => {
  const out = [];
  for (let x: number = STREAM_X[0]; x < STREAM_X[1];) {
    const along = Math.hypot(1, streamZ(x + 0.5) - streamZ(x - 0.5));
    const grade = (streamLevel(x - 0.5) - streamLevel(x + 0.5)) / along;
    out.push({ x, y: streamLevel(x), z: streamZ(x), rapid: smooth((grade - 0.03) / 0.12) });
    x += STEP / along;
  }
  return out;
})();

/** Gain of the calm and the steep water at each ear, and the distance to the nearest water [m]. */
export interface StreamEars { brookLeft: number; brookRight: number; rapidLeft: number; rapidRight: number; distance: number }

/**
 * What a listener hears of the whole stream (allocation-free). Every source
 * adds power by distance and direction, so the sound grows smoothly towards
 * the nearest water, turns with the camera and surrounds a listener in the
 * ford. `rightX`/`rightZ` is the listener's unit right vector on the ground.
 */
export function streamEarsInto(x: number, y: number, z: number, rightX: number, rightZ: number, out: StreamEars): StreamEars {
  let brookLeft = 0, brookRight = 0, rapidLeft = 0, rapidRight = 0, nearest = Infinity;
  for (let i = 0; i < SOURCES.length; i++) {
    const s = SOURCES[i];
    const dx = s.x - x, dy = s.y - y, dz = s.z - z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < nearest) nearest = d2;
    if (d2 >= FADE_TO * FADE_TO) continue;
    const reach = Math.sqrt(d2 + CORE * CORE);
    const power = smooth((FADE_TO - Math.sqrt(d2)) / (FADE_TO - FADE_FROM)) * STEP / (reach * reach * FULL_POWER);
    const right = 0.5 + 0.5 * SIDE * (dx * rightX + dz * rightZ) / reach;
    const calm = power * (1 - s.rapid), steep = power * RAPID_POWER * s.rapid;
    brookLeft += calm * (1 - right);
    brookRight += calm * right;
    rapidLeft += steep * (1 - right);
    rapidRight += steep * right;
  }
  out.brookLeft = Math.sqrt(brookLeft);
  out.brookRight = Math.sqrt(brookRight);
  out.rapidLeft = Math.sqrt(rapidLeft);
  out.rapidRight = Math.sqrt(rapidRight);
  out.distance = Math.sqrt(nearest);
  return out;
}
