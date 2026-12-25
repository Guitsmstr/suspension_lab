/**
 * Digital instruments of the Prado (E2-S20 R9), after the car's 7-inch display:
 * a round tachometer with the speed, the selector position and the drive mode
 * inside. Both pictures are painted once; frames turn the pointer and pick
 * digits.
 * The game burns no fuel and starts with a warm engine, so both side gauges
 * stand still.
 */
import * as THREE from 'three';
import { AtlasQuads, type Box, canvas, FONT, litMaterial } from './cabinDisplay';

const SIZE = { width: 0.25, height: 0.095 };
const FACE = { width: 1024, height: 389 };
/** Rows of digits, of selector letters and gears, and of drive modes. */
const ATLAS = { width: 1024, height: 256, digit: 76, digitH: 110, gear: 46, gearH: 62, mode: 300, modeH: 66 };
const ROW = { digits: 0, gears: 116, modes: 184 };
const BLANK = [ATLAS.width - 6, 4, 2, 2] as const;
const CENTRE = { x: 512, y: 214 };
const RADIUS = 172;
const TACH_MAX = 6000;
/** Clockwise from the top [rad]. */
const ZERO = (-128 * Math.PI) / 180;
const SWEEP = (256 * Math.PI) / 180;
const MODE_COLOUR = ['#e8f1f8', '#ffb21a', '#ffb21a'];

const angleOf = (rpm: number): number => ZERO + SWEEP * Math.min(1, rpm / TACH_MAX);

function paintFace(redRpm: number | null): THREE.MeshBasicMaterial {
  const { width, height } = FACE;
  const ctx = canvas(width, height);
  ctx.fillStyle = '#040507';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(CENTRE.x, CENTRE.y);
  const up = -Math.PI / 2;
  const glow = ctx.createRadialGradient(0, 0, RADIUS * 0.45, 0, 0, RADIUS);
  glow.addColorStop(0, 'rgba(24, 70, 170, 0)');
  glow.addColorStop(1, 'rgba(46, 112, 232, 0.85)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, RADIUS, up - 1.75, up + 1.75);
  ctx.fill();
  const ring = (from: number, to: number, colour: string, line: number, r = RADIUS): void => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = line;
    ctx.beginPath();
    ctx.arc(0, 0, r, up + angleOf(from), up + angleOf(to));
    ctx.stroke();
  };
  ring(0, TACH_MAX, '#dfe9f5', 5);
  if (redRpm !== null) ring(redRpm, TACH_MAX, '#ff4326', 9, RADIUS - 2);
  ctx.fillStyle = '#ffffff';
  ctx.font = `500 34px ${FONT}`;
  for (let k = 0; k <= 6; k++) {
    const a = up + angleOf(k * 1000);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * RADIUS * 0.92, Math.sin(a) * RADIUS * 0.92);
    ctx.lineTo(Math.cos(a) * RADIUS, Math.sin(a) * RADIUS);
    ctx.stroke();
    ctx.fillText(String(k), Math.cos(a) * RADIUS * 0.78, Math.sin(a) * RADIUS * 0.78);
  }
  ctx.restore();

  ctx.fillStyle = '#c3ccd4';
  ctx.font = `500 21px ${FONT}`;
  ctx.fillText('km/h', CENTRE.x, 210);
  ctx.fillText('×1000 rpm', 676, 352);
  for (const side of [-1, 1]) ctx.fillRect(CENTRE.x + side * 64 - 28, 209, 56, 2);
  // Side gauges: temperature at its working mark, a full tank.
  ctx.font = `600 25px ${FONT}`;
  const scale = (x: number, top: string, bottom: string): void => {
    ctx.fillStyle = ctx.strokeStyle = '#c3ccd4';
    ctx.fillText(top, x, 132);
    ctx.fillText(bottom, x, 282);
  };
  scale(118, 'H', 'C');
  scale(860, 'F', 'E');
  ctx.strokeStyle = '#8c959d';
  ctx.lineWidth = 3;
  ctx.strokeRect(138, 128, 14, 158);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(134, 200, 22, 9);
  for (let k = 0; k < 8; k++) ctx.fillRect(886, 126 + k * 21, 30, 13);
  return litMaterial(ctx);
}

function paintAtlas(modes: readonly string[]): THREE.MeshBasicMaterial {
  const { width, height, digit, digitH, gear, gearH, mode, modeH } = ATLAS;
  const ctx = canvas(width, height);
  ctx.fillStyle = '#ffffff';
  ctx.font = `500 112px ${FONT}`;
  for (let d = 0; d < 10; d++) ctx.fillText(String(d), (d + 0.5) * digit, ROW.digits + digitH / 2 + 6);
  ctx.font = `600 56px ${FONT}`;
  ['R', 'D', '1', '2', '3', '4', '5', '6', '7', '8'].forEach((c, i) => ctx.fillText(c, (i + 0.5) * gear, ROW.gears + gearH / 2 + 3));
  ctx.font = `700 46px ${FONT}`;
  modes.forEach((name, i) => {
    ctx.fillStyle = MODE_COLOUR[i];
    ctx.fillText(name, (i + 0.5) * mode, ROW.modes + modeH / 2 + 3);
  });
  const material = litMaterial(ctx);
  material.transparent = true;
  material.depthWrite = false;
  return material;
}

