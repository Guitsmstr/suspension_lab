import * as THREE from 'three';
import type { TrailWheelSample } from '../../vehicle/vehicle';
import { AIR, AIR_GLSL, WIND } from './air';
import type { Projection } from './route';
import { SHADE_GLSL, trialShade, type ShadeWindow } from './shade';
import { soilAt, type Soil } from './soil';
import { DRY, dripRate, dustEnergy, dustPastTyre, dustRate, dustiness, loadGain, mudRate, rinse, shed, splash, splashRate, stoneRate } from './tyreRules';

const MUD = 1, WATER = 2, DUST = 3, STONE = 4;
const SEED = 0x8f347ac1;
/** Time dust takes to give up its own speed to the wind [s], and that wind near the ground [m/s]. */
const DRAG = 0.38, BREEZE = 1.5;
const TYRE = 0.34;
/** A longer step between two samples is a teleport [m]. */
const JUMP = 1.2;

const vertex = /* glsl */`
attribute vec4 spray, drift; attribute vec3 tint;
varying vec4 vSpray, vAir; varying vec3 vLight, vTint; varying vec2 vUv; varying float vAbove;
${AIR_GLSL}
${SHADE_GLSL}
void main() {
  vec3 c = instanceMatrix[3].xyz, eye = normalize(c - cameraPosition);
  vec4 v = viewMatrix * vec4(c, 1.);
  vec2 q = position.xy;
  if (spray.x == 3.) q.y *= .82;
  else {
    // Drops and clods stretch along their flight on screen.
    vec2 d = (viewMatrix * vec4(drift.xyz, 0.)).xy; float l = length(d); d = l > .01 ? d / l : vec2(0., 1.);
    q = d * q.y * (1. + min(l * (spray.x == 2. ? .20 : .06), 1.4)) + vec2(d.y, -d.x) * q.x;
  }
  v.xy += q * spray.w;
  vec3 w = cameraPosition + v.xyz * mat3(viewMatrix), shade = shadeAt(c.xz);
  vUv = position.xy * 2.; vSpray = spray; vTint = tint;
  vAbove = (w.y - drift.w) / spray.w;
  // Fine dust and drops glow against the sun.
  float glow = pow(max(dot(eye, airSun), 0.), 3.);
  vLight = (airSky * mix(.6, 1., shade.y) + vec3(5., 4.6, 4.) * cloudLight(c) * shade.x * shade.z * (.42 + .8 * glow)) * .3183;
  vAir = airAt(c);
  gl_Position = projectionMatrix * v;
}`;
const fragment = /* glsl */`
uniform sampler2D airNoise;
varying vec4 vSpray, vAir; varying vec3 vLight, vTint; varying vec2 vUv; varying float vAbove;
void main() {
  float r = length(vUv), alpha; vec3 color = vTint;
  if (vSpray.x == 3.) {
    // Noise eats into a soft body, so no two puffs share an outline.
    vec2 s = vec2(vSpray.z * 7.31, vSpray.z * 3.17);
    float n = texture2D(airNoise, vUv * .085 + s).r * .62 + texture2D(airNoise, vUv * .19 - s).b * .38;
    float body = 1. - r * r;
    alpha = smoothstep(0., 1., body * 1.25 + (n - .5) * 3. - .30) * smoothstep(0., .6, body) * smoothstep(-.04, .38, vAbove);
    color *= .70 + .42 * smoothstep(-.8, .8, vUv.y + (n - .5) * 2.4);
  } else if (vSpray.x == 2.) {
    // One in four is a soft veil of mist; the rest are sheets of water that tear into drops as they fly.
    if (vSpray.z < .25) alpha = pow(max(0., 1. - r), 1.6) * .42;
    else {
      vec2 s = vec2(vSpray.z * 5.3, vSpray.z * 2.9);
      float n = texture2D(airNoise, vUv * vec2(.24, .13) + s).b * .5 + texture2D(airNoise, vUv * vec2(.62, .36) - s).a * .5;
      float sheet = n - .40 - .30 * r - .24 * (1. - vSpray.y);
      alpha = smoothstep(0., .16, sheet) * .85; color *= .78 + 1.3 * max(sheet, 0.);
    }
    color *= .8 + .35 * vUv.y;
  } else {
    float a = atan(vUv.y, vUv.x), seed = vSpray.z * 40.;
    alpha = 1. - smoothstep(.72, .92, r * (1.1 + .16 * cos(3. * a + seed) + .10 * cos(5. * a - seed * 1.7)));
    color *= .72 + .5 * vUv.y;
  }
  alpha *= vSpray.y;
  if (alpha < .004) discard;
  gl_FragColor = vec4(color * vLight, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vAir.rgb, vAir.a);
}`;

