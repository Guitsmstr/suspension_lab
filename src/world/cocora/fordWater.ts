import * as THREE from 'three';
import type { TrailWheelSample } from '../../vehicle/vehicle';
import { PATCHES, STREAM_X, WATER_Y, corridorHeight, hillsHeight, routePoint, streamLevel, streamZ } from './route';

const STEP = 1 / 60;
/** Ripple speed [m/s]: √(g·h) for the ford's ≈ 0.2 m of water. */
const WAVE_SPEED = 1.35;
const WHEEL_REACH = 0.30;

const NOISE = /* glsl */`
varying vec3 vFord; // depth [m], foam, unused
varying vec2 vBed;
uniform float fordTime;
float fordHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Value noise with its analytic gradient: x = value, yz = gradient.
vec3 fordNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.), du = 30. * f * f * (f * (f - 2.) + 1.);
  float a = fordHash(i), b = fordHash(i + vec2(1., 0.)), c = fordHash(i + vec2(0., 1.)), d = fordHash(i + 1.);
  float k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b - a, c - a) + k * u.yx));
}`;

/**
 * The ford surface: a small wave simulation on a vertex grid (wheels push
 * water, waves reflect at the banks) shaded as real water. Visual only: the
 * physics reads the still level `WATER_Y`.
 */
export class FordWater {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly time = { value: 0 };
  private readonly nx: number;
  private readonly nz: number;
  private readonly dx: number;
  private readonly dz: number;
  private readonly x0: number;
  private readonly z0: number;
  private readonly depth: Float32Array;
  private readonly height: Float32Array;
  private readonly speed: Float32Array;
  private readonly foam: Float32Array;
  private readonly lastX = new Float32Array(4).fill(NaN);
  private readonly lastZ = new Float32Array(4);
  private carry = 0;
  private calm = true;

