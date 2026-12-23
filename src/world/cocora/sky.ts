import * as THREE from 'three';
import { NOISE_GLSL } from './groundMaterial';
import { hillsHeight, valueNoise } from './route';
import { cocoraTexture } from './textures';

/** Bright broken overcast over the valley, and cloud banks resting on the slopes. */
export function buildCocoraSky(sun: THREE.Vector3, fog: THREE.Color, time: { value: number }, reduced: boolean): THREE.Group {
  const group = new THREE.Group();
  group.name = 'cocora-sky';
  const dome = new THREE.Mesh(new THREE.SphereGeometry(5200, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { sun: { value: sun }, haze: { value: fog }, t: time },
    vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 q = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = q.xyww; }',
    fragmentShader: /* glsl */`varying vec3 vD; uniform vec3 sun, haze; uniform float t; ${NOISE_GLSL}
      float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 6; i++) { s += a * cNoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.; a *= .52; } return s; }
      void main() { vec3 d = normalize(vD); float up = max(d.y, 0.);
        vec3 blue = mix(vec3(.46, .60, .74), vec3(.16, .31, .52), pow(up, .55));
        vec2 p = d.xz / (up + .16) * 1.25 + t * .0025;
        float n = fbm(p + fbm(p * .7) * .7), cover = smoothstep(.36, .62, n);
        float lit = fbm(p + normalize(sun.xz) * .12);
        vec3 cloud = mix(vec3(.93, .93, .91), vec3(.50, .54, .58), smoothstep(-.06, .16, lit - n + .06) * .75 + cover * .15);
        float glow = pow(max(dot(d, sun), 0.), 12.);
        vec3 c = mix(blue, cloud, cover * .92) + vec3(1., .86, .62) * glow * .28;
        c = mix(c, haze, exp(-up * 7.5));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  // Last of the opaque pass: only the visible sky is shaded.
  dome.renderOrder = 2;
  dome.frustumCulled = false;
  group.add(dome);

  // Cloud banks: instanced, camera-facing, drifting slowly along the valley.
  const count = reduced ? 34 : 90;
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -.5, 0, 1, -.5, 0, 1, .5, 0, -1, .5, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new Float32Array(count * 4), look = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const r = (k: number) => valueNoise(i * 7.31 + k * 3.7, k * 11.9 + 0.5);
    const side = i % 2 ? 1 : -1, near = i < count * 0.45;
    const x = 10 + side * (near ? 120 + 210 * r(1) : 350 + 1100 * r(1)), z = (r(2) - 0.5) * (near ? 900 : 3400);
    const size = near ? 45 + 60 * r(3) : 150 + 260 * r(3);
    at.set([x, hillsHeight(x, z) + size * (0.10 + 0.25 * r(4)), z, size], i * 4);
    look.set([0.35 + 0.45 * r(5), i % 3 ? 1 : -1], i * 2);
  }
  geo.setAttribute('at', new THREE.InstancedBufferAttribute(at, 4));
  geo.setAttribute('look', new THREE.InstancedBufferAttribute(look, 2));
  geo.instanceCount = count;
  const banks = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { map: { value: cocoraTexture('cloud', true, false) }, haze: { value: fog }, t: time },
    vertexShader: `attribute vec4 at; attribute vec2 look; varying vec2 vUv; varying float vA; varying float vD; uniform float t;
      void main() { vUv = vec2(look.y > 0. ? uv.x : 1. - uv.x, uv.y); vec3 c = at.xyz; c.z += sin(t * .012 + at.x) * 30.; c.x += sin(t * .009 + at.z) * 12.;
        vec4 v = viewMatrix * vec4(c, 1.); vD = -v.z; v.xy += position.xy * at.w * vec2(1., .9); vA = look.x * smoothstep(18., 90., vD - at.w * .3); gl_Position = projectionMatrix * v; }`,
    fragmentShader: `varying vec2 vUv; varying float vA; varying float vD; uniform sampler2D map; uniform vec3 haze;
      void main() { vec4 c = texture2D(map, vUv); vec3 k = mix(c.rgb * vec3(.90, .92, .93), haze, 1. - exp(-vD * vD * 3e-7)); gl_FragColor = vec4(k, c.a * vA);
        #include <colorspace_fragment>
      }`,
  }));
  banks.name = 'cocora-cloud-banks';
  banks.frustumCulled = false;
  banks.renderOrder = 5;
  group.add(banks);
  return group;
}
