// A sky photo from Poly Haven in the Scene Builder: the backdrop, the light and the reflections, and (when asked) the photo's own ground to stand
// things on. The world holds only its name (world.sky.picture); the file comes from ./assets-service.js, which keeps it in this browser.
// The backdrop is one mesh that stays in the scene, so it is in the plain view, every level of the Look and the recording alike. Its program
// never changes. ./finish-scene.js takes the sky light from scene.userData.skyPhoto. Until the file has arrived the drawn sky stays.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GroundedSkybox } from 'three/addons/objects/GroundedSkybox.js';
import { halfTable, readSky, lightCopy, turned, LIGHT_WIDTH, LIGHT_HEIGHT } from './src/skyphoto.mjs';
import { QUALITY_KEY } from './src/finish.mjs';
import { assetsService } from './assets-service.js';
import { registerAssetAction } from './assets-actions.js';

const EYE = 1.7;              // how far above its ground the photo was taken, in metres
const BIG = 10 * 1024 * 1024; // a larger download is announced first
const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

const VERTEX = `uniform float uDome; varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = uDome > 0.5 ? projectionMatrix * modelViewMatrix * vec4(position, 1.0) : projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position.z = 0.0;   // behind everything by drawing order, never cut off by the camera's near or far distance
}`;
// In the Look the light leaves as it is (the last pass makes screen colours); straight to the screen it is brought into range here.
const FRAGMENT = `uniform sampler2D uMap; uniform vec2 uTurn; uniform float uScreen; varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  vec2 xz = vec2(d.x * uTurn.x - d.z * uTurn.y, d.x * uTurn.y + d.z * uTurn.x);
  vec3 c = texture2D(uMap, vec2(atan(xz.y, xz.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5)).rgb;
  if (uScreen > 0.5) c = clamp(c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

// The downloaded file as what drawing needs. Throws when it is not a picture that can be read.
function decode(bytes) {
  const got = new HDRLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const { width, height, data } = got, table = halfTable(), at = (i) => table[data[i]];
  const read = readSky(width, height, at);
  const texture = (pixels, w, h, type) => {
    const t = new THREE.DataTexture(pixels, w, h, THREE.RGBAFormat, type);
    Object.assign(t, { colorSpace: THREE.LinearSRGBColorSpace, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false, flipY: true, mapping: THREE.EquirectangularReflectionMapping });
    t.needsUpdate = true;
    return t;
  };
  return { read, map: texture(data, width, height, got.type), light: texture(lightCopy(width, height, at, read.cap), LIGHT_WIDTH, LIGHT_HEIGHT, THREE.FloatType) };
}

export function mountSkyPhoto({ app, scene, draw, sun, hemi, controls, invalidate, say }) {
  const uniforms = { uMap: { value: null }, uTurn: { value: new THREE.Vector2(1, 0) }, uScreen: { value: 1 }, uDome: { value: 0 } };
  const sphere = new THREE.SphereGeometry(100, 48, 32);
  const back = new THREE.Mesh(sphere, new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, depthTest: false, depthWrite: false, fog: false }));
  Object.assign(back, { name: 'sky-photo', renderOrder: -999, frustumCulled: false, visible: false });
  // catches the shadows of the things on the photo's own ground, and shows nothing else
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.5, fog: false }));
  Object.assign(catcher, { name: 'sky-photo-shadows', receiveShadow: true, visible: false });
  for (const m of [back, catcher]) { m.raycast = () => {}; m.userData.finishOnly = true; scene.add(m); }

  let held = null;      // the decoded photo: { key, read, map, light }
  let wanted = '', failed = '', dome = null, domeRadius = 0, hid = new Set(), sunShown = null;
  const keyOf = (p) => (p ? `${p.id} ${p.size}` : '');
  const pictureNow = () => app.nlStore().getWorld().sky?.picture ?? null;
  const hold = (next) => { if (held && held !== next) { held.map.dispose(); held.light.dispose(); } held = next; };

  // ---- the hand controls, inside the Sky box ----
  const info = el('p', { id: 'sky-photo-info', className: 'note' });
  const stand = el('button', { id: 'sky-photo-stand', type: 'button' });
  const turn = el('input', { id: 'sky-photo-turn', type: 'range', min: -180, max: 180, step: 5, value: 0 });
  const remove = el('button', { id: 'sky-photo-remove', type: 'button', textContent: 'Remove sky photo' });
  const box = el('div', { id: 'sky-photo-box' }, info, el('div', { className: 'bar' }, stand, el('label', {}, 'Turn the photo', turn), remove));
  document.getElementById('sky-info')?.parentElement.append(box);
  const hour = document.getElementById('sky-hour'), hourTip = hour?.dataset.tip;

  const change = (patch) => {
    const p = pictureNow();
    if (!p && patch !== null) return { ok: false, message: 'There is no sky photo yet.' };
    const picture = patch === null ? null : { ...p, ...patch };
    if (picture && !picture.ground) delete picture.ground;
    if (picture && !picture.turn) delete picture.turn;
    return app.setSky({ picture });
  };
  stand.addEventListener('click', () => {
    const on = !pictureNow()?.ground, r = change({ ground: on });
    say(!r.ok ? r : { ok: true, message: on ? 'Things now stand on the ground in the photo, and the drawn ground is hidden. Look from near the ground for the best picture.' : 'The drawn ground is back.' });
  });
  let dragging = false;
  turn.addEventListener('input', () => { if (!dragging) { dragging = true; app.beginGroup(); } const r = change({ turn: Number(turn.value) }); if (!r.ok) say(r); });
  turn.addEventListener('change', () => { if (dragging) { app.endGroup(); dragging = false; } });
  remove.addEventListener('click', () => { const r = change(null); say(r.ok ? { ok: true, message: 'Sky photo removed. The drawn sky is back.' } : r); });

  function controlsFor(p, shown) {
    stand.disabled = turn.disabled = remove.disabled = !p;
    stand.textContent = p?.ground ? 'Show the drawn ground again' : 'Stand things in the photo';
    stand.dataset.tip = !p ? 'Pick a sky photo first, under Free assets.' : p.ground ? 'Brings back the ground of your world under your things.' : 'Hides the drawn ground, so your things stand in the photo.';
    turn.dataset.tip = p ? 'Slide to turn the photo and its sun around you.' : 'Pick a sky photo first, under Free assets.';
    remove.dataset.tip = p ? 'Takes the photo away and brings back the drawn sky.' : 'There is no sky photo to take away yet.';
    turn.value = String(p?.turn ?? 0);
    info.textContent = !p ? 'No sky photo yet.' : shown ? `Sky photo “${p.id.replace(/_/g, ' ')}” from Poly Haven. It decides the sun, so the hour does nothing until you remove it.`
      : failed === keyOf(p) ? 'The sky photo could not be fetched, so the drawn sky is shown.' : 'Fetching the sky photo…';
    if (hour) { hour.disabled = !!shown; hour.dataset.tip = shown ? 'Off while a sky photo is set: the photo decides the sun.' : hourTip; }
    const text = document.getElementById('sky-hour-text');
    if (text && shown) text.textContent = 'set by the sky photo';
  }

  // Puts the photo's light in place of the drawn sky's, over what the Sky panel has just set.
  function refresh() {
    const p = pictureNow(), view = app.getScene().sky, shown = p && held?.key === keyOf(p) ? held : null, host = document.getElementById('viewport');
    wanted = keyOf(p);
    if (p && !shown && failed !== wanted) load(p);
    if (!p) failed = '';
    controlsFor(p, shown);
    back.visible = !!shown;
    catcher.visible = !!(shown && p.ground);
    if (!shown) {
      scene.userData.skyPhoto = null; sunShown = null;
      for (const k of ['skyPhoto', 'skySun', 'skyGround']) delete host?.dataset[k];
      draw.applySky(view, { scene, sun, hemi, centre: controls.target });
      invalidate();
      return;
    }
    const { read } = shown, angle = p.turn ?? 0, direction = turned(read.direction, angle), clear = view.weather === 'clear';
    const soft = (c) => c.map((v) => Math.min(1, v));
    const horizon = new THREE.Color().setRGB(...soft(read.sky));
    const skyNow = {
      ...view, photo: true, direction, elevationDeg: read.elevationDeg, sunColor: read.sunColour.map((v) => v ** (1 / 2.2)),
      sunIntensity: (read.sunStrength / 3) * (view.lightMultiplier ?? 1), ambient: soft(read.sky.map((v) => v * 0.8)),
      background: horizon.toArray().map((v) => v ** (1 / 2.2)), backgroundHex: `#${horizon.getHexString()}`, fogDensity: clear ? 0 : view.fogDensity,
    };
    draw.applySky(skyNow, { scene, sun, hemi, centre: controls.target });
    hemi.color.setRGB(...soft(read.sky)); hemi.groundColor.setRGB(...soft(read.land));
    const a = (angle * Math.PI) / 180;
    uniforms.uMap.value = shown.map; uniforms.uTurn.value.set(Math.cos(a), Math.sin(a));
    catcher.material.opacity = Math.min(0.7, Math.max(0.2, read.sunStrength / (read.sunStrength + 2)));
    scene.userData.skyPhoto = {
      light: shown.light, turn: a, ground: !!p.ground, clear, horizon: soft(read.sky),
      exposure: Math.min(1.6, Math.max(0.7, Math.sqrt(0.5 / Math.max(read.mean, 0.01)))),
    };
    sunShown = direction;
    if (host) Object.assign(host.dataset, { skyPhoto: p.id, skySun: direction.map((v) => v.toFixed(4)).join(','), skyGround: p.ground ? 'photo' : 'drawn' });
    invalidate();
  }

  async function load(p) {
    const key = keyOf(p);
    if (load.busy === key) return;
    load.busy = key;
    const got = await assetsService().sky(p.id, p.size, { onStart: (bytes) => { if (bytes > BIG) say({ ok: true, message: `Downloading the sky photo (${Math.round(bytes / 1048576)} MB).` }); } });
    let photo = null;
    if (got.ok) { try { photo = { key, ...decode(got.bytes) }; } catch (e) { photo = null; } }
    if (load.busy === key) load.busy = '';
    if (wanted !== key) { photo?.map.dispose(); photo?.light.dispose(); return; }
    if (photo) hold(photo);
    else { failed = key; say({ ok: false, message: 'The sky photo could not be fetched, so the drawn sky is shown.' }); }
    refresh();
  }

  // Before every drawing (the view's, the recording's and the depth pass's): where the backdrop sits and which ground is shown.
  const before = scene.onBeforeRender;
  scene.onBeforeRender = (...args) => {
    before.apply(scene, args);
    const [renderer, , camera] = args, photo = scene.userData.skyPhoto, plain = !scene.overrideMaterial;
    back.visible = !!photo && plain;
    catcher.visible = !!photo?.ground && plain;
    const hide = !!photo?.ground;
    for (const o of hid) o.visible = true;
    hid = new Set(hide ? scene.children.filter((o) => o.userData.ground || o.children.some((c) => c.userData.ground)) : []);
    for (const o of hid) o.visible = false;
    if (!photo) return;
    uniforms.uScreen.value = renderer.getRenderTarget() ? 0 : 1;
    uniforms.uDome.value = hide ? 1 : 0;
    if (!hide) { back.geometry = sphere; back.position.set(0, 0, 0); }
    else {
      // the camera must stay well inside the dome the photo is laid on
      const radius = 2 ** Math.ceil(Math.log2(Math.max(120, camera.position.length() * 1.6)));
      if (radius !== domeRadius) {
        const made = new GroundedSkybox(null, EYE, radius, 64);
        dome?.dispose(); dome = made.geometry; made.material.dispose(); domeRadius = radius;
      }
      back.geometry = dome; back.position.set(0, EYE, 0);
    }
    back.updateMatrixWorld();
  };

  // A recording waits for a photo that is still on its way.
  const ready = scene.userData.beforeRecord;
  scene.userData.beforeRecord = async () => {
    await ready?.();
    for (let i = 0; i < 600 && load.busy; i++) await new Promise((r) => setTimeout(r, 100));
  };

  // "Free assets": a person or the AI picked a sky photo. One undo step.
  registerAssetAction('sky', async (entry, { say: tell = () => {} } = {}) => {
    let high = false;
    try { high = window.localStorage.getItem(QUALITY_KEY) === 'high'; } catch (e) { /* no storage: the usual size */ }
    const got = await assetsService().sky(entry.id, high ? '4k' : '2k', { onStart: (bytes) => { if (bytes > BIG) tell(`Downloading ${entry.name} (${Math.round(bytes / 1048576)} MB)…`); } });
    if (!got.ok) return { ok: false, message: got.message };
    let photo;
    try { photo = { key: `${entry.id} ${got.size}`, ...decode(got.bytes) }; }
    catch (e) { return { ok: false, message: 'That sky photo could not be read, so the sky was not changed.' }; }
    hold(photo); failed = '';
    const ground = pictureNow()?.ground;
    const r = app.setSky({ picture: { from: 'polyhaven', id: entry.id, size: got.size, ...(ground ? { ground } : {}) } });
    if (!r.ok) return r;
    return { ok: true, message: `${entry.name} is now your sky and your light. Under Sky you can stand things in the photo. Undo takes it back.` };
  });

  app.subscribe(refresh);
  refresh();
  return { sun: () => sunShown };
}
