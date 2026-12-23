import * as THREE from 'three';
import type { TrailWheelSample } from '../../vehicle/vehicle';
import type { TrailSurfaceInfo } from '../surface';
import { WIND, addAir } from './air';
import { leafLight } from './foliage';
import { MOOR_GLSL, PASTURE_GLSL } from './groundMaterial';
import { SHADE_GLSL, STILL_GLSL, type ShadeWindow } from './shade';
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
  vec2 base = floor(gCentre / gCell) - gSide * .5;
  vec2 id = base + mod(cell - base, gSide);
  float h1 = cHash(id * 1.7), h2 = cHash(id * 2.3 + 11.), h3 = cHash(id * .9 + 5.);
  vec2 at = (id + vec2(h1, h2)) * gCell;
  vec4 g = texture2D(gMap, at / gSize + .5);
  float moor = max(-g.w, 0.);
  // Less grows in the shade of the forest.
  float open = 1. - .30 * smoothstep(.30, .75, g.w); g.y *= open;
  float R = gSide * gCell * .5, d = distance(at, gCentre), gust = gustAt(at);
  vec2 push = vec2(${WIND.join(', ')}) * (.10 + 1.15 * gust * (.8 + .2 * sin(airTime * 7. + at.x * 2.1 + at.y * 3.3)))
    + .16 * vec2(sin(airTime * 1.9 + at.x * .8), cos(airTime * 1.5 + at.y * .9));`;

/**
 * Pasture around the car in two rings that wrap with it: blades close by and
 * photographic tufts further out. The GPU places every plant from its world
 * cell and reads the ground from a height texture, so memory does not grow
 * with the length of the trail.
 */
export class GrassField {
  readonly group = new THREE.Group();
  readonly centre = { value: new THREE.Vector2() };
  /** Plants drawn around the car. */
  readonly blades: number;
  private readonly wheels = { value: Array.from({ length: 4 }, () => new THREE.Vector2(1e4, 1e4)) };

  constructor(private readonly map: PlantMap, reduced: boolean, private readonly shade: ShadeWindow) {
    const near = this.ring('cocora-grass', bladeGeometry(reduced ? 5 : 7), reduced ? 0.40 : 0.245, reduced ? 72 : 156, false);
    const far = this.ring('cocora-tufts', tuftGeometry(), reduced ? 1.7 : 0.78, reduced ? 53 : 190, true);
    this.group.name = 'cocora-pasture';
    this.group.add(near, far);
    this.blades = [near, far].reduce((n, { geometry }) => n + (geometry as THREE.InstancedBufferGeometry).instanceCount, 0);
  }

  /** Per frame: the rings follow the car and blades part around its wheels. */
  follow(x: number, z: number, wheels: readonly Readonly<TrailWheelSample>[]): void {
    this.centre.value.set(x, z);
    for (let i = 0; i < wheels.length; i++) this.wheels.value[i].set(wheels[i].x, wheels[i].z);
  }

  private ring(name: string, geo: THREE.InstancedBufferGeometry, cell: number, side: number, tufts: boolean): THREE.Mesh {
    const cells = new Float32Array(side * side * 2);
    for (let j = 0, k = 0; j < side; j++) for (let i = 0; i < side; i++) { cells[k++] = i; cells[k++] = j; }
    geo.setAttribute('cell', new THREE.InstancedBufferAttribute(cells, 2));
    geo.instanceCount = side * side;
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = (s) => {
      addAir(s);
      s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>${STILL_GLSL}`);
      leafLight(s, tufts ? 0.35 : 0.8);
      Object.assign(s.uniforms, this.shade, { gMap: { value: this.map.texture }, gSize: { value: this.map.size }, gCentre: this.centre, gWheels: this.wheels, gCell: { value: cell }, gSide: { value: side } });
      if (tufts) s.uniforms.tuftC = { value: cocoraTexture('tufts', true, false) };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\nattribute vec2 cell, blade; uniform sampler2D gMap; uniform vec2 gCentre, gWheels[4]; uniform float gCell, gSide, gSize; varying vec3 vG, gShade; varying vec2 vCard;`)
        .replace('#include <begin_vertex>', `${PLANT}${tufts ? TUFT : BLADE}
          gShade = shadeAt(at); vG *= (gShade.y * .5 + .5) * (.35 + .65 * open);`)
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
    material.customProgramCacheKey = () => name;
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    return mesh;
  }
}

const BLADE = /* glsl */`
  float keep = step(h3, g.y) * smoothstep(R, R * .74, d + h1 * 2.);
  // Grazed turf with taller clumps the cattle leave standing.
  float clump = smoothstep(.45, .75, textureLod(airNoise, at * .062, 0.).b);
  float tall = (.075 + .13 * g.z * (.5 + h2) + .20 * clump * h2) * keep;
  float a = h3 * 6.283, c = cos(a), sn = sin(a);
  vec3 transformed = vec3(mat2(c, sn, -sn, c) * position.xz * (.8 + h1), 0.).xzy;
  for (int i = 0; i < 4; i++) {
    vec2 off = at - gWheels[i]; float q = dot(off, off);
    push += off / sqrt(q + .01) * 3.2 * exp(-q * 5.5);
  }
  float bend = blade.x * blade.x * tall;
  transformed.xz = (transformed.xz + push * bend * .85) * keep;
  transformed.y = position.y * tall * (1. - .28 * min(dot(push, push), 1.6) * blade.x) - .02;
  transformed += vec3(at.x, g.x, at.y);
  vG = mix(pastureTint(at), moorTint(at), moor) * mix(.34, 1.26, blade.x) * (.72 + .5 * cHash(id + blade.y * 9.)) * (1. + .34 * gust * blade.x);
  vG = mix(vG, vec3(.36, .29, .12), step(.80, cHash(id * 3.1 + blade.y * 5.)) * blade.x * .75);
  vCard = vec2(0.);`;

const TUFT = /* glsl */`
  float lump = textureLod(airNoise, at * .062, 0.).b;
  float keep = step(h3, g.y * (.30 + 1.1 * smoothstep(.35, .62, lump))) * smoothstep(R, R * .80, d + h1 * 6.) * smoothstep(9., 17., d - h2 * 3.);
  float wide = (.55 + .75 * h1) * keep, high = wide * (.30 + .16 * g.z * h2 + .14 * smoothstep(.5, .75, lump));
  vec2 eye = normalize(cameraPosition.xz - at);
  float turn = (h2 - .5) * 1.1, ct = cos(turn), st = sin(turn);
  eye = mat2(ct, st, -st, ct) * eye;
  vec3 transformed = vec3(at.x + eye.y * position.x * wide, g.x - .03 + position.y * high, at.y - eye.x * position.x * wide);
  transformed.xz += push * position.y * high * .55;
  vG = mix(pastureTint(at), moorTint(at), moor) * mix(.62, 1.02, position.y) * (.80 + .3 * h2) * (1. + .26 * gust * position.y);
  float kind = floor(h1 * 4.);
  vCard = (vec2(mod(kind, 2.), floor(kind * .5)) + vec2(position.x + .5, position.y * .98 + .01)) * .5;`;

function bladeGeometry(blades: number): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  const pos: number[] = [], blade: number[] = [], index: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = b * 2.4, r = 0.03 + 0.10 * ((b * 0.618) % 1), o = pos.length / 3, lean = 0.08 + 0.17 * ((b * 0.37) % 1), h = 0.55 + 0.45 * ((b * 0.77) % 1);
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r, w = 0.0062;
    for (const [t, k] of [[0, 1], [0.55, 0.85]] as const) for (const s of [-1, 1]) {
      pos.push(cx - Math.sin(a) * w * s * k + Math.cos(a) * lean * t * t, t * h, cz + Math.cos(a) * w * s * k + Math.sin(a) * lean * t * t);
      blade.push(t, b / blades);
    }
    pos.push(cx + Math.cos(a) * lean, h * 0.95, cz + Math.sin(a) * lean); blade.push(1, b / blades);
    index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4);
  }
  return upright(geo, pos, blade, index);
}

function tuftGeometry(): THREE.InstancedBufferGeometry {
  return upright(new THREE.InstancedBufferGeometry(), [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], [0, 0, 0, 0, 1, 0, 1, 0], [0, 1, 2, 0, 2, 3]);
}

/** Grass takes the light of the ground it grows on: every normal points up. */
function upright(geo: THREE.InstancedBufferGeometry, pos: number[], blade: number[], index: number[]): THREE.InstancedBufferGeometry {
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setAttribute('blade', new THREE.Float32BufferAttribute(blade, 2));
  geo.setIndex(index);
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
