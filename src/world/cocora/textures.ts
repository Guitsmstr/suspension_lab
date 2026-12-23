import * as THREE from 'three';

/** Mean colour of each layer, shown until its file arrives. */
const MEAN: Record<string, string> = {
  grass_c: '#978359', clay_c: '#6e4227', stones_c: '#93806b', pebbles_c: '#7f7569', rock_c: '#6c6a56', bark_c: '#9c9080',
};
const cache = new Map<string, THREE.Texture>();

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
  new THREE.ImageLoader().load(`/assets/cocora/${name}.webp`, (image) => {
    texture.dispose();
    texture.image = image;
    texture.needsUpdate = true;
  });
  return t;
}
