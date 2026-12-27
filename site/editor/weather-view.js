// Rain, snow and wet or white ground in the 3D view and the recorded clip, plus the Strength and Wind controls in the Sky panel.
// Particle places depend only on fixed seeds, the time and the camera, so the same frame always looks the same.
// The depth pass (scene.overrideMaterial) never shows the particles. Drops and flakes stop at roofs, awnings and ceilings (./src/shelter.mjs),
// worked out from what is really drawn. Like the effects view it can be mounted on any three.js scene (controls: false adds no sliders).
import { offTip } from './src/editor/shell.mjs';
import * as THREE from 'three';
import { RAIN_MAX, SNOW_MAX, BOX, RAIN_SPEED, SNOW_SPEED, WIND_SPEED, seeds, particleCount, fallsFrom, amountOf, windOf, seeingDistance } from './src/weather.mjs';
import { wetSnowShader } from './src/finish.mjs';
import { roofGrid, roomRects, NO_ROOF } from './src/shelter.mjs';

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

const VERTEX = `
attribute vec4 seed;
uniform float uTime, uWind, uSnowing;
uniform highp sampler2D uRoof;
uniform vec4 uRoofBox;   // west edge, north edge, 1 / width, 1 / depth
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
  // under a roof, an awning or a ceiling there is nothing to see: the whole drop or flake is put outside the picture
  vec2 at = (p.xz - uRoofBox.xy) * uRoofBox.zw;
  if (at.x >= 0.0 && at.x < 1.0 && at.y >= 0.0 && at.y < 1.0 && p.y < texture2D(uRoof, at).r) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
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

// Ground-like things of the Build layer that the wet or white tint must reach too.
const GROUND_KINDS = new Set(['road', 'hill_marker', 'raised_ground', 'city_ground', 'zebra_crossing']);
const FLAT = 0.35, LOW = 0.6, MAX_TRIANGLES = 600000;

function roofTexture(grid) {
  const t = new THREE.DataTexture(grid.data, grid.nx, grid.nz, THREE.RedFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
  return t;
}
// The things drawn for items: every object that says which layer it belongs to, and what hangs under it.
function itemRoots(scene) {
  const out = [];
  const walk = (o) => {
    if (o.userData.helper || !o.visible) return;
    if (o.userData.layer === 'build' || o.userData.layer === 'ground' || o.userData.ground) return void out.push(o);
    for (const c of o.children) walk(c);
  };
  for (const c of scene.children) walk(c);
  return out;
}
const meshesOf = (root) => { const out = []; root.traverse((o) => { if (o.isMesh && o.visible && !o.userData.finishOnly) out.push(o); }); return out; };

// World-space triangles of everything that can give cover.
function cover(roots) {
  const out = [], v = new THREE.Vector3(), m = new THREE.Matrix4(), one = new THREE.Matrix4();
  for (const root of roots) {
    if (root.userData.ground) continue;   // the ground itself: the depth test already stops drops there
    for (const mesh of meshesOf(root)) {
      const pos = mesh.geometry?.attributes?.position, index = mesh.geometry?.index?.array;
      if (!pos) continue;
      const corners = index ? index.length : pos.count;
      for (let n = 0; n < (mesh.isInstancedMesh ? mesh.count : 1); n++) {
        if (out.length / 9 + corners / 3 > MAX_TRIANGLES) return out;
        m.copy(mesh.matrixWorld);
        if (mesh.isInstancedMesh) { mesh.getMatrixAt(n, one); m.multiply(one); }
        for (let i = 0; i < corners; i++) { v.fromBufferAttribute(pos, index ? index[i] : i).applyMatrix4(m); out.push(v.x, v.y, v.z); }
      }
    }
  }
  return out;
}

export function mountWeatherView({ app, scene, invalidate, say, host = document.getElementById('viewport'), controls = true }) {
  const uniforms = { uTime: { value: 0 }, uWind: { value: 0 }, uSnowing: { value: 0 }, uBright: { value: 1 }, uLinear: { value: 0 }, uBox: { value: new THREE.Vector3(...BOX) },
    uRoof: { value: roofTexture({ data: new Float32Array(1).fill(NO_ROOF), nx: 1, nz: 1 }) }, uRoofBox: { value: new THREE.Vector4(0, 0, 0, 0) } };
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
      wetSnowShader(shader, ground);   // added after all the colouring (a film-look surface works out its own colour around color_fragment)
    };
    material.customProgramCacheKey = () => `weather-ground|${ownKey}`;
    material.needsUpdate = true;
  };

  // ---- where the sky is covered: worked out again only when something drawn has changed (a model may arrive late) ----
  let dirty = true, looked = 0, built = '';
  const sheltering = (recording) => {
    const now = performance.now();
    if (!dirty && !recording && now - looked < 500) return;
    dirty = false; looked = now;
    scene.updateMatrixWorld();
    const roots = itemRoots(scene), rects = roomRects(app.nlStore().getWorld());
    let sum = '';
    for (const root of roots) if (!root.userData.ground) for (const mesh of meshesOf(root)) { const e = mesh.matrixWorld.elements; sum += `${mesh.geometry.id},${mesh.count ?? 1},${e[0]},${e[2]},${e[5]},${e[12]},${e[13]},${e[14]};`; }
    sum += JSON.stringify(rects);
    if (sum === built) return;
    built = sum;
    const grid = roofGrid(cover(roots), rects);
    uniforms.uRoof.value.dispose(); uniforms.uRoof.value = roofTexture(grid);
    uniforms.uRoofBox.value.set(grid.x0, grid.z0, 1 / (grid.nx * grid.cell), 1 / (grid.nz * grid.cell));
    if (host) host.dataset.roofCells = String(grid.data.reduce((n, y) => n + (y > NO_ROOF ? 1 : 0), 0));
    invalidate();
  };

  // ---- which meshes are ground: the height grid, the Ground layer, roads and other flat ground of the Build layer ----
  const tintGround = () => {
    const special = new Set((app.nlStore().getWorld().layers.build.items ?? []).filter((i) => GROUND_KINDS.has(i.kind)).map((i) => i.id));
    const size = new THREE.Box3(), yes = [], no = new Set();
    for (const root of itemRoots(scene)) {
      for (const mesh of meshesOf(root)) {
        let ground = root.userData.ground || root.userData.layer === 'ground' || special.has(root.userData.id);
        if (!ground && root.userData.layer === 'build' && !mesh.isInstancedMesh && mesh.geometry) {
          if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
          size.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
          ground = size.max.y - size.min.y <= FLAT && size.max.y <= LOW && size.max.x - size.min.x >= 1 && size.max.z - size.min.z >= 1;
        }
        for (const material of [mesh.material].flat()) if (ground) yes.push(material); else no.add(material);
      }
    }
    // a material that something else wears too (a wall, say) is left alone, or that would turn white as well
    for (const material of yes) if (!no.has(material)) tint(material);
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
    if (on) sheltering(camera.userData.weatherTime !== undefined);
    if (ground.uWet.value || ground.uSnow.value) tintGround();
  };

  // ---- hand controls, inside the Sky box ----
  const amount = el('input', { id: 'sky-amount', type: 'range', min: 0, max: 1, step: 0.05, value: 1 });
  amount.dataset.tip = 'Slide for lighter or heavier rain, snow or fog.';
  const wind = el('input', { id: 'sky-wind', type: 'range', min: -1, max: 1, step: 0.1, value: 0 });
  wind.dataset.tip = 'Slide to blow the weather west or east.';
  const info = el('p', { id: 'weather-info', className: 'note' });
  const field = (text, input) => el('label', {}, text, input);
  if (controls) document.getElementById('sky-info')?.parentElement.append(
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
    dirty = true;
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
    offTip(amount, sky.weather === 'clear', 'Choose rain, snow or fog first.');
    offTip(wind, !falls, 'Choose rain or snow first.');
    info.dataset.count = String(count);
    info.textContent = count ? `${count} ${falls === 'rain' ? 'rain drops' : 'snow flakes'} in the air. They are in the recorded clip, not in the depth clip. They stop at roofs and awnings, and none falls indoors.`
      : sky.weather === 'fog' && amountOf(sky) > 0 ? `You can see roughly ${seeingDistance(sky.fogDensity)} m.` : '';
    invalidate();
  }
  app.subscribe(refresh);
  refresh();

  // True while the live view should keep redrawing.
  return { animating: () => particles.userData.count > 0 && !still() };
}
