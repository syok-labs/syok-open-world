// Rain, snow and wet or white ground in the 3D view and the recorded clip, plus the Strength and Wind controls in the Sky panel.
// Particle places depend only on fixed seeds, the time and the camera, so the same frame always looks the same.
// The depth pass (scene.overrideMaterial) never shows the particles.
import * as THREE from 'three';
import { RAIN_MAX, SNOW_MAX, BOX, RAIN_SPEED, SNOW_SPEED, WIND_SPEED, seeds, particleCount, fallsFrom, amountOf, windOf, seeingDistance } from './src/weather.mjs';

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

const VERTEX = `
attribute vec4 seed;
uniform float uTime, uWind, uSnowing;
uniform vec3 uBox;
varying vec2 vQuad;
varying float vNear;
void main() {
  float speed = mix(${RAIN_SPEED.toFixed(1)}, ${SNOW_SPEED.toFixed(2)}, uSnowing) * (0.85 + 0.3 * seed.w);
  vec3 drift = vec3(uWind * ${WIND_SPEED.toFixed(1)}, -speed, 0.0);
  vec3 p = seed.xyz * uBox + drift * uTime;
  p.x += uSnowing * 0.35 * sin(uTime * 1.3 + seed.w * 6.2832);
  p.z += uSnowing * 0.35 * cos(uTime * 1.1 + seed.w * 6.2832);
  p = cameraPosition + mod(p - cameraPosition, uBox) - 0.5 * uBox;
  vec3 toCam = cameraPosition - p;
  float dist = length(toCam);
  vec3 corner;
  if (uSnowing > 0.5) {
    float size = 0.05 + dist * 0.0022;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    corner = p + (right * position.x + up * (position.y - 0.5)) * size;
  } else {
    vec3 along = normalize(drift);
    vec3 side = normalize(cross(along, toCam));
    corner = p - along * position.y * 0.75 + side * position.x * (0.01 + dist * 0.0009);
  }
  vQuad = vec2(position.x * 2.0, position.y * 2.0 - 1.0);
  vNear = smoothstep(0.8, 2.5, dist);
  gl_Position = projectionMatrix * viewMatrix * vec4(corner, 1.0);
}`;

const FRAGMENT = `
uniform float uSnowing, uBright, uLinear;
varying vec2 vQuad;
varying float vNear;
void main() {
  float a = uSnowing > 0.5 ? 0.95 * (1.0 - smoothstep(0.6, 1.0, length(vQuad))) : 0.6 * (1.0 - abs(vQuad.y) * 0.6);
  vec3 colour = mix(vec3(0.86, 0.91, 1.0), vec3(1.0), uSnowing) * uBright;
  if (a * vNear < 0.02) discard;
  if (uLinear > 0.5) colour = pow(colour, vec3(2.2)); // the film look works with light, not screen colours
  gl_FragColor = vec4(colour, a * vNear);
}`;

