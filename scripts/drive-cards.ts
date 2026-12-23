/** Browser half of `drive-cards.mjs`: photographs the near plants of the drive for their far cards. */
import * as THREE from 'three';
import { cardCells, type Card } from '../src/world/drive/flora/cards';
import { floraTexture } from '../src/world/drive/flora/atlas';
import { FLORA, floraSpecies, type FloraId } from '../src/world/drive/flora';

const WIDE = 2048, HIGH = 1024, OVER = 4;

const shader = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { colour: { value: floraTexture('flora_c') }, relief: { value: floraTexture('flora_n') }, normals: { value: false } },
  vertexShader: /* glsl */`attribute vec4 trait; attribute vec3 color; varying vec2 vUv; varying vec3 vN, vP, vTone; varying float vSides;
    void main() { vUv = uv; vTone = color; vSides = trait.w; vN = normalMatrix * mat3(instanceMatrix) * normal; vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.); vP = p.xyz; gl_Position = projectionMatrix * p; }`,
  fragmentShader: /* glsl */`uniform sampler2D colour, relief; uniform bool normals; varying vec2 vUv; varying vec3 vN, vP, vTone; varying float vSides;
    void main() {
      vec2 at = vUv - vec2(0., vSides > 1.5 && !gl_FrontFacing ? .125 : 0.);
      vec4 c = texture2D(colour, at);
      if (c.a < .42) discard;
      if (!normals) { gl_FragColor = vec4(pow(c.rgb * vTone, vec3(1. / 2.2)), 1.); return; }
      float back = vSides > .5 && !gl_FrontFacing ? -1. : 1.;
      vec3 n = normalize(vN) * back, px = dFdx(vP), py = dFdy(vP), b = texture2D(relief, at).xyz;
      vec2 ux = dFdx(vUv), uy = dFdy(vUv), t = b.xy * 2. - 1.;
      float hand = sign(ux.x * uy.y - ux.y * uy.x) * back;
      n = normalize(n + (normalize(px * uy.y - py * ux.y) * t.x + normalize(py * ux.x - px * uy.x) * t.y) * hand * .85);
      // What faces away is only seen through gaps; it takes the light of the side we see.
      gl_FragColor = vec4(normalize(vec3(n.xy, abs(n.z))) .xy * .5 + .5, b.z, 1.);
    }`,
});

interface Stand { id: FloraId; variant: number; x: number; z: number; scale: number; yaw: number }

/** A wood edge from the side: bent trees shoulder to shoulder, a yarumo over them, tree ferns at the foot. */
function grove(k: number): Stand[] {
  const out: Stand[] = [];
  for (let i = 0; i < 13; i++) {
    const r = (n: number): number => ((i * 0.618034 + k * 0.37 + n * 0.414214) % 1 + 1) % 1;
    out.push({ id: r(1) < 0.55 ? 'encenillo' : 'laurel', variant: i % 2, x: -8.4 + i * 1.4, z: (i % 3) * 3 - 3, scale: 0.72 + 0.38 * r(2) - 0.012 * Math.abs(i - 6) ** 1.4, yaw: r(3) * 6.28 });
  }
  out.push({ id: 'yarumo', variant: 0, x: k ? 4.6 : -3.8, z: -2, scale: 0.98, yaw: k }, { id: 'tree-fern', variant: 0, x: k ? -5 : 6.5, z: 5, scale: 0.9, yaw: 1 }, { id: 'tree-fern', variant: 1, x: k ? 2 : -7, z: 5, scale: 0.8, yaw: 2 });
  return out;
}

const loaded = (t: THREE.Texture): Promise<void> => new Promise((done) => {
  const look = (): void => { if ((t.image as { width: number }).width > 1) done(); else setTimeout(look, 50); };
  look();
});

/** Colour with coverage, and normals with sheen, each as RGBA bytes of the whole atlas. */
export async function takeCards(): Promise<{ colour: Uint8Array; relief: Uint8Array }> {
  await Promise.all([loaded(floraTexture('flora_c')), loaded(floraTexture('flora_n'))]);
  const renderer = new THREE.WebGLRenderer(), camera = new THREE.OrthographicCamera(), scene = new THREE.Scene();
  renderer.setClearColor(0, 0);
  const colour = new Uint8Array(WIDE * HIGH * 4), relief = new Uint8Array(WIDE * HIGH * 4);
  const seenAs = new Map<Card, Stand[]>([['grove0', grove(0)], ['grove1', grove(1)]]);
  // Seen from their own +X, so the lean of a bent tree points at us and the card can lean any way.
  for (const s of FLORA) s.variants.forEach(({ card }, variant) => { if (card) seenAs.set(card, [{ id: s.id, variant, x: 0, z: 0, scale: 1, yaw: -Math.PI / 2 }]); });

  for (const [card, stands] of seenAs) {
    const { at: [x, y, w, h], size: [width, height] } = cardCells[card];
    scene.clear();
    for (const s of stands) {
      const kind = floraSpecies(s.id), mesh = new THREE.InstancedMesh(kind.build(kind.variants[s.variant].seed, 'near', false), shader, 1);
      mesh.setMatrixAt(0, new THREE.Matrix4().compose(new THREE.Vector3(s.x, 0, s.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw), new THREE.Vector3().setScalar(s.scale)));
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
    Object.assign(camera, { left: -width / 2, right: width / 2, top: height, bottom: 0, near: 0.1, far: 200 });
    camera.position.set(0, 0, 100);
    camera.updateProjectionMatrix();
    const target = new THREE.WebGLRenderTarget(w * OVER, h * OVER), shot = [false, true].map((normals) => {
      shader.uniforms.normals.value = normals;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      const data = new Uint8Array(w * h * OVER * OVER * 4);
      renderer.readRenderTargetPixels(target, 0, 0, w * OVER, h * OVER, data);
      return data;
    });
    target.dispose();
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const sum = [0, 0, 0, 0, 0, 0];
      let cover = 0;
      for (let v = 0; v < OVER; v++) for (let u = 0; u < OVER; u++) {
        const k = ((j * OVER + v) * w * OVER + i * OVER + u) * 4;
        if (!shot[0][k + 3]) continue;
        cover++;
        for (let c = 0; c < 3; c++) { sum[c] += (shot[0][k + c] / 255) ** 2.2; sum[c + 3] += shot[1][k + c]; }
      }
      const k = ((y + h - 1 - j) * WIDE + x + i) * 4, n = Math.max(1, cover);
      for (let c = 0; c < 3; c++) { colour[k + c] = 255 * (sum[c] / n) ** (1 / 2.2); relief[k + c] = sum[c + 3] / n; }
      colour[k + 3] = relief[k + 3] = 255 * cover / OVER ** 2;
    }
  }
  renderer.dispose();
  return { colour, relief };
}
