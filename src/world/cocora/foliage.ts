import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addAir } from './air';
import { rng } from './random';
import { lattice } from './route';
import { cocoraTexture } from './textures';

/**
 * Light through and between leaves, for Lambert foliage: flat sky light
 * instead of the environment map, and sun that shines through a leaf seen
 * against it. `directLight` still holds the shadowed sun after the loop.
 * `through` is the share that does, or the shader's name for it.
 */
export function leafLight(s: Parameters<THREE.Material['onBeforeCompile']>[0], through: number | string): void {
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 airSky, airBounce;')
    .replace('#include <lights_fragment_maps>', /* glsl */`
      irradiance += mix(airBounce, airSky, .5 + .5 * dot(geometryNormal, viewMatrix[1].xyz));
      float facing = max(dot(-geometryViewDir, directLight.direction), 0.);
      reflectedLight.directDiffuse += diffuseColor.rgb * directLight.color * vCloud * ${typeof through === 'string' ? through : through.toFixed(2)}
        * (.085 + vec3(1.15, 1.1, .5) * (.10 * max(0., -dot(geometryNormal, directLight.direction)) + .42 * facing * facing * facing * facing));`);
}

/** What is left of the colour `c` of a leaf where petals take its place: its light and shade. */
export const PETALS = 'vec3(.07 + 3.1 * dot(c, vec3(.30, .55, .15)))';

/** Alpha-tested foliage that sways and lets some light through. */
export function foliage(map: 'frond' | 'leaves' | 'petals', sway: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map: cocoraTexture(map === 'petals' ? 'leaves' : map, true, false), side: THREE.DoubleSide, alphaTest: 0.42, alphaToCoverage: true, vertexColors: true });
  const relief = map !== 'frond' ? cocoraTexture('leaves_n', false, false) : null;
  m.onBeforeCompile = (s) => {
    addAir(s);
    leafLight(s, 1);
    s.uniforms.leafRelief = { value: relief };
    s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vec2 root = instanceMatrix[3].xz + modelMatrix[3].xz;
        float ph = root.x * .3 + root.y * .2, blow = .35 + 1.1 * gustAt(root), limb = min(1., length(position.xz) * .4);
        transformed += (vec3(sin(airTime * 1.3 + ph + position.y), .5 * sin(airTime * 2.1 + ph + position.x * 2.), cos(airTime * 1.1 + ph))
          + .45 * sin(airTime * 6. + ph + position.zxy * 5.)) * ${sway.toFixed(3)} * limb * blow;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D leafRelief;')
      // Keep the coverage of thin leaves when mips average their alpha.
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${map === 'petals' ? `vec3 c = diffuseColor.rgb; diffuseColor.rgb = ${PETALS};` : ''}
        vec2 tx = fwidth(vMapUv) * vec2(textureSize(map, 0)); diffuseColor.a *= 1. + .28 * max(0., log2(max(tx.x, tx.y)));
        // A card turned edge-on would show as a blade: let it dissolve.
        diffuseColor.a *= smoothstep(.06, .34, abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition))));`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= ${{ leaves: 'vec3(2.05, 1.82, 1.62)', frond: 'vec3(.86, .92, .86)', petals: '1.' }[map]};`)
      .replace('#include <normal_fragment_begin>', /* glsl */`
        vec3 normal = normalize(vNormal), nonPerturbedNormal = normal;
        ${relief ? `vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec2 ux = dFdx(vMapUv), uy = dFdy(vMapUv);
        float turn = sign(ux.x * uy.y - ux.y * uy.x);
        vec2 leaf = texture2D(leafRelief, vMapUv).xy * 2. - 1.;
        normal = normalize(normal + (normalize(px * uy.y - py * ux.y) * leaf.x + normalize(py * ux.x - px * uy.x) * leaf.y) * turn * .75);` : ''}`);
  };
  m.customProgramCacheKey = () => `cocora-${map}`;
  return m;
}

export function trunkGeometry(sides: number, rings: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.155, 0.235, 1, sides, rings, true).translate(0, 0.5, 0);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), uv.getY(i) * 16);
  return g;
}

