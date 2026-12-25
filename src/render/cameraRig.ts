/**
 * Cámara: persecución suave, vista desde el capó y órbita libre con ratón.
 * A car with a modelled cabin is seen from the driver's seat instead of the bonnet (E2-S18),
 * where the mouse turns the driver's head (E2-S20).
 */
import * as THREE from 'three';
import type { Vehicle } from '../vehicle/vehicle';
import type { CameraFraming } from '../vehicle/cars';
import { HeadLook } from './headLook';

export type CameraMode = 'chase' | 'hood' | 'orbit';

const MODE_LABEL: Record<CameraMode, string> = {
  chase: 'persecución',
  hood: 'capó',
  orbit: 'órbita',
};

const SHOWCASE_ANGLE = 0.78;

/** Nearest thing drawn outside the car and from the driver's seat, where the wheel is an arm away. */
const OPEN_NEAR = 0.1;
const SEAT_NEAR = 0.07;
const OPEN_FOV = 58;
/** The driver looks a little down, to see the trail over the bonnet and the dials. */
const SEAT_PITCH = -0.18;
/** The head trails the body's pitch and roll by this time [s] and at most this angle [rad]. */
const HEAD_LAG = 0.16;
const HEAD_LIMIT = 0.055;
/** Look into the bend: share of the road wheels' angle, and how fast the head turns [1/s]. */
const LOOK_SHARE = 0.24;
const LOOK_RATE = 2.6;
/** Framing of a car that brings none of its own. */
const FRAMING: CameraFraming = { hoodZ: -0.55, chaseBack: 0, chaseUp: 0, showcase: 6.4 };

export class CameraRig {
  mode: CameraMode = 'chase';
  distance = 8.2;
  private azimuth = Math.PI * 0.12;
  private polar = 1.18; // desde el eje Y
  private readonly smoothPos = new THREE.Vector3(0, 3, -8);
  private readonly smoothTarget = new THREE.Vector3();
  private readonly dir = new THREE.Vector3(0, 0, 1);
  private yaw = 0; // rumbo de la cámara (rad), 0 = +Z
  private readonly tmp = new THREE.Vector3();
  private readonly targetDir = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  /** Scratch de cámara por modo (sin asignaciones por frame). */
  private readonly camPos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  /** Scratch para la pose interpolada del coche (sin asignaciones por frame). */
  private readonly carPos = new THREE.Vector3();
  private readonly carQuat = new THREE.Quaternion();
  /** Desplazamiento del coche entre fotogramas (avance para la persecución). */
  private readonly prevCar = new THREE.Vector3();
  private readonly frameDelta = new THREE.Vector3();
  private chaseInit = false;
  private snap = false;
  /** Start screen view: front three-quarter, car right of the centre. */
  showcase = false;
  /** Driver's eye in the body frame once the cabin is ready; null: bonnet camera. */
  seat: readonly [number, number, number] | null = null;
  /** Where the driver looks; the mouse turns it. */
  readonly head = new HeadLook();
  private readonly headEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly headQuat = new THREE.Quaternion();
  /** Pitch and roll the head has reached, and its turn into the bend [rad]. */
  private headPitch = 0;
  private headRoll = 0;
  private headYaw = 0;

  /** A world/respawn discontinuity is not steering or camera travel. */
  snapAtNextFrame(): void {
    this.snap = true;
    this.chaseInit = false;
    this.head.centre(true);
  }

  nextMode(): CameraMode {
    const order: CameraMode[] = ['chase', 'hood', 'orbit'];
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    this.head.centre(true);
    return this.mode;
  }

  modeLabel(hasCabin: boolean): string {
    return hasCabin && this.mode === 'hood' ? 'conductor' : MODE_LABEL[this.mode];
  }

  /** The next frame is drawn from the driver's seat. */
  get seated(): boolean {
    return this.mode === 'hood' && this.seat !== null && !this.showcase;
  }

  /**
   * Arrastre para orbitar. En táctil (`switchMode = false`) no cambia de modo:
   * con la persecución se conduce, y la órbita se elige desde el menú/cámara.
   * In the driver's seat it turns the head and never leaves the seat.
   */
  drag(dx: number, dy: number, switchMode = true): void {
    if (this.seated) {
      this.head.drag(dx, dy);
      return;
    }
    this.azimuth -= dx * 0.005;
    this.polar = Math.max(0.35, Math.min(1.52, this.polar - dy * 0.005));
    if (switchMode && (this.mode === 'chase' || this.mode === 'hood')) this.mode = 'orbit';
  }

