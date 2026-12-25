import * as THREE from 'three';
import { AIR, AIR_GLSL } from './air';
import { FAR_WOOD_GLSL } from './foliage';
import { SHADE_GLSL, STILL_GLSL, type ShadeWindow } from './shade';
import { LAYER, LAYERS_GLSL, cocoraTexture, groundLayers } from './textures';

/** Pasture colour shared by the ground and the grass, so they blend. Needs `airNoise`. */
export const PASTURE_GLSL = /* glsl */`
vec3 pastureTint(vec2 p) {
  vec4 a = textureLod(airNoise, p * .0052 + .37, 0.), b = textureLod(airNoise, p.yx * .031, 0.);
  vec3 g = mix(vec3(.086, .120, .024), vec3(.205, .226, .050), smoothstep(.28, .72, a.r * .55 + b.g * .45));
  return mix(g, vec3(.270, .215, .070), smoothstep(.52, .78, a.g * .5 + b.r * .5) * .55);
}`;

/** Tussock and peat of the high moor: straw over olive, with darker hollows. */
export const MOOR_GLSL = /* glsl */`
vec3 moorTint(vec2 p) {
  vec4 a = textureLod(airNoise, p * .0061 + .13, 0.), b = textureLod(airNoise, p.yx * .027 + .6, 0.);
  vec3 g = mix(vec3(.108, .100, .036), vec3(.285, .232, .098), smoothstep(.30, .70, a.r * .5 + b.r * .5));
  return mix(g, vec3(.150, .062, .032), smoothstep(.60, .80, b.g) * .45);
}`;

/** How a mesh hands its ground to the shader; the default reads plain vertex data in world space. */
export interface GroundBody {
  /** Tells the programs apart. */
  readonly key: string;
  readonly uniforms: Record<string, THREE.IUniform>;
  /** Vertex stage: declarations, and statements that set `gAt`, `gUp`, `vSplat` and `vExtra`. */
  readonly head: string;
  readonly place: string;
  /** Fragment stage: declarations, and statements that may refine `wn`, `w`, `wet` and `tree`. */
  readonly fragmentHead?: string;
  readonly refine?: string;
  /** Vertex stage: statements that may move `gl_Position.z`. */
  readonly depth?: string;
  /** Fragment stage: gives `forest` in [0,1] from `vExtra.y`, when trees stand on most of it. */
  readonly woods?: string;
  /** The high moor grows here: its share comes in `vExtra.w`. */
  readonly moor?: boolean;
  /** Steep cuts and rock faces are textured from the side, with layers, roots and moss. */
  readonly faces?: boolean;
  /** Distances over which fine grain and relief give way to broader ones [m]. */
  readonly fine?: readonly [number, number];
  /** Water stands in the wettest places: brown, smooth, and with the banks in its mirror. */
  readonly puddles?: boolean;
}
const PLAIN: GroundBody = {
  key: 'plain', uniforms: {}, head: 'attribute vec4 splat, extra;', place: 'vec3 gAt = position, gUp = normal; vSplat = splat; vExtra = extra;',
};

/** One layer seen along a steep face: both sides are read only where the face turns. */
const FACE_GLSL = /* glsl */`
vec4 onFace(int k, float scale, float side, vec3 dx, vec3 dy) {
  vec3 at = (vW + groundAnchor) * scale; vec4 texel = vec4(0.); dx *= scale; dy *= scale;
  if (side < 1.) texel += textureGrad(layers, vec3(at.x, -at.y, k), vec2(dx.x, -dx.y), vec2(dy.x, -dy.y)) * (1. - side);
  if (side > 0.) texel += textureGrad(layers, vec3(at.z, -at.y, k), vec2(dx.z, -dx.y), vec2(dy.z, -dy.y)) * side;
  return texel;
}`;
const { clay: CLAY, stones: STONES, pebbles: PEBBLES, rock: ROCK, pasture: PASTURE, canopy: CANOPY } = LAYER;

