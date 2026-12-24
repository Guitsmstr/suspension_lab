import * as THREE from 'three';
import { groundMaterial, type GroundBody } from '../cocora/groundMaterial';
import type { ShadeWindow } from '../cocora/shade';
import { refresh } from '../refresh';
import { BEHIND as MIRRORED, DIRECT } from '../../render/layers';
import { DRAWN } from './drawOrder';
import { BlockUpload } from './blockUpload';
import { VERGE, WORDS } from './groundGrid';
import { FINE, UNPACK_GLSL, WOODS_GLSL } from './groundView';
import type { JobOwner, JobPool } from './jobPool';
import type { Job } from './jobs';
import { DRIVE_LENGTH, trail, trailHalfWidth } from './route';
import {
  COLUMNS, LENGTHS, LENGTH_ROWS, MAP_ACROSS, MAP_ALONG, MAP_WIDTH, PIECE, PIECES, RIBBON, RIBBON_WORDS, RING, ROWS, SPREAD, lengthOrigin, pieceOrigin,
} from './trailStrip';

/** Pieces kept behind the car; the rest of the ring lies ahead. */
const BEHIND = 6;
/** The strip is drawn in full to this distance and has halved its rows and columns a little further [m]. */
const FULL = [8, 14] as const;
/** The far end of the strip dissolves into the ribbon over this length [m]. */
const DISSOLVE = 22;

/** Lengths of the ribbon further away than this are thinner than a pixel [m]. */
const RIBBON_REACH = 1700;

/** Shortest way along the lap from `b` to `a` [m]. */
export function lapDelta(a: number, b: number): number {
  const d = a - b;
  return d - DRIVE_LENGTH * Math.round(d / DRIVE_LENGTH);
}

const STRIP: Omit<GroundBody, 'uniforms'> = {
  key: 'strip', fine: FINE, moor: true, woods: WOODS_GLSL, faces: true, puddles: true,
  head: /* glsl */`attribute vec4 piece; uniform highp usampler2DArray pieces; varying vec2 vTrail; varying float vAlong;${UNPACK_GLSL}
uvec4 rowAt(vec2 g) { return texelFetch(pieces, ivec3(g, piece.w), 0); }`,
  place: /* glsl */`
vec2 g0 = position.xz, g1 = g0 - mod(g0, 2.);
float slide = clamp((abs(piece.z + g0.y * ${(PIECE / ROWS).toFixed(4)}) - ${FULL[0]}.) / ${FULL[1] - FULL[0]}., 0., 1.);
uvec4 t0 = rowAt(g0);
vec2 b = unpackUnorm2x16(t0.x); float y = uintBitsToFloat(t0.y), o = unpackUnorm2x16(t0.z).y;
vec3 gUp = upFrom(bytesOf(t0.z).xy); vExtra = bytesOf(t0.w); vSplat = vec4(0.);
if (slide > 0. && g0 != g1) {
  uvec4 t1 = rowAt(g1);
  b = mix(b, unpackUnorm2x16(t1.x), slide); y = mix(y, uintBitsToFloat(t1.y), slide); o = mix(o, unpackUnorm2x16(t1.z).y, slide);
  g0 = mix(g0, g1, slide);
}
vAlong = piece.z + g0.y * ${(PIECE / ROWS).toFixed(4)};
vTrail = vec2((o * 16. - 8.) / ${MAP_WIDTH.toFixed(1)} + .5, (piece.w + g0.y / ${ROWS}.) / ${RING}.);
vec3 gAt = vec3(piece.x + (b.x - .5) * ${(2 * SPREAD).toFixed(1)}, y, piece.y + (b.y - .5) * ${(2 * SPREAD).toFixed(1)});`,
  fragmentHead: 'uniform sampler2D trailGround, trailCover; uniform vec2 stripEnds; varying vec2 vTrail; varying float vAlong;',
  refine: /* glsl */`
float left = min(vAlong - stripEnds.x, stripEnds.y - vAlong) / ${DISSOLVE}.;
if (left < 1. && left < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))) discard;
vec4 tg = texture2D(trailGround, vTrail); w = texture2D(trailCover, vTrail);
vec2 tn = tg.xy * 2. - 1.; wn = vec3(tn.x, sqrt(max(.05, 1. - dot(tn, tn))), tn.y); tree = tg.z; wet = tg.w;
// Nothing grows on the walls of the holes that wheels dig.
bed = max(vExtra.z, 1. - smoothstep(1.7, 2.4, abs(vTrail.x - .5) * ${MAP_WIDTH.toFixed(1)}));`,
};

