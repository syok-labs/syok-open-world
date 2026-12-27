// View tools of the Scene Builder (browser layer): the view menu (viewport settings, navigation, move gizmo, show original, hide light icons), the Outline
// and Inspector panels, and the Film timeline entry of the Export menu. No network, no timers, no storage. Pure rules in ./src/editor/viewtools.mjs.
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { outlineItems, itemName, kindName, typedNumber, shortNumber, flyStep, lookStep, FLY_KEYS } from './src/editor/viewtools.mjs';
import { isTypingTarget } from './src/editor/keys.mjs';
import { canBeNamed } from './src/ops.mjs';
import { copyable } from './src/duplicate.mjs';
import { mountReliefView } from './relief-view.js';

const $ = (id) => document.getElementById(id);
const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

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
      const b = el('button', { type: 'button', className: 'mi', tip: `Selects ${r.name} in the scene and shows it.` }, holder, el('span', { textContent: r.name }));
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
  const fields = ['pos-x', 'pos-y', 'pos-z'].map($), nameField = $('insp-name');
  // a name belongs to the object it was typed for: a press on another object first does not move the text to that one
  nameField.addEventListener('change', () => { const sel = app.selectedItem(); if (sel && nameField.dataset.for === `${sel.layer}/${sel.id}`) say(app.setNameSelected(nameField.value)); });
  const worldItem = (sel) => app.nlStore().getWorld().layers[sel.layer].items.find((i) => i.id === sel.id);
  function drawInspector() {
    if (inspector.hidden) return;
    const sel = app.selectedItem();
    const it = sel ? worldItem(sel) : null;
    $('inspector-body').hidden = !it;
    $('inspector-title').textContent = it ? itemName(it) : 'Inspector';
    $('inspector-sub').textContent = it ? 'Selected object' : 'Nothing selected. Click an object.';
    if (!it) return;
    $('insp-name-row').hidden = !(['ground', 'build'].includes(sel.layer) && canBeNamed(it));
    nameField.dataset.for = `${sel.layer}/${sel.id}`;
    if (document.activeElement !== nameField) nameField.value = it.name ?? '';
    fields.forEach((f, i) => { if (document.activeElement !== f) f.value = shortNumber(sel.position[i]); });
    $('insp-rotation').textContent = `${shortNumber(it.rotationY ?? it.heading ?? 0)}°`;
    $('insp-scale').textContent = shortNumber(it.scale ?? 1);
    $('insp-kind').textContent = kindName(it.kind);
    $('insp-duplicate').hidden = !copyable(sel.layer, it);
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
  $('insp-duplicate').addEventListener('click', () => say(app.duplicateSelected()));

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

  function attach({ scene, camera, controls, renderer, invalidate, groups }) {
    const grid = new THREE.GridHelper(200, 100, 0x8a8a85, 0xbdbcb5); grid.position.y = 0.02; grid.visible = false;
    // The move gizmo drags a stand-in point; the world changes once, when the drag ends, so one drag is one Undo step.
    const proxy = new THREE.Object3D();
    const mover = new TransformControls(camera, renderer.domElement); mover.setMode('translate'); mover.setSize(0.9);
    const handles = mover.getHelper();
    scene.add(proxy);
    for (const o of [grid, handles]) { o.userData.helper = true; o.userData.viewTool = true; scene.add(o); } // helpers are left out of recordings
    let drag = null; // { from, meshes: [mesh, its place at the start] } while a handle is held
    mover.addEventListener('change', () => invalidate());
    mover.addEventListener('mouseDown', () => {
      const sel = app.selectedItem();
      if (!sel) return;
      const meshes = (groups?.().children ?? []).filter((m) => m.userData.layer === sel.layer && m.userData.id === sel.id);
      drag = { from: proxy.position.clone(), meshes: meshes.map((m) => [m, m.position.clone()]) };
      controls.enabled = false;
    });
    mover.addEventListener('objectChange', () => { if (drag) for (const [m, at] of drag.meshes) m.position.copy(at).add(proxy.position).sub(drag.from); });
    mover.addEventListener('mouseUp', () => {
      const d = drag; drag = null; controls.enabled = mode === 'orbit';
      if (!d || proxy.position.equals(d.from)) return;
      const r = app.moveSelectedTo(proxy.position.toArray().map((v) => Math.round(v * 100) / 100));
      if (!r.ok) for (const [m, at] of d.meshes) m.position.copy(at);
      say(r); invalidate();
    });
    const plain = new THREE.MeshLambertMaterial({ color: 0xdedcd5 });
    const keys = new Set();
    let mode = 'orbit', last = 0, look = null;
    const onScreen = () => root.dataset.route === 'scene-builder';
    const place = (v) => { camera.position.set(...v.position); controls.target.set(...v.target); camera.lookAt(controls.target); invalidate(); };
    const cam = () => [camera.position.toArray(), controls.target.toArray()];

    $('view-grid').addEventListener('change', (e) => { grid.visible = e.target.checked; invalidate(); });
    const relief = mountReliefView({ scene });
    $('view-relief').addEventListener('change', (e) => { relief?.set(e.target.checked); invalidate(); });
    relief?.set($('view-relief').checked);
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
      onGizmo: () => !!mover.object && (!!drag || !!mover.axis),
      step(now) {
        const seconds = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
        if (mode !== 'fly' || !keys.size || !onScreen()) return;
        const [p, t] = cam();
        place(flyStep(p, t, keys, seconds));
      },
      render(draw) {
        const sel = toggles.gizmo ? app.selectedItem() : null;
        if (!drag) {
          if (sel) { proxy.position.set(...sel.position); if (mover.object !== proxy) mover.attach(proxy); }
          else if (mover.object) mover.detach();
        }
        const hidden = toggles.icons ? scene.children.filter((o) => o.userData.helper && !o.userData.viewTool && o.visible) : [];
        if (toggles.original) scene.traverse((o) => { if (o.userData.finishOnly && o.visible) hidden.push(o); }); // light of the Look is not part of the original
        for (const o of hidden) o.visible = false;
        if (toggles.original) scene.overrideMaterial = plain;
        try { if (relief) relief.around(draw, { plain: toggles.original }); else draw(); } finally { if (toggles.original) scene.overrideMaterial = null; for (const o of hidden) o.visible = true; }
        const data = renderer.domElement.dataset;
        data.draws = String((Number(data.draws) || 0) + 1);
        data.camera = camera.position.toArray().map((v) => Math.round(v * 100) / 100).join(',');
        // where the gizmo sits on the canvas, in CSS pixels
        if (mover.object) { const v = proxy.position.clone().project(camera), c = renderer.domElement; data.gizmoAt = `${Math.round((v.x + 1) / 2 * c.clientWidth)},${Math.round((1 - v.y) / 2 * c.clientHeight)}`; } else delete data.gizmoAt;
        data.view = [grid.visible ? 'grid' : '', mover.object ? 'gizmo' : '', toggles.original ? 'original' : '', toggles.icons ? 'noicons' : '', $('view-relief').checked ? 'relief' : ''].filter(Boolean).join(' ');
      },
    };
  }

  return {
    attach,
    step: (now) => view?.step(now),
    onGizmo: () => !!view?.onGizmo(), // a press on a gizmo handle must not also pick another object
    render: (draw) => (view ? view.render(draw) : draw()),
    noView() { for (const id of ['view-settings', 'view-nav', 'view-gizmo', 'view-original', 'view-icons', 'view-walkmap', 'view-play']) { $(id).disabled = true; $(id).dataset.tip = 'Needs 3D drawing (WebGL), which is off here.'; $(id).title = $(id).dataset.tip; } },
  };
}