/** The five places hold one to three digits, always centred. */
const PLACES = [-1, -0.5, 0, 0.5, 1];
const QUAD = { digits: 0, letter: 5, gear: 6, mode: 7 } as const;

export class PradoCluster {
  /** Hangs from `ClusterMount`: x to the driver's right, z towards the driver. */
  readonly group = new THREE.Group();
  readonly pointer = new THREE.Group();
  /** Values on show, for the automatic checks. */
  readonly shown = { speed: -1, gear: -1, mode: -1 };
  private readonly quads: AtlasQuads;

  constructor(redRpm: number | null, modes: readonly string[]) {
    const { digit, digitH, gear, gearH, mode, modeH } = ATLAS;
    const px = SIZE.width / FACE.width;
    const place = (x: number, y: number, w: number, h: number): Box => [(x - FACE.width / 2) * px, (y - FACE.height / 2) * px, w * px, h * px];
    const { x } = CENTRE;
    this.quads = new AtlasQuads(paintAtlas(modes), ATLAS.width, ATLAS.height, [
      ...PLACES.map((k) => place(x + k * 62 - digit / 2, 92, digit, digitH)),
      place(x - gear + 5, 226, gear, gearH),
      place(x - 5, 226, gear, gearH),
      place(x - mode / 2, 298, mode, modeH),
    ]);
    this.quads.mesh.position.z = 0.0006;
    this.pointer.add(buildPointer(px));
    this.pointer.position.set((CENTRE.x - FACE.width / 2) * px, (FACE.height / 2 - CENTRE.y) * px, 0.0004);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(SIZE.width, SIZE.height), paintFace(redRpm));
    this.group.add(face, this.pointer, this.quads.mesh);
    this.group.rotation.y = Math.PI;
    this.update(0, 0, 1, 0);
  }

  update(rpm: number, speedKph: number, gear: number, mode: number): void {
    this.pointer.rotation.z = -angleOf(rpm);
    const { shown } = this;
    const speed = Math.round(speedKph);
    if (speed !== shown.speed) {
      shown.speed = speed;
      const count = speed > 99 ? 3 : speed > 9 ? 2 : 1;
      for (let i = 0; i < PLACES.length; i++) {
        const at = PLACES[i] + (count - 1) / 2; // place counted from the first digit
        const digit = at >= 0 && at < count && Number.isInteger(at) ? Math.floor(speed / 10 ** (count - 1 - at)) % 10 : -1;
        if (digit < 0) this.quads.pick(QUAD.digits + i, ...BLANK);
        else this.quads.pick(QUAD.digits + i, digit * ATLAS.digit, ROW.digits, ATLAS.digit, ATLAS.digitH);
      }
    }
    if (gear !== shown.gear) {
      shown.gear = gear;
      this.quads.pick(QUAD.letter, (gear === 0 ? 0 : 1) * ATLAS.gear, ROW.gears, ATLAS.gear, ATLAS.gearH);
      if (gear === 0) this.quads.pick(QUAD.gear, ...BLANK);
      else this.quads.pick(QUAD.gear, (gear + 1) * ATLAS.gear, ROW.gears, ATLAS.gear, ATLAS.gearH);
    }
    if (mode !== shown.mode) {
      shown.mode = mode;
      this.quads.pick(QUAD.mode, mode * ATLAS.mode, ROW.modes, ATLAS.mode, ATLAS.modeH);
    }
  }
}

/** White pointer at the rim, with the light it trails behind it. */
function buildPointer(px: number): THREE.Group {
  const [inner, outer] = [RADIUS * 0.7 * px, RADIUS * 0.985 * px];
  const trail = new THREE.RingGeometry(inner, outer, 12, 1, Math.PI / 2, 0.5);
  const place = trail.getAttribute('position');
  const colour = new Float32Array(place.count * 4);
  for (let i = 0; i < place.count; i++) {
    const behind = (Math.atan2(place.getY(i), place.getX(i)) - Math.PI / 2) / 0.5;
    colour.set([0.55, 0.78, 1, 0.75 * (1 - behind) ** 2], i * 4);
  }
  trail.setAttribute('color', new THREE.BufferAttribute(colour, 4));
  const light = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, fog: false });
  const hand = new THREE.Mesh(new THREE.PlaneGeometry(5 * px, outer - inner), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false }));
  hand.position.set(0, (inner + outer) / 2, 0.0002);
  const pointer = new THREE.Group();
  pointer.add(new THREE.Mesh(trail, light), hand);
  return pointer;
}