const FACES = /* glsl */`
        float face = smoothstep(.15, .25, steep + (n1.g - .5) * .06) * (1. - forest) * (1. - tree) * (1. - bed) * (1. - smoothstep(160., 320., dist)), lift = 0.;
        if (face > .01) {
          float side = smoothstep(-.12, .12, abs(wn.x) - abs(wn.z) + (n1.r - .5) * .25), y = vW.y;
          vec3 ex = dFdx(vW), ey = dFdy(vW);
          // Rock comes out of the earth in lumps, first where it stands highest.
          float bare = w.w + w.z, rocky = bare < .02 ? 0. : 1.;
          if (rocky > 0. && bare < .98) {
            vec4 lump = texture2D(airNoise, vec2(p.x + p.y, y * 1.3) * .13);
            rocky = smoothstep(.38, .52, bare * .76 + (lump.r - .5) * .85 + (lump.b - .5) * .45 + (lump.a - .5) * .22 + .06);
          }
          vec3 c = vec3(0.); vec2 t = vec2(0.);
          if (rocky < 1.) {
            vec4 texel = onFace(${CLAY}, .42, side, ex, ey);
            c = toneOf(texel, ${CLAY}); t = texel.zw * 2. - 1.;
          }
          if (rocky > 0.) {
            vec4 texel = onFace(${ROCK}, .30, side, ex, ey);
            vec3 r = toneOf(texel, ${ROCK});
            rocky = smoothstep(.35, .65, rocky + (dot(r, vec3(.33)) - .22) * 1.2 * (1. - abs(rocky * 2. - 1.)));
            c = mix(c, r, rocky); t = mix(t, texel.zw * 2. - 1., rocky);
          }
          // Layers of the ground, nearly level and worn; rain has cut rills down through them.
          // Pictures are blended, not places: those lie far apart on a face that looks between the axes.
          vec4 bands = textureLod(airNoise, vec2(y * .055 + n0.r * .02, n0.g * .1), 2.5), rills = vec4(0.);
          const vec2 RILLS = vec2(.38, .055);
          if (side < 1.) rills += textureGrad(airNoise, vec2(p.x, y) * RILLS, vec2(ex.x, ex.y) * RILLS, vec2(ey.x, ey.y) * RILLS) * (1. - side);
          if (side > 0.) rills += textureGrad(airNoise, vec2(p.y, y) * RILLS, vec2(ex.z, ex.y) * RILLS, vec2(ey.z, ey.y) * RILLS) * side;
          float rill = smoothstep(.52, .74, rills.r), root = smoothstep(.008, .002, abs(rills.g - .5 + (rills.b - .5) * .12)) * smoothstep(.54, .68, n1.g) * (1. - rocky);
          vec3 tone = mix(mix(vec3(.46, .46, .42), vec3(.78, .83, .75), smoothstep(.34, .66, bands.r)), vec3(.40, .42, .38) * (.75 + .6 * bands.r), rocky);
          float grit = dot(c, vec3(.8)) - .5;
          c *= tone * (1. - .48 * rill) * mix(1.35, 1., rocky);
          c = mix(c, vec3(.075, .048, .028), root * .8 * near);
          // Moss and small ferns hold on where it stays damp, more of them towards the top.
          float moss = smoothstep(.47, .57, rills.a * .12 + n1.r * .34 + n1.b * .22 + bands.g * .30 + .30 * clamp(grit, -.5, .15) + .16 * wet + mix(.34, -.05, smoothstep(.20, .42, steep)));
          if (moss > .01) {
            float blades = dot(toneOf(onFace(${PASTURE}, .28, side, ex, ey), ${PASTURE}), vec3(13.));
            c = mix(c, pastureTint(p) * mix(.55, 1., 1. - smoothstep(.22, .40, steep)) * (.28 + .72 * blades), moss * .92);
          }
          col = mix(col, c, face);
          nrm = mix(nrm, (mix(vec2(t.x, 0.), vec2(0., t.x), side) * 1.3 + wn.xz * (rill - .3) * -.5) * near, face);
          lift = -t.y * .8 * face * near;
        }`;

