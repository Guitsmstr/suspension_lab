import * as THREE from 'three';
import { DISSOLVE } from './looks';

/** The car, seen from the anchor of the drawing: distances of detail are measured from it. */
export const PLANT_EYE = { value: new THREE.Vector2() };

/** Noise in [0, 1) for a pattern of pixels: one surface keeps those below a share, the next one the rest. */
export const DITHER_GLSL = /* glsl */`
float ditherNoise() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); }`;
/** The car, seen from the camera: view space. */
export const SIGHT = { value: new THREE.Vector3() };
/** What hangs this close to the camera is gone, and all there further away [m]. */
const VEIL = [2.6, 3.7] as const;
/** Crowns over the trail give way around the line of sight to the car too: gone inside, all there outside [m]. */
const LANE = [0.9, 1.9] as const;
const VEIL_GLSL = /* glsl */`uniform vec3 sight;
float unveiled(vec3 p) {
  float along = dot(p, sight) / max(dot(sight, sight), .01);
  return min(smoothstep(${VEIL[0]}, ${VEIL[1]}, length(p)), max(smoothstep(.75, .95, along), smoothstep(${LANE[0]}, ${LANE[1]}, distance(p, sight * along))));
}`;
/** Distance to which even the smallest stone is drawn [m]. */
export const SMALLEST = 22;

/**
 * Lets an instanced plant fade in from `from` and out towards `to`, while the
 * level next to it does the opposite. With `perSize`, small ones shrink away
 * sooner: they are drawn to `SMALLEST` metres and `perSize` more per unit of size.
 */
export function dissolve<T extends THREE.Material>(material: T, from: number, to: number, perSize = 0): T {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  const zone = { value: new THREE.Vector4(from - DISSOLVE / 2, to - DISSOLVE / 2, DISSOLVE, perSize) };
  material.onBeforeCompile = (s, renderer) => {
    before.call(material, s, renderer);
    s.uniforms.plantEye = PLANT_EYE;
    s.uniforms.lodZone = zone;
    s.uniforms.sight = SIGHT;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 plantEye; uniform vec4 lodZone; varying vec2 vLod;')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        float lodFar = distance(instanceMatrix[3].xz, plantEye);
        vLod = vec2(lodZone.x > 0. ? clamp((lodFar - lodZone.x) / lodZone.z, 0., 1.) : 1., clamp((lodFar - lodZone.y) / lodZone.z, 0., 1.));
        if (lodZone.w > 0.) transformed *= smoothstep(1., .82, lodFar / (${SMALLEST}. + lodZone.w * length(instanceMatrix[1].xyz)));`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vLod;${DITHER_GLSL}${VEIL_GLSL}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nfloat grain = ditherNoise(); if (grain >= min(vLod.x, unveiled(-vViewPosition)) || grain < vLod.y) discard;');
  };
  material.customProgramCacheKey = () => `${key}-lod`;
  return material;
}
