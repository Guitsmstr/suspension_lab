import * as THREE from 'three';
import { frailejon, type Age } from './flora/frailejon';
import { floraMaterial } from './flora/material';
import { chite, cushion, tussock } from './flora/moor';
import { ARCH, BROAD_ARCH, ENCENILLO, LAUREL, forestTree, type TreeForm } from './flora/trees';
import { bromeliad, ferns, mossyLog, treeFern, yarumo } from './flora/undergrowth';
import { logTilt, reachYaw } from './floraSpecies';
import type { Card, Look, Part } from './looks';
import { stretch, type Plant } from './species';

/** Shapes of the páramo and the cloud forest; how much grows where is in `floraSpecies.ts`. */

type Build = (seed: number, reduced: boolean) => THREE.BufferGeometry;
type Place = Part['place'];

/** The far cards stretch every tree alike, so its shapes do too. */
const tree = (yaw: (p: Readonly<Plant>) => number): Place => (p, o) => {
  o.position.set(p.x, p.y, p.z);
  o.rotation.set(0, yaw(p), 0);
  o.scale.set(p.size, p.size * stretch(p), p.size);
};
const upright = tree((p) => p.yaw), reaching = tree(reachYaw);
const low: Place = (p, o) => {
  o.position.set(p.x, p.y, p.z);
  o.rotation.set(0, p.yaw, 0);
  o.scale.setScalar(p.size);
};
const lying: Place = (p, o) => {
  low(p, o);
  o.rotation.z = Math.atan(logTilt(p));
};

/** Share of the sky that plants under the trees see. */
const UNDER = 0.72;

/** How far a plant is drawn, and how far with all its leaves [m]; `perSize` as in `Fading`. */
type Reach = Pick<Look, 'to' | 'coarse' | 'whole' | 'perSize' | 'widen' | 'card'>;

export function floraLooks(reduced: boolean): Look[] {
  const far = reduced ? 0.7 : 1, close = reduced ? 0.6 : 1;
  const look = (species: string, build: Build, seed: number, { to, whole, card, ...reach }: Reach, place: Place, extra: Partial<Look> = {}, casts = !reduced, open = 1): Look => ({
    species: [species], ...reach, to: to * far, whole: whole! * close, card, fade: card ? 18 * far : 8, shadow: casts,
    parts: [{ geometry: build(seed, reduced), material: floraMaterial(open), place, tinted: true }], ...extra,
  });
  const aged = (age: Age): Build => (seed, plain) => frailejon(seed, age, plain);
  // The picture shows the foot in the ground too, so that no trunk touches the next picture of the sheet.
  const card = (width: number, height: number, root: number, through: number, tone: Card['tone']): Card => ({ width, height: height + root, low: -root, through, tone });
  const bent = (form: TreeForm): Build => (seed, plain) => forestTree(seed, form, plain);
  const lowFrailejones: readonly (readonly [Age, number])[] = [['young', 20], ['young', 21], ['adult', 22], ['adult', 23]];
  return [
    look('frailejon-old', aged('old'), 21, { to: 98, whole: 32, card: card(1.7, 3.8, 0.7, 0.08, [0.96, 0.92, 1.07]) }, upright),
    look('frailejon-adult', aged('adult'), 20, { to: 98, whole: 32, card: card(1.7, 1.9, 0.7, 0.08, [1.05, 1.00, 1.24]) }, upright),
    look('encenillo', bent(ENCENILLO), 70, { to: 98, coarse: 24, whole: 24, card: card(13.4, 8.4, 1.3, 0.75, [1.01, 1.01, 1.14]) }, reaching),
    look('laurel', bent(LAUREL), 80, { to: 98, coarse: 24, whole: 24, card: card(13.6, 11.2, 1.3, 0.75, [1.03, 1.03, 1.19]) }, reaching),
    look('yarumo', yarumo, 90, { to: 98, whole: 40, widen: 0.38, card: card(7.4, 10.9, 1.3, 0.45, [1.00, 1.00, 1.03]) }, upright),
    look('tree-fern', treeFern, 100, { to: 98, whole: 50, widen: 0.6, card: card(5.6, 5.4, 1.1, 0.8, [0.76, 0.74, 0.92]) }, upright),
    ...lowFrailejones.map(([age, seed], piece) => look('frailejon-low', aged(age), seed, { to: 124, whole: 27, widen: age === 'young' ? 0.95 : 0.6, perSize: 130 }, low, { piece })),
    ...[ARCH, BROAD_ARCH].map((form, piece) => look('arch', bent(form), 200 + piece, { to: 118, coarse: 24, whole: 24 }, reaching, { piece })),
    ...[60, 61].map((seed, piece) => look('chite', chite, seed, { to: 120, whole: 50, perSize: 110 }, low, { piece })),
    look('cushion', cushion, 50, { to: 90, whole: 90, perSize: 80 }, low, {}, false),
    look('mossy-log', mossyLog, 131, { to: 110, whole: 45, perSize: 110 }, lying, {}, false, UNDER),
    ...[110, 111].map((seed, piece) => look('bromeliad', bromeliad, seed, { to: 90, whole: 60, perSize: 62 }, low, { piece }, false, UNDER)),
    ...[40, 41, 42].map((seed, piece) => look('tussock', tussock, seed, { to: 110, whole: 32, widen: 0.62, perSize: 90 }, low, { species: ['tussock', 'clump'], piece }, false)),
    look('fern-clump', ferns, 121, { to: 90, whole: 50, perSize: 62 }, low, {}, false, UNDER),
  ];
}
