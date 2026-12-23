import * as THREE from 'three';

/** The renderer once there is one; tests and the time before the first frame do without. */
export const GPU: { renderer: THREE.WebGLRenderer | null } = { renderer: null };

/**
 * Replaces rectangles of a texture with one call each. The update ranges of
 * three.js send a call per row, and hundreds of them in a frame are a hitch.
 */
export class BlockUpload {
  private readonly block: THREE.DataTexture;
  private readonly corner = new THREE.Vector2();

  constructor(private readonly texture: THREE.DataTexture, width: number, height: number) {
    this.block = new THREE.DataTexture(null, width, height, texture.format as THREE.PixelFormat, texture.type);
  }

  /** `data` is the block itself, and is already part of the texture's own data. */
  put(data: Uint8Array | Float32Array, x: number, y: number): void {
    if (!GPU.renderer) {
      this.texture.needsUpdate = true;
      return;
    }
    this.block.image.data = data as Uint8Array<ArrayBuffer>;
    GPU.renderer.copyTextureToTexture(this.block, this.texture, null, this.corner.set(x, y));
  }
}
