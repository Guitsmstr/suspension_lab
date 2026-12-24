import * as THREE from 'three';
import { DIRECT } from '../../render/layers';
import { AIR, AIR_GLSL, WIND } from '../cocora/air';
import { lattice } from '../cocora/route';
import { bankMaterial, cocoraDome } from '../cocora/sky';
import type { JobOwner, JobPool } from './jobPool';
import type { Job } from './jobs';
import { LAND_BOUND } from './land';
import { RELIEF } from './relief';

/** Banks drift in a square of this side around the eye, and shafts of light in a smaller one [m]. */
const BANKS_SIDE = 1700, SHAFTS_SIDE = 110;
const SPAN = 2 * LAND_BOUND;
/** Cells along a side of the sea of clouds; they widen away from the eye, out to this distance [m]. */
const SEA_CELLS = 110, SEA_REACH = 7600;

const LAND_GLSL = /* glsl */`uniform sampler2D land; float landUnder(vec2 p) { return textureLod(land, p / ${SPAN.toFixed(1)} + .5, 0.).r; }`;

/** Sky of the drive: dome, banks of cloud over the slopes, a sea of clouds below the ridge, and light falling through the wood. */
export class DriveSky implements JobOwner {
  readonly group = new THREE.Group();
  /** Shares of each in [0, 1], and the top of the sea [m]. */
  readonly sea = { value: 0 };
  readonly banks = { value: 0 };
  readonly shafts = { value: 0 };
  private readonly land = new THREE.DataTexture(new Uint16Array(RELIEF * RELIEF), RELIEF, RELIEF, THREE.RedFormat, THREE.HalfFloatType);
  private asked = false;

  constructor() {
    this.land.minFilter = this.land.magFilter = THREE.LinearFilter;
    this.group.name = 'drive-sky';
  }

  build(reduced: boolean): void {
    this.clear();
    this.group.add(cocoraDome(), this.buildSea(reduced), this.buildBanks(reduced ? 36 : 96));
    if (!reduced) this.group.add(this.buildShafts(30));
  }

  /** The heights the clouds rest on are asked for once. */
  urgency(): number {
    return this.asked ? Infinity : 0;
  }

  fetch(pool: JobPool): void {
    this.asked = true;
    pool.request('relief', 0);
  }

  finish({ buffers }: Readonly<Job>): void {
    this.land.image.data!.set(new Uint16Array(buffers[0]));
    this.land.needsUpdate = true;
  }

  /** Hides what has no share, so it costs nothing. */
  update(): void {
    const [, sea, banks, shafts] = this.group.children;
    sea.visible = this.sea.value > 0.01;
    banks.visible = this.banks.value > 0.01;
    if (shafts) shafts.visible = this.shafts.value > 0.01;
  }

