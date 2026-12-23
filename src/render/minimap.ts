/**
 * Minimapa del circuito activo: cinta del trazado + posición y rumbo del
 * coche. Canvas 2D superpuesto (abajo a la derecha); el bucle de render lo
 * alimenta con la pose del vehículo y el circuito activo lo reencuadra.
 * Sin asignaciones por fotograma (solo números): dibujar 400 segmentos a
 * 60 fps es despreciable frente a la escena 3D.
 */
import type { TrialGate } from '../world/cocora/trialGeometry';
import { trackCenterline, type TrackDef } from '../world/track';

type MapPoint = Readonly<{ x: number; z: number }>;

const MAP_W = 320; // resolución interna (ver `<canvas id="minimap">`)
const MAP_H = 320;
const FRAME = 14; // margen interior [px]
/** Ground shown across the map that follows the car on a long loop [m], and the side of its overview [px]. */
const FOLLOW_SPAN = 520, OVERVIEW = 112;

/** Proyección mundo→mapa en X (pura, sin asignaciones). */
function mapX(wx: number, ox: number, s: number): number {
  return ox + wx * s;
}

/** Proyección mundo→mapa en Z (pura, sin asignaciones). */
function mapZ(wz: number, oz: number, s: number): number {
  return oz + wz * s;
}

export class Minimap {
  private readonly ctx: CanvasRenderingContext2D;
  private pts: readonly MapPoint[] = [];
  private isOpen = false;
  /** Car marker size; the PC map is drawn smaller on screen. */
  markerScale = 1;

  /** A long loop: the map follows the car and shows the whole loop small. */
  private loop: Path2D | null = null;

  get openRoute(): boolean { return this.isOpen; }
  get following(): boolean { return this.loop !== null; }
  private minX = 0;
  private maxX = 1;
  private minZ = 0;
  private maxZ = 1;
  private roadW = 8;

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Sin contexto 2D para el minimapa');
    this.ctx = ctx;
  }

  /** Recalcula el encuadre al cambiar de circuito (solo ahí asigna). */
  setTrack(def: TrackDef): void {
    const cl = trackCenterline(def, 400);
    this.setRoute(cl.map((p) => ({ x: p.x, z: p.z })), def.width, false);
  }

  setLoop(points: readonly MapPoint[]): void {
    this.setRoute(points, 0, false);
    const loop = this.loop = new Path2D();
    for (const p of points) loop.lineTo(p.x, p.z);
    loop.closePath();
  }

  setRoute(points: readonly MapPoint[], width: number, open = true): void {
    this.loop = null;
    this.pts = points;
    this.isOpen = open;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of this.pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const pad = 12; // aire alrededor del trazado [m]
    this.minX = minX - pad;
    this.maxX = maxX + pad;
    this.minZ = minZ - pad;
    this.maxZ = maxZ + pad;
    this.roadW = width;
  }

  /**
   * Dibuja trazado + coche. `hx,hz` = avance normalizado en el plano.
   * El canvas pone +z hacia abajo (norte arriba si el circuito mira a +z).
   */
  update(x: number, z: number, hx: number, hz: number, gate: TrialGate | null = null): void {
    const { ctx } = this;
    ctx.clearRect(0, 0, MAP_W, MAP_H);
    if (this.pts.length < 2) return;
    if (this.loop) {
      this.follow(this.loop, x, z, hx, hz);
      return;
    }

    const bw = Math.max(1, this.maxX - this.minX);
    const bh = Math.max(1, this.maxZ - this.minZ);
    const s = Math.min((MAP_W - 2 * FRAME) / bw, (MAP_H - 2 * FRAME) / bh);
    const ox = FRAME + (MAP_W - 2 * FRAME - bw * s) / 2 - this.minX * s;
    const oz = FRAME + (MAP_H - 2 * FRAME - bh * s) / 2 - this.minZ * s;

    // Legacy circuit ribbons close; the trial never draws a return leg.
    ctx.beginPath();
    ctx.moveTo(mapX(this.pts[0].x, ox, s), mapZ(this.pts[0].z, oz, s));
    for (let i = 1; i < this.pts.length; i++) ctx.lineTo(mapX(this.pts[i].x, ox, s), mapZ(this.pts[i].z, oz, s));
    if (!this.isOpen) ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(215, 224, 234, 0.8)';
    ctx.lineWidth = Math.max(2.5, this.roadW * s);
    ctx.stroke();

    // Salida (verde).
    ctx.beginPath();
    ctx.arc(mapX(this.pts[0].x, ox, s), mapZ(this.pts[0].z, oz, s), 4, 0, Math.PI * 2);
    ctx.fillStyle = '#4dd88a';
    ctx.fill();

    if (this.isOpen) {
      const finish = this.pts[this.pts.length - 1];
      ctx.beginPath();
      ctx.arc(mapX(finish.x, ox, s), mapZ(finish.z, oz, s), 4, 0, Math.PI * 2);
      ctx.fillStyle = '#f0e2ca';
      ctx.fill();
    }

    this.marker(mapX(x, ox, s), mapZ(z, oz, s), hx, hz, this.markerScale);

    // Next gate last: the car marker must not hide it.
    if (this.isOpen && gate) {
      const wx = gate.tz * gate.halfWidth;
      const wz = gate.tx * gate.halfWidth;
      ctx.beginPath();
      ctx.moveTo(mapX(gate.x - wx, ox, s), mapZ(gate.z + wz, oz, s));
      ctx.lineTo(mapX(gate.x + wx, ox, s), mapZ(gate.z - wz, oz, s));
      ctx.strokeStyle = '#ffc44d';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }

  /** Coche: triángulo orientado según el avance. */
  private marker(px: number, py: number, hx: number, hz: number, k: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.atan2(hx, -hz));
    ctx.beginPath();
    ctx.moveTo(0, -8 * k);
    ctx.lineTo(5.5 * k, 6 * k);
    ctx.lineTo(-5.5 * k, 6 * k);
    ctx.closePath();
    ctx.fillStyle = '#ffb454';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.stroke();
    ctx.restore();
  }

  /** North up: the trail around the car, and the whole loop in the top left corner. */
  private follow(loop: Path2D, x: number, z: number, hx: number, hz: number): void {
    const { ctx } = this;
    const near = MAP_W / FOLLOW_SPAN;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(215, 224, 234, 0.85)';
    ctx.setTransform(near, 0, 0, near, MAP_W / 2 - x * near, MAP_H / 2 - z * near);
    ctx.lineWidth = 7 / near;
    ctx.stroke(loop);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.marker(MAP_W / 2, MAP_H / 2, hx, hz, this.markerScale);

    ctx.fillStyle = 'rgba(8, 10, 7, 0.82)';
    ctx.fillRect(0, 0, OVERVIEW, OVERVIEW);
    const far = (OVERVIEW - 16) / Math.max(this.maxX - this.minX, this.maxZ - this.minZ);
    const ox = (OVERVIEW - (this.minX + this.maxX) * far) / 2, oz = (OVERVIEW - (this.minZ + this.maxZ) * far) / 2;
    ctx.setTransform(far, 0, 0, far, ox, oz);
    ctx.lineWidth = 2.5 / far;
    ctx.stroke(loop);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.arc(mapX(x, ox, far), mapZ(z, oz, far), 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffb454';
    ctx.fill();
  }
}