  constructor(reduced: boolean) {
    const patch = PATCHES[2];
    const a = routePoint(patch.start, 0, { x: 0, z: 0, yaw: 0, halfWidth: 0 });
    const width = patch.halfWidth * 2, length = patch.end - patch.start;
    const nx = this.nx = reduced ? 25 : 49, nz = this.nz = reduced ? 47 : 93;
    this.dx = width / (nx - 1);
    this.dz = length / (nz - 1);
    this.x0 = a.x - patch.halfWidth;
    this.z0 = a.z;
    const n = nx * nz;
    this.depth = new Float32Array(n);
    this.height = new Float32Array(n);
    this.speed = new Float32Array(n);
    this.foam = new Float32Array(n);
    const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), ford = new Float32Array(n * 3);
    for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) {
      // The ford lies on a straight +Z span: s follows z, the offset follows x.
      const s = patch.start + j * this.dz;
      this.depth[k] = WATER_Y - corridorHeight(s, i * this.dx - patch.halfWidth);
      position.set([this.x0 + i * this.dx, WATER_Y, this.z0 + j * this.dz], k * 3);
      normal[k * 3 + 1] = 1;
      ford[k * 3] = this.depth[k];
    }
    const index = new Uint16Array((nx - 1) * (nz - 1) * 6);
    for (let j = 0, t = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const v = j * nx + i;
      index[t++] = v; index[t++] = v + nx; index[t++] = v + 1;
      index[t++] = v + 1; index[t++] = v + nx; index[t++] = v + nx + 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('ford', new THREE.BufferAttribute(ford, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.computeBoundingSphere();
    const material = new THREE.MeshStandardMaterial({
      color: 0x4d5a40, roughness: 0.07, metalness: 0, envMapIntensity: 0.85, transparent: true, depthWrite: false,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.fordTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 ford;\nvarying vec3 vFord;\nvarying vec2 vBed;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFord = ford;\nvBed = position.xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${NOISE}`)
        .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
          float fDepth = max(vFord.x, 0.);
          vec2 flow = vec2(fordTime * .34, fordTime * .05);
          vec3 n1 = fordNoise(vBed * vec2(3.1, 4.3) - flow * 3.);
          vec3 n2 = fordNoise(vBed.yx * vec2(8.3, 6.7) + vec2(4.7, fordTime * .55));
          vec3 n3 = fordNoise(vBed * 17. - flow * 11. + n2.yz * .15);
          // Foam breaks into cells and gathers where the water is churned or thin.
          float lace = smoothstep(.35, .75, n3.x * .55 + n2.x * .55);
          float churn = clamp(vFord.y, 0., 1.);
          float shore = smoothstep(.035, .008, fDepth) * smoothstep(.45, .8, n1.x) * .55;
          float fFoam = clamp(churn * (.25 + lace) * smoothstep(.05, .45, churn + lace * .4) + shore * lace, 0., 1.);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.78, .82, .78), fFoam);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .85, fFoam);')
        .replace('#include <normal_fragment_maps>', /* glsl */`
          vec3 waterN = inverseTransformDirection(normalize(vNormal), viewMatrix);
          vec2 slope = n1.yz * vec2(.030, .040) + n2.zy * .028 + n3.yz * .014;
          slope *= smoothstep(0., .09, fDepth) * .75 + .25;
          normal = normalize((viewMatrix * vec4(normalize(waterN - vec3(slope.x, 0., slope.y)), 0.)).xyz);`)
        .replace('#include <opaque_fragment>', /* glsl */`
          // Clear at the bank, tinted with depth; reflections stay opaque.
          float absorb = 1. - exp(-fDepth * 3.6);
          vec2 bend = n1.yz * .22 + n2.zy * .10;
          float web = min(1. - abs(fordNoise(vBed * 4.1 + bend + flow * 2.).x * 2. - 1.),
            1. - abs(fordNoise(vBed.yx * 5.7 - bend * 1.4 + fordTime * .3).x * 2. - 1.));
          float caustic = pow(web, 5.) * smoothstep(.0, .05, fDepth) * exp(-fDepth * 4.);
          outgoingLight += vec3(.36, .40, .30) * caustic * (1. - fFoam);
          // The map only holds sky: low reflections meet the wooded banks instead.
          vec3 bounce = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix);
          vec3 seen = min(totalSpecular, vec3(.80)) * mix(vec3(.26, .32, .20), vec3(1.), smoothstep(.10, .55, bounce.y));
          outgoingLight += seen - totalSpecular;
          float mirror = dot(seen, vec3(.33));
          diffuseColor.a = clamp(max(max(absorb * .86, fFoam * .92), mirror * 1.6 + caustic * .35), 0., 1.) * smoothstep(0., .012, fDepth);
          #include <opaque_fragment>`);
    };
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = 'cocora-ford-water';
    this.mesh.renderOrder = 1;
    this.mesh.receiveShadow = true;
  }

  animate(dt: number, wheels: readonly Readonly<TrailWheelSample>[] = []): void {
    this.time.value += dt;
    this.carry = Math.min(this.carry + dt, 4 * STEP);
    let moved = false;
    while (this.carry >= STEP) {
      this.carry -= STEP;
      for (let i = 0; i < wheels.length; i++) this.disturb(i, wheels[i]);
      if (!this.calm) this.ripple();
      moved = true;
    }
    if (moved && !this.calm) this.upload();
  }

  /** A rolling or spinning wheel piles water ahead of it and leaves a churned hollow behind. */
  private disturb(i: number, w: Readonly<TrailWheelSample>): void {
    if (w.immersion <= 0 || w.kind !== 'shallowWater') {
      this.lastX[i] = NaN;
      return;
    }
    const mx = w.x - this.lastX[i], mz = w.z - this.lastZ[i];
    this.lastX[i] = w.x;
    this.lastZ[i] = w.z;
    const dist = Math.hypot(mx, mz);
    if (!(dist < 1)) return; // first contact or teleport
    const v = Math.min(5, dist / STEP);
    const work = v + Math.min(4, w.slipSpeed) * 0.5;
    if (work < 0.05) return;
    this.calm = false;
    const ux = dist > 0 ? mx / dist : 0, uz = dist > 0 ? mz / dist : 0;
    const ci = Math.round((w.x - this.x0) / this.dx), cj = Math.round((w.z - this.z0) / this.dz);
    const ri = Math.ceil(WHEEL_REACH / this.dx), rj = Math.ceil(WHEEL_REACH / this.dz);
    for (let j = Math.max(1, cj - rj); j <= Math.min(this.nz - 2, cj + rj); j++) {
      for (let k = Math.max(1, ci - ri); k <= Math.min(this.nx - 2, ci + ri); k++) {
        const ox = this.x0 + k * this.dx - w.x, oz = this.z0 + j * this.dz - w.z;
        const r = Math.hypot(ox, oz) / WHEEL_REACH;
        if (r >= 1) continue;
        const fall = (1 - r * r) * (1 - r * r);
        const ahead = (ox * ux + oz * uz) / WHEEL_REACH;
        const c = j * this.nx + k;
        this.speed[c] += (ahead * 2.6 * v - 0.25 * work) * fall * STEP * 5;
        this.foam[c] = Math.min(1, this.foam[c] + work * fall * STEP * 1.5);
      }
    }
  }

  private ripple(): void {
    const { nx, nz, height, speed, depth, foam } = this;
    const kx = (WAVE_SPEED / this.dx) ** 2 * STEP, kz = (WAVE_SPEED / this.dz) ** 2 * STEP;
    let energy = 0, level = 0, wet = 0;
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const c = j * nx + i;
      if (depth[c] <= 0) continue;
      const h = height[c];
      level += h;
      wet++;
      // A dry neighbour mirrors the cell: the wave reflects at the bank.
      const l = depth[c - 1] > 0 ? height[c - 1] : h, r = depth[c + 1] > 0 ? height[c + 1] : h;
      const u = depth[c - nx] > 0 ? height[c - nx] : h, d = depth[c + nx] > 0 ? height[c + nx] : h;
      speed[c] = (speed[c] + (l + r - 2 * h) * kx + (u + d - 2 * h) * kz) * 0.982;
    }
    // Water is only pushed around: the ford keeps its volume.
    level /= wet;
    for (let c = 0; c < height.length; c++) {
      const limit = Math.min(0.07, Math.max(0, depth[c]) * 0.7);
      const h = (height[c] - level + speed[c] * STEP) * 0.998;
      height[c] = h > limit ? limit : h < -limit ? -limit : h;
      foam[c] *= 0.982;
      energy = Math.max(energy, Math.abs(height[c]), foam[c] * 0.02);
    }
    if (energy < 2e-4) {
      height.fill(0);
      speed.fill(0);
      foam.fill(0);
      this.calm = true;
      this.upload();
    }
  }

  private upload(): void {
    const { nx, nz, height, foam, depth } = this;
    const { position, normal, ford } = this.mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const p = position.array, n = normal.array, f = ford.array;
    for (let j = 0, c = 0; j < nz; j++) for (let i = 0; i < nx; i++, c++) {
      const h = height[c];
      p[c * 3 + 1] = WATER_Y + h;
      const sx = i > 0 && i < nx - 1 ? (height[c + 1] - height[c - 1]) / (2 * this.dx) : 0;
      const sz = j > 0 && j < nz - 1 ? (height[c + nx] - height[c - nx]) / (2 * this.dz) : 0;
      const inv = 1 / Math.sqrt(sx * sx + sz * sz + 1);
      n[c * 3] = -sx * inv;
      n[c * 3 + 1] = inv;
      n[c * 3 + 2] = -sz * inv;
      f[c * 3] = depth[c] + h;
      f[c * 3 + 1] = foam[c];
    }
    position.needsUpdate = normal.needsUpdate = ford.needsUpdate = true;
  }

  get phase(): number {
    return this.time.value;
  }

  /** The stream either side of the ford: still level, same water. Dressing only. */
  buildStream(): THREE.Mesh {
    const pos: number[] = [], nor: number[] = [], ford: number[] = [], index: number[] = [];
    const across = 16, gate = [16.8 - 2.1, 16.8 + 2.1];
    for (const [from, to] of [[STREAM_X[0], gate[0]], [gate[1], STREAM_X[1]]]) {
      const n = Math.ceil((to - from) / 0.6), o = pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const x = from + (to - from) * i / n, m = streamZ(x + 0.5) - streamZ(x - 0.5), L = Math.hypot(1, m);
        // Square to the ford at the crossing, square to the current elsewhere.
        const k = Math.min(1, Math.min(Math.abs(x - gate[0]), Math.abs(x - gate[1])) / 5), y = streamLevel(x);
        for (let j = 0; j <= across; j++) {
          const w = (j / across * 2 - 1) * 4.6, px = x - (m / L) * w * k, pz = streamZ(x) + w * (1 - k + k / L);
          pos.push(px, y, pz); nor.push(0, 1, 0); ford.push((y - hillsHeight(px, pz)) * Math.min(1, (x - STREAM_X[0]) / 6, (STREAM_X[1] - x) / 6), Math.min(0.55, Math.max(0, -x - 12) * 0.05), 0);
        }
        if (i < n) for (let j = 0; j < across; j++) { const v = o + i * (across + 1) + j, b = v + across + 1; index.push(v, v + 1, b, v + 1, b + 1, b); }
      }
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
      .setAttribute('ford', new THREE.Float32BufferAttribute(ford, 3)).setIndex(index);
    const mesh = new THREE.Mesh(g, this.mesh.material);
    mesh.name = 'cocora-stream';
    mesh.renderOrder = 1;
    return mesh;
  }
}
