import * as THREE from 'three';
import { breathe } from '../cocora/air';
import { foliage, palmCrown, treeGeometry, trunkGeometry } from '../cocora/foliage';
import { loadScan } from '../cocora/scenery';
import { ROCK_SINK } from '../cocora/solidShapes';
import { cocoraTexture } from '../cocora/textures';
import type { Fading } from './dissolve';
import { floraLooks } from './flora';
import { floraArrived } from './flora/atlas';
import { shapeOf } from './floraSpecies';
import { palmCrownSize, palmGirth, rockShape, stretch, type Plant } from './species';
import { coarsened, thinned } from './thinning';

/** One mesh of a plant: the same shape and material for all of its kind. */
export interface Part {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.Material;
  /** Writes the matrix of this part for a plant. */
  readonly place: (p: Readonly<Plant>, out: THREE.Object3D) => void;
  /** Wood and stone keep their own colour; leaves take the tint of the plant. */
  readonly tinted?: boolean;
  /** Factor its material puts on the texture, for the pictures on the cards. */
  readonly gain?: THREE.Color;
  /** In flower: its texture gives light and shade only, and the tint all of the colour. */
  readonly petals?: boolean;
  /** This part is the crown of a palm: its card stands on a trunk of its own. */
  readonly crown?: boolean;
}

/** Frame of the picture around a plant of size 1 [m], and the colour of its border. */
export interface Card {
  readonly width: number;
  readonly height: number;
  /** Lower edge above the foot, or below the head of the trunk. */
  readonly low: number;
  /** Only the crown is pictured, on top of a trunk as tall as the plant. */
  readonly crown?: boolean;
  /** What the light of the cards takes from the colour of the plant, given back to its picture. Measured where the card takes over. */
  readonly tone: readonly [number, number, number];
  /** Share of sun that shines through its leaves. */
  readonly through: number;
}

export interface Look extends Fading {
  readonly species: readonly string[];
  /** Which of several shapes it is; the looks of a set follow each other. */
  readonly piece?: number;
  /** The same shapes at every distance; what is far has fewer and wider leaves (`thinning.ts`). */
  readonly parts: readonly Part[];
  readonly shadow: boolean;
  /** Distance from which bends of a few centimetres in its leaves are left out [m]. */
  readonly coarse?: number;
  /** At the end of its reach a card takes over. */
  readonly card?: Card;
}
/** Plants cast their own shadow to here [m]; beyond the live shadows the ground has them painted on. */
export const SHADOWS = 42;
/** Where fewer triangles are sent for a plant [m]: first coarser ones, then, when it loses leaves with distance, only those of the leaves that stay. */
export const bandsOf = ({ whole, coarse, to }: Readonly<Look>): number[] => (whole ? [0, coarse ?? SHADOWS, coarse ? 50 : 76, 76].filter((d, i, all) => d < to * 0.85 && d !== all[i - 1]) : coarse ? [0, coarse] : [0]);
/** Distance over which a tree dissolves into its card [m]. */
const HANDOVER = 18;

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
  species, piece, perSize, to, fade: 6, shadow, parts: [{ geometry: mesh.geometry, material: breathe((mesh.material as THREE.Material).clone()), place: scanned(sink, scale), tinted: true }],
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
  const crown = thinned(reduced ? palmCrown(14, 4, true, 0xc0c0a) : palmCrown(24, 7, true, 0xc0c0a), 0, 3);
  const tree = (seed: number, sprigs: number, shape: 'round' | 'tall' | 'shrub'): Part[] => {
    const { leaf, trunk } = treeGeometry(0xc0c0a + seed, sprigs, shape), shade = leaf.getAttribute('color').array;
    // The drive runs right under the crowns: light that comes through them reaches the inside too.
    for (let i = 0; i < shade.length; i++) shade[i] = 0.2 + 0.8 * shade[i];
    const parts: Part[] = [{ geometry: thinned(leaf, Math.ceil(sprigs * 0.13)), material: foliage('leaves', 0.05), place: upright(0.15), tinted: true, gain: new THREE.Color(2.05, 1.82, 1.62) }];
    if (trunk) parts.push({ geometry: trunk, material: wood(), place: upright(0.15) });
    return parts;
  };
  const round = tree(0, reduced ? 160 : 380, 'round'), bloom = round.map((part, i): Part => (i === 0 ? { ...part, material: foliage('petals', 0.05), petals: true, gain: new THREE.Color(1, 1, 1) } : { ...part, material: wood() }));
  const shadow = !reduced, to = reduced ? 72 : 98, whole = reduced ? 22 : 26;
  return [
    {
      species: ['palm'], card: { width: 10.4, height: 8.6, low: -5, crown: true, tone: [1.60, 1.40, 1.71], through: 1 }, to: to + 22, fade: HANDOVER, whole, widen: 0.75, shadow, parts: [
        { geometry: reduced ? trunkGeometry(7, 6) : trunkGeometry(12, 6), material: bark(), place: palmTrunk },
        { geometry: crown, material: foliage('frond', 0.13), place: palmTop, tinted: true, gain: new THREE.Color(0.86, 0.92, 0.86), crown: true },
      ],
    },
    { species: ['round'], card: { width: 9.4, height: 10, low: -0.3, tone: [1.06, 1.05, 1.15], through: 1 }, to, fade: HANDOVER, whole, shadow, parts: round },
    { species: ['bloom'], card: { width: 9.4, height: 10, low: -0.3, tone: [1.06, 1.05, 1.15], through: 1 }, to, fade: HANDOVER, whole, shadow, parts: bloom },
    { species: ['tall'], card: { width: 7, height: 12.6, low: -0.3, tone: [1.05, 1.04, 1.10], through: 1 }, to, fade: HANDOVER, whole, shadow, parts: tree(1, reduced ? 120 : 270, 'tall') },
    { species: ['shrub'], to: to + 20, fade: 30, whole, shadow, parts: tree(2, reduced ? 38 : 74, 'shrub') },
    ...rocks.map((mesh, piece) => scan(['boulder', 'stone'], mesh, piece, reduced ? 115 : 124, 110, ROCK_SINK, 1, shadow)),
    ...ferns.map((mesh, piece): Look => {
      const look = scan(['fern'], mesh, piece, reduced ? 54 : 84, 58, 0.03, 1.1, false);
      return { ...look, coarse: 24, parts: [{ ...look.parts[0], geometry: coarsened(mesh.geometry, 0.09) }] };
    }),
    ...floraLooks(reduced),
  ];
}

/** Which shape of a set a plant takes. */
export const pieceOf = (species: string, pieces: number, p: Readonly<Plant>): number => species === 'boulder' || species === 'stone' ? rockShape(p) : shapeOf(p, pieces);
