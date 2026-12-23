/**
 * Contact between the car's outline and the solids of a world (E2-S17).
 *
 * The outline is a box in the body frame; a solid is a vertical cylinder. The
 * closest point of the box footprint to the cylinder axis gives depth and
 * normal, and a penalty force with damping and friction acts there. The point
 * contacts of `ObstacleSampler` are separate and unchanged.
 */
import * as THREE from 'three';

/** `rigid` stops the car, `post` gives way under a hit, `brush` only drags. */
export type SolidKind = 'rigid' | 'post' | 'brush';

/** Vertical cylinder; `base` and `top` are absolute world heights. */
export interface SolidSpec {
  x: number;
  z: number;
  radius: number;
  base: number;
  top: number;
  kind: SolidKind;
}

export interface Solid extends Readonly<SolidSpec> {
  /** A broken post no longer collides until `restore`. */
  broken: boolean;
  /** Impulse a post has taken above what it holds [N·s]. */
  strain: number;
  /** Unit direction the post was pushed in, for the fall. */
  fallX: number;
  fallZ: number;
}

export interface SolidField {
  /** Writes into `out` the standing solids within `reach` of (x, z); returns how many. */
  query(x: number, z: number, reach: number, out: Solid[]): number;
  /** Loads a post with `force` [N] for `dt`, pushed towards (dirX, dirZ). */
  knock(solid: Solid, force: number, dt: number, dirX: number, dirZ: number): void;
  /** Stands every post up again. */
  restore(): void;
}

/** Body box of a car, body frame from the centre of mass [m]. */
export interface OutlineSpec {
  halfWidth: number;
  front: number;
  rear: number;
  /** Underside: what stands lower passes under the car. */
  bottom: number;
  top: number;
}

/** The box as seen from above, with its height band. */
export interface OutlineFrame {
  cx: number;
  cy: number;
  cz: number;
  /** Horizontal forward (fx, fz) and side (body +X) = (fz, -fx). */
  fx: number;
  fz: number;
  halfLength: number;
  halfWidth: number;
  halfHeight: number;
  /** Rise of the box per metre along forward and side. */
  slopeForward: number;
  slopeSide: number;
}

export interface OutlineContact {
  /** Contact point. */
  x: number;
  y: number;
  z: number;
  /** Unit normal from the solid into the car. */
  nx: number;
  ny: number;
  nz: number;
  depth: number;
}

export function makeOutlineFrame(): OutlineFrame {
  return { cx: 0, cy: 0, cz: 0, fx: 0, fz: 1, halfLength: 0, halfWidth: 0, halfHeight: 0, slopeForward: 0, slopeSide: 0 };
}

export function makeOutlineContact(): OutlineContact {
  return { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, depth: 0 };
}

/** A solid that only grazes the underside lifts the car over instead of stopping it [m]. */
const GRAZE = 0.07;
/** A solid already under the car is ridden over up to this vertical overlap [m]. */
const UNDER = 0.2;
/** Below this, the car counts as upright and its height band follows its slope. */
const UPRIGHT = 0.5;

/** Projects the body box of `o` at pose (position, q) onto the ground plane. */
export function outlineFrameInto(o: OutlineSpec, position: THREE.Vector3, q: THREE.Quaternion, out: OutlineFrame): void {
  const { x, y, z, w } = q;
  // Columns of the rotation matrix: body X, Y and Z in world axes.
  const xx = 1 - 2 * (y * y + z * z), xy = 2 * (x * y + z * w), xz = 2 * (x * z - y * w);
  const yx = 2 * (x * y - z * w), yy = 1 - 2 * (x * x + z * z), yz = 2 * (y * z + x * w);
  const zx = 2 * (x * z + y * w), zy = 2 * (y * z - x * w), zz = 1 - 2 * (x * x + y * y);
  // Heading; a car standing on its nose takes it from its roof instead.
  let fx = zx, fz = zz;
  if (fx * fx + fz * fz < 0.04) { fx = yx; fz = yz; }
  const len = Math.hypot(fx, fz) || 1;
  fx /= len;
  fz /= len;
  const midY = (o.top + o.bottom) / 2, midZ = (o.front + o.rear) / 2;
  const hl = (o.front - o.rear) / 2, hw = o.halfWidth, hh = (o.top - o.bottom) / 2;
  out.cx = position.x + yx * midY + zx * midZ;
  out.cy = position.y + yy * midY + zy * midZ;
  out.cz = position.z + yz * midY + zz * midZ;
  out.fx = fx;
  out.fz = fz;
  out.halfLength = hl * Math.abs(zx * fx + zz * fz) + hh * Math.abs(yx * fx + yz * fz) + hw * Math.abs(xx * fx + xz * fz);
  out.halfWidth = hw * Math.abs(xx * fz - xz * fx) + hh * Math.abs(yx * fz - yz * fx) + hl * Math.abs(zx * fz - zz * fx);
  if (yy > UPRIGHT) {
    const along = zx * fx + zz * fz, across = xx * fz - xz * fx;
    out.slopeForward = Math.abs(along) > 0.3 ? zy / along : 0;
    out.slopeSide = Math.abs(across) > 0.3 ? xy / across : 0;
    out.halfHeight = hh;
  } else {
    out.slopeForward = out.slopeSide = 0;
    out.halfHeight = hw * Math.abs(xy) + hh * Math.abs(yy) + hl * Math.abs(zy);
  }
}

