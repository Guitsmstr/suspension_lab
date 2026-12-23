export const COCORA_BOUND = 110;
export const CELL_SIZE = 8;
export const MAX_CANDIDATES = 12;
export const SHOULDER = 1.5;
export const NORMAL_SPACING = 0.06;
const ROUTE_START = { x: 0, z: -98, yaw: 0 } as const;
export const COCORA_SPAWN = { x: 0, z: -92, yaw: 0 } as const;
export const TRIAL_RULES = { stuckTicks: 1500, stuckThrottle: 0.20, stuckSpeed: 0.35, maxStepDistance: 1 } as const;

interface Span {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly tx: number;
  readonly tz: number;
  readonly s: number;
  readonly length: number;
  readonly radius: number;
  readonly halfWidth: number;
}

export interface RoutePoint { x: number; z: number; yaw: number; halfWidth: number }

function pointOnSpan(span: Span, along: number, out: RoutePoint): void {
  const { x, z, yaw, tx, tz, radius, halfWidth } = span;
  if (radius === 0) {
    out.x = x + tx * along;
    out.z = z + tz * along;
    out.yaw = yaw;
  } else {
    const a = along / radius;
    out.x = x + radius * (tz - Math.cos(yaw + a));
    out.z = z + radius * (Math.sin(yaw + a) - tx);
    out.yaw = yaw + a;
  }
  out.halfWidth = halfWidth;
}

const TURN_RADIUS = 4.2;
const TURN_LENGTH = Math.PI * TURN_RADIUS;
const FIRST_TURN = 93;
const TURN_LINK = 9;
const TURN_EXIT = FIRST_TURN + 2 * TURN_LENGTH + TURN_LINK;
const SPANS: readonly Span[] = (() => {
  const point: RoutePoint = { ...ROUTE_START, halfWidth: 2.1 };
  const spans: Span[] = [];
  let s = 0;
  for (const [length, radius, halfWidth] of [
    [FIRST_TURN, 0, 2.1], [TURN_LENGTH, TURN_RADIUS, 2.5], [TURN_LINK, 0, 2.5],
    [TURN_LENGTH, -TURN_RADIUS, 2.5], [57, 0, 2.1],
  ]) {
    const span = { ...point, s, length, radius, halfWidth, tx: Math.sin(point.yaw), tz: Math.cos(point.yaw) };
    spans.push(span);
    pointOnSpan(span, length, point);
    s += length;
  }
  return spans;
})();
export { SPANS };
export const ROUTE_LENGTH = TURN_EXIT + 57;
export const COCORA_TRACK_ID = 'cocora';
export const COCORA_TRACK = {
  id: COCORA_TRACK_ID, name: 'Trocha del Cocora', badge: '⛰ Trocha del Cocora · prueba',
  surface: 'tierra', inspiration: 'Valle de Cocora, Quindío', description: 'Siete tramos entre barro, rocas y un vado.',
  category: 'Prueba de habilidad', width: 4.2, lengthMeters: ROUTE_LENGTH,
} as const;
export const COCORA_VIEW = { far: 350, fogDensity: 0.013, fogColor: 0xbcd3c9, mobileDpr: 1.25 } as const;
// Cartesian sample bands meet on the same coordinates on every tile. Dense
// bands cover authored high-curvature ruts, rock, logs and the ford shore.
export const COCORA_MESH = {
  tileSize: 32,
  xBands: [[-5, 2], [-1.5, 0.125], [1.5, 0.0625], [22, 0.125]],
  zBands: [[-102, 2], [-63, 0.25], [-55, 0.0625], [-39, 0.125],
    [-25, 0.25], [30, 0.125], [48, 0.25]],
  outsideStep: 2,
} as const;

export function routePoint(s: number, offset: number, out: RoutePoint): RoutePoint {
  let i = 0;
  while (i + 1 < SPANS.length && s >= SPANS[i + 1].s) i++;
  const span = SPANS[i];
  pointOnSpan(span, Math.max(0, Math.min(span.length, s - span.s)), out);
  out.halfWidth = routeHalfWidth(s);
  out.x += Math.cos(out.yaw) * offset;
  out.z -= Math.sin(out.yaw) * offset;
  return out;
}

