/**
 * PLACEHOLDER for the streamed world of the Paseo del Cocora (E2-S15 T3): the
 * same public surface over a coarse coloured ground around the car. To be
 * replaced; nothing here is meant to be kept.
 */
import * as THREE from 'three';
import type { ObstacleSampler, TrailWheelSample } from '../../vehicle/vehicle';
import type { Mood } from '../environment';
import { valleyMood } from '../cocora/light';
import { buildCocoraSky } from '../cocora/sky';
import { WheelEffects } from '../cocora/wheelEffects';
import { SolidStore } from '../solids';
import { LAND_BOUND } from './land';
import { DriveTerrain } from './terrain';

const SIDE = 121, CELL = 4, MOVE = 40;
/** Rendered once for the app: the reflections do not change from visit to visit. */
let sharedMood: Mood | null = null;

export class DriveWorld {
  readonly group = new THREE.Group();
  readonly terrain = new DriveTerrain();
  readonly obstacles: ObstacleSampler = new SolidStore();
  readonly bounds = LAND_BOUND;
  effects: WheelEffects;
  private readonly ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private readonly sky: THREE.Object3D;
  private centreX = Infinity;
  private centreZ = Infinity;

  constructor(private isReduced: boolean) {
    this.group.name = 'drive-world';
    const geometry = new THREE.PlaneGeometry((SIDE - 1) * CELL, (SIDE - 1) * CELL, SIDE - 1, SIDE - 1).rotateX(-Math.PI / 2);
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SIDE * SIDE * 3), 3));
    this.ground = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    this.ground.receiveShadow = true;
    this.effects = new WheelEffects(isReduced, this.terrain);
    this.sky = buildCocoraSky(isReduced);
    this.group.add(this.ground, this.sky, this.effects.group);
  }

  get reduced(): boolean {
    return this.isReduced;
  }

  setReduced(reduced: boolean): void {
    if (reduced === this.isReduced) return;
    this.isReduced = reduced;
    const dirt = this.effects.dirt;
    this.group.remove(this.effects.group);
    dispose(this.effects.group);
    this.effects = new WheelEffects(reduced, this.terrain, dirt);
    this.group.add(this.effects.group);
  }

  prepare(x: number, z: number): Promise<void> {
    this.build(x, z);
    return Promise.resolve();
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the real world uses every argument
  animate(_dt: number, x: number, z: number, _speed: number, _wheels: readonly Readonly<TrailWheelSample>[], _camera: THREE.Camera): void {
    if (Math.abs(x - this.centreX) > MOVE || Math.abs(z - this.centreZ) > MOVE) this.build(x, z);
  }

  clearVisit(): void {
    this.effects.clear(true);
  }

  dispose(): void {
    dispose(this.group);
  }

  mood(renderer: THREE.WebGLRenderer): Mood {
    return (sharedMood ??= valleyMood(renderer));
  }

  private build(x: number, z: number): void {
    this.centreX = Math.round(x / CELL) * CELL;
    this.centreZ = Math.round(z / CELL) * CELL;
    const { position, color } = this.ground.geometry.attributes;
    const at = { s: 0, o: 0, distanceSq: 0, halfWidth: 0, span: 0 };
    const half = (SIDE - 1) / 2 * CELL;
    for (let j = 0, k = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++, k++) {
        const px = this.centreX - half + i * CELL, pz = this.centreZ - half + j * CELL;
        this.terrain.project(px, pz, at);
        const trail = at.span >= 0 && Math.abs(at.o) < at.halfWidth + 1.5;
        position.setXYZ(k, px, this.terrain.heightAt(px, pz) - 0.05, pz);
        color.setXYZ(k, trail ? 0.19 : 0.07, trail ? 0.11 : 0.12, trail ? 0.06 : 0.03);
      }
    }
    position.needsUpdate = color.needsUpdate = true;
    this.ground.geometry.computeVertexNormals();
    this.ground.geometry.computeBoundingSphere();
  }
}

function dispose(root: THREE.Object3D): void {
  root.traverse((object) => {
    const { geometry, material } = object as THREE.Mesh;
    geometry?.dispose();
    for (const each of Array.isArray(material) ? material : material ? [material] : []) each.dispose();
  });
}
