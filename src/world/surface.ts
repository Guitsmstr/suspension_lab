/**
 * Superficies del mundo y su agarre relativo.
 *
 * El neumático no agarra igual en todas partes: la fricción la manda la
 * pareja goma/superficie (no solo el compuesto). Valores calibrados con
 * datos reales (ver README "Neumáticos y superficies"):
 *
 * - asfalto ×1.00 — la referencia del compuesto (μ del slider).
 * - tierra  ×0.60 — pista de tierra/grava compactada (Wong/Gillespie 0.4-0.7).
 * - hierba  ×0.40 — césped seco (Engineering Toolbox: 0.35 goma/hierba).
 *
 * Las zonas son analíticas (sin texturas que leer): calzadas de los
 * circuitos, paddock de salida, tramo de badenes y, por defecto, hierba.
 */
import { trackSurfaceSamples, type TrackSurface } from './track';
import { sharedSurfaceIndex } from './surfaceIndex';

export type SurfaceKind = 'asphalt' | 'dirt' | 'grass';
export type TrailKind = 'mud' | 'rock' | 'gravel' | 'shallowWater';

/** Opt-in trail answer. Dry queries also overwrite all fields. */
export interface TrailSurfaceInfo {
  kind: TrailKind;
  mu: number;
  rolling: number;
  waterDrag: number;
  depth: number;
  groundY: number;
}

export type TrailSurfaceQuery = (x: number, z: number, out: TrailSurfaceInfo) => void;

/** Factor que multiplica al μ del compuesto según la superficie. */
export const SURFACE_MU: Record<SurfaceKind, number> = {
  asphalt: 1.0,
  dirt: 0.6,
  grass: 0.4,
};

export const SURFACE_LABEL: Record<SurfaceKind | TrailKind, string> = {
  asphalt: 'asfalto',
  dirt: 'tierra',
  grass: 'hierba',
  mud: 'barro',
  rock: 'roca',
  gravel: 'grava',
  shallowWater: 'agua somera',
};

/** Tramo de badenes (coherente con Terrain): tierra compactada. */
export const WHOOPS_CENTER_Z = -16;
export const WHOOPS_HALF_WIDTH = 3.2;
/** Paddock de salida (coherente con Terrain): explanada asfaltada. */
export const PADDOCK_RADIUS = 9;

/**
 * Single surface answer (E3-S2): one evaluation returns the surface kind AND
 * its grip factor together, so callers never run two independent scans for
 * the same position. `mu` is always `SURFACE_MU[kind]` from the unchanged
 * table above.
 */
export interface SurfaceInfo {
  kind: SurfaceKind;
  mu: number;
}

/** Caller-owned scratch for the thin wrappers below (zero hot-path allocation). */
const surfaceInfoScratch: SurfaceInfo = { kind: 'grass', mu: SURFACE_MU.grass };

/**
 * Legacy linear scan, kept as a test-only export for differential parity
 * testing and before/after counting (E3-S2). No production caller outside
 * this file's unified path may use it: production code goes through
 * surfaceInfoAt (or the surfaceAt / surfaceMuAt wrappers).
 *
 * The fallback order below (road samples in array order, then paddock disc,
 * then whoops band, else grass) is byte-identical to the pre-E3-S2 surfaceAt.
 */
export function surfaceAtLegacy(x: number, z: number): SurfaceKind {
  // Las calzadas mandan sobre todo lo demás (la pista de tierra cubre los
  // badenes donde se solapan, como en la realidad).
  const samples = trackSurfaceSamples();
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const dx = x - s.x;
    const dz = z - s.z;
    if (dx * dx + dz * dz < s.r * s.r) {
      return trackSurfaceToKind(s.surface);
    }
  }
  if (x * x + z * z < PADDOCK_RADIUS * PADDOCK_RADIUS) return 'asphalt';
  if (Math.abs(z - WHOOPS_CENTER_Z) < WHOOPS_HALF_WIDTH + 1.3 && Math.abs(x) < 48) {
    return 'dirt';
  }
  return 'grass';
}

/**
 * Single evaluation returning kind + grip factor together. The road slot runs
 * the shared spatial index over the same sample array instance the legacy
 * loop scans, reducing to the smallest covering array index so the winner
 * matches the legacy first match exactly. The paddock to whoops to grass
 * fallback chain below it is unchanged, and mu comes straight from the
 * unchanged SURFACE_MU table. The index build stays on the cold path (lazy
 * singleton); the query below allocates nothing.
 */
export function surfaceInfoAt(x: number, z: number, out: SurfaceInfo): SurfaceInfo {
  const samples = trackSurfaceSamples();
  const hit = sharedSurfaceIndex(samples).queryFirstCover(x, z);
  let kind: SurfaceKind;
  if (hit >= 0) kind = trackSurfaceToKind(samples[hit].surface);
  else if (x * x + z * z < PADDOCK_RADIUS * PADDOCK_RADIUS) kind = 'asphalt';
  else if (Math.abs(z - WHOOPS_CENTER_Z) < WHOOPS_HALF_WIDTH + 1.3 && Math.abs(x) < 48) kind = 'dirt';
  else kind = 'grass';
  out.kind = kind;
  out.mu = SURFACE_MU[kind];
  return out;
}

/** Superficie bajo el punto (x, z). Barata: ~500 distancias al cuadrado. */
export function surfaceAt(x: number, z: number): SurfaceKind {
  return surfaceInfoAt(x, z, surfaceInfoScratch).kind;
}

function trackSurfaceToKind(surface: TrackSurface): SurfaceKind {
  return surface === 'asfalto' ? 'asphalt' : 'dirt';
}

/** μ relativo (0..1+) de la superficie bajo (x, z). */
export function surfaceMuAt(x: number, z: number): number {
  return surfaceInfoAt(x, z, surfaceInfoScratch).mu;
}