const LAP: Omit<GroundBody, 'uniforms'> = {
  key: 'ribbon', fine: FINE, moor: true, woods: WOODS_GLSL, faces: true, puddles: true,
  head: /* glsl */`attribute uvec4 where; attribute uvec3 what; uniform vec3 lapEye; uniform vec2 stripEnds;${UNPACK_GLSL}`,
  place: /* glsl */`
vec3 gAt = vec3(uintBitsToFloat(where.x), uintBitsToFloat(where.y), uintBitsToFloat(where.z)), gUp = upFrom(bytesOf(what.x).xy);
vSplat = bytesOf(what.y); vExtra = bytesOf(what.z);
float along = uintBitsToFloat(where.w) - lapEye.x; along -= lapEye.y * floor(along / lapEye.y + .5);
// Gives way under the strip, whose fine relief takes over.
float under = smoothstep(0., 6., min(along - stripEnds.x, stripEnds.y - along) - ${DISSOLVE}.);
gAt.y -= .03 + .5 * under;`,
  // The land it crosses is coarser far away: lean towards the eye by as much as that can be off.
  depth: 'vec4 lean = projectionMatrix * vec4(mvPosition.xyz * (1. - .006 * (1. - under)), 1.); gl_Position.z = lean.z / lean.w * gl_Position.w;',
};

/** Pieces of the strip drawn with every row and column, or with some of them. */
interface Strip { readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry>; readonly piece: THREE.InstancedBufferAttribute }

/** The trail: a fine strip around the car and a light ribbon for the rest of the lap. */
export class TrailView implements JobOwner {
  readonly group = new THREE.Group();
  private readonly held = new Int32Array(RING).fill(-1);
  private readonly ready = new Uint8Array(RING);
  private next = 0;
  /** Where the car is along the lap [m]. */
  s = 0;
  private nextLength = 0;
  private readonly data = new Uint32Array(RING * (ROWS + 1) * (COLUMNS + 1) * WORDS);
  private readonly heights = new Float32Array(this.data.buffer);
  private readonly pieces: THREE.DataArrayTexture;
  private readonly ground = mapTexture();
  private readonly cover = mapTexture();
  private readonly uploads = [this.ground, this.cover].map((map) => new BlockUpload(map, MAP_ACROSS, MAP_ALONG));
  /** Ends of the strip before and beyond the car [m]. */
  private readonly ends = { value: new THREE.Vector2() };
  private readonly lapEye = { value: new THREE.Vector3(0, DRIVE_LENGTH, 0) };
  private readonly strips: readonly Strip[];
  /** For the mirrors, which show no finer detail. */
  private readonly behind: readonly Strip[];
  /** Pieces around the car that are there, counted from the one it is on. */
  private first = 0;
  private last = -1;
  private readonly ribbon: THREE.MeshStandardMaterial;
  private readonly origin = { x: 0, z: 0 };
  private readonly lengths: THREE.Mesh<THREE.BufferGeometry>[] = [];

