import * as THREE from 'three';
import type { TrailWheelSample } from '../../vehicle/vehicle';
import type { TrailSurfaceInfo } from '../surface';
import { refresh } from '../refresh';
import { DIRECT } from '../../render/layers';
import { WIND, addAir } from './air';
import { leafLight } from './foliage';
import { MOOR_GLSL, PASTURE_GLSL } from './groundMaterial';
import { SHADE_GLSL, SHADOW_ONCE_GLSL, STILL_GLSL, type ShadeWindow } from './shade';
import { COCORA_BOUND, approachDistance, forestAt, smooth, streamDistance, STREAM_X, valueNoise } from './route';
import { shoreReach } from './stream';
import type { CocoraTerrain } from './terrain';
import { cocoraTexture } from './textures';

/** Side of the trial's plant map [m]: the driving area plus the reach of the far ring. */
const SIZE = (COCORA_BOUND + 75) * 2;

/**
 * Where the plants of a world get their ground: a map with height, density,
 * tallness and shade of the forest (below zero: tussock of the high moor).
 * It repeats every `size` metres and only has to hold the car's surroundings.
 */
export interface PlantMap { readonly texture: THREE.Texture; readonly size: number }
const HASH = /* glsl */`
float cHash(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }`;

/** Shared by both rings: where the plant of this instance stands and how it feels wind and wheels. */
const PLANT = /* glsl */`
  vec2 id = block * gBlock + cell;
  float h1 = cHash(id * 1.7), h2 = cHash(id * 2.3 + 11.), h3 = cHash(id * .9 + 5.);
  vec2 at = (id + vec2(h1, h2)) * gCell;
  vec4 g = texture2D(gMap, at / gSize + .5);
  float moor = max(-g.w, 0.);
  // Less grows in the shade of the forest.
  float open = 1. - .30 * smoothstep(.30, .75, g.w); g.y *= open;
  float R = gReach, d = distance(at, gCentre), gust = gustAt(at);
  vec2 push = vec2(${WIND.join(', ')}) * (.10 + 1.15 * gust * (.8 + .2 * sin(airTime * 7. + at.x * 2.1 + at.y * 3.3)))
    + .16 * vec2(sin(airTime * 1.9 + at.x * .8), cos(airTime * 1.5 + at.y * .9));`;

/** One ring of plants: how many stand where, and how far they reach. */
interface RingSpec {
  readonly name: string;
  /** Side of the cell each plant has to itself [m]. */
  readonly cell: number;
  /** Cells along the side of a block; whole blocks are drawn or left out. */
  readonly block: number;
  readonly reach: number;
  /** All blades are there to this distance; beyond, they go one by one and the others widen [m]. */
  readonly whole: number;
  /** Distances from which fewer blades are sent [m]. */
  readonly bands: readonly number[];
  readonly blades: number;
  /** Place in the order of drawing. */
  readonly order?: number;
}
/** What both rings need to know of each other: tufts fade in between these distances [m]. */
export interface GrassReach { readonly blades: RingSpec; readonly tufts: RingSpec; readonly from: readonly [number, number]; /** Light of the tufts, to match the blades they follow. */ readonly gain: number; /** Plants take the light of the slope they stand on; on level pasture there is no need. */ readonly slopes?: boolean }

const TRIAL = (reduced: boolean): GrassReach => {
  const cell = reduced ? 0.40 : 0.245, tuft = reduced ? 1.7 : 0.78;
  return {
    blades: { name: 'cocora-grass', cell, block: 12, reach: cell * (reduced ? 36 : 78), whole: 1e6, bands: [0], blades: reduced ? 5 : 7 },
    tufts: { name: 'cocora-tufts', cell: tuft, block: 10, reach: tuft * (reduced ? 26.5 : 95), whole: 1e6, bands: [0], blades: 1 },
    from: [9, 17], gain: 1,
  };
};
/** Beyond this distance a blade is one triangle [m]. */
const PLAIN = 14;
/** Blades that are part way gone at any distance, as a share of all. */
const SOFT = 0.2;
/** Steepest ground on which a block is still found in view, as rise over way. */
const HILLY = 0.8;

