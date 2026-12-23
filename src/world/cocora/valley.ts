import * as THREE from 'three';
import { COCORA_BOUND, hillsHeight, woodAt } from './route';

/** Everything beyond the driving area: one graded mesh out to the mountains. */
export function buildValley(material: THREE.Material): THREE.Mesh {
  const axis: number[] = [];
  const B = COCORA_BOUND;
  for (let v = -B; v <= B; v += 2) axis.push(v);
  // Cells grow with distance up to a size that still draws the far ridges.
  for (let v = B, step = 3; v < 3600; step = Math.min(38, step * 1.05)) { v += step; axis.push(v); axis.unshift(-v); }
  const n = axis.length, pos = new Float32Array(n * n * 3), splat = new Uint8Array(n * n * 4), extra = new Uint8Array(n * n * 4);
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
    const x = axis[i], z = axis[j];
    const inside = Math.abs(x) < B && Math.abs(z) < B;
    pos[k * 3] = x; pos[k * 3 + 1] = hillsHeight(x, z) - (inside ? 3 : 0); pos[k * 3 + 2] = z;
    extra[k * 4 + 1] = 255 * woodAt(x, pos[k * 3 + 1], z);
  }
  const index: number[] = [];
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    if (axis[i] >= -B && axis[i + 1] <= B && axis[j] >= -B && axis[j + 1] <= B) continue;
    const a = j * n + i, b = a + n;
    index.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('splat', new THREE.BufferAttribute(splat, 4, true));
  g.setAttribute('extra', new THREE.BufferAttribute(extra, 4, true));
  g.setIndex(index);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'cocora-valley';
  mesh.renderOrder = 1;
  return mesh;
}
