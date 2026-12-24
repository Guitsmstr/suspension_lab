import * as THREE from 'three';
import { hillsHeight } from './route';
import { ShadePainter, type Occluder } from './shadePainter';

export type { Occluder };

const TEXELS = 1024;
const SPAN = 320;
/** Centre of the trial's window [m]. */
const MID = [8, -25] as const;
const GRID = 257;

/** The still shade as every shader reads it: a map over a square window of the world. */
export interface ShadeWindow {
  readonly shadeMap: { value: THREE.Texture | null };
  /** Centre of the window (x, z), and the place of that centre in the map. */
  readonly shadeFrame: { readonly value: THREE.Vector4 };
  /** Side of the window [m]. */
  readonly shadeSpan: { readonly value: number };
  /** Where the window fades out, as a share of its side. */
  readonly shadeEdge: { readonly value: THREE.Vector2 };
}

/** Window of the Cocora trial, which never moves. */
export function trialShade(): ShadeWindow {
  return { shadeMap: { value: null }, shadeFrame: { value: new THREE.Vector4(MID[0], MID[1], 0.5, 0.5) }, shadeSpan: { value: SPAN }, shadeEdge: { value: new THREE.Vector2(0.46, 0.5) } };
}

/**
 * Shade of the trial's scenery. The live shadow map only covers the car's
 * surroundings; this carries on beyond it, and stands in for it at the low
 * level, for one lookup.
 */
export function paintTrialShade(items: readonly Occluder[]): THREE.DataTexture {
  const ground = new Float32Array(GRID * GRID), x0 = MID[0] - SPAN / 2, z0 = MID[1] - SPAN / 2;
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) ground[j * GRID + i] = hillsHeight(x0 + i / (GRID - 1) * SPAN, z0 + j / (GRID - 1) * SPAN);
  const heightAt = (x: number, z: number): number => {
    const u = (x - x0) / SPAN * (GRID - 1), v = (z - z0) / SPAN * (GRID - 1);
    if (u < 0 || v < 0 || u >= GRID - 1 || v >= GRID - 1) return hillsHeight(x, z);
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * GRID + i;
    return (ground[k] * (1 - a) + ground[k + 1] * a) * (1 - b) + (ground[k + GRID] * (1 - a) + ground[k + GRID + 1] * a) * b;
  };
  const painter = new ShadePainter(x0, z0, SPAN, TEXELS, heightAt);
  painter.castRidges();
  for (const item of items) if (painter.reaches(item)) painter.cast(item);
  const data = new Uint8Array(TEXELS * TEXELS * 4);
  painter.write(data);
  const texture = new THREE.DataTexture(data, TEXELS, TEXELS);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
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

/** Live shadows read once instead of five times, for leaves and blades: they break up its edge anyway. */
export const SHADOW_ONCE_GLSL = /* glsl */`#include <shadowmap_pars_fragment>
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
float shadowOnce(sampler2DShadow map, vec2 size, float share, float bias, float radius, vec4 at) {
  vec2 rim = abs(at.xy - .5);
  return max(rim.x, rim.y) > .5 || at.z > 1. ? 1. : mix(1., texture(map, vec3(at.xy, at.z + bias)), share);
}
#define getShadow shadowOnce
#endif`;

/** GLSL lookup: x = sun past the props, y = open sky, z = sun past the ridges. */
export const SHADE_GLSL = /* glsl */`
uniform sampler2D shadeMap; uniform vec4 shadeFrame; uniform float shadeSpan; uniform vec2 shadeEdge;
vec3 shadeAt(vec2 p) {
  vec2 q = (p - shadeFrame.xy) / shadeSpan;
  vec2 e = abs(q);
  return mix(texture2D(shadeMap, q + shadeFrame.zw).rgb, vec3(1.), smoothstep(shadeEdge.x, shadeEdge.y, max(e.x, e.y)));
}`;
