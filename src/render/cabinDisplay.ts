/**
 * Self-lit pictures inside the cabins (E2-S18, E2-S20): dial faces, screens and
 * printed signs read the same at noon and in the cloud forest. Each canvas is
 * painted once; frames only move texture coordinates when a value changes.
 */
import * as THREE from 'three';

export const FONT = "'Avenir Next', 'Segoe UI', Roboto, Arial, sans-serif";

export function canvas(width: number, height: number): CanvasRenderingContext2D {
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  const ctx = el.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas for the cabin instruments');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  return ctx;
}

export function litMaterial(ctx: CanvasRenderingContext2D): THREE.MeshBasicMaterial {
  const map = new THREE.CanvasTexture(ctx.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false });
}

/** Left, top, width and height; metres on the display, pixels on the picture. */
export type Box = readonly [x: number, y: number, w: number, h: number];

/** Rectangles of a display, each showing a chosen part of one picture. */
export class AtlasQuads {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly uv: THREE.BufferAttribute;

  /** `boxes`: places on the display, y down from its middle; later ones lie in front. */
  constructor(material: THREE.MeshBasicMaterial, private readonly width: number, private readonly height: number, boxes: readonly Box[]) {
    const position: number[] = [];
    const index: number[] = [];
    boxes.forEach(([x, y, w, h], quad) => {
      const z = quad === 0 ? 0 : 0.0003;
      position.push(x, -y, z, x + w, -y, z, x, -y - h, z, x + w, -y - h, z);
      const v = quad * 4;
      index.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    });
    const geometry = new THREE.BufferGeometry();
    this.uv = new THREE.BufferAttribute(new Float32Array(boxes.length * 8), 2);
    this.uv.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', this.uv);
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, material);
  }

  /** Shows this part of the picture [px] in a rectangle. */
  pick(quad: number, x: number, y: number, w: number, h: number): void {
    const u0 = x / this.width;
    const u1 = (x + w) / this.width;
    const v0 = 1 - y / this.height;
    const v1 = 1 - (y + h) / this.height;
    const at = quad * 4;
    this.uv.setXY(at, u0, v0);
    this.uv.setXY(at + 1, u1, v0);
    this.uv.setXY(at + 2, u0, v1);
    this.uv.setXY(at + 3, u1, v1);
    this.uv.needsUpdate = true;
  }
}

/** Words, or an SVG path on a 24 x 24 grid, and where they go on the sheet [px]. */
type Sign = [what: string, x: number, y: number, w: number, h: number, colour: string];
const PATH = /^M[\d.]/;

/** Paints the sheet of a mesh of printed signs, whose list travels with its node. */
export function printSigns(mesh: THREE.Mesh): void {
  const { labels, sheet } = mesh.userData as { labels: string; sheet: number };
  const ctx = canvas(sheet, sheet);
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const [what, x, y, w, h, colour] of JSON.parse(labels) as Sign[]) {
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.fillStyle = ctx.strokeStyle = colour;
    if (PATH.test(what)) {
      ctx.scale(w / 24, h / 24);
      ctx.translate(-12, -12);
      ctx.lineWidth = 1.7;
      ctx.stroke(new Path2D(what));
    } else {
      const lines = what.split('\n');
      const step = h / lines.length;
      ctx.font = `600 100px ${FONT}`;
      const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
      ctx.font = `600 ${Math.min(step * 0.98, (100 * w) / widest)}px ${FONT}`;
      lines.forEach((line, i) => ctx.fillText(line, 0, (i - (lines.length - 1) / 2) * step));
    }
    ctx.restore();
  }
  (mesh.material as THREE.Material).dispose();
  const print = litMaterial(ctx);
  print.map!.flipY = false; // glTF counts its pictures from the top
  print.transparent = true;
  print.depthWrite = false;
  print.color.setScalar(0.62);
  mesh.material = print;
}
