import { smooth } from './route';
import type { Soil } from './soil';

/**
 * What a tyre raises from the ground, as pure functions of how it works the
 * ground: rolling speed and slip [m/s], load [N], water depth [m] and soil.
 */

/** Load share of a wheel: 1 at a quarter of a light 4×4, 0 when it hangs in the air. */
export function loadGain(load: number): number {
  return Math.min(1.3, Math.max(0, load / 2800));
}

/** Rolling lifts dust from 9 km/h and fully at 40 km/h; slip does from 0.7 m/s, at any speed. */
export const DUST = { speed: 2.5, fullSpeed: 11, slip: 0.7, fullSlip: 5 } as const;

/** Work done on loose ground, in [0, 1]. */
export function dustEnergy(speed: number, slip: number, load: number): number {
  const rolling = 0.8 * smooth((speed - DUST.speed) / (DUST.fullSpeed - DUST.speed));
  const scrub = smooth((slip - DUST.slip) / (DUST.fullSlip - DUST.slip));
  return Math.min(1, (rolling + scrub) * loadGain(load));
}

/** Dry fines the soil can give up, in [0, 1]: clay and gravel, hardly any on rock, none on grass or damp ground. */
export function dustiness(soil: Readonly<Soil>): number {
  const fines = (soil.clay + 0.8 * soil.stones + 0.25 * soil.pebbles) * (1 - 0.8 * soil.rock) * (1 - soil.bark);
  return Math.min(1, fines) * (1 - smooth((soil.wet - 0.35) / 0.3));
}

/** Share of the dust that survives on a tyre that is still wet or caked with mud. */
export function dustPastTyre(wet: number, muddy: number): number {
  return (1 - smooth(wet / 0.3)) * (1 - 0.6 * muddy);
}

/** Puffs per second and wheel for an `energy` already scaled by soil and tyre. */
export function dustRate(energy: number): number {
  return 22 * Math.sqrt(energy);
}

/** Stones and clods per second: only a tyre that really slips digs them out. */
export function stoneRate(slip: number, load: number, soil: Readonly<Soil>): number {
  const loose = (1 - 0.9 * soil.rock) * (1 - soil.bark) * (soil.clay + soil.stones + soil.pebbles > 0.4 ? 1 : 0.5);
  return 16 * smooth((slip - 1.2) / 5) * loadGain(load) * loose;
}

/** Mud clods per second: dug out by slip, or thrown off the tread from walking pace on. */
export function mudRate(speed: number, slip: number, load: number): number {
  return (46 * smooth((slip - 0.25) / 4) + 16 * smooth((speed - 1.2) / 6)) * loadGain(load);
}

/** Violence of the splash, in [0, 1]. Below 0.7 m/s the ford only ripples. */
export function splash(speed: number, slip: number, immersion: number): number {
  return Math.min(1, smooth((speed - 0.7) / 5.3) + 0.8 * smooth((slip - 0.8) / 5)) * Math.min(1, immersion / 0.16);
}
export const splashRate = (power: number): number => 110 * power;

/** Drops per second that a wet tyre sheds as it rolls. */
export function dripRate(wet: number, speed: number): number {
  return 9 * smooth((wet - 0.35) / 0.65) * Math.min(1, speed / 1.5);
}

/** A tyre dries, or cleans itself, by rolling on dry ground; standing still it takes far longer. */
export const DRY = { water: 4.5, mud: 3.2, seconds: 25 } as const;
export function shed(amount: number, metres: number, reach: number, dt: number): number {
  return amount * Math.exp(-metres / reach - dt / DRY.seconds);
}

/** Share of the mud on the body that the ford rinses off per second and wheel. */
export function rinse(speed: number, immersion: number): number {
  return 0.05 * Math.min(1, immersion / 0.16) * (0.4 + Math.min(1.6, speed / 2));
}
