import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { foliageLight } from './groundMaterial';
import { cocoraTexture } from './textures';
import { COCORA_BOUND, ROUTE_LENGTH, STREAM_X, forestAt, hillsHeight, routePoint, streamDistance, streamZ, type RoutePoint } from './route';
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
export function buildCocoraScenery(terrain: CocoraTerrain, reduced: boolean, seed = 0xc0c0a, time = { value: 0 }): THREE.Group {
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
    if (x > STREAM_X[0] && x < STREAM_X[1] && streamDistance(x, z) < 6) continue;
    palms.push([x, hillsHeight(x, z), z, r]);
  }
  // Nearest first, so distant palms can use the light crown.
  palms.sort((a, b) => a[3] - b[3]);
  const split = Math.min(palms.length, reduced ? 16 : 60);
  const bark = new THREE.MeshStandardMaterial({ map: cocoraTexture('bark_c'), normalMap: cocoraTexture('bark_n', false), color: 0xb9b3a4, roughness: 0.92 });
  const frondMat = foliage('frond', 0xffffff, time, 0.10);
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
      stamp.scale.setScalar(0.85 + rand() * 0.35);
      stamp.updateMatrix();
      crowns.setMatrixAt(i - from, stamp.matrix);
      crowns.setColorAt(i - from, tint.setHSL(0.24 + rand() * 0.05, 0.10, 0.72 + rand() * 0.25));
    }
    trunks.castShadow = crowns.castShadow = !reduced && name === 'near';
    trunks.receiveShadow = true;
    trunks.computeBoundingSphere(); crowns.computeBoundingSphere();
    group.add(trunks, crowns);
  }

  // --- Native trees and shrubs: ravines, stream banks, forest edge. ---
  const leafMat = foliage('leaves', 0xffffff, time, 0.05);
  const wood = new THREE.MeshStandardMaterial({ map: cocoraTexture('bark_c'), color: 0x6d5a48, roughness: 1 });
  const kinds = [treeGeometry(seed, reduced ? 40 : 130, 'round'), treeGeometry(seed + 1, reduced ? 34 : 110, 'tall'), treeGeometry(seed + 2, reduced ? 14 : 40, 'shrub'), treeGeometry(seed + 3, 13, 'round')];
  const spots: [number, number, number, number, number][][] = [[], [], [], []];
  rand = rng(seed ^ 0x7e1);
  for (let tries = 0; tries < (reduced ? 9000 : 24000); tries++) {
    const r = 12 + 900 * rand() ** 1.5, a = rand() * Math.PI * 2, x = 10 + Math.cos(a) * r, z = -20 + Math.sin(a) * r;
    const inside = Math.max(Math.abs(x), Math.abs(z)) < 104;
    const c = inside ? clearance(x, z, route) : 99;
    const sd = x > STREAM_X[0] - 40 && x < STREAM_X[1] ? streamDistance(x, z) : 99;
    const want = Math.max(forestAt(x, z) * 0.9, sd > 6.5 && sd < 17 ? 0.75 : 0, 0.012);
    if (c < 5.5 || sd < 6 || rand() > want) continue;
    const near = r < 170, roll = rand();
    const kind = near ? (c < 10 || roll < 0.45 ? 2 : roll < 0.8 ? 0 : 1) : 3;
    if (spots[kind].length < (reduced ? [40, 20, 90, 380] : [130, 60, 260, 1700])[kind]) spots[kind].push([x, hillsHeight(x, z), z, rand(), rand()]);
  }
  kinds.forEach(({ leaf, trunk }, k) => {
    const n = spots[k].length;
    if (!n) return;
    const leaves = new THREE.InstancedMesh(leaf, leafMat, n), stems = trunk ? new THREE.InstancedMesh(trunk, wood, n) : null;
    leaves.name = `trees-${k}`; if (stems) stems.name = `tree-stems-${k}`;
    spots[k].forEach(([x, y, z, u, v], i) => {
      const s = k === 2 ? 0.7 + u * 0.9 : k === 3 ? 0.9 + u * 1.1 : 0.75 + u * 0.6;
      stamp.position.set(x, y - 0.15, z); stamp.rotation.set(0, v * 6.28, 0); stamp.scale.set(s, s * (0.85 + v * 0.35), s); stamp.updateMatrix();
      leaves.setMatrixAt(i, stamp.matrix); stems?.setMatrixAt(i, stamp.matrix);
      leaves.setColorAt(i, tint.setHSL(0.13 + v * 0.10, 0.30, 0.42 + u * 0.36));
    });
    leaves.castShadow = !reduced && k < 3; leaves.receiveShadow = k < 3;
    group.add(leaves); if (stems && k < 3) { stems.castShadow = !reduced; group.add(stems); }
  });

  // --- Scanned boulders and ferns arrive after the first frame. ---
  rand = rng(seed ^ 0xb3d0);
  const rocks: [number, number, number, number][] = place(reduced ? 36 : 80, 2.2, 40).map(([x, y, z]) => [x, y, z, 0.35 + rand() ** 2 * 1.1]);
  for (let i = 0; i < (reduced ? 60 : 190); i++) {
    const x = STREAM_X[0] + rand() * (STREAM_X[1] - STREAM_X[0]), side = rand() < 0.5 ? -1 : 1, z = streamZ(x) + side * (rand() < 0.3 ? rand() * 3 : 3 + rand() * 2.6);
    const size = 0.16 + rand() ** 2.2 * 0.95;
    if (clearance(x, z, route) < size * 1.35 + 0.1 || Math.abs(z) > 105) continue;
    rocks.push([x, terrain.heightAt(x, z), z, size]);
  }
  const ferns: [number, number, number, number][] = place(reduced ? 90 : 260, 1.1, 14)
    .filter(([x, , z]) => x < STREAM_X[0] || x > STREAM_X[1] || streamDistance(x, z) > 5.4).map(([x, y, z]) => [x, y, z, 0.7 + rand() * 0.8]);
  scatterScan(group, 'rock_moss_set_02', 'mossy-rocks', 7, rocks, 0.12, 1, 1.05, !reduced);
  scatterScan(group, 'fern_02', 'fern-clumps', 4, ferns, 0.03, 1.1, 0.95, false);

  const p: RoutePoint = { x: 0, z: 0, yaw: 0, halfWidth: 0 };
  const fence = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.072, 0.105, 1, 5),
    new THREE.MeshStandardMaterial({ color: 0x82644e, roughness: 1 }), 52);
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