/** Stones in the driven bed: wheels and rain keep them clean, so the gravel in the picture of the rock gives way to bare grain. */
const WORN = /* glsl */`if (bed > .01) {
            vec2 q = TURN * p * 1.1, qx = TURN * dx * 1.1, qy = TURN * dy * 1.1;
            vec4 dust = textureGrad(layers, vec3(q, ${CLAY}), qx, qy);
            float grain = min(dot(toneOf(dust, ${CLAY}), vec3(4.2)), 1.35);
            vec4 spots = texture2D(airNoise, p * .43), broad = texture2D(airNoise, p.yx * .13 + .4);
            float crack = smoothstep(.014, .002, abs(broad.r - .5 + (spots.b - .5) * .10));
            vec3 bare = mix(vec3(.20, .185, .165), vec3(.47, .43, .36), smoothstep(.25, .75, broad.g * .55 + spots.r * .45)) * (.35 + .65 * grain) * (1. - .30 * crack * near);
            c = mix(c, mix(bare, bare * vec3(.62, .66, .50), smoothstep(.58, .68, spots.g)), bed);
            t = mix(t, (dust.zw * 2. - 1.) * .7, bed);
          }`;

const layer = (k: number, w: string, scale: string, tint: string, gain: string, worn = ''): string => /* glsl */`if (${w} > .004) {
          vec4 texel = textureGrad(layers, vec3(p * ${scale}, ${k}), dx * ${scale}, dy * ${scale});
          vec3 c = toneOf(texel, ${k}); vec2 t = texel.zw * 2. - 1.; ${worn}
          float k = ${w} * (.12 + pow(clamp(dot(c, vec3(.33)) * ${gain}, 0., 1.5), 1.6) * smoothstep(1.2, .2, ${w}) + ${w});
          col += c * ${tint} * k; nrm += t * k; sum += k; }`;

const LIT = 'const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight';
const GEO = 'geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight';
/** Dry ground and grass shade their own gloss, so only wet ground shines and pays for the full model. */
const DRY_LIGHT = /* glsl */`
#undef RE_Direct
#define RE_Direct RE_Direct_Ground
#undef RE_IndirectSpecular
#define RE_IndirectSpecular RE_IndirectSpecular_Ground
void RE_Direct_Ground(const in IncidentLight directLight, ${LIT}) {
  if (gRough < .93) RE_Direct_Physical(directLight, ${GEO});
  else reflectedLight.directDiffuse += saturate(dot(geometryNormal, directLight.direction)) * .96 * directLight.color * BRDF_Lambert(material.diffuseContribution);
}
void RE_IndirectSpecular_Ground(const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, ${LIT}) {
  if (gRough < .93) RE_IndirectSpecular_Physical(radiance, irradiance, clearcoatRadiance, ${GEO});
}`;

/**
 * Photographic layers blended by vertex weights; one program for near and far
 * ground. With distance the detail hands over from grass clumps to cattle
 * terracettes, to eroded slopes and forest canopy, so no scale is left bare.
 * Vertices are relative to the mesh, so the far ends of a long drive stay sharp.
 */
