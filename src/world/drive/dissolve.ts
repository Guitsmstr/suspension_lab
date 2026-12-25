import * as THREE from 'three';
import { SHADOW_ONCE_GLSL } from '../cocora/shade';
import { THIN_GLSL } from './thinning';

/** The car, seen from the anchor of the drawing: distances of detail are measured from it. */
export const PLANT_EYE = { value: new THREE.Vector2() };

/** Noise in [0, 1) for a pattern of pixels: one surface keeps those below a share, the next one the rest. */
export const DITHER_GLSL = /* glsl */`
float ditherNoise() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); }`;
/** The car, seen from the camera (view space), and how far plants give way to the sight of it [0, 1]. */
const SIGHT = { value: new THREE.Vector4() };
/** From this far off the camera looks at the car; closer than the first it rides on it and sees everything outside [m]. */
const ABOARD = [2.2, 2.9] as const;
/** Leaves this near the middle of the car would hang inside the cabin [m]. */
const INSIDE = 0.95;
const middle = new THREE.Vector3();

/** How far plants give way for a camera this far from the middle of the car [0, 1]. */
export const giveWay = (away: number): number => THREE.MathUtils.smoothstep(away, ABOARD[0], ABOARD[1]);

/** Tells the plants where the car and the camera are; call after the camera has moved. */
export function clearSight(camera: THREE.Camera, x: number, y: number, z: number): void {
  const away = middle.set(x, y, z).applyMatrix4(camera.matrixWorldInverse).length();
  SIGHT.value.set(middle.x, middle.y, middle.z, giveWay(away));
}

/** What hangs this close to the camera is gone, and all there further away [m]. */
const VEIL = [2.6, 3.7] as const;
/** Crowns over the trail give way around the line of sight to the car too: gone inside, all there outside [m]. */
const LANE = [0.9, 1.9] as const;
/** Beyond this depth nothing can be in the way of the camera [m]. */
const CLOSE = 14;
const VEIL_GLSL = /* glsl */`uniform vec4 sight;
float unveiled(vec3 p) {
  vec3 car = sight.xyz;
  if (sight.w <= 0.) return step(${INSIDE}, distance(p, car));
  float along = dot(p, car) / max(dot(car, car), .01);
  return max(1. - sight.w, min(smoothstep(${VEIL[0]}, ${VEIL[1]}, length(p)), max(smoothstep(.75, .95, along), smoothstep(${LANE[0]}, ${LANE[1]}, distance(p, car * along)))));
}`;
/** Distance to which even the smallest stone is drawn [m]. */
export const SMALLEST = 22;

/** How a plant changes with distance. */
export interface Fading {
  /** It is gone at this distance, and dissolves over the last `fade` metres. */
  readonly to: number;
  readonly fade: number;
  /** Small ones shrink away sooner: they are drawn to `SMALLEST` metres and this much more per unit of size. */
  readonly perSize?: number;
  /** All its leaves are there up to this distance [m]; without, nothing thins out. */
  readonly whole?: number;
  /** How much the other leaves widen as some go: 0.5 keeps the area of round ones. */
  readonly widen?: number;
}

export function dissolve<T extends THREE.Material>(material: T, { to, fade, perSize = 0, whole = 0, widen = 0.5 }: Fading): T {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  const zone = { value: new THREE.Vector3(to - fade, fade, perSize) }, thinOut = { value: new THREE.Vector2(whole, widen) };
  material.onBeforeCompile = (s, renderer) => {
    before.call(material, s, renderer);
    s.uniforms.plantEye = PLANT_EYE;
    s.uniforms.lodZone = zone;
    s.uniforms.thinOut = thinOut;
    s.uniforms.sight = SIGHT;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform vec2 plantEye; uniform vec3 lodZone; varying float vGone;${whole ? '\nattribute vec4 thin; uniform vec2 thinOut;' : ''}`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        float lodFar = distance(instanceMatrix[3].xz, plantEye);
        vGone = clamp((lodFar - lodZone.x) / lodZone.y, 0., 1.);${whole ? THIN_GLSL : ''}
        if (lodZone.z > 0.) transformed *= smoothstep(1., .75, lodFar / (${SMALLEST}. + lodZone.z * length(instanceMatrix[1].xyz)));`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vGone;${DITHER_GLSL}${VEIL_GLSL}`)
      .replace('#include <shadowmap_pars_fragment>', SHADOW_ONCE_GLSL)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nif (vGone > 0. && ditherNoise() < vGone) discard; if (vViewPosition.z < ${CLOSE}. && ditherNoise() >= unveiled(-vViewPosition)) discard;`);
  };
  material.customProgramCacheKey = () => `${key}-far${whole ? '-thin' : ''}`;
  return material;
}
