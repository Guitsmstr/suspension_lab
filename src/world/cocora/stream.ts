import * as THREE from 'three';
import { AIR, AIR_GLSL, WIND } from './air';
import type { Occluder } from './shade';
import { STREAM_X, hillsHeight, smooth, streamLevel, streamZ, valueNoise } from './route';
import { FORD_SPEED } from './fordWater';
import { cocoraTexture } from './textures';

/** Where the stream drops over the end of its ravine: top lip, pool below. */
export const CASCADE = { x: STREAM_X[0] - 8, z: streamZ(STREAM_X[0] - 7), top: 15.0, foot: 5.35 } as const;
/** Start of the chute that feeds the cascade, and end of the visible stream [m]. */
const SPRING_X = -76, MOUTH_X = 51;
/** Ford centre and the half width its own water covers. */
const FORD = 16.8, FORD_HALF = 1.62;

/** Half width of the bed [m]; the surface reaches further and ends where the bank rises out of it. */
const BED = 4.6;
/** Distance from midstream to the shore [m]: water, pebbles and grass all end along this line. */
export const shoreReach = (x: number, z: number): number => 3.9 + 1.7 * valueNoise(x * 0.8, z * 0.8);
/** Water slows down towards the bank; `rim` is 1 in midstream. */
const bankDrag = (rim: number): number => 0.45 + 0.55 * rim;

/** One station of the ribbon: centre, direction, reach to each side and what the water does there. */
interface Station { x: number; z: number; tx: number; tz: number; half: number; along: number; speed: number; churn: number; riffle: number; fall: number; y: (x: number, z: number, w: number) => number }

function stations(from: number, to: number, stepAt: (x: number) => number, along: number, of: (x: number) => Pick<Station, 'half' | 'speed' | 'churn' | 'y'> & { riffle?: number }): Station[] {
  const out: Station[] = [];
  for (let x = from; x < to;) {
    const m = streamZ(x + 0.5) - streamZ(x - 0.5), L = Math.hypot(1, m), last = out[out.length - 1];
    if (last) along += Math.hypot(x - last.x, streamZ(x) - last.z);
    out.push({ x, z: streamZ(x), tx: 1 / L, tz: m / L, along, fall: 0, riffle: 0, ...of(x) });
    const next = x + stepAt(x) / L;
    x = next >= to && x < to - 1e-6 ? to - 1e-7 : next;
  }
  return out;
}

/**
 * The stream around the ford: a rapid down the hillside, a cascade over the
 * end of the ravine, and the run along the valley. Rocks part the current:
 * a cushion of foam upstream, a widening wake below.
 */
