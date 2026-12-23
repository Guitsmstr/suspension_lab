import * as THREE from 'three';

/** Mean colour of each layer, shown until its file arrives. */
const MEAN: Record<string, string> = {
  pasture_c: '#2e2e15', canopy_c: '#293115', clay_c: '#6e4227', stones_c: '#93806b', pebbles_c: '#7f7569', rock_c: '#8c8378', bark_c: '#9c9080',
};
const cache = new Map<string, THREE.Texture>();
const arrivals: Promise<void>[] = [];

/** Resolves when every texture asked for so far has arrived. */
export const texturesArrived = (): Promise<unknown> => Promise.all(arrivals);

/** Ground layers in the order the shader indexes them. */
export const GROUND_LAYERS = ['clay', 'stones', 'pebbles', 'rock', 'pasture', 'canopy'] as const;
const LAYER_SIZE = 1024;

function placeholder(color: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
  }
  return canvas;
}

/** Shared Cocora textures: each file is requested once, on first use, and survives a quality change. */
export function cocoraTexture(name: string, srgb = true, repeat = true): THREE.Texture {
  let t = cache.get(name);
  if (t) return t;
  const texture = t = new THREE.Texture();
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.userData.shared = true;
  cache.set(name, t);
  // Headless checks build the same geometry without a DOM.
  if (typeof document === 'undefined') return t;
  // Alpha cut-outs stay invisible until loaded; layers start at their mean.
  const flat = srgb ? MEAN[name] : '#8080ff';
  t.image = placeholder(flat ?? 'transparent');
  t.needsUpdate = true;
  arrivals.push(new THREE.ImageLoader().loadAsync(`/assets/cocora/${name}.webp`).then((image) => {
    texture.dispose();
    texture.image = image;
    texture.needsUpdate = true;
  }));
  return t;
}

/**
 * All ground layers in one array texture, so the shader needs one sampler for
 * colour and one for normals. Shows the mean colours until every file is in.
 * Built once, on first use, for every world that shows this ground.
 */
export function groundLayers(kind: 'c' | 'n'): THREE.DataArrayTexture {
  return layers[kind] ??= loadLayers(kind);
}

const layers: { c?: THREE.DataArrayTexture; n?: THREE.DataArrayTexture } = {};

function loadLayers(kind: 'c' | 'n'): THREE.DataArrayTexture {
  const count = GROUND_LAYERS.length, srgb = kind === 'c';
  const flat = new Uint8Array(GROUND_LAYERS.flatMap((name) => {
    const color = srgb ? parseInt(MEAN[`${name}_c`].slice(1), 16) : 0x8080ff;
    return [color >> 16, (color >> 8) & 255, color & 255, 255];
  }));
  const texture = new THREE.DataArrayTexture(flat, 1, 1, count);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  // Grazing angles show in the colour; in the normals they only cost time.
  texture.anisotropy = srgb ? 4 : 1;
  texture.userData.shared = true;
  texture.needsUpdate = true;
  if (typeof document === 'undefined') return texture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = LAYER_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return texture;
  // Row 0 of an array layer is its lower edge.
  ctx.setTransform(1, 0, 0, -1, 0, LAYER_SIZE);
  const bytes = LAYER_SIZE * LAYER_SIZE * 4, data = new Uint8Array(bytes * count);
  let left = count;
  GROUND_LAYERS.forEach((name, i) => arrivals.push(new THREE.ImageLoader().loadAsync(`/assets/cocora/${name}_${kind}.webp`).then((image) => {
    ctx.drawImage(image, 0, 0, LAYER_SIZE, LAYER_SIZE);
    data.set(ctx.getImageData(0, 0, LAYER_SIZE, LAYER_SIZE).data, i * bytes);
    if (--left > 0) return;
    texture.dispose();
    texture.image = { data, width: LAYER_SIZE, height: LAYER_SIZE, depth: count };
    texture.needsUpdate = true;
  })));
  return texture;
}
