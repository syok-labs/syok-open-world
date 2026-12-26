// Terrain and Sky panels. Browser layer only: three.js and the DOM. The logic is in ./src/editor/panels.mjs.
// editor.js calls mountPanels() once the 3D view exists. Everything is drawn into <div id="panels">.
import * as THREE from 'three';
import { TOOLS, MATERIALS, WEATHER, TERRAIN_SIZES, TERRAIN_CELL, RADIUS_RANGE, STRENGTH_RANGE, createStroke, hourLabel, terrainSummary } from './src/editor/panels.mjs';
import { finishOf } from './src/finish.mjs';
import { createWorldDraw } from './src/worlddraw.mjs';
import { groundOps, groundOf, originOf, heightPng, heightRaw, heightInfoText, heightFileName, rockStayed, ROCK_STAYED } from './src/ground.mjs';
import { MATERIAL_NAMES, MATERIAL_LAYERS } from './src/materials.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const field = (label, input) => { const l = el('label', { textContent: label }); l.append(input); return l; };
const option = (value, text = value) => el('option', { value, textContent: text });
const BRUSH_NAMES = { raise: 'Raise', lower: 'Lower (dig)', smooth: 'Smooth', flatten: 'Flatten', paint: 'Paint' };
const PAINT_NAMES = { grass: 'Grass', dirt: 'Dirt', sand: 'Sand', rock: 'Rock', snow: 'Snow', path: 'Path' };

