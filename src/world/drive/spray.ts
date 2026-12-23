import * as THREE from 'three';
import { AIR, AIR_GLSL } from '../cocora/air';
import { lattice } from '../cocora/route';
import { FALL_RUN, streamLevel, streams } from './water';

/** Puffs over the foot of each fall, and how far away they are still drawn [m]. */
const PUFFS = 16, REACH = 220;

/** Spray hanging at the foot of the falls: soft puffs that rise, spread and drift off with the wind. */
export function buildSpray(): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const at: number[] = [], point = { x: 0, z: 0, yaw: 0 };
  let n = 0;
  for (const stream of streams) for (const fall of stream.falls) {
    const s = fall.s + FALL_RUN + 0.6, half = stream.curve.value(stream.half, s), y = streamLevel(stream, s);
    stream.curve.point(s, 0, point);
    for (let k = 0; k < PUFFS; k++, n++) {
      const w = (lattice(n, 1) * 2 - 1) * half * 0.8, ahead = lattice(n, 2) * 2.2 - 0.4;
      // Place, drop of the fall, and a draw that sets the puff's own time.
      at.push(point.x + w * Math.cos(point.yaw) + ahead * Math.sin(point.yaw), y, point.z - w * Math.sin(point.yaw) + ahead * Math.cos(point.yaw), fall.drop + lattice(n, 3) * 0.999);
    }
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0], 3));
  geometry.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.instanceCount = n;
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    name: 'drive-spray', transparent: true, depthWrite: false, uniforms: AIR,
    vertexShader: /* glsl */`
      attribute vec4 at; varying vec2 vAt; varying vec4 vLook; ${AIR_GLSL}
      void main() {
        float drop = floor(at.w), draw = fract(at.w), age = fract(airTime * (.16 + .10 * draw) + draw * 7.3), off = distance(cameraPosition, at.xyz);
        float size = (1.1 + .30 * drop) * (.45 + 1.1 * age);
        vec3 p = at.xyz + vec3(-.62, 0., .5) * age * age * 2.2 + vec3(0., .35 + age * drop * .42, 0.);
        vec2 side = normalize(cameraPosition.xz - p.xz);
        p += (vec3(side.y, 0., -side.x) * position.x + vec3(0., position.y, 0.)) * size * step(off, ${REACH}.);
        vAt = position.xy * 2.;
        // Lit by the sky, and by the sun where the cloud lets it through.
        vLook = vec4(vec3(.52, .56, .57) + .34 * cloudLight(p), smoothstep(0., .18, age) * (1. - age) * .30 * smoothstep(${REACH}., ${REACH - 80}., off) * smoothstep(1., 3.5, off));
        vLook.w *= .6 + .8 * draw;
        vAt += (draw - .5) * .3;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vAt; varying vec4 vLook; uniform sampler2D airNoise; uniform float airTime;
      void main() {
        float r = 1. - dot(vAt, vAt), torn = texture2D(airNoise, vAt * .13 + vLook.w + vec2(0., -airTime * .03)).r;
        gl_FragColor = vec4(vLook.rgb, clamp(r, 0., 1.) * smoothstep(.25, .75, torn + r * .35) * vLook.w);
        if (gl_FragColor.a < .004) discard;
      }`,
  }));
  mesh.name = 'drive-spray';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}
