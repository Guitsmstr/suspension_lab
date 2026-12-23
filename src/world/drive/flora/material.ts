import * as THREE from 'three';
import { WIND, addAir } from '../../cocora/air';
import { floraTexture } from './atlas';

/** Light of the overcast and the sun on leaves, wool and wet moss; blue of the relief map picks between them. */
const LEAF_LIGHT_GLSL = /* glsl */`
  vec3 rays = directLight.color * vCloud;
  float nl = dot(geometryNormal, directLight.direction), nv = abs(dot(geometryNormal, geometryViewDir)), up = dot(geometryNormal, viewMatrix[1].xyz);
  float gloss = max(0., sheen * 2. - 1.), edge = 1. - nv;
  float ahead = max(dot(-geometryViewDir, directLight.direction), 0.); ahead *= ahead; ahead *= ahead;
  vec3 sky = mix(airBounce, airSky, .5 + .5 * up) * leafOpen;
  irradiance += sky;
  // Sun seen through a leaf.
  reflectedLight.directDiffuse += diffuseColor.rgb * rays * leafThrough * (.06 + vec3(1.15, 1.1, .5) * (.12 * max(0., -nl) + .42 * ahead));
  // Wool catches light past the terminator, silvers at the rim and glows against the sun.
  float brow = edge * edge;
  reflectedLight.directDiffuse += rays * wool * (diffuseColor.rgb * (.10 * max(0., .45 - abs(nl - .1))) + vec3(.86, .88, .74) * brow * (.045 * max(0., nl + .4) + .20 * ahead));
  reflectedLight.indirectDiffuse += sky * vec3(.27, .285, .27) * wool * brow * .55;
  // Wet leaves and moss mirror the sky, and the sun in points.
  float mirror = .03 + .34 * brow * brow * edge;
  vec3 between = normalize(directLight.direction + geometryViewDir);
  reflectedLight.indirectDiffuse += airSky * leafOpen * gloss * mirror * leafGlaze * .32 * smoothstep(-.2, .6, dot(reflect(-geometryViewDir, geometryNormal), viewMatrix[1].xyz));
  reflectedLight.directDiffuse += rays * gloss * gloss * .16 * pow(max(dot(geometryNormal, between), 0.), 14. + 40. * gloss) * step(0., nl);`;

/**
 * One material for every plant of the drive: opaque bark and cut-out leaves
 * share an atlas, so each level of a species is one draw. Same air, cloud
 * shade and gusts as the valley. `open` is the share of the sky it sees.
 */
export function floraMaterial(open = 1): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map: floraTexture('flora_c'), color: new THREE.Color(1.16, 1.16, 1.16), side: THREE.DoubleSide, alphaTest: 0.42, alphaToCoverage: true, vertexColors: true });
  m.name = 'drive-flora';
  m.onBeforeCompile = (s) => {
    addAir(s);
    s.uniforms.leafRelief = { value: floraTexture('flora_n') };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 trait; centroid varying vec2 vCell; varying vec2 vLeaf;')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        // Sampled inside the triangle, so the rim of a card never reads the next cell.
        vCell = uv; vLeaf = trait.zw;
        vec2 root = instanceMatrix[3].xz + modelMatrix[3].xz; mat3 turn = mat3(instanceMatrix);
        float ph = root.x * .7 + root.y * .9, gust = gustAt(root), blow = .22 + 1.1 * gust;
        vec3 push = vec3(${WIND[0]}, 0., ${WIND[1]}) * trait.x * blow * (.75 + .35 * sin(airTime * 1.7 + ph))
          + trait.y * (.3 + gust) * vec3(sin(airTime * 5.1 + ph + position.y * 6.), .6 * sin(airTime * 6.3 + ph + position.x * 7.), cos(airTime * 4.6 + ph + position.z * 6.));
        transformed += push * turn / dot(turn[0], turn[0]);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D leafRelief; uniform vec3 airSky, airBounce; centroid varying vec2 vCell; varying vec2 vLeaf;')
      .replace('#include <map_fragment>', /* glsl */`
        // The pale underside of some leaves lies one cell lower.
        vec2 leafUv = vCell - vec2(0., vLeaf.y > 1.5 && !gl_FrontFacing ? .125 : 0.);
        diffuseColor *= texture2D(map, leafUv);
        // Keep the coverage of thin leaves when mips average their alpha.
        vec2 tx = fwidth(vMapUv) * vec2(textureSize(map, 0)); diffuseColor.a *= 1. + .20 * max(0., log2(max(tx.x, tx.y)));
        // What hangs against the lens would hide the car, and a spray turned edge-on would show as a blade: let both dissolve.
        if (vViewPosition.z < 3. && vLeaf.x > 0. && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) > smoothstep(.27, 1., length(vViewPosition) / (vLeaf.y < .5 ? 2.6 : 1.3))) discard;
        if (vLeaf.y < .5 && vLeaf.x > 0.) diffuseColor.a *= smoothstep(.06, .34, abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition))));`)
      .replace('#include <normal_fragment_begin>', /* glsl */`
        float back = vLeaf.y > .5 && !gl_FrontFacing ? -1. : 1.;
        vec3 normal = normalize(vNormal) * back, nonPerturbedNormal = normal;
        vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), bump = texture2D(leafRelief, leafUv).xyz;
        vec2 ux = dFdx(vMapUv), uy = dFdy(vMapUv), tilt = bump.xy * 2. - 1.;
        float sheen = bump.z, wool = max(0., 1. - sheen * 2.), hand = sign(ux.x * uy.y - ux.y * uy.x) * back;
        // Wool hides the green of the leaf, most of all underneath.
        diffuseColor.rgb = mix(diffuseColor.rgb, dot(diffuseColor.rgb, vec3(.25, .65, .10)) * vec3(1.16, 1.18, 1.10), wool * wool * (gl_FrontFacing ? .40 : .90));
        // From afar the veins of a leaf even out.
        float close = 1. - smoothstep(26., 42., vViewPosition.z);
        if (close > 0.) normal = normalize(normal + (normalize(px * uy.y - py * ux.y) * tilt.x + normalize(py * ux.x - px * uy.x) * tilt.y) * hand * .85 * close);`)
      .replace('#include <lights_fragment_maps>', `float leafThrough = vLeaf.x, leafOpen = ${open.toFixed(2)}, leafGlaze = vLeaf.x == 0. ? .5 : vLeaf.y > .5 ? 1. : .08;${LEAF_LIGHT_GLSL}`);
  };
  m.customProgramCacheKey = () => `drive-flora-${open}`;
  return m;
}
