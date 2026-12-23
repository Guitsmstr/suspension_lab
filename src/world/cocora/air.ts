import * as THREE from 'three';
import { COCORA_VIEW, lattice, smooth } from './route';
import { SUN_WAY, WIND } from './weather';

export { WIND };

/** Where the sun stands over the valley. */
export const SUN = new THREE.Vector3(SUN_WAY.x, SUN_WAY.y, SUN_WAY.z);

/** Tileable noise, one octave set per channel: R broad, G broad (another seed), B fine, A finest. */
function noiseTexture(): THREE.DataTexture {
  const N = 128, data = new Uint8Array(N * N * 4);
  const value = (x: number, y: number, cells: number, seed: number): number => {
    const u = x / N * cells, v = y / N * cells, i = Math.floor(u), j = Math.floor(v), a = smooth(u - i), b = smooth(v - j);
    const at = (p: number, q: number) => lattice((p % cells) + seed * 131, (q % cells) + seed * 57);
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  for (let y = 0, k = 0; y < N; y++) for (let x = 0; x < N; x++) {
    data[k++] = 255 * (0.60 * value(x, y, 4, 1) + 0.27 * value(x, y, 8, 2) + 0.13 * value(x, y, 16, 3));
    data[k++] = 255 * (0.60 * value(x, y, 4, 4) + 0.27 * value(x, y, 8, 5) + 0.13 * value(x, y, 16, 6));
    data[k++] = 255 * (0.65 * value(x, y, 16, 7) + 0.35 * value(x, y, 32, 8));
    data[k++] = 255 * value(x, y, 32, 9);
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.userData.shared = true;
  t.needsUpdate = true;
  return t;
}

/** Air of the trial's valley: thin haze over the pasture, no mist. The drive changes these values as it goes and puts them back. */
export const VALLEY_AIR = {
  haze: [6, 0.00016, 0.00062, 1.5e-7], mist: [0, 0, 0, 20], cover: [0.26, 1.14, 0], veil: 0,
  tint: [0.80, 0.83, 0.84], sky: [3.10, 3.38, 3.62], bounce: [1.15, 1.25, 0.62],
} as const;

/** Uniforms every Cocora shader shares; the owner of the scene writes them, once per frame. */
export const AIR = {
  airTime: { value: 0 },
  airSun: { value: SUN },
  airHaze: { value: new THREE.Color(COCORA_VIEW.fogColor) },
  airNoise: { value: noiseTexture() },
  /** Irradiance of the overcast and of the pasture under it, for materials that skip the environment map. */
  airSky: { value: new THREE.Vector3(...VALLEY_AIR.sky) },
  airBounce: { value: new THREE.Vector3(...VALLEY_AIR.bounce) },
  /** Haze: height where it is thickest [m], thin and thick share per metre, and far share per square metre. */
  airThick: { value: new THREE.Vector4(...VALLEY_AIR.haze) },
  /** Mist: share per metre around the eye, share per metre inside a cloud layer, its top and how soft that is [m]. */
  airMist: { value: new THREE.Vector4(...VALLEY_AIR.mist) },
  airTint: { value: new THREE.Vector3(...VALLEY_AIR.tint) },
  /** Sun under cloud and in the open, and how much more of the sky the cloud takes. */
  airCover: { value: new THREE.Vector3(...VALLEY_AIR.cover) },
  /** Share of the sky lost in mist. */
  airVeil: { value: VALLEY_AIR.veil as number },
};

/**
 * Light that varies over the valley. `cloudLight` is the share of sun that
 * the moving cover lets through; `airAt` is the haze between the eye and a
 * point, already in screen colour because fog mixes after tone mapping.
 */
export const AIR_GLSL = /* glsl */`
uniform float airTime, airVeil; uniform vec3 airSun, airHaze, airSky, airBounce, airTint, airCover; uniform vec4 airThick, airMist; uniform sampler2D airNoise;
vec3 skyLight(float up) { return mix(airBounce, airSky, .5 + .5 * up); }
/** Gusts [0, 1] that travel with the wind; leaves and grass read the same ones. */
float gustAt(vec2 p) {
  vec2 q = p - vec2(${WIND.map((v) => (v * 6.5).toFixed(2)).join(', ')}) * airTime;
  return smoothstep(.34, .70, textureLod(airNoise, q * vec2(.0092, .0072), 0.).r * .75 + textureLod(airNoise, q.yx * .021, 0.).g * .25);
}
float cloudLight(vec3 w) {
  vec2 p = w.xz - airSun.xz / airSun.y * w.y;
  vec4 n = textureLod(airNoise, (p - vec2(${WIND.map((v) => (v * 9).toFixed(2)).join(', ')}) * airTime) * vec2(.00112, .00094), 0.);
  return mix(airCover.x, airCover.y, smoothstep(.41, .545, n.r * .8 + n.g * .2 - airCover.z));
}
vec3 hazeColor(vec3 dir) {
  float s = max(dot(dir, airSun), 0.);
  return airHaze * (.93 + .10 * s) + vec3(.20, .13, .035) * s * s * s;
}
/** Mist is brighter than haze and glows around the sun. */
vec3 mistColor(vec3 dir) {
  float s = max(dot(dir, airSun), 0.);
  return airTint * (.90 + .12 * dir.y) + vec3(.22, .17, .09) * s * s * s * airCover.y;
}
/** Mist between the eye and a point: even around the eye, and thick below the top of a cloud layer. */
float mistTo(vec3 w, float d) {
  if (airMist.x + airMist.y <= 0.) return 0.;
  vec2 drift = vec2(${WIND.map((v) => (v * 2.2).toFixed(2)).join(', ')}) * airTime;
  float banks = textureLod(airNoise, (w.xz - drift) * .0061, 0.).r;
  float top = airMist.z + (textureLod(airNoise, (w.xz - drift) * .0017, 0.).g - .5) * 70.;
  // The layer's density falls off around its top; its share of the way has a closed form.
  float a = (top - cameraPosition.y) / airMist.w, b = (top - w.y) / airMist.w, rise = a - b;
  float inside = abs(rise) < .02 ? 1. / (1. + exp(-a)) : (log(1. + exp(min(a, 40.))) - log(1. + exp(min(b, 40.)))) / rise;
  return max(d - 5., 0.) * (airMist.x * (.45 + 1.1 * banks) + airMist.y * inside);
}
vec4 airAt(vec3 w) {
  vec3 v = w - cameraPosition; float d = length(v); vec3 dir = v / max(d, .01);
  float low = exp(-max(w.y - airThick.x, 0.) * .011);
  float haze = d * d * airThick.w + max(d - 70., 0.) * (airThick.y + airThick.z * low), mist = mistTo(w, d), clear = exp(-haze);
  // Thin air scatters blue; only deep haze turns white.
  vec3 veil = hazeColor(dir) * mix(vec3(.50, .68, .92), vec3(1.), smoothstep(.25, .95, 1. - clear));
  if (mist > 0.) veil = mix(veil, mistColor(dir), mist / (mist + haze + 1e-4));
  return vec4(pow(veil, vec3(.41666)) * 1.055 - .055, 1. - clear * exp(-mist));
}`;

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];

/** Vertex side of the valley's air: haze for the fog stage and cloud shade for the sun. */
export function addAir(s: Shader): void {
  Object.assign(s.uniforms, AIR);
  s.vertexShader = s.vertexShader
    .replace('#include <common>', `#include <common>\nvarying vec4 vAir; varying float vCloud;\n${AIR_GLSL}`)
    .replace('#include <fog_vertex>', `#include <fog_vertex>
      vec3 airPoint = cameraPosition + mvPosition.xyz * mat3(viewMatrix);
      vAir = airAt(airPoint); vCloud = cloudLight(airPoint);`);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec4 vAir; varying float vCloud;')
    .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\nreflectedLight.directDiffuse *= vCloud; reflectedLight.directSpecular *= vCloud;')
    .replace('#include <fog_fragment>', 'gl_FragColor.rgb = mix(gl_FragColor.rgb, vAir.rgb, vAir.a);');
}

/** Gives a stock material the valley's haze and cloud shade. */
export function breathe<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = addAir;
  return m;
}
