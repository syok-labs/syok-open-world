// The three.js side of the surfaces: the pattern textures, the sky that glass and metal reflect, the small shader addition that lays a pattern in
// real metres and draws the signs of age, and the few real lights under lamps at night. THREE is handed in (as in worlddraw.mjs); nothing here
// touches the page, a clock or a random number.
import { makePattern, PATTERN_SIZE } from './surfacepatterns.mjs';
import { darkness, nearestLamps, LAMP_LIGHTS } from './surfacerules.mjs';

// how deep each pattern's bumps are, in metres
export const BUMP = Object.freeze({ wood: 0.0015, brick: 0.006, concrete: 0.002, plaster: 0.0015, stone: 0.012, rooftile: 0.02, metal: 0.0002, paint: 0.0003, asphalt: 0.004, fabric: 0.001, grass: 0.012, sand: 0.006 });
export const GRAINED = Object.freeze(['wood', 'metal']);

const caches = new WeakMap();   // one set of textures for each copy of three.js
function cacheOf(THREE) {
  let c = caches.get(THREE);
  if (!c) caches.set(THREE, c = { patterns: new Map(), sky: null });
  return c;
}

function dataTexture(THREE, bytes, w, h, srgb) {
  const t = new THREE.DataTexture(bytes, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
// { colour, data, tile, mean } for a pattern at this level, made once; name null = plain white.
export function patternTextures(THREE, name, level) {
  const size = PATTERN_SIZE[level] ?? PATTERN_SIZE.good, key = name ? `${name}/${size}` : '', map = cacheOf(THREE).patterns;
  let out = map.get(key);
  if (!out) {
    const p = name ? makePattern(name, size) : null;
    out = p ? { colour: dataTexture(THREE, p.colour, p.width, p.height, true), data: dataTexture(THREE, p.data, p.width, p.height, false), tile: p.tile, mean: p.mean }
      : { colour: dataTexture(THREE, new Uint8Array([255, 255, 255, 255]), 1, 1, true), data: dataTexture(THREE, new Uint8Array([128, 255, 0, 255]), 1, 1, false), tile: [1, 1], mean: [1, 1, 1] };
    map.set(key, out);
  }
  return out;
}

// A small picture of a sky over ground, for what glass, windows and metal reflect.
export function skyTexture(THREE) {
  const c = cacheOf(THREE);
  if (!c.sky) {
    const w = 64, h = 32, bytes = new Uint8Array(w * h * 4);
    const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
    for (let j = 0; j < h; j++) {
      const up = ((j + 0.5) / h) * 2 - 1;   // row 0 is straight down
      for (let i = 0; i < w; i++) {
        let col = up > 0 ? mix([214, 228, 240], [92, 140, 214], Math.min(1, up * 1.6)) : mix([150, 142, 128], [70, 64, 54], Math.min(1, -up * 3));
        // soft clouds, so that a flat pane shows something move across it
        if (up > 0.05) col = mix(col, [250, 250, 250], Math.max(0, Math.sin(i * 0.55 + j * 0.9) * Math.sin(i * 0.2 - j * 0.45)) * 0.7);
        bytes.set([...col.map(Math.round), 255], (j * w + i) * 4);
      }
    }
    const t = new THREE.DataTexture(bytes, w, h, THREE.RGBAFormat);
    t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
    c.sky = t;
  }
  return c.sky;
}

const VERTEX = /* glsl */`
uniform vec3 uOffset;
varying vec3 vSurfPos;
varying vec3 vSurfN;
`;
const VERTEX_MAIN = /* glsl */`
{
  vec3 sp = position, sn = normal;
  #ifdef USE_INSTANCING
    sp = (instanceMatrix * vec4(sp, 1.0)).xyz; sn = mat3(instanceMatrix) * sn;
  #endif
  vec3 stretch = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
  vSurfPos = sp * stretch + uOffset;
  vSurfN = normalize(sn / max(stretch, vec3(1e-4)));
}
`;
const FRAGMENT = /* glsl */`
uniform sampler2D uColourMap;
uniform sampler2D uDataMap;
uniform vec2 uTile;
uniform vec3 uSize;
uniform vec3 uOffset;
uniform float uRound, uGrain, uBump, uJoint, uTop, uSeed, uDirt, uStreak, uFade, uMoss, uRust, uLit;
varying vec3 vSurfPos;
varying vec3 vSurfN;
float surfHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float surfNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(surfHash(i), surfHash(i + vec3(1, 0, 0)), f.x), mix(surfHash(i + vec3(0, 1, 0)), surfHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(surfHash(i + vec3(0, 0, 1)), surfHash(i + vec3(1, 0, 1)), f.x), mix(surfHash(i + vec3(0, 1, 1)), surfHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;
// Lays the pattern (the same sum as patternAt in surfacerules.mjs), then the signs of age.
const FRAGMENT_COLOUR = /* glsl */`
vec3 sP = vSurfPos, sN = normalize(vSurfN), sA = abs(sN);
vec3 sDx = dFdx(sP), sDy = dFdy(sP);
vec2 sUv, sGx, sGy;
vec2 sLen;
if (uRound > 0.5 && sA.y < 0.75) {
  vec2 q = sP.xz - uOffset.xz;
  float radius = (uSize.x + uSize.z) * 0.25, ang = atan(q.x, q.y);
  vec3 along = vec3(cos(ang), 0.0, -sin(ang));
  sUv = vec2(ang * radius, sP.y); sGx = vec2(dot(sDx, along), sDx.y); sGy = vec2(dot(sDy, along), sDy.y); sLen = uSize.xy;
} else if (sA.y > sA.x && sA.y > sA.z) { sUv = sP.xz; sGx = sDx.xz; sGy = sDy.xz; sLen = uSize.xz; }
else if (sA.x > sA.z) { sUv = sP.zy; sGx = sDx.zy; sGy = sDy.zy; sLen = uSize.zy; }
else { sUv = sP.xy; sGx = sDx.xy; sGy = sDy.xy; sLen = uSize.xy; }
if (uGrain > 0.5 && sLen.y > sLen.x) { sUv = sUv.yx; sGx = sGx.yx; sGy = sGy.yx; }
vec4 sTex = textureGrad(uColourMap, sUv / uTile, sGx / uTile, sGy / uTile);
vec4 sData = textureGrad(uDataMap, sUv / uTile, sGx / uTile, sGy / uTile);
diffuseColor.rgb *= sTex.rgb;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.34, 0.31) * sTex.rgb, sData.b * uJoint);
// a slow unevenness, metres across, so that a long wall does not show the pattern repeating
if (uBump > 0.0) diffuseColor.rgb *= 0.9 + 0.2 * surfNoise(sP * 0.55 + uSeed * 1.7);
float sRough = 0.0, sMetalLoss = 0.0;
if (uDirt + uStreak + uFade + uMoss + uRust > 0.0) {
  vec3 q = sP + vec3(uSeed, uSeed * 0.37, uSeed * 0.71);
  vec3 sW = inverseTransformDirection(normalize(vNormal), viewMatrix);
  float wide = surfNoise(q * 0.8), mid = surfNoise(q * 3.1), fine = surfNoise(q * 11.0);
  float grey = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey), uFade * 0.45 * wide);
  diffuseColor.rgb *= 1.0 + (wide * 0.6 + mid * 0.4 - 0.5) * 0.55 * uFade;
  float low = smoothstep(1.2, 0.0, sP.y + (mid - 0.5) * 0.8 + (fine - 0.5) * 0.25);
  float dirt = clamp(uDirt * low * 1.5, 0.0, 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.34, 0.27, 0.19), dirt);
  if (abs(sN.y) < 0.5) {
    float line = surfNoise(vec3(q.x * 8.0, q.y * 0.45, q.z * 8.0)) * 0.75 + fine * 0.25;
    float under = smoothstep(2.2, 0.0, uTop - sP.y);
    float streak = smoothstep(0.48, 0.72, line) * under * uStreak;
    diffuseColor.rgb *= 1.0 - 0.6 * streak;
    sRough += 0.2 * streak;
  }
  float shade = max(0.0, -sW.z) * 0.12 + max(0.0, sW.y) * 0.1 + low * 0.08;
  float moss = smoothstep(0.66, 0.78, wide * 0.45 + mid * 0.35 + fine * 0.2 + shade + uMoss * 0.12) * min(1.0, uMoss * 1.5);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.11, 0.025) * (0.6 + fine), moss);
  float rust = smoothstep(0.62, 0.8, mid * 0.6 + fine * 0.3 + low * 0.2 + uRust * 0.12) * min(1.0, uRust * 1.4);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.25, 0.085, 0.025) * (0.6 + fine), rust);
  sRough += 0.4 * max(moss, rust) + 0.15 * dirt;
  sMetalLoss = max(moss, rust);
}
`;
const FRAGMENT_BUMP = /* glsl */`
{
  float h = sData.r * uBump;
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
  vec3 r1 = cross(py, normal), r2 = cross(normal, px);
  float det = dot(px, r1) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  if (abs(det) > 1e-12) normal = normalize(abs(det) * normal - grad);
}
`;
// Windows that are lit after dark: panes of about a metre, some on and some off, the same every time.
const FRAGMENT_LIT = /* glsl */`
if (uLit > 0.5) {
  // a window of its own is on or off as a whole; a long band of glass is a row of panes
  vec3 cell = max(uSize.x, uSize.z) < 2.5 ? floor(uOffset * 3.0) + uSeed : floor(vec3((vSurfPos.x + vSurfPos.z) / 1.15 + 0.31, vSurfPos.y / 1.6, uSeed));
  totalEmissiveRadiance *= step(0.3, surfHash(cell)) * (0.65 + 0.35 * surfHash(cell + 7.0));
}
`;

// Adds the pattern and the signs of age to a standard (or physical) material.
export function dress(THREE, material, { pattern = null, level = 'good', size = [1, 1, 1], offset = [0, 0, 0], round = false, age = null, seed = 0, lit = false, top = null } = {}) {
  const t = patternTextures(THREE, pattern, level);
  material.color.setRGB(material.color.r / t.mean[0], material.color.g / t.mean[1], material.color.b / t.mean[2]);
  const uniforms = {
    uColourMap: { value: t.colour }, uDataMap: { value: t.data }, uTile: { value: new THREE.Vector2(...t.tile) },
    uSize: { value: new THREE.Vector3(...size) }, uOffset: { value: new THREE.Vector3(...offset) },
    uRound: { value: round ? 1 : 0 }, uGrain: { value: GRAINED.includes(pattern) ? 1 : 0 }, uBump: { value: BUMP[pattern] ?? 0 }, uJoint: { value: pattern === 'brick' ? 1 : 0 },
    uTop: { value: top ?? offset[1] + size[1] / 2 }, uSeed: { value: seed % 97 },
    uDirt: { value: age?.dirt ?? 0 }, uStreak: { value: age?.streak ?? 0 }, uFade: { value: age?.fade ?? 0 }, uMoss: { value: age?.moss ?? 0 }, uRust: { value: age?.rust ?? 0 },
    uLit: { value: lit ? 1 : 0 },
  };
  material.userData.surface = { pattern, uniforms };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAGMENT_COLOUR}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * sData.g + sRough, 0.0, 1.0);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - sMetalLoss * 0.9;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAGMENT_BUMP}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRAGMENT_LIT}`);
  };
  material.customProgramCacheKey = () => 'syok-surface';
  return material;
}

