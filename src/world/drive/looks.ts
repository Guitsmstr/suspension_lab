import * as THREE from 'three';
import { breathe } from '../cocora/air';
import { foliage, palmCrown, treeGeometry, trunkGeometry } from '../cocora/foliage';
import { loadScan } from '../cocora/scenery';
import { ROCK_SINK } from '../cocora/solidShapes';
import { cocoraTexture } from '../cocora/textures';
import { floraLooks } from './flora';
import { floraArrived } from './flora/atlas';
import { shapeOf } from './floraSpecies';
import { palmCrownSize, palmGirth, rockShape, stretch, type Plant } from './species';

/** One mesh of a plant: the same shape and material for all of its kind. */
export interface Part {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.Material;
  /** Writes the matrix of this part for a plant. */
  readonly place: (p: Readonly<Plant>, out: THREE.Object3D) => void;
  /** Wood and stone keep their own colour; leaves take the tint of the plant. */
  readonly tinted?: boolean;
  /** Triangles in the shadow pass, when fewer are enough. */
  readonly shadowCount?: number;
  /** Factor its material puts on the texture, for the pictures on the cards. */
  readonly gain?: THREE.Color;
  /** This part is the crown of a palm: its card stands on a trunk of its own. */
  readonly crown?: boolean;
}

/** A plant at one level of detail, drawn between two distances from the car [m]. */
export interface Lod {
  readonly from: number;
  readonly to: number;
  readonly parts: readonly Part[];
  readonly shadow: boolean;
}

/** Frame of the picture around a plant of size 1 [m], and the colour of its border. */
export interface Card {
  readonly width: number;
  readonly height: number;
  /** Lower edge above the foot, or below the head of the trunk. */
  readonly low: number;
  /** Only the crown is pictured, on top of a trunk as tall as the plant. */
  readonly crown?: boolean;
}

export interface Look {
  readonly species: readonly string[];
  /** Which of several shapes it is; the looks of a set follow each other. */
  readonly piece?: number;
  /** Small ones vanish sooner: metres of view per unit of size. */
  readonly perSize?: number;
  readonly lods: readonly Lod[];
  /** Beyond its last level a card takes over. */
  readonly card?: Card;
}

/** Distance over which one level of detail dissolves into the next [m]. */
export const DISSOLVE = 5;

const upright = (sink: number) => (p: Readonly<Plant>, o: THREE.Object3D): void => {
  o.position.set(p.x, p.y - sink, p.z);
  o.rotation.set(0, p.yaw, 0);
  o.scale.set(p.size, p.size * stretch(p), p.size);
};
const palmTrunk = (p: Readonly<Plant>, o: THREE.Object3D): void => {
  const lean = (p.u - 0.5) * 0.07, girth = palmGirth(p);
  o.position.set(p.x, p.y - 0.3, p.z);
  o.rotation.set(lean, p.yaw, lean * 0.7);
  o.scale.set(girth, p.size, girth);
};
const top = new THREE.Vector3();
const palmTop = (p: Readonly<Plant>, o: THREE.Object3D): void => {
  palmTrunk(p, o);
  o.updateMatrix();
  o.position.copy(top.set(0, 1, 0).applyMatrix4(o.matrix));
  o.scale.setScalar(palmCrownSize(p));
};
const scanned = (sink: number, scale: number) => (p: Readonly<Plant>, o: THREE.Object3D): void => {
  o.position.set(p.x, p.y - p.size * sink, p.z);
  o.rotation.set(0, p.yaw, 0);
  o.scale.setScalar(p.size * scale);
};

const scan = (species: string[], mesh: THREE.Mesh, piece: number, to: number, perSize: number, sink: number, scale: number, shadow: boolean): Look => ({
  species, piece, perSize, lods: [{ from: 0, to, shadow, parts: [{ geometry: mesh.geometry, material: breathe((mesh.material as THREE.Material).clone()), place: scanned(sink, scale), tinted: true }] }],
});

export interface Scans { readonly rocks: readonly THREE.Mesh[]; readonly ferns: readonly THREE.Mesh[] }

