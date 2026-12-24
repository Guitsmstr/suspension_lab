import * as THREE from 'three';
import { addAir } from '../cocora/air';
import { billboardMaterial, cardGeometry, FAR_WOOD_GLSL, leafLight } from '../cocora/foliage';
import { cocoraTexture } from '../cocora/textures';
import { BEHIND, DIRECT } from '../../render/layers';
import { refresh } from '../refresh';
import { DITHER_GLSL } from './dissolve';
import { SIDES, type Impostors } from './impostors';
import type { JobOwner, JobPool } from './jobPool';
import type { Job, JobKind } from './jobs';
import type { Look } from './looks';
import { SPECIES } from './species';
import { CARD_SPECIES, CARD_WORDS, GROVES, KEPT_FAR, MOST_GROVES, MOST_PALMS, MOST_SINGLES, PALMS, SINGLES } from './woods';

const NONE = 0x7fffffff;
/** Single trees reach this far, and thin out from the first distance on [m]. */
const SINGLE_REACH = 640, THIN = 260;
/** Palms stand high over everything and are drawn on to here [m]. */
const PALM_REACH = 1500;
/** Groves take over between the first two and end at the third [m]. */
const GROVE_FROM = 430, GROVE_FULL = 640, GROVE_REACH = 2700;
/** In a mirror every tree is a card, from here on, and there are at most so many [m]. */
const MIRRORED = 5, MOST_BEHIND = 9000;

/** The cards that one kind of camera draws. */
interface Cards { readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>; readonly refs: THREE.InstancedBufferAttribute; readonly from: number }

/**
 * Cards in squares around the car. Their data lies in a texture, a row for
 * each square, and every frame lists the ones in view, nearest squares first.
 */
class CardField implements JobOwner {
  readonly group = new THREE.Group();
  readonly data: THREE.DataTexture;
  private readonly held: Int32Array;
  private readonly counts: Int32Array;
  private readonly low: Float32Array;
  private readonly high: Float32Array;
  private readonly next = { i: 0, j: 0 };
  private readonly ahead: Cards;
  private readonly behind: Cards;
  private readonly box = new THREE.Box3();
  private readonly order: number[] = [];
  private readonly squares: number;

  constructor(readonly kind: JobKind, private readonly side: number, from: number, private readonly reach: number,
    private readonly holds: number, private readonly tall: number, geometry: THREE.BufferGeometry, material: (data: THREE.Texture, mirrored: boolean) => THREE.Material, most: number, fromBehind = from) {
    const squares = this.squares = 2 * Math.ceil(reach / side) + 2, slots = squares * squares;
    this.held = new Int32Array(slots * 2).fill(NONE);
    this.counts = new Int32Array(slots).fill(-1);
    this.low = new Float32Array(slots);
    this.high = new Float32Array(slots);
    this.data = new THREE.DataTexture(new Float32Array(slots * holds * CARD_WORDS), holds * CARD_WORDS / 4, slots, THREE.RGBAFormat, THREE.FloatType);
    this.data.needsUpdate = true;
    const cards = (most: number, from: number, mirrored: boolean): Cards => {
      const refs = new THREE.InstancedBufferAttribute(new Uint32Array(most), 1).setUsage(THREE.DynamicDrawUsage), own = new THREE.InstancedBufferGeometry().setIndex(geometry.index);
      refs.gpuType = THREE.IntType;
      for (const [name, attribute] of Object.entries(geometry.attributes)) own.setAttribute(name, attribute);
      own.setAttribute('ref', refs);
      const mesh = new THREE.Mesh(own, material(this.data, mirrored));
      mesh.name = `drive-${kind}${mirrored ? '-behind' : ''}`;
      mesh.frustumCulled = false;
      // After the hills that hide most of them.
      mesh.renderOrder = 1;
      mesh.layers.set(mirrored ? BEHIND : DIRECT);
      this.group.add(mesh);
      return { mesh, refs, from };
    };
    this.ahead = cards(most, from, false);
    this.behind = cards(MOST_BEHIND, fromBehind, true);
  }

  private slot(i: number, j: number): number {
    const { squares: n } = this;
    return ((j % n + n) % n) * n + (i % n + n) % n;
  }

