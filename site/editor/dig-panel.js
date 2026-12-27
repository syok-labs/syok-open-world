// The Dig box of the Scene Builder: add a block of solid rock, carve it and fill it by dragging on the 3D view, or press a ready shape.
// The rock itself is ./src/dig.mjs. One drag, and one button, is one checked change and one Undo step.
import { DIG_KIND, digItems, addDigOp, compileDig, toLocal, overlaps, MAX_BLOCKS, MAX_STROKES, REACH_MAX, BRUSH_MIN, BRUSH_MAX, CARVE, FILL } from './src/dig.mjs';
import { applyOperations } from './src/ops.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const MAX_DRAG = 32;   // pieces of one drag
const r2 = (v) => Math.round(v * 100) / 100 || 0;
const inReach = (v) => r2(Math.min(REACH_MAX, Math.max(-REACH_MAX, v)));

export function mountDigPanel({ app, THREE, scene, camera, renderer, host, say, invalidate, group }) {
  const root = document.getElementById('dig-panel');
  if (!root) return;
  const world = () => app.nlStore().getWorld();
  const status = el('p', { id: 'dig-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  // one checked change, one Undo step
  const apply = (ops, message) => {
    try {
      const done = app.restoreWorld(applyOperations(world(), ops, { internal: true }));
      if (!done.ok) throw new Error(done.message);
      tell(true, message);
    } catch (e) { tell(false, `Dig could not change the rock: ${e.message}`); }
  };
  const centre = () => { const c = app.viewCentre?.(); return c ? [c.x, c.z] : [0, 0]; };
  const viewFrom = () => { const p = app.viewFrom?.(); return p ? [p[0], p[2]] : null; };

  const addButton = el('button', { tip: 'Puts solid rock in the middle of your view.', id: 'dig-add', type: 'button', className: 'btn', textContent: 'Add a rock block here' });
  addButton.addEventListener('click', () => {
    const [x, z] = centre(), blocks = digItems(world());
    if (blocks.length >= MAX_BLOCKS) return tell(false, `Dig: a world holds at most ${MAX_BLOCKS} rock blocks.`);
    if (blocks.some((b) => overlaps(b, x, z, 4))) return tell(false, 'Dig: there is rock here already. Move your view to clear ground first.');
    apply([addDigOp(world(), x, z)], 'Dig added a rock block. Undo reverses it.');
  });

  let brush = null;   // 'carve' | 'fill' | null
  const brushButton = (name, label, tip) => {
    const b = el('button', { tip, id: `dig-${name}`, type: 'button', textContent: label });
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => setBrush(brush === name ? null : name));
    return b;
  };
  const brushes = [brushButton('carve', 'Carve', 'Then drag on the rock to cut it away.'), brushButton('fill', 'Fill', 'Then drag on the rock to put more back.')];
  function setBrush(name) {
    brush = name;
    for (const b of brushes) b.setAttribute('aria-pressed', String(b.id === `dig-${name}`));
    if (name) tell(true, digItems(world()).length ? `Drag on the rock to ${name} it. Drag beside the rock to turn the view.` : 'Add a rock block first, or press Cave.');
    else tell(true, 'The brush is off.');
  }
  const size = el('input', { tip: 'Slide to make the brush thinner or wider.', id: 'dig-size', type: 'range', min: BRUSH_MIN, max: BRUSH_MAX, step: 0.25, value: 1.5 });
  const out = el('output', { textContent: '1.5 m' });
  size.addEventListener('input', () => { out.textContent = `${Number(size.value)} m`; });

  const shapeButton = (shape, label, tip) => {
    const b = el('button', { tip, id: `dig-${shape}`, type: 'button', textContent: label });
    b.addEventListener('click', () => {
      // a selected rock block is the one carved; otherwise the one in the middle of the view, or a new one there
      const picked = digItems(world()).find((i) => i.id === app.selectedItem()?.id);
      const r = compileDig(world(), { verb: 'make', shape }, { centre: picked ? [picked.position[0], picked.position[2]] : centre(), viewFrom: viewFrom() });
      if (r.error) return tell(false, r.error);
      apply(r.ops, `${r.message} Undo reverses it.`);
    });
    return b;
  };

  // the block that Bigger, Smaller and Fill back work on: the selected one, else the one nearest the middle of the view
  const blockButton = (name, label, intent, tip) => {
    const b = el('button', { tip, id: `dig-${name}`, type: 'button', textContent: label });
    b.addEventListener('click', () => {
      if (!digItems(world()).length) return tell(false, 'Add a rock block first, or press Cave.');
      const picked = digItems(world()).find((i) => i.id === app.selectedItem()?.id);
      const r = compileDig(world(), { shape: 'block', ...intent }, { centre: picked ? [picked.position[0], picked.position[2]] : centre() });
      if (r.error) return tell(false, r.error);
      apply(r.ops, `${r.message} Undo reverses it.`);
    });
    return b;
  };

  const bar = (label, ...kids) => { const d = el('div', { className: 'bar' }, ...kids); d.setAttribute('role', 'group'); d.setAttribute('aria-label', label); return d; };
  root.append(el('fieldset', { id: 'dig-box', className: 'panel' }, el('legend', { textContent: 'Dig' }),
    el('p', { className: 'note', textContent: 'Solid rock you can hollow out. People can walk into its caves and tunnels.' }),
    bar('Rock block', addButton),
    bar('Change the rock block', blockButton('bigger', 'Bigger', { verb: 'size', factor: 1.25 }, 'Makes the rock block a quarter larger, caves and all.'),
      blockButton('smaller', 'Smaller', { verb: 'size', factor: 0.8 }, 'Shrinks the rock block, caves and all.'),
      blockButton('fill-back', 'Fill back', { verb: 'fill' }, 'Puts back all the rock that was carved away.')),
    bar('Brush', ...brushes),
    el('label', { className: 'effects-field' }, el('span', { textContent: 'Brush size' }), size, out),
    bar('Ready shapes', shapeButton('cave', 'Cave', 'Makes a hollow with one way in.'), shapeButton('tunnel', 'Tunnel', 'Makes a way straight through the rock.'),
      shapeButton('arch', 'Arch', 'Leaves two legs of rock with a top.'), shapeButton('overhang', 'Overhang', 'Cuts under the front so the top juts out.')),
    status));
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && brush) setBrush(null); });

  // ---- the brush on the 3D view ----
  if (THREE && renderer && camera) {
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    const dot = new THREE.SphereGeometry(1, 12, 8), paint = { carve: new THREE.MeshBasicMaterial({ color: '#d97757', transparent: true, opacity: 0.35, depthWrite: false }), fill: new THREE.MeshBasicMaterial({ color: '#4f8fd6', transparent: true, opacity: 0.35, depthWrite: false }) };
    let drag = null;
    // where the pointer touches rock: the block and the spot the brush is centred on, or null
    const touch = (e, only) => {
      const box = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(group().children, false)[0];
      if (!hit) return null;
      const item = digItems(world()).find((i) => i.id === hit.object.userData.id);
      if (!item || (only && item.id !== only)) return null;
      // carving bites into the rock along the way the person looks; filling builds up in front of it
      const at = hit.point.clone().addScaledVector(ray.ray.direction, (drag ?? { mode: brush }).mode === 'fill' ? -Number(size.value) * 0.3 : Number(size.value) * 0.4);
      return { item, at, local: toLocal(item, at.x, at.y, at.z).map(inReach) };
    };
    const mark = (at, r, mode) => { const m = new THREE.Mesh(dot, paint[mode]); m.position.copy(at); m.scale.setScalar(r); scene.add(m); drag.marks.push(m); invalidate(); };
    const take = (spot) => {
      const last = drag.points[drag.points.length - 1];
      if (drag.points.length > MAX_DRAG || (last && Math.hypot(...spot.local.map((v, i) => v - last[i])) < drag.r * 0.6)) return;
      drag.points.push(spot.local);
      mark(spot.at, drag.r, drag.mode);
    };
    host.addEventListener('pointerdown', (e) => {
      if (!brush || e.button !== 0 || e.target !== renderer.domElement || !root.offsetParent || scene.userData.recording) return;
      const spot = touch(e);
      if (!spot) return;   // beside the rock: the drag turns the view as usual
      e.stopPropagation(); e.preventDefault();
      try { host.setPointerCapture(e.pointerId); } catch { /* a made-up pointer has no capture */ }
      drag = { id: spot.item.id, mode: brush, r: Number(size.value), points: [], marks: [] };
      take(spot);
    }, true);
    const clear = () => { for (const m of drag.marks) scene.remove(m); drag = null; invalidate(); };
    window.addEventListener('pointermove', (e) => { if (!drag) return; const spot = touch(e, drag.id); if (spot) take(spot); });
    window.addEventListener('pointercancel', () => { if (drag) clear(); });
    window.addEventListener('pointerup', () => {
      if (!drag) return;
      const { id, mode, r, points } = drag, code = mode === 'fill' ? FILL : CARVE;
      clear();
      const add = points.length === 1 ? [[code, r, ...points[0]]] : points.slice(1).map((p, i) => [code, r, ...points[i], ...p]);
      const item = digItems(world()).find((i) => i.id === id);
      if (!item) return;
      if (item.strokes.length + add.length > MAX_STROKES) return tell(false, `Dig: this rock block is full. It holds at most ${MAX_STROKES} strokes.`);
      apply([{ op: 'set_dig', id, add }], `Dig ${mode === 'fill' ? 'filled' : 'carved'} the rock. Undo reverses it.`);
    });
  }
  // how many faces the rock in the view has (the tests read it to see that a stroke was drawn)
  const count = () => { root.dataset.faces = String(app.getScene().meshes.filter((m) => m.kind === DIG_KIND).reduce((n, m) => n + m.trimesh.indices.length / 3, 0)); };
  app.subscribe(count); count();
  root.dataset.mounted = 'true';
}
