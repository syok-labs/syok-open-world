// Terrain and Sky panels. Browser layer only: three.js and the DOM. The logic is in ./src/editor/panels.mjs.
// editor.js calls mountPanels() once the 3D view exists. Everything is drawn into <div id="panels">.
import * as THREE from 'three';
import { TOOLS, MATERIALS, WEATHER, TERRAIN_SIZES, TERRAIN_CELL, RADIUS_RANGE, STRENGTH_RANGE, createStroke, hourLabel, terrainSummary } from './src/editor/panels.mjs';
import { terrainMesh, MATERIAL_COLOURS } from './src/terrain.mjs';
import { MATERIAL_NAMES, MATERIAL_LAYERS } from './src/materials.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const field = (label, input) => { const l = el('label', { textContent: label }); l.append(input); return l; };
const option = (value, text = value) => el('option', { value, textContent: text });

export function mountPanels({ app, scene, camera, controls, renderer, host, hemi, sun, say }) {
  const root = document.getElementById('panels');
  if (!root) return;

  // ---- Terrain panel ----
  const size = el('select', { tip: 'Choose how wide the new ground should be.', id: 'terrain-size' }, ...TERRAIN_SIZES.map((n) => option(String(n), `${n} x ${n} points (${(n - 1) * TERRAIN_CELL} m)`)));
  size.value = '33';
  const make = el('button', { tip: 'Lays down a flat piece of ground to shape.', id: 'terrain-make', type: 'button', textContent: 'Make flat terrain' });
  const tool = el('select', { tip: 'Choose how dragging on the ground changes it.', id: 'terrain-tool' }, option('off', 'Off (drag orbits the view)'), ...TOOLS.map((t) => option(t)));
  const material = el('select', { tip: 'Choose what surface the brush paints.', id: 'terrain-material' }, ...MATERIALS.map((m) => option(m)));
  const radius = el('input', { tip: 'Slide to make the brush wider or narrower.', id: 'terrain-radius', type: 'range', min: RADIUS_RANGE[0], max: RADIUS_RANGE[1], step: 0.5, value: 6 });
  const strength = el('input', { tip: 'Slide to make the brush gentler or stronger.', id: 'terrain-strength', type: 'range', min: STRENGTH_RANGE[0], max: STRENGTH_RANGE[1], step: 0.05, value: 0.6 });
  const tInfo = el('p', { id: 'terrain-info', className: 'note' });
  const terrainBox = el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Terrain' }),
    el('div', { className: 'bar' }, field('Size', size), make),
    el('div', { className: 'bar' }, field('Brush', tool), field('Paint material', material), field('Radius', radius), field('Strength', strength)), tInfo);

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
  root.append(terrainBox, skyBox, matBox);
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
  let terrainObj = null;
  const colours = MATERIAL_COLOURS.map((h) => new THREE.Color(h));
  function drawTerrain(sceneDesc) {
    if (terrainObj) { scene.remove(terrainObj); terrainObj.geometry.dispose(); terrainObj.material.dispose(); terrainObj = null; }
    const m = sceneDesc.meshes.find((x) => x.type === 'terrain');
    if (!m) return;
    const mesh = terrainMesh({ kind: 'heightgrid', ...m.terrain });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.normals, 3));
    const col = new Float32Array(m.terrain.materials.length * 3);
    m.terrain.materials.forEach((mi, k) => { col[k * 3] = colours[mi].r; col[k * 3 + 1] = colours[mi].g; col[k * 3 + 2] = colours[mi].b; });
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(mesh.indices);
    g.computeBoundingSphere();
    // polygonOffset pushes the terrain back a little so flat roads and ponds of a template draw over flat ground.
    terrainObj = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, wireframe: m.label === 'captured' })); // a captured collision proxy is drawn as a wire so the splat stays visible
    terrainObj.userData.ground = true;   // weather-view.js darkens or whitens it in rain and snow
    terrainObj.position.set(...m.position);
    scene.add(terrainObj);
  }

  // ---- drawing the sky ----
  const d = (v) => Math.round(v * 100) / 100;
  function drawSky(s) {
    scene.background = new THREE.Color(s.backgroundHex);
    scene.fog = new THREE.FogExp2(new THREE.Color(s.backgroundHex), s.fogDensity);
    sun.color.setRGB(...s.sunColor);
    sun.intensity = 3 * s.sunIntensity;
    const c = controls.target;
    sun.position.set(c.x + s.direction[0] * 80, c.y + s.direction[1] * 80, c.z + s.direction[2] * 80);
    sun.target.position.copy(c); sun.target.updateMatrixWorld();
    hemi.color.setRGB(...s.ambient.map((v) => Math.min(1, v * 1.6)));
    hemi.groundColor.setRGB(...s.ambient.map((v) => v * 0.6));
    hemi.intensity = 2.2;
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
    tool.disabled = !info || proxy;
    if (info && !hadTerrain && !proxy) { // first terrain: look at it (not for a captured proxy: the Captured panel's view stays where it is)
      const e = info.extent;
      const x = terrainObj.position.x + e / 2, z = terrainObj.position.z + e / 2;   // ground can be moved (Start from a picture centres it)
      controls.target.set(x, 0, z); camera.position.set(x, e * 0.6, z + e * 0.75); controls.update();
    }
    hadTerrain = !!info;
  }
  app.subscribe(refresh);

  // ---- terrain actions ----
  make.addEventListener('click', () => say(app.createTerrain({ size: Number(size.value), cell: TERRAIN_CELL })));
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function groundPoint(e) {
    if (!terrainObj) return null;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(terrainObj, false)[0];
    return hit ? [hit.point.x - terrainObj.position.x, hit.point.z - terrainObj.position.z] : null;
  }
  let stroke = null;
  // Capture on the viewport box so the brush sees the press before OrbitControls and click-to-select do.
  host.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || tool.value === 'off' || stroke) return;
    const p = groundPoint(e); if (!p) return;
    e.stopPropagation(); e.preventDefault();
    stroke = createStroke(app, { tool: tool.value, radius: Number(radius.value), strength: Number(strength.value), material: material.value });
    const r = stroke.start(...p);
    if (!r.ok) { say(r); stroke = null; }
  }, true);
  window.addEventListener('pointermove', (e) => { if (!stroke) return; const p = groundPoint(e); if (p) stroke.move(...p); });
  const finish = () => { if (!stroke) return; const n = stroke.end(); stroke = null; say({ ok: true, message: `Brush stroke done (${n} dabs). Undo takes the whole stroke back.` }); };
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);

  // ---- sky actions: a slider drag is one undo step ----
  let dragging = false;
  hour.addEventListener('input', () => { if (!dragging) { dragging = true; app.beginGroup(); } app.setSky({ hour: Number(hour.value) }); });
  hour.addEventListener('change', () => { if (dragging) { app.endGroup(); dragging = false; } });
  weather.addEventListener('change', () => say(app.setSky({ weather: weather.value })));

  refresh();
}