export function buildStream(material: THREE.Material, reduced: boolean, things: readonly Occluder[], ground: (x: number, z: number) => number): THREE.Mesh {
  const step = reduced ? 0.6 : 0.3, across = reduced ? 14 : 30;
  const chute = stations(SPRING_X, CASCADE.x - 0.9, () => 0.5, 0, (x) => ({
    half: 1.3 + 0.5 * valueNoise(x * 0.4, 3), speed: 2.4, churn: 0.42 + 0.4 * valueNoise(x * 0.9, 8), y: (px, pz) => hillsHeight(px, pz) + 0.10,
  }));
  const edge = chute[chute.length - 1], drop = CASCADE.top - CASCADE.foot;
  // Two free falls with a shelf between; `along` counts time, so streaks stretch as they speed up.
  const falls: Station[] = Array.from({ length: 34 }, (_, i) => {
    const t = i / 33, first = t < 0.5, q = first ? t * 2 : t * 2 - 1, down = first ? 0.46 * q * q : 0.46 + 0.54 * q * q;
    return {
      x: CASCADE.x + (first ? 0.9 * q : 1.5 + 1.0 * q) + (first ? 0 : 0.15), z: CASCADE.z, tx: 1, tz: 0, half: 1.35 + 0.85 * t,
      along: edge.along + 0.6 + t * 4.4, speed: 2.3, churn: 0.55 + 0.35 * t, riffle: 0, fall: smooth(t * 8), y: (_x, _z, w) => CASCADE.top + 0.1 - drop * down + 0.22 * valueNoise(w * 2.2, first ? 2 : 5) * (1 - t),
    };
  });
  const run = (from: number, to: number, along: number) => stations(from, to, (x) => Math.min(step, 0.12 + 0.12 * Math.abs(Math.abs(x - FORD) - 2)), along, (x) => {
    const steep = Math.max(0, -x - 9) * 0.0068, gate = Math.abs(Math.abs(x - FORD) - FORD_HALF);
    // The ford's stone rim stands just clear of the still level: the stream runs over it in a thin riffle.
    const sill = smooth(gate / 0.35) * smooth((2.0 - gate) / 1.4);
    return {
      half: BED + 1.8, speed: FORD_SPEED + 5 * steep,
      churn: Math.max((0.10 + 0.48 * smooth(steep * 4) * (0.6 + 0.8 * valueNoise(x * 0.8, 21))) * smooth(gate / 1.5), 0.90 * smooth((CASCADE.x + 5.6 - x) / 3.6)), riffle: (x > FORD ? 0.66 : 0.5) * sill, y: () => streamLevel(x) + 0.085 * sill,
    };
  });
  const upper = run(CASCADE.x + 1.6, FORD - FORD_HALF, 0), lower = run(FORD + FORD_HALF, MOUTH_X, FORD + FORD_HALF);
  // Ripples run on across the ford, which counts its flow in x.
  const shift = FORD - FORD_HALF - upper[upper.length - 1].along;
  for (const s of upper) s.along += shift;

  const pos: number[] = [], nor: number[] = [], flow: number[] = [], water: number[] = [], index: number[] = [];
  for (const reach of [[...chute, ...falls], upper, lower]) {
    const o = pos.length / 3;
    reach.forEach((s, i) => {
      // Rows run across the current, but along z at the ford and where the bed steps down along x.
      const k = s.fall ? 1 : Math.min(1, Math.abs(Math.abs(s.x - FORD) - FORD_HALF) / 5) * (s.x < CASCADE.x ? 1 : smooth((s.x + 14) / 6));
      const fade = Math.min(1, (s.x - SPRING_X) / 3, (MOUTH_X - s.x) / 3);
      for (let j = 0; j <= across; j++) {
        const w = (j / across * 2 - 1) * s.half, x = s.x - s.tz * w * k, z = s.z + w * (1 - k + k * s.tx), open = s.half > 3;
        // Where no bank rises to hold the water, the sheet thins out to the shoreline.
        const floor = open ? ground(x, z) : 0, y = open ? Math.min(s.y(x, z, w), floor + (shoreReach(x, z) - Math.abs(w)) * 0.17) : s.y(x, z, w);
        const rim = Math.max(0, 1 - (w / Math.min(s.half, BED)) ** 2), bed = open ? y - floor : 0.30 * Math.min(1, rim * 3);
        pos.push(x, y, z); nor.push(0, 1, 0);
        flow.push(s.along, w, s.tx, s.tz);
        // White water only where the rim lies highest, never as a band.
        const breaks = s.riffle && s.riffle * smooth((valueNoise(z * 0.62, x * 0.5 + 31) - 0.34) * 2.6);
        water.push(bed * fade, Math.max(s.churn, breaks), s.speed * bankDrag(rim), s.fall);
        if (i > 0 && j > 0) { const v = o + i * (across + 1) + j, b = v - across - 1; index.push(b - 1, b, v - 1, b, v, v - 1); }
      }
    });
  }
  partAround(things, [...upper, ...lower], flow, water, pos);

  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    .setAttribute('flow', new THREE.Float32BufferAttribute(flow, 4)).setAttribute('water', new THREE.Float32BufferAttribute(water, 4)).setIndex(index);
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'cocora-stream';
  mesh.renderOrder = 1;
  mesh.receiveShadow = true;
  return mesh;
}

/** Foam and slack water around every rock that stands in the current. */
function partAround(things: readonly Occluder[], reach: readonly Station[], flow: readonly number[], water: number[], pos: readonly number[]): void {
  for (const rock of things) {
    if (rock.kind !== 'rock' || rock.x < CASCADE.x + 1.5 || rock.x > MOUTH_X) continue;
    let s = reach[0], best = Infinity;
    for (const c of reach) {
      const d = (c.x - rock.x) ** 2 + (c.z - rock.z) ** 2;
      if (d < best) { best = d; s = c; }
    }
    if (best > 30) continue;
    const across = (rock.z - s.z) * s.tx - (rock.x - s.x) * s.tz, r = rock.spread * 0.85, reachDown = 7 * r + 1;
    for (let i = 0; i < flow.length / 4; i++) {
      const d = flow[i * 4] - s.along;
      if (d < -2 * r || d > reachDown || Math.abs(pos[i * 3] - rock.x) > 9) continue;
      const w = Math.abs(flow[i * 4 + 1] - across), wide = r * 0.8 + Math.max(0, d) * 0.22;
      if (w > wide + 1) continue;
      const cushion = Math.exp(-(((d + r * 0.8) / (r * 0.55)) ** 2) - (w / (r * 0.9)) ** 2) * 0.75;
      const wake = d > 0 ? Math.exp(-(((w - wide) / (0.10 + 0.05 * d)) ** 2)) * Math.exp(-d / (2.8 * r + 0.3)) * 0.8 : 0;
      const slack = d > 0 && w < wide ? 0.35 * Math.exp(-d / (2 * r)) : 0;
      water[i * 4 + 1] = Math.min(1, water[i * 4 + 1] + Math.max(cushion, wake, slack));
      water[i * 4 + 2] *= 1 - slack;
    }
  }
}

