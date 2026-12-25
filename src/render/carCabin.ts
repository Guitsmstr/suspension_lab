/**
 * Cabin seen from the driver's seat (E2-S18, E2-S20). It is drawn only in that
 * view, in place of the plain interior and the tinted front glass of the body
 * shell, so the car looks the same from outside. Loaded with the car and
 * released when another one is chosen. What differs per car is its file and
 * its instruments and levers.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { CarId, CarSpec } from '../vehicle/cars';
import type { Vehicle } from '../vehicle/vehicle';
import type { CarVisual } from './carMesh';
import { CabinMirrors } from './cabinMirrors';
import { compileAhead } from './compileAhead';
import { JimnyControls } from './jimnyCabin';
import { CABIN, DIRECT } from './layers';
import type { MirrorSetting } from './mirrorOptics';
import { PradoControls } from './pradoCabin';

/** Instruments and levers of one car. `update` runs per frame and never allocates. */
export interface CabinControls {
  update(vehicle: Vehicle, dt: number): void;
}

/** Finds a named node of the cabin. */
export type NodeOf = (name: string) => THREE.Object3D;

interface CabinModel {
  url: string;
  controls: (node: NodeOf, spec: CarSpec) => CabinControls;
  mirrors: readonly MirrorSetting[];
}

const MODELS: Partial<Record<CarId, CabinModel>> = {
  jimny: {
    url: '/assets/cars/jimny_cabin.glb', controls: (node, spec) => new JimnyControls(node, spec),
    mirrors: [
      { node: 'MirrorInside', aim: [0, 0.90, -1.7], radius: Infinity },
      { node: 'MirrorLeft', aim: [3.2, 0.1, -20], radius: 1.4 },
      { node: 'MirrorRight', aim: [-3.2, 0.1, -20], radius: 1.4 },
    ],
  },
  prado: {
    url: '/assets/cars/prado_cabin.glb', controls: (node, spec) => new PradoControls(node, spec),
    mirrors: [
      { node: 'MirrorInside', aim: [0, 0.92, -2.4], radius: Infinity },
      { node: 'MirrorLeft', aim: [3.4, 0.1, -20], radius: 1.4 },
      { node: 'MirrorRight', aim: [-3.4, 0.1, -20], radius: 1.4 },
    ],
  },
};
/** Materials of the body shell the cabin stands in for. */
const REPLACED = new Set(['Interior', 'InteriorTrim', 'Seat', 'Glass', 'Mirror']);
/** Privacy glass hides the cabin from outside; an eye used to its shade sees out well. */
const PRIVACY = 'GlassPrivacy';
const PRIVACY_INSIDE = 0.3;
/** Turns of the steering wheel per turn of the road wheels: about 290° at full lock. */
const STEERING_RATIO = 9;
/** The closed cabin sees little of the sky that lights the car. */
const SKY_LIGHT = 0.55;

/**
 * Light that comes in through the windows bounces between grey linings and
 * loses most of the colour of meadow and sky: a fifth of it stays. Polished
 * parts and the mirror keep theirs, because they reflect the view itself.
 * Plastic and cloth seen edge-on reflect the dark cabin, not the sky; there the
 * sun would also leak past the shadow and draw a dotted line along the outline.
 */
function insideLight(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
    irradiance = mix(vec3(dot(irradiance, LUMA)), irradiance, 0.2);
    iblIrradiance = mix(vec3(dot(iblIrradiance, LUMA)), iblIrradiance, 0.2);
    radiance = mix(radiance, vec3(dot(radiance, LUMA)), 0.8 * material.roughness);
    float facing = mix(1.0, smoothstep(0.0, 0.3, dot(geometryNormal, geometryViewDir)), material.roughness);
    radiance *= facing;
    reflectedLight.directDiffuse *= facing;
    reflectedLight.directSpecular *= facing;`);
}

export class CarCabin {
  readonly steeringWheel: THREE.Object3D;
  readonly controls: CabinControls;
  readonly mirrors: CabinMirrors;
  private readonly replaced: THREE.Object3D[] = [];
  private readonly privacy: Array<{ material: THREE.Material; outside: number }> = [];

  private constructor(readonly root: THREE.Group, private readonly car: CarVisual, spec: CarSpec, model: CabinModel) {
    const node = (name: string): THREE.Object3D => {
      const found = root.getObjectByName(name);
      if (!found) throw new Error(`Missing ${name} in ${model.url}`);
      return found;
    };
    this.steeringWheel = node('SteeringWheel');
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.receiveShadow = true;
      const material = o.material as THREE.MeshStandardMaterial;
      material.envMapIntensity = SKY_LIGHT;
      material.onBeforeCompile = insideLight;
    });
    this.controls = model.controls(node, spec);
    car.bodyGroup.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const material = o.material as THREE.Material;
      if (REPLACED.has(material.name)) this.replaced.push(o);
      else if (material.name === PRIVACY) this.privacy.push({ material, outside: material.opacity });
    });
    root.visible = false;
    // Beside the shell, not in it: trail mud is only for the outside.
    car.group.add(root);
    root.traverse((o) => o.layers.set(DIRECT));
    // The inside mirror looks past the seats.
    node('Cabin').traverse((o) => o.layers.enable(CABIN));
    this.mirrors = new CabinMirrors(car.group, model.mirrors, new THREE.Vector3(...spec.driverEye!), node);
    for (const { node: glass } of model.mirrors) node(glass).layers.set(DIRECT);
  }

  /** Null for a car without a cabin, or when its file does not arrive: the bonnet camera stands in. */
  static async load(car: CarVisual, spec: CarSpec): Promise<CarCabin | null> {
    const model = MODELS[spec.id];
    if (!model) return null;
    try {
      const { scene } = await new GLTFLoader().loadAsync(model.url);
      return new CarCabin(scene, car, spec, model);
    } catch (error) {
      console.warn('Cabin:', error);
      return null;
    }
  }

  /** Compiles its shaders, which would hold up the first frame in the seat for more than a second. */
  async warm(renderer: THREE.WebGLRenderer, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    this.mirrors.warm(renderer, camera, scene);
    await compileAhead(renderer, this.root, camera, scene);
  }

  get visible(): boolean {
    return this.root.visible;
  }

  set visible(on: boolean) {
    if (this.root.visible === on) return;
    this.root.visible = on;
    for (const part of this.replaced) part.visible = !on;
    for (const { material, outside } of this.privacy) material.opacity = on ? PRIVACY_INSIDE : outside;
    if (!on) this.mirrors.rest();
  }

  /** Per frame, after `CarVisual.update`; allocation-free. */
  update(vehicle: Vehicle, dt: number): void {
    const [right, left] = this.car.wheels;
    this.steeringWheel.rotation.z = -STEERING_RATIO * 0.5 * (right.pivot.rotation.y + left.pivot.rotation.y);
    this.controls.update(vehicle, dt);
  }

  dispose(): void {
    this.visible = false;
    this.mirrors.dispose();
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      const material = o.material as THREE.MeshStandardMaterial;
      material.map?.dispose();
      material.dispose();
    });
  }
}