/** The blocks of a ring that are drawn in one band of distance. */
interface Band { readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry>; readonly at: THREE.InstancedBufferAttribute; readonly from: number; count: number }
interface Ring { readonly spec: RingSpec; readonly bands: readonly Band[] }

/**
 * Pasture around the car in two rings: blades close by and photographic tufts
 * further out. The GPU places every plant from its world cell and reads the
 * ground from a height texture, so memory does not grow with the length of the
 * trail; the blocks of cells in reach and in view are listed every frame.
 */
export class GrassField {
  readonly group = new THREE.Group();
  readonly centre = { value: new THREE.Vector2() };
  /** Plants around the car. */
  readonly blades: number;
  private readonly wheels = { value: Array.from({ length: 4 }, () => new THREE.Vector2(1e4, 1e4)) };
  private readonly rings: readonly Ring[];
  private readonly box = new THREE.Box3();

  constructor(private readonly map: PlantMap, reduced: boolean, private readonly shade: ShadeWindow, private readonly reach: GrassReach = TRIAL(reduced)) {
    this.rings = [this.ring(reach.blades, false), this.ring(reach.tufts, true)];
    this.group.name = 'cocora-pasture';
    this.blades = this.rings.reduce((n, { spec }) => n + Math.round((spec.reach * 2 / spec.cell) ** 2), 0);
  }

  /** Per frame: lists the blocks around the car, those in view only when there is a `frustum`, and blades part around its wheels. */
  follow(x: number, z: number, wheels: readonly Readonly<TrailWheelSample>[], frustum?: THREE.Frustum, y = 0): void {
    this.centre.value.set(x, z);
    for (let i = 0; i < wheels.length; i++) this.wheels.value[i].set(wheels[i].x, wheels[i].z);
    for (let r = 0; r < this.rings.length; r++) this.list(this.rings[r], x, z, y, frustum);
  }

  private list({ spec, bands }: Ring, x: number, z: number, y: number, frustum: THREE.Frustum | undefined): void {
    const side = spec.cell * spec.block, reach = spec.reach, box = this.box;
    for (let b = 0; b < bands.length; b++) bands[b].count = 0;
    for (let j = Math.floor((z - reach) / side); j * side <= z + reach; j++) for (let i = Math.floor((x - reach) / side); i * side <= x + reach; i++) {
      const dx = Math.max(i * side - x, 0, x - (i + 1) * side), dz = Math.max(j * side - z, 0, z - (j + 1) * side), away = Math.sqrt(dx * dx + dz * dz);
      if (away > reach) continue;
      if (frustum) {
        const rise = 2 + HILLY * (away + side);
        box.min.set(i * side - 1, y - rise, j * side - 1);
        box.max.set((i + 1) * side + 1, y + rise, (j + 1) * side + 1);
        if (!frustum.intersectsBox(box)) continue;
      }
      let b = bands.length - 1;
      while (away < bands[b].from) b--;
      const band = bands[b];
      if (band.count * 2 < band.at.array.length) band.at.setXY(band.count++, i, j);
    }
    for (let b = 0; b < bands.length; b++) {
      const { mesh, at, count } = bands[b];
      mesh.geometry.instanceCount = count;
      mesh.visible = count > 0;
      refresh(at, count * 2);
    }
  }

