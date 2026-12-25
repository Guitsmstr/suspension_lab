/**
 * Live instruments of the Jimny's cabin (E2-S18 R4): two dials with needles
 * and the display between them. Self-lit, so they read the same at noon and in
 * the cloud forest. Textures are drawn once; frames only turn needles and,
 * when a value changes, move texture coordinates.
 */
import * as THREE from 'three';
import { AtlasQuads, type Box, canvas, FONT, litMaterial } from './cabinDisplay';

const DIAL_X = 0.087;
const DIAL_RADIUS = 0.0545;
const DISPLAY = { width: 0.0465, height: 0.108, y: -0.002, z: 0.0072 };
const TACH_MAX = 8000;
const SPEEDO_MAX = 180;
/** Dial angles clockwise from the top: zero at half past seven, full scale at three o'clock. */
const ZERO = (-135 * Math.PI) / 180;
const SWEEP = (225 * Math.PI) / 180;
const RED = '#ff5a2a';

const DIAL_PX = 512;
const ATLAS = { width: 1024, height: 512, face: 220, digitW: 76, digitH: 120, modeW: 170, modeH: 90 };
const TRANSFER_NAMES = ['2H', '4H', '4L'];

interface DialScale {
  max: number;
  /** Value between numbers, and between ticks. */
  label: number;
  tick: number;
  divisor: number;
  unit: string;
  redFrom: number | null;
}

function drawDial(ctx: CanvasRenderingContext2D, cx: number, scale: DialScale): void {
  const cy = DIAL_PX / 2;
  const r = DIAL_PX / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#0b0b0c';
  ctx.fillRect(-r, -r, 2 * r, 2 * r);
  const disc = ctx.createLinearGradient(0, -r * 0.5, 0, r * 0.5);
  disc.addColorStop(0, '#6d6f71');
  disc.addColorStop(1, '#4a4c4e');
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.47, 0, Math.PI * 2);
  ctx.fill();
  const at = (value: number): number => ZERO + SWEEP * (value / scale.max) - Math.PI / 2;
  if (scale.redFrom !== null) {
    ctx.strokeStyle = '#d3251b';
    ctx.lineWidth = r * 0.075;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, at(scale.redFrom), at(scale.max));
    ctx.stroke();
  }
  ctx.strokeStyle = ctx.fillStyle = RED;
  for (let i = 0; i <= Math.round(scale.max / scale.tick); i++) {
    const value = i * scale.tick;
    const major = value % scale.label === 0;
    const a = at(value);
    ctx.lineWidth = major ? 9 : 5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * (major ? 0.79 : 0.84), Math.sin(a) * r * (major ? 0.79 : 0.84));
    ctx.lineTo(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92);
    ctx.stroke();
    if (!major) continue;
    ctx.font = `600 ${scale.divisor === 1 ? 40 : 60}px ${FONT}`;
    ctx.fillText(String(value / scale.divisor), Math.cos(a) * r * 0.635, Math.sin(a) * r * 0.635);
  }
  ctx.font = `600 34px ${FONT}`;
  ctx.fillText(scale.unit, r * 0.42, r * 0.56);
  ctx.restore();
}

function dialFaces(redRpm: number | null): THREE.MeshBasicMaterial {
  const ctx = canvas(DIAL_PX * 2, DIAL_PX);
  drawDial(ctx, DIAL_PX / 2, { max: TACH_MAX, label: 1000, tick: 250, divisor: 1000, unit: '×1000 rpm', redFrom: redRpm });
  drawDial(ctx, DIAL_PX * 1.5, { max: SPEEDO_MAX, label: 20, tick: 5, divisor: 1, unit: 'km/h', redFrom: null });
  return litMaterial(ctx);
}

/** Left: the still parts of the display. Right: digits, reverse and transfer names to pick from. */
function displayAtlas(): THREE.MeshBasicMaterial {
  const { width, height, face, digitW, digitH, modeW, modeH } = ATLAS;
  const ctx = canvas(width, height);
  ctx.fillStyle = '#050607';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#aeb6ba';
  ctx.font = `600 34px ${FONT}`;
  ctx.fillText('km/h', face / 2, 296);
  ctx.fillText('marcha', face / 2, 480);
  ctx.fillRect(18, 118, face - 36, 3);
  ctx.fillRect(18, 332, face - 36, 3);
  ctx.fillStyle = '#ffffff';
  ctx.font = `600 122px ${FONT}`;
  for (let d = 0; d < 10; d++) ctx.fillText(String(d), face + (d + 0.5) * digitW, digitH / 2 + 6);
  ctx.fillText('R', face + digitW / 2, digitH * 1.5 + 6);
  ctx.font = `700 84px ${FONT}`;
  TRANSFER_NAMES.forEach((name, i) => {
    ctx.fillStyle = i === 0 ? '#ffffff' : '#ffb21a';
    ctx.fillText(name, face + (i + 0.5) * modeW, 2 * digitH + modeH / 2 + 4);
  });
  return litMaterial(ctx);
}

/** Quads of the display, in the order they are written. */
const QUAD = { face: 0, hundreds: 1, tens: 2, units: 3, gear: 4, transfer: 5 } as const;

class Display {
  private readonly quads: AtlasQuads;
  private speed = -1;
  private gear = -1;
  private transfer = -1;