const scans = new Map<string, Promise<THREE.Mesh[]>>();
function loadScan(file: string): Promise<THREE.Mesh[]> {
  let scan = scans.get(file);
  if (!scan) {
    scan = new GLTFLoader().loadAsync(`/assets/cocora/${file}.glb`).then((asset) => {
      const meshes: THREE.Mesh[] = [];
      asset.scene.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
      for (const { material } of meshes) {
        const m = material as THREE.MeshStandardMaterial;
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
    const mine = items.filter((__, i) => i % pieces === k);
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

/** Alpha-tested foliage that sways and lets some light through. */
function foliage(map: string, color: number, time: { value: number }, sway: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map: cocoraTexture(map, true, false), color, side: THREE.DoubleSide, alphaTest: 0.42, vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.wind = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = instanceMatrix[3].x * .3 + instanceMatrix[3].z * .2;
        transformed += vec3(sin(wind * 1.3 + ph + position.y), .5 * sin(wind * 2.1 + ph + position.x * 2.), cos(wind * 1.1 + ph)) * ${sway.toFixed(3)} * min(1., length(position.xz) * .4);`);
    s.fragmentShader = s.fragmentShader
      // Keep the coverage of thin leaves when mips average their alpha.
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 tx = fwidth(vMapUv) * vec2(textureSize(map, 0)); diffuseColor.a *= 1. + .28 * max(0., log2(max(tx.x, tx.y)));`)
      .replace('#include <lights_fragment_end>', foliageLight(0.55))
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  return m;
}

function trunkGeometry(sides: number, rings: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.155, 0.235, 1, sides, rings, true).translate(0, 0.5, 0);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), uv.getY(i) * 16);
  return g;
}

/** Pinnate fronds arching from the shaft, plus the skirt of dead ones. */
function palmCrown(fronds: number, segs: number, folded: boolean, seed: number): THREE.BufferGeometry {
  const rand = rng(seed ^ 0xf0d);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], index: number[] = [];
  const dead = Math.round(fronds * 0.3);
  for (let f = 0; f < fronds + dead; f++) {
    const old = f >= fronds, k = f / fronds;
    const a = f * 2.39996 + rand() * 0.3, len = old ? 2.6 + rand() : 3.9 + rand() * 1.1;
    // Young fronds stand up at the centre, mature ones hang.
    let pitch = old ? -1.15 - rand() * 0.25 : 1.30 - k * 1.35 + (rand() - 0.5) * 0.2;
    const droop = old ? 0.25 : 1.25 + 0.75 * k, half = old ? 0.34 : 0.72;
    const cols = folded ? 3 : 2, o = pos.length / 3;
    let r = 0.10, y = old ? -0.15 : 0;
    const g = old ? [1.35, 0.95, 0.62] : [1, 1, 1];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      for (let c = 0; c < cols; c++) {
        const s = cols === 3 ? c - 1 : c * 2 - 1;
        const w = s * half, fold = -Math.abs(s) * half * 0.38;
        pos.push(Math.cos(a) * r - Math.sin(a) * w - Math.cos(a) * Math.sin(pitch) * fold, y + Math.cos(pitch) * fold, Math.sin(a) * r + Math.cos(a) * w - Math.sin(a) * Math.sin(pitch) * fold);
        const n = new THREE.Vector3(Math.cos(a) * (0.55 - 0.3 * Math.sin(pitch)) - Math.sin(a) * s * 0.35, 0.85, Math.sin(a) * (0.55 - 0.3 * Math.sin(pitch)) + Math.cos(a) * s * 0.35).normalize();
        nor.push(n.x, n.y, n.z); uv.push((s + 1) / 2, t);
        const shade = 0.55 + 0.45 * t; col.push(g[0] * shade, g[1] * shade, g[2] * shade);
      }
      const d = len / segs;
      r += Math.cos(pitch) * d; y += Math.sin(pitch) * d;
      pitch = Math.max(-1.45, pitch - droop / segs * (0.5 + t));
      if (i < segs) for (let c = 0; c < cols - 1; c++) { const q = o + i * cols + c; index.push(q, q + 1, q + cols, q + 1, q + cols + 1, q + cols); }
    }
  }
  return indexed(pos, nor, uv, col, index);
}

