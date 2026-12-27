// Effects in the 3D view and in the recorded clip: our own particle effects (./src/effects-particles.mjs), the warm light some of them
// throw, and, only when a world has one, the sample or own-file effects played by the vendored runtime (effects-runtime.js).
// Where every particle is depends only on the item and the scene time, so the same frame always looks the same.
// The depth pass (scene.overrideMaterial) never shows an effect.
// mountEffectsView can be used on any three.js scene: give it { app: { nlStore().getWorld(), subscribe(f) }, scene, invalidate, say, host }.
// The scene's onBeforeRender and onAfterRender are wrapped, so whoever draws the scene draws the effects too. scene.userData.stillEffects
// holds each effect at one good moment (a saved still picture).
import * as THREE from 'three';
import { effectItems, effectDef, usesRuntime } from './src/effects.mjs';
import { particlesAt, lightAt, FRAME, STRIDE, MAX_PARTICLES, MAX_LIGHTS } from './src/effects-particles.mjs';
import { MAX_EFFECTS } from './src/effects.mjs';
import { previewDuration } from './src/editor/shoot-panel.mjs';
import { createRuntimePlayer } from './effects-runtime.js';

const VERTEX = `
attribute vec3 iPos; attribute vec2 iSize; attribute vec4 iColour; attribute vec3 iLook; attribute vec3 iAxis;
varying vec2 vQuad; varying vec4 vColour; varying float vShape; varying float vGlow;
void main() {
  float shape = floor(iLook.x + 0.5), turn = iLook.y;
  vQuad = position.xy * 2.0; vColour = iColour; vShape = shape; vGlow = iLook.z;
  vec2 q = position.xy * iSize;
  float c = cos(turn), s = sin(turn);
  vec3 p;
  if (shape > 6.5 && shape < 9.5) {                       // flat on the ground
    p = iPos + vec3(q.x * c - q.y * s, 0.0, q.x * s + q.y * c);
  } else {
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 toCam = normalize(cameraPosition - iPos);
    if (shape > 9.5 && shape < 10.5) {                    // an upright post
      right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
      p = iPos + right * q.x + vec3(0.0, q.y, 0.0);
    } else if ((shape > 2.5 && shape < 3.5) || (shape > 4.5 && shape < 5.5)) {   // stretched along the way it moves
      vec3 along = length(iAxis) > 0.0001 ? normalize(iAxis) : up;
      vec3 side = cross(along, toCam);
      side = length(side) > 0.0001 ? normalize(side) : right;
      p = iPos + side * q.x + along * q.y;
    } else {
      p = iPos + right * (q.x * c - q.y * s) + up * (q.x * s + q.y * c);
    }
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

// Painted colour, not added light, so that fire and water still read on a light background; vGlow lets some light add up.
const FRAGMENT = `
varying vec2 vQuad; varying vec4 vColour; varying float vShape; varying float vGlow;
uniform float uLinear;
float noise(vec2 p) { return sin(p.x * 5.3 + sin(p.y * 4.1)) * sin(p.y * 6.7 + sin(p.x * 3.9)); }
void main() {
  int shape = int(vShape + 0.5);
  vec2 q = vQuad;
  float r = length(q), a = 0.0;
  vec3 colour = vColour.rgb;
  if (shape == 0 || shape == 7) a = pow(max(0.0, 1.0 - r), 1.4);
  else if (shape == 1) { a = (1.0 - smoothstep(0.45, 1.0, r + 0.13 * noise(q * 1.3))); colour *= 1.0 + 0.1 * q.y + 0.05 * noise(q * 2.0); }
  else if (shape == 2) {                                  // a tongue of flame: wide below, pointed above
    float y = q.y * 0.5 + 0.5;
    float half_ = 0.95 * sqrt(max(0.0, min(1.0, y * 3.0))) * (1.0 - y * y);
    a = 1.0 - smoothstep(0.45, 1.0, abs(q.x) / max(half_, 0.001));
    a *= step(0.0, half_ - 0.001);
  }
  else if (shape == 3) a = (1.0 - smoothstep(0.5, 1.0, abs(q.x))) * (1.0 - smoothstep(0.6, 1.0, abs(q.y)));
  else if (shape == 4) {                                  // a leaf with a middle line
    float half_ = 0.85 * (1.0 - q.y * q.y);
    a = 1.0 - smoothstep(half_ - 0.12, half_, abs(q.x));
    colour *= abs(q.x) < 0.09 ? 0.65 : 1.0;
  }
  else if (shape == 5) a = 1.0 - smoothstep(0.65, 1.0, r);
  else if (shape == 6) {                                  // a four-pointed star
    float s = pow(abs(q.x), 0.55) + pow(abs(q.y), 0.55);
    a = 1.0 - smoothstep(0.7, 1.05, s);
  }
  else if (shape == 8) a = 1.0 - smoothstep(0.03, 0.12, abs(r - 0.86));
  else if (shape == 9 || shape == 10) {                   // a log or a post
    a = step(abs(q.x), 1.0) * step(abs(q.y), 1.0);
    colour *= 1.15 - 0.4 * (shape == 9 ? abs(q.x) : q.x * 0.5 + 0.5);
  }
  else { a = 1.0 - smoothstep(0.85, 1.0, r + 0.08 * noise(q)); colour *= 1.0 + 0.22 * q.y - 0.1 * q.x; }
  a *= vColour.a;
  if (a < 0.008) discard;
  if (uLinear > 0.5) colour = pow(max(colour, 0.0), vec3(2.2)); // the film look works with light, not screen colours
  gl_FragColor = vec4(colour * a, a * (1.0 - vGlow));
}`;

const MAX = MAX_EFFECTS * MAX_PARTICLES;
const still = () => document.documentElement.dataset.reduceMotion === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches;

export function mountEffectsView({ app, scene, invalidate, say, host = document.getElementById('viewport') }) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX * STRIDE), STRIDE);
  buffer.setUsage(THREE.DynamicDrawUsage);
  for (const [name, size, offset] of [['iPos', 3, 0], ['iSize', 2, 3], ['iColour', 4, 5], ['iLook', 3, 9], ['iAxis', 3, 12]]) geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, size, offset));
  geometry.instanceCount = 0;
  geometry.boundingBox = new THREE.Box3();            // empty on purpose: effects must not stretch the depth range of a recording
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { uLinear: { value: 0 } }, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, premultipliedAlpha: true
  }));
  mesh.name = 'effects';
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.renderOrder = 5;
  mesh.visible = false;
  scene.add(mesh);
  const lights = [];
  let items = [], epoch = performance.now(), known = '';

  const player = createRuntimePlayer({ invalidate, say, host });

  // The moment each item is drawn at. A recording gives the frame's time on its camera; the Shoot preview gives its own time;
  // otherwise the view runs on the clock, starting again whenever the list of effects changes, and holds one good moment when motion is off.
  function timeFor(camera) {
    if (camera.userData.weatherTime !== undefined) return () => camera.userData.weatherTime;
    const preview = scene.userData.previewTime?.();
    if (preview !== null && preview !== undefined) return () => preview;
    if (still() || scene.userData.stillEffects) {
      return (item) => {
        const def = effectDef(item.effect), moment = FRAME[item.effect]?.[3] ?? 0.8;
        return item.start + (def?.once ? (moment * item.length) / def.length : Math.min(moment, item.length * 0.9));
      };
    }
    const t = liveTime();
    return () => t;
  }
  const liveTime = () => ((performance.now() - epoch) / 1000) % Math.max(previewDuration(app.nlStore().getWorld()), 1);

  const scratch = new Float32Array(MAX * STRIDE);
  let order = new Uint32Array(1024);
  function draw(camera) {
    const at = timeFor(camera);
    let count = 0;
    for (const item of items) {
      if (usesRuntime(item)) continue;
      const p = particlesAt(item, at(item));
      scratch.set(p.data, count * STRIDE);
      count += p.count;
    }
    // far ones first, so near smoke covers far fire
    if (order.length < count) order = new Uint32Array(Math.max(count, order.length * 2));
    const depth = new Float32Array(count), e = camera.matrixWorldInverse.elements;
    for (let i = 0; i < count; i++) { const o = i * STRIDE; order[i] = i; depth[i] = e[2] * scratch[o] + e[6] * scratch[o + 1] + e[10] * scratch[o + 2] + e[14]; }
    const sorted = order.subarray(0, count).sort((a, b) => depth[a] - depth[b] || a - b);
    for (let i = 0; i < count; i++) buffer.array.set(scratch.subarray(sorted[i] * STRIDE, sorted[i] * STRIDE + STRIDE), i * STRIDE);
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0, Math.max(1, count) * STRIDE);
    buffer.needsUpdate = true;
    geometry.instanceCount = count;
    let n = 0;
    for (const item of items) {
      if (n >= lights.length) break;
      const light = lightAt(item, at(item));
      if (!light) continue;
      const l = lights[n++];
      l.color.setRGB(...light.colour, THREE.SRGBColorSpace); l.intensity = light.intensity; l.distance = light.range; l.position.set(...light.position);
      l.updateMatrixWorld();
    }
    for (; n < lights.length; n++) lights[n].intensity = 0;
    host.dataset.effectParticles = String(count);
  }

  const before = scene.onBeforeRender;
  scene.onBeforeRender = (...args) => {
    before.apply(scene, args);
    mesh.visible = items.length > 0 && !scene.overrideMaterial;
    if (mesh.visible) draw(args[2]);
  };
  const after = scene.onAfterRender;
  scene.onAfterRender = (...args) => {
    after.apply(scene, args);
    const [renderer, , camera] = args;
    if (scene.overrideMaterial || !items.some(usesRuntime)) return;
    player.draw(renderer, camera, items.filter(usesRuntime), timeFor(camera));
  };
  // The recorder draws with renderers of its own: a runtime effect has to be loaded into each before its first frame.
  scene.userData.prepareEffects = (renderer) => player.prepare(renderer, items.filter(usesRuntime));
  scene.userData.releaseEffects = (renderer) => player.release(renderer);

  function refresh() {
    items = effectItems(app.nlStore().getWorld()).map((i) => structuredClone(i));
    scene.userData.drawsAfter = items.some(usesRuntime); // the Look then draws without edge smoothing (finish.js)
    const signature = JSON.stringify(items);
    if (signature === known) return;
    known = signature;
    epoch = performance.now();
    host.dataset.effects = String(items.length);
    // one light for each effect that has one, at most MAX_LIGHTS (a change in the number of lights rebuilds materials, so only here)
    const wanted = Math.min(MAX_LIGHTS, items.filter((i) => !usesRuntime(i) && lightAt({ ...i, start: 0, loop: true }, 0.1)).length);
    while (lights.length > wanted) { const l = lights.pop(); scene.remove(l); l.dispose(); }
    while (lights.length < wanted) { const l = new THREE.PointLight(0xffffff, 0, 1, 2); l.userData.effectLight = true; scene.add(l); lights.push(l); }
    if (!items.length) geometry.instanceCount = 0, mesh.visible = false, host.dataset.effectParticles = '0';
    invalidate();
  }
  app.subscribe(refresh);
  refresh();

  return {
    // the effects and the moment of the clip the live view is showing (the sounds follow it)
    clock: () => ({ items, time: scene.userData.previewTime?.() ?? liveTime(), still: still() }),
    // true while the live view should keep redrawing
    animating: () => items.length > 0 && !still() && (scene.userData.previewTime?.() ?? null) === null,
    player,
  };
}
