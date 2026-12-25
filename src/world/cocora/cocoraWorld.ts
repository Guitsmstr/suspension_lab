import * as THREE from 'three';
import { SolidStore } from '../solids';
import type { Solid } from '../../vehicle/solidContacts';
import type { FenceView } from './fence';
import { cocoraPlacement, cocoraSolids, fenceSolids } from './placement';
import { buildCocoraGround, buildCocoraGroundChunks } from './groundMesh';
import { buildCocoraScenery } from './scenery';
import { AIR } from './air';
import { COCORA_BOUND, COCORA_SECTIONS, COCORA_SPAWN, ROUTE_LENGTH, routePoint } from './route';
import { paintTrialShade, trialShade, type Occluder } from './shade';
import { buildSpray, buildStream } from './stream';
import { CocoraTerrain } from './terrain';
import { WheelEffects } from './wheelEffects';
import { FordWater } from './fordWater';
import { GrassField, trialPlants } from './grass';
import { buildCocoraSky } from './sky';
import { buildValley } from './valley';

export class CocoraWorld {
  readonly group = new THREE.Group();
  readonly terrain = new CocoraTerrain();
  /** Trunks, boulders, shrubs and fence posts: the same at every graphics level. */
  readonly obstacles = new SolidStore();
  readonly bounds = COCORA_BOUND;
  readonly spawn = COCORA_SPAWN;
  readonly route = Array.from({ length: Math.ceil(ROUTE_LENGTH / 0.5) + 1 }, (_, i) =>
    routePoint(i * 0.5, 0, { x: 0, z: 0, yaw: 0, halfWidth: 0 }));

  /** Quality-dependent visuals, rebuilt by `setReduced`; the rest never changes. */
  effects!: WheelEffects;
  water!: FordWater;
  grass!: GrassField;
  /** Still shade of the current scenery, read by the ground and the grass. */
  private readonly shade = trialShade();
  private readonly detail = new THREE.Group();
  private readonly placement = cocoraPlacement(this.terrain);
  private readonly plants = trialPlants(this.terrain);
  private readonly posts: readonly Solid[];
  private fence!: FenceView;
  private readonly dirt = { value: 0 };
  private framePeak = 0;
  private saturatedPeak = 0;
  private frames = 0;
  private saturatedFrames = 0;

  constructor(private isReduced: boolean) {
    this.group.name = 'cocora-world';
    this.obstacles.add('cocora', cocoraSolids(this.terrain, this.placement));
    this.posts = this.obstacles.add('cocora-fences', fenceSolids(this.placement));
    this.group.visible = false;
    const ground = buildCocoraGroundChunks(buildCocoraGround(this.terrain, this.shade));
    this.group.add(ground, buildValley((ground.children[0] as THREE.Mesh).material as THREE.Material));
    this.group.add(buildSectionMarkers(this.terrain));
    this.detail.name = 'cocora-detail';
    this.group.add(this.detail);
    this.buildDetail();
  }

  get reduced(): boolean {
    return this.isReduced;
  }

  /**
   * Switches the visual level in place. Terrain, solids and the trial are
   * untouched, so the run goes on; mud on the car stays, tyre marks and
   * spray start over.
   */
  setReduced(reduced: boolean): void {
    if (reduced === this.isReduced) return;
    this.isReduced = reduced;
    disposeTree(this.detail);
    this.detail.clear();
    this.buildDetail();
  }

  private buildDetail(): void {
    const reduced = this.isReduced;
    this.effects = new WheelEffects(reduced, this.terrain, this.dirt, this.shade);
    this.water = new FordWater(reduced);
    this.grass = new GrassField(this.plants, reduced, this.shade);
    const occluders: Occluder[] = [];
    const scenery = buildCocoraScenery(this.terrain, reduced, undefined, occluders, this.placement);
    this.fence = scenery.userData.fence as FenceView;
    this.detail.add(scenery, this.grass.group, buildStream(this.water.mesh.material, reduced, occluders, (x, z) => this.terrain.heightAt(x, z)),
      buildSpray(reduced), buildCocoraSky(reduced));
    this.detail.add(this.water.mesh, this.effects.group);
    this.shade.shadeMap.value?.dispose();
    this.shade.shadeMap.value = paintTrialShade(occluders);
  }

  /** Per frame: only uniforms change; the blades follow the car. */
  animate(dt: number, x: number, z: number, wheels: Parameters<FordWater['animate']>[1]): void {
    this.water.animate(dt, wheels);
    AIR.airTime.value += dt;
    this.grass.follow(x, z, wheels ?? []);
    this.fence.update(dt, this.posts, this.obstacles.version);
  }