// An arc's two ends and its circle are also conservative grid bounds. Only
// cold construction calls this helper, including the bounds expansion.
export function spanBounds(span: Span): readonly [number, number, number, number] {
  const { x, z, tx, tz, radius, length } = span;
  const pad = 2.5 + SHOULDER;
  if (radius !== 0) {
    const r = Math.abs(radius) + pad;
    return [x + tz * radius - r, z - tx * radius - r, x + tz * radius + r, z - tx * radius + r];
  }
  return [Math.min(x, x + tx * length) - pad, Math.min(z, z + tz * length) - pad,
    Math.max(x, x + tx * length) + pad, Math.max(z, z + tz * length) + pad];
}

export interface Projection { s: number; o: number; distanceSq: number; halfWidth: number; span: number }
export function projectSpan(id: number, x: number, z: number, point: RoutePoint, out: Projection): void {
  const span = SPANS[id];
  const dx = x - span.x;
  const dz = z - span.z;
  const across = dx * span.tz - dz * span.tx;
  const forward = dx * span.tx + dz * span.tz;
  let u = forward;
  if (span.radius !== 0) {
    // Relative polar direction, oriented so both opposite arcs use [0, π].
    const sign = Math.sign(span.radius);
    const a = Math.atan2(forward, Math.abs(span.radius) - sign * across);
    u = a < 0 ? (across * sign > Math.abs(span.radius) ? span.length : 0) : a * Math.abs(span.radius);
  }
  u = Math.max(0, Math.min(span.length, u));
  pointOnSpan(span, u, point);
  const px = x - point.x;
  const pz = z - point.z;
  const d = px * px + pz * pz;
  if (d > out.distanceSq || (d === out.distanceSq && id >= out.span)) return;
  out.distanceSq = d;
  out.span = id;
  out.s = span.s + u;
  out.o = px * Math.cos(point.yaw) - pz * Math.sin(point.yaw);
  // Widen continuously on the straight approaches to the hairpins.
  out.halfWidth = routeHalfWidth(out.s);
}

function routeHalfWidth(s: number): number {
  return 2.1 + 0.4 * smooth((s - (FIRST_TURN - 4)) / 4) * smooth(((TURN_EXIT + 4) - s) / 4);
}

export const COCORA_SECTIONS = [
  { label: 'Rampa de barro', hint: 'Engrana 4L con el vehículo detenido', entry: 14, checkpoints: [20, 25], exit: 29, halfWidth: 2.1 },
  { label: 'Zanjas cruzadas', hint: 'Usa la reductora y el control de tracción', entry: 34, checkpoints: [39], exit: 45, halfWidth: 2.1 },
  { label: 'Jardín de rocas', hint: 'Suelta los pedales para avanzar al ralentí', entry: 49, checkpoints: [53], exit: 58, halfWidth: 2.1 },
  { label: 'Bajada de niebla', hint: 'Activa el control de descenso', entry: 64, checkpoints: [70, 77], exit: 83, halfWidth: 2.1 },
  { label: 'Curvas cerradas', hint: 'Toma las curvas despacio y hacia delante', entry: 91, checkpoints: [FIRST_TURN + TURN_LENGTH / 2, FIRST_TURN + TURN_LENGTH + TURN_LINK / 2, TURN_EXIT - TURN_LENGTH / 2], exit: TURN_EXIT + 2, halfWidth: 2.5 },
  { label: 'Troncos y zanja', hint: 'Avanza despacio y vigila los bajos', entry: 138, checkpoints: [143, 148], exit: 152, halfWidth: 2.1 },
  { label: 'Vado del río', hint: 'Cruza por las piedras señalizadas', entry: 160, checkpoints: [165], exit: 171, halfWidth: 2.1 },
] as const;

export const GRADE = [{ toe: 14, start: 16, end: 25, apron: 27, slope: 0.4 },
  // The ruts climb a shallow bench: a diagonal without drive cannot coast
  // across on approach momentum alone.
  { toe: 36.1, start: 37.1, end: 41, apron: 42, slope: 0.16 },
  { toe: 64, start: 66, end: 79, apron: 81, slope: -0.3 }] as const;