/** Pinnate fronds arching from the shaft, plus the skirt of dead ones. */
export function palmCrown(fronds: number, segs: number, folded: boolean, seed: number): THREE.BufferGeometry {
  const rand = rng(seed ^ 0xf0d);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], index: number[] = [];
  const dead = Math.round(fronds * 0.3);
  for (let f = 0; f < fronds + dead; f++) {
    const old = f >= fronds, k = f / fronds;
    const a = f * 2.39996 + rand() * 0.3, len = old ? 2.6 + rand() : 3.9 + rand() * 1.1;
    // Young fronds stand up at the centre, mature ones hang.
    let pitch = old ? -1.15 - rand() * 0.25 : 1.30 - k * 1.35 + (rand() - 0.5) * 0.2;
    const droop = old ? 0.25 : 1.25 + 0.75 * k, half = old ? 0.34 : 0.72;
    const cols = folded ? 3 : 2, o = pos.length / 3;
    let r = 0.10, y = old ? -0.15 : 0;
    const g = old ? [0.95, 0.66, 0.44] : [0.80, 0.82, 0.78];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      for (let c = 0; c < cols; c++) {
        const s = cols === 3 ? c - 1 : c * 2 - 1;
        const w = s * half, fold = -Math.abs(s) * half * 0.38;
        pos.push(Math.cos(a) * r - Math.sin(a) * w - Math.cos(a) * Math.sin(pitch) * fold, y + Math.cos(pitch) * fold, Math.sin(a) * r + Math.cos(a) * w - Math.sin(a) * Math.sin(pitch) * fold);
        const n = new THREE.Vector3(Math.cos(a) * (0.55 - 0.3 * Math.sin(pitch)) - Math.sin(a) * s * 0.35, 0.85, Math.sin(a) * (0.55 - 0.3 * Math.sin(pitch)) + Math.cos(a) * s * 0.35).normalize();
        nor.push(n.x, n.y, n.z); uv.push((s + 1) / 2, t);
        const shade = 0.40 + 0.60 * t; col.push(g[0] * shade, g[1] * shade, g[2] * shade);
      }
      const d = len / segs;
      r += Math.cos(pitch) * d; y += Math.sin(pitch) * d;
      pitch = Math.max(-1.45, pitch - droop / segs * (0.5 + t));
      if (i < segs) for (let c = 0; c < cols - 1; c++) { const q = o + i * cols + c; index.push(q, q + 1, q + cols, q + 1, q + cols + 1, q + cols); }
    }
  }
  return indexed(pos, nor, uv, col, index);
}

function indexed(pos: number[], nor: number[], uv: number[], col: number[], index: number[]): THREE.BufferGeometry {
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    .setAttribute('color', new THREE.Float32BufferAttribute(col, 3)).setIndex(index);
}

export type Shape = 'round' | 'tall' | 'shrub';
/** Crown lobes [x, y, z, radius] of each shape. */
const LOBES: Record<Shape, readonly (readonly [number, number, number, number])[]> = {
  round: [[0, 6.2, 0, 2.7], [1.9, 5.1, 0.5, 2.0], [-1.6, 5.3, 1.1, 2.1], [0.2, 5.0, -1.9, 2.0], [-0.4, 7.7, -0.2, 1.7]],
  tall: [[0, 4.6, 0, 1.9], [0.7, 6.6, 0.2, 1.9], [-0.6, 7.6, -0.5, 1.7], [0.1, 9.4, 0.2, 1.6], [0.2, 10.8, 0, 1.0]],
  shrub: [[0, 0.7, 0, 0.9], [0.8, 0.55, 0.3, 0.65], [-0.6, 0.6, -0.5, 0.7]],
};

/**
 * A crown: a dark core of dense sprays, and sprigs that grow outwards over
 * it, folded along the stem so no side is ever flat. Normals point out of
 * the crown, which then shades as a volume.
 */
