// How water is drawn for the Look, and where ./water.mjs is plugged into the drawing code. THREE is handed in, as in surfaces.mjs.
// Nothing here touches the page or a clock: everything that moves follows the time handed to tick.
//
// One opaque material does all of it, with no extra drawing of the scene: the surface normal follows the waves, the bed is worked out
// for each dot where the look, bent by the water (Snell's law), would reach it, and the sky is mixed in more at a flat angle. A pond
// lies flat on the ground with no hole under it, so its bed exists only here. Where the height grid does go down under the water (the
// sea, or a pond over a dug dip) the depth is taken from that ground, and the sea gets its soft shore line where it meets it.
import { gridPositions } from './terrain.mjs';
import { registerRich } from './richdraw.mjs';
import { registerSurface } from './surfaces.mjs';
import { WATER_KINDS, WAVES, WIND_PUSH, MAX_SWELL, ETA, RING_CELL, waterRich, windStrength, causticStrength, groundGrid, groundAt } from './water.mjs';

const n = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));
const wavesCode = (flavour) => WAVES[flavour].map(([x, z, length, height, speed]) =>
  `  addWave(p, vec2(${n(x)}, ${n(z)}), ${n(length)}, ${n(height)}, ${n(speed)}, fp, h, d);`).join('\n');

// The same sums as wave(), hash2(), caustic() and rainRing() in water.mjs.
const sums = (flavour) => `
uniform float uTime, uWind, uWindK;
void addWave(vec2 p, vec2 dir, float len, float height, float speed, float fp, inout float h, inout vec2 d) {
  float f = 6.2831853 / len, a = height * uWindK * (1.0 - smoothstep(0.12, 0.45, fp / len));   // too small to see from here: left out
  float q = (dot(p, dir) - (speed + uWind * dir.x * ${n(WIND_PUSH)}) * uTime) * f;
  h += a * sin(q);
  d += dir * (a * f * cos(q));
}
void waves(vec2 p, float fp, out float h, out vec2 d) {
  h = 0.0; d = vec2(0.0);
${wavesCode(flavour)}
}`;

const PATTERNS = `
vec2 hash2(vec2 p) {
  vec3 a = fract(vec3(p.x, p.y, p.x) * vec3(0.1031, 0.103, 0.0973));
  a += dot(a, a.yzx + 33.33);
  return fract((a.xx + a.yz) * a.zy);
}
// borders between drifting cells: the net of light on the bed
float caustic(vec2 p, float t) {
  p += 0.22 * sin(p.yx * vec2(2.3, 1.9) + t * vec2(0.7, -0.6));
  vec2 c = floor(p);
  float near = 8.0, next = 8.0;
  for (int i = -1; i <= 1; i++) for (int k = -1; k <= 1; k++) {
    vec2 cell = c + vec2(float(i), float(k)), r = hash2(cell);
    vec2 q = cell + 0.5 + 0.42 * sin(t * vec2(0.9, 1.1) + 6.2831853 * r);
    float d = distance(q, p);
    if (d < near) { next = near; near = d; } else if (d < next) next = d;
  }
  float v = clamp(1.0 - (next - near) / 0.34, 0.0, 1.0);
  return v * v * v;
}`;

