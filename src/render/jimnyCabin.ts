/** Dials and levers of the Jimny's cabin (E2-S18). */
import type * as THREE from 'three';
import type { CarSpec } from '../vehicle/cars';
import type { Vehicle } from '../vehicle/vehicle';
import type { CabinControls, NodeOf } from './carCabin';
import { buildCentreScreen, CabinGauges } from './cabinGauges';

const NEEDLE_RATE = 14;
const LEVER_RATE = 12;
/** Forward and sideways tilt of the gear lever for R, 1 to 5 [rad]. */
const GATE: ReadonlyArray<readonly [number, number]> = [
  [-0.16, -0.14], [0.16, 0.14], [-0.16, 0.14], [0.16, 0], [-0.16, 0], [0.16, -0.14],
];
/** Tilt of the transfer lever in 2H, 4H and 4L. */
const TRANSFER_TILT = [0.2, 0, -0.2];

export class JimnyControls implements CabinControls {
  readonly gauges: CabinGauges;
  private readonly gear: THREE.Object3D;
  private readonly transfer: THREE.Object3D;
  private rpm = 0;
  private speed = 0;

  constructor(node: NodeOf, spec: CarSpec) {
    this.gear = node('GearLever');
    this.transfer = node('TransferLever');
    this.gauges = new CabinGauges(spec.hud.redZoneRpm);
    node('ClusterMount').add(this.gauges.group);
    node('ScreenMount').add(buildCentreScreen());
  }

  update(vehicle: Vehicle, dt: number): void {
    const t = vehicle.telemetry;
    const needle = 1 - Math.exp(-NEEDLE_RATE * dt);
    this.rpm += (t.rpm - this.rpm) * needle;
    this.speed += (Math.abs(t.speedKph) - this.speed) * needle;
    this.gauges.update(this.rpm, this.speed, t.gear, t.transferMode);

    const lever = 1 - Math.exp(-LEVER_RATE * dt);
    const gate = GATE[Math.min(t.gear, GATE.length - 1)];
    this.gear.rotation.x += (gate[0] - this.gear.rotation.x) * lever;
    this.gear.rotation.z += (gate[1] - this.gear.rotation.z) * lever;
    this.transfer.rotation.x += (TRANSFER_TILT[t.transferMode] - this.transfer.rotation.x) * lever;
  }
}
