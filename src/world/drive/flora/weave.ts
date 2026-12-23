import * as THREE from 'three';
import { orderByRank, rankOf } from '../thinning';
import { cellUv, type Cell } from './atlas';

export type Rgb = readonly [number, number, number];

/** Turn between one leaf and the next around a stem [rad]. */
export const GOLDEN = 2.39996;
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const dim = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

/** Points a leaf `tilt` radians away from the vertical, its upper side towards the sky. */
export function aim(turn: number, tilt: number, way: THREE.Vector3, face: THREE.Vector3): void {
  const s = Math.sin(tilt), c = Math.cos(tilt);
  way.set(Math.cos(turn) * s, c, Math.sin(turn) * s);
  face.set(-Math.cos(turn) * c, s, -Math.sin(turn) * c);
}

/** How a sheet moves and takes light. */
export interface Trait {
  /** Sway of the limb it grows on, and flutter of its own tip [m]. */
  sway?: number;
  flutter?: number;
  /** Share of sun that shines through. */
  through?: number;
  /** Both faces are real: the far one turns its normal. Crown sprays keep the normal of the crown. */
  twoSided?: boolean;
  /** The far face shows the cell below this one in the atlas. */
  lined?: boolean;
}

export interface Leaf extends Trait {
  cell: Cell;
  at: THREE.Vector3;
  /** Growing direction, and the side its upper face looks to. */
  way: THREE.Vector3;
  face: THREE.Vector3;
  length: number;
  width: number;
  /** Bend away from `face`, from root to tip [rad]. */
  curl?: number;
  /** Lift of both edges over the midrib, as a share of the width. */
  fold?: number;
  segments: number;
  /** Tint at root and tip. */
  root: Rgb;
  tip: Rgb;
  /** Part of the cell across: a mirrored half for each side of a frond. */
  half?: boolean;
  /** Drawn from the top of the cell down: moss and dry leaves. */
  hang?: boolean;
  /** Direction across the sheet where it is not square to `way`: fringes that follow a sloping limb. */
  along?: THREE.Vector3;
  /** Normal shared by the whole sheet, for sprays that shade with their crown. */
  normal?: THREE.Vector3;
  /** Part of a dense core that stays at every distance. */
  fixed?: boolean;
}

export interface Ring { at: THREE.Vector3; radius: number; tone: Rgb; sway: number }

const x = new THREE.Vector3(), way = new THREE.Vector3(), up = new THREE.Vector3(), at = new THREE.Vector3(), n = new THREE.Vector3(), across = new THREE.Vector3(), out = new THREE.Vector3(), middle = new THREE.Vector3();
const NOWHERE = new THREE.Vector3();

/** Gathers leaves, limbs and mats into one indexed geometry. */
export class Weave {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  private readonly trait: number[] = [];
  /** Way from the rib or middle of the leaf, and its rank (`thinning.ts`). */
  private readonly thin: number[] = [];
  private readonly index: number[] = [];
  /** The same shape in fewer triangles, for plants far away. */
  private readonly coarse: number[] = [];
  private casting = Infinity;
  private leaves = 0;

  get vertices(): number {
    return this.pos.length / 3;
  }

  /** `swing` is the share of the flutter that reaches this vertex; one that belongs to no leaf stays at every distance. */
  vertex(p: THREE.Vector3, normal: THREE.Vector3, u: number, v: number, tone: Rgb, trait: Trait, swing = 1, out = NOWHERE, rank = 0): number {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(normal.x, normal.y, normal.z);
    this.uv.push(u, v);
    this.col.push(...tone);
    this.trait.push(trait.sway ?? 0, (trait.flutter ?? 0) * swing, trait.through ?? 0, trait.lined ? 2 : trait.twoSided ? 1 : 0);
    this.thin.push(out.x, out.y, out.z, rank);
    return this.pos.length / 3 - 1;
  }

  /** Triangles between vertices already made. */
  join(...corners: number[]): void {
    this.index.push(...corners);
    this.coarse.push(...corners);
  }

  /** A strip that follows its own bend: a leaf, a spray, a beard. */
  leaf(l: Leaf): void {
    const [u0, v0, du, dv] = cellUv(l.cell);
    const columns = l.fold ? [-1, 0, 1] : [-1, 1], m = columns.length, first = this.vertices, rank = l.fixed ? 0 : rankOf(this.leaves++);
    // Long leaves narrow to their rib, broad sprays shrink to their middle.
    const slim = l.length > 1.5 * l.width;
    way.copy(l.way).normalize();
    if (l.along) x.copy(l.along);
    else x.crossVectors(way, l.face).normalize();
    up.crossVectors(x, way).normalize();
    at.copy(l.at);
    middle.copy(at).addScaledVector(way, l.length / 2);
    for (let i = 0; i <= l.segments; i++) {
      const t = i / l.segments;
      for (const s of columns) {
        const w = s * l.width / 2, lift = Math.abs(s) * (l.fold ?? 0) * l.width;
        across.copy(at).addScaledVector(x, w).addScaledVector(up, lift);
        if (l.normal) n.copy(l.normal).addScaledVector(way, 0.25 * (t - 0.3)).normalize();
        else n.copy(up).addScaledVector(x, -s * 2 * (l.fold ?? 0)).normalize();
        this.vertex(across, n, u0 + du * (l.half ? Math.abs(s) : (s + 1) / 2), v0 + dv * (l.hang ? 1 - t : t), mix(l.root, l.tip, t), l, t * t, l.fixed ? NOWHERE : out.copy(across).sub(slim ? at : middle), rank);
      }
      const turn = (l.curl ?? 0) / l.segments * (0.5 + t);
      at.addScaledVector(way, l.length / l.segments * Math.cos(turn / 2)).addScaledVector(up, -l.length / l.segments * Math.sin(turn / 2));
      way.addScaledVector(up, -Math.tan(turn)).normalize();
      up.crossVectors(x, way).normalize();
    }
    for (let i = 0; i < l.segments; i++) for (let k = 0; k < m - 1; k++) {
      const a = first + i * m + k;
      this.index.push(a, a + 1, a + m, a + 1, a + m + 1, a + m);
    }
    // From afar the edges alone, bent once.
    const bent = [0, ...(l.segments > 1 ? [l.segments + 1 >> 1] : []), l.segments].map((i) => first + i * m);
    for (let i = 0; i + 1 < bent.length; i++) this.coarse.push(bent[i], bent[i] + m - 1, bent[i + 1], bent[i] + m - 1, bent[i + 1] + m - 1, bent[i + 1]);
  }