/** Fills `out` and returns true when the solid overlaps the box. */
export function outlineContactInto(
  f: OutlineFrame, s: Readonly<SolidSpec>, height: number, out: OutlineContact,
): boolean {
  const dx = s.x - f.cx, dz = s.z - f.cz;
  // Solid axis in the box footprint: u forward, w towards body +X.
  const u = dx * f.fx + dz * f.fz;
  const w = dx * f.fz - dz * f.fx;
  let cu = u < -f.halfLength ? -f.halfLength : u > f.halfLength ? f.halfLength : u;
  let cw = w < -f.halfWidth ? -f.halfWidth : w > f.halfWidth ? f.halfWidth : w;
  const inside = cu === u && cw === w;
  let nu: number, nw: number, depth: number;
  if (inside) {
    // Axis under the car: leave through the nearest face.
    const mu = f.halfLength - Math.abs(u), mw = f.halfWidth - Math.abs(w);
    if (mu < mw) {
      nu = u < 0 ? 1 : -1;
      nw = 0;
      depth = s.radius + mu;
      cu = u < 0 ? -f.halfLength : f.halfLength;
    } else {
      nu = 0;
      nw = w < 0 ? 1 : -1;
      depth = s.radius + mw;
      cw = w < 0 ? -f.halfWidth : f.halfWidth;
    }
  } else {
    const gu = cu - u, gw = cw - w;
    const d = Math.sqrt(gu * gu + gw * gw);
    depth = s.radius - d;
    if (depth <= 0) return false;
    nu = gu / d;
    nw = gw / d;
  }
  const mid = f.cy + f.slopeForward * cu + f.slopeSide * cw;
  const low = Math.max(mid - f.halfHeight, s.base);
  const high = Math.min(mid + f.halfHeight, s.top);
  const overlap = high - low;
  if (overlap <= 0) return false;
  out.x = f.cx + f.fx * cu + f.fz * cw;
  out.z = f.cz + f.fz * cu - f.fx * cw;
  // At the height of the centre of mass when the solid reaches it: a trunk
  // yaws the car but does not flip it.
  out.y = height < low ? low : height > high ? high : height;
  if (s.top < mid + f.halfHeight && (overlap < GRAZE || inside && overlap < UNDER)) {
    out.nx = out.nz = 0;
    out.ny = 1;
    out.depth = overlap;
    return true;
  }
  out.nx = f.fx * nu + f.fz * nw;
  out.ny = 0;
  out.nz = f.fz * nu - f.fx * nw;
  out.depth = depth;
  return true;
}

// ---------- Rigid solids (trunks, palms, boulders) ----------
const SOLID_K = 900_000; // N/m
const SOLID_C = 45_000; // N·s/m
const SOLID_FMAX = 900_000; // N — high enough to stop the car at top speed
/** Share of the spring left while separating, so a crash does not bounce. */
const SOLID_REBOUND = 0.08;
/** Separation speed over which the spring softens, without a step at rest [m/s]. */
const REBOUND_SPEED = 0.25;
/** Depth over which damping fades in, so a first touch is not a hammer blow [m]. */
const DAMP_DEPTH = 0.02;
const SOLID_MU = 0.4;
const SOLID_CT = 8_000; // N·s/m
/** Penetration tolerated before the body is moved back out [m]. */
const SOLID_MAX_PEN = 0.12;
// ---------- Riding over the underside ----------
const RIDE_K = 120_000; // N/m
const RIDE_C = 8_000; // N·s/m
// ---------- Posts ----------
const POST_K = 150_000; // N/m
const POST_C = 4_000; // N·s/m
const POST_FMAX = 40_000; // N
// ---------- Shrubs ----------
const BRUSH_C = 450; // N·s/m per fully overlapped shrub
const BRUSH_FMAX = 4_000; // N
/** Overlap depth that counts as a full shrub [m]. */
const BRUSH_DEPTH = 0.8;

/** Closing speed below which a new touch makes no sound [m/s]. */
const QUIET_SPEED = 0.8;
/** A post never sounds harder than this closing speed [m/s]. */
const POST_SOUND_SPEED = 4;
/** Upper bound of solids inside the car's reach. */
const BUFFER = 64;

/** Applies the solids to one car; all scratch is preallocated. */
export class SolidContacts {
  /** How much foliage the car is pushing through, 0..1 (audio). */
  brush = 0;
  /** Closing speed of the hardest new hit not yet taken by the audio [m/s]. */
  impact = 0;
  private touching = false;
  private outline!: OutlineSpec;
  private reach = 0;
  private count = 0;
  private readonly near: Solid[] = new Array(BUFFER);
  private readonly frame = makeOutlineFrame();
  private readonly contact = makeOutlineContact();