export async function loadScans(): Promise<Scans> {
  const [rocks, ferns] = await Promise.all([loadScan('rock_moss_set_02'), loadScan('fern_02'), floraArrived()]);
  return { rocks, ferns };
}

/** Shapes of every species of `species.ts`. The low level draws plainer shapes at the same places. */
export function buildLooks(reduced: boolean, { rocks, ferns }: Scans): Look[] {
  const bark = (): THREE.Material => breathe(new THREE.MeshStandardMaterial({ map: cocoraTexture('bark_c'), normalMap: cocoraTexture('bark_n', false), color: 0xb5babb, roughness: 0.92 }));
  const wood = (): THREE.Material => breathe(new THREE.MeshStandardMaterial({ map: cocoraTexture('bark_c'), color: 0x5d4f41, roughness: 1 }));
  const palm = (sides: number, rings: number, fronds: number, segs: number, folded: boolean): Part[] => [
    { geometry: trunkGeometry(sides, rings), material: bark(), place: palmTrunk },
    { geometry: palmCrown(fronds, segs, folded, 0xc0c0a), material: foliage('frond', 0.13), place: palmTop, tinted: true, gain: new THREE.Color(0.86, 0.92, 0.86), crown: true },
  ];
  const tree = (seed: number, sprigs: number, shape: 'round' | 'tall' | 'shrub'): Part[] => {
    const { leaf, trunk } = treeGeometry(0xc0c0a + seed, sprigs, shape), shade = leaf.getAttribute('color').array;
    // The drive runs right under the crowns: light that comes through them reaches the inside too.
    for (let i = 0; i < shade.length; i++) shade[i] = 0.2 + 0.8 * shade[i];
    const parts: Part[] = [{ geometry: leaf, material: foliage('leaves', 0.05), place: upright(0.15), tinted: true, shadowCount: leaf.userData.shadowCount as number, gain: new THREE.Color(2.05, 1.82, 1.62) }];
    if (trunk) parts.push({ geometry: trunk, material: wood(), place: upright(0.15) });
    return parts;
  };
  const near = reduced ? 26 : 40, mid = reduced ? 70 : 96, shadow = !reduced;
  return [
    {
      species: ['palm'], card: { width: 10.4, height: 8.6, low: -5, crown: true }, lods: [
        { from: 0, to: near + 15, shadow, parts: reduced ? palm(7, 6, 14, 4, true) : palm(12, 6, 24, 7, true) },
        { from: near + 15, to: mid + 30, shadow: false, parts: palm(5, 1, reduced ? 9 : 12, 3, false) },
      ],
    },
    {
      species: ['round'], card: { width: 9.4, height: 10, low: -0.3 }, lods: [
        { from: 0, to: near, shadow, parts: tree(0, reduced ? 160 : 380, 'round') },
        { from: near, to: mid, shadow: false, parts: tree(0, reduced ? 60 : 120, 'round') },
      ],
    },
    {
      species: ['tall'], card: { width: 7, height: 12.6, low: -0.3 }, lods: [
        { from: 0, to: near, shadow, parts: tree(1, reduced ? 120 : 270, 'tall') },
        { from: near, to: mid, shadow: false, parts: tree(1, reduced ? 50 : 100, 'tall') },
      ],
    },
    { species: ['shrub'], lods: [{ from: 0, to: reduced ? 70 : 105, shadow, parts: tree(2, reduced ? 38 : 74, 'shrub') }] },
    ...rocks.map((mesh, piece) => scan(['boulder', 'stone'], mesh, piece, 115, 90, ROCK_SINK, 1, shadow)),
    ...ferns.map((mesh, piece) => scan(['fern'], mesh, piece, reduced ? 34 : 60, 34, 0.03, 1.1, false)),
    ...floraLooks(reduced),
  ];
}

/** Which shape of a set a plant takes. */
export const pieceOf = (species: string, pieces: number, p: Readonly<Plant>): number => species === 'boulder' || species === 'stone' ? rockShape(p) : shapeOf(p, pieces);