  clearVisit(): void {
    this.effects.clear(true);
    this.framePeak = this.saturatedPeak = this.frames = this.saturatedFrames = 0;
  }

  countFrame(draws: number): void {
    this.frames++;
    if (draws > this.framePeak) this.framePeak = draws;
    if (this.effects.particles.count === this.effects.particleCap
      && this.effects.marks.geometry.drawRange.count === this.effects.markCap * 6) {
      this.saturatedFrames++;
      if (draws > this.saturatedPeak) this.saturatedPeak = draws;
    }
  }

  effectsSnapshot() {
    return { ...this.effects.snapshot(), waterPhase: this.water.phase, waterMesh: this.water.mesh.id,
      frames: this.frames, framePeak: this.framePeak, saturatedFrames: this.saturatedFrames, saturatedPeak: this.saturatedPeak };
  }
}

/** Frees the GPU side of a discarded subtree (geometries, instances, materials, maps). */
function disposeTree(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (object instanceof THREE.InstancedMesh) object.dispose();
    const { geometry, material } = object as THREE.Mesh;
    geometry?.dispose();
    for (const mat of Array.isArray(material) ? material : material ? [material] : []) {
      for (const value of Object.values(mat)) if (value instanceof THREE.Texture && !value.userData.shared) value.dispose();
      mat.dispose();
    }
  });
}

/** Original, static wayfinding. The posts are outside the driving corridor. */
function buildSectionMarkers(terrain: CocoraTerrain): THREE.Group {
  const group = new THREE.Group();
  group.name = 'cocora-section-markers';
  const postMaterial = new THREE.MeshStandardMaterial({ color: 0x4d3623, roughness: 1 });
  const postGeo = new THREE.BoxGeometry(0.10, 1.25, 0.10);
  const posts = new THREE.InstancedMesh(postGeo, postMaterial, COCORA_SECTIONS.length);
  const signGeo = new THREE.PlaneGeometry(1.75, 0.56);
  const stamp = new THREE.Object3D();
  const p = { x: 0, z: 0, yaw: 0, halfWidth: 0 };
  const stripes: number[] = [];
  for (let i = 0; i < COCORA_SECTIONS.length; i++) {
    const section = COCORA_SECTIONS[i];
    routePoint(section.entry, -section.halfWidth - 1.03, p);
    const y = terrain.heightAt(p.x, p.z);
    stamp.position.set(p.x, y + 0.57, p.z);
    stamp.rotation.y = p.yaw;
    stamp.updateMatrix();
    posts.setMatrixAt(i, stamp.matrix);
    const board = document.createElement('canvas');
    board.width = 512;
    board.height = 164;
    const ctx = board.getContext('2d');
    if (!ctx) throw new Error('Cannot create the Cocora sign canvas');
    ctx.fillStyle = '#e4a457';
    ctx.fillRect(0, 0, board.width, board.height);
    ctx.fillStyle = '#2a2119';
    ctx.fillRect(7, 7, board.width - 14, board.height - 14);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f6d9a2';
    ctx.font = 'bold 29px sans-serif';
    ctx.fillText(`TRAMO ${i + 1}`, 256, 61);
    ctx.fillStyle = '#fff8ec';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText(section.label, 256, 119, 464);
    const texture = new THREE.CanvasTexture(board);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(signGeo, new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
    sign.name = `cocora-board-${i + 1}`;
    sign.position.set(p.x - 0.063 * Math.sin(p.yaw), y + 1.30, p.z - 0.063 * Math.cos(p.yaw));
    sign.rotation.y = p.yaw + Math.PI;
    group.add(sign);
    // A dashed stripe makes the forward entry readable from above and from
    // the driver's seat. Both ends of each dash follow the analytic terrain.
    for (let j = -3; j <= 3; j++) {
      const start = j * 0.53 - 0.16;
      const end = start + 0.32;
      for (const [s, o] of [[-0.04, start], [0.04, start], [-0.04, end], [-0.04, end], [0.04, start], [0.04, end]]) {
        routePoint(section.entry + s, o, p);
        stripes.push(p.x, terrain.heightAt(p.x, p.z) + 0.029, p.z);
      }
    }
  }
  const line = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(stripes, 3));
  group.add(posts, new THREE.Mesh(line, new THREE.MeshBasicMaterial({ color: 0xf6d9a2, side: THREE.DoubleSide })));
  return group;
}
