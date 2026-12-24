import * as THREE from 'three';

/** Mean colour of each layer, shown until its file arrives. */
const MEAN: Record<string, string> = {
  pasture_c: '#2e2e15', canopy_c: '#293115', clay_c: '#6e4227', stones_c: '#93806b', pebbles_c: '#7f7569', rock_c: '#8c8378', bark_c: '#9c9080',
};
const cache = new Map<string, THREE.Texture>();
const arrivals: Promise<void>[] = [];

/** Resolves when every texture asked for so far has arrived. */
export const texturesArrived = (): Promise<unknown> => Promise.all(arrivals);

/**
 * Ground layers in the order the shader indexes them. A photograph of earth or
 * grass hardly leaves one plane of colours: each is a base and two axes in
 * linear light, right to 1/255 for most texels, so relief fits beside it.
 */
const LAYERS = {
  clay: [[0.0827, -0.0440, -0.0634], [0.9020, 0.5883, 0.3577], [-0.1107, 0.0909, 0.1298]],
  stones: [[0.1593, 0.0234, -0.0526], [0.6177, 0.4948, 0.3679], [-0.1236, 0.0546, 0.1340]],
  pebbles: [[0.1276, 0.0071, -0.0730], [0.7008, 0.6200, 0.4979], [-0.1301, 0.0321, 0.1432]],
  rock: [[0.0686, 0.0002, -0.0612], [0.6222, 0.5881, 0.5498], [-0.0859, 0.0064, 0.0903]],
  pasture: [[-0.0004, 0.0090, -0.0092], [0.0984, 0.0997, 0.0446], [0.0075, -0.0125, 0.0115]],
  canopy: [[-0.0063, 0.0104, -0.0001], [0.0837, 0.1239, 0.0326], [0.0238, -0.0162, 0.0006]],
} as const;
type Layer = keyof typeof LAYERS;
const NAMES = Object.keys(LAYERS) as Layer[];
/** Number of each layer in the texture. */
export const LAYER = Object.fromEntries(NAMES.map((name, i) => [name, i])) as Record<Layer, number>;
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

let layers: THREE.DataArrayTexture | undefined;
/** Reads the texture of `groundLayers`: `toneOf` gives the colour of a sample, and its last two numbers are the relief. */
export const LAYERS_GLSL = /* glsl */`
uniform sampler2DArray layers;
const vec3 AXES[${NAMES.length * 3}] = vec3[](${NAMES.flatMap((name) => LAYERS[name].map((axis) => `vec3(${axis.map((v) => v.toFixed(4)).join(', ')})`)).join(', ')});
vec3 toneOf(vec4 texel, int k) { return max(AXES[k * 3] + texel.x * AXES[k * 3 + 1] + texel.y * AXES[k * 3 + 2], 0.); }`;

/** Linear light of a byte of a picture. */
const light = Float32Array.from({ length: 256 }, (_, v) => new THREE.Color().setRGB(v / 255, 0, 0, THREE.SRGBColorSpace).r);

/** Writes the colours of `picture` along the axes of a layer into the first two of every four bytes. */
function writeTones(name: Layer, picture: ArrayLike<number>, out: Uint8Array): void {
  const [base, ...axes] = LAYERS[name];
  axes.forEach((axis, k) => {
    const [r, g, b] = axis.map((v) => v / (axis[0] ** 2 + axis[1] ** 2 + axis[2] ** 2) * 255), from = r * base[0] + g * base[1] + b * base[2] - 0.5;
    for (let i = 0; i < picture.length; i += 4) {
      const v = r * light[picture[i]] + g * light[picture[i + 1]] + b * light[picture[i + 2]] - from;
      out[i + k] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  });
}

/**
 * All ground layers in one array texture, colour and relief together, so the
 * shader needs one sampler and reads once. Shows the mean colours until every
 * file is in. Built once, on first use, for every world that shows this ground.
 */
export function groundLayers(): THREE.DataArrayTexture {
  return layers ??= loadLayers();
}

function loadLayers(): THREE.DataArrayTexture {
  const count = NAMES.length, flat = new Uint8Array(count * 4).fill(128);
  NAMES.forEach((name, i) => {
    const color = parseInt(MEAN[`${name}_c`].slice(1), 16);
    writeTones(name, [color >> 16, (color >> 8) & 255, color & 255, 255], flat.subarray(i * 4, i * 4 + 4));
  });
  const texture = new THREE.DataArrayTexture(flat, 1, 1, count);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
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
  const read = async (file: string): Promise<Uint8ClampedArray> => {
    const image = await new THREE.ImageLoader().loadAsync(`/assets/cocora/${file}.webp`);
    ctx.drawImage(image, 0, 0, LAYER_SIZE, LAYER_SIZE);
    return ctx.getImageData(0, 0, LAYER_SIZE, LAYER_SIZE).data;
  };
  let left = count;
  arrivals.push(...NAMES.map(async (name, i) => {
    const out = data.subarray(i * bytes, (i + 1) * bytes), [colour, relief] = await Promise.all([read(`${name}_c`), read(`${name}_n`)]);
    writeTones(name, colour, out);
    for (let k = 0; k < bytes; k += 4) { out[k + 2] = relief[k]; out[k + 3] = relief[k + 1]; }
    if (--left > 0) return;
    texture.dispose();
    texture.image = { data, width: LAYER_SIZE, height: LAYER_SIZE, depth: count };
    texture.needsUpdate = true;
  }));
  return texture;
}