const BED = `
uniform float uLight, uRain, uHasBed, uHasGround;
uniform sampler2D uGround;
uniform vec4 uGroundAt;   // x and z of the first point, metres between points, points in a row
uniform float uGroundY;
uniform vec3 uSky;   // the colour of the sky at the horizon, as the scene's haze has it
varying vec3 vWater;
varying vec2 vWaterUv;
vec3 lin(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i).x, hash2(i + vec2(1.0, 0.0)).x, f.x), mix(hash2(i + vec2(0.0, 1.0)).x, hash2(i + 1.0).x, f.x), f.y);
}
// pebbles on sand
vec3 pebbles(vec2 p, vec3 sand, float far) {
  p += (vec2(noise(p * 1.3), noise(p * 1.3 + 7.0)) - 0.5) * 0.7;   // no two stones the same shape
  vec2 c = floor(p);
  float near = 8.0; vec2 own = vec2(0.0);
  for (int i = -1; i <= 1; i++) for (int k = -1; k <= 1; k++) {
    vec2 cell = c + vec2(float(i), float(k)), r = hash2(cell);
    float d = distance(cell + 0.2 + 0.6 * r, p) / (0.6 + 0.75 * r.y);
    if (d < near) { near = d; own = r; }
  }
  vec3 stone = mix(lin(0.42, 0.37, 0.29), lin(0.76, 0.70, 0.58), own.x);
  float here = step(0.45, own.y) * (1.0 - smoothstep(0.38, 0.52, near)) * (1.0 - far);
  return mix(sand, stone * (1.12 - 0.45 * near), here);
}
// how far the ground is under the water surface at p; a big number off the grid
float groundDepth(vec2 p) {
  if (uHasGround < 0.5) return -1.0;
  vec2 u = (p - uGroundAt.xy) / uGroundAt.z;
  float last = uGroundAt.w - 1.0;
  // the outermost cells count as off the grid: templates lift the rim of a sea bed to just under the water
  if (u.x < 1.0 || u.y < 1.0 || u.x > last - 1.0 || u.y > last - 1.0) return -1.0;
  vec2 i = min(floor(u), vec2(last - 1.0)), f = u - i;
  ivec2 c = ivec2(i);
  float a = mix(texelFetch(uGround, c, 0).r, texelFetch(uGround, c + ivec2(1, 0), 0).r, f.x);
  float b = mix(texelFetch(uGround, c + ivec2(0, 1), 0).r, texelFetch(uGround, c + ivec2(1, 1), 0).r, f.x);
  return vWater.y - (mix(a, b, f.y) + uGroundY);
}
float rainRing(vec2 p, float t) {
  float sum = 0.0;
  for (int layer = 0; layer < 2; layer++) {
    float l = float(layer);
    vec2 s = p / ${n(RING_CELL)} + l * 0.5, c = floor(s), r = hash2(c + l * vec2(17.0, 31.0));
    float age = fract(t * 1.3 + r.x + r.y), off = distance(s, c + 0.3 + 0.4 * r) - age * 0.3;
    if (abs(off) < 0.05) sum += sin(off / 0.05 * 3.14159265) * (1.0 - age);
  }
  return clamp(sum, -1.0, 1.0);
}`;

// What each water looks like: bed colour, the colour deep water takes, how fast each colour is lost with depth.
const LOOKS = {
  pond: { sand: 'lin(0.56, 0.49, 0.34)', deep: 'lin(0.06, 0.23, 0.24)', lost: 'vec3(2.3, 1.3, 1.35)', net: 1.7, glint: 0.6, stones: 3.6, rim: 0.16, shade: 0.9, swirl: 1.1 },
  sea: { sand: 'lin(0.70, 0.64, 0.46)', deep: 'lin(0.03, 0.21, 0.36)', lost: 'vec3(1.5, 0.65, 0.45)', net: 0.9, glint: 0.55, stones: 1.8, rim: 0.45, shade: 0.9, swirl: 0.22 },
  fountain: { sand: 'lin(0.52, 0.62, 0.62)', deep: 'lin(0.14, 0.45, 0.56)', lost: 'vec3(2.4, 1.0, 0.7)', net: 2.6, glint: 0.55, stones: 6.0, rim: 0.05, shade: 0.8, swirl: 1.6 },
  jet: { sand: 'lin(0.62, 0.82, 0.92)', deep: 'lin(0.62, 0.82, 0.92)', lost: 'vec3(0.0)', net: 3.0, glint: 0.0, stones: 1.0, rim: 0.0, shade: 0.5, swirl: 2.0 },
};

