import * as THREE from 'three';
import type { TrailWheelSample } from '../../vehicle/vehicle';

const MUD = 1, WATER = 2, DUST = 3;
const SEED = 0x8f347ac1;
const vertex = /* glsl */`
#include <fog_pars_vertex>
attribute vec4 spray;
varying vec4 vSpray;
varying vec2 vUv;
void main() {
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
  mvPosition.xy += position.xy * spray.w;
  gl_Position = projectionMatrix * mvPosition;
  vUv = position.xy * 2.;
  vSpray = spray;
  #include <fog_vertex>
}`;
const fragment = /* glsl */`
#include <fog_pars_fragment>
varying vec4 vSpray;
varying vec2 vUv;
void main() {
  float r = length(vUv * vec2(1., vSpray.x == 2. ? .68 : 1.));
  vec3 color = vSpray.x == 1. ? vec3(.22,.088,.039) : vSpray.x == 2.
    ? mix(vec3(.43,.67,.63), vec3(.93,.98,.91), smoothstep(-.5,.65,vUv.y)) : vec3(.55,.38,.22);
  float edge = vSpray.x == 1. ? .55 : vSpray.x == 2. ? .05 : .12;
  float alpha = (1.-smoothstep(edge,1.,r)) * vSpray.y;
  if (vSpray.x == 2.) {
    // One in four is a soft veil of mist; the rest are clusters of round drops.
    if (vSpray.z < .25) alpha = pow(max(0., 1. - length(vUv)), 1.6) * vSpray.y * .22;
    else {
      float drops = 0.;
      for (int i = 0; i < 6; i++) {
        vec2 c = fract(sin(vec2(float(i) + vSpray.z * 61., float(i) * 1.7 + vSpray.z * 23.) * 12.9898) * 43758.5453) * 1.5 - .75;
        float size = .07 + .11 * fract(c.x * 7.3);
        drops = max(drops, 1. - smoothstep(size * .45, size, length((vUv - c) * vec2(1., .62))));
      }
      alpha = drops * vSpray.y * .8;
    }
    color = mix(vec3(.50,.58,.55), vec3(.93,.96,.94), .5 + .5 * vUv.y);
  }
  gl_FragColor = vec4(color, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** Visual-only fixed storage. Wheel samples are borrowed, never retained or written. */
export class WheelEffects {
  readonly group = new THREE.Group();
  readonly particleCap: number;
  readonly markCap: number;
  readonly spacing: number;
  readonly particles: THREE.InstancedMesh;
  readonly marks: THREE.Mesh;
  private readonly position: Float32Array;
  private readonly velocity: Float32Array;
  private readonly expires: Float64Array;
  private readonly lifetime: Float32Array;
  private readonly kind: Uint8Array;
  private readonly spray: THREE.InstancedBufferAttribute;
  private readonly strip: THREE.BufferAttribute;
  private readonly stamp = new THREE.Matrix4();
  private readonly credit = new Float64Array(4);
  private readonly trackX = new Float64Array(4);
  private readonly trackZ = new Float64Array(4);
  private readonly tracking = new Uint8Array(4);
  private readonly lastKind = new Uint8Array(4);
  private seed = SEED;
  private cursor = 0;
  private nextMark = 0;
  private marksWritten = 0;
  private time = 0;
  private renderedAt = 0;
  private peak = 0;
  private readonly emitted = new Uint32Array(3);

  constructor(
    reduced: boolean,
    private readonly ground: { heightAt(x: number, z: number): number },
    /** Mud on the car; its materials keep this object, so the owner may share it. */
    readonly dirt = { value: 0 },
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
    this.spray = new THREE.InstancedBufferAttribute(new Float32Array(this.particleCap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const billboards = new THREE.PlaneGeometry(1, 1);
    billboards.setAttribute('spray', this.spray);
    this.particles = new THREE.InstancedMesh(billboards, new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog), vertexShader: vertex, fragmentShader: fragment,
      fog: true, transparent: true, depthWrite: false,
    }), this.particleCap);
    this.particles.name = 'cocora-spray';
    this.particles.count = 0;
    this.particles.frustumCulled = false;
    this.particles.renderOrder = 2;
    this.particles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const strips = new THREE.BufferGeometry();
    this.strip = new THREE.BufferAttribute(new Float32Array(this.markCap * 12), 3).setUsage(THREE.DynamicDrawUsage);
    strips.setAttribute('position', this.strip);
    const indices = new Uint16Array(this.markCap * 6);
    for (let i = 0; i < this.markCap; i++) {
      const t = 6 * i, v = 4 * i;
      indices[t] = v; indices[t + 1] = v + 1; indices[t + 2] = v + 2;
      indices[t + 3] = v + 1; indices[t + 4] = v + 3; indices[t + 5] = v + 2;
    }
    strips.setIndex(new THREE.BufferAttribute(indices, 1));
    strips.setDrawRange(0, 0);
    this.marks = new THREE.Mesh(strips, new THREE.MeshBasicMaterial({
      color: 0x482318, transparent: true, opacity: 0.63, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    }));
    this.marks.name = 'cocora-mud-tracks';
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
    this.tracking.fill(0);
    this.lastKind.fill(0);
    this.peak = 0;
    this.emitted.fill(0);
    if (visit) {
      this.nextMark = this.marksWritten = 0;
      this.marks.visible = false;
      this.marks.geometry.setDrawRange(0, 0);
    }
  }

  step(dt: number, wheels: readonly Readonly<TrailWheelSample>[], forwardX: number, forwardZ: number): void {
    this.time += dt;
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      let kind = 0;
      if (w.kind === 'shallowWater' && w.immersion > 0) kind = WATER;
      else if (w.normalLoad > 0) {
        if (w.kind === 'mud') kind = MUD;
        else if (w.kind === 'rock' || w.kind === 'gravel') kind = DUST;
      }
      if (this.lastKind[i] !== kind) {
        this.credit[i] = 0;
        this.lastKind[i] = kind;
      }
      if (kind !== 0) {
        const motion = 8 * w.speed + 4 * w.slipSpeed;
        const wetGain = kind === WATER ? Math.min(1, w.immersion / 0.16) : 1;
        this.credit[i] += Math.min(kind === WATER ? 110 : 65, motion) * wetGain * dt;
        while (this.credit[i] >= 1) {
          this.credit[i]--;
          this.emit(kind, w, forwardX, forwardZ);
        }
        if (kind === MUD) this.dirt.value = Math.min(1, this.dirt.value + Math.min(0.8, motion * 0.009) * dt);
      }
      if (kind === MUD && w.speed > 0.04) this.layTracks(i, w.x, w.z);
      else this.tracking[i] = 0;
    }
  }

  private random(): number {
    let n = this.seed;
    n ^= n << 13;
    n ^= n >>> 17;
    n ^= n << 5;
    this.seed = n;
    return (n >>> 0) / 4294967296;
  }

  private emit(kind: number, w: Readonly<TrailWheelSample>, fx: number, fz: number): void {
    const slot = this.cursor;
    this.cursor = (slot + 1) % this.particleCap;
    this.kind[slot] = kind;
    this.emitted[kind - 1]++;
    const life = (kind === DUST ? 0.80 : kind === WATER ? 0.72 : 0.55) + this.random() * 0.26;
    this.lifetime[slot] = life;
    this.expires[slot] = this.time + life;
    const p = 3 * slot;
    this.position[p] = w.x + (this.random() - 0.5) * 0.20;
    this.position[p + 1] = w.y + (kind === WATER ? w.depth : 0) + 0.055;
    this.position[p + 2] = w.z + (this.random() - 0.5) * 0.20;
    const back = Math.min(2.6, w.speed * 0.28 + w.slipSpeed * 0.15) * (0.45 + this.random() * 0.65);
    const side = (this.random() - 0.5) * (kind === WATER ? 3.9 : 2.4);
    this.velocity[p] = -fx * back + fz * side;
    this.velocity[p + 1] = (kind === DUST ? 0.48 : 1.25) + this.random() * (kind === DUST ? 0.65 : 1.35);
    this.velocity[p + 2] = -fz * back - fx * side;
  }

  private layTracks(wheel: number, x: number, z: number): void {
    let startX = this.trackX[wheel], startZ = this.trackZ[wheel];
    const dx = x - startX, dz = z - startZ;
    const length = Math.hypot(dx, dz);
    // Re-anchor discontinuities rather than drawing a strip across a teleport.
    if (!this.tracking[wheel] || length > 1.2) {
      this.trackX[wheel] = x;
      this.trackZ[wheel] = z;
      this.tracking[wheel] = 1;
      return;
    }
    if (length < this.spacing) return;
    const ux = dx / length, uz = dz / length;
    const nx = -uz * 0.085, nz = ux * 0.085;
    for (let dist = this.spacing; dist <= length; dist += this.spacing) {
      const endX = startX + ux * this.spacing, endZ = startZ + uz * this.spacing;
      const v = this.nextMark * 4;
      this.vertexAt(v, startX + nx, startZ + nz);
      this.vertexAt(v + 1, startX - nx, startZ - nz);
      this.vertexAt(v + 2, endX + nx, endZ + nz);
      this.vertexAt(v + 3, endX - nx, endZ - nz);
      this.nextMark = (this.nextMark + 1) % this.markCap;
      this.marksWritten++;
      startX = endX;
      startZ = endZ;
    }
    this.trackX[wheel] = startX;
    this.trackZ[wheel] = startZ;
    this.marks.geometry.setDrawRange(0, Math.min(this.markCap, this.marksWritten) * 6);
    this.marks.visible = true;
    this.strip.needsUpdate = true;
  }

  private vertexAt(i: number, x: number, z: number): void {
    this.strip.setXYZ(i, x, this.ground.heightAt(x, z) + 0.023, z);
  }

  render(): void {
    if (this.time === this.renderedAt) return;
    this.renderedAt = this.time;
    let live = 0;
    for (let i = 0; i < this.particleCap; i++) {
      const left = this.expires[i] - this.time;
      if (left <= 0) continue;
      const kind = this.kind[i];
      const age = Math.max(0, this.lifetime[i] - left);
      const variant = ((i * 37) % 64) / 64;
      const p = i * 3;
      const y = this.position[p + 1] + this.velocity[p + 1] * age - (kind === DUST ? 0 : 3.2 * age * age);
      const opacity = Math.min(1, left * 5) * (kind === DUST ? 0.26 : kind === WATER ? 0.80 : 0.88);
      const size = kind === DUST ? 0.19 + age * 0.80 : kind === WATER ? (variant < 0.25 ? 0.22 + age * 0.95 : 0.13 + age * 0.34) : 0.076 + age * 0.045;
      this.stamp.makeTranslation(this.position[p] + this.velocity[p] * age, y, this.position[p + 2] + this.velocity[p + 2] * age);
      this.particles.setMatrixAt(live, this.stamp);
      this.spray.setXYZW(live, kind, opacity, variant, size);
      live++;
    }
    this.particles.count = live;
    if (live > this.peak) this.peak = live;
    if (live > 0) {
      this.particles.instanceMatrix.needsUpdate = true;
      this.spray.needsUpdate = true;
    }
  }

  snapshot() {
    return {
      live: this.particles.count, peak: this.peak, marks: this.marks.geometry.drawRange.count / 6,
      particleCap: this.particleCap, markCap: this.markCap, dirt: this.dirt.value,
      mud: this.emitted[0], water: this.emitted[1], dust: this.emitted[2],
      particleMesh: this.particles.id, markMesh: this.marks.id,
    };
  }
}