// A tick that follows the dark: it keeps nothing moving, so the view is not drawn again and again because of it (tick.still).
export function nightTick(apply) {
  const tick = (time, env) => apply(darkness(env?.sunDir), env);
  tick.still = true;
  return tick;
}

// how strong one lamp's light is: enough for its pool to show on the ground over the moonlight
const LAMP_POWER = 36;

// Small real lights under the lamps nearest the camera, on only when it is dark. `objects` are the drawn things; a lamp is one whose material
// says userData.lamp = '#rrggbb'. Returns one object to add to the group, or null when there is no lamp.
export function lampRig(THREE, objects, ctx) {
  const lamps = [], cap = LAMP_LIGHTS[ctx.level] ?? 0;
  for (const o of objects) {
    const colour = o.material?.userData?.lamp;
    if (!colour) continue;
    o.updateMatrix();
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const c = o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrix);
    lamps.push({ at: [c.x, c.y, c.z], colour });
  }
  if (!lamps.length || !cap) return null;
  // a LOD is the one object three.js asks about the camera just before it gathers the lights under it
  const rig = new THREE.LOD(), lights = [];
  for (let i = 0; i < Math.min(cap, lamps.length); i++) {
    const l = new THREE.PointLight(0xffd9a0, 0, 16, 1.6);
    l.visible = false; lights.push(l); rig.add(l);
  }
  const points = lamps.map((l) => l.at), eye = new THREE.Vector3();
  let dark = 0;
  const put = (from) => {
    const near = nearestLamps(points, from, lights.length);
    lights.forEach((light, i) => {
      const at = near[i], lamp = lamps[points.indexOf(at)];
      light.position.set(at[0], at[1] - 0.35, at[2]); light.color.set(lamp.colour);
      light.intensity = LAMP_POWER * dark; light.visible = dark > 0;
    });
  };
  rig.update = (camera) => { eye.setFromMatrixPosition(camera.matrixWorld); put([eye.x, eye.y, eye.z]); };
  rig.raycast = () => {};
  rig.userData = { finishOnly: true, lampRig: lights.length, tick: nightTick((d) => { dark = d; for (const l of lights) { l.visible = d > 0; l.intensity = LAMP_POWER * d; } }) };
  put(points[0]);
  return rig;
}
