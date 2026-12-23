import * as THREE from 'three';
import { WIND, addAir } from '../../cocora/air';
import { FAR_WOOD_GLSL } from '../../cocora/foliage';
import { floraTexture } from './atlas';
import cells from './cards.json';
import { HANDOVER, LEAF_LIGHT_GLSL } from './material';

/** Pictures of the near plants, taken by `scripts/drive-cards.mjs`: colour, and relief with sheen in blue. */
export type Card = keyof typeof cells;
/** Place in the atlas in texels, from the top left, and size in the world [m]; the stem stands in the middle. */
export const cardCells: Record<Card, { at: number[]; size: number[] }> = cells;
const WIDE = 2048, HIGH = 1024;

export interface CardPlant {
  card: Card;
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  /** Brightness, 1 as painted. */
  tint: number;
  /** Lean of the crown towards the plant's own +X, in metres at the top of the card. */
  lean: number;
  /** Dims with distance like the woods across the valley. */
  wood: boolean;
}

/**
 * Every far plant in one draw: pictures that turn with the eye around their
 * own stem, lit through their relief. Holds up to `capacity`; `set` and
 * `count` change what stands where without new memory.
 */
export class FloraCards {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshLambertMaterial>;
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly cell: THREE.InstancedBufferAttribute;
  private readonly size: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;

  /** `from` and `to`: distances where the cards take over from the 3D plants and where they end [m]. */
  constructor(readonly capacity: number, from: number, to: number) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const make = (name: string, width: number): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * width), width);
      geometry.setAttribute(name, a);
      return a;
    };
    this.at = make('at', 4);
    this.cell = make('cell', 4);
    this.size = make('size', 2);
    this.look = make('look', 4);
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, cardMaterial(from, to));
    this.mesh.name = 'drive-flora-cards';
    // After the hills that hide most of them.
    this.mesh.renderOrder = 1;
    this.mesh.frustumCulled = false;
  }

  get count(): number {
    return this.mesh.geometry.instanceCount;
  }

  /** Draws the first `n` plants and sends what changed to the GPU. */
  set count(n: number) {
    this.mesh.geometry.instanceCount = Math.min(n, this.capacity);
    for (const a of [this.at, this.cell, this.size, this.look]) a.needsUpdate = true;
  }

  set(i: number, p: CardPlant): void {
    const { at: [x, y, w, h], size: [width, height] } = cells[p.card];
    this.at.setXYZW(i, p.x, p.y, p.z, p.scale);
    this.cell.setXYZW(i, x / WIDE, 1 - (y + h) / HIGH, w / WIDE, h / HIGH);
    this.size.setXY(i, width, height);
    this.look.setXYZW(i, p.lean * Math.cos(p.yaw), -p.lean * Math.sin(p.yaw), p.tint, p.wood ? 1 : 0);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

function cardMaterial(from: number, to: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial();
  m.name = 'drive-flora-cards';
  m.onBeforeCompile = (s) => {
    addAir(s);
    Object.assign(s.uniforms, { cardsC: { value: floraTexture('cards_c') }, cardsN: { value: floraTexture('cards_n') }, reach: { value: new THREE.Vector2(from, to) } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 at, cell, look; attribute vec2 size; uniform vec2 reach; centroid varying vec2 vCell; varying vec3 vTint, vRight, vFace; varying vec2 vFade;${FAR_WOOD_GLSL}`)
      .replace('#include <begin_vertex>', /* glsl */`
        vec2 eye = normalize(cameraPosition.xz - at.xz);
        vRight = vec3(eye.y, 0., -eye.x); vFace = vec3(eye.x, 0., eye.y);
        // Plants with their back to us show the mirror image, so neighbours differ.
        float side = fract(at.x * 7.13 + at.z * 3.71) < .5 ? -1. : 1.;
        float far = distance(cameraPosition, at.xyz), tall = position.y * size.y * at.w;
        vec3 transformed = at.xyz + vRight * (position.x * size.x * at.w + dot(look.xy, vRight.xz) * at.w * position.y) + vec3(0., tall, 0.);
        transformed.xz += vec2(${WIND.join(', ')}) * tall * .010 * (gustAt(at.xz) + .4 * sin(airTime * 1.7 + at.x));
        vRight *= side;
        vCell = cell.xy + vec2(position.x * side + .5, position.y) * cell.zw;
        vTint = vec3(look.z) * mix(vec3(1.), farWood(far), look.w);
        vFade = vec2(smoothstep(reach.x - ${HANDOVER.toFixed(1)}, reach.x, far), smoothstep(reach.y * .65, reach.y, far));
        if (vFade.x <= 0. || vFade.y >= 1.) transformed = at.xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 airSky, airBounce; centroid varying vec2 vCell; varying vec3 vTint, vRight, vFace; varying vec2 vFade; uniform sampler2D cardsC, cardsN;')
      .replace('#include <map_fragment>', /* glsl */`
        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
        if (grain >= vFade.x || grain < vFade.y) discard;
        vec4 c = texture2D(cardsC, vCell);
        vec2 tx = fwidth(vCell) * vec2(textureSize(cardsC, 0));
        if (c.a * (1. + .30 * max(0., log2(max(tx.x, tx.y)))) < .42) discard;
        diffuseColor.rgb = c.rgb * vTint;`)
      .replace('#include <normal_fragment_begin>', /* glsl */`
        vec3 bump = texture2D(cardsN, vCell).xyz;
        // The silver of leaves that turn their edge to us is lost in the picture.
        diffuseColor.rgb *= 1. + .45 * max(0., 1. - bump.z * 2.);
        vec2 b = bump.xy * 2. - 1.;
        float sheen = bump.z;
        vec3 normal = normalize((viewMatrix * vec4(vRight * b.x + vec3(0., b.y, 0.) + vFace * sqrt(max(.05, 1. - dot(b, b))), 0.)).xyz), nonPerturbedNormal = normal;`)
      .replace('#include <lights_fragment_maps>', `float leafThrough = .45, leafOpen = 1., leafGlaze = .08;${LEAF_LIGHT_GLSL}`);
  };
  m.customProgramCacheKey = () => 'drive-flora-cards';
  return m;
}