/** Spray that rises from the pool and drifts off with the wind; every puff lives on the GPU. */
export function buildSpray(reduced: boolean): THREE.Mesh {
  const count = reduced ? 16 : 44, geo = new THREE.InstancedBufferGeometry(), seed = new Float32Array(count * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = valueNoise(i * 5.17 + 0.5, i * 2.3 + 0.5);
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
  geo.instanceCount = count;
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, toneMapped: false, uniforms: { ...AIR, map: { value: cocoraTexture('cloud', true, false) } },
    vertexShader: /* glsl */`attribute vec4 seed; varying vec2 vUv; varying float vA, vLit; ${AIR_GLSL}
      void main() {
        float life = fract(airTime * (.10 + .12 * seed.x) + seed.y * 7.), shelf = step(.72, seed.z);
        vec3 c = vec3(${(CASCADE.x + 3).toFixed(2)}, mix(${CASCADE.foot.toFixed(2)}, ${(CASCADE.foot + (CASCADE.top - CASCADE.foot) * 0.54).toFixed(2)}, shelf), ${CASCADE.z.toFixed(2)});
        c.x -= shelf * 1.4;
        c += vec3((seed.w - .5) * 1.6 + life * 2.6, life * (1.1 + 3. * seed.z), (seed.x - .5) * 3.6) + vec3(${WIND[0]}, 0., ${WIND[1]}) * life * life * 3.;
        vec4 v = viewMatrix * vec4(c, 1.); float turn = seed.w * 6.3 + life * .7, size = (1.8 + 5.2 * life) * (1. - .4 * shelf);
        v.xy += mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy * size;
        vUv = position.xy + .5; vLit = cloudLight(c); vA = smoothstep(0., .12, life) * (1. - life) * (1. - life) * .58;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: /* glsl */`varying vec2 vUv; varying float vA, vLit; uniform sampler2D map;
      void main() { gl_FragColor = vec4(vec3(.74, .78, .80) + vec3(.20, .17, .12) * vLit, texture2D(map, vUv).a * vA);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.name = 'cocora-spray-mist';
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

/** Boulders [x, y, z, size] that hold the cascade: a stacked wall, the rims of the chute and the pool. */
export function cascadeRocks(): [number, number, number, number][] {
  const out: [number, number, number, number][] = [], r = (i: number, k: number) => valueNoise(i * 3.71 + 0.5, k * 9.13 + 0.5);
  let n = 0;
  for (let row = 0; row < 6; row++) for (let i = -8; i <= 8; i++, n++) {
    const h = (row + 0.5 * r(n, 1)) / 5.2, z = CASCADE.z + (i + (row % 2) * 0.5) * 1.38 + (r(n, 2) - 0.5) * 0.9;
    const y = CASCADE.foot - 1.6 + h * (CASCADE.top - CASCADE.foot);
    if (y < hillsHeight(CASCADE.x + 2.2, z) - 1.6) continue;
    // Set back into the hill, so only faces and noses show.
    out.push([CASCADE.x + 0.65 - 1.6 * h + (r(n, 3) - 0.5) * 0.8, y, z, 1.5 + 1.2 * r(n, 4)]);
  }
  for (let x = SPRING_X + 2; x < CASCADE.x; x += 1.15, n++) for (const side of [-1, 1]) {
    const z = streamZ(x) + side * (1.7 + 0.9 * r(n, side + 6));
    out.push([x, hillsHeight(x, z), z, 0.30 + 0.75 * r(n, side + 9) ** 2]);
  }
  for (let i = 0; i < 12; i++) {
    const a = -1.35 + i / 11 * 2.7, x = CASCADE.x + 2.6 + Math.cos(a) * 5.2, z = CASCADE.z + 1 + Math.sin(a) * 5.0;
    if (Math.abs(a) > 0.45) out.push([x, hillsHeight(x, z), z, 0.35 + 0.8 * r(i, 14) ** 1.5]);
  }
  return out;
}