function indexed(pos: number[], nor: number[], uv: number[], col: number[], index: number[]): THREE.BufferGeometry {
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    .setAttribute('color', new THREE.Float32BufferAttribute(col, 3)).setIndex(index);
}

/** Leaf-cluster cards on the hull of a few lobes; normals point outwards so the crown shades as a volume. */
function treeGeometry(seed: number, cards: number, shape: 'round' | 'tall' | 'shrub'): { leaf: THREE.BufferGeometry; trunk: THREE.BufferGeometry | null } {
  const rand = rng(seed ^ 0xa11);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], index: number[] = [];
  const lobes = shape === 'round' ? [[0, 6.2, 0, 2.7], [1.9, 5.1, 0.5, 2.0], [-1.6, 5.3, 1.1, 2.1], [0.2, 5.0, -1.9, 2.0], [-0.4, 7.7, -0.2, 1.7]]
    : shape === 'tall' ? [[0, 2.7, 0, 1.7], [0.1, 4.9, 0, 1.6], [0, 7.0, 0.1, 1.35], [0, 9.0, 0, 0.95], [0, 10.4, 0, 0.55]]
      : [[0, 0.7, 0, 0.9], [0.8, 0.55, 0.3, 0.65], [-0.6, 0.6, -0.5, 0.7]];
  const size = (shape === 'shrub' ? 0.50 : shape === 'tall' ? 0.80 : 1.0) * (cards < 20 ? 2.3 : 1);
  const x = new THREE.Vector3(), y = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < cards; i++) {
    const [cx, cy, cz, r] = lobes[i % lobes.length], up = 1 - 2 * ((i + 0.5) / cards), a = i * 2.39996 + rand();
    const q = Math.sqrt(1 - up * up);
    n.set(Math.cos(a) * q, up, Math.sin(a) * q);
    const rr = r * (0.55 + 0.55 * rand()), px = cx + n.x * rr, py = Math.max(size * 0.3, cy + n.y * rr), pz = cz + n.z * rr;
    // Cards tilt at random off the hull so none disappears edge-on.
    x.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(n).normalize(); y.copy(n).cross(x).addScaledVector(n, (rand() - 0.35) * 2.4).normalize();
    const s = size * (0.8 + rand() * 0.5), o = pos.length / 3, top = lobes[0][1] + lobes[0][3];
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(px + (x.x * u + y.x * v) * s, py + (x.y * u + y.y * v) * s, pz + (x.z * u + y.z * v) * s);
      nor.push(n.x, n.y * 0.8 + 0.35, n.z); uv.push((u + 1) / 2, (v + 1) / 2);
      const shade = (0.42 + 0.58 * Math.min(1, py / top)) * (0.8 + 0.2 * up + 0.2); col.push(shade, shade, shade);
    }
    index.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const leaf = indexed(pos, nor, uv, col, index);
  if (shape === 'shrub') return { leaf, trunk: null };
  const parts = [new THREE.CylinderGeometry(0.10, 0.26, 5.2, 7, 1, true).translate(0, 2.4, 0)];
  if (shape === 'round') for (const b of [0.4, 2.3, 4.6]) parts.push(new THREE.CylinderGeometry(0.05, 0.11, 2.6, 5, 1, true).translate(0, 1.3, 0).rotateZ(0.7).rotateY(b).translate(0, 3.2, 0));
  return { leaf, trunk: mergeGeometries(parts) };
}
