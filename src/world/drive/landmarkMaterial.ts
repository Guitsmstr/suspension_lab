import * as THREE from 'three';
import { addAir } from '../cocora/air';
import { SKIN, type Skin } from './landmarkShapes';

const is = (...skins: Skin[]): string => skins.map((s) => `skin == ${SKIN[s]}`).join(' || ');

/**
 * One material for everything people have built, and for cattle. Tiles, boards,
 * masonry and sheet metal are drawn from metres across and along each face, and
 * even out before they are finer than the screen. A roof shades what is under it
 * by itself: most of them stand beyond the live shadows.
 */
export function landmarkMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  m.name = 'drive-landmarks';
  m.onBeforeCompile = (s) => {
    addAir(s);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 skin; attribute vec3 roof; varying vec4 vSkin; varying vec3 vRoof, vPlace, vSunward;')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        // Cattle lift their heads now and then.
        transformed.y += skin.w * (.05 * sin(airTime * .9 + modelMatrix[3].x + floor(position.x)) + .07 * smoothstep(.6, 1., sin(airTime * .23 + floor(position.x * .4) * 2.1)));
        vSkin = skin; vRoof = roof; vPlace = position; vSunward = airSun * mat3(modelMatrix);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vSkin; varying vec3 vRoof, vPlace, vSunward; uniform sampler2D airNoise; uniform float airTime;\nfloat hashOf(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }')
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        int skin = int(vSkin.x + .5); vec2 at = vSkin.yz, fine = fwidth(at); float relief = 0.;
        vec4 worn = texture2D(airNoise, at * .11 + vSkin.x * .3), grain = texture2D(airNoise, at * .9);
        vec3 col = diffuseColor.rgb;
        if (${is('plaster')}) {
          col *= .90 + .18 * worn.r;
          // Rain splashes earth up the wall.
          col = mix(col, vec3(.34, .19, .11), .5 * smoothstep(.55, .0, at.y - .25 * worn.b) * worn.g);
        } else if (${is('tile')}) {
          vec2 q = vec2(at.x / .24, at.y / .36), id = floor(q), f = fract(q); float near = smoothstep(.55, .2, max(fine.x / .24, fine.y / .36));
          float h = hashOf(id);
          relief = near * (.055 * sqrt(max(0., 1. - pow(f.x * 2. - 1., 2.))) + .02 * (1. - f.y));
          col *= mix(1., (.72 + .5 * h) * mix(.55, 1., smoothstep(.0, .22, min(f.x, 1. - f.x))) * mix(.62, 1., smoothstep(.0, .16, f.y)), near) * (.72 + .5 * worn.r);
          // Moss and soot of many rains.
          col = mix(col, vec3(.085, .088, .05), .62 * smoothstep(.52, .74, worn.g + .25 * (grain.b - .5)));
        } else if (${is('stone')}) {
          // Courses that wander, of stones of every width.
          vec2 bent = at + (texture2D(airNoise, at * .31).rg - .5) * .34 + (grain.rg - .5) * .05; float row = floor(bent.y / .23), h0 = hashOf(vec2(row, 3.));
          float x = bent.x / (.30 + .22 * h0) + h0 * 7.; x += .28 * sin(x * 2.4 + row * 1.7); vec2 q = vec2(floor(x), row), f = vec2(fract(x), fract(bent.y / .23));
          float near = smoothstep(.5, .15, max(fine.x, fine.y) / .23), gap = min(min(f.x, 1. - f.x) * 1.5, min(f.y, 1. - f.y)) + (grain.b - .5) * .20, face = smoothstep(.02, .18, gap);
          relief = near * (.03 * face + .012 * grain.b);
          col *= mix(1., (.62 + .62 * hashOf(q)) * mix(.42, 1., face), near) * (.80 + .4 * grain.r);
          col = mix(col, vec3(.13, .15, .07), .5 * smoothstep(.55, .75, worn.r));
        } else if (${is('tin')}) {
          float near = smoothstep(.5, .15, fine.x / .13);
          relief = near * .018 * sin(at.x / .13 * 6.283);
          col = mix(col * (.8 + .4 * worn.r), vec3(.20, .075, .035), .7 * smoothstep(.50, .72, worn.g * .7 + .4 * texture2D(airNoise, at * vec2(1.3, .16)).b));
        } else if (${is('wood', 'planks')}) {
          // The grain runs along the longer way of a board.
          float seam = 1.; vec2 g = at;
          if (${is('planks')}) { float b = at.x / .17; float near = smoothstep(.5, .15, fine.x / .17); seam = mix(1., mix(.35, 1., smoothstep(.0, .09, min(fract(b), 1. - fract(b)))) * (.80 + .4 * hashOf(vec2(floor(b), 7.))), near); }
          col *= seam * (.66 + .5 * texture2D(airNoise, g * vec2(2.6, .22)).b + .22 * worn.r);
        } else if (${is('hide')}) {
          // White patches on a dark coat, and dust on the legs.
          col = mix(col, vec3(.36, .33, .285), smoothstep(.50, .53, texture2D(airNoise, vPlace.xz * .34 + vPlace.y * vec2(.21, -.17)).r)) * (.84 + .32 * grain.b) * mix(.62, 1., smoothstep(-.1, .7, vPlace.y));
        } else if (${is('paint')}) col *= .86 + .24 * worn.r + .08 * grain.b;
        diffuseColor.rgb = col;
        // Shade of the roof on what is under it, and the dimmer sky there.
        float shaded = 0., inner = 0.;
        if (vRoof.z > 0. && vPlace.y < vRoof.z - .03) {
          vec2 out2 = abs(vPlace.xz + vSunward.xz * ((vRoof.z - vPlace.y) / max(vSunward.y, .05)));
          float soft = .02 + .03 * (vRoof.z - vPlace.y); vec2 edge = smoothstep(-soft, soft, vRoof.xy - out2);
          vec2 deep = vRoof.xy - abs(vPlace.xz);
          shaded = edge.x * edge.y; inner = .5 * smoothstep(-.3, 2.2, min(deep.x, deep.y)) * smoothstep(.0, 2.6, vPlace.y + 1.2);
        }`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        if (relief > 0.) {
          vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition), rx = cross(dy, normal), ry = cross(normal, dx); float det = dot(dx, rx) * faceDirection;
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(relief) * rx + dFdy(relief) * ry));
        }`)
      .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\nreflectedLight.directDiffuse *= 1. - shaded; reflectedLight.directSpecular *= 1. - shaded;')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= 1. - inner; reflectedLight.indirectSpecular *= 1. - inner;')
      .replace('#include <emissivemap_fragment>', `if (${is('glow')}) totalEmissiveRadiance += vec3(5.5, 2.6, .8) * (.85 + .15 * sin(airTime * 9. + vPlace.x * 40.) * sin(airTime * 5.3));`);
  };
  return m;
}