export function treeGeometry(seed: number, sprigs: number, shape: Shape): { leaf: THREE.BufferGeometry; trunk: THREE.BufferGeometry | null } {
  const rand = rng(seed ^ 0xa11), jitter = () => rand() - 0.5;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], index: number[] = [], rest: number[] = [];
  const lobes = LOBES[shape], low = shape === 'shrub', species = shape === 'tall' ? 1 : 0, core = Math.ceil(sprigs * 0.13);
  const x = new THREE.Vector3(), y = new THREE.Vector3(), n = new THREE.Vector3(), up = new THREE.Vector3(), at = new THREE.Vector3();
  const top = Math.max(...lobes.map(([, cy, , r]) => cy + r)), area = lobes.reduce((sum, [, , , r]) => sum + r * r, 0);
  let lobe = 0, left = 0;
  for (let i = 0; i < core + sprigs; i++) {
    const inner = i < core;
    // Each lobe takes sprigs by its surface.
    if (i === core) { lobe = 0; left = sprigs * lobes[0][3] ** 2 / area; }
    if (!inner && left-- < 0 && lobe < lobes.length - 1) left += sprigs * lobes[++lobe][3] ** 2 / area;
    const [cx, cy, cz, r] = lobes[inner ? i % lobes.length : lobe];
    const h = 1 - 2 * rand(), a = i * 2.39996 + rand(), q = Math.sqrt(1 - h * h);
    n.set(Math.cos(a) * q, h, Math.sin(a) * q);
    const out = r * (inner ? 0.30 + 0.25 * rand() : 0.58 + 0.34 * rand());
    at.copy(n).multiplyScalar(out).add(up.set(cx, cy, cz));
    if (at.y < (low ? 0.05 : 1.6)) at.y = low ? 0.05 + 0.2 * rand() : 1.6 + rand();
    // The stem leaves the crown at a slant and turns to the light.
    y.set(n.x + jitter() * 0.9, n.y * 0.8 + 0.35 + jitter() * 0.7, n.z + jitter() * 0.9).normalize();
    x.set(jitter(), jitter(), jitter()).cross(y).normalize();
    up.crossVectors(x, y);
    const size = (inner ? r * 1.15 : (low ? 0.62 : 1.10) * (0.8 + 0.5 * rand())), fold = inner ? 0 : 0.28 * size, o = pos.length / 3;
    const cell = inner ? 0 : 1 + Math.floor(rand() * 2), row = low ? Math.floor(lattice(seed, 7) * 2) : species, flip = rand() < 0.5 ? -1 : 1;
    const light = (0.55 + 0.45 * Math.min(1, at.y / top)) * (0.86 + 0.20 * h) * (0.82 + 0.36 * rand());
    for (const v of [0, 1]) for (const u of [-1, 0, 1]) {
      const w = u * size * 0.5, back = inner ? (v - 0.5) * size : v * size, lift = -Math.abs(u) * fold;
      pos.push(at.x + x.x * w + y.x * back + up.x * lift, at.y + x.y * w + y.y * back + up.y * lift, at.z + x.z * w + y.z * back + up.z * lift);
      nor.push(n.x + y.x * 0.3, n.y * 0.8 + 0.35 + y.y * 0.2, n.z + y.z * 0.3);
      uv.push((cell + (u * flip + 1) / 2) / 3, (1 - row + v) / 2);
      // Dark inside, light at the tips.
      const shade = light * (inner ? 0.30 : 0.50 + 0.52 * v); col.push(shade, shade, shade);
    }
    // Two in three go last, so the shadow pass can leave them out.
    (inner || i % 3 === 0 ? index : rest).push(o, o + 1, o + 3, o + 1, o + 4, o + 3, o + 1, o + 2, o + 4, o + 2, o + 5, o + 4);
  }
  const leaf = indexed(pos, nor, uv, col, [...index, ...rest]);
  leaf.userData.shadowCount = index.length;
  if (shape === 'shrub') return { leaf, trunk: null };
  const parts = [new THREE.CylinderGeometry(0.10, 0.26, 5.2, 7, 1, true).translate(0, 2.4, 0)];
  if (shape === 'round') for (const b of [0.4, 2.3, 4.6]) parts.push(new THREE.CylinderGeometry(0.05, 0.11, 2.6, 5, 1, true).translate(0, 1.3, 0).rotateZ(0.7).rotateY(b).translate(0, 3.2, 0));
  return { leaf, trunk: mergeGeometries(parts) };
}

