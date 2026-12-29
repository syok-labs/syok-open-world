// Captured panel (Phase 6, browser-only first part): loads a Gaussian splat the person picks from their own device and draws it as the captured
// ground layer, labelled "captured", with a real-scale step (click two points, type the true distance in metres).
// The file is read here with the browser's file picker and never sent anywhere: this file makes no network call of its own.
// The splat renderer (Spark, site/vendor/spark, MIT) is loaded only when a file is picked, from our own pinned copy.
// What the world file keeps (src/splatlayer.mjs): label, file name, point count, scale, credit. NOT the splat: after a reload the same file must be picked again.
import { offTip } from './src/editor/shell.mjs';
import * as THREE from 'three';
import { inspectSplat, HEADER_BYTES, splatKeyOf, makeSplatItem, setCapturedOp, scaleFromDistance, distance, describeItem, readFailure, DEFAULT_CREDIT } from './src/splatlayer.mjs';
import { levelFromPoints, levelFromUp, withScale, rotationOf, matrixFromEuler, MIN_CLICKS, MAX_CLICKS, TILT_MAX } from './src/splatlevel.mjs';
import { readCentres, buildProxy, proxyIsCurrent, CELL_CHOICES, MODES, MAX_PROXY_SIZE, MAX_READ } from './src/splatproxy.mjs';
import { arriveUpright, firstPhotoView, madeByScan, standingView, turnView } from './src/scanview.mjs';
import { readSplatCentres } from './src/meshmaker.mjs';
import { getAsset, putAsset, removeClip } from './clipstore.js';
import { makeSaved, savedName } from './src/splatsave.mjs';
import { getSplatRuntime, buildSplatJob, describeJob, splatMissing, laplacianVariance, fitLongSide, MAX_PHOTOS, MIN_PHOTOS, ITERATIONS, LONG_SIDE, MATCHERS, DEFAULT_MATCHER, SPLAT_ENDPOINT_NAME } from './src/splatjob.mjs';

const SPARK = '../vendor/spark/spark.module.min.js';
// The scan's file is kept in this browser's own database (as View Maker keeps its places), so it is there again after a reload. Only the last
// few are kept, because a scan is large. The key says which file of which world item it is.
const KEPT = 'splat-kept', KEEP_LAST = 3;
const keyOf = splatKeyOf;
async function keepSplat(key, bytes) {
  const list = JSON.parse((await getAsset(KEPT).catch(() => undefined)) ?? '[]').filter((k) => k !== key);
  while (list.length >= KEEP_LAST) await removeClip(list.shift()).catch(() => {});
  await putAsset(key, new Blob([bytes]));
  await putAsset(KEPT, JSON.stringify([...list, key]));
}
const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

