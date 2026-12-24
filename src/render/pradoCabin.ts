/** Instruments, selector, screen and printed signs of the Prado's cabin (E2-S20). */
import * as THREE from 'three';
import type { CarSpec } from '../vehicle/cars';
import type { Vehicle } from '../vehicle/vehicle';
import { canvas, FONT, litMaterial, printSigns } from './cabinDisplay';
import type { CabinControls, NodeOf } from './carCabin';
import { PradoCluster } from './pradoCluster';

const NEEDLE_RATE = 12;
const LEVER_RATE = 10;
/** Tilt of the selector in R and in D [rad]: R lies ahead of D. The game has no P nor N. */
const SELECTOR_TILT = { reverse: 0.09, drive: -0.07 };

export class PradoControls implements CabinControls {
  readonly cluster: PradoCluster;
  readonly selector: THREE.Object3D;
  private rpm = 0;
  private speed = 0;

  constructor(node: NodeOf, spec: CarSpec) {
    this.selector = node('SelectorLever');
    this.cluster = new PradoCluster(spec.hud.redZoneRpm, spec.transfer?.labels ?? []);
    node('ClusterMount').add(this.cluster.group);
    node('ScreenMount').add(buildHomeScreen());
    printSigns(node('Labels') as THREE.Mesh);
    printSigns(node('WheelLabels') as THREE.Mesh);
  }

  update(vehicle: Vehicle, dt: number): void {
    const t = vehicle.telemetry;
    const needle = 1 - Math.exp(-NEEDLE_RATE * dt);
    this.rpm += (t.rpm - this.rpm) * needle;
    this.speed += (Math.abs(t.speedKph) - this.speed) * needle;
    this.cluster.update(this.rpm, this.speed, t.gear, t.transferMode);
    const tilt = t.gear === 0 ? SELECTOR_TILT.reverse : SELECTOR_TILT.drive;
    this.selector.rotation.x += (tilt - this.selector.rotation.x) * (1 - Math.exp(-LEVER_RATE * dt));
  }
}

/** Applications of the home screen: name, colour and sign on a 24 x 24 grid. */
const APPS: ReadonlyArray<[name: string, colour: string, sign: string]> = [
  ['Teléfono', '#3fae54', 'M7 5L9.5 5L11 9L9 10.5A9 9 0 0 0 13.5 15L15 13L19 14.5V17A2 2 0 0 1 17 19A12 12 0 0 1 5 7A2 2 0 0 1 7 5Z'],
  ['Mapas', '#e9e4d6', 'M12 20C8 14 7 12 7 10A5 5 0 0 1 17 10C17 12 16 14 12 20ZM12 8.5V11.5'],
  ['Mensajes', '#3fae54', 'M5 6H19V16H12L8 19.5V16H5Z'],
  ['Música', '#d6455a', 'M9 17V7L18 5V15M9 17A2 2 0 1 1 8.9 16.9M18 15A2 2 0 1 1 17.9 14.9'],
  ['Vehículo', '#4a5058', 'M4 15V12L7 11L9 7H16L18 11L20 12V15ZM7 15V17M17 15V17'],
  ['Radio', '#7d5bc4', 'M12 12V20M8.5 15A5 5 0 1 1 15.5 15M6 18A9 9 0 1 1 18 18'],
  ['Audiolibros', '#e58a2d', 'M12 7C9 5 6 5 4 6V18C6 17 9 17 12 19C15 17 18 17 20 18V6C18 5 15 5 12 7V19'],
  ['Calendario', '#e9e4d6', 'M5 7H19V19H5ZM5 11H19M9 5V8M15 5V8'],
  ['Ajustes', '#6c7178', 'M12 8A4 4 0 1 0 12 16A4 4 0 1 0 12 8M12 4V6M12 18V20M4 12H6M18 12H20M6.5 6.5L8 8M16 16L17.5 17.5M17.5 6.5L16 8M8 16L6.5 17.5'],
  ['Rutas', '#3f79c4', 'M6 19L18 5M18 5H12M18 5V11'],
];
const SIDEBAR = ['M4 11L12 4L20 11V20H4Z', 'M12 4L18 20L12 16L6 20Z', 'M9 17V7L18 5V15M9 17A2 2 0 1 1 8.9 16.9', 'M4 15V12L7 11L9 7H16L18 11L20 12V15Z'];

/** Still picture for the wide centre screen: a side bar and two rows of applications. */
function buildHomeScreen(): THREE.Mesh {
  const [w, h] = [1024, 386];
  const ctx = canvas(w, h);
  const sky = ctx.createLinearGradient(0, h, w, 0);
  sky.addColorStop(0, '#10204a');
  sky.addColorStop(0.55, '#5b2338');
  sky.addColorStop(1, '#a8322f');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(8, 10, 14, 0.82)';
  ctx.fillRect(0, 0, 92, h);
  ctx.lineJoin = ctx.lineCap = 'round';
  const sign = (path: string, x: number, y: number, size: number, colour: string): void => {
    ctx.save();
    ctx.translate(x - size / 2, y - size / 2);
    ctx.scale(size / 24, size / 24);
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.8;
    ctx.stroke(new Path2D(path));
    ctx.restore();
  };
  SIDEBAR.forEach((path, i) => sign(path, 46, 60 + i * 89, 46, '#cfd6dc'));
  ctx.font = `600 23px ${FONT}`;
  APPS.forEach(([name, colour, path], i) => {
    const x = 186 + (i % 5) * 182;
    const y = 88 + Math.floor(i / 5) * 178;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.roundRect(x - 50, y - 50, 100, 100, 24);
    ctx.fill();
    sign(path, x, y, 74, colour === '#e9e4d6' ? '#2b3440' : '#ffffff');
    ctx.fillStyle = '#f2f4f6';
    ctx.fillText(name, x, y + 72);
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.1093), litMaterial(ctx));
  screen.rotation.y = Math.PI;
  screen.material.color.setScalar(0.72);
  return screen;
}