export function groundMaterial(shade: ShadeWindow, body: GroundBody = PLAIN): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  m.name = 'cocora-ground';
  const layers = { value: groundLayers() };
  m.customProgramCacheKey = () => `cocora-ground-${body.key}`;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, AIR, shade, body.uniforms);
    s.uniforms.layers = layers;
    s.uniforms.barkC = { value: cocoraTexture('bark_c') };
    // Soft relief: sharper filtering would only cost time.
    const ledges = cocoraTexture('ledges', false), slopes = cocoraTexture('slopes', false);
    ledges.anisotropy = 2; slopes.anisotropy = 1;
    s.uniforms.ledges = { value: ledges };
    s.uniforms.slopes = { value: slopes };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        ${body.head} flat varying vec3 groundAnchor; varying vec4 vSplat, vExtra, vAir; varying vec3 vW, vWN;\n${AIR_GLSL}`)
      .replace('#include <beginnormal_vertex>', `${body.place}\nvec3 objectNormal = gUp;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = gAt; vW = gAt; vWN = gUp; groundAnchor = modelMatrix[3].xyz; vAir = airAt(gAt + groundAnchor);')
      .replace('#include <project_vertex>', `#include <project_vertex>\n${body.depth ?? ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec4 vSplat, vExtra, vAir; varying vec3 vW, vWN;
        uniform sampler2D barkC, ledges, slopes; flat varying vec3 groundAnchor; ${body.fragmentHead ?? ''}
        ${LAYERS_GLSL} ${AIR_GLSL} ${SHADE_GLSL} ${PASTURE_GLSL} ${body.moor ? MOOR_GLSL : ''} ${FAR_WOOD_GLSL}
        ${body.faces ? FACE_GLSL : ''}
        // Turns the second copy of a tile; n * TURN turns its normals back.
        const mat2 TURN = mat2(.8, .6, -.6, .8);
        vec3 gN, gShade; float gRough${body.puddles ? ', gGloss = 1.' : ''};`)
      .replace('#include <color_fragment>', /* glsl */`
        vec2 p = vW.xz + groundAnchor.xz, dx = dFdx(vW.xz), dy = dFdy(vW.xz), rise = vec2(dFdx(vW.y), dFdy(vW.y)) / 7.;
        float dist = length(vViewPosition), near = 1. - smoothstep(${(body.fine ?? [25, 110]).map((d) => d.toFixed(1)).join(', ')}, dist), away = smoothstep(90., 420., dist);
        vec3 wn = normalize(vWN);
        vec4 w = vSplat; float wet = vExtra.x, tree = vExtra.z;
        ${body.faces ? 'float bed = 0.;' : ''}
        ${body.refine ?? ''}
        float steep = 1. - wn.y;
        vec4 n0 = texture2D(airNoise, p * .0078), n1 = texture2D(airNoise, p * .071 + .3);
        gShade = shadeAt(p);
        // Folds and gullies of the hillside, growing with distance from the trail.
        vec3 fold = away > 0. && steep > .01 ? textureGrad(slopes, p / 610., dx / 610., dy / 610.).xyz * 2. - 1. : vec3(0.);
        vec3 fine = steep > .01 ? textureGrad(slopes, TURN * p / 173., TURN * dx / 173., TURN * dy / 173.).xyz * 2. - 1. : vec3(0.);
        // The small tile bows out where its repeats would show as a net.
        float relief = smoothstep(60., 260., dist) * (1. - .85 * smoothstep(500., 1100., dist));
        vec2 slope = (fold.xy * vec2(.75, -.75) * away + (fine.xy * vec2(.5, -.5)) * TURN * (.25 * near + .75 * relief)) * smoothstep(.01, .10, steep);
        float gully = (fold.z * away + fine.z * .6 * max(near, relief)) * smoothstep(.01, .08, steep);
        float forest; ${body.woods ?? 'forest = smoothstep(.30, .62, vExtra.y + (n1.r - .5) * .35 + gully * .9 * smoothstep(.04, .3, vExtra.y + away * .22) * (1. - .85 * smoothstep(.6, 1., vExtra.y)));'}

        // Crowns are only seen from afar; close by this is the floor under them.
        float under = forest * (1. - smoothstep(55., 150., dist)); forest -= under;
        float bank = smoothstep(.17, .30, steep + (n1.b - .5) * .12) * smoothstep(0., .25, 1. - dot(w, vec4(1.))) * (1. - smoothstep(60., 160., dist));
        ${body.faces ? 'bank *= smoothstep(.42, .62, n0.g * .55 + n1.r * .45) * (1. - bed);' : ''}
        w.x += bank * .55 * (1. - forest);
        float grass = max(0., 1. - dot(w, vec4(1.)));
        vec3 col = vec3(0.); vec2 nrm = vec2(0.); float sum = 0.;
        ${layer(CLAY, 'w.x', '.42', 'vec3(1.05, .98, .92)', '2.5')}
        ${layer(STONES, 'w.y', '.36', 'vec3(.80, .70, .60)', '1.7')}
        ${layer(PEBBLES, 'w.z', '.55', 'vec3(.78)', '2.0')}
        ${layer(ROCK, 'w.w', '.36', 'vec3(.52, .47, .40)', '1.9', body.faces ? WORN : '')}
        nrm *= near * (1. - .55 * wet) * 1.25;
        if (grass > .004) {
          vec3 g = ${body.moor ? 'vExtra.w > .01 ? mix(pastureTint(p), moorTint(p), vExtra.w) : pastureTint(p)' : 'pastureTint(p)'}; vec2 t = vec2(0.);
          if (forest < .99) {
            // Grass clumps at two sizes; the larger one carries on where the first one blurs.
            vec2 q = TURN * p * .093;
            vec4 broad = texture(layers, vec3(q, ${PASTURE})), clumps = broad;
            if (near > 0.) {
              clumps = textureGrad(layers, vec3(p * .25, ${PASTURE}), dx * .25, dy * .25);
              t = (clumps.zw * 2. - 1.) * near;
            }
            vec3 a = toneOf(clumps, ${PASTURE}), b = toneOf(broad, ${PASTURE});
            float lit = mix(dot(b, vec3(13.)), dot(a, vec3(13.)), .70 * near);
            g = mix(g * (.30 + .70 * lit), (a + b) * 3.2, .22);
            if (away < 1.) t += (broad.zw * 2. - 1.) * TURN * (1. - away) * .9;
            if (under > .01) {
              // Leaf litter and bare earth between the shade grass.
              float bits = dot(toneOf(textureGrad(layers, vec3(TURN * p * .8, ${STONES}), dx * .8, dy * .8), ${STONES}), vec3(.33));
              g = mix(g * .92, vec3(.170, .112, .052) * (.25 + 3. * bits), under * smoothstep(.38, .66, n1.r * .55 + n1.b * .45) * .72);
            }
            // Cattle terracettes run along the contour: tile them by height, seen from the side. The herd leaves
            // them in patches, worn in one place and grown over in the next.
            float paths = smoothstep(.022, .095, steep) * smoothstep(.50, .74, n0.g * .7 + n1.g * .45) * (.35 + .65 * smoothstep(.35, .65, n1.r)) * (1. - under) * (1. - smoothstep(260., 620., dist));
            float strayed = vW.y + (n0.b - .5) * 5. + (n1.g - .5) * 1.7;
            if (paths > .01) {
              float side = smoothstep(-.12, .12, abs(wn.z) - abs(wn.x));
              vec2 l0 = vec2(p.y / 16., strayed / 7.), l1 = vec2(p.x / 16., l0.y);
              vec3 l = vec3(0.);
              if (side < 1.) l += textureGrad(ledges, l0, vec2(dx.y / 16., rise.x), vec2(dy.y / 16., rise.y)).rgb * (1. - side);
              if (side > 0.) l += textureGrad(ledges, l1, vec2(dx.x / 16., rise.x), vec2(dy.x / 16., rise.y)).rgb * side;
              l *= paths;
              g = mix(g * (1. - .27 * l.g), vec3(.175, .118, .058), l.r * .26) * (1. + .5 * paths * (l.b / max(paths, .01) - .5));
              t += normalize(wn.xz + 1e-4) * (l.g * .75 - l.r * .6);
            }
            // Gusts lay the pasture over and it shines as they pass.
            float sheen = smoothstep(15., 60., dist) * (1. - smoothstep(420., 800., dist));
            if (sheen > 0.) g *= 1. + (gustAt(p) - .35) * .55 * sheen;
            // Wetter and greener in the drains, worn on the noses.
            g *= mix(vec3(1.), vec3(.66, .84, .62), clamp(gully * 1.6, 0., 1.)) * (1. - .25 * clamp(-gully, 0., 1.));
          }
          if (forest > .01) {
            // Crowns from above; far away a second, larger and softer tile keeps them from blurring into felt.
            float big = smoothstep(380., 1100., dist);
            vec3 c = vec3(0.); vec2 f = vec2(0.);
            if (big < 1.) {
              vec4 crowns = textureGrad(layers, vec3(TURN * p / 58., ${CANOPY}), TURN * dx / 58., TURN * dy / 58.);
              c = toneOf(crowns, ${CANOPY}) * (1. - big);
              f = (crowns.zw * 2. - 1.) * TURN * (1. - big);
            }
            if (big > 0.) {
              float lod = log2(max(length(dx), length(dy)) * ${(1024 / 190).toFixed(2)}) - .4;
              vec4 crowns = textureLod(layers, vec3(p.yx / 190., ${CANOPY}), lod);
              c += toneOf(crowns, ${CANOPY}) * big;
              f += (crowns.wz * 2. - 1.) * big * .35;
            }
            c = mix(c, vec3(.024, .032, .010), .35 + .45 * big) * mix(vec3(1.9, 1.75, 1.5), vec3(3.4, 3.1, 1.9), n0.r) * (1. - .45 * clamp(gully * 1.4, -.4, 1.));
            c *= farWood(dist);
            g = mix(g, c, forest); t = mix(t, f * 1.25, forest);
          }
          float k = grass * (.3 + grass); col += g * k; nrm += t * k; sum += k;
        }
        sum = max(sum, 1e-4); col /= sum; nrm /= sum;
        ${body.faces ? FACES : 'const float lift = 0.;'}
        if (tree > .01) col = mix(col, texture2D(barkC, vec2(p.y * .8, p.x * .55)).rgb * vec3(.42, .30, .20), tree);
        gRough = mix(.96, .42, smoothstep(.25, .95, wet + (n1.b - .5) * .35)${body.faces ? ' * (1. - .62 * max(w.z, w.w))' : ''});
        ${body.puddles ? `float puddle = smoothstep(.72, .90, wet + (n1.b - .5) * .12) * (1. - max(w.z, w.w)) * (1. - smoothstep(.02, .06, steep));
        col = mix(col, vec3(.235, .150, .085), puddle * .8); nrm *= 1. - puddle; gRough = mix(gRough, .13, puddle); gGloss = mix(.30, .62, puddle);` : ''}
        diffuseColor.rgb = col * mix(1., .52, wet) * (.84 + .32 * n1.r);
        gN = normalize(wn + vec3(nrm.x, lift, nrm.y) + vec3(slope.x, 0., slope.y));
        ${body.puddles ? '// Standing water is level, whatever the ground under it.\n        gN = normalize(mix(gN, vec3((texture2D(airNoise, p * .9 + airTime * .012).rg - .5) * .16, 1.).xzy, puddle));' : ''}`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${DRY_LIGHT}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);')
      .replace('#include <lights_fragment_begin>', /* glsl */`#include <lights_fragment_begin>
        float cloud = cloudLight(vW + groundAnchor);
        reflectedLight.directDiffuse *= cloud; reflectedLight.directSpecular *= cloud * smoothstep(.93, .6, gRough)${body.puddles ? ' * gGloss; reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(.22))' : ''};${STILL_GLSL}`)
      // The environment map only matters where the ground is wet enough to mirror it.
      .replace('#include <lights_fragment_maps>', /* glsl */`
        irradiance += skyLight(gN.y);
        if (gRough < .9) radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * smoothstep(.9, .6, gRough)${body.puddles ? '\n          * mix(vec3(.16, .19, .10), vec3(1.), smoothstep(.14, .55, transformNormalByInverseViewMatrix(reflect(-geometryViewDir, geometryNormal), viewMatrix).y))' : ''};`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= gShade.y; reflectedLight.indirectSpecular *= gShade.y * smoothstep(.93, .6, gRough)${body.puddles ? ' * gGloss' : ''};`)
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = mix(gl_FragColor.rgb, vAir.rgb, vAir.a);');
  };
  return m;
}