/** Seen across the valley a wood is mostly the shade between its crowns: cards and canopy texture darken alike. */
export const FAR_WOOD_GLSL = /* glsl */`
vec3 farWood(float d) { return mix(vec3(1.), vec3(.50, .57, .58), smoothstep(180., 900., d)); }`;

/** A standing card, one unit wide and high. */
export function cardGeometry(): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0], 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

/** How a card finds its place: declarations, and statements that set `at` and `look`. */
export interface CardSource {
  readonly key: string;
  readonly head: string;
  readonly fetch: string;
  /** Vertex stage: statements that may change `vTint`. */
  readonly tone?: string;
  readonly uniforms: Record<string, THREE.IUniform>;
}
const PLAIN_CARDS: CardSource = { key: '', head: 'attribute vec4 at; attribute vec3 look;', fetch: '', uniforms: {} };

/**
 * Trees beyond the 3D ones: photographic billboards that turn with the eye
 * around their own trunk, lit through their baked normals.
 * `at` is x, y, z, width; `look` is atlas cell, tint, mirror.
 */
export function buildBillboards(at: Float32Array, look: Float32Array): THREE.Mesh {
  const geo = cardGeometry();
  geo.setAttribute('at', new THREE.InstancedBufferAttribute(at, 4));
  geo.setAttribute('look', new THREE.InstancedBufferAttribute(look, 3));
  geo.instanceCount = at.length / 4;
  const mesh = new THREE.Mesh(geo, billboardMaterial());
  mesh.name = 'cocora-forest';
  // After the hills that hide most of it.
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  return mesh;
}

export function billboardMaterial(source: CardSource = PLAIN_CARDS): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (s) => {
    addAir(s);
    leafLight(s, 0.45);
    Object.assign(s.uniforms, source.uniforms);
    s.uniforms.treesC = { value: cocoraTexture('trees_c', true, false) };
    s.uniforms.treesN = { value: cocoraTexture('trees_n', false, false) };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${source.head} varying vec2 vCard; varying vec3 vTint, vRight, vFace;${FAR_WOOD_GLSL}`)
      .replace('#include <begin_vertex>', /* glsl */`
        ${source.fetch}
        vec2 eye = normalize(cameraPosition.xz - at.xz);
        bool grove = look.x < 2.;
        vRight = vec3(eye.y, 0., -eye.x) * look.z; vFace = vec3(eye.x, 0., eye.y);
        vec3 transformed = at.xyz + vec3(eye.y, 0., -eye.x) * position.x * at.w + vec3(0., position.y * at.w * (grove ? .5 : 1.), 0.);
        transformed.xz += vec2(${'-.78, .62'}) * position.y * at.w * .012 * (gustAt(at.xz) + .4 * sin(airTime * 1.7 + at.x));
        vec2 cell = vec2(position.x * look.z + .5, position.y);
        vCard = grove ? vec2((look.x + cell.x) * .5, .5 + cell.y * .5) : vec2((look.x - 2. + cell.x) * .25, cell.y * .5);
        vTint = mix(vec3(.88, 1.04, 1.04), vec3(1.92, 2.02, 1.44), look.y) * farWood(distance(cameraPosition, at.xyz));
        ${source.tone ?? ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCard; varying vec3 vTint, vRight, vFace; uniform sampler2D treesC, treesN;')
      .replace('#include <map_fragment>', /* glsl */`
        vec4 c = texture2D(treesC, vCard);
        vec2 tx = fwidth(vCard) * vec2(2048., 1024.);
        if (c.a * (1. + .30 * max(0., log2(max(tx.x, tx.y)))) < .45) discard;
        diffuseColor.rgb = c.rgb * vTint;`)
      .replace('#include <normal_fragment_begin>', /* glsl */`
        vec3 b = texture2D(treesN, vCard).xyz * 2. - 1.;
        vec3 normal = normalize((viewMatrix * vec4(vRight * b.x + vec3(0., b.y + .15, 0.) + vFace * b.z, 0.)).xyz), nonPerturbedNormal = normal;`);
  };
  material.customProgramCacheKey = () => `cocora-billboards${source.key}`;
  return material;
}
