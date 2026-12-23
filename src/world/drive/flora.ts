import * as THREE from 'three';
import { frailejon, type Age } from './flora/frailejon';
import { floraMaterial } from './flora/material';
import { chite, cushion, tussock } from './flora/moor';
import { ARCH, BROAD_ARCH, ENCENILLO, LAUREL, forestTree, type TreeForm } from './flora/trees';
import { bromeliad, ferns, mossyLog, treeFern, yarumo } from './flora/undergrowth';
import type { Detail } from './flora/weave';
import { logTilt, reachYaw } from './floraSpecies';
import type { Card, Look, Part } from './looks';
import { stretch, type Plant } from './species';

/** Shapes of the páramo and the cloud forest; how much grows where is in `floraSpecies.ts`. */

type Build = (seed: number, detail: Detail, reduced: boolean) => THREE.BufferGeometry;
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

/** Far cards light every leaf as a green one; this gives wool its silver back. */
const WOOLLY = new THREE.Color(1.14, 1.12, 1.27);
/** Share of the sky that plants under the trees see. */
const UNDER = 0.72;

export function floraLooks(reduced: boolean): Look[] {
  const shadow = !reduced, far = reduced ? 0.7 : 1, close = reduced ? 0.6 : 1;
  const part = (geometry: THREE.BufferGeometry, place: Place, open: number, gain?: THREE.Color): Part => ({ geometry, material: floraMaterial(open), place, tinted: true, gain, shadowCount: geometry.userData.shadowCount as number | undefined });
  /** Two levels of one shape: full up close, plain from `near` to `to` [m]. */
  const look = (species: string, build: Build, seed: number, near: number, to: number, place: Place, extra: Partial<Look> = {}, casts = shadow, open = 1, gain?: THREE.Color): Look => ({
    species: [species], ...extra, lods: [
      { from: 0, to: near * close, shadow: casts, parts: [part(build(seed, 'near', reduced), place, open, gain)] },
      { from: near * close, to: to * far, shadow: false, parts: [part(build(seed, 'mid', reduced), place, open)] },
    ],
  });
  const aged = (age: Age): Build => (seed, detail, plain) => frailejon(seed, age, detail, plain);
  // The picture shows the foot in the ground too, so that no trunk touches the next picture of the sheet.
  const card = (width: number, height: number, root: number, fringe: number): { card: Card } => ({ card: { width, height: height + root, low: -root, fringe } });
  const bent = (form: TreeForm): Build => (seed, detail, plain) => forestTree(seed, form, detail, plain);
  const lowFrailejones: readonly (readonly [Age, number])[] = [['young', 20], ['young', 21], ['adult', 22], ['adult', 23]];
  return [
    look('frailejon-old', aged('old'), 21, 26, 88, upright, card(1.7, 3.8, 0.7, 0x9a9d8e), shadow, 1, WOOLLY),
    look('frailejon-adult', aged('adult'), 20, 26, 88, upright, card(1.7, 1.9, 0.7, 0xa6aa9a), shadow, 1, WOOLLY),
    look('encenillo', bent(ENCENILLO), 70, 34, 92, reaching, card(13.4, 8.4, 1.3, 0x2c3a18)),
    look('laurel', bent(LAUREL), 80, 34, 92, reaching, card(13.6, 11.2, 1.3, 0x24361c)),
    look('yarumo', yarumo, 90, 36, 100, upright, card(7.4, 10.9, 1.3, 0x707860)),
    look('tree-fern', treeFern, 100, 28, 80, upright, card(5.6, 5.4, 1.1, 0x24360f)),
    ...lowFrailejones.map(([age, seed], piece) => look('frailejon-low', aged(age), seed, 24, 118, low, { piece, perSize: 130 })),
    ...[ARCH, BROAD_ARCH].map((form, piece) => look('arch', bent(form), 200 + piece, 32, 122, reaching, { piece })),
    ...[60, 61].map((seed, piece) => look('chite', chite, seed, 24, 112, low, { piece, perSize: 110 })),
    look('cushion', cushion, 50, 20, 60, low, {}, false),
    look('mossy-log', mossyLog, 131, 26, 90, lying, {}, false, UNDER),
    ...[110, 111].map((seed, piece) => look('bromeliad', bromeliad, seed, 16, 55, low, { piece, perSize: 40 }, false, UNDER)),
    ...[40, 41, 42].map((seed, piece) => look('tussock', tussock, seed, 14, 78, low, { piece, perSize: 62 }, false)),
    look('fern-clump', ferns, 121, 16, 55, low, { perSize: 40 }, false, UNDER),
  ];
}