  constructor(shade: ShadeWindow, private readonly anchor: THREE.Vector3) {
    const pieces = this.pieces = new THREE.DataArrayTexture(this.data, COLUMNS + 1, ROWS + 1, RING);
    pieces.format = THREE.RGBAIntegerFormat;
    pieces.type = THREE.UnsignedIntType;
    pieces.internalFormat = 'RGBA32UI';
    pieces.needsUpdate = true;
    const material = groundMaterial(shade, { ...STRIP, uniforms: { pieces: { value: pieces }, trailGround: { value: this.ground }, trailCover: { value: this.cover }, stripEnds: this.ends } });
    const strip = (stride: number, layer: number): Strip => {
      const geo = stripGeometry(stride), piece = new THREE.InstancedBufferAttribute(new Float32Array(RING * 4), 4).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('piece', piece);
      const mesh = new THREE.Mesh(geo, material);
      mesh.name = `drive-trail-${stride}`;
      mesh.renderOrder = DRAWN.trail;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.layers.set(layer);
      this.group.add(mesh);
      return { mesh, piece };
    };
    this.strips = [strip(1, DIRECT), strip(2, DIRECT)];
    this.behind = [strip(4, MIRRORED)];
    this.ribbon = groundMaterial(shade, { ...LAP, uniforms: { lapEye: this.lapEye, stripEnds: this.ends } });
    this.group.name = 'drive-trail';
  }

  /** Metres until the next missing piece around `s` should be there; Infinity when none is missing. */
  urgency(): number {
    const here = Math.floor(this.s / PIECE);
    let best = Infinity;
    for (let k = -BEHIND; k < RING - BEHIND; k++) {
      const piece = (here + k + PIECES) % PIECES, need = (k < 0 ? -2 * k : k) * PIECE - 60;
      if (this.held[piece % RING] === piece || need >= best) continue;
      best = need;
      this.next = piece;
    }
    // The ribbon is wanted soon, but nothing close by waits for it.
    if (best <= 0 || this.nextLength === LENGTHS) return best;
    this.next = -1;
    return 0;
  }

  fetch(pool: JobPool): void {
    if (this.next < 0) {
      pool.request('length', this.nextLength++);
      return;
    }
    const slot = this.next % RING;
    this.held[slot] = this.next;
    this.ready[slot] = 0;
    pool.request('piece', this.next);
  }

  finish(job: Readonly<Job>): void {
    if (job.kind === 'length') this.addLength(job);
    else this.addPiece(job);
  }

  private addPiece({ a, buffers }: Readonly<Job>): void {
    const slot = a % RING;
    if (this.held[slot] !== a) return;
    this.ready[slot] = 1;
    this.data.set(new Uint32Array(buffers[0]), slot * (ROWS + 1) * (COLUMNS + 1) * WORDS);
    this.pieces.addLayerUpdate(slot);
    this.pieces.needsUpdate = true;
    [this.ground, this.cover].forEach((texture, k) => {
      const map = new Uint8Array(buffers[k + 1]);
      (texture.image.data as Uint8Array).set(map, slot * MAP_ALONG * MAP_ACROSS * 4);
      this.uploads[k].put(map, 0, slot * MAP_ALONG);
    });
  }

  private addLength({ a, buffers }: Readonly<Job>): void {
    const geo = new THREE.BufferGeometry(), words = new THREE.InterleavedBuffer(new Uint32Array(buffers[0].slice(0)), RIBBON_WORDS), index: number[] = [];
    for (let row = 0; row < LENGTH_ROWS; row++) for (let c = 0; c < RIBBON - 1; c++) {
      const v = row * RIBBON + c, u = v + RIBBON;
      index.push(v, u, v + 1, v + 1, u, u + 1);
    }
    geo.setAttribute('where', new THREE.InterleavedBufferAttribute(words, 4, 0));
    geo.setAttribute('what', new THREE.InterleavedBufferAttribute(words, 3, 4));
    geo.setIndex(index);
    const floats = new Float32Array(words.array.buffer), box = new THREE.Box3(), at = new THREE.Vector3();
    for (let v = 0; v < words.count; v++) box.expandByPoint(at.fromArray(floats, v * RIBBON_WORDS));
    geo.boundingBox = box;
    geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    lengthOrigin(a, this.origin);
    const mesh = new THREE.Mesh(geo, this.ribbon);
    mesh.name = `drive-lap-${a}`;
    mesh.position.set(this.origin.x, 0, this.origin.z);
    mesh.updateMatrixWorld();
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.lengths.push(mesh);
  }