/** Prints multiply what is under them, so they keep its light, shadow and haze. */
function printMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true,
    blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
    uniforms: { now: { value: 0 }, airNoise: AIR.airNoise },
    vertexShader: /* glsl */`attribute vec4 mark; uniform float now; varying vec3 vMark; varying float vWet; varying vec2 vGround;
      void main() {
        vWet = step(mark.z, 0.);
        vMark = vec3(mark.xy, abs(mark.z) * mix(1., exp(-max(now - mark.w, 0.) / 16.), vWet)); vGround = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */`uniform sampler2D airNoise; varying vec3 vMark; varying float vWet; varying vec2 vGround;
      void main() {
        // Two staggered rows of lugs; they blur into a plain band with distance.
        float pitch = vMark.y / .11 + step(0., vMark.x) * .5, wide = fwidth(vMark.y) / .11;
        float lug = mix(smoothstep(.15, .5, abs(fract(pitch) - .5) * 2.), .62, smoothstep(.25, .7, wide));
        float n = texture2D(airNoise, vGround * .31).b;
        // Water soaks in patches and dries from the edges.
        float a = vMark.z * (1. - smoothstep(.55, 1., abs(vMark.x) + (n - .5) * .7)) * mix(.55 + .45 * lug, .62 + .76 * n * mix(.8, 1., lug), vWet);
        gl_FragColor = vec4(mix(vec3(1.), mix(vec3(.66, .52, .45), vec3(.60, .54, .51), vWet), clamp(a, 0., 1.)), 1.);
      }`,
  });
}

/**
 * Dust, mud, stones, spray and prints of the four tyres, in fixed storage.
 * Visual only: wheel samples are borrowed, never retained or written. What a
 * tyre raises follows `tyreRules`; the soil is the one the ground shows.
 */
export class WheelEffects {
  readonly group = new THREE.Group();
  readonly particleCap: number;
  readonly markCap: number;
  readonly spacing: number;
  readonly particles: THREE.InstancedMesh;
  readonly marks: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly position: Float32Array;
  private readonly velocity: Float32Array;
  private readonly expires: Float64Array;
  private readonly lifetime: Float32Array;
  private readonly kind: Uint8Array;
  /** Per particle: strength, ground height at birth, at the end, and time of landing. */
  private readonly trait: Float32Array;
  private readonly soilTint: Float32Array;
  private readonly spray: THREE.InstancedBufferAttribute;
  private readonly drift: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly strip: THREE.BufferAttribute;
  private readonly mark: THREE.BufferAttribute;
  private readonly stamp = new THREE.Matrix4();
  private readonly soil: Soil = { clay: 0, stones: 0, pebbles: 0, rock: 0, bark: 0, wet: 0, edge: 0 };
  /** Stands for the middle of a wheel track when the ground cannot be projected. */
  private readonly at: Projection = { s: 0, o: 1.5, distanceSq: 0, halfWidth: 2.1, span: -1 };
  private readonly credit = new Float64Array(4);
  private readonly digging = new Float64Array(4);
  private readonly lastX = new Float64Array(4).fill(NaN);
  private readonly lastZ = new Float64Array(4);
  private readonly trackX = new Float64Array(4);
  private readonly trackZ = new Float64Array(4);
  private readonly trackLength = new Float64Array(4);
  private readonly tracking = new Uint8Array(4);
  private readonly lastKind = new Uint8Array(4);
  /** Water and mud each tyre carries, and how long it has hung since it last touched the ground [s]. */
  private readonly wet = new Float64Array(4);
  private readonly muddy = new Float64Array(4);
  private readonly airborne = new Float64Array(4).fill(-Infinity);
  private seed = SEED;
  private cursor = 0;
  private nextMark = 0;
  private marksWritten = 0;
  private time = 0;
  /** Age reference of the prints: unlike `time`, it survives a respawn. */
  private clock = 0;
  private renderedAt = 0;
  private peak = 0;
  private readonly emitted = new Uint32Array(4);

  constructor(
    private readonly reduced: boolean,
    private readonly ground: {
      heightAt(x: number, z: number): number;
      project?(x: number, z: number, out: Projection): void;
      /** Soil under a tyre, where it is not the trial's. */
      soilAt?(x: number, z: number, out: Soil): void;
    },
    /** Mud on the car; its materials keep this object, so the owner may share it. */
    readonly dirt = { value: 0 },
    shade: ShadeWindow = trialShade(),
  ) {
    this.group.name = 'cocora-wheel-effects';
    this.particleCap = reduced ? 96 : 256;
    this.markCap = reduced ? 192 : 512;
    this.spacing = reduced ? 0.40 : 0.25;
    this.position = new Float32Array(this.particleCap * 3);
    this.velocity = new Float32Array(this.particleCap * 3);
    this.expires = new Float64Array(this.particleCap);
    this.lifetime = new Float32Array(this.particleCap);
    this.kind = new Uint8Array(this.particleCap);
    this.trait = new Float32Array(this.particleCap * 4);
    this.soilTint = new Float32Array(this.particleCap * 3);
    const perParticle = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(this.particleCap * size), size).setUsage(THREE.DynamicDrawUsage);
    this.spray = perParticle(4);
    this.drift = perParticle(4);
    this.tint = perParticle(3);
    const billboards = new THREE.PlaneGeometry(1, 1);
    billboards.setAttribute('spray', this.spray);
    billboards.setAttribute('drift', this.drift);
    billboards.setAttribute('tint', this.tint);
    this.particles = new THREE.InstancedMesh(billboards, new THREE.ShaderMaterial({
      uniforms: { ...AIR, ...shade }, vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
    }), this.particleCap);
    this.particles.name = 'cocora-spray';
    this.particles.count = 0;
    this.particles.frustumCulled = false;
    this.particles.renderOrder = 3;
    this.particles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const strips = new THREE.BufferGeometry();
    this.strip = new THREE.BufferAttribute(new Float32Array(this.markCap * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.mark = new THREE.BufferAttribute(new Float32Array(this.markCap * 16), 4).setUsage(THREE.DynamicDrawUsage);
    strips.setAttribute('position', this.strip);
    strips.setAttribute('mark', this.mark);
    const indices = new Uint16Array(this.markCap * 6);
    for (let i = 0; i < this.markCap; i++) {
      const t = 6 * i, v = 4 * i;
      indices[t] = v; indices[t + 1] = v + 1; indices[t + 2] = v + 2;
      indices[t + 3] = v + 1; indices[t + 4] = v + 3; indices[t + 5] = v + 2;
    }
    strips.setIndex(new THREE.BufferAttribute(indices, 1));
    strips.setDrawRange(0, 0);
    this.marks = new THREE.Mesh(strips, printMaterial());
    this.marks.name = 'cocora-tyre-prints';
    this.marks.frustumCulled = false;
    this.marks.visible = false;
    this.group.add(this.marks, this.particles);
  }

  // Respawn keeps previously laid tracks; a new car or world visit clears them.
  clear(visit: boolean): void {
    this.expires.fill(0);
    this.particles.count = 0;
    this.cursor = 0;
    this.time = this.renderedAt = 0;
    this.seed = SEED;
    this.dirt.value = 0;
    this.credit.fill(0);
    this.digging.fill(0);
    this.tracking.fill(0);
    this.lastKind.fill(0);
    this.lastX.fill(NaN);
    this.wet.fill(0);
    this.muddy.fill(0);
    this.airborne.fill(-Infinity);
    this.peak = 0;
    this.emitted.fill(0);
    if (visit) {
      this.clock = 0;
      this.nextMark = this.marksWritten = 0;
      this.marks.visible = false;
      this.marks.geometry.setDrawRange(0, 0);
    }
  }

  /** `headingX/Z` is where the car points; `corners` tells a spinning wheel (kappa > 0) from a dragging one. */
  step(dt: number, wheels: readonly Readonly<TrailWheelSample>[], headingX: number, headingZ: number, corners?: readonly { readonly kappa: number }[]): void {
    this.time += dt;
    this.clock += dt;
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      const dx = w.x - this.lastX[i], dz = w.z - this.lastZ[i];
      let moved = Math.sqrt(dx * dx + dz * dz);
      this.lastX[i] = w.x;
      this.lastZ[i] = w.z;
      if (!(moved < JUMP)) {
        moved = 0;
        this.wet[i] = this.muddy[i] = this.tracking[i] = 0;
        this.airborne[i] = -Infinity;
      }
      // Way of travel on the ground: also right in tight turns and in reverse.
      const tx = moved > 1e-5 ? dx / moved : headingX, tz = moved > 1e-5 ? dz / moved : headingZ;
      const scrape = corners !== undefined && corners[i].kappa < 0 ? 1 : -1;
      const sx = headingX * scrape, sz = headingZ * scrape;

      let kind = 0;
      if (w.kind === 'shallowWater' && w.immersion > 0) kind = WATER;
      else if (w.normalLoad > 0) kind = w.kind === 'mud' ? MUD : w.kind === null ? 0 : DUST;
      if (this.lastKind[i] !== kind) {
        this.credit[i] = this.digging[i] = 0;
        this.lastKind[i] = kind;
      }
      if (kind === 0) {
        if (w.kind !== null) this.airborne[i] += dt;
        this.tracking[i] = 0;
        continue;
      }

      if (kind === WATER) {
        this.wet[i] = 1;
        this.muddy[i] = shed(this.muddy[i], moved, 0.6, dt);
        this.dirt.value *= 1 - rinse(w.speed, w.immersion) * dt;
        const power = splash(w.speed, w.slipSpeed, w.immersion);
        this.credit[i] += splashRate(power) * dt;
        while (this.credit[i] >= 1) {
          this.credit[i]--;
          this.emit(WATER, w, power, tx, tz, sx, sz);
        }
        this.tracking[i] = 0;
      } else if (kind === MUD) {
        this.muddy[i] = Math.min(1, this.muddy[i] + moved);
        this.credit[i] += mudRate(w.speed, w.slipSpeed, w.normalLoad) * dt;
        while (this.credit[i] >= 1) {
          this.credit[i]--;
          this.emit(MUD, w, 1, tx, tz, sx, sz);
        }
        this.dirt.value = Math.min(1, this.dirt.value + Math.min(0.8, (8 * w.speed + 4 * w.slipSpeed) * 0.009) * dt);
        if (w.speed > 0.04) this.layTracks(i, w.x, w.z, 1);
        else this.tracking[i] = 0;
      } else this.rollOnDryGround(i, w, moved, dt, tx, tz, sx, sz);
      this.airborne[i] = 0;
    }
  }

  private rollOnDryGround(i: number, w: Readonly<TrailWheelSample>, moved: number, dt: number, tx: number, tz: number, sx: number, sz: number): void {
    const { soil, at } = this;
    if (this.ground.soilAt) this.ground.soilAt(w.x, w.z, soil);
    else {
      this.ground.project?.(w.x, w.z, at);
      soilAt(w.x, w.z, w.kind, w.depth, at, soil);
    }
    // Puddles in the ditch wet the tyre too.
    this.wet[i] = Math.max(shed(this.wet[i], moved, DRY.water, dt), (soil.wet - 0.5) * 1.5);
    this.muddy[i] = shed(this.muddy[i], moved, DRY.mud, dt);
    const wet = this.wet[i], muddy = this.muddy[i];

    const dry = dustiness(soil) * dustPastTyre(wet, muddy);
    const energy = dustEnergy(w.speed, w.slipSpeed, w.normalLoad) * dry;
    this.credit[i] += (dustRate(energy) * (this.reduced ? 0.45 : 1) + dripRate(wet, w.speed)) * dt;
    while (this.credit[i] >= 1) {
      this.credit[i]--;
      if (wet > 0.35) this.emit(WATER, w, 0, tx, tz, sx, sz);
      else this.emit(DUST, w, energy, tx, tz, sx, sz);
    }
    this.digging[i] += stoneRate(w.slipSpeed, w.normalLoad, soil) * dt;
    while (this.digging[i] >= 1) {
      this.digging[i]--;
      this.emit(STONE, w, 1, tx, tz, sx, sz);
    }
    // A wheel that hung over a rut lands with a small puff.
    if (this.airborne[i] > 0.15 && dry > 0.1 && w.normalLoad > 300) {
      for (let k = 0; k < 3; k++) this.emit(DUST, w, 0.35 * dry * Math.max(0.4, loadGain(w.normalLoad)), tx, tz, sx, sz);
    }
    // Ground that is already damp shows no wet print.
    const print = muddy > wet ? muddy : -wet * (1 - Math.min(1, soil.wet));
    if (Math.abs(print) > 0.04 && w.speed > 0.04) this.layTracks(i, w.x, w.z, print);
    else this.tracking[i] = 0;
  }

  private random(): number {
    let n = this.seed;
    n ^= n << 13;
    n ^= n >>> 17;
    n ^= n << 5;
    this.seed = n;
    return (n >>> 0) / 4294967296;
  }

  /** `t` is the way of travel, `s` the way the tread scrapes the ground. */
  private emit(kind: number, w: Readonly<TrailWheelSample>, power: number, tx: number, tz: number, sx: number, sz: number): void {
    const slot = this.cursor;
    this.cursor = (slot + 1) % this.particleCap;
    this.kind[slot] = kind;
    this.emitted[kind - 1]++;
    const { position, velocity, trait, soilTint, soil } = this;
    const p = 3 * slot, q = 4 * slot;
    const spread = this.random() - 0.5, chance = this.random(), throwing = this.random();
    let life: number, along: number, dig: number, side: number, up: number, lift = 0.05, red: number, green: number, blue: number;
    if (kind === DUST) {
      life = 1.0 + 0.8 * power + 0.6 * chance;
      // The tyre and the wake of the car drag the fines along before the wind takes them.
      along = 0.22 * w.speed * throwing;
      dig = Math.min(3, w.slipSpeed * 0.30) * (0.4 + throwing);
      side = spread * (1.0 + 1.6 * power);
      up = (0.10 + 0.50 * power) * (0.5 + chance);
      const stony = soil.stones / Math.max(0.01, soil.clay + soil.stones);
      red = 0.39 - 0.03 * stony; green = 0.235 + 0.055 * stony; blue = 0.14 + 0.075 * stony;
    } else if (kind === WATER) {
      life = 0.62 + 0.36 * chance;
      side = spread * (0.5 + 5.5 * power);
      along = w.speed * (power > 0 ? 0.35 : 0.75) * throwing;
      dig = Math.min(4, w.slipSpeed * 0.45) * throwing;
      up = power > 0 ? 0.5 + 2.7 * power * (0.35 + chance) : 0.15 * w.speed * chance;
      lift = power > 0 ? w.depth + 0.03 : 0.05 + 0.4 * chance;
      red = 0.80; green = 0.84; blue = 0.85;
    } else {
      life = 0.55 + 0.40 * chance;
      const slip = Math.min(9, w.slipSpeed);
      dig = slip * (0.25 + 0.55 * throwing);
      // Off the tread at the back of the tyre, which still carries the car's speed.
      along = w.speed * 0.5 * throwing;
      side = spread * (0.6 + 0.25 * slip);
      up = 0.35 + (0.10 + 0.30 * chance) * Math.min(7, slip + 0.5 * w.speed);
      lift = 0.04 + 0.14 * chance;
      const stone = kind === STONE && soil.stones + soil.pebbles > 0.7 * chance;
      red = stone ? 0.27 : kind === MUD ? 0.17 : 0.24; green = stone ? 0.23 : kind === MUD ? 0.075 : 0.13; blue = stone ? 0.19 : kind === MUD ? 0.035 : 0.075;
    }
    this.lifetime[slot] = life;
    this.expires[slot] = this.time + life;
    // Everything leaves from the trailing edge of the contact patch.
    const back = (kind === WATER && power > 0 ? 0.15 : 0.6 + 0.4 * chance) * TYRE * (kind === DUST ? 0.6 : 1);
    const x = w.x - tx * back + tz * spread * 0.22, z = w.z - tz * back - tx * spread * 0.22;
    const vx = tx * along + sx * dig + tz * side, vz = tz * along + sz * dig - tx * side;
    const floor = kind === WATER && power > 0 ? w.y + w.depth : this.ground.heightAt(x, z);
    position[p] = x; position[p + 1] = floor + lift; position[p + 2] = z;
    velocity[p] = vx; velocity[p + 1] = up; velocity[p + 2] = vz;
    trait[q] = power;
    trait[q + 1] = trait[q + 2] = floor;
    trait[q + 3] = life;
    if (kind === DUST) {
      const reach = DRAG, blown = BREEZE * (life - DRAG);
      trait[q + 2] = this.ground.heightAt(x + vx * reach + WIND[0] * blown, z + vz * reach + WIND[1] * blown);
    } else {
      const fall = (up + Math.sqrt(up * up + 19.6 * lift)) / 9.8;
      if (kind !== WATER) trait[q + 1] = trait[q + 2] = this.ground.heightAt(x + vx * fall, z + vz * fall);
      trait[q + 3] = fall;
    }
    soilTint[p] = red; soilTint[p + 1] = green; soilTint[p + 2] = blue;
  }

  /** `print` is how much the tyre leaves behind: mud above zero, water below. */
  private layTracks(wheel: number, x: number, z: number, print: number): void {
    let startX = this.trackX[wheel], startZ = this.trackZ[wheel];
    const dx = x - startX, dz = z - startZ;
    const length = Math.sqrt(dx * dx + dz * dz);
    // Re-anchor discontinuities rather than drawing a strip across a teleport.
    if (!this.tracking[wheel] || length > JUMP) {
      this.trackX[wheel] = x;
      this.trackZ[wheel] = z;
      this.tracking[wheel] = 1;
      return;
    }
    if (length < this.spacing) return;
    const ux = dx / length, uz = dz / length;
    const nx = -uz * 0.095, nz = ux * 0.095;
    for (let dist = this.spacing; dist <= length; dist += this.spacing) {
      const endX = startX + ux * this.spacing, endZ = startZ + uz * this.spacing;
      const v = this.nextMark * 4, from = this.trackLength[wheel], to = from + this.spacing;
      this.vertexAt(v, startX + nx, startZ + nz, 1, from, print);
      this.vertexAt(v + 1, startX - nx, startZ - nz, -1, from, print);
      this.vertexAt(v + 2, endX + nx, endZ + nz, 1, to, print);
      this.vertexAt(v + 3, endX - nx, endZ - nz, -1, to, print);
      this.nextMark = (this.nextMark + 1) % this.markCap;
      this.marksWritten++;
      this.trackLength[wheel] = to % 110;
      startX = endX;
      startZ = endZ;
    }
    this.trackX[wheel] = startX;
    this.trackZ[wheel] = startZ;
    this.marks.geometry.setDrawRange(0, Math.min(this.markCap, this.marksWritten) * 6);
    this.marks.visible = true;
    this.strip.needsUpdate = this.mark.needsUpdate = true;
  }

  private vertexAt(i: number, x: number, z: number, side: number, along: number, print: number): void {
    this.strip.setXYZ(i, x, this.ground.heightAt(x, z) + 0.023, z);
    this.mark.setXYZW(i, side, along, print, this.clock);
  }

  render(): void {
    this.marks.material.uniforms.now.value = this.clock;
    if (this.time === this.renderedAt) return;
    this.renderedAt = this.time;
    const { position, velocity, trait, soilTint } = this;
    let live = 0;
    for (let i = 0; i < this.particleCap; i++) {
      const left = this.expires[i] - this.time;
      if (left <= 0) continue;
      const kind = this.kind[i], p = i * 3, q = i * 4;
      const life = this.lifetime[i], age = Math.max(0, life - left), u = age / life;
      const power = trait[q], variant = ((i * 37) % 64) / 64;
      let floor = trait[q + 1], reach: number, blown = 0, size: number, opacity: number, y: number, vy = 0;
      if (kind === DUST) {
        // Dust loses its own speed to the air and then drifts with it, hugging the ground.
        reach = DRAG * (1 - Math.exp(-age / DRAG));
        blown = BREEZE * (age - reach);
        floor += (trait[q + 2] - floor) * u;
        size = (0.30 + 0.25 * power) + (0.75 + 1.15 * power) * Math.sqrt(age) * (0.8 + 0.4 * variant);
        opacity = (0.08 + 0.76 * Math.sqrt(power) * (1 - 0.25 * power)) * Math.min(1, age * 9) * (1 - u) * (1 - u);
        y = floor + size * 0.24 + velocity[p + 1] * (1 - Math.exp(-age * 2.2));
      } else {
        // Drops and clods fly free until they land, and lie there while they fade.
        const flight = reach = Math.min(age, trait[q + 3]);
        const veil = kind === WATER && variant < 0.25;
        size = veil ? 0.20 + (0.5 + 1.3 * power) * age : kind === WATER ? (power > 0 ? 0.24 + 0.36 * power + (0.4 + 0.9 * power) * age : 0.10) : 0.022 + 0.036 * variant;
        opacity = Math.min(1, left * 5) * (kind === WATER ? (veil ? 0.35 + 0.65 * power : 0.75 + 0.25 * power) : 1);
        vy = flight < age ? 0 : velocity[p + 1] - 9.8 * flight;
        y = Math.max(floor + size * 0.2, position[p + 1] + velocity[p + 1] * flight - 4.9 * flight * flight);
        if (kind === WATER && flight < age) opacity *= Math.max(0, 1 - (age - flight) * 8);
      }
      this.stamp.makeTranslation(position[p] + velocity[p] * reach + WIND[0] * blown, y, position[p + 2] + velocity[p + 2] * reach + WIND[1] * blown);
      this.particles.setMatrixAt(live, this.stamp);
      this.spray.setXYZW(live, kind, opacity, variant, size);
      this.drift.setXYZW(live, velocity[p], vy, velocity[p + 2], floor);
      this.tint.setXYZ(live, soilTint[p], soilTint[p + 1], soilTint[p + 2]);
      live++;
    }
    this.particles.count = live;
    if (live > this.peak) this.peak = live;
    if (live > 0) {
      this.particles.instanceMatrix.needsUpdate = true;
      this.spray.needsUpdate = this.drift.needsUpdate = this.tint.needsUpdate = true;
    }
  }

  snapshot() {
    return {
      live: this.particles.count, peak: this.peak, marks: this.marks.geometry.drawRange.count / 6,
      particleCap: this.particleCap, markCap: this.markCap, dirt: this.dirt.value,
      mud: this.emitted[0], water: this.emitted[1], dust: this.emitted[2], stones: this.emitted[3],
      particleMesh: this.particles.id, markMesh: this.marks.id,
    };
  }
}
