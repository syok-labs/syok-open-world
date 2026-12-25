// The film look's ground surfaces. Takes THREE as an argument, like worlddraw: no page, no renderer, no network, no clock.
//  - 'ground':      the height grid. Each point's paint is blended softly with its neighbours, broken up by soft patches, with fine bumps in the light.
//  - 'groundpatch': flat paving, soil and lawn patches (city_ground, the top of raised_ground).
//  - 'grass':       the copied blades and flowers, which bend with the wind handed in.
// Nothing moves the ground itself: its heights are the saved ones, so feet never float or sink.
import { MATERIALS } from './terrain.mjs';
import { GROUND_LOOK, noiseTile } from './groundshapes.mjs';

let tile = null;   // the noise picture is the same for every world, so it is worked out once
function noiseTexture(THREE) {
  tile ??= noiseTile(128);
  const t = new THREE.DataTexture(tile, 128, 128, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
const after = (source, chunk, code) => source.replace(`#include <${chunk}>`, `#include <${chunk}>\n${code}`);
const before = (source, chunk, code) => source.replace(`#include <${chunk}>`, `${code}\n#include <${chunk}>`);
const keyed = (material, key, compile) => { material.onBeforeCompile = compile; material.customProgramCacheKey = () => key; return material; };
const localVarying = (shader) => {
  shader.vertexShader = after(`varying vec3 vGround;\n${shader.vertexShader}`, 'begin_vertex', 'vGround = transformed;');
  shader.fragmentShader = `varying vec3 vGround;\nuniform sampler2D uNoise;\n${shader.fragmentShader}`;
};
// Fine bumps: the slope of the noise tilts the surface's facing before it is lit.
const BUMPS = `
  vec2 lookSlope = (texture2D(uNoise, vGround.xz / 3.1).gb - 0.502) * 1.1 + (texture2D(uNoise, vGround.zx / 0.83).gb - 0.502) * 0.7;
  normal = normalize(normal - mat3(viewMatrix) * vec3(lookSlope.x, 0.0, lookSlope.y) * lookBump);`;
const TONE = `
  float lookTone = texture2D(uNoise, vGround.xz / 37.0).r * 0.5 + texture2D(uNoise, vGround.zx / 8.3).r * 0.3 + texture2D(uNoise, vGround.xz / 1.9).a * 0.2;
  lookTone = clamp((lookTone - 0.5) * 2.4 + 0.5, 0.0, 1.0);`;

// spec: { materials: number[size*size], size, cell }
export function groundSurface(THREE, spec) {
  const { size, cell, materials } = spec;
  const data = new Uint8Array(size * size * 4);
  for (let k = 0; k < size * size; k++) data[k * 4] = materials[k];
  const mats = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  mats.magFilter = mats.minFilter = THREE.NearestFilter; mats.needsUpdate = true;
  const noise = noiseTexture(THREE);
  const uniforms = {
    uNoise: { value: noise }, uMats: { value: mats }, uCell: { value: cell },
    uDark: { value: GROUND_LOOK.map((g) => new THREE.Color(g.dark)) }, uLight: { value: GROUND_LOOK.map((g) => new THREE.Color(g.light)) }, uBump: { value: GROUND_LOOK.map((g) => g.bump) },
  };
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const n = MATERIALS.length;
  keyed(material, 'look-ground', (shader) => {
    Object.assign(shader.uniforms, uniforms);
    localVarying(shader);
    shader.fragmentShader = `uniform sampler2D uMats;\nuniform float uCell;\nuniform vec3 uDark[${n}], uLight[${n}];\nuniform float uBump[${n}];\n${shader.fragmentShader}`;
    shader.fragmentShader = before(shader.fragmentShader, 'color_fragment', `
  vec4 lookN = texture2D(uNoise, vGround.xz / 11.0);
  vec2 lookAt = vGround.xz / uCell + (vec2(lookN.r, lookN.a) - 0.5) * 0.9;
  ivec2 lookBase = ivec2(floor(lookAt)), lookMax = textureSize(uMats, 0) - 1;
  vec2 lookF = smoothstep(0.22, 0.78, fract(lookAt));
  vec3 lookDark = vec3(0.0), lookLight = vec3(0.0);
  float lookBump = 0.0;
  for (int lookI = 0; lookI < 4; lookI++) {
    ivec2 o = ivec2(lookI & 1, lookI >> 1);
    int m = int(texelFetch(uMats, clamp(lookBase + o, ivec2(0), lookMax), 0).r * 255.0 + 0.5);
    float w = (o.x == 1 ? lookF.x : 1.0 - lookF.x) * (o.y == 1 ? lookF.y : 1.0 - lookF.y);
    lookDark += uDark[m] * w; lookLight += uLight[m] * w; lookBump += uBump[m] * w;
  }${TONE}
  diffuseColor.rgb = mix(lookDark, lookLight, lookTone) * (0.9 + 0.2 * texture2D(uNoise, vGround.zx / 0.61).a);`);
    shader.fragmentShader = after(shader.fragmentShader, 'normal_fragment_maps', BUMPS);
  });
  material.userData.lookTextures = [mats, noise];
  material.addEventListener('dispose', () => { mats.dispose(); noise.dispose(); });
  return { material };
}

// spec: { colour, texture: 'paving' | 'lawn' | 'soil' | 'stain' }
export const PATCHES = Object.freeze({ paving: { joint: 1.2, stain: 0.2, bump: 0.25 }, lawn: { joint: 0, stain: 0.5, bump: 0.55 }, soil: { joint: 0, stain: 0.4, bump: 0.8 }, stain: { joint: 0, stain: 0.14, bump: 0.15 } });
export function patchSurface(THREE, spec) {
  const look = PATCHES[spec.texture] ?? PATCHES.stain, noise = noiseTexture(THREE);
  const material = new THREE.MeshStandardMaterial({ color: spec.colour, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  keyed(material, `look-patch-${look.joint ? 'j' : 'p'}`, (shader) => {
    Object.assign(shader.uniforms, { uNoise: { value: noise }, uStain: { value: look.stain }, uJoint: { value: look.joint }, uBumpy: { value: look.bump } });
    localVarying(shader);
    shader.fragmentShader = `uniform float uStain, uJoint, uBumpy;\n${shader.fragmentShader}`;
    shader.fragmentShader = after(shader.fragmentShader, 'color_fragment', `${TONE}
  diffuseColor.rgb *= 1.0 + (lookTone - 0.55) * uStain * 2.0 + (texture2D(uNoise, vGround.zx / 0.61).a - 0.5) * 0.25;
  float lookBump = uBumpy;${look.joint ? `
  vec2 slab = vGround.xz / uJoint;
  slab.x += 0.5 * mod(floor(slab.y), 2.0);
  vec2 edge = abs(fract(slab) - 0.5), soft = fwidth(slab) + 0.001;
  vec2 line = smoothstep(0.487 - soft, 0.487 + soft, edge) * clamp(1.0 - soft * 4.0, 0.0, 1.0);
  diffuseColor.rgb *= 1.0 - 0.3 * max(line.x, line.y) + 0.09 * (fract(sin(dot(floor(slab), vec2(12.99, 78.23))) * 43758.5) - 0.5);` : ''}`);
    shader.fragmentShader = after(shader.fragmentShader, 'normal_fragment_maps', BUMPS);
  });
  material.addEventListener('dispose', () => noise.dispose());
  return { material };
}

// The copied blades and flowers. They need the per-vertex numbers `sway` (0 at the root, 1 at the tip) and vertex colours.
export function grassSurface(THREE) {
  const uniforms = { uGrassTime: { value: 0 }, uGrassWind: { value: 0 } };
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  keyed(material, 'look-grass', (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `attribute float sway;\nuniform float uGrassTime, uGrassWind;\nvarying float vShade;\n${shader.vertexShader}`;
    shader.vertexShader = after(shader.vertexShader, 'begin_vertex', `
  #ifdef USE_INSTANCING
  {
    vec3 root = instanceMatrix[3].xyz;
    float phase = fract(sin(dot(root.xz, vec2(12.99, 78.23))) * 43758.5);
    vShade = 0.82 + 0.36 * phase;
    // the wind blows along x; turn that direction into the tuft's own frame
    vec2 along = normalize(vec2(instanceMatrix[0][0], instanceMatrix[2][0]) + vec2(1e-5, 0.0));
    float gust = 0.6 + 0.4 * sin(uGrassTime * 1.9 - root.x * 0.45 - root.z * 0.17);
    float push = uGrassWind * 0.17 * gust + 0.012 * sin(uGrassTime * 2.3 + phase * 6.283);
    float flutter = abs(uGrassWind) * 0.025 * sin(uGrassTime * 7.0 + phase * 6.283);
    transformed.xz += sway * (along * push + vec2(-along.y, along.x) * flutter);
    transformed.y -= sway * abs(push) * 0.45;
  }
  #else
  vShade = 1.0;
  #endif`);
    shader.fragmentShader = after(`varying float vShade;\n${shader.fragmentShader}`, 'color_fragment', 'diffuseColor.rgb *= vShade;');
  });
  const tick = (time, env) => { uniforms.uGrassTime.value = time; uniforms.uGrassWind.value = env?.wind ?? 0; };
  return { material, tick };
}
