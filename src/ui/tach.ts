/**
 * Pure HUD tachometer maths (E2-S2 R38). No DOM, so it is unit-testable.
 */
import type { HudSpec } from '../vehicle/cars';

/**
 * Tach bar fill in percent (0..100) for the active car's rev range.
 * For the legacy 0/6800 range this is bit-identical to the old
 * `clamp(rpm / 6800 * 100)` expression.
 */
export function tachFill(hud: HudSpec, rpm: number): number {
  const v = ((rpm - hud.tachMinRpm) / (hud.tachMaxRpm - hud.tachMinRpm)) * 100;
  return Math.max(0, Math.min(100, v));
}

/** Red-zone marker position in percent of the tach bar, or null when the car has none. */
export function redlinePercent(hud: HudSpec): number | null {
  if (hud.redZoneRpm === null) return null;
  return ((hud.redZoneRpm - hud.tachMinRpm) / (hud.tachMaxRpm - hud.tachMinRpm)) * 100;
}

/** An aid indicator stays lit while its last intervention is younger than this [s]. */
export const AID_LATCH_S = 0.4;
