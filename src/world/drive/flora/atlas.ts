import * as THREE from 'three';
import cells from './cells.json';

/** Leaves, bark and moss of the drive, baked by `scripts/drive_flora.py`: colour, and relief with sheen in blue. */
export type Cell = keyof typeof cells;
const SIZE = 2048;
/** Tiles carry a rim of their opposite side, which the geometry leaves out. */
const GUTTER = 8;
const TILES: ReadonlySet<Cell> = new Set<Cell>(['thatch', 'cushion', 'bark', 'moss', 'fibre', 'smooth']);

/** Left, bottom, width and height of a cell in texture coordinates. */
export function cellUv(cell: Cell): readonly [number, number, number, number] {
  const [x, y, w, h] = cells[cell], rim = TILES.has(cell) ? GUTTER : 0;
  return [(x + rim) / SIZE, 1 - (y + h - rim) / SIZE, (w - 2 * rim) / SIZE, (h - 2 * rim) / SIZE];
}

const cache = new Map<string, THREE.Texture>();
const arrivals: Promise<void>[] = [];

/** Asks for the atlas and resolves when it is in: the far cards are pictured with it. */
export const floraArrived = (): Promise<unknown> => {
  floraTexture('flora_c');
  floraTexture('flora_n');
  return Promise.all(arrivals);
};

/** Shared for the life of the page, like the Cocora textures; plants stay invisible until the file arrives. */
export function floraTexture(name: 'flora_c' | 'flora_n'): THREE.Texture {
  const known = cache.get(name);
  if (known) return known;
  const texture = new THREE.Texture();
  if (name === 'flora_c') {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
  }
  texture.userData.shared = true;
  cache.set(name, texture);
  // Headless checks build the same geometry without a DOM.
  if (typeof document === 'undefined') return texture;
  const blank = document.createElement('canvas');
  blank.width = blank.height = 1;
  texture.image = blank;
  texture.needsUpdate = true;
  arrivals.push(new THREE.ImageLoader().loadAsync(`/assets/drive/${name}.webp`).then((image) => {
    texture.dispose();
    texture.image = image;
    texture.needsUpdate = true;
  }));
  return texture;
}
