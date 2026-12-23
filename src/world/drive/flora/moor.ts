import * as THREE from 'three';
import { rng } from '../../cocora/foliage';
import { cellUv } from './atlas';
import { GOLDEN, Weave, aim, dim, type Detail, type Rgb } from './weave';

/** What grows between the frailejones: tussock grass, hard cushions and wiry shrubs. */

const at = new THREE.Vector3(), way = new THREE.Vector3(), face = new THREE.Vector3(), normal = new THREE.Vector3();

/** Tussock of pajonal, Calamagrostis: a fountain of wiry leaves about 0.8 m tall. */
export function tussock(seed: number, detail: Detail, reduced = false): THREE.BufferGeometry {
  const rand = rng(seed ^ 0x7a55), w = new Weave();
  if (detail === 'mid') {
    // Three crossed pictures of a whole tussock, leaning out a little.
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI + rand() * 0.3;
      way.set(Math.cos(a + 1.57) * 0.12 * (i % 2 ? 1 : -1), 1, Math.sin(a + 1.57) * 0.12 * (i % 2 ? 1 : -1));
      face.set(Math.cos(a + 1.57), 0, Math.sin(a + 1.57));
      normal.set(0, 1, 0);
      w.leaf({ cell: i % 2 ? 'clump1' : 'clump0', at: at.set(0, -0.06, 0), way, face, length: 0.98, width: 1.12, segments: 1, root: [0.60, 0.62, 0.48], tip: [1.02, 1.08, 0.84], normal, sway: 0.01, flutter: 0.05, through: 0.5 });
    }
    return w.build();
  }
  const count = reduced ? 20 : 34;
  for (let i = 0; i < count; i++) {
    const k = i / (count - 1), turn = i * GOLDEN + rand() * 0.5, tilt = 0.06 + 0.92 * k ** 0.75 + 0.14 * rand(), length = (0.86 - 0.16 * k) * (0.85 + 0.3 * rand());
    aim(turn, tilt, way, face);
    at.set(Math.cos(turn) * 0.07 * k, -0.05, Math.sin(turn) * 0.07 * k);
    // The whole tussock shades as one round body.
    normal.copy(way).multiplyScalar(0.55).add(face.clone().multiplyScalar(0.35)).setY(normal.y + 0.45).normalize();
    // The outer leaves are last year's.
    const tone: Rgb = k > 0.62 ? [1.04, 0.98, 0.76] : [0.90, 1.0, 0.74], light = 0.82 + 0.3 * rand();
    w.leaf({ cell: i % 2 ? 'blades1' : 'blades0', at, way, face, length, width: 0.24 + 0.10 * k, segments: reduced ? 2 : 3, curl: 0.35 + 0.85 * k ** 1.6 + 0.35 * rand(), root: dim(tone, light * 0.42), tip: dim(tone, light), normal, sway: 0.01, flutter: 0.075, through: 0.55 });
  }
  return w.build();
}

/** Side of the cushion tile [m]. */
const ROSETTES = 0.4;

/** Hard cushion plant: round lobes grown into each other, about a metre wide and 0.25 m high. */
export function cushion(seed: number, detail: Detail, reduced = false): THREE.BufferGeometry {
  const rand = rng(seed ^ 0xc054), w = new Weave(), [u0, v0, du, dv] = cellUv('cushion');
  const lobes = Array.from({ length: 9 }, (_, i) => {
    const r = i ? 0.16 + 0.26 * rand() : 0.05, a = i * GOLDEN + rand();
    return [Math.cos(a) * r, Math.sin(a) * r, 0.17 + 0.09 * rand(), 0.26 - 0.32 * r + 0.05 * rand()];
  });
  const height = (x: number, z: number): number => {
    let h = -0.10;
    for (const [cx, cz, r, top] of lobes) {
      const d2 = ((x - cx) ** 2 + (z - cz) ** 2) / (r * r);
      if (d2 < 1.6) h = Math.max(h, top * Math.sqrt(Math.max(0, 1 - d2)) - Math.max(0, d2 - 0.9) * 0.4);
    }
    return h;
  };
  // Fine enough for the creases between lobes. The tile turns over instead of wrapping, which the atlas could not do,
  // and runs on down the flanks.
  const step = detail === 'mid' ? 0.2 : reduced ? 0.1 : 0.0667, n = Math.round(0.6 / step), fold = (v: number, far: number): number => {
    const t = Math.abs(v * far) / ROSETTES % 2;
    return t > 1 ? 2 - t : t;
  };
  const rows: number[][] = [];
  for (let j = -n; j <= n; j++) {
    rows.push([]);
    for (let i = -n; i <= n; i++) {
      const x = i * step, z = j * step, h = height(x, z), e = 0.03;
      normal.set(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
      // Creases and the rim on the ground hold the shade.
      const around = (height(x - 0.09, z) + height(x + 0.09, z) + height(x, z - 0.09) + height(x, z + 0.09)) / 4;
      const along = 1 + (0.24 - h) / Math.max(0.12, Math.hypot(x, z));
      const lit = Math.min(1.15, Math.max(0.35, 0.85 + (h - around) * 5 + Math.min(0, h - 0.06) * 3));
      rows[j + n].push(w.vertex(at.set(x, h, z), normal, u0 + du * fold(x, along), v0 + dv * fold(z, along), [lit * 1.55, lit * 1.5, lit * 1.2], {}));
    }
  }
  for (let j = 0; j < 2 * n; j++) for (let i = 0; i < 2 * n; i++) {
    const [a, b, c, d] = [rows[j][i], rows[j][i + 1], rows[j + 1][i], rows[j + 1][i + 1]];
    const x = (i - n) * step, z = (j - n) * step;
    if (Math.max(height(x, z), height(x + step, z), height(x, z + step), height(x + step, z + step)) > -0.06) w.join(a, c, b, b, c, d);
  }
  return w.build();
}

/** Chite, Hypericum laricifolium: wiry red stems packed with needles; odd seeds flower yellow. */
export function chite(seed: number, detail: Detail, reduced = false): THREE.BufferGeometry {
  const rand = rng(seed ^ 0xc417e), w = new Weave(), near = detail === 'near', count = near ? (reduced ? 11 : 19) : 5;
  for (let i = 0; i < count; i++) {
    const k = i / (count - 1), turn = i * GOLDEN + rand() * 0.5, tilt = 0.05 + 0.80 * k + 0.12 * rand(), length = (near ? 1.08 : 1.22) * (1 - 0.30 * k) * (0.85 + 0.25 * rand());
    aim(turn, tilt, way, face);
    at.set(Math.cos(turn) * 0.10 * k, -0.06 + 0.16 * (1 - k) * rand(), Math.sin(turn) * 0.10 * k);
    normal.copy(way).setY(way.y * 0.6 + 0.45).normalize();
    const light = 0.80 + 0.35 * rand();
    w.leaf({
      cell: seed & 1 && i % 3 ? 'sprig1' : 'sprig0', at, way, face: face.applyAxisAngle(way, (rand() - 0.5) * 1.6), length, width: length * 0.55 * (near ? 1 : 1.7), segments: near ? 2 : 1,
      fold: near ? 0.16 : 0, curl: 0.15 - 0.4 * rand(), root: dim([1, 1, 1], light * 0.45), tip: dim([1.05, 1.05, 1], light), normal, sway: 0.02, flutter: 0.03, through: 0.5,
    });
  }
  return w.build();
}