export function mountPanels({ app, scene, camera, controls, renderer, host, hemi, sun, say }) {
  const root = document.getElementById('panels');
  if (!root) return;

  // ---- Ground tool (the Terrain panel) ----
  const size = el('select', { tip: 'Choose how wide the new ground should be.', id: 'terrain-size' }, ...TERRAIN_SIZES.map((n) => option(String(n), `${(n - 1) * TERRAIN_CELL} m across`)));
  size.value = '33';
  const make = el('button', { tip: 'Lays down a flat piece of ground to shape.', id: 'terrain-make', type: 'button', textContent: 'Make flat ground' });
  const tool = el('select', { tip: 'Choose how dragging on the ground changes it.', id: 'terrain-tool' }, option('off', 'Off (drag turns the view)'), ...TOOLS.map((t) => option(t, BRUSH_NAMES[t])));
  const material = el('select', { tip: 'Choose what surface the brush paints.', id: 'terrain-material' }, ...MATERIALS.map((m) => option(m, PAINT_NAMES[m])));
  material.value = 'sand';   // grass on new grass would look like nothing happened
  const radius = el('input', { tip: 'Slide to make the brush wider or narrower.', id: 'terrain-radius', type: 'range', min: RADIUS_RANGE[0], max: RADIUS_RANGE[1], step: 0.5, value: 6 });
  const strength = el('input', { tip: 'Slide to make the brush gentler or stronger.', id: 'terrain-strength', type: 'range', min: STRENGTH_RANGE[0], max: STRENGTH_RANGE[1], step: 0.05, value: 0.6 });
  const tInfo = el('p', { id: 'terrain-info', className: 'note' });
  const mapPng = el('button', { tip: 'Saves the ground heights as a grey picture for game tools.', id: 'ground-map-png', type: 'button', textContent: 'Download height map' });
  const mapRaw = el('button', { tip: 'Saves the same heights in a finer form that Godot can read.', id: 'ground-map-r16', type: 'button', textContent: 'Download .r16 file' });
  const mapInfo = el('p', { id: 'ground-map-info', className: 'note' });
  const terrainBox = el('fieldset', { className: 'panel', id: 'ground-tool' }, el('legend', { textContent: 'Ground tool' }),
    el('p', { className: 'note', textContent: 'Pick a brush and drag on the ground, or type a sentence such as “make a hill behind the house”.' }),
    el('div', { className: 'bar' }, field('Brush', tool), field('Paint with', material), field('Brush size', radius), field('Strength', strength)),
    el('div', { className: 'bar' }, field('New ground', size), make), tInfo,
    el('div', { className: 'bar' }, mapPng, mapRaw), mapInfo);

  // ---- Sky panel ----
  const hour = el('input', { tip: 'Slide to set the time of day.', id: 'sky-hour', type: 'range', min: 0, max: 24, step: 0.25, value: 12 });
  const hourText = el('span', { id: 'sky-hour-text', className: 'note', textContent: '12:00' });
  const weather = el('select', { tip: 'Choose rain, snow, fog or clear sky.', id: 'sky-weather' }, ...WEATHER.map((w) => option(w)));
  const sInfo = el('p', { id: 'sky-info', className: 'note' });
  const skyBox = el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Sky' }),
    el('div', { className: 'bar' }, field('Hour', hour), hourText, field('Weather', weather)), sInfo);
  // ---- Material picker for the selected object (src/materials.mjs: colour + roughness + metalness presets, saved in the world, written to the GLB) ----
  const mat = el('select', { id: 'object-material', disabled: true, title: 'Click an object first', tip: 'Choose a surface colour for the object you click.' }, option('', 'Own colours'), ...MATERIAL_NAMES.map((n) => option(n)));
  const matBox = el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Material of the selected object' }), el('div', { className: 'bar' }, field('Material', mat)));
  // ---- the Look: how the world is drawn (./finish.js). Saved in the world; one press is one Undo step. ----
  const LOOKS = [
    ['film', 'Film', 'Warm light and soft shadows', 'Draws the world like a scene from a film.'],
    ['natural', 'Natural', 'True colours and soft shadows', 'Keeps colours as they are, with shadows and sky.'],
    ['plain', 'Plain', 'Flat colours, quickest', 'Draws flat shapes only, the quickest way.'],
  ];
  const lookButtons = LOOKS.map(([id, label, words, tip]) => {
    const b = el('button', { type: 'button', id: `look-${id}`, tip }, el('strong', { textContent: label }), el('br', {}), el('small', { textContent: words }));
    b.addEventListener('click', () => {
      const r = app.applyInternal([{ op: 'set_finish', style: id }]);
      say(r && !r.ok ? r : { ok: true, message: `Look: ${label.toLowerCase()}. Undo takes it back.` });
    });
    return b;
  });
  const lookNote = el('p', { id: 'look-note', className: 'note' });
  const lookBox = el('fieldset', { className: 'panel', id: 'look-box' }, el('legend', { textContent: 'Look' }),
    el('div', { className: 'bar', id: 'look-styles' }, ...lookButtons), lookNote);
  function refreshLook() {
    const { style } = finishOf(app.nlStore().getWorld());
    lookButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(LOOKS[i][0] === style)));
    lookNote.textContent = style !== 'plain' && scene.userData.finish?.now().level === 'plain'
      ? 'This computer is drawing the quick way, so shadows and sky are off. To force them, set Picture quality to High in Settings.'
      : style === 'plain' ? '' : 'Sun rays show when you face a low sun; say “no sun rays” to turn them off. Recorded shots can also get soft corner shadows and lens blur.';
  }
  // the Look check has its own box (./lookcheck-panel.js). This button sits under the Look box, not in it: the box holds only the three choices.
  const checkLookButton = el('button', { type: 'button', id: 'look-check-open', textContent: 'Check the look', tip: 'Lists what looks fake in this world.' });
  checkLookButton.addEventListener('click', () => document.dispatchEvent(new CustomEvent('syok:look-check')));
  app.subscribe(refreshLook);
  document.addEventListener('syok:picture-quality', () => setTimeout(refreshLook)); // after the view has been drawn again
  refreshLook();
  root.append(lookBox, el('div', { className: 'bar' }, checkLookButton), terrainBox, skyBox, matBox);
  mat.addEventListener('change', () => say(app.setMaterialSelected(mat.value === '' ? null : mat.value)));
  function refreshMaterial() {
    const sel = app.selectedItem();
    const ok = !!sel && MATERIAL_LAYERS.includes(sel.layer);
    mat.disabled = !ok; mat.title = ok ? '' : 'Click a ground or build object first';
    mat.dataset.tip = ok ? 'Choose a surface colour for this object.' : 'Click a ground or build object first.';
    mat.value = ok && sel.material ? sel.material : '';
  }
  app.subscribe(refreshMaterial);

  // ---- drawing the terrain ----
  const draw = createWorldDraw(THREE); // the same drawing code View Maker uses
  let terrainObj = null, extrasObj = null;
  const groundMaterials = (into = new Set()) => {
    for (const m of [].concat(terrainObj?.material ?? [])) into.add(m);
    extrasObj?.traverse((o) => { for (const m of [].concat(o.material ?? [])) into.add(m); });
    return into;
  };
  function drawTerrain(sceneDesc) {
    // The old ground's materials are let go only after the new ground has been drawn once (editor.js, afterDraw): letting them go first threw away
    // the shader programs the new ground shares with them, and they were built again after every change to the world.
    const old = groundMaterials();
    if (terrainObj) { scene.remove(terrainObj); terrainObj.geometry.dispose(); terrainObj = null; }
    if (extrasObj) { scene.remove(extrasObj); extrasObj = null; }
    const m = sceneDesc.meshes.find((x) => x.type === 'terrain'), finish = scene.userData.finish?.now(); // the Look (editor.js)
    const extras = draw.terrainExtras(m, { finish }); // also lets go of what it made before when there is no ground now
    scene.userData.finish?.changed();
    if (m) {
      terrainObj = draw.terrainObject(m, { finish });
      scene.add(terrainObj);
      if (extras) { extrasObj = extras; scene.add(extrasObj); }
    }
    if (!old.size) return;
    const letGo = () => { const now = groundMaterials(); for (const x of old) if (!now.has(x)) x.dispose(); };
    if (m && scene.userData.finish?.afterDraw) scene.userData.finish.afterDraw(letGo); else letGo();
  }
  scene.userData.redrawTerrain = () => drawTerrain(app.getScene());

  // ---- drawing the sky ----
  const d = (v) => Math.round(v * 100) / 100;
  function drawSky(s) {
    draw.applySky(s, { scene, sun, hemi, centre: controls.target });
    hour.value = String(s.hour); weather.value = s.weather;
    hourText.textContent = hourLabel(s.hour);
    sInfo.dataset.background = s.backgroundHex; sInfo.dataset.weather = s.weather;
    sInfo.textContent = `${s.weather}, sun ${d(s.elevationDeg)} degrees ${s.elevationDeg > 0 ? 'above' : 'below'} the horizon, fog density ${s.fogDensity}, sky ${s.backgroundHex}`;
  }

  let hadTerrain = false;
  function refresh() {
    const sceneDesc = app.getScene();
    drawTerrain(sceneDesc); drawSky(sceneDesc.sky);
    const info = app.terrainInfo();
    tInfo.textContent = terrainSummary(info);
    if (info) { tInfo.dataset.max = String(info.max); tInfo.dataset.min = String(info.min); } else { delete tInfo.dataset.max; delete tInfo.dataset.min; }
    const proxy = !!app.capturedProxy();   // a captured collision proxy is not hand-painted (its grid sits at an offset, and brush strokes would no longer match the splat)
    tool.disabled = proxy;   // with no ground yet, the first brush stroke makes one
    const ground = groundOf(app.nlStore().getWorld());
    mapPng.disabled = mapRaw.disabled = !ground;
    mapPng.dataset.tip = ground ? 'Saves the ground heights as a grey picture for game tools.' : 'Shape some ground first, then there is a map to save.';
    mapRaw.dataset.tip = ground ? 'Saves the same heights in a finer form that Godot can read.' : 'Shape some ground first, then there is a file to save.';
    mapInfo.textContent = ground ? heightInfoText(ground) : '';
    if (info && !hadTerrain && !proxy && !stroke) { // first terrain: look at it (not for a captured proxy: the Captured panel's view stays where it is)
      const e = info.extent;
      const x = terrainObj.position.x + e / 2, z = terrainObj.position.z + e / 2;   // ground can be moved (Start from a picture centres it)
      controls.target.set(x, 0, z); camera.position.set(x, e * 0.6, z + e * 0.75); controls.update();
    }
    hadTerrain = !!info;
  }
  app.subscribe(refresh);

  // ---- terrain actions ----
  // a new flat ground, centred on the middle of the world where the things are
  make.addEventListener('click', () => {
    const n = Number(size.value), at = -((n - 1) * TERRAIN_CELL) / 2;
    try { app.nlStore().apply([{ op: 'terrain_create', size: n, cell: TERRAIN_CELL, amplitude: 0 }, { op: 'move_item', layer: 'ground', id: 'terrain', position: [at, 0, at] }]); }
    catch (e) { return say({ ok: false, message: e.message }); }
    say({ ok: true, message: `Made flat ground, ${(n - 1) * TERRAIN_CELL} metres across. Pick a brush and drag on it. Undo takes it back.` });
  });

  // ---- height map files (src/ground.mjs): made in this browser, nothing is sent ----
  const saveFile = (bytes, type, name) => {
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  app.downloadHeightMap = (kind = 'png') => {
    const world = app.nlStore().getWorld(), ground = groundOf(world);
    if (!ground) return { ok: false, message: 'There is no shaped ground yet, so there is no height map to save.' };
    saveFile(kind === 'png' ? heightPng(ground) : heightRaw(ground), kind === 'png' ? 'image/png' : 'application/octet-stream', heightFileName(world, ground, kind));
    return { ok: true, message: `Saved the height map with the Ground tool. ${heightInfoText(ground)}` };
  };
  mapPng.addEventListener('click', () => say(app.downloadHeightMap('png')));
  mapRaw.addEventListener('click', () => say(app.downloadHeightMap('r16')));
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function groundPoint(e) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (!terrainObj) return null;
    const hit = ray.intersectObject(terrainObj, false)[0];
    return hit ? [hit.point.x - terrainObj.position.x, hit.point.z - terrainObj.position.z] : null;
  }
  // No ground yet: where the press meets flat height 0, and the ground that would be made around there.
  const flat = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), spot = new THREE.Vector3();
  function newGround(e) {
    groundPoint(e);
    if (!ray.ray.intersectPlane(flat, spot) || Math.hypot(spot.x, spot.z) > 400) return null;
    const made = groundOps(app.nlStore().getWorld(), [[spot.x, spot.z]]), [ox, , oz] = originOf(made.terrain);
    return { point: [spot.x - ox, spot.z - oz], make: () => app.nlStore().apply(made.ops) };
  }
  let stroke = null, strokeFrom = null;
  // Capture on the viewport box so the brush sees the press before OrbitControls and click-to-select do.
  host.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || tool.value === 'off' || stroke) return;
    const made = app.terrain() ? null : newGround(e);
    const p = made ? made.point : groundPoint(e); if (!p) return;
    strokeFrom = groundOf(app.nlStore().getWorld());
    e.stopPropagation(); e.preventDefault();
    stroke = createStroke(app, { tool: tool.value, radius: Number(radius.value), strength: Number(strength.value), material: material.value, make: made?.make });
    const r = stroke.start(...p);
    if (!r.ok) { say(r); stroke = null; }
  }, true);
  window.addEventListener('pointermove', (e) => { if (!stroke) return; const p = groundPoint(e); if (p) stroke.move(...p); });
  const finish = () => { if (!stroke) return; stroke.end(); stroke = null; const world = app.nlStore().getWorld(), stayed = rockStayed(world, strokeFrom, groundOf(world));
    say({ ok: true, message: `Brush stroke done with the Ground tool. Undo takes the whole stroke back.${stayed ? ` ${ROCK_STAYED}` : ''}` }); };
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);

  // ---- sky actions: a slider drag is one undo step ----
  let dragging = false;
  hour.addEventListener('input', () => { if (!dragging) { dragging = true; app.beginGroup(); } app.setSky({ hour: Number(hour.value) }); });
  hour.addEventListener('change', () => { if (dragging) { app.endGroup(); dragging = false; } });
  weather.addEventListener('change', () => say(app.setSky({ weather: weather.value })));

  refresh();
}