export const PATCHES = [
  { kind: 'mud', start: 14, end: 27, halfWidth: 2.1 },
  { kind: 'rock', start: 49, end: 58, halfWidth: 2.1 },
  { kind: 'shallowWater', start: 161, end: 169, halfWidth: 2.1 },
] as const;

export function smooth(t: number): number {
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
}

function integralEase(s: number, a: number, b: number): number {
  if (s <= a) return 0;
  if (s >= b) return s - (a + b) / 2;
  const t = (s - a) / (b - a);
  return (b - a) * t * t * t * (1 - t / 2);
}

export function gradeHeight(s: number): number {
  let h = 0;
  for (let i = 0; i < GRADE.length; i++) {
    const g = GRADE[i];
    h += g.slope * (integralEase(s, g.toe, g.start) - integralEase(s, g.end, g.apron));
  }
  return h;
}

// Opposed ruts share a short deep floor so an unloaded diagonal cannot
// regain both contacts from a small fore/aft movement.
export const COCORA_TRAP_STATION = 39.25;
const RUTS = [[38, -0.70], [40.25, 0.70]] as const;
const RUT_DEPTH = 0.35;
const RUT_FLOOR = 0.6;
const RUT_LIP = 0.9;
const RUT_HALF_WIDTH = 0.59;

// Compact C1 lobes (s, o, along radius, cross radius, signed relief).
const LOBES = [
  [50, -0.68, 0.66, 0.58, 0.10], [51.4, 0.67, 0.67, 0.62, 0.12],
  [52.9, -0.70, 0.70, 0.62, 0.13], [54.5, 0.61, 0.68, 0.60, 0.11],
  [56.1, -0.48, 0.69, 0.60, 0.09], [57, 0.76, 0.68, 0.58, 0.10],
  [163.5, -0.57, 0.65, 0.49, 0.045], [165, 0.52, 0.54, 0.45, 0.065],
  [166.6, -0.34, 0.70, 0.6, 0.05],
] as const;
export const LOGS_AND_DITCH = [[141, 0.56, 0.14], [144, 0.65, 0.16], [147.5, 1.42, -0.23]] as const;
const WATER = PATCHES[2];
const FORD_CUT = 0.27;
export const WATER_Y = gradeHeight(WATER.start) - 0.03;

export function corridorHeight(s: number, o: number): number {
  let h = gradeHeight(s);
  const crossfall = 0.018 * smooth((s - 28) / 4) * smooth((48 - s) / 4);
  h += crossfall * o;
  if (s > 36 && s < 42) {
    for (let i = 0; i < RUTS.length; i++) {
      const rut = RUTS[i];
      h -= RUT_DEPTH * smooth((RUT_FLOOR + RUT_LIP - Math.abs(s - rut[0])) / RUT_LIP)
        * smooth((RUT_HALF_WIDTH - Math.abs(o - rut[1])) / 0.37);
    }
  }
  if (s > 49 && s < 58 || s > WATER.start && s < WATER.end) {
    for (let i = 0; i < LOBES.length; i++) {
      const f = LOBES[i];
      const along = (s - f[0]) / f[2];
      if (Math.abs(along) >= 1) continue;
      const across = (o - f[1]) / f[3];
      const t = 1 - along * along - across * across;
      if (t > 0) h += f[4] * t * t;
    }
  }
  if (s > 139 && s < 150) {
    const cross = smooth((2.1 - Math.abs(o)) / 0.5);
    for (let i = 0; i < LOGS_AND_DITCH.length; i++) {
      const f = LOGS_AND_DITCH[i];
      const t = 1 - ((s - f[0]) / f[1]) ** 2;
      if (t > 0) h += f[2] * t * t * cross;
    }
  }
  if (s > WATER.start && s < WATER.end) {
    h -= FORD_CUT * smooth((s - WATER.start) / 1.5) * smooth((WATER.end - s) / 1.5)
      * smooth((WATER.halfWidth - Math.abs(o)) / 0.75);
  }
  return h;
}

export function hillsHeight(x: number, z: number): number {
  return 3.5 * Math.exp(-((x + 21) ** 2 + (z - 23) ** 2) / 2200)
    + 3.8 * Math.exp(-((x - 43) ** 2 + (z + 16) ** 2) / 1600)
    + 4.0 * Math.exp(-(x * x + (z + 52) ** 2) / 620) - 1.1;
}
