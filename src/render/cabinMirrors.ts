/**
 * Mirrors that show what is behind the car (E2-S21). Each has a small picture
 * of its own, drawn from the driver's eye as it appears behind the glass. One
 * picture is drawn per frame, that of the mirror in view that has waited
 * longest, so every frame costs the same. Nothing is drawn, or kept on the
 * GPU, outside the driver's seat or at the low graphics level. A glass without
 * a picture wears the painted reflection it is built with.
 */
import * as THREE from 'three';
import { BEHIND, CABIN } from './layers';
import { MirrorOptics, type MirrorSetting } from './mirrorOptics';

/** Rows and columns of a picture per metre of glass, and samples per pixel. */
const DENSITY = 2000, SAMPLES = 4;
/** Share of the light that comes back from the glass. */
const SILVER = 0.88;

/** Lists the parts of a world that are only drawn where a camera looks. */
export type Reflect = (camera: THREE.Camera) => void;

interface Mirror {
  readonly glass: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  readonly painted: THREE.Material;
  readonly live: THREE.ShaderMaterial;
  readonly optics: MirrorOptics;
  readonly target: THREE.WebGLRenderTarget;
  /** Around the glass, in the frame of the car. */
  readonly ball: THREE.Sphere;
  /** Number of its picture; 0 while that is out of date. */
  drawn: number;
}

export class CabinMirrors {
  /** Pictures drawn so far, and draw calls of the last one. */
  pictures = 0;
  draws = 0;
  private readonly mirrors: readonly Mirror[];
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere();
  /** Whether the graphics level wants pictures. */
  private wanted = false;

  /** `settings`: the mirrors of this car, whose glass is found with `node`; `eye`: the driver's usual place. */
  constructor(private readonly car: THREE.Object3D, settings: readonly MirrorSetting[], eye: THREE.Vector3, node: (name: string) => THREE.Object3D) {
    this.camera.layers.enable(BEHIND);
    this.camera.matrixAutoUpdate = true;
    this.mirrors = settings.map((setting) => fit(car, node(setting.node) as Mirror['glass'], setting, eye));
  }

  set live(on: boolean) {
    this.wanted = on;
    if (!on) this.rest();
  }

  /** Starts to compile what a glass with a picture is drawn with. */
  warm(renderer: THREE.WebGLRenderer, camera: THREE.Camera, scene: THREE.Scene): void {
    for (const { glass, live, painted } of this.mirrors) {
      glass.material = live;
      renderer.compile(glass, camera, scene);
      glass.material = painted;
    }
  }

  /** Lets go of the pictures, as when the driver leaves the seat. */
  rest(): void {
    for (const mirror of this.mirrors) {
      mirror.glass.material = mirror.painted;
      mirror.target.dispose();
      mirror.drawn = 0;
    }
  }

  /** Per frame, before the main picture: draws one of the mirrors that `view` sees. */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, view: THREE.PerspectiveCamera, reflect: Reflect | null): void {
    if (!this.wanted) return;
    const { mirrors, car, frustum, ball } = this;
    car.updateMatrix();
    car.matrixWorld.copy(car.matrix);
    view.updateMatrixWorld();
    frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
    let next: Mirror | null = null;
    for (let i = 0; i < mirrors.length; i++) {
      const mirror = mirrors[i];
      // One that comes into view goes first.
      if (!frustum.intersectsSphere(ball.copy(mirror.ball).applyMatrix4(car.matrixWorld))) mirror.drawn = 0;
      else if (next === null || mirror.drawn < next.drawn) next = mirror;
    }
    if (next) this.picture(next, renderer, scene, view, reflect);
  }

  private picture(mirror: Mirror, renderer: THREE.WebGLRenderer, scene: THREE.Scene, view: THREE.PerspectiveCamera, reflect: Reflect | null): void {
    const { camera, car } = this, { shadowMap } = renderer, shadows = shadowMap.autoUpdate;
    mirror.optics.aim(camera, view.position, car.matrixWorld);
    if (mirror.optics.flat) camera.layers.enable(CABIN);
    else camera.layers.disable(CABIN);
    reflect?.(camera);
    // The shadows of the last frame will do.
    shadowMap.autoUpdate = false;
    renderer.setRenderTarget(mirror.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    shadowMap.autoUpdate = shadows;
    mirror.glass.material = mirror.live;
    mirror.drawn = ++this.pictures;
    this.draws = renderer.info.render.calls;
  }

  dispose(): void {
    for (const { target, live, painted } of this.mirrors) {
      target.dispose();
      live.dispose();
      painted.dispose();
    }
  }
}

/** Reads the outline of a glass and gives every point of it its place in the picture. */
function fit(car: THREE.Object3D, glass: Mirror['glass'], setting: MirrorSetting, eye: THREE.Vector3): Mirror {
  car.updateMatrixWorld(true);
  const { geometry } = glass, position = geometry.getAttribute('position'), place = new THREE.Vector2();
  const toCar = car.matrixWorld.clone().invert().multiply(glass.matrixWorld);
  const points = Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(toCar));
  const optics = new MirrorOptics(points, eye, setting);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(points.flatMap((p) => optics.place(p, place).toArray()), 2));
  const target = new THREE.WebGLRenderTarget(Math.round(optics.width * DENSITY), Math.round(optics.height * DENSITY), {
    samples: SAMPLES, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8', resolveDepthBuffer: false, storeMultisampledDepthBuffer: false,
  });
  // Drawn like the canvas, tone mapping included: the same shaders serve both, and none is compiled for a mirror.
  Object.assign(target, { isXRRenderTarget: true });
  const live = new THREE.ShaderMaterial({
    uniforms: { picture: { value: target.texture } }, toneMapped: false, fog: false,
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 vAt; uniform sampler2D picture; void main() { gl_FragColor = vec4(texture2D(picture, vAt).rgb * ${SILVER}, 1.); }`,
  });
  return { glass, painted: glass.material, live, optics, target, ball: new THREE.Sphere().setFromPoints(points), drawn: 0 };
}
