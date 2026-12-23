import * as THREE from 'three';
import { addAir } from './air';
import { lattice, smooth } from './route';

/** Tileable ripples: RG slope, B foam cells, A height. */
function rippleTexture(): THREE.DataTexture {
  const N = 256, h = new Float32Array(N * N), lace = new Float32Array(N * N), data = new Uint8Array(N * N * 4);
  const wrap = (v: number, n: number) => ((v % n) + n) % n;
  for (const [cells, amp, seed] of [[7, 1, 11], [13, 0.62, 12], [29, 0.30, 13]]) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N * cells, v = y / N * cells, i = Math.floor(u), j = Math.floor(v), a = smooth(u - i), b = smooth(v - j);
    const at = (p: number, q: number) => lattice(wrap(p, cells) + seed * 101, wrap(q, cells) + seed * 37);
    h[y * N + x] += amp * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
  }
  // Foam gathers on the borders of uneven bubbles.
  const C = 17;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N * C, v = y / N * C, i = Math.floor(u), j = Math.floor(v);
    let first = 9, second = 9;
    for (let q = j - 1; q <= j + 1; q++) for (let p = i - 1; p <= i + 1; p++) {
      const s = lattice(wrap(p, C) + 700, wrap(q, C)), t = lattice(wrap(p, C), wrap(q, C) + 700);
      const d = Math.hypot(p + s - u, q + t - v);
      if (d < first) { second = first; first = d; } else if (d < second) second = d;
    }
    lace[y * N + x] = 1 - Math.min(1, (second - first) * 1.7);
  }
  for (let y = 0, k = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const at = (p: number, q: number) => h[wrap(q, N) * N + wrap(p, N)];
    data[k++] = 127.5 + 127 * Math.max(-1, Math.min(1, (at(x + 1, y) - at(x - 1, y)) * 9));
    data[k++] = 127.5 + 127 * Math.max(-1, Math.min(1, (at(x, y + 1) - at(x, y - 1)) * 9));
    data[k++] = 255 * lace[y * N + x];
    data[k++] = 255 * Math.min(1, h[y * N + x] / 1.92);
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
const RIPPLES = { value: rippleTexture() };

/**
 * Running water. The surface is textured in stream space (metres along the
 * current, metres across) and carried by it: two copies half a cycle apart
 * fade into each other, so speed may vary across the stream without tearing.
 *
 * Vertex data: `flow` = along, across, direction x, z; `water` = depth [m],
 * churn [0, 1], speed [m/s], fall (1 on the cascade).
 *
 * With `ends`, the mesh has no normals of its own and gives way to another one
 * over that distance from the eye [m]: 'near' fades out over it, 'far' fades in.
 * Between `banks` it mirrors them, and the sky only from above.
 */
export function waterMaterial(ends?: { readonly part: 'near' | 'far'; readonly from: number; readonly to: number; readonly banks?: boolean }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0x143a2a, roughness: 0.09, metalness: 0, transparent: true, depthWrite: false });
  m.name = 'cocora-water';
  if (ends) m.customProgramCacheKey = () => `cocora-water-${ends.part}-${ends.from}-${ends.banks}`;
  m.onBeforeCompile = (s) => {
    addAir(s);
    s.uniforms.ripples = RIPPLES;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 flow, water;\nvarying vec4 vFlow, vWater;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlow = flow; vWater = water;');
    if (ends) {
      s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mix(vec3(0., 1., 0.), vec3(flow.z, .3, flow.w), water.w));');
      // The land under the far ribbon is coarse: lean over it.
      if (ends.part === 'far') s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvec4 lean = projectionMatrix * vec4(mvPosition.xyz * .994, 1.); gl_Position.z = lean.z / lean.w * gl_Position.w;');
    }
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec4 vFlow, vWater; uniform sampler2D ripples; uniform float airTime;
        vec4 carried(vec2 scale, float speed) {
          float a = fract(airTime * .5), b = fract(a + .5);
          vec2 p = vFlow.xy;
          return mix(texture2D(ripples, vec2(p.x - speed * (a - .5) * 2., p.y) * scale),
            texture2D(ripples, vec2(p.x - speed * (b - .5) * 2. + 2.3, p.y + 1.7) * scale), abs(1. - 2. * a));
        }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        // Stones break the edge, so the shoreline never follows the mesh.
        vec4 shore = texture2D(ripples, vFlow.xy * vec2(.17, .23));
        float depth = max(vWater.x - (1. - vWater.w) * (.060 * shore.a + .030 * texture2D(ripples, vFlow.xy * .61).b - .035), 0.), churn = clamp(vWater.y, 0., 1.), fall = vWater.w;
        vec4 broad = carried(vec2(.115, .26), vWater.z), fine = carried(vec2(.37, .74), vWater.z * 1.25);
        // Streaks drawn out by the current; churned water breaks into cells and then goes white.
        float lace = mix(fine.b, broad.b, .35 + .3 * fine.a) * (.55 + .8 * broad.a), streak = broad.a * .6 + fine.a * .4;
        ${ends ? 'lace = mix(lace, streak, .35 + .5 * churn);' : ''}
        float edge = smoothstep(.045, .012, depth) * .38;
        float foam = smoothstep(1.02 - churn * .64, 1.34 - churn * .58, lace * .50 + streak * .84) * smoothstep(0., .12, churn + edge) + edge * smoothstep(.45, .9, lace);
        ${ends ? `// A pool under a fall boils white; the fall itself comes down in tongues, with rock showing between.
        foam = max(foam, smoothstep(.70, 1., churn) * smoothstep(.22, .58, streak));
        float tongue = texture2D(ripples, vec2(vFlow.x * .09, vFlow.y * .16 + .3)).a, body = smoothstep(.30, .52, tongue + .22 * streak);` : 'const float body = 1.;'}
        foam = clamp(mix(foam, smoothstep(.30, .72, streak + churn * .34 - .10) * body, fall), 0., 1.);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.80, .84, .84) * (.66 + .34 * smoothstep(.2, .7, mix(lace, streak, fall))), foam);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .9, foam);')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        vec2 ripple = ((broad.xy * 2. - 1.) * .20 + (fine.xy * 2. - 1.) * .17) * (.55 + .8 * min(vWater.z, 1.6)) * (.30 + .70 * smoothstep(0., .10, depth));
        vec3 still = transformNormalByInverseViewMatrix(normalize(vNormal), viewMatrix);
        vec2 way = vFlow.zw, tilt = way * ripple.x + vec2(-way.y, way.x) * ripple.y;
        normal = normalize((viewMatrix * vec4(normalize(still - vec3(tilt.x, 0., tilt.y)), 0.)).xyz);`)
      .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
        ${ends?.banks ? `vec3 mirrored = transformNormalByInverseViewMatrix(reflect(-normalize(vViewPosition), normal), viewMatrix);
        reflectedLight.indirectSpecular *= mix(vec3(.10, .13, .07), vec3(1.), smoothstep(.16, .62, mirrored.y + (broad.a - .5) * .25));` : ''}`)
      .replace('#include <opaque_fragment>', /* glsl */`
        // Clear at the bank, tinted with depth; reflections and foam stay opaque.
        float absorb = 1. - exp(-depth * 3.7);
        float web = pow(1. - abs(broad.a * 2. - 1.), 5.) * smoothstep(0., .05, depth) * exp(-depth * 3.5);
        outgoingLight += vec3(.20, .23, .19) * web * (1. - foam) * vCloud;
        // Ripples show mostly in what they mirror.
        outgoingLight += totalSpecular * .15;
        float mirror = dot(min(totalSpecular, vec3(1.2)), vec3(.33));
        diffuseColor.a = clamp(max(max(absorb * .75, foam * .95), mirror * 1.7), 0., 1.) * smoothstep(0., .035, depth);
        diffuseColor.a = mix(diffuseColor.a, foam * smoothstep(0., .5, depth), fall);
        ${ends ? `diffuseColor.a *= ${ends.part === 'near' ? '1. - ' : ''}smoothstep(${ends.from}., ${ends.to}., length(vViewPosition));` : ''}
        #include <opaque_fragment>`);
  };
  return m;
}