const surfaceCode = (flavour, best) => {
  const k = LOOKS[flavour];
  return `
  vec3 upWorld = inverseTransformDirection(normal, viewMatrix);
  float fp = length(fwidth(vWater.xz));
  float waveH; vec2 slope;
  waves(vWater.xz + (vec2(noise(vWater.xz * ${n(k.swirl)}), noise(vWater.xz * ${n(k.swirl)} + 31.0)) - 0.5) * ${n(0.7 / k.swirl)}, fp, waveH, slope);   // no straight rows of ripples
  ${best ? 'slope += (vec2(noise(vWater.xz * 7.0 + uTime * 0.8), noise(vWater.xz * 7.0 - uTime * 0.7 + 19.0)) - 0.5) * 0.09 * uWindK * (1.0 - smoothstep(0.02, 0.08, fp));' : ''}
  vec3 nW = normalize(upWorld + vec3(-slope.x, 0.0, -slope.y));
  float crest = (slope.x * 0.6 + slope.y * 0.8) * ${n(k.shade)};   // the lit and shaded sides of the ripples
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
  vec3 toSurface = normalize(vWater - cameraPosition);
  // the bed, where the bent look reaches it
  vec3 bent = refract(toSurface, nW, ${n(ETA)});
  vec2 shift = bent.xz / max(-bent.y, 0.35);
  float depth = vWaterUv.y;
  vec2 hit = vWater.xz + shift * depth;
  float real = groundDepth(hit), here = groundDepth(vWater.xz);
  ${flavour === 'sea' ? 'if (uHasBed > 0.5 && real > -0.5) depth = clamp(real, 0.02, 3.0);' : 'if (real > 0.25) depth = max(depth, min(real, 3.0));'}
  hit = vWater.xz + shift * depth;
  float farStones = smoothstep(0.25, 0.7, fp * ${n(k.stones)});
  vec3 bed = ${flavour === 'jet' ? k.sand : flavour === 'fountain' ? `${k.sand} * (0.88 + 0.24 * noise(hit * ${n(k.stones)}))` : `pebbles(hit * ${n(k.stones)}, ${k.sand} * (0.86 + 0.28 * noise(hit * ${n(k.stones * 0.45)})), farStones)`};
  if (${flavour === 'jet' ? 'false' : 'uLight > 0.0 && depth < 2.6'}) {
    float farNet = smoothstep(0.2, 0.6, fp * ${n(k.net)});
    float net = caustic(hit * ${n(k.net)} + slope * 0.6, uTime);
    ${best ? `net = max(net, 0.65 * caustic(hit * ${n(k.net * 1.7)} + 3.1 - slope, uTime * 1.3));` : ''}
    bed *= 1.0 + uLight * (1.0 - smoothstep(1.2, 2.6, depth)) * smoothstep(0.02, 0.3, depth) * mix(net * ${n(k.glint)} - 0.07, 0.02, farNet);
  }
  vec3 through = exp(-depth * ${k.lost});
  vec3 under = bed * through + ${k.deep} * (1.0 - through);
  // the sky in the surface: a little when looking straight down, much at a flat angle
  float facing = clamp(dot(-toSurface, nW), 0.0, 1.0);
  float mirror = 0.035 + 0.965 * pow(1.0 - facing, 4.0);
  vec3 horizon = uSky;
  float upward = sqrt(clamp(reflect(toSurface, nW).y, 0.0, 1.0));
  vec3 sky = mix(horizon * 0.92, horizon * vec3(0.28, 0.48, 0.82), upward);
  // the soft pale line where water meets land
  float lap = 0.5 + 0.5 * sin(uTime * 1.7 + (vWater.x + vWater.z) * 2.3 + noise(vWater.xz * 3.0) * 4.0);
  float fromLand = vWaterUv.x;
  ${flavour === 'sea' ? 'if (uHasBed > 0.5) fromLand = here > -0.5 ? here * 2.5 : 9.0;' : ''}
  float rim = ${k.rim > 0 ? `1.0 - smoothstep(0.0, ${n(k.rim)} * (0.7 + 0.6 * lap), fromLand + (noise(vWater.xz * 6.0) - 0.5) * ${n(k.rim * 0.5)})` : '0.0'};
  diffuseColor.rgb = mix(under * (1.0 - mirror), lin(0.70, 0.80, 0.78), rim * 0.35);
  totalEmissiveRadiance = sky * clamp(mirror + crest * 0.5, 0.0, 1.0) * (1.0 - rim * 0.65);
  diffuseColor.rgb *= 1.0 - clamp(crest, -0.25, 0.25);
  if (uRain > 0.0) {
    float ring = rainRing(vWater.xz, uTime) * (1.0 - smoothstep(0.03, 0.12, fp)) * uRain;
    totalEmissiveRadiance += max(ring, 0.0) * (horizon * 0.8 + 0.02);
    diffuseColor.rgb *= 1.0 - 0.45 * max(-ring, 0.0);
  }
`;
};

// The height grid that is drawn in this scene (worlddraw.mjs marks it userData.ground), if any.
function findGround(scene) {
  const is = (o) => o.userData?.ground && !o.userData.rich && o.geometry;
  for (const child of scene.children) {
    if (is(child)) return child;
    for (const inner of child.children) if (is(inner)) return inner;
  }
  return null;
}

// Before each drawing: gives the material the sky colour of the scene and the ground that lies under this sheet of water, and says
// whether that ground is a real bed (goes well below it). The fountain's drop needs the sky only.
function watch(THREE, material, uniforms, wantsGround) {
  let seen = null, texture = null;
  material.addEventListener('dispose', () => { texture?.dispose(); texture = null; seen = null; });
  material.onBeforeRender = (renderer, scene, camera, geometry, object) => {
    // scene.fog.color is in the working (linear) colours, unlike the fogColor the chip is handed
    const sky = scene.fog?.color ?? (scene.background?.isColor ? scene.background : null);
    if (sky) uniforms.uSky.value.copy(sky);
    if (!wantsGround) return;
    const ground = findGround(scene), e = object.matrixWorld.elements;
    const key = ground ? `${ground.geometry.uuid}|${ground.position.toArray()}|${e[12]},${e[13]},${e[14]},${e[0]}` : '';
    if (key === seen) return;
    seen = key;
    texture?.dispose(); texture = null;
    uniforms.uHasGround.value = 0; uniforms.uHasBed.value = 0; uniforms.uGround.value = null;
    const grid = ground && groundGrid(gridPositions(ground.geometry));
    if (!grid) return;
    texture = new THREE.DataTexture(grid.heights, grid.n, grid.n, THREE.RedFormat, THREE.FloatType);
    texture.needsUpdate = true;
    const at = ground.position;
    uniforms.uGround.value = texture;
    uniforms.uGroundAt.value.set(at.x + grid.x0, at.z + grid.z0, grid.cell, grid.n);
    uniforms.uGroundY.value = at.y;
    uniforms.uHasGround.value = 1;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = geometry.boundingBox, p = new THREE.Vector3();
    for (let i = 0; i <= 8; i++) for (let k = 0; k <= 8; k++) {
      p.set(box.min.x + ((box.max.x - box.min.x) * i) / 8, box.max.y, box.min.z + ((box.max.z - box.min.z) * k) / 8).applyMatrix4(object.matrixWorld);
      const h = groundAt(grid, p.x - at.x, p.z - at.z);
      if (h !== null && p.y - (h + at.y) > 0.6) { uniforms.uHasBed.value = 1; return; }
    }
  };
}

