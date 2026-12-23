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
export const COCORA_VIEW = { far: 6000, fogDensity: 0.00085, fogColor: 0xc9d4d6, mobileDpr: 1.25, desktopDpr: 1.5 } as const;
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

export function lattice(ix: number, iz: number): number {
  let h = Math.imul(ix, 0x9e3779b1) ^ Math.imul(iz, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae3d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1]; pure and allocation-free. */
export function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const u = smooth(x - ix), v = smooth(z - iz);
  const a = lattice(ix, iz), b = lattice(ix + 1, iz), c = lattice(ix, iz + 1), d = lattice(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const VALLEY_X = 10;
const FORD_X = 16.8;
const FORD_Z = 22.6;

/** The rounded pyramid that closes the valley, as Morrogacho does in Cocora. */
const MORRO = { x: 70, z: 1780, height: 560, reach: 620 } as const;

/** Relief of a worn, forested range, about [0, 1]: broad rounded crests with spurs, no peaks. */
function oldRange(x: number, z: number): number {
  const wx = x + 150 * (valueNoise(x / 430 + 3, z / 430) - 0.5), wz = z + 150 * (valueNoise(x / 430, z / 430 + 60) - 0.5);
  const crest = (n: number): number => 1.13 - Math.sqrt((2 * n - 1) ** 2 + 0.07) * 1.03;
  return 0.60 * crest(valueNoise(wx / 640 + 2, wz / 640 + 31)) + 0.24 * crest(valueNoise(wx / 250 + 19, wz / 250 + 5)) + 0.09 * valueNoise(wx / 105, wz / 105 + 44);
}

/** The valley without trail or stream: floor, pasture hills, then mountains. */
function valleyHeight(x: number, z: number): number {
  const u = x - VALLEY_X - 34 * Math.sin(z / 310);
  const spur = valueNoise(x / 62 + 9, z / 74 + 3);
  const a = Math.max(0, Math.abs(u) - 15 - 16 * spur);
  const roll = (valueNoise(x / 13, z / 13) - 0.5) * 0.7 + (valueNoise(x / 34 + 5, z / 34) - 0.5) * 1.6;
  let h = 0.7 + roll * smooth((Math.abs(u) - 4) / 16);
  h += 74 * (1 - Math.exp(-((a / 105) ** 1.45))) * (0.72 + 0.5 * spur);
  // The head of the valley stays open, so its last mountain shows between the walls.
  const far = Math.max(smooth((a - 130) / 900), 0.95 * smooth((Math.abs(z) - 420) / 1500) * (0.42 + 0.58 * smooth(a / 800)));
  if (far > 0) {
    let ridge = 0, amp = 0.55, f = 1 / 560;
    for (let i = 0; i < 5; i++, amp *= 0.48, f *= 2.07) ridge += amp * (1 - Math.abs(2 * valueNoise(x * f + 17 * i, z * f + 31) - 1));
    const old = smooth((far - 0.02) / 0.16);
    if (old > 0) ridge += (oldRange(x, z) - ridge) * old;
    h += 780 * far * ridge;
    if (z > 600) {
      // Spurs run down from its top, with a ravine between each two.
      const mx = x - MORRO.x, mz = z - MORRO.z, spurs = valueNoise(Math.atan2(mx, -mz) * 2.6 + 20, Math.hypot(mx, mz) / 420);
      const r = Math.hypot(mx, mz) * (0.74 + 0.30 * valueNoise(x / 210 + 7, z / 210) + 0.26 * spurs) / MORRO.reach;
      const over = MORRO.height * Math.exp(-(r ** 1.45)) - h, t = Math.min(1, Math.max(0, 0.5 + over / 160));
      h += over * t + 80 * t * (1 - t);
    }
  }
  return h;
}

/** Stream centreline z(x): falls from the west ravine, then follows the floor. */
export function streamZ(x: number): number {
  const d = x - FORD_X;
  return FORD_Z + (d > 0 ? 34 * (d / 24) ** 3 : -9 * Math.sin(d / 19)) ;
}
export function streamDistance(x: number, z: number): number {
  const slope = (streamZ(x + 0.5) - streamZ(x - 0.5));
  return Math.abs(z - streamZ(x)) / Math.sqrt(1 + slope * slope);
}
export function streamLevel(x: number): number {
  return WATER_Y + 0.0034 * Math.max(0, -x - 9) ** 2;
}
export const STREAM_X = [-40, 46] as const;

export function hillsHeight(x: number, z: number): number {
  let h = valleyHeight(x, z);
  // The trail follows the land: the ground rises to it instead of leaving it on a dyke.
  if (x > -30 && x < 47 && z > -135 && z < 75) {
    const lump = 0.10 + 0.28 * valueNoise(x / 5, z / 5);
    const w1 = smooth((24 - Math.abs(x)) / 20) * smooth((z + 135) / 32) * smooth((14 - z) / 12);
    if (w1 > 0) h += (gradeHeight(z + 98) - lump - h) * w1;
    const w2 = smooth((26 - Math.abs(x - 16.8)) / 20) * smooth((z + 34) / 14) * smooth((75 - z) / 30);
    if (w2 > 0) h += (gradeHeight(130) - lump - h) * w2 * (1 - w1);
  }
  if (x > STREAM_X[0] - 8 && x < STREAM_X[1] + 8 && z > -10 && z < 130) {
    const d = streamDistance(x, z);
    const bed = streamLevel(x) - 0.30 + 0.12 * valueNoise(x * 1.3, z * 1.3);
    const bank = bed + 0.35 * smooth((d - 2.6) / 2.6) + 0.55 * Math.max(0, d - 4.4);
    if (bank < h) h = bank;
  }
  return h;
}

/** Distance to the edge of the track that leads in and out of the trial [m]. */
export function approachDistance(x: number, z: number): number {
  if (z < -97) return Math.abs(x - 5 * smooth((-97 - z) / 60)) - 2.0;
  if (z > 42) return Math.abs(x - 16.8 + 6 * smooth((z - 42) / 60)) - 2.0;
  return Infinity;
}

/** Share of native forest [0, 1]: ravines, the stream and the mountains. */
export function forestAt(x: number, z: number): number {
  const d = Math.hypot(x - VALLEY_X, z);
  const patch = valueNoise(x / 95 + 40, z / 95 + 8) * 0.65 + valueNoise(x / 31, z / 31 + 70) * 0.35;
  return smooth((patch - 0.60 + 0.34 * smooth((d - 170) / 500)) / 0.10);
}

/** The same with the cloud forest, which covers everything above the pasture hills. */
export function woodAt(x: number, y: number, z: number): number {
  return Math.max(forestAt(x, z), smooth((y - 110) / 120));
}
