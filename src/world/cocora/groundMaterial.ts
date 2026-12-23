import * as THREE from 'three';
import { cocoraTexture } from './textures';

export const NOISE_GLSL = /* glsl */`
float cHash(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float cNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(cHash(i), cHash(i + vec2(1, 0)), f.x), mix(cHash(i + vec2(0, 1)), cHash(i + 1.), f.x), f.y); }
// Pasture colour shared by the ground and the grass blades, so they blend.
vec3 pastureTint(vec2 p) {
  float a = cNoise(p * .021 + 3.), b = cNoise(p * .11 + 7.), c = cNoise(p * .9);
  vec3 g = mix(vec3(.085, .118, .020), vec3(.235, .245, .042), a * .60 + b * .40);
  g = mix(g, vec3(.33, .26, .095), smoothstep(.50, .85, b * .6 + c * .4) * .60);
  return g;
}`;

const layer = (k: string, w: string, scale: string, tint: string, gain: string): string => /* glsl */`if (${w} > .004) {
          vec3 c = textureGrad(${k}C, p * ${scale}, dx * ${scale}, dy * ${scale}).rgb, t = textureGrad(${k}N, p * ${scale}, dx * ${scale}, dy * ${scale}).xyz * 2. - 1.;
          float k = ${w} * (.12 + pow(clamp(dot(c, vec3(.33)) * ${gain}, 0., 1.5), 1.6) * smoothstep(1.2, .2, ${w}) + ${w});
          col += c * ${tint} * k; nrm += t * k; sum += k; }`;

/** Sky light and scattering for Lambert foliage, which does not read the environment map. */
export function foliageLight(gain: number): string {
  return /* glsl */`#include <lights_fragment_end>
    reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.62, .70, .74) * ${gain.toFixed(2)};`;
}

/** Photographic layers blended by vertex weights. One program for near and far ground. */
export function groundMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  m.name = 'cocora-ground';
  m.onBeforeCompile = (s) => {
    for (const n of ['grass', 'clay', 'stones', 'pebbles', 'rock']) {
      s.uniforms[`${n}C`] = { value: cocoraTexture(`${n}_c`) };
      s.uniforms[`${n}N`] = { value: cocoraTexture(`${n}_n`, false) };
    }
    s.uniforms.barkC = { value: cocoraTexture('bark_c') };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 splat;\nattribute vec4 extra;\nvarying vec4 vSplat;\nvarying vec4 vExtra;\nvarying vec3 vW;\nvarying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat = splat; vExtra = extra; vW = position; vWN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec4 vSplat; varying vec4 vExtra; varying vec3 vW; varying vec3 vWN;
        uniform sampler2D grassC, grassN, clayC, clayN, stonesC, stonesN, pebblesC, pebblesN, rockC, rockN, barkC;
        ${NOISE_GLSL}
        vec3 gN; float gRough;`)
      .replace('#include <color_fragment>', /* glsl */`
        vec2 p = vW.xz, dx = dFdx(p), dy = dFdy(p);
        float dist = length(vViewPosition), near = 1. - smoothstep(25., 110., dist);
        float n0 = cNoise(p * .35), n1 = cNoise(p * 2.3), steep = 1. - normalize(vWN).y;
        vec4 w = vSplat; float wet = vExtra.x, forest = vExtra.y, tree = vExtra.z;
        // Cut banks and cattle steps bare the soil on steep pasture.
        float bank = smoothstep(.16, .30, steep + (n0 - .5) * .10) * smoothstep(0., .25, 1. - dot(w, vec4(1.))) * (1. - smoothstep(60., 160., dist));
        w.x += bank * .8;
        float grass = max(0., 1. - dot(w, vec4(1.))) * step(forest, .995);
        vec3 col = vec3(0.), nrm = vec3(0.); float sum = 0.; gRough = .96;
        ${layer('clay', 'w.x', '.42', 'vec3(1.18, .98, .86)', '2.5')}
        ${layer('stones', 'w.y', '.36', 'vec3(.88, .74, .62)', '1.7')}
        ${layer('pebbles', 'w.z', '.55', 'vec3(.80)', '2.0')}
        ${layer('rock', 'w.w', '.38', 'vec3(.95)', '2.6')}
        if (grass > .004) {
          vec3 a = textureGrad(grassC, p * .5, dx * .5, dy * .5).rgb;
          vec2 q = mat2(.8, .6, -.6, .8) * p * .13;
          vec3 b = texture2D(grassC, q).rgb;
          vec3 g = pastureTint(p) * (.35 + 2.1 * dot(mix(b, a, .55 * near + .15), vec3(.33)) * 1.5);
          // Cattle terracettes follow the contour lines of steep pasture.
          if (steep > .035 && dist < 420.) {
            float step1 = vW.y * .95 + cNoise(p * .09) * 3.2 + n0 * .8;
            float ledge = smoothstep(.55, .95, abs(fract(step1) * 2. - 1.)) * smoothstep(.035, .12, steep) * (1. - smoothstep(140., 420., dist));
            g = mix(g, g * vec3(.70, .60, .52), ledge * smoothstep(.30, .65, cNoise(p * .055 + 21.)) * .7);
          }
          vec3 t = textureGrad(grassN, p * .5, dx * .5, dy * .5).xyz * 2. - 1.;
          float k = grass * (.3 + grass); col += g * k; nrm += t * k; sum += k;
        }
        sum = max(sum, 1e-4); col /= sum; nrm /= sum;
        if (tree > .01) col = mix(col, texture2D(barkC, vec2(p.y * .8, p.x * .55)).rgb * vec3(.42, .30, .20), tree);
        // Canopy seen from afar: dark clumps with lit crowns.
        vec2 ruffle = vec2(0.);
        if (forest > .01) {
          vec2 cp = mat2(.77, .64, -.64, .77) * p + 5. * vec2(cNoise(p * .07), cNoise(p.yx * .07 + 4.));
          float f1 = cNoise(cp * .16), f2 = cNoise(p * .047 + 9.), f3 = cNoise(cp * .41);
          vec3 canopy = mix(vec3(.018, .038, .014), vec3(.075, .110, .030), f1 * .6 + f3 * .4) * (.7 + .6 * f2);
          canopy = mix(canopy, vec3(.040, .064, .020) * (.75 + .5 * f2), smoothstep(300., 1300., dist) * .8);
          col = mix(col, canopy, forest);
          ruffle = forest * (1. - .8 * smoothstep(250., 1500., dist)) * -2.4
            * vec2(cNoise(cp * .16 + vec2(.4, 0.)) - f1, cNoise(cp * .16 + vec2(0., .4)) - f1);
        }
        gRough = mix(.96, .48, smoothstep(.25, .95, wet + (n1 - .5) * .35));
        col *= mix(1., .58, wet) * (.86 + .28 * n0);
        diffuseColor.rgb = col;
        vec3 wn = normalize(vWN);
        nrm.xy *= near * (1. - .55 * wet) * 1.25;
        nrm.xy += ruffle;
        gN = normalize(wn + vec3(nrm.x, 0., nrm.y));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);');
  };
  return m;
}
