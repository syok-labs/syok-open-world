// The Look's light passes: soft corner shadows (order 20), sun rays (order 30) and lens blur (order 40, only when a shot camera draws). All three work
// on linear light from how far away every spot of the picture is (env.depthTexture). No random numbers that change and nothing kept from the frame
// before, so the same view gives the same picture. The numbers come from ./src/lightmath.mjs, the level of each from ./src/finish.mjs.
import { registerPass } from './finish.js';
import { LIGHT_LEVELS, DEFAULT_RAYS } from './src/finish.mjs';
import { CORNERS, RAYS, BLUR, spiral, rayStrengthAt, sunOnScreen, lensBlur } from './src/lightmath.mjs';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERTEX = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// Depth as stored, the distance ahead in metres, and the spot in front of the camera it stands for. Sky is where nothing was written (1.0).
const DEPTH = `uniform sampler2D tDepth; uniform vec2 uFull, uNearFar; uniform vec4 uProj;
varying vec2 vUv;
vec2 snap(vec2 uv) { return (floor(clamp(uv, vec2(0.0), vec2(0.99999)) * uFull) + 0.5) / uFull; }   // the middle of one full-size spot
float rawDepth(vec2 uv) { return texture2D(tDepth, uv).x; }
float ahead(float d) { return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }
vec3 spot(vec2 uv) { float z = ahead(rawDepth(uv)); vec2 n = uv * 2.0 - 1.0; return vec3((n + uProj.zw) / uProj.xy * z, -z); }
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

// What the three passes share: full-screen draws of their own shaders into their own small buffers, and the camera numbers.
function light(THREE) {
  const quad = new FullScreenQuad(), materials = [], targets = [];
  const shared = { tDepth: { value: null }, uFull: { value: new THREE.Vector2(1, 1) }, uNearFar: { value: new THREE.Vector2(0.1, 1000) }, uProj: { value: new THREE.Vector4(1, 1, 0, 0) } };
  return {
    shared,
    material(fragment, uniforms, defines = {}) {
      const m = new THREE.ShaderMaterial({ uniforms: { ...shared, ...uniforms }, defines, vertexShader: VERTEX, fragmentShader: DEPTH + fragment, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
      materials.push(m);
      return m;
    },
    target(scale, filter = THREE.LinearFilter) {
      const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: filter, magFilter: filter });
      targets.push({ t, scale });
      return t;
    },
    size(w, h) {
      shared.uFull.value.set(w, h);
      for (const { t, scale } of targets) t.setSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
    },
    look(camera, env) {
      const e = camera.projectionMatrix.elements;
      shared.tDepth.value = env.depthTexture;
      shared.uNearFar.value.set(camera.near, camera.far);
      shared.uProj.value.set(e[0], e[5], e[8], e[9]);
    },
    draw(renderer, material, target) { quad.material = material; renderer.setRenderTarget(target); quad.render(renderer); },
    dispose() { for (const m of materials) m.dispose(); for (const { t } of targets) t.dispose(); quad.dispose(); },
  };
}
class LightPass extends Pass {
  constructor(tools, draw) { super(); this.tools = tools; this.draw = draw; }
  setSize(w, h) { this.tools.size(w, h); }
  render(renderer, writeBuffer, readBuffer) { this.draw(renderer, writeBuffer, readBuffer); }
  dispose() { this.tools.dispose(); }
}

// ---- soft corner shadows ----
// How much of the space just above a spot is taken by other things nearby. Things farther than uRadius do not count, so a thin post leaves no rim on
// a wall behind it. The turn of the pattern repeats every 4 by 4 spots, and the blur after it covers exactly that square.
const CORNER_FIND = `uniform vec2 uSpiral[SAMPLES]; uniform float uRadius, uBias, uPower;
vec3 step1(vec2 uv, vec2 by, vec3 p) {     // the change of position to the next spot, taken on the side that stays on the same surface
  vec3 a = spot(snap(uv + by)) - p, b = p - spot(snap(uv - by));
  return abs(a.z) < abs(b.z) ? a : b;
}
void main() {
  vec2 uv = snap(vUv);
  float d = rawDepth(uv);
  if (d >= 0.9999999) { gl_FragColor = vec4(1.0, 60000.0, 0.0, 1.0); return; }
  vec3 p = spot(uv);
  vec3 n = normalize(cross(step1(uv, vec2(1.0 / uFull.x, 0.0), p), step1(uv, vec2(0.0, 1.0 / uFull.y), p)));
  float z = -p.z;
  vec2 reach = min(uRadius * uProj.xy / (2.0 * z), vec2(0.12));
  vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
  float k = mod(cell.x * 4.0 + cell.y * 5.0 + cell.y, 16.0), a = k * 2.39996, c = cos(a), s = sin(a), grow = 0.6 + 0.4 * fract(k * 0.618);
  float taken = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    vec2 o = mat2(c, s, -s, c) * uSpiral[i] * grow;
    vec2 q = snap(uv + o * reach);
    if (rawDepth(q) >= 0.9999999) continue;
    vec3 v = spot(q) - p;
    float l = length(v);
    if (l < 1e-4 || l > uRadius) continue;
    taken += max(dot(n, v) / l - uBias, 0.0) * (1.0 - l * l / (uRadius * uRadius));
  }
  gl_FragColor = vec4(clamp(1.0 - uPower * taken / float(SAMPLES), 0.0, 1.0), z, 0.0, 1.0);
}`;
const CORNER_BLUR = `uniform sampler2D tSmall;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), top = textureSize(tSmall, 0) - 1;
  vec2 c = texelFetch(tSmall, at, 0).xy;
  float sum = 0.0, all = 0.0;
  for (int x = -2; x < 2; x++) for (int y = -2; y < 2; y++) {
    vec2 v = texelFetch(tSmall, clamp(at + ivec2(x, y), ivec2(0), top), 0).xy;
    float w = exp(-abs(v.y - c.y) / (0.02 * c.y + 0.1));
    sum += v.x * w; all += w;
  }
  gl_FragColor = vec4(sum / all, c.y, 0.0, 1.0);
}`;
// Back to full size: each spot takes only from small spots at about its own distance, so no shade bleeds round the edge of a thing.
const CORNER_APPLY = `uniform sampler2D tDiffuse, tSmall; uniform float uStrength, uFog; uniform vec2 uFade;
void main() {
  vec4 t = texture2D(tDiffuse, vUv);
  vec2 uv = snap(vUv);
  float d = rawDepth(uv);
  if (d >= 0.9999999) { gl_FragColor = t; return; }
  float z = ahead(d);
  ivec2 top = textureSize(tSmall, 0) - 1;
  vec2 at = vUv * vec2(top + 1) - 0.5, f = fract(at);
  ivec2 base = ivec2(floor(at));
  float sum = 0.0, all = 0.0;
  for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) {
    vec2 v = texelFetch(tSmall, clamp(base + ivec2(x, y), ivec2(0), top), 0).xy;
    float w = (x == 0 ? 1.0 - f.x : f.x) * (y == 0 ? 1.0 - f.y : f.y) * exp(-abs(v.y - z) / (0.02 * z + 0.05));
    sum += v.x * w; all += w;
  }
  float open = all > 0.001 ? sum / all : 1.0;
  float much = uStrength * (1.0 - smoothstep(uFade.x, uFade.y, z)) * exp(-uFog * uFog * z * z) * (1.0 - smoothstep(1.0, 2.0, lum(t.rgb)));  // not through haze, not on lamps
  gl_FragColor = vec4(t.rgb * mix(1.0, open, much), t.a);
}`;

registerPass({
  id: 'corner-shadows', order: 20, levels: LIGHT_LEVELS.corners,
  make(THREE, { level }) {
    const tools = light(THREE), { samples, scale } = CORNERS[level] ?? CORNERS.good;
    const small = tools.target(scale, THREE.NearestFilter), blurred = tools.target(scale, THREE.NearestFilter);
    const find = tools.material(CORNER_FIND, { uSpiral: { value: spiral(samples).map(([x, y]) => new THREE.Vector2(x, y)) }, uRadius: { value: CORNERS.radius }, uBias: { value: CORNERS.bias }, uPower: { value: CORNERS.power } }, { SAMPLES: samples });
    const soften = tools.material(CORNER_BLUR, { tSmall: { value: small.texture } });
    const apply = tools.material(CORNER_APPLY, { tDiffuse: { value: null }, tSmall: { value: blurred.texture }, uStrength: { value: CORNERS.strength }, uFog: { value: 0 }, uFade: { value: new THREE.Vector2(CORNERS.fadeFrom, CORNERS.fadeTo) } });
    const pass = new LightPass(tools, (renderer, write, read) => {
      tools.draw(renderer, find, small);
      tools.draw(renderer, soften, blurred);
      apply.uniforms.tDiffuse.value = read.texture;
      tools.draw(renderer, apply, write);
    });
    return { pass, update(scene, camera, env) { pass.enabled = !!camera.isPerspectiveCamera; if (!pass.enabled) return; tools.look(camera, env); apply.uniforms.uFog.value = scene.fog?.density ?? 0; } };
  },
});

// ---- sun rays ----
// First the open sky round the sun (anything in front leaves it dark), then every spot adds up what lies between it and the sun.
const RAY_MASK = `uniform vec2 uSun; uniform float uReach;
void main() {
  vec2 away = (vUv - uSun) * vec2(uFull.x / uFull.y, 1.0);
  float near = dot(away, away);
  float open = step(0.9999999, rawDepth(snap(vUv)));
  gl_FragColor = vec4(open * (exp(-near / (uReach * uReach)) + exp(-near / 0.003)), 0.0, 0.0, 1.0);
}`;
const RAY_MARCH = `uniform sampler2D tMask; uniform vec2 uSun; uniform float uDecay, uSpread;
void main() {
  vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
  float shift = mod(cell.x * 4.0 + cell.y * 5.0 + cell.y, 16.0) / 16.0, weight = 1.0, sum = 0.0, all = 0.0;
  for (int i = 0; i < STEPS; i++) {
    vec2 at = mix(vUv, uSun, (float(i) + shift) / float(STEPS));
    sum += texture2D(tMask, clamp(at, 0.0, 1.0)).x * weight;
    all += weight; weight *= uDecay;
  }
  vec2 away = (vUv - uSun) * vec2(uFull.x / uFull.y, 1.0);                 // fading away from the sun
  float open = step(0.9999999, rawDepth(snap(vUv)));                       // open sky gains only half
  gl_FragColor = vec4(sum / all * exp(-dot(away, away) / (uSpread * uSpread)) * mix(1.0, 0.5, open), 0.0, 0.0, 1.0);
}`;
const RAY_SPREAD = `uniform sampler2D tRays; uniform vec3 uColour; uniform float uStrength;
vec3 rays() {
  vec2 px = 1.0 / vec2(textureSize(tRays, 0));
  float r = 0.25 * (texture2D(tRays, vUv + px).x + texture2D(tRays, vUv - px).x + texture2D(tRays, vUv + vec2(px.x, -px.y)).x + texture2D(tRays, vUv + vec2(-px.x, px.y)).x);
  return uColour * uStrength * r;
}
`;
const RAY_APPLY = RAY_SPREAD + `uniform sampler2D tDiffuse;
void main() {
  vec4 t = texture2D(tDiffuse, vUv);
  gl_FragColor = vec4(t.rgb + rays() / (1.0 + lum(t.rgb)), t.a);     // bright places gain less, so the picture does not wash out
}`;
// the cheap way at good: only the rays are drawn, added straight on top of the picture, which is neither read nor copied
const RAY_ADD = RAY_SPREAD + `void main() { gl_FragColor = vec4(rays(), 0.0); }`;

registerPass({
  id: 'sun-rays', order: 30, levels: LIGHT_LEVELS.rays,
  make(THREE, { level }) {
    const tools = light(THREE), how = RAYS[level] ?? RAYS.good, cheap = level !== 'best';
    const mask = tools.target(how.scale), rays = tools.target(how.scale);
    const sun = { value: new THREE.Vector2(0.5, 0.5) }, strength = { value: 0 }, colour = { value: new THREE.Color(1, 1, 1) }, to = new THREE.Vector3();
    const cut = tools.material(RAY_MASK, { uSun: sun, uReach: { value: RAYS.reach } });
    const march = tools.material(RAY_MARCH, { tMask: { value: mask.texture }, uSun: sun, uDecay: { value: RAYS.decay }, uSpread: { value: RAYS.spread } }, { STEPS: how.steps });
    const shine = { tRays: { value: rays.texture }, uColour: colour, uStrength: strength };
    const apply = tools.material(cheap ? RAY_ADD : RAY_APPLY, cheap ? shine : { ...shine, tDiffuse: { value: null } });
    if (cheap) Object.assign(apply, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); // plain adding, alpha kept
    const pass = new LightPass(tools, (renderer, write, read) => {
      tools.draw(renderer, cut, mask);
      tools.draw(renderer, march, rays);
      if (cheap) {
        const clear = renderer.autoClear;
        renderer.autoClear = false; tools.draw(renderer, apply, read); renderer.autoClear = clear;
      } else { apply.uniforms.tDiffuse.value = read.texture; tools.draw(renderer, apply, write); }
    });
    pass.needsSwap = !cheap;
    return {
      pass,
      update(scene, camera, env) {
        const sky = scene.userData.sky;
        let much = camera.isPerspectiveCamera ? rayStrengthAt(level, { elevationDeg: sky?.elevationDeg ?? 60, weather: sky?.weather ?? 'clear', amount: sky?.amount ?? 1, rays: sky?.rays ?? DEFAULT_RAYS }) : 0;
        if (much > 0) {
          to.fromArray(env.sunDir).normalize().transformDirection(camera.matrixWorldInverse);
          const at = sunOnScreen([to.x, to.y, to.z], camera.projectionMatrix.elements);
          sun.value.set(at.x, at.y); much *= at.show;
        }
        pass.enabled = much > 0.001;          // night, cloud (at good) or the sun away from the picture: nothing at all is drawn
        strength.value = much * (how.add ?? 1);
        if (!pass.enabled) return;
        colour.value.setRGB(env.sunColour[0], env.sunColour[1], env.sunColour[2], THREE.SRGBColorSpace);
        tools.look(camera, env);
      },
    };
  },
});

// ---- lens blur ----
// uK and uMost (./src/lightmath.mjs, lensBlur) give the blur radius of a spot in full-size spots; below 0 means nearer than what is in focus.
const RADIUS = `uniform float uFocus, uK, uMost;
float radius(float d) { float z = d >= 0.9999999 ? 1.0e7 : ahead(d); return clamp(uK * (z - uFocus) / z, -uMost, uMost); }
`;
// half size: the colour, and the radius of the nearest of the four spots it covers, without mixing in what is behind it
const BLUR_SMALL = RADIUS + `uniform sampler2D tDiffuse;
void main() {
  ivec2 top = ivec2(uFull) - 1, at = ivec2(vUv * uFull - 0.5);
  float z[4]; vec3 c[4]; float first = 1.0;
  for (int i = 0; i < 4; i++) {
    ivec2 q = clamp(at + ivec2(i & 1, i >> 1), ivec2(0), top);
    z[i] = texelFetch(tDepth, q, 0).x; c[i] = texelFetch(tDiffuse, q, 0).rgb; first = min(first, z[i]);
  }
  float r = radius(first), sum = 0.0; vec3 colour = vec3(0.0);
  for (int i = 0; i < 4; i++) { float w = exp(-abs(radius(z[i]) - r)); colour += c[i] * w; sum += w; }
  gl_FragColor = vec4(colour / sum, r);
}`;
// each spot gathers from a fixed spiral round it: a spot counts when its own blur reaches this far. What is behind never spreads over what is sharper.
const BLUR_GATHER = `uniform sampler2D tSmall; uniform vec2 uSpiral[SAMPLES]; uniform float uMost;
void main() {
  vec4 c = texture2D(tSmall, vUv);
  vec2 px = 1.0 / vec2(textureSize(tSmall, 0));
  float own = abs(c.a) * 0.5, most = uMost * 0.5, all = 1.0, near = 0.0;
  vec3 sum = c.rgb;
  for (int i = 0; i < SAMPLES; i++) {
    vec2 o = uSpiral[i] * most;
    vec4 s = texture2D(tSmall, vUv + o * px);
    float reach = abs(s.a) * 0.5;
    if (s.a > c.a) reach = min(reach, own);
    float w = clamp(reach - length(o) + 0.5, 0.0, 1.0);
    sum += mix(sum / all, s.rgb, w); all += 1.0;
    if (s.a < c.a - 1.0) near += w;
  }
  gl_FragColor = vec4(sum / all, clamp(near * 4.0 / float(SAMPLES), 0.0, 1.0));
}`;
const BLUR_APPLY = RADIUS + `uniform sampler2D tDiffuse, tSoft;
void main() {
  vec4 t = texture2D(tDiffuse, vUv), soft = texture2D(tSoft, vUv);
  float much = max(smoothstep(0.5, 2.0, abs(radius(rawDepth(snap(vUv))))), soft.a);
  gl_FragColor = vec4(mix(t.rgb, soft.rgb, much), t.a);
}`;

registerPass({
  id: 'lens-blur', order: 40, levels: LIGHT_LEVELS.blur,
  make(THREE) {
    const tools = light(THREE), small = tools.target(0.5), soft = tools.target(0.5);
    const lens = { uFocus: { value: 10 }, uK: { value: 0 }, uMost: { value: 0 } };
    const shrink = tools.material(BLUR_SMALL, { ...lens, tDiffuse: { value: null } });
    const gather = tools.material(BLUR_GATHER, { tSmall: { value: small.texture }, uSpiral: { value: spiral(BLUR.samples).map(([x, y]) => new THREE.Vector2(x, y)) }, uMost: lens.uMost }, { SAMPLES: BLUR.samples });
    const apply = tools.material(BLUR_APPLY, { ...lens, tDiffuse: { value: null }, tSoft: { value: soft.texture } });
    const pass = new LightPass(tools, (renderer, write, read) => {
      shrink.uniforms.tDiffuse.value = read.texture;
      tools.draw(renderer, shrink, small);
      tools.draw(renderer, gather, soft);
      apply.uniforms.tDiffuse.value = read.texture;
      tools.draw(renderer, apply, write);
    });
    return {
      pass,
      // only a shot camera has an aperture: the free view of the editor hands no shot, so it never blurs
      update(scene, camera, env) {
        const s = env.shot;
        const blur = s && camera.isPerspectiveCamera ? lensBlur({ aperture: s.aperture, focalLength: s.focalLength, vfov: s.vfov, focus: Math.hypot(...s.target.map((v, i) => v - s.position[i])), height: env.height }) : null;
        pass.enabled = !!blur;
        if (!blur) return;
        lens.uFocus.value = blur.focus; lens.uK.value = blur.k; lens.uMost.value = blur.most;
        tools.look(camera, env);
      },
    };
  },
});