export function mountWeatherView({ app, scene, invalidate, say }) {
  const uniforms = { uTime: { value: 0 }, uWind: { value: 0 }, uSnowing: { value: 0 }, uBright: { value: 1 }, uLinear: { value: 0 }, uBox: { value: new THREE.Vector3(...BOX) } };
  const ground = { uWet: { value: 0 }, uSnow: { value: 0 } };

  // ---- the particles: one quad drawn many times ----
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds(Math.max(RAIN_MAX, SNOW_MAX), 7), 4));
  geometry.instanceCount = 0;
  geometry.boundingBox = new THREE.Box3();            // empty on purpose: falling drops must not stretch the depth range of a recording
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  const particles = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  particles.name = 'weather';
  particles.frustumCulled = false;
  particles.raycast = () => {};
  particles.visible = false;
  scene.add(particles);

  // ---- wet or snowy ground: a small addition to the ground materials, at zero strength it changes nothing ----
  const tint = (material) => {
    if (material.userData.weather) return;
    material.userData.weather = true;
    // a film-look surface has its own additions to the material: keep them and add the wet or snowy tint after them
    const own = material.onBeforeCompile, key = material.customProgramCacheKey.bind(material), ownKey = Object.hasOwn(material, 'customProgramCacheKey') ? key() : '';
    material.onBeforeCompile = (shader, renderer) => {
      own.call(material, shader, renderer);
      Object.assign(shader.uniforms, ground);
      // added after all the colouring (a film-look surface works out its own colour around color_fragment)
      shader.fragmentShader = `uniform float uWet, uSnow;\n${shader.fragmentShader}`.replace('#include <alphamap_fragment>',
        'diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.45 * uWet), vec3(0.85, 0.88, 0.93), 0.75 * uSnow);\n#include <alphamap_fragment>');
    };
    material.customProgramCacheKey = () => `weather-ground ${ownKey}`;
    material.needsUpdate = true;
  };

  let sky = app.getScene().sky;
  const still = () => document.documentElement.dataset.reduceMotion === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const before = scene.onBeforeRender;
  scene.onBeforeRender = (...args) => {
    before.apply(scene, args);
    const camera = args[2];
    const on = particles.userData.count > 0 && !scene.overrideMaterial;
    particles.visible = on;
    // a recording passes the time of the frame on its camera; the live view uses the clock (held still when motion is paused)
    uniforms.uTime.value = camera.userData.weatherTime ?? (still() ? 0 : performance.now() / 1000);
    if (ground.uWet.value || ground.uSnow.value) scene.traverse((o) => { if (o.isMesh && (o.userData.ground || o.userData.layer === 'ground')) tint(o.material); });
  };

  // ---- hand controls, inside the Sky box ----
  const amount = el('input', { id: 'sky-amount', type: 'range', min: 0, max: 1, step: 0.05, value: 1 });
  amount.dataset.tip = 'Slide for lighter or heavier rain, snow or fog.';
  const wind = el('input', { id: 'sky-wind', type: 'range', min: -1, max: 1, step: 0.1, value: 0 });
  wind.dataset.tip = 'Slide to blow the weather west or east.';
  const info = el('p', { id: 'weather-info', className: 'note' });
  const field = (text, input) => el('label', {}, text, input);
  document.getElementById('sky-info')?.parentElement.append(
    el('div', { className: 'bar' }, field('Weather strength', amount), field('Wind (west to east)', wind)), info);

  const slider = (input, name) => {
    let dragging = false;
    input.addEventListener('input', () => { if (!dragging) { dragging = true; app.beginGroup(); } const r = app.setSky({ [name]: Number(input.value) }); if (r && !r.ok) say(r); });
    input.addEventListener('change', () => { if (dragging) { app.endGroup(); dragging = false; } });
  };
  slider(amount, 'amount');
  slider(wind, 'wind');

  function refresh() {
    sky = app.getScene().sky;
    const falls = fallsFrom(sky), count = particleCount(sky);
    particles.userData.count = count;
    particles.visible = count > 0;
    geometry.instanceCount = count;
    uniforms.uSnowing.value = falls === 'snow' ? 1 : 0;
    uniforms.uWind.value = windOf(sky);
    const bg = sky.background ?? [0.6, 0.6, 0.6];
    uniforms.uBright.value = Math.min(1, 0.35 + (bg[0] + bg[1] + bg[2]) / 2.4);
    ground.uWet.value = falls === 'rain' ? amountOf(sky) : 0;
    ground.uSnow.value = falls === 'snow' ? amountOf(sky) : 0;
    amount.value = String(amountOf(sky)); wind.value = String(windOf(sky));
    amount.disabled = sky.weather === 'clear';
    wind.disabled = !falls;
    info.dataset.count = String(count);
    info.textContent = count ? `${count} ${falls === 'rain' ? 'rain drops' : 'snow flakes'} in the air. They are in the recorded clip, not in the depth clip. Rain and snow also fall through roofs.`
      : sky.weather === 'fog' && amountOf(sky) > 0 ? `You can see roughly ${seeingDistance(sky.fogDensity)} m.` : '';
    invalidate();
  }
  app.subscribe(refresh);
  refresh();

  // True while the live view should keep redrawing.
  return { animating: () => particles.userData.count > 0 && !still() };
}
