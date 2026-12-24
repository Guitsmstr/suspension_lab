/**
 * Cabin of the Jimny seen from the driver's seat (E2-S18). It is drawn only in
 * that view, in place of the plain boxes and the tinted front glass of the
 * body shell, so the car looks the same from outside. Loaded with the car and
 * released when another one is chosen.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Vehicle } from '../vehicle/vehicle';
import type { CarVisual } from './carMesh';
import { buildCentreScreen, CabinGauges } from './cabinGauges';

const CABIN_URL = '/assets/cars/jimny_cabin.glb';
/** Materials of the body shell the cabin stands in for. */
const REPLACED = new Set(['Interior', 'Seat', 'Glass']);
/** Privacy glass hides the cabin from outside; an eye used to its shade sees out well. */
const PRIVACY = 'GlassPrivacy';
const PRIVACY_INSIDE = 0.3;
/** Turns of the steering wheel per turn of the road wheels: about 290° at full lock. */
const STEERING_RATIO = 9;
/** The closed cabin sees little of the sky that lights the car. */
const SKY_LIGHT = 0.55;
const NEEDLE_RATE = 14;
const LEVER_RATE = 12;
/** Forward and sideways tilt of the gear lever for R, 1 to 5 [rad]. */
const GATE: ReadonlyArray<readonly [number, number]> = [
  [-0.16, -0.14], [0.16, 0.14], [-0.16, 0.14], [0.16, 0], [-0.16, 0], [0.16, -0.14],
];
/** Tilt of the transfer lever in 2H, 4H and 4L. */
const TRANSFER_TILT = [0.2, 0, -0.2];

function node(root: THREE.Object3D, name: string): THREE.Object3D {
  const found = root.getObjectByName(name);
  if (!found) throw new Error(`Missing ${name} in ${CABIN_URL}`);
  return found;
}

export class JimnyCabin {
  readonly steeringWheel: THREE.Object3D;
  readonly gauges: CabinGauges;
  private readonly gear: THREE.Object3D;
  private readonly transfer: THREE.Object3D;
  private readonly replaced: THREE.Object3D[] = [];
  private readonly privacy: Array<{ material: THREE.Material; outside: number }> = [];
  private rpm = 0;
  private speed = 0;

  private constructor(readonly root: THREE.Group, private readonly car: CarVisual, redRpm: number | null) {
    this.steeringWheel = node(root, 'SteeringWheel');
    this.gear = node(root, 'GearLever');
    this.transfer = node(root, 'TransferLever');
    this.gauges = new CabinGauges(redRpm);
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.receiveShadow = true;
      (o.material as THREE.MeshStandardMaterial).envMapIntensity = SKY_LIGHT;
    });
    node(root, 'ClusterMount').add(this.gauges.group);
    node(root, 'ScreenMount').add(buildCentreScreen());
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

  /** Null when the file does not arrive: the bonnet camera stands in. */
  static async load(car: CarVisual, redRpm: number | null): Promise<JimnyCabin | null> {
    try {
      const gltf = await new GLTFLoader().loadAsync(CABIN_URL);
      return new JimnyCabin(gltf.scene, car, redRpm);
    } catch (error) {
      console.warn('Jimny cabin:', error);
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
    const t = vehicle.telemetry;
    const needle = 1 - Math.exp(-NEEDLE_RATE * dt);
    this.rpm += (t.rpm - this.rpm) * needle;
    this.speed += (Math.abs(t.speedKph) - this.speed) * needle;
    this.gauges.update(this.rpm, this.speed, t.gear, t.transferMode);

    const [right, left] = this.car.wheels;
    this.steeringWheel.rotation.z = -STEERING_RATIO * 0.5 * (right.pivot.rotation.y + left.pivot.rotation.y);

    const lever = 1 - Math.exp(-LEVER_RATE * dt);
    const gate = GATE[Math.min(t.gear, GATE.length - 1)];
    this.gear.rotation.x += (gate[0] - this.gear.rotation.x) * lever;
    this.gear.rotation.z += (gate[1] - this.gear.rotation.z) * lever;
    this.transfer.rotation.x += (TRANSFER_TILT[t.transferMode] - this.transfer.rotation.x) * lever;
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
