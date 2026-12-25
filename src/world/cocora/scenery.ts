import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DIRECT } from '../../render/layers';
import { breathe } from './air';
import { buildBillboards, foliage, palmCrown, treeGeometry, trunkGeometry } from './foliage';
import { FenceView } from './fence';
import { COCORA_SEED, cocoraPlacement, forestCards, reachable, treeSize, treeStretch, type Card, type CocoraPlacement, type ScanItem } from './placement';
import type { Occluder } from './shade';
import { ROCK_MIN_HEIGHT, ROCK_SHAPES, ROCK_SINK } from './solidShapes';
import { cocoraTexture } from './textures';
import type { CocoraTerrain } from './terrain';

/**
 * Original cloud-forest dressing: Quindío wax palms, mossy rocks and fern
 * clumps, weathered posts and river cobbles. Each repeated shape is batched by
 * material. What stands where comes from `cocoraPlacement`: the low level draws
 * everything the car can hit and thins only the rest. What stands on the ground
 * is reported in `occluders` for its still shade.
 */
export function buildCocoraScenery(
  terrain: CocoraTerrain, reduced: boolean, seed = COCORA_SEED, occluders: Occluder[] = [],
  placement: CocoraPlacement = cocoraPlacement(terrain, seed),
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'cocora-scenery';
  const stamp = new THREE.Object3D();
  const tint = new THREE.Color();

  const palms = placement.palms.filter((p) => !reduced || p.order < 150 || reachable(p.x, p.z, 1));
  const split = Math.min(palms.length, reduced ? 16 : 60);
  const bark = breathe(new THREE.MeshStandardMaterial({ map: cocoraTexture('bark_c'), normalMap: cocoraTexture('bark_n', false), color: 0xc9cfd0, roughness: 0.92 }));
  const frondMat = foliage('frond', 0.13);
  const levels: [string, THREE.BufferGeometry, THREE.BufferGeometry, number, number][] = [
    ['near', trunkGeometry(reduced ? 7 : 12, 6), palmCrown(reduced ? 14 : 24, reduced ? 4 : 7, true, seed), 0, split],
    ['far', trunkGeometry(5, 1), palmCrown(reduced ? 9 : 12, 3, false, seed), split, palms.length],
  ];
  for (const [name, trunkGeo, crownGeo, from, to] of levels) {
    const trunks = new THREE.InstancedMesh(trunkGeo, bark, to - from), crowns = new THREE.InstancedMesh(crownGeo, frondMat, to - from);
    trunks.name = `wax-palm-trunks-${name}`; crowns.name = `wax-palm-crowns-${name}`;
    for (let i = from; i < to; i++) {
      const { x, y, z, height, girth, lean, yaw, shade, crown, hue, light } = palms[i];
      stamp.position.set(x, y - 0.3, z);
      stamp.rotation.set(lean, yaw, lean * 0.7);
      stamp.scale.set(girth, height, girth);
      stamp.updateMatrix();
      trunks.setMatrixAt(i - from, stamp.matrix);
      trunks.setColorAt(i - from, tint.setScalar(shade));
      stamp.position.copy(new THREE.Vector3(0, 1, 0).applyMatrix4(stamp.matrix));
      stamp.scale.setScalar(crown);
      stamp.updateMatrix();
      occluders.push({ x, z, height, spread: crown, kind: 'palm' });
      crowns.setMatrixAt(i - from, stamp.matrix);
      crowns.setColorAt(i - from, tint.setHSL(hue, 0.16, light));
    }
    trunks.castShadow = crowns.castShadow = !reduced && name === 'near';
    trunks.receiveShadow = true;
    trunks.computeBoundingSphere(); crowns.computeBoundingSphere();
    group.add(trunks, crowns);
  }

  const leafMat = foliage('leaves', 0.05);
  const wood = breathe(new THREE.MeshStandardMaterial({ map: cocoraTexture('bark_c'), color: 0x5d4f41, roughness: 1 }));
  const kinds = [treeGeometry(seed, reduced ? 160 : 380, 'round'), treeGeometry(seed + 1, reduced ? 120 : 270, 'tall'), treeGeometry(seed + 2, reduced ? 38 : 74, 'shrub')];
  kinds.forEach(({ leaf, trunk }, k) => {
    const spots = placement.trees[k].filter((t, i) => !reduced || i < [40, 20, 90][k] || reachable(t.x, t.z, 2));
    const n = spots.length;
    if (!n) return;
    const leaves = new THREE.InstancedMesh(leaf, leafMat, n), stems = trunk ? new THREE.InstancedMesh(trunk, wood, n) : null;
    leaves.name = `trees-${k}`; if (stems) stems.name = `tree-stems-${k}`;
    spots.forEach((t, i) => {
      const { x, y, z, u, v } = t, s = treeSize(k, t);
      stamp.position.set(x, y - 0.15, z); stamp.rotation.set(0, v * 6.28, 0); stamp.scale.set(s, s * treeStretch(t), s); stamp.updateMatrix();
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
  group.add(cardMesh(forestCards(reduced, seed)));

  // Low stones are never solid: the low level keeps one in three of them.
  const rocks = placement.rocks.filter((r, i) => !reduced || i % 3 === 0
    || r.size * (ROCK_SHAPES[r.shape][2] - ROCK_SINK) >= ROCK_MIN_HEIGHT * 0.9);
  const ferns = reduced ? placement.ferns.filter((_, i) => i % 3 === 0) : placement.ferns;
  for (const r of rocks) if (r.size > 0.2) occluders.push({ x: r.x, z: r.z, height: r.size, spread: r.size, kind: 'rock' });
  scatterScan(group, 'rock_moss_set_02', 'mossy-rocks', 7, rocks, ROCK_SINK, 1, 1.05, !reduced);
  scatterScan(group, 'fern_02', 'fern-clumps', 4, ferns, 0.03, 1.1, 0.95, false);

  const fence = new FenceView(placement.posts.length, !reduced);
  fence.show(placement.posts);
  group.add(fence.posts, fence.wire);
  group.userData.fence = fence;

  return group;
}

function cardMesh(cards: readonly Card[]): THREE.Mesh {
  return buildBillboards(new Float32Array(cards.flatMap((c) => [c.x, c.y, c.z, c.size])),
    new Float32Array(cards.flatMap((c) => [c.card, c.tint, c.mirror])));
}

const scans = new Map<string, Promise<THREE.Mesh[]>>();
/** The pieces of a scanned set with their materials; each file is loaded once. */
export function loadScan(file: string): Promise<THREE.Mesh[]> {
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
function scatterScan(group: THREE.Group, file: string, name: string, pieces: number, items: readonly ScanItem[],
  sink: number, scale: number, shade: number, shadow: boolean): void {
  const stamp = new THREE.Object3D(), tint = new THREE.Color();
  const sets = Array.from({ length: pieces }, (_, k) => {
    // Largest first, as planted.
    const mine = items.filter((item) => item.shape === k);
    const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial(), mine.length);
    mesh.name = `${name}-${k}`;
    mesh.visible = false;
    mine.forEach(({ x, y, z, size, yaw, tone }, i) => {
      stamp.position.set(x, y - size * sink, z);
      stamp.rotation.y = yaw;
      stamp.scale.setScalar(size * scale);
      stamp.updateMatrix();
      mesh.setMatrixAt(i, stamp.matrix);
      mesh.setColorAt(i, tint.setScalar(shade * tone));
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    // The mirrors go without ferns: many triangles for a few pixels.
    if (name === 'fern-clumps') mesh.layers.set(DIRECT);
    // Cobbles stay out of the shadow pass.
    const large = mine.filter(({ size }) => size > 0.35).length;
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