  /**
   * A limb through `rings`, which stand `1 / perTile` of a tile apart so the
   * bark never has to wrap inside the atlas. `lump(angle, i)` swells it.
   */
  tube(cell: Cell, rings: readonly Ring[], sides: number, turns: number, perTile: number, lump: (angle: number, ring: number) => number = () => 1): void {
    const [u0, v0, du, dv] = cellUv(cell), per = Math.max(1, Math.round(sides / turns)), around = per * turns;
    const frame = new THREE.Vector3(1, 0, 0), side = new THREE.Vector3(), last = rings.length - 1;
    const rim = rings.map((r, i) => {
      way.copy(rings[Math.min(last, i + 1)].at).sub(rings[Math.max(0, i - 1)].at).normalize();
      frame.addScaledVector(way, -frame.dot(way)).normalize();
      side.crossVectors(way, frame);
      return Array.from({ length: around }, (_, k) => {
        const a = k / around * Math.PI * 2, reach = r.radius * lump(a, i);
        return r.at.clone().addScaledVector(frame, Math.cos(a) * reach).addScaledVector(side, Math.sin(a) * reach);
      });
    });
    const made = new Map<string, number>();
    /** Ring, side, and place inside the tile in steps; neighbours share a vertex unless a tile ends there. */
    const corner = (i: number, k: number, column: number, row: number): number => {
      const key = `${i} ${k} ${column} ${row}`, known = made.get(key);
      if (known !== undefined) return known;
      const p = rim[i][k % around];
      across.copy(rim[i][(k + 1) % around]).sub(rim[i][(k + around - 1) % around]);
      n.crossVectors(across, up.copy(rim[Math.min(last, i + 1)][k % around]).sub(rim[Math.max(0, i - 1)][k % around])).normalize();
      const v = this.vertex(p, n, u0 + du * column / per, v0 + dv * row / perTile, rings[i].tone, { sway: rings[i].sway });
      made.set(key, v);
      return v;
    };
    const skin = (index: number[], up: number, round: number): void => {
      for (let i = 0; i < last; i += up) for (let k = 0; k < around; k += round) {
        const c = k % per, r = i % perTile, rise = Math.min(up, last - i);
        const a = corner(i, k % around, c, r), b = corner(i, (k + round) % around, c + round, r);
        const d = corner(i + rise, k % around, c, r + rise), e = corner(i + rise, (k + round) % around, c + round, r + rise);
        index.push(a, b, d, b, e, d);
      }
    };
    skin(this.index, 1, 1);
    // From afar one ring to a tile, and every other side.
    skin(this.coarse, perTile, per > 2 && per % 2 === 0 ? 2 : 1);
  }

  /** A round leaf held at its centre: `rim(angle, corner)` places each corner, `corner` times the half side away. */
  disc(cell: Cell, hub: THREE.Vector3, axis: THREE.Vector3, rim: (angle: number, corner: number) => { p: THREE.Vector3; n: THREE.Vector3 }, tone: Rgb, trait: Trait): void {
    const corners = 8, corner = 1 / Math.cos(Math.PI / corners), [u0, v0, du, dv] = cellUv(cell), centre = this.vertex(hub, axis, u0 + du / 2, v0 + dv / 2, dim(tone, 0.8), trait, 0.2, NOWHERE, rankOf(this.leaves));
    for (let k = 0; k < corners; k++) {
      const a = (k + 0.5) / corners * Math.PI * 2, { p, n: normal } = rim(a, corner);
      this.vertex(p, normal, u0 + du * (0.5 + 0.5 * corner * Math.cos(a)), v0 + dv * (0.5 + 0.5 * corner * Math.sin(a)), tone, trait, 1, out.copy(p).sub(hub), rankOf(this.leaves));
      this.index.push(centre, centre + 1 + (k + 1) % corners, centre + 1 + k);
      if (k % 2 === 0) this.coarse.push(centre, centre + 1 + (k + 2) % corners, centre + 1 + k);
    }
    this.leaves++;
  }

  /** What is made from here on throws no shadow. */
  unshadowed(): void {
    this.casting = this.index.length / 3;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('trait', new THREE.Float32BufferAttribute(this.trait, 4));
    g.setAttribute('thin', new THREE.Float32BufferAttribute(this.thin, 4));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return orderByRank(g, this.index, this.coarse, (v) => this.thin[v * 4 + 3], (t) => t < this.casting);
  }
}