  /** Per frame: the pieces around `s` that have arrived; the car is at (x, z). */
  update(dt: number, x: number, z: number, frustum: THREE.Frustum): void {
    for (const mesh of this.lengths) {
      const { center, radius } = mesh.geometry.boundingSphere!, dx = mesh.position.x + center.x - x, dz = mesh.position.z + center.z - z;
      mesh.visible = Math.sqrt(dx * dx + dz * dz) < RIBBON_REACH + radius;
    }
    const { ends, s } = this, here = Math.floor(s / PIECE);
    let first = 0, last = -1;
    const has = (k: number): boolean => { const piece = (here + k + PIECES) % PIECES; return this.held[piece % RING] === piece && this.ready[piece % RING] === 1; };
    if (has(0)) {
      last = 0;
      while (first > -BEHIND && has(first - 1)) first--;
      while (last < RING - BEHIND - 1 && has(last + 1)) last++;
    }
    const into = s - here * PIECE, from = first * PIECE - into, to = (last + 1) * PIECE - into;
    // The ends draw out smoothly and never pass what is there.
    ends.value.x = Math.max(from, ends.value.x - 40 * dt);
    ends.value.y = last < 0 ? from : Math.min(to, ends.value.y + 40 * dt);
    this.lapEye.value.x = s;
    this.first = first;
    this.last = last;
    this.list(this.strips, frustum);
  }

  /** The same pieces for a mirror. */
  reflect(frustum: THREE.Frustum): void {
    this.list(this.behind, frustum);
  }

  private list(strips: readonly Strip[], frustum: THREE.Frustum): void {
    const { anchor, origin, s } = this, here = Math.floor(s / PIECE), into = s - here * PIECE;
    counts.fill(0);
    for (let k = this.first; k <= this.last; k++) {
      const piece = (here + k + PIECES) % PIECES, start = k * PIECE - into, fine = strips.length === 1 || (start < FULL[1] && start + PIECE > -FULL[1]) ? 0 : 1;
      const slot = piece % RING;
      trail.point((piece + 0.5) * PIECE, 0, middle);
      SPHERE.center.set(middle.x, this.heights[(slot * (ROWS + 1) * (COLUMNS + 1) + MIDDLE) * WORDS + 1], middle.z);
      SPHERE.radius = Math.hypot(PIECE / 2, trailHalfWidth(piece * PIECE) + VERGE) + 0.8;
      if (!frustum.intersectsSphere(SPHERE)) continue;
      pieceOrigin(piece, origin);
      strips[fine].piece.setXYZW(counts[fine]++, origin.x - anchor.x, origin.z - anchor.z, start, slot);
    }
    for (let i = 0; i < strips.length; i++) {
      const { mesh, piece } = strips[i];
      mesh.geometry.instanceCount = counts[i];
      mesh.visible = counts[i] > 0;
      mesh.position.copy(anchor);
      if (counts[i]) refresh(piece, counts[i] * 4);
    }
  }

  dispose(): void {
    this.pieces.dispose();
    this.ground.dispose();
    this.cover.dispose();
    this.ribbon.dispose();
    for (const child of this.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
      child.geometry.dispose();
      child.material.dispose();
    }
  }
}

/** Bounds of a piece around the middle of the trail in it, and the vertex there. */
const SPHERE = new THREE.Sphere(), MIDDLE = (ROWS / 2) * (COLUMNS + 1) + COLUMNS / 2;
const middle = { x: 0, z: 0, yaw: 0 };
/** Pieces listed for each strip. */
const counts = [0, 0];

function mapTexture(): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(RING * MAP_ALONG * MAP_ACROSS * 4), MAP_ACROSS, RING * MAP_ALONG);
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function stripGeometry(stride: number): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry(), nx = COLUMNS / stride, nz = ROWS / stride, n = nx + 1;
  const corners = new Float32Array(n * (nz + 1) * 3), index = new Uint16Array(nx * nz * 6);
  for (let j = 0, k = 0; j <= nz; j++) for (let i = 0; i <= nx; i++, k += 3) { corners[k] = i * stride; corners[k + 2] = j * stride; }
  for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * n + i, b = a + n;
    index.set([a, b, a + 1, a + 1, b, b + 1], k);
    k += 6;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(corners, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.instanceCount = 0;
  return geo;
}
