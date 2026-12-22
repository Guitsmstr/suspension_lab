import * as THREE from 'three';
import { PATCHES, routePoint, WATER_Y } from './route';

/** The existing bed occludes the static plane at the shore. Only its shading moves. */
export class FordWater {
  private readonly time = { value: 0 };
  readonly mesh: THREE.Mesh;

  constructor(reduced: boolean) {
    const patch = PATCHES[2];
    const points = new Float32Array(12);
    const p = { x: 0, z: 0, yaw: 0, halfWidth: 0 };
    for (let i = 0; i < 4; i++) {
      routePoint(i < 2 ? patch.start : patch.end, (i % 2 ? 1 : -1) * patch.halfWidth, p);
      points.set([p.x, WATER_Y, p.z], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(points, 3));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), fordTime: this.time },
      defines: reduced ? { REDUCED_FORD: 1 } : {},
      vertexShader: /* glsl */`
        #include <fog_pars_vertex>
        varying vec2 bed;
        void main() {
          bed = position.xz;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <fog_pars_fragment>
        varying vec2 bed;
        uniform float fordTime;
        void main() {
          float wave = sin(dot(bed, vec2(12., 4.3)) - 3.6 * fordTime + sin(bed.y * 6.));
          #ifndef REDUCED_FORD
            wave = wave * .65 + .35 * sin(dot(bed, vec2(19., -11.)) - 5.8 * fordTime);
          #endif
          float glint = smoothstep(.48, .99, wave);
          vec3 water = mix(vec3(.086,.235,.213), vec3(.55,.73,.62), glint);
          gl_FragColor = vec4(water, .46 + glint * .24);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, fog: true,
    }));
    this.mesh.name = 'cocora-ford-water';
    this.mesh.renderOrder = 1;
  }

  animate(dt: number): void {
    this.time.value += dt;
  }

  get phase(): number {
    return this.time.value;
  }
}