  private distance(i: number, j: number, x: number, z: number): number {
    const { side } = this, dx = Math.max(i * side - x, 0, x - (i + 1) * side), dz = Math.max(j * side - z, 0, z - (j + 1) * side);
    return Math.sqrt(dx * dx + dz * dz);
  }

  urgency(x: number, z: number): number {
    const { side, reach, held, next } = this;
    let best = Infinity;
    for (let j = Math.floor((z - reach) / side); j <= Math.floor((z + reach) / side); j++) for (let i = Math.floor((x - reach) / side); i <= Math.floor((x + reach) / side); i++) {
      const k = this.slot(i, j) * 2, d = this.distance(i, j, x, z);
      if (d >= reach || d >= best || (held[k] === i && held[k + 1] === j)) continue;
      best = d; next.i = i; next.j = j;
    }
    // Far squares fade in: they can wait for everything that is close.
    return best === Infinity ? best : best * 0.5;
  }

  fetch(pool: JobPool): void {
    const { i, j } = this.next, slot = this.slot(i, j);
    this.held[slot * 2] = i;
    this.held[slot * 2 + 1] = j;
    this.counts[slot] = -1;
    pool.request(this.kind, i, j);
  }

  finish({ a, b, buffers }: Readonly<Job>): void {
    const slot = this.slot(a, b), from = new Float32Array(buffers[0]), count = new Uint32Array(buffers[1])[0], row = this.holds * CARD_WORDS;
    if (this.held[slot * 2] !== a || this.held[slot * 2 + 1] !== b) return;
    let low = Infinity, high = -Infinity;
    for (let k = 0; k < count; k++) {
      low = Math.min(low, from[k * CARD_WORDS + 1]);
      high = Math.max(high, from[k * CARD_WORDS + 1]);
    }
    this.counts[slot] = count;
    this.low[slot] = low;
    this.high[slot] = high + this.tall;
    (this.data.image.data as Float32Array).set(from, slot * row);
    this.data.addUpdateRange(slot * row, row);
    this.data.needsUpdate = true;
  }

  update(x: number, z: number, frustum: THREE.Frustum): void {
    this.list(this.ahead, x, z, frustum);
  }

  /** The same cards for a mirror. */
  reflect(x: number, z: number, frustum: THREE.Frustum): void {
    this.list(this.behind, x, z, frustum);
  }

  private list({ mesh, refs: listed, from }: Cards, x: number, z: number, frustum: THREE.Frustum): void {
    const { side, reach, box, order } = this, refs = listed.array as Uint32Array;
    order.length = 0;
    const i0 = Math.floor((x - reach) / side), j0 = Math.floor((z - reach) / side), n = this.squares;
    for (let j = j0; j < j0 + n; j++) for (let i = i0; i < i0 + n; i++) {
      const slot = this.slot(i, j);
      if (this.held[slot * 2] !== i || this.held[slot * 2 + 1] !== j || this.counts[slot] <= 0 || this.distance(i, j, x, z) > reach) continue;
      const fx = Math.max(Math.abs(i * side - x), Math.abs((i + 1) * side - x)), fz = Math.max(Math.abs(j * side - z), Math.abs((j + 1) * side - z));
      if (fx * fx + fz * fz < from * from) continue;
      box.min.set(i * side - 8, this.low[slot], j * side - 8);
      box.max.set((i + 1) * side + 8, this.high[slot], (j + 1) * side + 8);
      if (frustum.intersectsBox(box)) order.push(Math.floor(this.distance(i, j, x, z)) * 4096 + slot);
    }
    order.sort(ascending);
    let count = 0;
    for (const code of order) {
      const slot = code % 4096;
      for (let k = 0; k < this.counts[slot] && count < refs.length; k++) refs[count++] = slot * this.holds + k;
    }
    mesh.geometry.instanceCount = count;
    mesh.visible = count > 0;
    refresh(listed, count);
  }