  zoom(delta: number): void {
    if (this.seated) this.head.zoom(delta);
    else this.distance = Math.max(3.5, Math.min(22, this.distance + delta * 0.012));
  }

  /** Fija una vista de órbita concreta (presets y pruebas automáticas). */
  setView(azimuth: number, polar: number, distance: number): void {
    this.mode = 'orbit';
    this.azimuth = azimuth;
    this.polar = Math.max(0.2, Math.min(1.55, polar));
    this.distance = Math.max(3, Math.min(30, distance));
  }

  /** Coloca la cámara al final del frame. `alpha` interpola la pose del coche. */
  apply(camera: THREE.PerspectiveCamera, vehicle: Vehicle, dt: number, alpha = 1): void {
    vehicle.renderPosition(alpha, this.carPos);
    vehicle.renderQuaternion(alpha, this.carQuat);
    const pos = this.carPos;
    const snap = this.snap;
    this.snap = false;
    const forward = this.tmp.copy(this.up).set(0, 0, 1).applyQuaternion(this.carQuat);
    const speed = vehicle.velocity.length();
    if (this.seated) {
      this.sit(camera, vehicle, dt, snap, speed);
      return;
    }
    fitLens(camera, OPEN_NEAR, OPEN_FOV);
    const framing = vehicle.framing ?? FRAMING;

    if (this.showcase) {
      const yaw = Math.atan2(forward.x, forward.z);
      const sin = Math.sin(yaw + SHOWCASE_ANGLE);
      const cos = Math.cos(yaw + SHOWCASE_ANGLE);
      camera.position.set(pos.x + sin * framing.showcase, pos.y + 1.15, pos.z + cos * framing.showcase);
      // Aim left of the car and below it: the text and the cards stay clear.
      camera.lookAt(this.look.set(pos.x - cos * 0.75, pos.y - 0.55, pos.z + sin * 0.75));
      return;
    }

    if (this.mode === 'hood') {
      // POV de conductor con guías visuales: cámara un poco más atrás y
      // arriba que el ojo, mirando algo más abajo para encuadrar capó,
      // aletas y retrovisores además de la pista.
      this.camPos.set(0, vehicle.hoodY + 0.12, framing.hoodZ).applyQuaternion(this.carQuat).add(pos);
      camera.position.copy(this.camPos);
      this.look.set(0, vehicle.hoodY - 0.42, 26).applyQuaternion(this.carQuat).add(pos);
      camera.lookAt(this.look);
      return;
    }

    if (this.mode === 'orbit') {
      const target = this.smoothTarget.copy(pos).addScaledVector(this.up, 0.7);
      const sinP = Math.sin(this.polar);
      this.desired.set(
        Math.cos(this.azimuth) * sinP * this.distance,
        Math.cos(this.polar) * this.distance + 0.7,
        Math.sin(this.azimuth) * sinP * this.distance,
      ).add(pos);
      camera.position.lerp(this.desired, snap ? 1 : 1 - Math.exp(-12 * dt));
      camera.lookAt(target);
      return;
    }

    // Persecución: el rumbo de la cámara se suaviza hacia el rumbo real del coche.
    // Se interpola el ángulo (no el vector) para poder cruzar los ±180° sin
    // quedarse atascado en la dirección opuesta.
    if (speed > 2.5) {
      this.targetDir.copy(vehicle.velocity).setY(0).normalize();
    } else {
      this.targetDir.copy(forward).setY(0).normalize();
    }
    const targetYaw = Math.atan2(this.targetDir.x, this.targetDir.z);
    if (snap) this.yaw = targetYaw;
    let diff = targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += diff * (1 - Math.exp(-2.6 * dt));
    this.dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));

    // Persecución con adaptación a la velocidad: a más velocidad se mira más
    // lejos (si no, el morro tapa la pista) y la cámara se eleva y retrasa un
    // poco en vez de pegarse al techo del coche.
    const lookAhead = 4.5 + speed * 0.28;
    const camHeight = 2.25 + framing.chaseUp + Math.min(1.6, speed * 0.035);
    const effDistance = this.distance + framing.chaseBack + Math.min(4, speed * 0.05);

    const desired = this.desired
      .copy(pos)
      .addScaledVector(this.dir, -effDistance)
      .addScaledVector(this.up, camHeight);
    // no bajar del suelo
    desired.y = Math.max(desired.y, pos.y + 0.4);

    // El tirón al acelerar no aleja la cámara más de un 5 % de la distancia
    // elegida: con la cámara cerca la velocidad se percibe mucho mejor.
    // Se recorta el punto deseado ANTES del suavizado (no la cámara tras él):
    // recortar después del lerp tiraba de la cámara hacia el coche a cada
    // fotograma y generaba un tembleque a alta velocidad que no venía del
    // terreno. Solo se limita la separación horizontal; el zoom no se toca.
    // Además la cámara avanza con el desplazamiento del coche (feed-forward):
    // sin esto, seguir un punto en movimiento con un lerp deja un retardo
    // proporcional a la velocidad (~6 m a 90 km/h) y el tope del 5 % sería
    // inalcanzable; con el avance, el lerp solo suaviza el ruido y los giros.
    {
      const dx = desired.x - pos.x;
      const dz = desired.z - pos.z;
      const maxSep = effDistance * 1.05;
      const sep = Math.hypot(dx, dz);
      if (sep > maxSep) {
        const k = maxSep / sep;
        desired.x = pos.x + dx * k;
        desired.z = pos.z + dz * k;
      }
    }

    if (!this.chaseInit) {
      this.chaseInit = true;
      this.prevCar.copy(pos);
    }
    this.frameDelta.copy(pos).sub(this.prevCar);
    this.prevCar.copy(pos);
    this.smoothPos.add(this.frameDelta);
    this.smoothPos.lerp(desired, snap ? 1 : 1 - Math.exp(-4.2 * dt));
    camera.position.copy(this.smoothPos);

    this.smoothTarget
      .lerp(this.tmp.copy(pos).addScaledVector(this.up, 1.0).addScaledVector(this.dir, lookAhead), snap ? 1 : 1 - Math.exp(-5 * dt));
    camera.lookAt(this.smoothTarget);
  }

  /**
   * Driver's seat: the eye is fixed to the cabin and the head follows the
   * body's pitch and roll a moment later, which takes the edge off a rough
   * trail. Heading is followed at once: a late turn is what makes people ill.
   */
  private sit(camera: THREE.PerspectiveCamera, vehicle: Vehicle, dt: number, snap: boolean, speed: number): void {
    const { head } = this;
    head.update(dt, speed);
    fitLens(camera, SEAT_NEAR, head.fov);
    const [x, y, z] = this.seat!;
    camera.position.set(x, y, z).add(head.shift).applyQuaternion(this.carQuat).add(this.carPos);

    const { x: qx, y: qy, z: qz, w: qw } = this.carQuat;
    const pitch = Math.asin(Math.max(-1, Math.min(1, 2 * (qy * qz - qw * qx))));
    const roll = Math.atan2(2 * (qx * qy + qw * qz), 1 - 2 * (qx * qx + qz * qz));
    const follow = snap ? 1 : 1 - Math.exp(-dt / HEAD_LAG);
    this.headPitch = trail(this.headPitch, pitch, follow);
    this.headRoll = trail(this.headRoll, roll, follow);
    const steer = 0.5 * (vehicle.cornerStates[0].steer + vehicle.cornerStates[1].steer);
    this.headYaw += (LOOK_SHARE * steer * head.ahead - this.headYaw) * (snap ? 1 : 1 - Math.exp(-LOOK_RATE * dt));

    // The camera looks along its -Z and the car along +Z: half a turn between them.
    // The comfort of the neck belongs to the car, whatever way the eyes look.
    this.headEuler.set(this.headPitch - pitch, Math.PI, roll - this.headRoll);
    camera.quaternion.copy(this.carQuat).multiply(this.headQuat.setFromEuler(this.headEuler));
    this.headEuler.set(SEAT_PITCH * head.ahead + head.pitch, this.headYaw + head.yaw, 0);
    camera.quaternion.multiply(this.headQuat.setFromEuler(this.headEuler));
  }
}

function fitLens(camera: THREE.PerspectiveCamera, near: number, fov: number): void {
  if (camera.near === near && Math.abs(camera.fov - fov) < 0.01) return;
  camera.near = near;
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

/** Moves `from` towards `to` by `share`, never left behind by more than `HEAD_LIMIT`. */
function trail(from: number, to: number, share: number): number {
  let gap = from - to;
  if (gap > Math.PI) gap -= 2 * Math.PI;
  else if (gap < -Math.PI) gap += 2 * Math.PI;
  return to + Math.max(-HEAD_LIMIT, Math.min(HEAD_LIMIT, gap * (1 - share)));
}
