// How real trees are drawn: bark, leaves and falling petals. Takes THREE as an argument, like worlddraw.mjs. No DOM, no clock, no random.
// Wind: everything that sways is moved in the vertex shader by the same rule (more the higher it is), so a leaf stays on its branch and
// thousands of leaves cost the processor nothing. The time and the wind are handed to tick(); at time t the picture is always the same.
// Light through leaves: a leaf with the sun behind it glows a little in its own colour.
// The sun's shadow moves by the same rule. The depth pass draws everything at rest.

export const WIND_REACH = 0.26;    // metres a point 6 m up moves in the strongest wind
export const IDLE_REACH = 0.012;   // the very small movement when there is no wind

const HEAD = `
uniform float uTreeTime;
uniform float uTreeWind;
attribute float sway;
varying vec3 vTreeTint;
`;
// Where this copy (or this vertex of the trunk) stands, and its own steady shade.
const SPOT = `
#ifdef USE_INSTANCING
  vec3 treeSpot = instanceMatrix[3].xyz;
  float treeOwn = fract(sin(dot(treeSpot, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
#else
  vec3 treeSpot = transformed;
  float treeOwn = 0.5;
#endif
  float treePhase = dot(treeSpot, vec3(1.7, 0.9, 2.3));
  vTreeTint = vec3(1.0);
`;
// The position in the world, then the whole-tree lean toward where the wind blows (+x is east), whatever way the tree is turned.
const PLACE = (extra) => `
  vec4 treeAt = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  treeAt = instanceMatrix * treeAt;
  float treeHigh = clamp((instanceMatrix[3].y) / 6.0, 0.0, 1.6);
#else
  float treeHigh = clamp(transformed.y / 6.0, 0.0, 1.6);
#endif
  float treeSize = length(modelMatrix[1].xyz);
  vec4 treeWorld = modelMatrix * treeAt;
  float treeLift = treeHigh * treeHigh * treeSize * sway;
  treeWorld.x += treeLift * (uTreeWind * ${WIND_REACH.toFixed(3)} * (0.75 + 0.25 * sin(2.2 * uTreeTime + treeSpot.x * 0.3)) + ${IDLE_REACH.toFixed(3)} * sin(1.3 * uTreeTime + treeSpot.y));
  treeWorld.z += treeLift * ${IDLE_REACH.toFixed(3)} * sin(1.1 * uTreeTime + treeSpot.x + 1.0);
${extra}
  vec4 mvPosition = viewMatrix * treeWorld;
  gl_Position = projectionMatrix * mvPosition;
`;
const FLUTTER = `
#ifdef USE_INSTANCING
  float treeBeat = sin(uTreeTime * (2.6 + 5.0 * abs(uTreeWind)) + treePhase * 3.0 + transformed.x * 2.0);
  transformed.y += treeBeat * sway * (0.035 + 0.17 * abs(uTreeWind)) * length(transformed.xz);
  vTreeTint = mix(vec3(0.80, 0.84, 0.72), vec3(1.20, 1.14, 0.98), treeOwn);
#endif
`;
// A petal falls from where it starts to the ground and starts again, drifting with the wind.
const FALL = `
  float treeHigh0 = max(treeSpot.y - 0.05, 0.01);
  float treeFall = mod(uTreeTime * (0.3 + 0.2 * treeOwn) + treeOwn * 7.31 * treeHigh0, treeHigh0);
  treeWorld.y -= treeFall * treeSize;
  treeWorld.x += treeSize * (0.14 * sin(uTreeTime * 1.3 + treePhase) + uTreeWind * min(treeFall * 0.35, 1.0));
  treeWorld.z += treeSize * 0.12 * cos(uTreeTime * 0.9 + treePhase);
`;
// The sun is the scene's first distant light, so night, dusk and the Lighting page's own strength all count.
const BACKLIGHT = `
#if NUM_DIR_LIGHTS > 0
  vec3 treeSunDir = directionalLights[0].direction;
  float treeBehind = max(0.0, dot(-normal, treeSunDir));
  float treeToward = pow(max(0.0, dot(-geometryViewDir, treeSunDir)), 3.0);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * directionalLights[0].color * RECIPROCAL_PI * (treeBehind * 0.55 + treeToward * 0.45);
#endif
`;

function swap(text, chunk, by) {
  if (!text.includes(chunk)) throw new Error(`tree surfaces: this three.js has no ${chunk}`);
  return text.replace(chunk, by);
}

function surface(THREE, spec, ctx, what) {
  const thin = what !== 'wood';
  const material = new THREE.MeshStandardMaterial({
    color: spec.colour, roughness: spec.roughness ?? 0.8, metalness: 0,
    side: thin ? THREE.DoubleSide : THREE.FrontSide, vertexColors: ctx?.vertexColors !== false,
  });
  const uniforms = {
    uTreeTime: { value: 0 }, uTreeWind: { value: 0 },
  };
  const before = what === 'leaf' ? FLUTTER : '';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    let v = swap(shader.vertexShader, '#include <common>', `#include <common>${HEAD}`);
    v = swap(v, '#include <begin_vertex>', `#include <begin_vertex>${SPOT}${before}`);
    shader.vertexShader = swap(v, '#include <project_vertex>', PLACE(what === 'petal' ? FALL : ''));
    let f = swap(shader.fragmentShader, '#include <common>', '#include <common>\nvarying vec3 vTreeTint;');
    f = swap(f, '#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vTreeTint;');
    if (thin) f = swap(f, '#include <lights_fragment_end>', `#include <lights_fragment_end>${BACKLIGHT}`);
    shader.fragmentShader = f;
  };
  material.customProgramCacheKey = () => `tree-${what}`;
  material.userData.treeUniforms = uniforms;
  // the shadow's own drawing moves its points the same way, fed by the same numbers
  const depthMaterial = new THREE.MeshDepthMaterial();
  depthMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const v = swap(swap(shader.vertexShader, '#include <common>', `#include <common>${HEAD}`), '#include <begin_vertex>', `#include <begin_vertex>${SPOT}${before}`);
    shader.vertexShader = swap(v, '#include <project_vertex>', PLACE(what === 'petal' ? FALL : ''));
  };
  depthMaterial.customProgramCacheKey = () => `tree-shadow-${what}`;
  material.addEventListener('dispose', () => depthMaterial.dispose());
  const tick = (time, env = {}) => {
    uniforms.uTreeTime.value = Number.isFinite(time) ? time : 0;
    uniforms.uTreeWind.value = Number.isFinite(env.wind) ? Math.max(-1, Math.min(1, env.wind)) : 0;
  };
  return { material, depthMaterial, tick };
}

export const treeWood = (THREE, spec, ctx) => surface(THREE, spec, ctx, 'wood');
export const treeLeaf = (THREE, spec, ctx) => surface(THREE, spec, ctx, 'leaf');
export const treePetal = (THREE, spec, ctx) => surface(THREE, spec, ctx, 'petal');
