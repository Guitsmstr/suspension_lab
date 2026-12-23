import * as THREE from 'three';
import type { Mood } from '../environment';
import { SUN } from './air';
import { cocoraDome } from './sky';

/**
 * The light of the valley: warm sun through broken cloud, and reflections
 * taken from the dome that is really drawn, with pasture under the horizon.
 * Rendered once, on the first visit.
 */
export function valleyMood(renderer: THREE.WebGLRenderer): Mood {
  const pmrem = new THREE.PMREMGenerator(renderer), scene = new THREE.Scene(), dome = cocoraDome(true);
  scene.add(dome);
  const environment = pmrem.fromScene(scene, 0.02).texture;
  pmrem.dispose();
  dome.geometry.dispose();
  dome.material.dispose();
  return {
    sunDirection: SUN, sunColor: 0xffe3bd, sunIntensity: 5.0, skyColor: 0xdfe8ee, groundColor: 0x6a7440, hemiIntensity: 0.4,
    environment, environmentIntensity: 2.4, exposure: 0.80, shadowRadius: 2.2, shadowIntensity: 0.88, sky: false,
  };
}
