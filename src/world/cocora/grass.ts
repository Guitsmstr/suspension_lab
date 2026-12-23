import * as THREE from 'three';
import type { TrailSurfaceInfo } from '../surface';
import { NOISE_GLSL, foliageLight } from './groundMaterial';
import { COCORA_BOUND, approachDistance, forestAt, smooth, streamDistance, STREAM_X, valueNoise } from './route';
import type { CocoraTerrain } from './terrain';

/**
 * Grass blades in a square patch that wraps around the car. The GPU places
 * every tuft from its world cell and reads the ground from a height texture,
 * so memory does not grow with the length of the trail.
 */
export class GrassField {
  readonly mesh: THREE.Mesh;
  readonly centre = { value: new THREE.Vector2() };
  readonly time: { value: number };
  /** Tufts drawn around the car. */
  readonly blades: number;

  constructor(terrain: CocoraTerrain, reduced: boolean, time: { value: number }) {
    this.time = time;
    const cell = reduced ? 0.42 : 0.27, side = reduced ? 76 : 190;
    const N = 512, size = COCORA_BOUND * 2, data = new Uint16Array(N * N * 4);
    const surface: TrailSurfaceInfo = { kind: 'gravel', mu: 0, rolling: 0, waterDrag: 0, depth: 0, groundY: 0 };
    const pr = { s: 0, o: 0, distanceSq: Infinity, halfWidth: 0, span: -1 };
    for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k += 4) {
      const x = -COCORA_BOUND + (i + 0.5) * size / N, z = -COCORA_BOUND + (j + 0.5) * size / N;
      terrain.surfaceInfoAt(x, z, surface); terrain.project(x, z, pr);
      const d = Math.min(pr.span < 0 ? 9 : Math.sqrt(pr.distanceSq) - pr.halfWidth, approachDistance(x, z));
      let grow = smooth((d - 0.15) / 0.9);
      let tall = 0.55 + 0.9 * valueNoise(x / 6, z / 6) ** 2 + 0.55 * smooth(1 - Math.abs(d - 1.3) / 1.2);
      if (d < 0 && surface.kind === 'gravel' && Math.abs(pr.o) < 0.4 && !(pr.s > 137 && pr.s < 152) && Math.abs(pr.s - 165) > 8) {
        grow = smooth((valueNoise(x * 0.5 + 20, z * 0.5) - 0.35) * 5) * 0.8; tall = 0.35;
      }
      if (x > STREAM_X[0] && x < STREAM_X[1]) grow *= smooth((streamDistance(x, z) - 4.1) / 1.2);
      data[k] = THREE.DataUtils.toHalfFloat(surface.groundY);
      data[k + 1] = THREE.DataUtils.toHalfFloat(grow);
      data[k + 2] = THREE.DataUtils.toHalfFloat(tall);
      data[k + 3] = THREE.DataUtils.toHalfFloat(forestAt(x, z));
    }
    const map = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;

    const geo = new THREE.InstancedBufferGeometry();
    const pos: number[] = [], blade: number[] = [], index: number[] = [];
    const blades = reduced ? 5 : 7;
    for (let b = 0; b < blades; b++) {
      const a = b * 2.4, r = 0.03 + 0.10 * ((b * 0.618) % 1), o = pos.length / 3, lean = 0.10 + 0.17 * ((b * 0.37) % 1), h = 0.6 + 0.4 * ((b * 0.77) % 1);
      const cx = Math.cos(a) * r, cz = Math.sin(a) * r, w = 0.0095;
      for (const [t, k] of [[0, 1], [0.55, 0.8]] as const) for (const s of [-1, 1]) {
        pos.push(cx - Math.sin(a) * w * s * k + Math.cos(a) * lean * t * t, t * h, cz + Math.cos(a) * w * s * k + Math.sin(a) * lean * t * t);
        blade.push(t, b / blades);
      }
      pos.push(cx + Math.cos(a) * lean, h * 0.95, cz + Math.sin(a) * lean); blade.push(1, b / blades);
      index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4);
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('blade', new THREE.Float32BufferAttribute(blade, 2));
    geo.setIndex(index);
    const cells = new Float32Array(side * side * 2);
    for (let j = 0, k = 0; j < side; j++) for (let i = 0; i < side; i++) { cells[k++] = i; cells[k++] = j; }
    geo.setAttribute('cell', new THREE.InstancedBufferAttribute(cells, 2));
    geo.instanceCount = this.blades = side * side;

    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { gMap: { value: map }, gCentre: this.centre, gTime: this.time, gCell: { value: cell }, gSide: { value: side }, gSize: { value: size } });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\nattribute vec2 cell; attribute vec2 blade; uniform sampler2D gMap; uniform vec2 gCentre; uniform float gTime, gCell, gSide, gSize; varying vec3 vG;\n${NOISE_GLSL}`)
        .replace('#include <begin_vertex>', /* glsl */`
          vec2 base = floor(gCentre / gCell) - gSide * .5;
          vec2 id = base + mod(cell - base, gSide);
          float h1 = cHash(id * 1.7), h2 = cHash(id * 2.3 + 11.), h3 = cHash(id * .9 + 5.);
          vec2 at = (id + vec2(h1, h2)) * gCell;
          vec4 g = texture2D(gMap, at / gSize + .5);
          float R = gSide * gCell * .5, d = distance(at, gCentre);
          float keep = step(h3, g.y) * smoothstep(R, R * .72, d + h1 * 2.);
          float tall = (.09 + .20 * g.z * (.5 + h2)) * keep;
          float a = h3 * 6.283, c = cos(a), sn = sin(a);
          vec3 transformed = vec3(mat2(c, sn, -sn, c) * position.xz * (.8 + h1), 0.).xzy;
          float sway = sin(gTime * 1.7 + at.x * .35 + at.y * .21) * .5 + sin(gTime * 3.9 + at.x * 1.3) * .2 + .35;
          transformed.xz += vec2(.8, .35) * sway * blade.x * blade.x * tall * .55;
          transformed.xz *= keep;
          transformed.y = position.y * tall - .02;
          transformed += vec3(at.x, g.x, at.y);
          vec3 tint = pastureTint(at);
          vG = tint * mix(.55, 1.75, blade.x) * (.8 + .45 * cHash(id + blade.y * 9.));
          vG = mix(vG, vec3(.42, .36, .15), step(.86, h1) * blade.x * .6);`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vG;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vG;')
        .replace('#include <lights_fragment_end>', foliageLight(0.16))
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    };
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = 'cocora-grass';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    material.addEventListener('dispose', () => map.dispose());
  }
}
