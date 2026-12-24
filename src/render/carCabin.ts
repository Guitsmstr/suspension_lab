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
import { JimnyControls } from './jimnyCabin';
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
}

const MODELS: Partial<Record<CarId, CabinModel>> = {
  jimny: { url: '/assets/cars/jimny_cabin.glb', controls: (node, spec) => new JimnyControls(node, spec) },
  prado: { url: '/assets/cars/prado_cabin.glb', controls: (node, spec) => new PradoControls(node, spec) },
};
/** Materials of the body shell the cabin stands in for. */
const REPLACED = new Set(['Interior', 'InteriorTrim', 'Seat', 'Glass']);
/** Privacy glass hides the cabin from outside; an eye used to its shade sees out well. */
const PRIVACY = 'GlassPrivacy';
const PRIVACY_INSIDE = 0.3;
/** Turns of the steering wheel per turn of the road wheels: about 290° at full lock. */
const STEERING_RATIO = 9;
/** The closed cabin sees little of the sky that lights the car. */
const SKY_LIGHT = 0.55;

export class CarCabin {
  readonly steeringWheel: THREE.Object3D;
  readonly controls: CabinControls;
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
      (o.material as THREE.MeshStandardMaterial).envMapIntensity = SKY_LIGHT;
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

  get visible(): boolean {
    return this.root.visible;
  }

  set visible(on: boolean) {
    if (this.root.visible === on) return;
    this.root.visible = on;
    for (const part of this.replaced) part.visible = !on;
    for (const { material, outside } of this.privacy) material.opacity = on ? PRIVACY_INSIDE : outside;
  }

  /** Per frame, after `CarVisual.update`; allocation-free. */
  update(vehicle: Vehicle, dt: number): void {
    const [right, left] = this.car.wheels;
    this.steeringWheel.rotation.z = -STEERING_RATIO * 0.5 * (right.pivot.rotation.y + left.pivot.rotation.y);
    this.controls.update(vehicle, dt);
  }

  dispose(): void {
    this.visible = false;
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
