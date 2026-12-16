import * as THREE from 'three';
import { COCORA_BOUND, PATCHES, ROUTE_LENGTH, routePoint, type RoutePoint } from './route';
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

/** Cold placement only. Include both ends; the 0.2 m guard below covers
 * the largest centerline and width variation between adjacent samples. */
function routeSamples(): RoutePoint[] {
  return Array.from({ length: Math.ceil(ROUTE_LENGTH * 4) + 1 }, (_, i) =>
    routePoint(i * 0.25, 0, { x: 0, z: 0, yaw: 0, halfWidth: 0 }));
}

function clearance(x: number, z: number, route: RoutePoint[]): number {
  let best = Infinity;
  for (const p of route) {
    const d = Math.hypot(x - p.x, z - p.z) - p.halfWidth;
    if (d < best) best = d;
  }
  return best - 0.2;
}

/**
 * Original cloud-forest dressing: Quindío wax palms, mossy rocks and fern
 * clumps, weathered posts and river cobbles. Each repeated shape is batched by
 * material. Purely visual; nothing here feeds the physics sampler.
 */
export function buildCocoraScenery(terrain: CocoraTerrain, reduced: boolean, seed = 0xc0c0a): THREE.Group {
  const group = new THREE.Group();
  group.name = 'cocora-scenery';
  let rand = rng(seed);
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

  // Keep both the near grove and the distant palm silhouettes on mobile.
  const palms = [...place(reduced ? 18 : 42, 6, 32), ...place(reduced ? 27 : 68, 32, Infinity)];
  rand = rng(seed ^ 0x995f);
  const trunkGeo = new THREE.CylinderGeometry(0.13, 0.27, 1, reduced ? 5 : 8, 1, true).translate(0, 0.5, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c2, roughness: 0.9 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palms.length);
  trunks.name = 'wax-palm-trunks';
  const frondGeo = buildCrownGeometry(reduced ? 7 : 12, reduced ? 3 : 5);
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x3f5a2c, roughness: 0.85, side: THREE.DoubleSide });
  const crowns = new THREE.InstancedMesh(frondGeo, frondMat, palms.length);
  crowns.name = 'wax-palm-crowns';
  const tip = new THREE.Vector3();
  palms.forEach(([x, y, z], i) => {
    const h = 13 + rand() * 21;
    const lean = (rand() - 0.5) * 0.08;
    stamp.position.set(x, y - 0.2, z);
    stamp.rotation.set(lean, rand() * Math.PI * 2, lean * 0.7);
    stamp.scale.set(1, h, 1);
    stamp.updateMatrix();
    trunks.setMatrixAt(i, stamp.matrix);
    stamp.position.copy(tip.set(0, 1, 0).applyMatrix4(stamp.matrix));
    stamp.scale.setScalar(0.85 + rand() * 0.4);
    stamp.updateMatrix();
    crowns.setMatrixAt(i, stamp.matrix);
  });
  trunks.castShadow = crowns.castShadow = !reduced;
  group.add(trunks, crowns);

  // --- Mossy rocks near (but outside) the corridor. ---
  rand = rng(seed ^ 0xb3d0);
  const rocks = place(reduced ? 40 : 90, 2.2, 26);
  const rockGeo = new THREE.IcosahedronGeometry(1, reduced ? 0 : 1);
  const rockPos = rockGeo.getAttribute('position');
  const rockColors = [];
  const slate = new THREE.Color(0x51544a), moss = new THREE.Color(0x839057), tint = new THREE.Color();
  for (let i = 0; i < rockPos.count; i++) {
    tint.copy(slate).lerp(moss, THREE.MathUtils.smoothstep(rockPos.getY(i) + 0.23 * rockPos.getX(i), -0.2, 0.68));
    rockColors.push(tint.r, tint.g, tint.b);
  }
  rockGeo.setAttribute('color', new THREE.Float32BufferAttribute(rockColors, 3));
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
  rockMesh.name = 'mossy-rocks';
  rand = rng(seed ^ 0xf418);
  rocks.forEach(([x, y, z], i) => {
    const s = 0.3 + rand() * 0.9;
    stamp.position.set(x, y + s * 0.15, z);
    stamp.rotation.set(rand() * 0.33, rand() * 6, rand() * 0.33);
    stamp.scale.set(s * (0.8 + rand() * 0.6), s * (0.5 + rand() * 0.3), s * (0.8 + rand() * 0.6));
    stamp.updateMatrix();
    rockMesh.setMatrixAt(i, stamp.matrix);
  });
  rockMesh.castShadow = !reduced;
  rockMesh.receiveShadow = true;
  group.add(rockMesh);

  // --- Fern / grass clumps for ground cover. ---
  rand = rng(seed ^ 0x3bec);
  const ferns = place(reduced ? 120 : 380, 1.2, 38);
  const fernGeo = buildCrownGeometry(reduced ? 4 : 7, reduced ? 2 : 3).scale(0.22, 0.41, 0.22).translate(0, 0.55, 0);
  const fernMat = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide });
  const fernMesh = new THREE.InstancedMesh(fernGeo, fernMat, ferns.length);
  fernMesh.name = 'fern-clumps';
  rand = rng(seed ^ 0xe5a);
  ferns.forEach(([x, y, z], i) => {
    const s = 0.6 + rand() * 0.9;
    stamp.position.set(x, y - 0.05, z);
    stamp.rotation.set(0, rand() * 6, 0);
    stamp.scale.set(s, s * (0.7 + rand() * 0.6), s);
    stamp.updateMatrix();
    fernMesh.setMatrixAt(i, stamp.matrix);
    fernMesh.setColorAt(i, tint.setHSL(0.23 + rand() * 0.06, 0.45, 0.19 + rand() * 0.11, THREE.SRGBColorSpace));
  });
  group.add(fernMesh);

  const p: RoutePoint = { x: 0, z: 0, yaw: 0, halfWidth: 0 };
  const fence = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.072, 0.105, 1, 5),
    new THREE.MeshStandardMaterial({ color: 0x82644e, roughness: 1 }), 52);
  fence.name = 'weathered-fence-posts';
  fence.count = 0;
  fence.castShadow = !reduced;
  rand = rng(seed ^ 0xcb70);
  for (const [start, end, side] of [[8, 28, 1], [31, 46, -1], [62, 85, 1], [137, 155, 1], [158, 174, -1]]) {
    for (let s = start; s < end; s += reduced ? 3.9 : 2.6) {
      routePoint(s + rand() * 0.24, side * (3.05 + rand() * 0.2), p);
      if (clearance(p.x, p.z, route) < 0.42) continue;
      const h = 0.68 + rand() * 0.45;
      stamp.position.set(p.x, terrain.heightAt(p.x, p.z) + h / 2 - 0.10, p.z);
      stamp.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI, (rand() - 0.5) * 0.14);
      stamp.scale.set(1, h, 1);
      stamp.updateMatrix();
      fence.setMatrixAt(fence.count, stamp.matrix);
      fence.setColorAt(fence.count++, tint.setScalar(0.56 + rand() * 0.44));
    }
  }
  group.add(fence);

  // Raised cobbles frame the ford, but only the ground's vertex pigments
  // depict cobbles within the marked corridor (no false contact geometry).
  const cobbles = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ roughness: 0.82, flatShading: true }), 84);
  cobbles.name = 'ford-bank-cobbles';
  cobbles.count = 0;
  rand = rng(seed ^ 0x42dc);
  const ford = PATCHES[2];
  for (let i = 0; i < (reduced ? 36 : 84); i++) {
    const s = ford.start - 0.8 + rand() * (ford.end - ford.start + 1.6);
    routePoint(s, (i % 2 ? 1 : -1) * (2.85 + rand() * 1.5), p);
    const r = 0.12 + rand() * 0.38;
    if (clearance(p.x, p.z, route) < r * 1.35) continue;
    stamp.position.set(p.x, terrain.heightAt(p.x, p.z) - r * 0.1, p.z);
    stamp.rotation.set(0, rand() * Math.PI, 0);
    stamp.scale.set(r * 1.35, r * 0.54, r);
    stamp.updateMatrix();
    cobbles.setMatrixAt(cobbles.count, stamp.matrix);
    cobbles.setColorAt(cobbles.count++, tint.setHSL(0.11 + rand() * 0.28, 0.12, 0.40 + rand() * 0.18, THREE.SRGBColorSpace));
  }
  group.add(cobbles);
  return group;
}

/** Crown of drooping fronds as one merged, non-indexed geometry. */
function buildCrownGeometry(fronds: number, segs: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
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
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