  constructor() {
    const { width, height, face, digitW, digitH, modeW, modeH } = ATLAS;
    // Pixels of the still face, from its top left corner, to metres.
    const px = DISPLAY.width / face;
    const py = DISPLAY.height / height;
    const place = (x: number, y: number, w: number, h: number): Box => [x * px - DISPLAY.width / 2, y * py - DISPLAY.height / 2, w * px, h * py];
    const speedX = (face - 3 * 68) / 2 - 4;
    this.quads = new AtlasQuads(displayAtlas(), width, height, [
      place(0, 0, face, height),
      ...[0, 1, 2].map((i) => place(speedX + i * 68, 142, digitW, digitH)),
      place((face - digitW) / 2, 342, digitW, digitH),
      place((face - modeW) / 2, 16, modeW, modeH),
    ]);
    this.quads.pick(QUAD.face, 0, 0, face, height);
    this.show(0, 1, 0);
  }

  get mesh(): THREE.Mesh {
    return this.quads.mesh;
  }

  /** `digit` below zero leaves the place empty. */
  private pickDigit(quad: number, digit: number): void {
    if (digit < 0) this.quads.pick(quad, ATLAS.width - 8, ATLAS.height - 8, 4, 4);
    else this.quads.pick(quad, ATLAS.face + digit * ATLAS.digitW, 0, ATLAS.digitW, ATLAS.digitH);
  }

  show(speed: number, gear: number, transfer: number): void {
    if (speed !== this.speed) {
      this.speed = speed;
      this.pickDigit(QUAD.hundreds, speed > 99 ? Math.floor(speed / 100) % 10 : -1);
      this.pickDigit(QUAD.tens, speed > 9 ? Math.floor(speed / 10) % 10 : -1);
      this.pickDigit(QUAD.units, speed % 10);
    }
    if (gear !== this.gear) {
      this.gear = gear;
      if (gear > 0) this.pickDigit(QUAD.gear, gear);
      else this.quads.pick(QUAD.gear, ATLAS.face, ATLAS.digitH, ATLAS.digitW, ATLAS.digitH);
    }
    if (transfer !== this.transfer) {
      this.transfer = transfer;
      this.quads.pick(QUAD.transfer, ATLAS.face + transfer * ATLAS.modeW, 2 * ATLAS.digitH, ATLAS.modeW, ATLAS.modeH);
    }
  }
}

function buildNeedle(paint: THREE.Material, cap: THREE.Material): THREE.Group {
  const needle = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(-0.0015, -0.009);
  shape.lineTo(0.0015, -0.009);
  shape.lineTo(0.0006, DIAL_RADIUS * 0.86);
  shape.lineTo(-0.0006, DIAL_RADIUS * 0.86);
  const hand = new THREE.Mesh(new THREE.ShapeGeometry(shape), paint);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.0068, 0.0078, 0.005, 24).rotateX(Math.PI / 2), cap);
  hub.position.z = 0.0015;
  needle.add(hand, hub);
  return needle;
}

export class CabinGauges {
  /** Hangs from `ClusterMount`: x to the driver's right, z towards the driver. */
  readonly group = new THREE.Group();
  readonly tach: THREE.Group;
  readonly speedo: THREE.Group;
  private readonly display = new Display();

  constructor(redRpm: number | null) {
    this.group.rotation.y = Math.PI;
    const faces = dialFaces(redRpm);
    const paint = new THREE.MeshBasicMaterial({ color: 0xff6a35, toneMapped: false, fog: false });
    const cap = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.35, metalness: 0.4 });
    const needles = [-DIAL_X, DIAL_X].map((x, i) => {
      const face = new THREE.CircleGeometry(DIAL_RADIUS, 48);
      const uv = face.getAttribute('uv') as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (uv.getX(k) + i) / 2);
      const dial = new THREE.Mesh(face, faces);
      dial.position.set(x, 0, -0.001);
      const needle = buildNeedle(paint, cap);
      needle.position.set(x, 0, 0.003);
      this.group.add(dial, needle);
      return needle;
    });
    [this.tach, this.speedo] = needles;
    this.display.mesh.position.set(0, DISPLAY.y, DISPLAY.z);
    this.group.add(this.display.mesh);
    this.update(0, 0, 1, 0);
  }

  update(rpm: number, speedKph: number, gear: number, transfer: number): void {
    this.tach.rotation.z = -(ZERO + SWEEP * Math.min(1, rpm / TACH_MAX));
    this.speedo.rotation.z = -(ZERO + SWEEP * Math.min(1, speedKph / SPEEDO_MAX));
    this.display.show(Math.round(speedKph), gear, transfer);
  }
}

/** Still picture for the centre screen: four outlined tiles, as on the car. */
export function buildCentreScreen(): THREE.Mesh {
  const ctx = canvas(512, 304);
  ctx.fillStyle = '#07090b';
  ctx.fillRect(0, 0, 512, 304);
  ctx.lineWidth = 3;
  const tiles: Array<[string, string]> = [['Radio', '#c2572b'], ['Teléfono', '#5d9a3c'], ['Navegación', '#3f86b8'], ['Ajustes', '#b8962f']];
  tiles.forEach(([name, color], i) => {
    const x = 16 + (i % 2) * 244;
    const y = 16 + Math.floor(i / 2) * 140;
    ctx.strokeStyle = color;
    ctx.strokeRect(x, y, 236, 132);
    ctx.fillStyle = '#b9c0c4';
    ctx.font = `600 30px ${FONT}`;
    ctx.fillText(name, x + 118, y + 68);
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.212, 0.126), litMaterial(ctx));
  screen.rotation.y = Math.PI;
  screen.material.color.setScalar(0.8);
  return screen;
}
