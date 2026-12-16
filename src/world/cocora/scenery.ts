import * as THREE from 'three';
import { COCORA_BOUND, ROUTE_LENGTH, routePoint, type RoutePoint } from './route';
import type { CocoraTerrain } from './terrain';

/** Deterministic mulberry32 so placement is identical across visits. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Coarse route polyline used only to keep scenery off the marked corridor. */
function routeSamples(): RoutePoint[] {
  const out: RoutePoint[] = [];
  for (let s = 0; s <= ROUTE_LENGTH; s += 2) out.push(routePoint(s, 0, { x: 0, z: 0, yaw: 0, halfWidth: 0 }));
  return out;
}

function clearance(x: number, z: number, route: RoutePoint[]): number {
  let best = Infinity;
  for (const p of route) {
    const d = Math.hypot(x - p.x, z - p.z) - p.halfWidth;
    if (d < best) best = d;
  }
  return best;
}

/**
 * Original cloud-forest dressing: Quindío wax palms, mossy rocks and fern
 * clumps, all instanced (one draw call per kind). Purely visual; nothing here
 * feeds the physics sampler. `reduced` is the mobile tier.
 */
export function buildCocoraScenery(terrain: CocoraTerrain, reduced: boolean, seed = 0xc0c0a): THREE.Group {
  const group = new THREE.Group();
  group.name = 'cocora-scenery';
  const rand = rng(seed);
  const route = routeSamples();
  const stamp = new THREE.Object3D();
  const lim = COCORA_BOUND - 4;

  const place = (count: number, minClear: number, maxClear: number): [number, number, number][] => {
    const pts: [number, number, number][] = [];
    for (let tries = 0; pts.length < count && tries < count * 40; tries++) {
      const x = (rand() * 2 - 1) * lim;
      const z = (rand() * 2 - 1) * lim;
      const c = clearance(x, z, route);
      if (c < minClear || c > maxClear) continue;
      pts.push([x, terrain.heightAt(x, z), z]);
    }
    return pts;
  };

  // --- Wax palms: very tall pale trunk, ring scars, small dark crown. ---
  const palmCount = reduced ? 45 : 110;
  const palms = place(palmCount, 6, 999);
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1, 7, 1, true).translate(0, 0.5, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c2, roughness: 0.9 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palms.length);
  const frondGeo = buildCrownGeometry();
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x3f5a2c, roughness: 0.85, side: THREE.DoubleSide });
  const crowns = new THREE.InstancedMesh(frondGeo, frondMat, palms.length);
  palms.forEach(([x, y, z], i) => {
    const h = 18 + rand() * 22;
    const lean = (rand() - 0.5) * 0.06;
    stamp.position.set(x, y - 0.2, z);
    stamp.rotation.set(lean, rand() * Math.PI * 2, lean * 0.7);
    stamp.scale.set(1, h, 1);
    stamp.updateMatrix();
    trunks.setMatrixAt(i, stamp.matrix);
    stamp.position.set(x + Math.sin(lean * 0.7) * h * 0, y - 0.2 + h, z);
    stamp.scale.setScalar(0.85 + rand() * 0.4);
    stamp.updateMatrix();
    crowns.setMatrixAt(i, stamp.matrix);
  });
  trunks.castShadow = crowns.castShadow = !reduced;
  group.add(trunks, crowns);

  // --- Mossy rocks near (but outside) the corridor. ---
  const rocks = place(reduced ? 40 : 90, 2.2, 30);
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x5d6a4a, roughness: 1, flatShading: true });
  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
  rocks.forEach(([x, y, z], i) => {
    const s = 0.3 + rand() * 0.9;
    stamp.position.set(x, y + s * 0.15, z);
    stamp.rotation.set(rand() * 3, rand() * 6, rand() * 3);
    stamp.scale.set(s * (0.8 + rand() * 0.6), s * (0.5 + rand() * 0.3), s * (0.8 + rand() * 0.6));
    stamp.updateMatrix();
    rockMesh.setMatrixAt(i, stamp.matrix);
  });
  rockMesh.castShadow = !reduced;
  rockMesh.receiveShadow = true;
  group.add(rockMesh);

  // --- Fern / grass clumps for ground cover. ---
  const ferns = place(reduced ? 120 : 380, 1.8, 60);
  const fernGeo = new THREE.ConeGeometry(0.5, 0.7, 5, 1, true).translate(0, 0.35, 0);
  const fernMat = new THREE.MeshStandardMaterial({ color: 0x4f7a34, roughness: 1, side: THREE.DoubleSide });
  const fernMesh = new THREE.InstancedMesh(fernGeo, fernMat, ferns.length);
  const tint = new THREE.Color();
  ferns.forEach(([x, y, z], i) => {
    const s = 0.6 + rand() * 0.9;
    stamp.position.set(x, y - 0.05, z);
    stamp.rotation.set(0, rand() * 6, 0);
    stamp.scale.set(s, s * (0.7 + rand() * 0.6), s);
    stamp.updateMatrix();
    fernMesh.setMatrixAt(i, stamp.matrix);
    fernMesh.setColorAt(i, tint.setHSL(0.24 + rand() * 0.06, 0.45, 0.22 + rand() * 0.12));
  });
  group.add(fernMesh);

  return group;
}

/** Crown of drooping fronds as one merged, non-indexed geometry. */
function buildCrownGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const fronds = 12;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const segs = 4;
    let px = 0, py = 0;
    for (let k = 0; k < segs; k++) {
      const t0 = k / segs, t1 = (k + 1) / segs;
      const r0 = t0 * 3.2, r1 = t1 * 3.2;
      const y0 = 0.6 * t0 - 2.0 * t0 * t0, y1 = 0.6 * t1 - 2.0 * t1 * t1;
      const w0 = 0.35 * Math.sin(Math.PI * t0) + 0.05, w1 = 0.35 * Math.sin(Math.PI * t1) + 0.05;
      const ax = r0 * ca - w0 * sa, az = r0 * sa + w0 * ca;
      const bx = r0 * ca + w0 * sa, bz = r0 * sa - w0 * ca;
      const cx = r1 * ca - w1 * sa, cz = r1 * sa + w1 * ca;
      const dx = r1 * ca + w1 * sa, dz = r1 * sa - w1 * ca;
      pos.push(ax, y0, az, bx, y0, bz, cx, y1, cz, bx, y0, bz, dx, y1, dz, cx, y1, cz);
      px = r1; py = y1;
    }
    void px; void py;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
