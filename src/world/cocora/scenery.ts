import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SUN, breathe } from './air';
import { buildBillboards, foliage, palmCrown, rng, treeGeometry, trunkGeometry } from './foliage';
import type { Occluder } from './shade';
import { CASCADE, cascadeRocks, shoreReach } from './stream';
import { cocoraTexture } from './textures';
import { COCORA_BOUND, ROUTE_LENGTH, STREAM_X, approachDistance, forestAt, hillsHeight, routePoint, streamDistance, streamZ, woodAt, type RoutePoint } from './route';
import type { CocoraTerrain } from './terrain';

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
 * material. Purely visual; nothing here feeds the physics sampler. What stands
 * on the ground is reported in `occluders` for its still shade.
 */
export function buildCocoraScenery(terrain: CocoraTerrain, reduced: boolean, seed = 0xc0c0a, occluders: Occluder[] = []): THREE.Group {
  const group = new THREE.Group();
  group.name = 'cocora-scenery';
  let rand = rng(seed);
  const route = routeSamples();
  const stamp = new THREE.Object3D();
  const tint = new THREE.Color();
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

  // --- Wax palms: loose groves in the pasture, thinning into the mist. ---
  const palms: [number, number, number, number][] = [];
  rand = rng(seed ^ 0x995f);
  const nPalms = reduced ? 150 : 400;
  for (let tries = 0; palms.length < nPalms && tries < nPalms * 60; tries++) {
    const r = 8 + 640 * rand() ** 1.15, a = rand() * Math.PI * 2;
    const x = 9 + Math.cos(a) * r, z = -28 + Math.sin(a) * r * 1.15;
    const grove = (Math.sin(x * 0.045 + 1.3) * Math.cos(z * 0.038) + 1) / 2;
    if (rand() > 0.10 + grove ** 2 || forestAt(x, z) > 0.45) continue;
    if (Math.max(Math.abs(x), Math.abs(z)) < 100 && clearance(x, z, route) < 4.6) continue;
    if (x > STREAM_X[0] && x < STREAM_X[1] && streamDistance(x, z) < 6 || hidesCascade(x, z)) continue;
    palms.push([x, hillsHeight(x, z), z, r]);
  }
  // Nearest first, so distant palms can use the light crown.
  palms.sort((a, b) => a[3] - b[3]);
  const split = Math.min(palms.length, reduced ? 16 : 60);
  const bark = breathe(new THREE.MeshStandardMaterial({ map: cocoraTexture('bark_c'), normalMap: cocoraTexture('bark_n', false), color: 0xc9cfd0, roughness: 0.92 }));
  const frondMat = foliage('frond', 0.13);
  const levels: [string, THREE.BufferGeometry, THREE.BufferGeometry, number, number][] = [
    ['near', trunkGeometry(reduced ? 7 : 12, 6), palmCrown(reduced ? 14 : 24, reduced ? 4 : 7, true, seed), 0, split],
    ['far', trunkGeometry(5, 1), palmCrown(reduced ? 9 : 12, 3, false, seed), split, palms.length],
  ];
  rand = rng(seed ^ 0x51d2);
  for (const [name, trunkGeo, crownGeo, from, to] of levels) {
    const trunks = new THREE.InstancedMesh(trunkGeo, bark, to - from), crowns = new THREE.InstancedMesh(crownGeo, frondMat, to - from);
    trunks.name = `wax-palm-trunks-${name}`; crowns.name = `wax-palm-crowns-${name}`;
    for (let i = from; i < to; i++) {
      const [x, y, z] = palms[i];
      const h = rand() < 0.16 ? 5 + rand() * 8 : 17 + rand() * 23, girth = 0.8 + rand() * 0.45, lean = (rand() - 0.5) * 0.07;
      stamp.position.set(x, y - 0.3, z);
      stamp.rotation.set(lean, rand() * 6.28, lean * 0.7);
      stamp.scale.set(girth, h, girth);
      stamp.updateMatrix();
      trunks.setMatrixAt(i - from, stamp.matrix);
      trunks.setColorAt(i - from, tint.setScalar(0.72 + rand() * 0.38));
      stamp.position.copy(new THREE.Vector3(0, 1, 0).applyMatrix4(stamp.matrix));
      const crown = 0.85 + rand() * 0.35;
      stamp.scale.setScalar(crown);
      stamp.updateMatrix();
      occluders.push({ x, z, height: h, spread: crown, kind: 'palm' });
      crowns.setMatrixAt(i - from, stamp.matrix);
      crowns.setColorAt(i - from, tint.setHSL(0.17 + rand() * 0.06, 0.16, 0.62 + rand() * 0.25));
    }
    trunks.castShadow = crowns.castShadow = !reduced && name === 'near';
    trunks.receiveShadow = true;
    trunks.computeBoundingSphere(); crowns.computeBoundingSphere();
    group.add(trunks, crowns);
  }

  // --- Native trees and shrubs: ravines, stream banks, forest edge. ---
  const leafMat = foliage('leaves', 0.05);
  const wood = breathe(new THREE.MeshStandardMaterial({ map: cocoraTexture('bark_c'), color: 0x5d4f41, roughness: 1 }));
  const kinds = [treeGeometry(seed, reduced ? 160 : 380, 'round'), treeGeometry(seed + 1, reduced ? 120 : 270, 'tall'), treeGeometry(seed + 2, reduced ? 38 : 74, 'shrub')];
  const spots: [number, number, number, number, number][][] = [[], [], []];
  rand = rng(seed ^ 0x7e1);
  for (let tries = 0; tries < (reduced ? 4500 : 12000); tries++) {
    const x = 10 + (rand() * 2 - 1) * TREE_REACH, z = -20 + (rand() * 2 - 1) * TREE_REACH;
    const inside = Math.max(Math.abs(x), Math.abs(z)) < 104;
    const c = inside ? clearance(x, z, route) : 99;
    const sd = x > STREAM_X[0] - 40 && x < STREAM_X[1] + 8 ? streamDistance(x, z) : 99;
    const want = Math.max(forestAt(x, z) * 0.9, sd > 6.5 && sd < 17 ? 0.75 : 0, 0.016);
    const roll = rand();
    if (c < 5.5 || sd < 6 || rand() > want) continue;
    const kind = c < 10 || roll < 0.45 ? 2 : roll < 0.8 ? 0 : 1;
    if (approachDistance(x, z) < 2.4 || hidesCascade(x, z) && (kind !== 2 || x < CASCADE.x + 9)) continue;
    if (spots[kind].length < (reduced ? [40, 20, 90] : [130, 60, 300])[kind]) spots[kind].push([x, hillsHeight(x, z), z, rand(), rand()]);
  }
  kinds.forEach(({ leaf, trunk }, k) => {
    const n = spots[k].length;
    if (!n) return;
    const leaves = new THREE.InstancedMesh(leaf, leafMat, n), stems = trunk ? new THREE.InstancedMesh(trunk, wood, n) : null;
    leaves.name = `trees-${k}`; if (stems) stems.name = `tree-stems-${k}`;
    spots[k].forEach(([x, y, z, u, v], i) => {
      const s = k === 2 ? 0.7 + u * 0.9 : 0.75 + u * 0.6;
      stamp.position.set(x, y - 0.15, z); stamp.rotation.set(0, v * 6.28, 0); stamp.scale.set(s, s * (0.85 + v * 0.35), s); stamp.updateMatrix();
      leaves.setMatrixAt(i, stamp.matrix); stems?.setMatrixAt(i, stamp.matrix);
      leaves.setColorAt(i, tint.setHSL(0.13 + v * 0.10, 0.22, 0.52 + u * 0.36));
      occluders.push(k === 2 ? { x, z, height: 1.4 * s, spread: 1.5 * s, kind: 'bush' } : { x, z, height: (k ? 11 : 9) * s, spread: (k ? 2.6 : 3.9) * s, kind: 'tree' });
    });
    leaves.castShadow = !reduced; leaves.receiveShadow = true;
    // A third of the sprigs is enough for a soft shadow.
    leaves.onBeforeShadow = () => leaf.setDrawRange(0, leaf.userData.shadowCount as number);
    leaves.onAfterShadow = () => leaf.setDrawRange(0, Infinity);
    group.add(leaves); if (stems) { stems.castShadow = !reduced; group.add(stems); }
  });
  group.add(plantForest(reduced, seed));

  // --- Scanned boulders and ferns arrive after the first frame. ---
  rand = rng(seed ^ 0xb3d0);
  const rocks: [number, number, number, number][] = place(reduced ? 36 : 80, 2.2, 40)
    .map(([x, y, z]): [number, number, number, number] => [x, y, z, 0.35 + rand() ** 2 * 1.1]).filter(([x, , z, s]) => approachDistance(x, z) > s * 1.35);
  for (let i = 0; i < (reduced ? 60 : 190); i++) {
    const x = STREAM_X[0] + rand() * (STREAM_X[1] - STREAM_X[0]), side = rand() < 0.5 ? -1 : 1, z = streamZ(x) + side * (rand() < 0.3 ? rand() * 3 : 3 + rand() * 2.6);
    const size = 0.16 + rand() ** 2.2 * 0.95;
    if (clearance(x, z, route) < size * 1.35 + 0.1 || Math.abs(z) > 105) continue;
    rocks.push([x, terrain.heightAt(x, z), z, size]);
  }
  // Cobbles along both shores and both sides of the ford, where water meets land.
  for (let i = 0; i < (reduced ? 70 : 260); i++) {
    const x = i % 3 ? CASCADE.x + 8 + rand() * (STREAM_X[1] - CASCADE.x - 8) : 16.8 + (rand() < 0.5 ? -1 : 1) * (2.1 + rand() ** 2 * 1.4);
    const z = i % 3 ? streamZ(x) + (rand() < 0.5 ? -1 : 1) * (shoreReach(x, streamZ(x) + 4) - 0.6 + rand() * 1.3) : 15.4 + rand() * 14.5, size = 0.08 + rand() ** 2 * 0.26;
    if (clearance(x, z, route) < size * 1.35 + 0.1) continue;
    rocks.push([x, terrain.heightAt(x, z), z, size]);
  }
  rocks.push(...cascadeRocks());
  const ferns: [number, number, number, number][] = place(reduced ? 90 : 260, 1.1, 14)
    .filter(([x, , z]) => x < STREAM_X[0] || x > STREAM_X[1] || streamDistance(x, z) > 5.4).map(([x, y, z]) => [x, y, z, 0.7 + rand() * 0.8]);
  for (const [x, , z, s] of rocks) if (s > 0.2) occluders.push({ x, z, height: s, spread: s, kind: 'rock' });
  scatterScan(group, 'rock_moss_set_02', 'mossy-rocks', 7, rocks, 0.12, 1, 1.05, !reduced);
  scatterScan(group, 'fern_02', 'fern-clumps', 4, ferns, 0.03, 1.1, 0.95, false);

  const p: RoutePoint = { x: 0, z: 0, yaw: 0, halfWidth: 0 };
  const fence = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.072, 0.105, 1, 5),
    breathe(new THREE.MeshStandardMaterial({ color: 0x6f5c4b, roughness: 1 })), 52);
  fence.name = 'weathered-fence-posts';
  fence.count = 0;
  const wires: number[] = [];
  let last: THREE.Vector3 | null;
  fence.castShadow = !reduced;
  rand = rng(seed ^ 0xcb70);
  for (const [start, end, side] of [[2, 30, 1], [30, 60, -1], [62, 88, 1], [132, 157, 1], [172, 185, -1]]) {
    last = null;
    for (let s = start; s < end; s += reduced ? 3.9 : 2.6) {
      routePoint(s + rand() * 0.24, side * (3.75 + rand() * 0.2), p);
      if (clearance(p.x, p.z, route) < 0.42) { last = null; continue; }
      const h = 1.25 + rand() * 0.25;
      stamp.position.set(p.x, terrain.heightAt(p.x, p.z) + h / 2 - 0.10, p.z);
      stamp.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI, (rand() - 0.5) * 0.14);
      stamp.scale.set(1, h, 1);
      stamp.updateMatrix();
      fence.setMatrixAt(fence.count, stamp.matrix);
      const foot = new THREE.Vector3(p.x, terrain.heightAt(p.x, p.z), p.z);
      if (last) for (const up of [0.42, 0.76, 1.06]) for (let k = 0; k < 4; k++) for (const t of [k / 4, (k + 1) / 4]) {
        wires.push(last.x + (foot.x - last.x) * t, last.y + (foot.y - last.y) * t + up - 0.16 * t * (1 - t), last.z + (foot.z - last.z) * t);
      }
      last = foot;
      fence.setColorAt(fence.count++, tint.setScalar(0.56 + rand() * 0.44));
    }
  }
  const wire = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(wires, 3)),
    new THREE.LineBasicMaterial({ color: 0x4a4a46 }));
  wire.name = 'fence-wire';
  group.add(fence, wire);

  return group;
}