  private ring(spec: RingSpec, tufts: boolean): Ring {
    const { name, cell, block, reach, whole } = spec, plant = blockOf(tufts ? tuftShape() : bladeShape(spec.blades), block);
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = (s) => {
      addAir(s);
      s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>${STILL_GLSL}`);
      if (this.reach.slopes) s.fragmentShader = s.fragmentShader.replace('#include <shadowmap_pars_fragment>', SHADOW_ONCE_GLSL);
      leafLight(s, tufts ? 0.35 : 0.8);
      Object.assign(s.uniforms, this.shade, { gMap: { value: this.map.texture }, gSize: { value: this.map.size }, gCentre: this.centre, gWheels: this.wheels, gCell: { value: cell }, gBlock: { value: block }, gReach: { value: reach }, gWhole: { value: whole }, gFrom: { value: new THREE.Vector3(...this.reach.from, this.reach.gain) } });
      if (tufts) s.uniforms.tuftC = { value: cocoraTexture('tufts', true, false) };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\nattribute vec2 block, cell, blade, rib; uniform sampler2D gMap; uniform vec2 gCentre, gWheels[4]; uniform vec3 gFrom; uniform float gCell, gBlock, gReach, gWhole, gSize; varying vec3 vG, gShade; varying vec2 vCard;`)
        .replace('#include <begin_vertex>', `${PLANT}${(tufts ? tuft : blade)(this.reach.slopes === true)}
          ${this.reach.slopes ? SLOPE : ''}gShade = shadeAt(at); vG *= (gShade.y * .5 + .5) * (.35 + .65 * open);`)
        .replace('void main() {', `${HASH}${SHADE_GLSL}${PASTURE_GLSL}${MOOR_GLSL}\nvoid main() {`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vG, gShade; varying vec2 vCard;${tufts ? ' uniform sampler2D tuftC;' : ''}`)
        .replace('#include <color_fragment>', tufts ? /* glsl */`
          vec4 c = texture2D(tuftC, vCard);
          vec2 tx = fwidth(vCard) * vec2(textureSize(tuftC, 0));
          if (c.a * (1. + .30 * max(0., log2(max(tx.x, tx.y)))) < .40) discard;
          diffuseColor.rgb = vG * (.34 + dot(c.rgb, vec3(5.6)));` : 'diffuseColor.rgb = vG;')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    };
    material.customProgramCacheKey = () => `cocora-${tufts ? 'tufts' : 'grass'}${this.reach.slopes ? '-slopes' : ''}`;
    const most = (Math.ceil(2 * reach / (cell * block)) + 1) ** 2;
    const bands = spec.bands.map((from, k): Band => {
      const geo = new THREE.InstancedBufferGeometry(), at = new THREE.InstancedBufferAttribute(new Float32Array(most * 2), 2).setUsage(THREE.DynamicDrawUsage);
      for (const [key, attribute] of Object.entries(plant.attributes)) geo.setAttribute(key, attribute);
      const plain = !tufts && from >= PLAIN, index = plain ? plant.userData.plain as THREE.BufferAttribute : plant.index!;
      geo.setIndex(index);
      geo.setAttribute('block', at);
      // Blades lie in the index by number, so those that are gone at this distance come last.
      geo.setDrawRange(0, index.count / spec.blades * Math.min(spec.blades, Math.ceil(spec.blades * Math.min(1, whole / Math.max(from, 0.01)) * (1 + SOFT))));
      const mesh = new THREE.Mesh(geo, material);
      mesh.name = spec.bands.length > 1 ? `${name}-${k}` : name;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = spec.order ?? 0;
      mesh.layers.set(DIRECT);
      this.group.add(mesh);
      return { mesh, at, from, count: 0 };
    });
    return { spec, bands };
  }
}

/** The ground falls by `rise` over 1.5 m: grass on a bank takes its light, hangs down it and covers it better. */
const RISE = /* glsl */`
  vec2 aside = vec2(.75 / gSize, 0.), here = at / gSize + .5;
  vec2 rise = vec2(texture2D(gMap, here - aside).x - texture2D(gMap, here + aside).x, texture2D(gMap, here - aside.yx).x - texture2D(gMap, here + aside.yx).x), fall = rise / 1.5;
  float grade = min(dot(fall, fall), 1.);`;
const LEVEL = 'const vec2 fall = vec2(0.); const float grade = 0.;';
const SLOPE = 'vNormal = normalMatrix * normalize(vec3(rise.x, 1.5, rise.y));';

const blade = (slopes: boolean): string => /* glsl */`
  float keep = step(h3, g.y) * smoothstep(R, R * .74, d + h1 * 2.);
  // Grazed turf with taller clumps the cattle leave standing.
  float clump = smoothstep(.45, .75, textureLod(airNoise, at * .062, 0.).b);
  float tall = (.075 + .13 * g.z * (.5 + h2) + .20 * clump * h2) * keep;
  // Far off the first blades of each plant stand for all of them.
  float share = min(1., gWhole / max(d, .01)), held = clamp((share * ${(1 + SOFT).toFixed(2)} - blade.y) / ${SOFT}, 0., 1.);
  if (keep * held <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  ${slopes ? RISE : LEVEL}
  tall *= 1. + .3 * grade;
  float a = h3 * 6.283, c = cos(a), sn = sin(a);
  vec3 transformed = vec3(mat2(c, sn, -sn, c) * (position.xz + rib * (held / share * (1. + 1.1 * grade) - 1.)) * (.8 + h1), 0.).xzy;
  for (int i = 0; i < 4; i++) {
    vec2 off = at - gWheels[i]; float q = dot(off, off);
    push += off / sqrt(q + .01) * 3.2 * exp(-q * 5.5);
  }
  float bend = blade.x * blade.x * tall;
  transformed.xz = (transformed.xz + push * bend * .85) * keep;
  transformed.y = position.y * tall * (1. - .28 * min(dot(push, push), 1.6) * blade.x) - .02;
  transformed += vec3(fall.x, -grade, fall.y) * bend * .55;
  transformed += vec3(at.x, g.x, at.y);
  vG = mix(pastureTint(at), moorTint(at), moor) * mix(.34, 1.26, blade.x) * (.72 + .5 * cHash(id + blade.y * 9.)) * (1. + .34 * gust * blade.x);
  vG = mix(vG, vec3(.36, .29, .12), step(.80, cHash(id * 3.1 + blade.y * 5.)) * blade.x * .75);
  vCard = vec2(0.);`;

const tuft = (slopes: boolean): string => /* glsl */`
  float lump = textureLod(airNoise, at * .062, 0.).b;
  float keep = step(h3, g.y * (.30 + 1.1 * smoothstep(.35, .62, lump))) * smoothstep(R, R * .80, d + h1 * 6.) * smoothstep(gFrom.x, gFrom.y, d - h2 * 3.);
  if (keep <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  ${slopes ? RISE : ''}
  float wide = (.55 + .75 * h1) * keep, high = wide * (.30 + .16 * g.z * h2 + .14 * smoothstep(.5, .75, lump));
  vec2 eye = normalize(cameraPosition.xz - at);
  float turn = (h2 - .5) * 1.1, ct = cos(turn), st = sin(turn);
  eye = mat2(ct, st, -st, ct) * eye;
  vec3 transformed = vec3(at.x + eye.y * position.x * wide, g.x - .03 + position.y * high, at.y - eye.x * position.x * wide);
  transformed.xz += push * position.y * high * .55;
  vG = mix(pastureTint(at), moorTint(at), moor) * mix(.62, 1.02, position.y) * (.80 + .3 * h2) * (1. + .26 * gust * position.y) * gFrom.z;
  float kind = floor(h1 * 4.);
  vCard = (vec2(mod(kind, 2.), floor(kind * .5)) + vec2(position.x + .5, position.y * .98 + .01)) * .5;`;

/** One plant: corners, place along the blade and its number, way from the rib of the blade, and triangles. */
interface Shape { readonly pos: readonly number[]; readonly blade: readonly number[]; readonly rib: readonly number[]; readonly index: readonly number[]; readonly blades: number }

function bladeShape(blades: number): Shape {
  const pos: number[] = [], blade: number[] = [], rib: number[] = [], index: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = b * 2.4, r = 0.03 + 0.10 * ((b * 0.618) % 1), o = pos.length / 3, lean = 0.08 + 0.17 * ((b * 0.37) % 1), h = 0.55 + 0.45 * ((b * 0.77) % 1);
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r, w = 0.0062;
    for (const [t, k] of [[0, 1], [0.55, 0.85]] as const) for (const s of [-1, 1]) {
      rib.push(-Math.sin(a) * w * s * k, Math.cos(a) * w * s * k);
      pos.push(cx - Math.sin(a) * w * s * k + Math.cos(a) * lean * t * t, t * h, cz + Math.cos(a) * w * s * k + Math.sin(a) * lean * t * t);
      blade.push(t, b / blades);
    }
    pos.push(cx + Math.cos(a) * lean, h * 0.95, cz + Math.sin(a) * lean); blade.push(1, b / blades); rib.push(0, 0);
    index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4);
  }
  return { pos, blade, rib, index, blades };
}

const tuftShape = (): Shape => ({ pos: [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], blade: [0, 0, 0, 0, 1, 0, 1, 0], rib: [0, 0, 0, 0, 0, 0, 0, 0], index: [0, 1, 2, 0, 2, 3], blades: 1 });

/** A square of plants, one to a cell. Grass takes the light of the ground it grows on: every normal points up. */
function blockOf({ pos, blade, rib, index, blades }: Shape, side: number): THREE.BufferGeometry {
  const plants = side * side, each = pos.length / 3, all = Array.from({ length: plants }, (_, k) => k), geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(all.flatMap(() => pos), 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(all.flatMap(() => pos.map((_, i) => (i % 3 === 1 ? 1 : 0))), 3));
  geo.setAttribute('blade', new THREE.Float32BufferAttribute(all.flatMap(() => blade), 2));
  geo.setAttribute('rib', new THREE.Float32BufferAttribute(all.flatMap(() => rib), 2));
  geo.setAttribute('cell', new THREE.Float32BufferAttribute(all.flatMap((k) => Array.from({ length: each }, () => [k % side, Math.floor(k / side)]).flat()), 2));
  // By number of the blade; from afar only its foot and its tip count.
  const step = index.length / blades, corners = each / blades;
  const every = (list: (b: number) => readonly number[]): THREE.BufferAttribute => new THREE.Uint16BufferAttribute(Array.from({ length: blades }, (_, b) => all.flatMap((k) => list(b).map((v) => v + k * each))).flat(), 1);
  geo.setIndex(every((b) => index.slice(b * step, (b + 1) * step)));
  geo.userData.plain = every((b) => [b * corners, b * corners + 1, (b + 1) * corners - 1]);
  return geo;
}

/** Ground height, density, tallness and forest over the trial's driving area. */
export function trialPlants(terrain: CocoraTerrain): PlantMap {
  const N = 800, data = new Uint16Array(N * N * 4);
  const surface: TrailSurfaceInfo = { kind: 'gravel', mu: 0, rolling: 0, waterDrag: 0, depth: 0, groundY: 0 };
  const pr = { s: 0, o: 0, distanceSq: Infinity, halfWidth: 0, span: -1 };
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k += 4) {
    const x = ((i + 0.5) / N - 0.5) * SIZE, z = ((j + 0.5) / N - 0.5) * SIZE;
    terrain.surfaceInfoAt(x, z, surface); terrain.project(x, z, pr);
    const d = Math.min(pr.span < 0 ? 9 : Math.sqrt(pr.distanceSq) - pr.halfWidth, approachDistance(x, z));
    let grow = smooth((d - 0.15) / 0.9);
    let tall = 0.55 + 0.9 * valueNoise(x / 6, z / 6) ** 2 + 0.55 * smooth(1 - Math.abs(d - 1.3) / 1.2);
    if (d < 0 && surface.kind === 'gravel' && Math.abs(pr.o) < 0.4 && !(pr.s > 137 && pr.s < 152) && Math.abs(pr.s - 165) > 8) {
      grow = smooth((valueNoise(x * 0.5 + 20, z * 0.5) - 0.35) * 5) * 0.8; tall = 0.35;
    }
    if (x > STREAM_X[0] - 8 && x < STREAM_X[1]) grow *= smooth((streamDistance(x, z) - shoreReach(x, z) - 0.5) / 0.8);
    data[k] = THREE.DataUtils.toHalfFloat(surface.groundY);
    data[k + 1] = THREE.DataUtils.toHalfFloat(grow);
    data[k + 2] = THREE.DataUtils.toHalfFloat(tall);
    data[k + 3] = THREE.DataUtils.toHalfFloat(forestAt(x, z));
  }
  const map = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return { texture: map, size: SIZE };
}
