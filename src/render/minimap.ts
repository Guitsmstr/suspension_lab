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

  get openRoute(): boolean { return this.isOpen; }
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

  setRoute(points: readonly MapPoint[], width: number, open = true): void {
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

    // Coche: triángulo orientado según el avance.
    ctx.save();
    ctx.translate(mapX(x, ox, s), mapZ(z, oz, s));
    ctx.rotate(Math.atan2(hx, -hz));
    ctx.beginPath();
    const k = this.markerScale;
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
}