/** Keeps the cascade, its chute and the view of both from the ford open. */
function hidesCascade(x: number, z: number): boolean {
  if (x < CASCADE.x) return x > CASCADE.x - 32 && streamDistance(x, z) < 4.5;
  // A wedge that opens from the cascade to the stretch of trail around the ford.
  const t = (x - CASCADE.x) / (14 - CASCADE.x);
  return t < 1 && z > CASCADE.z - 4.5 + (15 - CASCADE.z) * t && z < CASCADE.z + 4.5 + (22 - CASCADE.z) * t;
}

/** Half side of the area with 3D trees [m]; billboards take over outside it. */
const TREE_REACH = 118;

/**
 * Forest over the hills: one jittered spot per cell, so it covers any length.
 * Dense woods use whole groves; edges and pasture get single trees. A second
 * ring dresses the mountains with larger groves, only where they face the valley.
 */
function plantForest(reduced: boolean, seed: number): THREE.Mesh {
  const plants: { d: number; at: number[]; look: number[] }[] = [], rand = rng(seed ^ 0xf0e57);
  const add = (x: number, y: number, z: number, d: number, size: number, card: number): void => {
    // Slopes that face the sun are lighter, so spurs and ravines read from across the valley.
    const lit = 0.55 - 1.1 * (hillsHeight(x + SUN.x * 24, z + SUN.z * 24) - y) / 24;
    plants.push({ d, at: [x, y - size * 0.02, z, size], look: [card, 0.75 * Math.min(1, Math.max(0, lit)) + 0.25 * rand(), rand() < 0.5 ? 1 : -1] });
  };
  const cell = reduced ? 17 : 11;
  for (let j = Math.floor(-1000 / cell); j * cell < 1000; j++) for (let i = Math.floor(-760 / cell); i * cell < 780; i++) {
    const x = (i + rand()) * cell, z = (j + rand()) * cell, roll = rand(), u = rand(), v = rand();
    if (Math.abs(x - 10) < TREE_REACH && Math.abs(z + 20) < TREE_REACH) continue;
    const d = Math.hypot(x - 10, z + 20), y = hillsHeight(x, z), wood = woodAt(x, y, z);
    if (roll > Math.max(wood * (d > 520 ? 0.55 : 0.9), 0.035)) continue;
    const grove = wood > 0.55 && v < 0.75;
    add(x, y, z, d, grove ? 17 + 9 * u : v < 0.35 ? 5 + 3 * u : 9 + 5 * u, grove ? Math.floor(u * 2) : v < 0.35 ? 5 : 2 + Math.floor(u * 3));
  }
  const far = reduced ? 40 : 24;
  for (let z = -1500; z < 2100; z += far) for (let x = -1300; x < 1300; x += far) {
    if (Math.abs(z) < 990 && Math.abs(x - 10) < 760) continue;
    const px = x + rand() * far, pz = z + rand() * far, u = rand(), d = Math.hypot(px - 10, pz + 20), y = hillsHeight(px, pz);
    if (y < 90 || y - hillsHeight(px * (1 - 25 / d), pz * (1 - 25 / d)) < 2) continue;
    add(px, y, pz, d, (reduced ? 44 : 27) + 12 * u, Math.floor(u * 2));
  }
  // Nearest first: the far ones are then mostly hidden before they are shaded.
  plants.sort((a, b) => a.d - b.d);
  return buildBillboards(new Float32Array(plants.flatMap((p) => p.at)), new Float32Array(plants.flatMap((p) => p.look)));
}

