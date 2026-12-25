import * as THREE from 'three';
import { AIR, AIR_GLSL, WIND } from './air';
import { hillsHeight, valueNoise } from './route';
import { cocoraTexture } from './textures';

/**
 * Broken overcast with the sun behind it. `mirror` draws the version that
 * goes into the environment map: brighter sun, wooded hills and pasture
 * below the horizon, so nothing reflects sky from the ground up.
 */
export function cocoraDome(mirror = false): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(5200, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, uniforms: AIR,
    vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 q = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = q.xyww; }',
    fragmentShader: /* glsl */`varying vec3 vD; ${AIR_GLSL}
      // The clouds' own thickness: broad masses with wisps torn off their edges.
      float cover(vec2 p) {
        vec4 a = texture2D(airNoise, p * .062), b = texture2D(airNoise, p * .19 + a.rg * .06);
        return a.r * .52 + b.g * .30 + texture2D(airNoise, p * .55 + b.rg * .08).r * .18;
      }
      void main() {
        vec3 d = normalize(vD); float up = max(d.y, 0.);
        vec2 p = d.xz / (up + .16) * 1.25 - vec2(${WIND.join(', ')}) * airTime * .006;
        float n = cover(p) + airCover.z, thick = smoothstep(.40, .66, n), toSun = max(dot(d, airSun), 0.);
        float lit = clamp((n - airCover.z - cover(p + normalize(airSun.xz) * .30)) * 3.2 + .5, 0., 1.);
        vec3 blue = mix(vec3(.50, .63, .74), vec3(.17, .32, .52), pow(up, .55));
        vec3 cloud = mix(vec3(.47, .51, .56), vec3(.98, .96, .92), lit * .75 + .25 * (1. - thick));
        // Thin cloud glows around the sun and its edges catch fire.
        float glow = pow(toSun, 10.), rim = pow(toSun, 60.);
        vec3 c = mix(blue, cloud, smoothstep(.36, .54, n) * .95);
        c += vec3(1., .80, .52) * (glow * .34 * (1.15 - thick) + rim * .9 * (1.05 - thick));
        c = mix(c, hazeColor(d), exp(-up * 7.));
        c = mix(c, mistColor(d), airVeil * (1. - .45 * up * up));
        ${mirror ? /* glsl */`
        c += vec3(1., .82, .58) * pow(toSun, 90.) * 9. * (1.1 - thick);
        float ridge = .13 + .10 * texture2D(airNoise, vec2(atan(d.z, d.x) * .32, .4)).r + .10 * abs(d.x);
        c = mix(mix(vec3(.27, .29, .115), vec3(.30, .36, .27), clamp(d.y * 4. + .3, 0., 1.)), c, smoothstep(ridge - .02, ridge + .03, d.y));` : ''}
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  // Last of the opaque pass: only the visible sky is shaded.
  dome.renderOrder = 2;
  dome.frustumCulled = false;
  return dome;
}

/** Window of the coarse height map the mist flows over [m]. */
const LAND = 256, LAND_X = 1500, LAND_Z = 1900;

let land: THREE.DataTexture | undefined;

/** Heights never change: built once, on the first visit. */
function landTexture(): THREE.DataTexture {
  if (land) return land;
  const data = new Uint16Array(LAND * LAND);
  for (let j = 0, k = 0; j < LAND; j++) for (let i = 0; i < LAND; i++) {
    data[k++] = THREE.DataUtils.toHalfFloat(hillsHeight(((i + 0.5) / LAND - 0.5) * LAND_X, ((j + 0.5) / LAND - 0.5) * LAND_Z));
  }
  land = new THREE.DataTexture(data, LAND, LAND, THREE.RedFormat, THREE.HalfFloatType);
  land.minFilter = land.magFilter = THREE.LinearFilter;
  land.needsUpdate = true;
  return land;
}

/**
 * Banks of cloud that thin out where they touch the ground. `land` holds its
 * height over `span` metres around the origin. `place` reads `at` (place and
 * width) and `look` (density, mirror) and sets the middle `c`, whether it
 * `flows` along the ground, and `ends`, its share where it comes and goes.
 */
export function bankMaterial(land: THREE.IUniform<THREE.Texture>, span: readonly [number, number], uniforms: Record<string, THREE.IUniform>, head: string, place: string): THREE.ShaderMaterial {
  const window = span.map((v) => v.toFixed(1)).join(', ');
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { ...AIR, ...uniforms, map: { value: cocoraTexture('cloud', true, false) }, land },
    vertexShader: /* glsl */`attribute vec4 at; ${head} varying vec2 vUv; varying vec4 vA; varying vec3 vWay; varying float vLit;
      uniform sampler2D land; ${AIR_GLSL}
      float landAt(vec2 p) { return textureLod(land, p / vec2(${window}) + .5, 0.).r; }
      void main() {
        ${place}
        vec2 span = position.xy * at.w * mix(vec2(1., .9), vec2(1.35, .62), flows);
        vec4 v = viewMatrix * vec4(c, 1.); float d = -v.z;
        v.xy += span;
        vUv = vec2(position.x * .5 * look.y + .5, position.y + .5);
        vWay = v.xyz * mat3(viewMatrix); vLit = cloudLight(c);
        vA = vec4(look.x * ends * smoothstep(18., 90., d - at.w * .3), at.w * .20, flows, 0.);
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: /* glsl */`varying vec2 vUv; varying vec4 vA; varying vec3 vWay; varying float vLit; uniform sampler2D map, land; ${AIR_GLSL}
      void main() {
        vec4 c = texture2D(map, vUv); vec3 dir = normalize(vWay), at = cameraPosition + vWay;
        float a = c.a * vA.x;
        if (vA.z > 0.) a *= smoothstep(0., vA.y, at.y - texture2D(land, at.xz / vec2(${window}) + .5).r);
        // Sun catches the upper side of a bank and glows through it when it stands ahead.
        float ahead = max(dot(dir, airSun), 0.);
        vec3 k = mix(c.rgb * vec3(.86, .89, .92), hazeColor(dir), .5) + vec3(.13, .105, .06) * vLit * (vUv.y * .7 + ahead * ahead * .8);
        gl_FragColor = vec4(k, a);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * The dome, cloud banks that rest on the far slopes, and mist that flows up
 * the valley with the wind: each bank rides over the land below it and thins
 * out where it touches the ground.
 */
export function buildCocoraSky(reduced: boolean): THREE.Group {
  const group = new THREE.Group();
  group.name = 'cocora-sky';
  group.add(cocoraDome());

  const count = reduced ? 34 : 104, flowing = Math.round(count * 0.52);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -.5, 0, 1, -.5, 0, 1, .5, 0, -1, .5, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new Float32Array(count * 4), look = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = (k: number) => valueNoise(i * 7.31 + k * 3.7, k * 11.9 + 0.5);
    const side = i % 2 ? 1 : -1, flows = i < flowing;
    const x = 10 + side * (flows ? 105 + 270 * r(1) ** 1.4 : 350 + 1100 * r(1)), z = (r(2) - 0.5) * (flows ? 1100 : 3400);
    const size = flows ? 42 + 58 * r(3) : 150 + 260 * r(3);
    at.set([x, flows ? size * (0.05 + 0.20 * r(4)) : hillsHeight(x, z) + size * (0.10 + 0.25 * r(4)), z, size], i * 4);
    look.set([0.40 + 0.45 * r(5), i % 3 ? 1 : -1, flows ? 1.6 + 2.2 * r(6) : 0], i * 3);
  }
  geo.setAttribute('at', new THREE.InstancedBufferAttribute(at, 4));
  geo.setAttribute('look', new THREE.InstancedBufferAttribute(look, 3));
  geo.instanceCount = count;
  const banks = new THREE.Mesh(geo, bankMaterial({ value: landTexture() }, [LAND_X, LAND_Z], {}, 'attribute vec3 look;', /* glsl */`
        vec3 c = at.xyz; float flows = step(.01, look.z), ends = 1.;
        c.x += sin(airTime * .009 + at.z) * 12.;
        if (flows > 0.) {
          float run = mod(at.z + 550. + airTime * look.z, 1100.);
          ends = smoothstep(0., 90., run) * smoothstep(1100., 1010., run);
          c.z = run - 550.;
          c.y += max(landAt(c.xz), landAt(c.xz + vec2(0., 45.)));
        } else c.z += sin(airTime * .012 + at.x) * 30.;`));
  banks.name = 'cocora-cloud-banks';
  banks.frustumCulled = false;
  banks.renderOrder = 5;
  group.add(banks);
  return group;
}