  private buildSea(reduced: boolean): THREE.Mesh {
    const n = reduced ? SEA_CELLS * 0.6 : SEA_CELLS, geometry = new THREE.PlaneGeometry(2, 2, n, n).rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, toneMapped: false, uniforms: { ...AIR, land: { value: this.land }, share: this.sea },
      vertexShader: /* glsl */`varying vec3 vAt; ${AIR_GLSL} ${LAND_GLSL} ${SEA_GLSL}
        void main() {
          vec2 q = position.xz, p = cameraPosition.xz + q * (.06 + .94 * q * q) * ${SEA_REACH}.;
          vAt = vec3(p.x, airMist.z + seaRise(p), p.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.);
        }`,
      fragmentShader: /* glsl */`varying vec3 vAt; uniform float share; ${AIR_GLSL} ${LAND_GLSL} ${SEA_GLSL}
        void main() {
          vec3 way = vAt - cameraPosition, dir = normalize(way); float d = length(way);
          // Soft where the land rises out of it, and where the eye is close.
          float torn = texture2D(airNoise, (vAt.xz - seaDrift()) * .009).r, deep = vAt.y - landUnder(vAt.xz);
          float a = smoothstep(-6., 58., deep + (torn - .5) * 70.) * smoothstep(30., 190., d) * share * smoothstep(${SEA_REACH}., ${SEA_REACH - 1600}., d);
          if (a < .01) discard;
          // Light rolls over the billows: the side of the sun is white, hollows are blue.
          vec2 e = vec2(18., 0.); float h = seaFine(vAt.xz);
          vec3 n = normalize(vec3(h - seaFine(vAt.xz + e.xy), 13., h - seaFine(vAt.xz + e.yx)));
          float lit = clamp(dot(n, airSun) * 1.5 - .25, 0., 1.), sun = max(dot(dir, airSun), 0.);
          vec3 c = mix(vec3(.50, .58, .69), vec3(.97, .955, .93), lit * mix(.62, 1., cloudLight(vAt)) * .80 + .04 + .0052 * h);
          c += vec3(.22, .16, .08) * sun * sun * sun;
          c = mix(c, hazeColor(dir) * vec3(.93, .97, 1.02), 1. - exp(-d * d * 3.2e-8));
          gl_FragColor = vec4(c, a);
          #include <colorspace_fragment>
        }`,
    }));
    return placed(mesh, 'drive-cloud-sea', 4);
  }

  private buildBanks(count: number): THREE.Mesh {
    const at = new Float32Array(count * 4), look = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const size = 34 + 95 * lattice(i, 3) ** 1.6;
      at.set([lattice(i, 1), size * (0.05 + 0.5 * lattice(i, 4)), lattice(i, 2), size], i * 4);
      // The last draw says from which share on a bank is there.
      look.set([0.34 + 0.40 * lattice(i, 5), i % 2 ? 1 : -1, (i + 0.5) / count], i * 3);
    }
    const mesh = new THREE.Mesh(quads(count, { at, look }), bankMaterial({ value: this.land }, [SPAN, SPAN], { share: this.banks }, 'attribute vec3 look; uniform float share;', /* glsl */`
        vec2 q = (at.xz - .5) * ${BANKS_SIDE}. + vec2(${WIND.map((v) => (v * 2.4).toFixed(2)).join(', ')}) * airTime;
        q = mod(q - cameraPosition.xz + ${BANKS_SIDE / 2}., ${BANKS_SIDE}.) - ${BANKS_SIDE / 2}.;
        float flows = 1., ends = smoothstep(${BANKS_SIDE / 2}., ${BANKS_SIDE / 2 - 160}., max(abs(q.x), abs(q.y))) * smoothstep(look.z, look.z + .12, share);
        vec3 c = vec3(cameraPosition.x + q.x, at.y, cameraPosition.z + q.y);
        c.y += max(landAt(c.xz), landAt(c.xz + vec2(-30., 25.)));`));
    return placed(mesh, 'drive-banks', 5);
  }

  /** Slanted beams between the crowns, each lying along the way of the sun and turned to the eye around it. */
  private buildShafts(count: number): THREE.Mesh {
    const at = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) at.set([lattice(i, 11), lattice(i, 12), lattice(i, 13), 0.5 + 1.9 * lattice(i, 14) ** 2], i * 4);
    const mesh = new THREE.Mesh(quads(count, { at }), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, uniforms: { ...AIR, land: { value: this.land }, share: this.shafts },
      vertexShader: /* glsl */`attribute vec4 at; varying vec3 vBeam; uniform float share; ${AIR_GLSL} ${LAND_GLSL}
        void main() {
          vec2 q = mod(at.xz * ${SHAFTS_SIDE}. - cameraPosition.xz + ${SHAFTS_SIDE / 2}., ${SHAFTS_SIDE}.) - ${SHAFTS_SIDE / 2}., foot = cameraPosition.xz + q;
          float off = length(q);
          vec3 low = vec3(foot.x, landUnder(foot) - 1., foot.y), c = low + airSun * (position.y + .5) * 15. / airSun.y;
          vec3 side = normalize(cross(airSun, c - cameraPosition));
          c += side * position.x * at.w;
          // They come and go as leaves and cloud move over them.
          float open = smoothstep(.45, .75, texture2D(airNoise, foot * .013 + airTime * .006 * at.y).r) * cloudLight(low);
          vBeam = vec3(position.xy, share * open * (.55 + .9 * at.y) * smoothstep(4., 14., off) * smoothstep(${SHAFTS_SIDE / 2}., ${SHAFTS_SIDE / 2 - 16}., off) * (.35 + .65 * pow(max(dot(normalize(c - cameraPosition), airSun), 0.), 2.)));
          gl_Position = projectionMatrix * viewMatrix * vec4(c, 1.);
        }`,
      fragmentShader: /* glsl */`varying vec3 vBeam;
        void main() {
          float across = 1. - 4. * vBeam.x * vBeam.x, up = smoothstep(-.5, -.25, vBeam.y) * smoothstep(.5, .1, vBeam.y);
          gl_FragColor = vec4(vec3(1., .93, .74) * vBeam.z * across * across * up * .16, 1.);
        }`,
    }));
    mesh.layers.set(DIRECT);
    return placed(mesh, 'drive-shafts', 6);
  }

  private clear(): void {
    for (const { geometry, material } of this.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
      geometry.dispose();
      material.dispose();
    }
    this.group.clear();
  }

  dispose(): void {
    this.clear();
    this.land.dispose();
  }
}

/** Height of the sea around its level: long swells for the mesh, and billows that only the light sees. */
const SEA_GLSL = /* glsl */`
vec2 seaDrift() { return vec2(${WIND.map((v) => (v * 2.2).toFixed(2)).join(', ')}) * airTime; }
float seaRise(vec2 p) {
  p -= seaDrift();
  vec4 a = textureLod(airNoise, p * .00083, 0.), b = textureLod(airNoise, p.yx * .0027 + a.rg * .1, 0.);
  return (a.r - .5) * 56. + (1. - abs(2. * b.r - 1.)) * 30. - 15.;
}
float seaFine(vec2 p) {
  float h = seaRise(p); p -= seaDrift();
  // Heads of cloud: rounded where they swell, and pinched where they meet.
  vec4 w = texture2D(airNoise, p * .0013), c = texture2D(airNoise, p * .0024 + w.rg * .22), d = texture2D(airNoise, p.yx * .0068 + c.rg * .30);
  float heads = sqrt(smoothstep(.30, .72, c.g)), puffs = sqrt(smoothstep(.28, .75, d.r));
  return h * .7 + heads * 34. + puffs * 9.;
}`;

function placed<T extends THREE.Mesh>(mesh: T, name: string, order: number): T {
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return mesh;
}

/** Cards two units wide and one high, each with its own data. */
function quads(count: number, data: Record<string, Float32Array>): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -.5, 0, 1, -.5, 0, 1, .5, 0, -1, .5, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [name, values] of Object.entries(data)) geometry.setAttribute(name, new THREE.InstancedBufferAttribute(values, values.length / count));
  geometry.instanceCount = count;
  return geometry;
}
