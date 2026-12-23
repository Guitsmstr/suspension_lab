import { COCORA_SECTIONS, SPANS, routePoint } from './route';

export interface TrialGate {
  readonly x: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
  readonly halfWidth: number;
}

interface CorridorPiece extends TrialGate {
  readonly length: number;
  readonly radius: number;
}

const EPS = 1e-9; // Shared closed edges must not leave floating-point cracks.
const gateAt = (s: number, halfWidth: number): TrialGate => {
  const point = routePoint(s, 0, { x: 0, z: 0, yaw: 0, halfWidth: 0 });
  return { x: point.x, z: point.z, tx: Math.sin(point.yaw), tz: Math.cos(point.yaw), halfWidth };
};

// All authored bends here are half circles. The straight seams are tangent
// to the bends so the union of rectangles and half-annuli has no gaps.
export const TRIAL_SECTIONS = COCORA_SECTIONS.map((section) => ({
  ...section,
  gates: [section.entry, ...section.checkpoints, section.exit].map((s) => gateAt(s, section.halfWidth)),
  pieces: SPANS.flatMap((span): CorridorPiece[] => {
    const start = Math.max(section.entry, span.s);
    const end = Math.min(section.exit, span.s + span.length);
    if (end <= start) return [];
    if (span.radius !== 0 && (start !== span.s || end !== span.s + span.length
      || Math.abs(span.length / span.radius) !== Math.PI)) {
      throw new Error('Trial corridor bends must be complete semicircles');
    }
    return [{ ...gateAt(start, section.halfWidth), length: end - start, radius: span.radius }];
  }),
}));

/** Signed, finite crossing; returns a segment fraction, or -1 on miss. */
export function gateCrossing(gate: TrialGate, x: number, z: number, dx: number, dz: number, direction: number): number {
  const rx = x - gate.x;
  const rz = z - gate.z;
  const a = (rx * gate.tx + rz * gate.tz) * direction;
  const delta = (dx * gate.tx + dz * gate.tz) * direction;
  // The gate plane belongs to its downstream side. A stopped sample on it
  // cannot repeat a forward crossing, but backing away can abandon entry.
  if (direction > 0 ? a >= 0 || a + delta < 0 : a > 0 || a + delta <= 0) return -1;
  const t = -a / delta;
  const across = (rx + t * dx) * gate.tz - (rz + t * dz) * gate.tx;
  return Math.abs(across) <= gate.halfWidth + EPS ? t : -1;
}

/** Fixed scratch for exact containment of the travelled segment, not just its endpoints. */
export class TrialCorridor {
  private readonly intervals = new Float64Array(4 * SPANS.length);
  private n = 0;
  private lo = 0;
  private hi = 0;

  contains(section: number, x: number, z: number, dx: number, dz: number, start: number, end: number): boolean {
    this.n = 0;
    const pieces = TRIAL_SECTIONS[section].pieces;
    for (let i = 0; i < pieces.length; i++) {
      this.lo = start;
      this.hi = end;
      this.clipPiece(pieces[i], x, z, dx, dz);
      if (this.n === 2 && this.intervals[0] <= start + EPS && this.intervals[1] >= end - EPS) return true;
    }
    let reach = start;
    for (let pass = 0; pass < this.n; pass += 2) {
      let next = -Infinity;
      for (let i = 0; i < this.n; i += 2) {
        if (this.intervals[i] <= reach + EPS) next = Math.max(next, this.intervals[i + 1]);
      }
      if (next >= end - EPS) return true;
      if (next <= reach) return false;
      reach = next;
    }
    return false;
  }

  private clipPiece(piece: CorridorPiece, x: number, z: number, dx: number, dz: number): void {
    const rx = x - piece.x;
    const rz = z - piece.z;
    const u = rx * piece.tx + rz * piece.tz;
    const o = rx * piece.tz - rz * piece.tx;
    const du = dx * piece.tx + dz * piece.tz;
    const lateral = dx * piece.tz - dz * piece.tx;
    const w = piece.halfWidth + EPS;
    if (piece.radius === 0) {
      if (this.clipAxis(u, du, -EPS, piece.length + EPS) && this.clipAxis(o, lateral, -w, w)) this.append(this.lo, this.hi);
      return;
    }
    if (!this.clipAxis(u, du, -EPS, Infinity)) return;
    const r = Math.abs(piece.radius);
    const v = o - piece.radius;
    const a = du * du + lateral * lateral;
    const d = u * u + v * v;
    if (a === 0) {
      if (d >= (r - w) ** 2 && d <= (r + w) ** 2) this.append(this.lo, this.hi);
      return;
    }
    const along = u * du + v * lateral;
    const outer = along * along - a * (d - (r + w) ** 2);
    if (outer < 0) return;
    const bound = Math.sqrt(outer);
    const lo = Math.max(this.lo, (-along - bound) / a);
    const hi = Math.min(this.hi, (-along + bound) / a);
    const inner = along * along - a * (d - (r - w) ** 2);
    if (inner <= 0) this.append(lo, hi);
    else {
      const hole = Math.sqrt(inner);
      this.append(lo, Math.min(hi, (-along - hole) / a));
      this.append(Math.max(lo, (-along + hole) / a), hi);
    }
  }

  private clipAxis(a: number, d: number, low: number, high: number): boolean {
    if (d === 0) return a >= low && a <= high;
    const v0 = (low - a) / d;
    const v1 = (high - a) / d;
    this.lo = Math.max(this.lo, Math.min(v0, v1));
    this.hi = Math.min(this.hi, Math.max(v0, v1));
    return this.lo <= this.hi;
  }

  private append(lo: number, hi: number): void {
    if (lo > hi) return;
    this.intervals[this.n++] = lo;
    this.intervals[this.n++] = hi;
  }
}