const numbers = () => ({ uTime: { value: 0 }, uWind: { value: 0 }, uWindK: { value: 1 }, uLight: { value: 0 }, uRain: { value: 0 } });
const feed = (uniforms) => (time, env) => {
  uniforms.uTime.value = time;
  uniforms.uWind.value = env.wind ?? 0;
  uniforms.uWindK.value = windStrength(env.wind);
  uniforms.uLight.value = causticStrength(env.sunDir?.[1] ?? 1, env.weather ?? 'clear', env.amount ?? 1);
  uniforms.uRain.value = env.weather === 'rain' ? env.amount ?? 1 : 0;
};

export function waterSurface(THREE, spec, ctx) {
  const flavour = Object.hasOwn(LOOKS, spec.texture) ? spec.texture : 'pond', best = ctx.level === 'best';
  const waveSet = flavour === 'jet' ? 'fountain' : flavour;
  const material = new THREE.MeshStandardMaterial({ color: spec.colour, roughness: spec.roughness ?? 0.12, metalness: 0 });
  const uniforms = {
    ...numbers(), uHasGround: { value: 0 }, uHasBed: { value: 0 }, uGround: { value: null },
    uGroundAt: { value: new THREE.Vector4() }, uGroundY: { value: 0 }, uSky: { value: new THREE.Color(0.35, 0.55, 0.85) },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const lift = flavour === 'sea' ? `
      { vec3 w = (modelMatrix * vec4(position, 1.0)).xyz; float lifted; vec2 slope;
        waves(w.xz, 0.0, lifted, slope);
        transformed.y += clamp(lifted, -${n(MAX_SWELL)}, ${n(MAX_SWELL)}) * smoothstep(0.0, 2.0, uv.x); }` : '';
    shader.vertexShader = `varying vec3 vWater;\nvarying vec2 vWaterUv;\n${sums(waveSet)}\n${shader.vertexShader}`.replace('#include <begin_vertex>',
      `#include <begin_vertex>${lift}\n  vWater = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vWaterUv = uv;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${surfaceCode(flavour, best)}`)
      .replace('void main() {', `${sums(waveSet)}\n${PATTERNS}\n${BED}\nvoid main() {`)
      // the water mirrors the sky itself (above), so most of the mirrored sky light is left out: twice over it washed the water out
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )\n  radiance *= 0.35;\n#endif');
  };
  material.customProgramCacheKey = () => `water-${flavour}-${ctx.level}`;
  material.userData.weather = true;   // weather-view.js darkens wet ground by rewriting materials of the ground layer: water is left alone
  material.userData.water = uniforms;   // read by test/e2e/water.mjs
  watch(THREE, material, uniforms, flavour !== 'jet');
  return { material, tick: feed(uniforms) };
}

// The light the fountain's water throws on the pillar standing in it: added light only.
export function waterLight(THREE, spec) {
  const uniforms = numbers();
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 vAt;\nvoid main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime, uLight;\nuniform vec3 uColour;\nvarying vec3 vAt;\n${PATTERNS}
void main() {
  float net = caustic(vec2(atan(vAt.z, vAt.x) * 2.2, vAt.y * 7.0), uTime);
  gl_FragColor = vec4(uColour, net * uLight * 0.65 * (1.0 - smoothstep(0.62, 0.95, vAt.y)));
  #include <colorspace_fragment>
}`,
  });
  uniforms.uColour = { value: new THREE.Color(spec.colour) };
  material.userData.weather = true;
  return { material, tick: feed(uniforms) };
}

registerRich([...WATER_KINDS], { id: 'water', build: waterRich });
registerSurface('water', waterSurface);
registerSurface('water_light', waterLight);
