import * as THREE from 'three';
import { PETALS } from '../cocora/foliage';
import type { Look } from './looks';
import type { Plant } from './species';

/** Sides a plant is pictured from, and pixels of each picture. */
export const SIDES = 4;
const TILE = 256;

/** Pictures of plants from their sides: a row for each card look, colour with coverage and normals. */
export interface Impostors {
  readonly colour: THREE.Texture;
  readonly normal: THREE.Texture;
  readonly rows: number;
  dispose(): void;
}

const SHEET = /* glsl */`
uniform sampler2D map; uniform vec3 gain; uniform float cut, facts, petals;
varying vec2 vUv; varying vec3 vN, vC, vP; varying float vSpray;
vec3 flower(vec3 c) { return ${PETALS}; }
void main() {
  vec4 c = texture2D(map, vUv);
  // Sprays seen edge-on dissolve, as they do on the tree itself.
  if (vSpray > .5) c.a *= smoothstep(.06, .34, abs(normalize(cross(dFdx(vP), dFdy(vP))).z));
  if (c.a < cut) discard;
  if (petals > .5) c.rgb = flower(c.rgb);
  // Leaves are lit from outside the crown whichever face is seen.
  gl_FragColor = facts > .5 ? vec4(normalize(vN) * .5 + .5, 1.) : vec4(c.rgb * vC * gain, 1.);
}`;

/**
 * Takes the pictures with the plants' own shapes, so a tree keeps its form and
 * colour when its card takes over. Needs the textures to have arrived.
 */
export function bakeImpostors(renderer: THREE.WebGLRenderer, looks: readonly Look[]): Impostors {
  const rows = looks.length, scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(), stamp = new THREE.Object3D(), tone = new THREE.Color();
  const target = (srgb: boolean): THREE.WebGLRenderTarget => {
    const t = new THREE.WebGLRenderTarget(SIDES * TILE, rows * TILE, { samples: 4, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace });
    t.texture.anisotropy = 2;
    t.texture.generateMipmaps = true;
    t.texture.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  };
  const colour = target(true), normal = target(false), made: THREE.Material[] = [];
  const model: Plant = { species: 0, x: 0, y: 0, z: 0, size: 1, yaw: 0, u: 0.5, v: (1 - 0.85) / 0.35 };
  const before = { target: renderer.getRenderTarget(), colour: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), auto: renderer.autoClear, tone: renderer.toneMapping, shadows: renderer.shadowMap.autoUpdate };
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.autoUpdate = false;
  looks.forEach(({ parts, card }, row) => {
    if (!card) return;
    scene.clear();
    for (const part of parts) {
      if (card.crown && !part.crown) continue;
      const own = part.material as THREE.MeshLambertMaterial;
      const material = new THREE.ShaderMaterial({
        side: THREE.DoubleSide, vertexColors: part.geometry.hasAttribute('color'), toneMapped: false,
        defines: part.geometry.hasAttribute('trait') ? { TRAIT: '' } : {},
        uniforms: { map: { value: own.map }, gain: { value: (part.gain ?? own.color).clone().multiply(tone.setRGB(...card.tone)) }, cut: { value: own.alphaTest * 0.8 }, facts: { value: 0 }, petals: { value: part.petals ? 1 : 0 }, foliage: { value: own.alphaTest > 0 ? 1 : 0 } },
        vertexShader: /* glsl */`varying vec2 vUv; varying vec3 vN, vC, vP; varying float vSpray; uniform float foliage;
          #ifdef TRAIT
            attribute vec4 trait;
          #endif
          void main() { vUv = uv; vN = normalize(normalMatrix * normal);
            #ifdef USE_COLOR
              vC = color.rgb;
            #else
              vC = vec3(1.);
            #endif
            #ifdef TRAIT
              vSpray = trait.z > 0. && trait.w < .5 ? 1. : 0.;
            #else
              vSpray = foliage;
            #endif
            vP = (modelViewMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * vec4(vP, 1.); }`,
        fragmentShader: SHEET,
      });
      made.push(material);
      const mesh = new THREE.Mesh(part.geometry, material);
      if (!card.crown) {
        part.place(model, stamp);
        mesh.position.copy(stamp.position);
        mesh.rotation.copy(stamp.rotation);
        mesh.scale.copy(stamp.scale);
      }
      scene.add(mesh);
    }
    const { width, height, low } = card;
    camera.left = -width / 2; camera.right = width / 2; camera.bottom = low; camera.top = low + height; camera.near = 1; camera.far = 100;
    camera.updateProjectionMatrix();
    for (let side = 0; side < SIDES; side++) {
      const a = side / SIDES * 2 * Math.PI;
      camera.position.set(Math.sin(a) * 50, 0, Math.cos(a) * 50);
      camera.lookAt(0, 0, 0);
      for (const [to, facts] of [[colour, 0], [normal, 1]] as const) {
        for (const m of made) (m as THREE.ShaderMaterial).uniforms.facts.value = facts;
        to.viewport.set(side * TILE, row * TILE, TILE, TILE);
        to.scissor.copy(to.viewport);
        to.scissorTest = true;
        renderer.setRenderTarget(to);
        // Cleared to nothing, mips hold colour times coverage; the cards divide by it.
        renderer.clear();
        renderer.render(scene, camera);
      }
    }
  });
  renderer.setRenderTarget(before.target);
  renderer.setClearColor(before.colour, before.alpha);
  renderer.autoClear = before.auto;
  renderer.toneMapping = before.tone;
  renderer.shadowMap.autoUpdate = before.shadows;
  for (const m of made) m.dispose();
  return { colour: colour.texture, normal: normal.texture, rows, dispose: () => { colour.dispose(); normal.dispose(); } };
}
