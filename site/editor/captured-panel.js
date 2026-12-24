// Captured panel (Phase 6, browser-only first part): loads a Gaussian splat the person picks from their own device and draws it as the captured
// ground layer, labelled "captured", with a real-scale step (click two points, type the true distance in metres).
// The file is read here with the browser's file picker and never sent anywhere: this file makes no network call of its own.
// The splat renderer (Spark, site/vendor/spark, MIT) is loaded only when a file is picked, from our own pinned copy.
// What the world file keeps (src/splatlayer.mjs): label, file name, point count, scale, credit. NOT the splat: after a reload the same file must be picked again.
import * as THREE from 'three';
import { inspectSplat, HEADER_BYTES, makeSplatItem, setCapturedOp, scaleFromDistance, distance, describeItem, DEFAULT_CREDIT } from './src/splatlayer.mjs';

const SPARK = '../vendor/spark/spark.module.min.js';
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

export function mountCapturedPanel({ app, scene, camera, controls, renderer, host, say }) {
  const root = document.getElementById('captured-panel');
  if (!root) return;
  let spark = null, SplatMesh = null, mesh = null, loadedName = null;
  let picking = false, picks = [], measured = null, pickedScale = null;
  const markers = new THREE.Group(); scene.add(markers);
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();

  const badge = el('span', { id: 'captured-badge', className: 'captured-badge', textContent: 'captured', hidden: true });
  host.style.position = 'relative'; host.append(badge);

  const status = el('p', { id: 'captured-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const info = el('p', { id: 'captured-info', className: 'note' });
  const file = el('input', { id: 'captured-file', type: 'file', accept: '.ply,.splat,.spz' }); file.setAttribute('aria-label', 'Captured place file (.ply, .splat or .spz)');
  const source = el('input', { id: 'captured-source', type: 'text', value: DEFAULT_CREDIT.source, maxLength: 300 }); source.setAttribute('aria-label', 'Credit: who captured it');
  const licence = el('input', { id: 'captured-licence', type: 'text', value: DEFAULT_CREDIT.licence, maxLength: 300 }); licence.setAttribute('aria-label', 'Credit: licence or terms');
  const pick = el('button', { id: 'captured-pick', type: 'button', textContent: 'Pick two points', disabled: true });
  const known = el('input', { id: 'captured-known', type: 'number', min: 0.05, max: 1000, step: 'any', placeholder: 'metres', disabled: true }); known.setAttribute('aria-label', 'Real distance between the two points, in metres');
  const apply = el('button', { id: 'captured-scale', type: 'button', textContent: 'Set real scale', disabled: true });
  const hide = el('input', { id: 'captured-hide', type: 'checkbox', disabled: true }); hide.setAttribute('aria-label', 'Hide the captured place');
  const remove = el('button', { id: 'captured-remove', type: 'button', textContent: 'Remove', disabled: true });
  const measuredOut = el('span', { id: 'captured-measured', className: 'note', textContent: '' });
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Captured place (ground layer)' }),
    el('p', { className: 'note', textContent: 'Pick a splat file (.ply, .splat or .spz) from your own device. It is read in this page and not sent anywhere. The world file remembers its name, point count, scale and credit, but NOT the splat itself: after you reload the page, pick the same file again. Untested on real phone captures.' }),
    el('div', { className: 'bar' }, el('label', { textContent: 'File ' }, file), el('label', { textContent: 'Captured by ' }, source), el('label', { textContent: 'Licence ' }, licence)),
    el('div', { className: 'bar' }, pick, el('label', { textContent: 'Real distance (m) ' }, known), apply, measuredOut, el('label', {}, hide, ' Hide'), remove),
    info, status));

  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); root.dataset.ok = String(ok); say({ ok, message }); };
  const clearPicks = () => { picks = []; measured = null; pickedScale = null; markers.clear(); measuredOut.textContent = ''; delete root.dataset.pickA; delete root.dataset.pickB; delete root.dataset.measured; };

  // Points the camera at the splat so a new file is seen at once (the template world may be far away).
  function frameSplat() {
    try {
      const box = mesh.getBoundingBox(true), c = box.getCenter(new THREE.Vector3()), r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1);
      controls.target.copy(c); camera.position.set(c.x + r * 0.5, c.y + r * 0.9, c.z + r * 1.1); controls.update(); root.dataset.framed = 'true';
    } catch (e) { root.dataset.framed = 'false: ' + (e?.message ?? e); } // the view stays where it was
  }

  async function ensureSpark() {
    if (spark) return;
    const mod = await import(SPARK);
    SplatMesh = mod.SplatMesh;
    spark = new mod.SparkRenderer({ renderer });
    scene.add(spark);
  }

  // Follows the world file: item gone -> hidden; item there and the picked file matches -> scale and visibility from the item.
  function reconcile() {
    const item = app.captured();
    const have = !!mesh && !!item && item.fileName === loadedName;
    if (mesh) { mesh.visible = have && !item.hidden; if (have) mesh.scale.setScalar(item.scale); }
    badge.hidden = !(have && !item.hidden);
    pick.disabled = !have || item.hidden; known.disabled = pick.disabled; apply.disabled = pick.disabled || picks.length < 2;
    hide.disabled = !item; hide.checked = !!item?.hidden; remove.disabled = !item;
    root.dataset.label = item ? item.label : 'none'; root.dataset.scale = item ? String(item.scale) : ''; root.dataset.count = item ? String(item.count) : '';
    root.dataset.drawn = String(have && !item.hidden); root.dataset.scaleSet = item ? String(!!item.scaleSet) : '';
    root.dataset.file = item?.fileName ?? '';
    if (have) { try { root.dataset.extent = String(mesh.getBoundingBox(true).getSize(new THREE.Vector3()).x * mesh.scale.x); } catch (e) { root.dataset.extent = ''; } }
    info.textContent = !item ? 'No captured place yet.' : have ? describeItem(item) : `${describeItem(item)} The file itself is not saved in the world: pick "${item.fileName}" again to draw it.`;
    if (item && !item.hidden && mesh && picks.length && pickedScale !== null && pickedScale !== item.scale) clearPicks(); // the scale changed (Undo), so the old points no longer measure the same thing
  }
  app.subscribe(reconcile);

  file.addEventListener('change', async () => {
    const f = file.files?.[0]; if (!f) return;
    root.dataset.state = 'reading';
    try {
      const head = new Uint8Array(await f.slice(0, HEADER_BYTES).arrayBuffer());
      const r = await inspectSplat({ fileName: f.name, head, size: f.size });
      if (!r.ok) { file.value = ''; return tell(false, r.message); }
      tell(true, `Loading ${r.message} Loading the splat renderer the first time (about 2.8 MB, from this site).`);
      const bytes = new Uint8Array(await f.arrayBuffer());
      await ensureSpark();
      const next = new SplatMesh({ fileBytes: bytes, fileName: r.fileName });
      await next.initialized;
      if (mesh) { scene.remove(mesh); mesh.dispose?.(); }
      mesh = next; loadedName = r.fileName;
      mesh.visible = false; scene.add(mesh);
      frameSplat();
      clearPicks();
      const old = app.captured();
      const same = old && old.fileName === r.fileName && old.format === r.format && old.count === r.count;
      const item = same ? { ...old, credit: { source: source.value, licence: licence.value } } : makeSplatItem({ fileName: r.fileName, format: r.format, count: r.count, credit: { source: source.value, licence: licence.value } });
      if (JSON.stringify(item) !== JSON.stringify(old)) { const done = app.setCaptured(setCapturedOp(item)); if (!done.ok) { reconcile(); return tell(false, done.message); } }
      reconcile();
      root.dataset.state = 'ready';
      tell(true, same ? `Loaded ${r.fileName} again; your saved scale (${item.scale}) and credit are kept.` : `Loaded ${r.fileName}: ${r.count.toLocaleString('en-US')} points, labelled captured. The size is a guess until you set the real scale below. Undo takes it back.`);
    } catch (e) { root.dataset.state = 'failed'; tell(false, `Could not load that file: ${e?.message ?? e}`); }
  });

  pick.addEventListener('click', () => { clearPicks(); picking = true; reconcile(); tell(true, 'Click the first point on the captured place, then the second. Pick two points whose real distance you know (a doorway width, a wall).'); });
  const canvas = renderer.domElement;
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; }, { capture: true });
  canvas.addEventListener('pointerup', (e) => {
    if (!picking || !mesh || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    setTimeout(() => app.clearSelection(), 0); // the editor's own click handler runs after this one and would select whatever shape is behind the click; the orbit controls must still see the pointer go up
    const r = canvas.getBoundingClientRect();
    // A splat is a cloud of soft blobs, not a surface, so a ray can slip between two of them: if the click itself finds nothing, look in rings of up to 16 pixels around it and take the nearest blob.
    let hit = null;
    for (const px of [0, 3, 6, 9, 12, 16]) {
      for (let k = 0; k < (px ? 8 : 1) && !hit; k++) {
        const a = (k / 8) * Math.PI * 2, x = e.clientX + Math.cos(a) * px, y = e.clientY + Math.sin(a) * px;
        ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(ndc, camera);
        hit = ray.intersectObject(mesh, false)[0] ?? null;
      }
      if (hit) break;
    }
    if (!hit) return tell(false, 'No captured surface near that click. Click on the splat.');
    const p = hit.point;
    picks.push([p.x, p.y, p.z]);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(Math.max(camera.position.distanceTo(p) * 0.012, 0.002), 12, 8), new THREE.MeshBasicMaterial({ color: 0xff2d55, depthTest: false }));
    dot.position.copy(p); dot.renderOrder = 999; markers.add(dot);
    root.dataset[picks.length === 1 ? 'pickA' : 'pickB'] = picks[picks.length - 1].map((v) => v.toFixed(5)).join(',');
    if (picks.length === 1) return tell(true, 'First point set. Click the second point.');
    picking = false; measured = distance(picks[0], picks[1]); pickedScale = app.captured()?.scale ?? 1;
    root.dataset.measured = String(measured); measuredOut.textContent = `Measured ${measured.toFixed(3)} units as drawn now.`;
    apply.disabled = false; known.focus();
    tell(true, 'Two points set. Type their real distance in metres, then press Set real scale.');
  }, { capture: true });

  apply.addEventListener('click', () => {
    const item = app.captured();
    if (!item || picks.length < 2) return tell(false, 'Pick two points first.');
    const r = scaleFromDistance({ measured, known: Number(known.value), current: pickedScale ?? item.scale });
    if (!r.ok) return tell(false, r.message);
    const done = app.setCaptured(setCapturedOp({ ...item, scale: r.scale, scaleSet: true, knownMetres: Number(known.value) }));
    if (!done.ok) return tell(false, done.message);
    clearPicks(); reconcile();
    tell(true, `Scale set to ${r.scale} so those two points are ${Number(known.value)} m apart. Pick the same two points again to check. Undo takes it back.`);
  });
  hide.addEventListener('change', () => {
    const item = app.captured(); if (!item) return;
    const done = app.setCaptured(setCapturedOp({ ...item, hidden: hide.checked }));
    tell(done.ok, done.ok ? (hide.checked ? 'Captured place hidden. Undo shows it again.' : 'Captured place shown.') : done.message);
  });
  remove.addEventListener('click', () => { clearPicks(); picking = false; const done = app.setCaptured(setCapturedOp(null)); tell(done.ok, done.message); });
  root.dataset.label = 'none'; reconcile();
}
