// View tools of the Scene Builder (browser layer): the view menu (viewport settings, navigation, gizmo, show original, hide light icons), the Outline
// and Inspector panels, and the Film timeline entry of the Export menu. No network, no timers, no storage. Pure rules in ./src/editor/viewtools.mjs.
import * as THREE from 'three';
import { outlineItems, itemName, kindName, typedNumber, shortNumber, flyStep, lookStep, FLY_KEYS } from './src/editor/viewtools.mjs';
import { isTypingTarget } from './src/editor/keys.mjs';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

export function mountViewTools({ app, say }) {
  const root = document.documentElement;
  const outline = $('outline'), inspector = $('inspector'), list = $('outline-list');
  if (!outline || !inspector) return null;
  const toggles = { gizmo: false, original: false, icons: false };
  let view = null; // the three.js side, once there is one

  // ---- Outline ----
  function drawOutline() {
    if (outline.hidden) return;
    const { rows, more } = outlineItems(app.nlStore().getWorld());
    const sel = app.selectedItem();
    list.replaceChildren(...rows.map((r) => {
      const holder = el('span'); holder.dataset.icon = r.icon;
      const b = el('button', { type: 'button', className: 'mi' }, holder, el('span', { textContent: r.name }));
      b.dataset.layer = r.layer; b.dataset.id = r.id;
      if (sel && sel.layer === r.layer && sel.id === r.id) b.setAttribute('aria-current', 'true');
      return el('li', {}, b);
    }));
    document.dispatchEvent(new CustomEvent('syok:icons', { detail: list }));
    $('outline-note').textContent = rows.length === 0 ? 'The world is empty.' : more ? `${more} more items are not listed.` : '';
  }
  list.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-id]');
    if (!b) return;
    app.select(b.dataset.layer, b.dataset.id);
    list.querySelector('[aria-current="true"]')?.focus();
  });

  // ---- Inspector ----
  const fields = ['pos-x', 'pos-y', 'pos-z'].map($);
  const worldItem = (sel) => app.nlStore().getWorld().layers[sel.layer].items.find((i) => i.id === sel.id);
  function drawInspector() {
    if (inspector.hidden) return;
    const sel = app.selectedItem();
    const it = sel ? worldItem(sel) : null;
    $('inspector-body').hidden = !it;
    $('inspector-title').textContent = it ? itemName(it) : 'Inspector';
    $('inspector-sub').textContent = it ? 'Selected object' : 'Nothing selected. Click an object.';
    if (!it) return;
    fields.forEach((f, i) => { if (document.activeElement !== f) f.value = shortNumber(sel.position[i]); });
    $('insp-rotation').textContent = `${shortNumber(it.rotationY ?? it.heading ?? 0)}°`;
    $('insp-scale').textContent = shortNumber(it.scale ?? 1);
    $('insp-kind').textContent = kindName(it.kind);
  }
  for (const f of fields) f.addEventListener('change', () => {
    const sel = app.selectedItem();
    if (!sel) return;
    const v = typedNumber(f.value), axis = Number(f.dataset.axis);
    if (v === null) { f.value = shortNumber(sel.position[axis]); say({ ok: false, message: 'Type a number.' }); return; }
    if (shortNumber(v) === shortNumber(sel.position[axis])) return; // the box shows a rounded number: leaving it unchanged must not move anything
    const p = [...sel.position]; p[axis] = v;
    say(app.moveSelectedTo(p));
  });
  $('insp-delete').addEventListener('click', () => $('delete').click());

  const toggleOutline = $('toggle-outline'), toggleInspector = $('toggle-inspector');
  function setOutline(on) { outline.hidden = !on; toggleOutline.setAttribute('aria-pressed', String(on)); $('editor').dataset.outline = on ? 'open' : 'closed'; drawOutline(); }
  function setInspector(on) {
    inspector.hidden = !on; toggleInspector.setAttribute('aria-pressed', String(on)); $('editor').dataset.inspector = on ? 'open' : 'closed';
    if (on) { document.dispatchEvent(new CustomEvent('syok:inspector-open')); document.dispatchEvent(new CustomEvent('syok:close-start')); drawInspector(); }
  }
  toggleOutline.addEventListener('click', () => { setOutline(outline.hidden); if (!outline.hidden) document.dispatchEvent(new CustomEvent('syok:close-start')); });
  toggleInspector.addEventListener('click', () => setInspector(inspector.hidden));
  document.addEventListener('syok:panel-open', () => setInspector(false));
  app.subscribe(() => { drawOutline(); drawInspector(); });

  // ---- Export: the Film timeline entry presses the existing Final Cut XML button, so there is one way the file is made ----
  const fcp = $('export-fcpxml'), fcpNote = $('export-fcpxml-note');
  $('menu-export').addEventListener('syok:menu-open', () => {
    const real = $('edit-export-fcpxml');
    fcp.disabled = !real || real.disabled;
    fcpNote.hidden = !fcp.disabled; fcpNote.textContent = 'Film timeline: add a shoot with a kept cut first.';
  });
  fcp.addEventListener('click', () => $('edit-export-fcpxml')?.click());

  // ---- view menu ----
  const pressed = (id, key, apply) => $(id).addEventListener('click', (e) => {
    toggles[key] = !toggles[key]; e.currentTarget.setAttribute('aria-pressed', String(toggles[key])); apply?.(); view?.invalidate();
  });
  pressed('view-gizmo', 'gizmo');
  pressed('view-original', 'original');
  pressed('view-icons', 'icons');

  function attach({ scene, camera, controls, renderer, invalidate }) {
    const grid = new THREE.GridHelper(200, 100, 0x8a8a85, 0xbdbcb5); grid.position.y = 0.02; grid.visible = false;
    const axes = new THREE.AxesHelper(4); axes.visible = false; axes.renderOrder = 10; axes.material.depthTest = false;
    for (const o of [grid, axes]) { o.userData.helper = true; o.userData.viewTool = true; scene.add(o); } // helpers are left out of recordings
    const plain = new THREE.MeshLambertMaterial({ color: 0xdedcd5 });
    const keys = new Set();
    let mode = 'orbit', last = 0, look = null;
    const onScreen = () => root.dataset.route === 'scene-builder';
    const place = (v) => { camera.position.set(...v.position); controls.target.set(...v.target); camera.lookAt(controls.target); invalidate(); };
    const cam = () => [camera.position.toArray(), controls.target.toArray()];

    $('view-grid').addEventListener('change', (e) => { grid.visible = e.target.checked; invalidate(); });
    $('view-fov').addEventListener('input', (e) => { camera.fov = Number(e.target.value); $('view-fov-out').textContent = e.target.value; camera.updateProjectionMatrix(); invalidate(); });
    for (const r of document.querySelectorAll('input[name="nav-mode"]')) r.addEventListener('change', () => {
      mode = r.value; controls.enabled = mode === 'orbit'; keys.clear(); look = null;
      renderer.domElement.dataset.nav = mode;
      say({ ok: true, message: mode === 'fly' ? 'Fly: W A S D move, Q and E go down and up, hold the right button to look.' : 'Orbit: drag to turn, scroll to zoom.' });
    });
    document.addEventListener('keydown', (e) => {
      const k = String(e.key).toLowerCase();
      if (mode !== 'fly' || !onScreen() || e.ctrlKey || e.metaKey || e.altKey || !FLY_KEYS.includes(k) || isTypingTarget(e.target)) return;
      e.preventDefault(); keys.add(k); invalidate();
    });
    document.addEventListener('keyup', (e) => keys.delete(String(e.key).toLowerCase()));
    window.addEventListener('blur', () => { keys.clear(); look = null; });
    renderer.domElement.addEventListener('contextmenu', (e) => { if (mode === 'fly') e.preventDefault(); });
    renderer.domElement.addEventListener('pointerdown', (e) => { if (mode === 'fly' && e.button === 2) { look = [e.clientX, e.clientY]; renderer.domElement.setPointerCapture?.(e.pointerId); } });
    renderer.domElement.addEventListener('pointerup', () => { look = null; });
    renderer.domElement.addEventListener('pointermove', (e) => {
      if (!look) return;
      const [p, t] = cam();
      place(lookStep(p, t, e.clientX - look[0], e.clientY - look[1]));
      look = [e.clientX, e.clientY];
    });

    view = {
      invalidate,
      step(now) {
        const seconds = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
        if (mode !== 'fly' || !keys.size || !onScreen()) return;
        const [p, t] = cam();
        place(flyStep(p, t, keys, seconds));
      },
      render(draw) {
        const sel = toggles.gizmo ? app.selectedItem() : null;
        axes.visible = !!sel; if (sel) axes.position.set(...sel.position);
        const hidden = toggles.icons ? scene.children.filter((o) => o.userData.helper && !o.userData.viewTool && o.visible) : [];
        for (const o of hidden) o.visible = false;
        if (toggles.original) scene.overrideMaterial = plain;
        try { draw(); } finally { if (toggles.original) scene.overrideMaterial = null; for (const o of hidden) o.visible = true; }
        const data = renderer.domElement.dataset;
        data.draws = String((Number(data.draws) || 0) + 1);
        data.camera = camera.position.toArray().map((v) => Math.round(v * 100) / 100).join(',');
        data.view = [grid.visible ? 'grid' : '', axes.visible ? 'gizmo' : '', toggles.original ? 'original' : '', toggles.icons ? 'noicons' : ''].filter(Boolean).join(' ');
      },
    };
  }

  return {
    attach,
    step: (now) => view?.step(now),
    render: (draw) => (view ? view.render(draw) : draw()),
    noView() { for (const id of ['view-settings', 'view-nav', 'view-gizmo', 'view-original', 'view-icons']) { $(id).disabled = true; $(id).title = 'Needs 3D drawing (WebGL), which is off here.'; } },
  };
}