  dispose(): void {
    this.data.dispose();
    for (const { mesh } of [this.ahead, this.behind]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
const ascending = (a: number, b: number): number => a - b;

const read = (holds: number): string => /* glsl */`
ivec2 cardAt = ivec2(int(ref % ${holds}u) * 2, int(ref / ${holds}u));
vec4 cardA = texelFetch(cards, cardAt, 0), cardB = texelFetch(cards, cardAt + ivec2(1, 0), 0);`;

/** Whole groves, as in the trial's valley: they grow out of the slope where the single trees thin out. */
export function groveField(): CardField {
  return new CardField('groves', GROVES, GROVE_FROM, GROVE_REACH, MOST_GROVES, 20, cardGeometry(), (data) => billboardMaterial({
    key: '-drive', head: 'attribute uint ref; uniform highp sampler2D cards; uniform vec2 cardEye;', uniforms: { cards: { value: data }, cardEye: CARD_EYE },
    fetch: `${read(MOST_GROVES)}
      vec4 at = cardA; vec3 look = cardB.xyz; float off = distance(at.xz, cardEye);
      // Across the valley fewer and larger crowns make the same wood.
      float sparse = smoothstep(900., 1700., off);
      at.w *= smoothstep(${GROVE_FROM}., ${GROVE_FULL}., off + cardB.w * 90. - 45.) * smoothstep(${GROVE_REACH}., ${GROVE_REACH - 300}., off) * mix(1., cardB.w < .55 ? 1.35 : 0., sparse);`,
    // The foot of a crown stands in the shade of the wood below it.
    tone: 'vTint *= .42 + .66 * position.y;',
  }), 34000);
}

/** The car's place, as the cards see it. */
export const CARD_EYE = { value: new THREE.Vector2() };

/** Every tree beyond the 3D ones on its own card; `far` has the palms beyond those. */
export function singleField(looks: readonly Look[], impostors: Impostors, far = false): CardField {
  const holds = far ? MOST_PALMS : MOST_SINGLES;
  const geometry = cardGeometry(), rows = CARD_SPECIES.map((s) => looks.findIndex((l) => l.species.includes(SPECIES[s].id)));
  // The second quad is the trunk of a palm; other trees fold it away.
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0, -.5, 0, 1, .5, 0, 1, .5, 1, 1, -.5, 1, 1], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 24 }, (_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  const frames = rows.map((r) => { const c = looks[r].card!; return new THREE.Vector4(c.width, c.height, c.low, c.crown ? 1 : 0); });
  const from = rows.map((r) => new THREE.Vector4(looks[r].to - looks[r].fade, r, looks[r].fade, looks[r].card!.through));
  const near = from.map(({ y, w }) => new THREE.Vector4(MIRRORED, y, 1, w));
  const uniforms = { cardFrames: { value: frames }, cardEye: CARD_EYE, cardC: { value: impostors.colour }, cardN: { value: impostors.normal }, barkC: { value: cocoraTexture('bark_c') } };
  return new CardField(far ? 'palms' : 'singles', far ? PALMS : SINGLES, far ? SINGLE_REACH - 60 : Math.min(...from.map((f) => f.x)), far ? PALM_REACH : SINGLE_REACH, holds, 60, geometry, (data, mirrored) => {
    const material = new THREE.MeshLambertMaterial();
    material.onBeforeCompile = (s) => {
      addAir(s);
      leafLight(s, 'vThrough');
      Object.assign(s.uniforms, uniforms, { cards: { value: data }, cardFrom: { value: mirrored ? near : from } });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', /* glsl */`#include <common>
          attribute uint ref; uniform highp sampler2D cards; uniform vec2 cardEye; uniform vec4 cardFrames[${rows.length}]; uniform vec4 cardFrom[${rows.length}];
          varying vec3 vCard, vTint, vRight, vFace; varying float vIn, vThrough;${FAR_WOOD_GLSL}`)
        .replace('#include <begin_vertex>', /* glsl */`${read(holds)}
          int row = int(cardB.x); vec4 frame = cardFrames[row]; vec4 begins = cardFrom[row];
          float off = distance(cardA.xz, cardEye), crown = frame.w;
          // Far away fewer and larger trees make the same wood.
          float kept = step(cardB.w, mix(1., ${KEPT_FAR}, smoothstep(${THIN}., ${SINGLE_REACH - 60}., off))), last = off + cardB.w * 60.;
          kept *= ${far ? `step(${SINGLE_REACH}., last) * smoothstep(${PALM_REACH}., ${PALM_REACH - 200}., last)` : `(crown > 0. ? step(last, ${SINGLE_REACH}.) : smoothstep(${SINGLE_REACH}., ${SINGLE_REACH - 90}., last)) * step(begins.x, off)`};
          float grown = kept * mix(1., 1.28, smoothstep(${THIN}., ${SINGLE_REACH - 60}., off));
          vIn = (off - begins.x) / begins.z; vThrough = begins.w;
          vec2 eye = normalize(cameraPosition.xz - cardA.xz);
          vRight = vec3(eye.y, 0., -eye.x); vFace = vec3(eye.x, 0., eye.y);
          vec3 transformed = cardA.xyz; bool trunk = position.z > .5;
          if (trunk) transformed += (vRight * position.x * max(.38 * cardB.z, off * .00085) + vec3(0., position.y * cardA.w - .3, 0.)) * crown * kept;
          else transformed += (vRight * position.x * frame.x * cardB.z + vec3(0., crown * cardA.w + (frame.z + position.y * frame.y) * (crown > 0. ? cardB.z : cardA.w), 0.)) * grown;
          transformed.xz += vec2(-.78, .62) * (trunk ? 0. : .05 + .10 * position.y) * (gustAt(cardA.xz) + .4 * sin(airTime * 1.7 + cardA.x));
          float turn = floor((atan(eye.x, eye.y) / 6.28318 - fract(cardB.x)) * ${SIDES}. + .5);
          vCard = trunk ? vec3(position.x + .5, position.y * cardA.w * .5, 1.) : vec3((mod(turn, ${SIDES}.) + position.x + .5) / ${SIDES}., (begins.y + position.y) / ${impostors.rows}., 0.);
          uint tone = uint(cardB.y);
          vTint = trunk ? vec3(.46, .49, .50) * mix(1., 1.5, smoothstep(200., 800., off)) : vec3(uvec3(tone, tone >> 8, tone >> 16) & 255u) / 255. * mix(vec3(1.), farWood(off), crown > 0. ? .25 : 1.) * (crown > 0. ? mix(vec3(1.), vec3(1.5, 1.45, 1.1), smoothstep(120., 600., off)) : vec3(1.));`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vCard, vTint, vRight, vFace; varying float vIn, vThrough; uniform sampler2D cardC, cardN, barkC;${DITHER_GLSL}`)
        // The trunk repeats its bark, the crown reads the pictures.
        .replace('#include <map_fragment>', /* glsl */`
          if (vIn < 1. && ditherNoise() >= vIn) discard;
          vec4 c; vec3 b;
          if (vCard.z > .5) { c = vec4(texture2D(barkC, vCard.xy).rgb, 1.); float side = vCard.x * 2. - 1.; b = vec3(side, .1, sqrt(max(0., 1. - side * side))); }
          else {
            c = texture2D(cardC, vCard.xy); vec4 facing = texture2D(cardN, vCard.xy);
            // The sheet is cleared to nothing, so its mips hold colour times coverage.
            c.rgb /= max(c.a, .004); b = facing.xyz / max(facing.a, .004) * 2. - 1.;
            vec2 tx = fwidth(vCard.xy) * vec2(textureSize(cardC, 0));
            // The top rim already blends with the foot of the picture above.
            if (fract(vCard.y * ${impostors.rows}.) > 1. - max(tx.x, tx.y) / 512. || c.a * (1. + .10 * max(0., log2(max(tx.x, tx.y)))) < .56) discard;
          }
          diffuseColor.rgb = c.rgb * vTint;
          vec3 normal = normalize((viewMatrix * vec4(vRight * b.x + vec3(0., b.y, 0.) + vFace * b.z, 0.)).xyz), nonPerturbedNormal = normal;`)
        .replace('#include <normal_fragment_begin>', '');
    };
    material.customProgramCacheKey = () => `drive-cards-${rows.length}-${far}`;
    return material;
  }, 26000, far ? undefined : MIRRORED);
}
export type { CardField };