  setCar(outline: OutlineSpec): void {
    this.outline = outline;
    this.reach = Math.hypot(Math.max(outline.front, -outline.rear), outline.halfWidth, outline.top - outline.bottom);
  }

  reset(): void {
    this.brush = 0;
    this.impact = 0;
    this.touching = false;
    this.count = 0;
  }

  /** Accumulates forces and torques on the chassis for this substep. */
  apply(
    dt: number, field: SolidField, position: THREE.Vector3, q: THREE.Quaternion, velocity: THREE.Vector3,
    omega: THREE.Vector3, force: THREE.Vector3, applied: THREE.Vector3, torque: THREE.Vector3,
  ): void {
    this.count = field.query(position.x, position.z, this.reach, this.near);
    let foliage = 0, touching = false;
    if (this.count > 0) outlineFrameInto(this.outline, position, q, this.frame);
    const c = this.contact;
    for (let i = 0; i < this.count; i++) {
      const s = this.near[i];
      if (!outlineContactInto(this.frame, s, position.y, c)) continue;
      if (s.kind === 'brush') {
        foliage += Math.min(1, c.depth / BRUSH_DEPTH);
        continue;
      }
      const rx = c.x - position.x, ry = c.y - position.y, rz = c.z - position.z;
      // Velocity of the contact point: v + ω × r.
      const vx = velocity.x + omega.y * rz - omega.z * ry;
      const vy = velocity.y + omega.z * rx - omega.x * rz;
      const vz = velocity.z + omega.x * ry - omega.y * rx;
      const vn = vx * c.nx + vy * c.ny + vz * c.nz;
      let fn: number;
      if (c.ny > 0) {
        fn = Math.max(0, RIDE_K * c.depth - RIDE_C * vn);
      } else if (s.kind === 'post') {
        fn = Math.min(POST_FMAX, POST_K * c.depth + POST_C * Math.max(0, -vn));
        field.knock(s, fn, dt, -c.nx, -c.nz);
      } else {
        const spring = vn <= 0 ? 1 : Math.max(SOLID_REBOUND, 1 - vn / REBOUND_SPEED);
        fn = Math.min(SOLID_FMAX, SOLID_K * c.depth * spring
          + SOLID_C * Math.max(0, -vn) * Math.min(1, c.depth / DAMP_DEPTH));
      }
      if (fn <= 0) continue;
      if (c.ny === 0) {
        touching = true;
        const closing = s.kind === 'post' ? Math.min(-vn, POST_SOUND_SPEED) : -vn;
        if (!this.touching && closing > QUIET_SPEED && closing > this.impact) this.impact = closing;
      }
      let px = c.nx * fn, py = c.ny * fn, pz = c.nz * fn;
      const tx = vx - c.nx * vn, ty = vy - c.ny * vn, tz = vz - c.nz * vn;
      const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (vt > 1e-4) {
        const ft = Math.min(SOLID_MU * fn, SOLID_CT * vt) / vt;
        px -= tx * ft;
        py -= ty * ft;
        pz -= tz * ft;
      }
      force.x += px; force.y += py; force.z += pz;
      applied.x += px; applied.y += py; applied.z += pz;
      torque.x += ry * pz - rz * py;
      torque.y += rz * px - rx * pz;
      torque.z += rx * py - ry * px;
    }
    this.touching = touching;
    this.brush = foliage > 1 ? 1 : foliage;
    if (foliage > 0) {
      // Foliage drags at the centre of mass: it slows the car without turning it.
      const speed = Math.hypot(velocity.x, velocity.z);
      if (speed > 1e-4) {
        const drag = Math.min(BRUSH_FMAX, BRUSH_C * Math.min(2, foliage) * speed) / speed;
        force.x -= velocity.x * drag; force.z -= velocity.z * drag;
        applied.x -= velocity.x * drag; applied.z -= velocity.z * drag;
      }
    }
  }

  /**
   * After integration: penalty forces alone let a fast car sink into a trunk,
   * so the excess is moved back out and the approach speed removed. This never
   * adds speed.
   */
  correct(position: THREE.Vector3, q: THREE.Quaternion, velocity: THREE.Vector3): void {
    const c = this.contact;
    for (let i = 0; i < this.count; i++) {
      const s = this.near[i];
      if (s.kind !== 'rigid') continue;
      outlineFrameInto(this.outline, position, q, this.frame);
      if (!outlineContactInto(this.frame, s, position.y, c) || c.ny > 0 || c.depth <= SOLID_MAX_PEN) continue;
      const lift = (c.depth - SOLID_MAX_PEN) * 0.8;
      position.x += c.nx * lift;
      position.z += c.nz * lift;
      const vn = velocity.x * c.nx + velocity.z * c.nz;
      if (vn < 0) {
        velocity.x -= c.nx * vn * 0.6;
        velocity.z -= c.nz * vn * 0.6;
      }
    }
  }
}