const scans = new Map<string, Promise<THREE.Mesh[]>>();
function loadScan(file: string): Promise<THREE.Mesh[]> {
  let scan = scans.get(file);
  if (!scan) {
    scan = new GLTFLoader().loadAsync(`/assets/cocora/${file}.glb`).then((asset) => {
      const meshes: THREE.Mesh[] = [];
      asset.scene.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
      for (const { material } of meshes) {
        const m = breathe(material as THREE.MeshStandardMaterial);
        m.metalness = 0;
        m.roughness = 0.9;
        if (file.startsWith('fern')) {
          m.transparent = false;
          m.alphaTest = 0.4;
          m.side = THREE.DoubleSide;
        }
      }
      return meshes;
    });
    scans.set(file, scan);
  }
  return scan;
}

/**
 * Places a scanned set at once with an empty shape, so counts never change;
 * the shapes fill in when the file arrives.
 */
function scatterScan(group: THREE.Group, file: string, name: string, pieces: number, items: [number, number, number, number][],
  sink: number, scale: number, shade: number, shadow: boolean): void {
  const stamp = new THREE.Object3D(), tint = new THREE.Color();
  const sets = Array.from({ length: pieces }, (_, k) => {
    const mine = items.filter((__, i) => i % pieces === k).sort((a, b) => b[3] - a[3]);
    const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial(), mine.length);
    mesh.name = `${name}-${k}`;
    mesh.visible = false;
    mine.forEach(([x, y, z, s], i) => {
      stamp.position.set(x, y - s * sink, z);
      stamp.rotation.y = (i * 2.399 + k) % 6.28;
      stamp.scale.setScalar(s * scale);
      stamp.updateMatrix();
      mesh.setMatrixAt(i, stamp.matrix);
      mesh.setColorAt(i, tint.setScalar(shade * (0.8 + ((i * 0.37) % 1) * 0.4)));
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    // Largest first: cobbles stay out of the shadow pass.
    const large = mine.filter(([, , , s]) => s > 0.35).length;
    mesh.onBeforeShadow = () => { mesh.count = large; };
    mesh.onAfterShadow = () => { mesh.count = mine.length; };
    // Footprint of the largest piece per unit of scale, for the clearance check.
    mesh.userData.footprint = name === 'mossy-rocks' ? 1.35 : 0.68;
    group.add(mesh);
    return mesh;
  });
  if (typeof document === 'undefined') return;
  void loadScan(file).then((shapes) => sets.forEach((mesh, k) => {
    mesh.geometry = shapes[k].geometry;
    mesh.material = shapes[k].material as THREE.MeshStandardMaterial;
    mesh.computeBoundingSphere();
    mesh.visible = true;
  })).catch((error: unknown) => console.error(`Cocora: ${file} did not load`, error));
}