export function mountCapturedPanel({ app, scene, camera, controls, renderer, host, say }) {
  const root = document.getElementById('captured-panel');
  if (!root) return;
  let spark = null, SplatMesh = null, mesh = null, loadedName = null;
  let picking = null, picks = [], levelPts = [], measured = null, pickedScale = null, pickedSig = null;   // picking: null, 'scale' (two points) or 'level' (ground points)
  let centres = null, centresNote = '';                                // the splat's centre points (read once when the file is picked), for the typed-up levelling and the collision proxy
  const markers = new THREE.Group(); scene.add(markers);
  scene.userData.splatShown = () => !!mesh; // a splat sorts itself over several frames: the view keeps drawing while one is loaded
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();

  const badge = el('span', { id: 'captured-badge', className: 'captured-badge', textContent: 'captured', hidden: true });
  host.append(badge);   // the view is already a positioned box (.viewport); giving it another position here made it lose its frame's height

  const status = el('p', { id: 'captured-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const info = el('p', { id: 'captured-info', className: 'note' });
  const file = el('input', { tip: 'Choose a 3D scan of a real place.', id: 'captured-file', type: 'file', accept: '.ply,.splat,.spz,.ksplat' }); file.setAttribute('aria-label', 'Captured place file (.ply, .splat, .spz or .ksplat)');
  const source = el('input', { tip: 'Type who made this scan.', id: 'captured-source', type: 'text', value: DEFAULT_CREDIT.source, maxLength: 300 }); source.setAttribute('aria-label', 'Credit: who captured it');
  const licence = el('input', { tip: 'Type what you are allowed to do with it.', id: 'captured-licence', type: 'text', value: DEFAULT_CREDIT.licence, maxLength: 300 }); licence.setAttribute('aria-label', 'Credit: licence or terms');
  const pick = el('button', { tip: 'Click two spots whose real distance you know.', id: 'captured-pick', type: 'button', textContent: 'Pick two points', disabled: true });
  const known = el('input', { tip: 'Type the real distance between those two spots.', id: 'captured-known', type: 'number', min: 0.05, max: 1000, step: 'any', placeholder: 'metres', disabled: true }); known.setAttribute('aria-label', 'Real distance between the two points, in metres');
  const apply = el('button', { tip: 'Resizes the scan so distances are true.', id: 'captured-scale', type: 'button', textContent: 'Set real scale', disabled: true });
  const hide = el('input', { tip: 'Hides the scan without removing it.', id: 'captured-hide', type: 'checkbox', disabled: true }); hide.setAttribute('aria-label', 'Hide the captured place');
  const remove = el('button', { tip: 'Takes the scan out of this world.', id: 'captured-remove', type: 'button', textContent: 'Remove', disabled: true });
  const whole = el('button', { tip: 'Steps back until all of the scan is in view.', id: 'captured-whole', type: 'button', textContent: 'See it whole', disabled: true });
  const measuredOut = el('span', { id: 'captured-measured', className: 'note', textContent: '' });
  const lvPick = el('button', { tip: 'Click spots on the floor to mark flat ground.', id: 'captured-level-pick', type: 'button', textContent: 'Pick ground points', disabled: true });
  const lvPoints = el('button', { tip: 'Tilts the scan so the clicked floor is flat.', id: 'captured-level-points', type: 'button', textContent: 'Level from clicked points', disabled: true });
  const up = ['x', 'y', 'z'].map((a, k) => { const n = el('input', { tip: `Set how far up points along ${a}.`, id: `captured-up-${a}`, type: 'number', step: 'any', size: 5, placeholder: ['0', '1', '0'][k], disabled: true }); n.setAttribute('aria-label', `Up direction ${a}`); return n; });
  const lvUp = el('button', { tip: 'Tilts the scan using the direction you typed.', id: 'captured-level-up', type: 'button', textContent: 'Level from typed up direction', disabled: true });
  const lvOut = el('span', { id: 'captured-level-info', className: 'note', textContent: '' });
  const cell = el('select', { tip: 'Choose how fine the invisible solid shape is.', id: 'captured-cell', disabled: true }, ...CELL_CHOICES.map((c) => el('option', { value: String(c), textContent: `${c} m`, selected: c === 0.5 }))); cell.setAttribute('aria-label', 'Collision proxy cell size in metres');
  const pmode = el('select', { tip: 'Choose which surfaces things can stand on.', id: 'captured-mode', disabled: true }, ...Object.entries(MODES).map(([k, v]) => el('option', { value: k, textContent: v.text }))); pmode.setAttribute('aria-label', 'Collision proxy surface');
  const proxyBtn = el('button', { tip: 'Builds an invisible solid shape of the place.', id: 'captured-proxy', type: 'button', textContent: 'Make collision proxy', disabled: true });
  const proxyRemove = el('button', { tip: 'Removes the invisible solid shape.', id: 'captured-proxy-remove', type: 'button', textContent: 'Remove proxy', disabled: true });
  const proxyInfo = el('p', { id: 'captured-proxy-info', className: 'note' });
  const saveSpz = el('button', { tip: 'Downloads the scan as a small file.', id: 'captured-save-spz', type: 'button', textContent: 'Save as SPZ', disabled: true });
  const savePly = el('button', { tip: 'Downloads the scan for other 3D programs.', id: 'captured-save-ply', type: 'button', textContent: 'Save as PLY', disabled: true });
  // Splat Viewer, where stray points are cut away, does not open .ksplat, so the owner of one is told to go through .ply.
  const SAVED_NOTE = 'Saved with its level, size and place. To cut stray points away too, ';
  const saveNote = el('span', { id: 'captured-save-note', className: 'note' });
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Captured place (ground layer)' }),
    el('p', { className: 'note', textContent: 'Pick a splat file (.ply, .splat, .spz or .ksplat) from your own device. It is read in this page. It leaves this page only when you ask: in a downloaded world file, in a copy or link kept in your own Syok storage, or to friends you build with. The plain saved world remembers its name, point count, scale and credit, but NOT the splat itself. This browser keeps a copy of the last 3 scans, so they come back after a reload. On another device, or after clearing this site\'s data, pick the same file again. Untested on real phone captures.' }),
    el('p', { id: 'captured-limits', className: 'note', textContent: 'A scan can be up to 500 MB and 3,000,000 points.' }),
    el('p', { id: 'captured-brush-help', className: 'note', textContent: 'No splat yet? The default way to make one from photos without renting a GPU is Brush, a free Apache-2.0 trainer by Arthur Brussee that runs in the browser on your own graphics chip (WebGPU: Chrome or Edge, its readme says Chrome 134 or newer on Windows and macOS). It needs photos AND their camera positions, as COLMAP data or a Nerfstudio dataset, so run COLMAP on your photos first; photos alone are not enough. Open the Brush web demo, load the dataset (a folder or a zip), train, export the result as a .ply file if it offers that, then pick that file here. Nothing in this page talks to Brush, and nobody has run this route with Syok Open World yet, so the time, the quality and whether your computer can hold it are unknown. Scale is not set by Brush: set it here afterwards.' }),
    el('div', { className: 'bar' }, el('label', { textContent: 'File ' }, file), el('label', { textContent: 'Captured by ' }, source), el('label', { textContent: 'Licence ' }, licence)),
    el('div', { className: 'bar' }, pick, el('label', { textContent: 'Real distance (m) ' }, known), apply, measuredOut, el('label', {}, hide, ' Hide'), whole, remove),
    el('div', { className: 'bar' }, saveSpz, savePly, saveNote),
    el('p', { className: 'note', textContent: `Level the ground (one Undo step): either click at least ${MIN_CLICKS} points on flat ground (up to ${MAX_CLICKS}, at most ${TILT_MAX} degrees from level) and press the button, or type which way is up in the file's own axes (for example 0, 1, 0). The ground is then put at height 0, and stays there when you change the scale. The typed route needs a .ply or .splat (it reads the points; .spz cannot be read here).` }),
    el('div', { className: 'bar' }, lvPick, lvPoints, el('span', { textContent: 'up:' }), ...up, lvUp, lvOut),
    el('p', { className: 'note', textContent: `Collision proxy (one Undo step): a coarse ground height grid made from where the splat's points sit, up to ${MAX_PROXY_SIZE} x ${MAX_PROXY_SIZE} points, from at most ${MAX_READ.toLocaleString('en-US')} sampled points. One height per cell: no walls, ceilings or overhangs. Level first. It is saved in the world, drawn as a wire, labelled captured, and "Export level" writes it as the ground. Measured only on synthetic shapes (docs/phase6-captured-places.md), never on a real capture.` }),
    el('div', { className: 'bar' }, el('label', { textContent: 'Cell ' }, cell), el('label', { textContent: 'Surface ' }, pmode), proxyBtn, proxyRemove),
    proxyInfo, info, status));

  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); root.dataset.ok = String(ok); say({ ok, message }); };
  const clearPicks = () => { picks = []; levelPts = []; measured = null; pickedScale = null; pickedSig = null; markers.clear(); measuredOut.textContent = ''; lvOut.textContent = ''; delete root.dataset.pickA; delete root.dataset.pickB; delete root.dataset.measured; delete root.dataset.levelPicks; };
  const sig = (it) => JSON.stringify([it?.scale, rotationOf(it), it?.position]);

  const framedNow = () => { root.dataset.framed = 'true'; root.dataset.eye = JSON.stringify(camera.position.toArray().map((v) => +v.toFixed(3))); };
  // Points the camera at the splat so a new file is seen at once (the template world may be far away).
  function frameSplat() {
    try {
      const box = mesh.getBoundingBox(true), c = box.getCenter(new THREE.Vector3()), r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1);
      controls.target.copy(c); camera.position.set(c.x + r * 0.5, c.y + r * 0.9, c.z + r * 1.1); controls.update(); framedNow();
    } catch (e) { root.dataset.framed = 'false: ' + (e?.message ?? e); } // the view stays where it was
  }

  async function ensureSpark() {
    if (spark) return;
    const mod = await import(SPARK);
    SplatMesh = mod.SplatMesh;
    root.sparkModule = mod; // the same loaded renderer module, for the Layout Builder page
    spark = new mod.SparkRenderer({ renderer });
    scene.add(spark);
  }

  // A scan newly put into the world is stood upright as a second Undo step, so one Undo gives the file's own way back.
  // Returns the sentence to add to the loading message. A scan already in the saved world never comes here.
  async function standUp({ item, flipped, up }) {
    const points = centres;
    const r = arriveUpright({ item, centres: points, flipped, keep: up === 'keep', yUp: up === 'yup' || madeByScan(item.fileName) });
    root.dataset.upright = String(r.flat);
    if (!r.flat) return ' It was left the way the file has it, so it may need turning: see "Level the ground" below.';
    if (!r.patch || !app.setCaptured(setCapturedOp({ ...item, ...r.patch })).ok) return '';
    viewFromInside(points, !!up || madeByScan(item.fileName));
    return ' You start inside it: press See it whole to step back. It was stood upright on the ground by the page. If that looks wrong, press Undo once to have it the way the file has it.';
  }
  // The camera goes where the Splat Viewer would stand a person: worked out from the points turned as the scan now is, then sized and moved like it.
  // A place made by our own job opens where its first photo was taken instead.
  function viewFromInside(points, made) {
    const item = app.captured(), R = matrixFromEuler(rotationOf(item)), turned = new Float32Array(points.length);
    for (let i = 0; i < points.length; i += 3) for (let k = 0; k < 3; k++) turned[i + k] = R[k * 3] * points[i] + R[k * 3 + 1] * points[i + 1] + R[k * 3 + 2] * points[i + 2];
    const v = (made ? turnView(firstPhotoView(points), R) : null) ?? standingView(turned);
    if (!v) return frameSplat();
    const out = (p) => p.map((x, k) => x * item.scale + item.position[k]);
    camera.position.set(...out(v.position)); controls.target.set(...out(v.target)); controls.update(); framedNow();
  }

  // Follows the world file: item gone -> hidden; item there and the picked file matches -> scale and visibility from the item.
  function reconcile() {
    const item = app.captured(), proxy = app.capturedProxy();
    if (item && loadedKey !== keyOf(item)) bringBack(item);
    const have = !!mesh && !!item && item.fileName === loadedName && loadedKey === keyOf(item);
    if (mesh) {
      mesh.visible = have && !item.hidden;
      if (have) { mesh.scale.setScalar(item.scale); mesh.rotation.set(...rotationOf(item).map((d) => (d * Math.PI) / 180)); mesh.position.set(...item.position); mesh.updateMatrixWorld(true); }
    }
    badge.hidden = !(have && !item.hidden);
    const live = have && !item.hidden;
    const load = 'Load a scan first, under Captured place.';
    offTip(pick, !live, load); offTip(known, !live, load); offTip(apply, !live || picks.length < 2, live ? 'Pick two points on the scan first.' : load);
    offTip(lvPick, !live, load); offTip(lvPoints, !live || levelCount() < MIN_CLICKS, live ? 'Pick enough ground points first.' : load);
    up.forEach((n) => offTip(n, !live || !centres, load)); offTip(lvUp, !live || !centres, load);
    for (const n of [cell, pmode, proxyBtn]) offTip(n, !live || !centres || !item.levelled, live && centres ? 'Level the scan first.' : load);
    offTip(proxyRemove, !proxy, 'There is no collision proxy to remove yet.');
    offTip(hide, !item, load); hide.checked = !!item?.hidden; offTip(remove, !item, load); offTip(whole, !live, load);
    root.dataset.label = item ? item.label : 'none'; root.dataset.scale = item ? String(item.scale) : ''; root.dataset.count = item ? String(item.count) : '';
    root.dataset.drawn = String(live); root.dataset.scaleSet = item ? String(!!item.scaleSet) : '';
    root.dataset.file = item?.fileName ?? '';
    root.dataset.levelled = item ? String(!!item.levelled) : ''; root.dataset.rotation = item ? JSON.stringify(rotationOf(item)) : ''; root.dataset.position = item ? JSON.stringify(item.position) : '';
    root.dataset.ground = item?.groundPoint ? JSON.stringify(item.groundPoint) : ''; root.dataset.levelMethod = item?.levelMethod ?? '';
    root.dataset.proxy = !proxy ? 'none' : proxyIsCurrent(proxy, item) ? 'current' : 'stale';
    root.dataset.proxySize = proxy ? String(proxy.size) : ''; root.dataset.proxyCell = proxy ? String(proxy.cell) : ''; root.dataset.proxyUnknown = proxy ? String(proxy.proxy.unknownCells ?? 0) : '';
    if (have) { try { root.dataset.extent = String(mesh.getBoundingBox(true).getSize(new THREE.Vector3()).x * mesh.scale.x); } catch (e) { root.dataset.extent = ''; } }
    saveSpz.disabled = savePly.disabled = !have;
    saveNote.textContent = SAVED_NOTE + (item?.format === 'ksplat' ? 'press Save as PLY, open that file in Splat Viewer, set the crop box and save there.' : 'open it in Splat Viewer, set the crop box and save there.');
    info.textContent = !item ? 'No captured place yet.' : have ? describeItem(item) : `${describeItem(item)} The file itself is not saved in the world: pick "${item.fileName}" again to draw it.`;
    // (a copy kept in this browser is fetched first; this line shows only while that runs, or when there is none)
    proxyInfo.textContent = !proxy ? (item && have && !centres ? `No collision proxy. ${centresNote || 'The points of this file could not be read.'}` : item && !item.levelled ? 'No collision proxy yet. Level the ground first.' : 'No collision proxy yet: nothing can stand on the captured place or hide behind it.')
      : `Collision proxy: ${proxy.size} x ${proxy.size} points, cell ${proxy.cell} m, ${proxy.proxy.mode === 'floor' ? 'lowest surface' : 'top surface'}, from ${proxy.proxy.points.toLocaleString('en-US')} points. ${proxyIsCurrent(proxy, item) ? 'It matches the place as it is now.' : 'OUT OF DATE: the scale, rotation or height changed after it was made. Make it again.'} Coarse: one height per cell, no walls or ceilings. Saved in the world; the splat file is not.`;
    if (item && !item.hidden && mesh && (picks.length || levelPts.length) && pickedSig !== null && pickedSig !== sig(item)) clearPicks(); // the placement changed (scale, level or Undo), so the old points no longer mean the same thing
  }
  const levelCount = () => levelPts.length;
  app.subscribe(reconcile);

  // How the world holds a scan of this name and size, for saving it: its turn, size and place. null when the world holds another one.
  root.placementFor = (fileName, count) => {
    const item = app.captured();
    if (!item || item.fileName !== fileName || item.count !== count) return null;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotationOf(item).map((d) => (d * Math.PI) / 180)));
    return { quaternion: q.toArray(), scale: item.scale, position: [...item.position] };
  };
  async function saveScan(to) {
    const item = app.captured(), source = root.splatFile;
    if (!item || !source || !root.sparkModule) return;
    saveSpz.disabled = savePly.disabled = true;
    tell(true, `Making the .${to} file…`);
    try {
      const made = await makeSaved(root.sparkModule.transcodeSpz, { bytes: new Uint8Array(await source.arrayBuffer()), fileName: item.fileName, to, place: root.placementFor(item.fileName, item.count) });
      const name = savedName(item.fileName, to), url = URL.createObjectURL(new Blob([made.bytes])), a = el('a', { href: url, download: name });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
      tell(true, `Saved ${name}: ${made.count.toLocaleString('en-US')} points, with its level, size and place.`);
    } catch (e) { tell(false, `Could not save it. ${readFailure(e)}`); }
    reconcile();
  }
  saveSpz.addEventListener('click', () => saveScan('spz'));
  savePly.addEventListener('click', () => saveScan('ply'));

  // ---- reading a scan: picked by the person, or brought back from this browser ----
  // Centre points from the drawn scan itself, for the one layout (.ksplat) that has no reader of its own here.
  function centresOfMesh(m) {
    const out = [], n = m.numSplats ?? m.packedSplats?.numSplats ?? 0, every = Math.max(1, Math.ceil(n / MAX_READ));
    m.forEachSplat?.((i, center, scales, quaternion, opacity) => { if (i % every === 0 && opacity >= 0.1) out.push(center.x, center.y, center.z); });
    return out.length >= 300 ? new Float32Array(out) : null;
  }
  async function makeMesh(bytes, r) {
    // .spz is read by the reader the Splat Viewer uses, so a .spz place can be levelled and get its collision proxy like the others.
    const rc = r.format === 'ksplat' ? null : await (r.format === 'spz' ? readSplatCentres : readCentres)({ fileName: r.fileName, bytes, format: r.format });
    await ensureSpark();
    const next = new SplatMesh({ fileBytes: bytes.slice(), fileName: r.fileName });
    await next.initialized;
    const own = rc ? null : centresOfMesh(next);
    centres = rc?.ok ? rc.centres : own; centresNote = rc && !rc.ok ? rc.message : '';
    root.dataset.centres = centres ? String(rc?.ok ? rc.read : centres.length / 3) : '0';
    if (mesh) { scene.remove(mesh); mesh.dispose?.(); }
    mesh = next; loadedName = r.fileName; loadedKey = keyOf(r);
    mesh.visible = false; scene.add(mesh);
  }
  // The world names a scan that is not drawn: if this browser kept its file, it comes back by itself. Nothing in the world changes.
  let loadedKey = null, busy = false, everShown = false;
  const asked = new Set();
  async function bringBack(item) {
    const key = keyOf(item);
    if (busy || loadedKey === key || asked.has(key)) return;
    asked.add(key); busy = true;
    try {
      const blob = await getAsset(key);
      if (!blob || !app.captured() || keyOf(app.captured()) !== key) return;
      root.dataset.state = 'reading';
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const r = await inspectSplat({ fileName: item.fileName, head: bytes.subarray(0, HEADER_BYTES), size: bytes.length, ksplat: true });
      if (!r.ok || keyOf(r) !== key) return;
      await makeMesh(bytes, r);
      root.splatFile = new File([blob], item.fileName); root.splatKey = key;
      if (!everShown) frameSplat();
      everShown = true; root.dataset.state = 'ready'; root.dataset.restored = 'true';
      busy = false; reconcile();
      tell(true, `${item.fileName} is back: this browser had kept it.`);
    } catch (e) { root.dataset.state = 'failed'; tell(false, `The kept copy of ${item.fileName} could not be opened. ${readFailure(e)} Pick the file again.`); }
    finally {
      busy = false; asked.delete(key);
      if (loadedKey !== key && app.captured() && keyOf(app.captured()) === key) asked.add(key);   // none kept: do not ask again and again
    }
  }

  file.addEventListener('change', async () => {
    const f = file.files?.[0]; if (!f) return;
    root.dataset.state = 'reading'; delete root.dataset.restored; busy = true;
    try {
      const head = new Uint8Array(await f.slice(0, HEADER_BYTES).arrayBuffer());
      const r = await inspectSplat({ fileName: f.name, head, size: f.size, ksplat: true });
      if (!r.ok) { file.value = ''; return tell(false, r.message); }
      tell(true, `Loading ${r.message} Loading the splat renderer the first time (about 2.8 MB, from this site).`);
      const bytes = new Uint8Array(await f.arrayBuffer());
      await makeMesh(bytes, r);
      frameSplat();
      clearPicks();
      const flipped = file.dataset.flip === 'true'; delete file.dataset.flip;   // set by the Splat Viewer's "Open in my world"
      const up = file.dataset.up; delete file.dataset.up;   // set by View Maker for a place it made
      const old = app.captured();
      const same = old && old.fileName === r.fileName && old.format === r.format && old.count === r.count;
      const item = same ? { ...old, credit: { source: source.value, licence: licence.value } } : makeSplatItem({ fileName: r.fileName, format: r.format, count: r.count, credit: { source: source.value, licence: licence.value } });
      if (JSON.stringify(item) !== JSON.stringify(old)) { const done = app.setCaptured(!same && app.capturedProxy() ? setCapturedOp(item, null) : setCapturedOp(item)); if (!done.ok) { reconcile(); return tell(false, done.message); } }
      const stood = same ? '' : await standUp({ item, flipped, up });
      reconcile();
      root.splatKey = keyOf(item); root.splatFile = f; // the picked file itself, so the Layout Builder page can draw the same splat in this visit (nothing is stored or sent)
      everShown = true;
      const told = same ? `Loaded ${r.fileName} again; your saved scale (${item.scale}) and credit are kept.` : `Loaded ${r.fileName}: ${r.count.toLocaleString('en-US')} points, labelled captured. The size is a guess until you set the real scale below.${stood || ' Undo takes it back.'}`;
      tell(true, told);   // the scan is on screen: say so before the copy is written
      let kept = ' It is kept in this browser, so it comes back after a reload.';
      try { await keepSplat(keyOf(item), bytes); } catch (e) { kept = ` It could not be kept in this browser (${e.message}), so after a reload pick the file again.`; }
      root.dataset.kept = String(kept.startsWith(' It is'));
      root.dataset.state = 'ready';
      tell(true, told + kept);
    } catch (e) { root.dataset.state = 'failed'; tell(false, `Could not load that file. ${readFailure(e)}`); }
    finally { busy = false; }
  });

  pick.addEventListener('click', () => { clearPicks(); picking = 'scale'; reconcile(); tell(true, 'Click the first point on the captured place, then the second. Pick two points whose real distance you know (a doorway width, a wall).'); });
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
    const dot = new THREE.Mesh(new THREE.SphereGeometry(Math.max(camera.position.distanceTo(p) * 0.012, 0.002), 12, 8), new THREE.MeshBasicMaterial({ color: picking === 'level' ? 0x2dff8a : 0xff2d55, depthTest: false }));
    dot.position.copy(p); dot.renderOrder = 999; markers.add(dot);
    pickedSig = sig(app.captured());
    if (picking === 'level') {
      levelPts.push([p.x, p.y, p.z]); root.dataset.levelPicks = JSON.stringify(levelPts.map((q) => q.map((v) => Number(v.toFixed(5)))));
      if (levelPts.length >= MAX_CLICKS) picking = null;
      reconcile();
      return tell(true, levelPts.length < MIN_CLICKS ? `Ground point ${levelPts.length} set. Click ${MIN_CLICKS - levelPts.length} more on flat ground, spread apart.` : `${levelPts.length} ground points set. Click more, or press "Level from clicked points".`);
    }
    picks.push([p.x, p.y, p.z]);
    root.dataset[picks.length === 1 ? 'pickA' : 'pickB'] = picks[picks.length - 1].map((v) => v.toFixed(5)).join(',');
    if (picks.length === 1) return tell(true, 'First point set. Click the second point.');
    picking = null; measured = distance(picks[0], picks[1]); pickedScale = app.captured()?.scale ?? 1;
    root.dataset.measured = String(measured); measuredOut.textContent = `Measured ${measured.toFixed(3)} units as drawn now.`;
    apply.disabled = false; known.focus();
    tell(true, 'Two points set. Type their real distance in metres, then press Set real scale.');
  }, { capture: true });

  apply.addEventListener('click', () => {
    const item = app.captured();
    if (!item || picks.length < 2) return tell(false, 'Pick two points first.');
    const r = scaleFromDistance({ measured, known: Number(known.value), current: pickedScale ?? item.scale });
    if (!r.ok) return tell(false, r.message);
    const done = app.setCaptured(setCapturedOp(withScale({ ...item, scaleSet: true, knownMetres: Number(known.value) }, r.scale)));   // a levelled place keeps its ground at height 0
    if (!done.ok) return tell(false, done.message);
    clearPicks(); reconcile();
    tell(true, `Scale set to ${r.scale} so those two points are ${Number(known.value)} m apart. Pick the same two points again to check. Undo takes it back.`);
  });
  hide.addEventListener('change', () => {
    const item = app.captured(); if (!item) return;
    const done = app.setCaptured(setCapturedOp({ ...item, hidden: hide.checked }));
    tell(done.ok, done.ok ? (hide.checked ? 'Captured place hidden. Undo shows it again.' : 'Captured place shown.') : done.message);
  });
  whole.addEventListener('click', () => { frameSplat(); tell(true, 'All of the scan is in view. Drag to turn, scroll to move closer.'); });
  remove.addEventListener('click', () => { clearPicks(); picking = null; const done = app.setCaptured(setCapturedOp(null)); tell(done.ok, done.message); });

  // ---- levelling (src/splatlevel.mjs): one Undo step ----
  const setLevel = (r, how) => {
    const item = app.captured();
    if (!r.ok) return tell(false, r.message);
    const done = app.setCaptured(setCapturedOp({ ...item, ...r.patch }));
    if (!done.ok) return tell(false, done.message);
    clearPicks(); picking = null; reconcile();
    lvOut.textContent = how === 'points' ? `Levelled from ${r.info.points} points (tilt removed: ${r.info.tiltDegrees} degrees).` : `Levelled from the typed direction (ground height in the file: ${r.info.groundHeightInFile}).`;
    root.dataset.levelInfo = JSON.stringify(r.info);
    tell(true, `${how === 'points' ? `Levelled from ${r.info.points} clicked points (they were tilted ${r.info.tiltDegrees} degrees)` : 'Levelled from the typed up direction (the ground is the lowest 2% of the points along it)'}: the ground is at height 0. ${proxyIsCurrent(app.capturedProxy(), app.captured()) || !app.capturedProxy() ? '' : 'The collision proxy is now out of date; make it again. '}Undo takes it back.`);
  };
  lvPick.addEventListener('click', () => { clearPicks(); picking = 'level'; reconcile(); tell(true, `Click ${MIN_CLICKS} or more points on flat ground, spread apart (up to ${MAX_CLICKS}).`); });
  lvPoints.addEventListener('click', () => { const item = app.captured(); if (!item) return; setLevel(levelFromPoints({ item, points: levelPts }), 'points'); });
  lvUp.addEventListener('click', () => {
    const item = app.captured(); if (!item) return;
    const v = up.map((n) => (n.value.trim() === '' ? NaN : Number(n.value)));
    setLevel(levelFromUp({ item, up: v, centres }), 'up');
  });

  // ---- collision proxy (src/splatproxy.mjs): one Undo step ----
  proxyBtn.addEventListener('click', () => {
    const item = app.captured(); if (!item) return;
    const r = buildProxy({ centres, item, cell: Number(cell.value), mode: pmode.value, fileName: item.fileName });
    if (!r.ok) return tell(false, r.message);
    const done = app.setCaptured(setCapturedOp(item, r.terrain));
    if (!done.ok) return tell(false, done.message);
    root.dataset.proxyStats = JSON.stringify(r.stats); reconcile();
    tell(true, `Made a collision proxy: ${r.stats.size} x ${r.stats.size} points, cell ${r.stats.cell} m (${r.stats.extent} m across), from ${r.stats.used.toLocaleString('en-US')} points. ${r.stats.cells - r.stats.cellsFilled} of ${r.stats.cells} cells had no points: ${r.stats.cellsEmptyFilled} were filled from neighbours and ${r.stats.cellsUnknown} are a guess. Coarse: one height per cell. Undo takes it back.`);
  });
  proxyRemove.addEventListener('click', () => { const item = app.captured(); if (!item) return; const done = app.setCaptured(setCapturedOp(item, null)); reconcile(); tell(done.ok, done.ok ? 'Removed the collision proxy. Undo brings it back.' : done.message); });
  // ---- optional "From photos" section (src/splatjob.mjs). Shown ONLY while Settings > Advanced has it switched on AND an endpoint named SPLAT is saved. ----
  // It checks the photos on this device (size, sharpness) with the capture gate and shows the job it would send. There is NO send button: this page's content rules
  // do not allow the endpoint's address, and sending is not built (same decision as LTX). Nothing leaves the page, nothing is spent.
  const phFiles = el('input', { tip: 'Choose many photos of the same place.', id: 'photos-files', type: 'file', multiple: true, accept: 'image/jpeg,image/png' }); phFiles.setAttribute('aria-label', 'Photos of the place (JPEG or PNG)');
  const phIter = el('input', { tip: 'Set how long the 3D place is worked on.', id: 'photos-iterations', type: 'number', min: ITERATIONS.min, max: ITERATIONS.max, step: 1, value: ITERATIONS.default, style: 'min-width:0;width:6em' }); phIter.setAttribute('aria-label', 'Training steps');
  const phSide = el('input', { tip: 'Set the largest photo size to use.', id: 'photos-side', type: 'number', min: LONG_SIDE.min, max: LONG_SIDE.max, step: 1, value: LONG_SIDE.default, style: 'min-width:0;width:6em' }); phSide.setAttribute('aria-label', 'Longest side in pixels');
  const phMatch = el('select', { tip: 'Choose how photos are lined up with each other.', id: 'photos-matcher', style: 'min-width:0' }, ...MATCHERS.map((m) => el('option', { value: m, textContent: m, selected: m === DEFAULT_MATCHER }))); phMatch.setAttribute('aria-label', 'How photos are matched');
  const phProgress = el('p', { id: 'photos-progress', className: 'note', role: 'status' }); phProgress.setAttribute('aria-live', 'polite');
  const phGate = el('ul', { id: 'photos-gate' }); phGate.setAttribute('aria-label', 'Photo check');
  const phLines = el('ul', { id: 'photos-lines' }); phLines.setAttribute('aria-label', 'What the job would do');
  const phRequest = el('pre', { id: 'photos-request', style: 'white-space:pre-wrap;overflow-wrap:anywhere;max-width:100%;margin:0' });
  const photoBox = el('fieldset', { id: 'photos-box', className: 'panel', hidden: true }, el('legend', { textContent: 'From photos (needs your own GPU endpoint)' }),
    el('p', { className: 'note', textContent: `This optional section is for a GPU you rent yourself; the default route with no rented GPU is Brush, described above (the example in deploy/modal-splat/ is untested: nobody has run it, so the result, the time and the cost are all unknown). This section only CHECKS your photos on this device and SHOWS the job it would send to your endpoint "${SPLAT_ENDPOINT_NAME}". Sending is not built: nothing leaves this page and nothing is spent. Needs ${MIN_PHOTOS} to ${MAX_PHOTOS} JPEG or PNG photos. It measures size and sharpness only (the sharpness number is not calibrated); it does NOT look for people or for gaps between photos, so check those yourself. The scale of the result is not estimated: set it with two points afterwards.` }),
    el('div', { className: 'bar' }, el('label', { textContent: 'Photos ' }, phFiles), el('label', { textContent: 'Steps ' }, phIter), el('label', { textContent: 'Long side (px) ' }, phSide), el('label', { textContent: 'Matching ' }, phMatch)),
    phProgress, phGate, phLines, el('p', { className: 'note', textContent: 'The request below is all that would be sent as the job description; the photos themselves would go as one zip in a separate part, and file names stay on this device. No key is in it.' }), phRequest);
  root.append(photoBox);
  const syncPhotos = () => { const st = getSplatRuntime(); photoBox.hidden = st !== 'ready'; root.dataset.splat = st; if (st !== 'ready') { phFiles.value = ''; phGate.replaceChildren(); phLines.replaceChildren(); phRequest.textContent = ''; phProgress.textContent = ''; root.dataset.photosState = 'idle'; photoRun++; } };
  let photoRun = 0;
  document.addEventListener('syok-splat-changed', syncPhotos);

  async function measurePhoto(f) {
    const out = { name: f.name, bytes: f.size, width: 0, height: 0 };
    try {
      const bmp = await createImageBitmap(f);
      out.width = bmp.width; out.height = bmp.height;
      const sz = fitLongSide(bmp.width, bmp.height, 256);
      const c = document.createElement('canvas'); c.width = sz.width; c.height = sz.height;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bmp, 0, 0, sz.width, sz.height); if (bmp.close) bmp.close();
      const px = ctx.getImageData(0, 0, sz.width, sz.height).data, gray = new Float32Array(sz.width * sz.height);
      for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
      const b = laplacianVariance(gray, sz.width, sz.height); if (b !== null) out.blur = Math.round(b * 10) / 10;
    } catch { out.width = 0; out.height = 0; }
    return out;
  }
  async function checkPhotos() {
    const run = ++photoRun, files = [...(phFiles.files ?? [])];
    phGate.replaceChildren(); phLines.replaceChildren(); phRequest.textContent = ''; delete root.dataset.photosCount; root.dataset.photosState = 'reading';
    if (!files.length) { phProgress.textContent = ''; root.dataset.photosState = 'idle'; return; }
    let photos;
    if (files.length > MAX_PHOTOS) photos = files.map((f) => ({ name: f.name, bytes: f.size, width: 0, height: 0 }));   // not decoded: refused by count first
    else { photos = []; for (let i = 0; i < files.length; i++) { photos.push(await measurePhoto(files[i])); if (run !== photoRun) return; phProgress.textContent = `Checked ${i + 1} of ${files.length} photos on this device...`; } }
    const job = buildSplatJob({ photos, iterations: Number(phIter.value), maxLongSide: Number(phSide.value), matcher: phMatch.value });
    root.dataset.photosCount = String(files.length);
    const items = job.ok ? [...job.gate.problems.map((p) => `${p.severity === 'stop' ? 'STOP' : 'Note'}: ${p.message}`), ...job.gate.advice] : job.refusals.map((r) => `STOP: ${r.message}`);
    phGate.replaceChildren(...(items.length ? items : ['Nothing found by the checks this page can make.']).map((t) => el('li', { textContent: t })));
    phLines.replaceChildren(...describeJob(job).map((t) => el('li', { textContent: t })), el('li', { textContent: splatMissing('ready')[0] }));
    phRequest.textContent = job.ok ? JSON.stringify(job.request, null, 2) : 'No request: the checks above must pass first.';
    phProgress.textContent = job.ok ? `Checked ${files.length} photos on this device. Nothing was sent.` : `Checked ${files.length} photos on this device. Nothing was sent. Not ready.`;
    root.dataset.photosState = job.ok ? 'ready' : 'refused'; root.dataset.photosCost = job.estimate.text;
  }
  phFiles.addEventListener('change', checkPhotos);
  for (const n of [phIter, phSide, phMatch]) n.addEventListener('change', () => { if (phFiles.files?.length) checkPhotos(); });
  syncPhotos();
  root.dataset.label = 'none'; reconcile();
}
