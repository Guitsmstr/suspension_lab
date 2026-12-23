import * as THREE from 'three';
import { SUN } from './air';
import { hillsHeight, lattice } from './route';

/** Something that stands on the ground and darkens it. */
export interface Occluder { x: number; z: number; height: number; spread: number; kind: 'palm' | 'tree' | 'bush' | 'rock' }

const TEXELS = 1024;
const SPAN = 320;
/** Centre of the window [m]; a longer route would move it with the car. */
const MID = [8, -25] as const;
const GRID = 257;

/**
 * Still light on the ground around the trail: R is the sun that gets past
 * trunks and crowns, G the open sky, B the sun that clears the ridges. The
 * live shadow map only covers the car's surroundings; this carries on
 * beyond it, and stands in for it at the low level, for one lookup.
 */
export class ShadeMap {
  readonly texture: THREE.DataTexture;
  private readonly light = new Float32Array(TEXELS * TEXELS * 4).fill(1);
  private readonly ground = new Float32Array(GRID * GRID);

  constructor(items: readonly Occluder[]) {
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      this.ground[j * GRID + i] = hillsHeight(MID[0] + (i / (GRID - 1) - 0.5) * SPAN, MID[1] + (j / (GRID - 1) - 0.5) * SPAN);
    }
    this.castRidges();
    for (const item of items) this.cast(item);
    const data = new Uint8Array(TEXELS * TEXELS * 4);
    // Crowded props never shut out the whole sky.
    for (let i = 0; i < data.length; i++) data[i] = 255 * (i % 4 === 1 ? 0.38 + 0.62 * this.light[i] : this.light[i]);
    this.texture = new THREE.DataTexture(data, TEXELS, TEXELS);
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = true;
    this.texture.needsUpdate = true;
  }

  private heightAt(x: number, z: number): number {
    const u = Math.min(GRID - 1.001, Math.max(0, ((x - MID[0]) / SPAN + 0.5) * (GRID - 1)));
    const v = Math.min(GRID - 1.001, Math.max(0, ((z - MID[1]) / SPAN + 0.5) * (GRID - 1)));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * GRID + i, g = this.ground;
    return (g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + GRID] * (1 - a) + g[k + GRID + 1] * a) * b;
  }

  /** Soft shadow of the hills themselves, marched towards the sun on a coarse grid. */
  private castRidges(): void {
    const M = 128, run = Math.hypot(SUN.x, SUN.z), rise = SUN.y / run, dx = SUN.x / run, dz = SUN.z / run;
    const coarse = new Float32Array(M * M);
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const x = MID[0] + ((i + 0.5) / M - 0.5) * SPAN, z = MID[1] + ((j + 0.5) / M - 0.5) * SPAN, y = this.heightAt(x, z);
      let open = 1;
      for (let d = 6; d < 260; d *= 1.16) {
        const px = x + dx * d, pz = z + dz * d;
        const over = y + d * rise - (Math.abs(px - MID[0]) < SPAN / 2 && Math.abs(pz - MID[1]) < SPAN / 2 ? this.heightAt(px, pz) : hillsHeight(px, pz));
        open = Math.min(open, 0.5 + over / (d * 0.10));
      }
      coarse[j * M + i] = Math.max(0, open);
    }
    for (let j = 0; j < TEXELS; j++) for (let i = 0; i < TEXELS; i++) {
      const u = Math.min(M - 1.001, Math.max(0, i / TEXELS * M - 0.5)), v = Math.min(M - 1.001, Math.max(0, j / TEXELS * M - 0.5));
      const p = Math.floor(u), q = Math.floor(v), a = u - p, b = v - q, k = q * M + p;
      this.light[(j * TEXELS + i) * 4 + 2] = (coarse[k] * (1 - a) + coarse[k + 1] * a) * (1 - b) + (coarse[k + M] * (1 - a) + coarse[k + M + 1] * a) * b;
    }
  }

  /** Darkens a soft disc in one channel. */
  private stamp(channel: number, x: number, z: number, radius: number, depth: number): void {
    const s = TEXELS / SPAN, cx = ((x - MID[0]) / SPAN + 0.5) * TEXELS, cz = ((z - MID[1]) / SPAN + 0.5) * TEXELS, r = Math.max(1, radius * s);
    for (let j = Math.max(0, Math.ceil(cz - r)); j <= Math.min(TEXELS - 1, cz + r); j++) {
      for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(TEXELS - 1, cx + r); i++) {
        const t = 1 - ((i - cx) ** 2 + (j - cz) ** 2) / (r * r);
        if (t > 0) this.light[(j * TEXELS + i) * 4 + channel] *= 1 - depth * t;
      }
    }
  }

  /** Lands the shadow of a point `up` metres above (x, z) and softens it with height. */
  private drop(x: number, z: number, up: number, radius: number, depth: number): void {
    const y = this.heightAt(x, z) + up, kx = SUN.x / SUN.y, kz = SUN.z / SUN.y;
    let fall = up;
    for (let i = 0; i < 5; i++) fall += (y - this.heightAt(x - kx * fall, z - kz * fall) - fall) * 0.7;
    this.stamp(0, x - kx * fall, z - kz * fall, radius + 0.012 * up, depth);
  }

  private cast({ x, z, height, spread, kind }: Occluder): void {
    if (Math.abs(x - MID[0]) > SPAN / 2 + 60 || Math.abs(z - MID[1]) > SPAN / 2 + 60) return;
    const chance = (k: number) => lattice(Math.round(x * 100) + k * 7, Math.round(z * 100) - k * 13);
    if (kind === 'palm') {
      this.stamp(1, x, z, 1.5, 0.45);
      for (let up = 0; up < height; up += 0.16) this.drop(x, z, up, 0.24, 0.42);
      for (let f = 0; f < 13; f++) {
        const a = f * 0.483 + chance(1);
        for (let r = 0.3; r < 4; r += 0.42) this.drop(x + Math.cos(a) * r * spread, z + Math.sin(a) * r * spread, height + 0.6 - r * r * 0.14, 0.42, 0.5);
      }
    } else if (kind === 'tree') {
      this.stamp(1, x, z, spread * 1.7, 0.5);
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4, r = spread * (0.15 + 0.6 * chance(i));
        this.drop(x + Math.cos(a) * r, z + Math.sin(a) * r, height * (0.45 + 0.5 * chance(i + 20)), spread * 0.6, 0.5);
      }
    } else {
      this.stamp(1, x, z, spread * 1.5, kind === 'rock' ? 0.55 : 0.6);
      this.drop(x, z, height * 0.6, spread, 0.75);
    }
  }
}

/**
 * Fragment stage: `still` is 1 where the live shadow map ends, and there the
 * baked shade of `gShade` takes over. Follows `lights_fragment_begin`.
 */
export const STILL_GLSL = /* glsl */`
  float still = 1.;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    vec2 rim = abs(vDirectionalShadowCoord[0].xy - .5);
    still = smoothstep(.40, .49, max(rim.x, rim.y));
  #endif
  float unshaded = gShade.z * mix(1., gShade.x, still);
  reflectedLight.directDiffuse *= unshaded; reflectedLight.directSpecular *= unshaded; directLight.color *= unshaded;`;

/** GLSL lookup: x = sun past the props, y = open sky, z = sun past the ridges. */
export const SHADE_GLSL = /* glsl */`
uniform sampler2D shadeMap;
vec3 shadeAt(vec2 p) {
  vec2 q = (p - vec2(${MID.map((v) => v.toFixed(1)).join(', ')})) / ${SPAN.toFixed(1)};
  vec2 e = abs(q);
  return mix(texture2D(shadeMap, q + .5).rgb, vec3(1.), smoothstep(.46, .5, max(e.x, e.y)));
}`;
