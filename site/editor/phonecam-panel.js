// Phone as the camera, the editor's side: show a code for the phone, turn the view as the phone turns, and record the move into the chosen
// camera's keyframes as ONE Undo step. The maths is in ./src/phonepose.mjs. The connection is opened only by window.SyokOpenWorldBridge.
import { rigPose, keyPose, RIG_DEFAULTS, MAX_SMOOTHING_SECONDS } from './src/camrig.mjs';
import { cleanPose, phoneCamera, steady, takeKeyframes, takeOps, MAX_TAKE_SECONDS, POSE_HZ } from './src/phonepose.mjs';
import { qrMatrix } from './src/qr.mjs';
import { checkRoom, checkFromPhone } from './src/livemsg.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const CLOSED = { idle: 'The phone link closed because nothing happened for a while.', expired: 'The phone link reached its time limit.', too_fast: 'The phone link was closed: too many messages.', replaced: 'The phone link was opened in another tab.' };

export function mountPhonecamPanel({ app, scene, camera: view, controls, say, invalidate }) {
  const root = document.getElementById('phonecam-panel');
  if (!root) return;
  const bridge = () => window.SyokOpenWorldBridge;
  const world = () => app.nlStore().getWorld();
  const cameras = () => world().layers.shoot.items.filter((i) => i.kind === 'camera');

  const status = el('p', { id: 'phonecam-status', className: 'note', role: 'status' });
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const pick = el('select', { tip: 'Choose which camera your phone will steer.', id: 'phonecam-camera' });
  const start = el('button', { tip: 'Shows a code so your phone can steer the camera.', id: 'phonecam-start', type: 'button', textContent: 'Use my phone as this camera' });
  const code = el('canvas', { id: 'phonecam-qr', width: 0, height: 0 }); code.setAttribute('aria-label', 'Code to scan with your phone'); code.setAttribute('role', 'img');
  const link = el('a', { tip: 'Opens the phone page on this device instead.', id: 'phonecam-link', target: '_blank', rel: 'noopener' });
  const short = el('p', { id: 'phonecam-code', className: 'note' });
  const record = el('button', { tip: 'Saves the phone\'s movements as camera motion.', id: 'phonecam-record', type: 'button', textContent: 'Record take', disabled: true });
  const recenter = el('button', { tip: 'Makes the way you hold the phone now the centre.', id: 'phonecam-recenter', type: 'button', textContent: 'Centre again', disabled: true });
  const stop = el('button', { tip: 'Ends the link with your phone.', id: 'phonecam-stop', type: 'button', textContent: 'Disconnect phone' });
  const signIn = el('a', { tip: 'Sign in first so your phone can connect.', id: 'phonecam-signin', textContent: 'Sign in to connect a phone', hidden: true });
  const box = el('div', { id: 'phonecam-box' }, el('p', { className: 'note', textContent: 'Scan with your phone camera, signed in to the same Syok account. Or open the link on the phone.' }),
    code, el('p', { className: 'note phonecam-url' }, link), short, el('div', { className: 'bar' }, record, recenter, stop));
  const empty = el('p', { id: 'phonecam-empty', className: 'note', textContent: 'Add a camera first. Then your phone can drive it.' });
  const form = el('div', {}, el('div', { className: 'camrig-row' }, el('label', { htmlFor: 'phonecam-camera', textContent: 'Camera' }), pick), start, signIn, box);
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Phone as camera' }),
    el('p', { className: 'note', textContent: 'The camera stays where it is, like on a tripod, and turns as you turn your phone. Slide a finger on the phone to move it. Record a take to keep the move.' }), empty, form, status));

  let room = null, connected = false, latest = null, centre = null, base = null, shown = null, shownAt = 0, take = null, saved = null;

  const chosen = () => cameras().find((c) => c.id === pick.value) ?? null;
  function refresh() {
    const cams = cameras(), value = pick.value;
    pick.replaceChildren(...cams.map((c) => el('option', { value: c.id, textContent: c.name ?? c.id })));
    pick.value = cams.some((c) => c.id === value) ? value : cams[0]?.id ?? '';
    empty.hidden = cams.length > 0; form.hidden = !cams.length;
    start.hidden = !!room; box.hidden = !room;
    record.disabled = !connected || !latest; recenter.disabled = record.disabled || !!take;
    record.textContent = take ? 'Stop and save the take' : 'Record take';
    pick.disabled = !!take;
    root.dataset.state = !room ? 'idle' : connected ? 'connected' : 'waiting';
  }
  const phone = (text) => room?.send({ m: { k: 'status', text, recording: !!take } });

  // ---- driving the view ----
  function hold() {   // remember the view, to give it back afterwards
    if (saved || !view) return;
    saved = { position: view.position.clone(), target: controls.target.clone(), fov: view.fov };
  }
  // looking from the camera's own place, its marker would fill the picture: hide that one while the phone drives
  let marked = null;
  function marker(id) {
    if (marked) marked.visible = true;
    marked = id ? scene?.getObjectByName(`camera-glyph-${id}`) ?? null : null;
    if (marked) marked.visible = false;
  }
  function release() {
    marker(null);
    if (!saved) return;
    view.position.copy(saved.position); controls.target.copy(saved.target); view.fov = saved.fov; view.updateProjectionMatrix(); controls.update(); saved = null;
    invalidate?.();
  }
  function recentre() {
    const cam = chosen();
    if (!cam || !latest) return;
    const k = keyPose(cam, 0);
    base = { position: k.position, target: k.target, focalLength: k.focalLength };
    centre = latest; shown = null;
  }
  function drive() {
    const cam = chosen();
    if (!cam || !latest) return;
    if (!base) recentre();
    const raw = phoneCamera(base, centre, latest), now = performance.now() / 1000;
    const rig = cam.rig ?? {};
    shown = steady(shown, raw, now - shownAt, rig.mode === 'gimbal' ? (rig.smoothing ?? RIG_DEFAULTS.smoothing) * MAX_SMOOTHING_SECONDS : 0);
    shownAt = now;
    if (take) take.samples.push({ t: now - take.from, ...raw });
    if (!view) return;
    hold();
    marker(cam.id);
    // the camera's own feel (handheld shake) on top of the phone's aim, as the recorded clip will have it
    const live = rigPose({ ...cam, keyframes: [{ t: 0, ...shown }], rig: cam.rig ? { ...cam.rig, follow: undefined, mode: cam.rig.mode === 'gimbal' ? 'tripod' : cam.rig.mode } : undefined }, null, take ? now - take.from : now);
    view.position.set(...live.position); controls.target.set(...live.target); view.fov = live.vfov; view.updateProjectionMatrix(); controls.update();
    root.dataset.pose = [...live.position, ...live.target].map((n) => Math.round(n * 100) / 100).join(',');
    invalidate?.();
  }

  // ---- a take ----
  const length = () => Math.min(world().layers.shoot.duration ?? 10, MAX_TAKE_SECONDS);
  let timer = null;
  function startTake() {
    const cam = chosen();
    if (!cam || !latest) return;
    if (cam.rig?.follow) { tell(false, 'This camera follows a person. Set "Follow a person" to Nobody first, then record.'); phone(status.textContent); return; }
    recentre();
    take = { from: performance.now() / 1000, seconds: length(), samples: [], id: cam.id };
    timer = setInterval(() => {   // the cast moves with the take, and it ends with the clip
      if (!take) return;
      const t = performance.now() / 1000 - take.from;
      scene?.userData.setCastTime?.(Math.min(t, take.seconds));
      drive();
      root.dataset.takeSeconds = t.toFixed(1);
      if (t >= take.seconds) endTake();
    }, 1000 / POSE_HZ);
    tell(true, `Recording. It stops by itself after ${take.seconds} seconds.`);
    refresh(); phone(status.textContent);
  }
  function endTake(save = true) {
    if (!take) return;
    clearInterval(timer);
    const { samples, seconds, id } = take; take = null;
    scene?.userData.restoreCast?.();
    const keys = takeKeyframes(samples, seconds);
    if (save && keys.length > 1) {
      const r = app.applyTake(takeOps(world(), id, keys));
      tell(r.ok, r.ok ? `Take saved: ${keys[keys.length - 1].t} seconds on ${chosen()?.name ?? id}. Undo takes it back.` : r.message);
      if (r.ok) root.dataset.take = String(keys.length);
    } else if (save) tell(false, 'That take was too short to keep.');
    shown = null; refresh(); phone(status.textContent);
  }

  // ---- the room ----
  function end(message) {
    endTake(false); room?.close(); room = null; connected = false; latest = null; centre = null; base = null;
    release(); delete root.dataset.pose; refresh();
    if (message) tell(false, message);
  }
  function onMessage(v) {
    if (checkRoom(v)) return;
    if (v.t === 'join' && v.id === 'p') { connected = true; latest = null; tell(true, 'Phone connected. Tap "Start" on it.'); refresh(); phone('Connected to the editor.'); }
    else if (v.t === 'leave' && v.id === 'p') { endTake(); connected = false; latest = null; release(); tell(false, 'The phone disconnected.'); refresh(); }
    else if (v.t === 'closed') end(Object.hasOwn(CLOSED, v.reason) ? CLOSED[v.reason] : 'The phone link closed.');
    else if (v.t === 'msg' && v.from === 'p' && !checkFromPhone(v.m)) {
      if (v.m.k === 'pose') {
        const pose = cleanPose(v.m);
        if (!pose) return;
        const first = !latest; latest = pose; connected = true;
        if (first) { recentre(); tell(true, 'Turn your phone to turn the camera.'); refresh(); }
        if (!take) drive();
      } else if (v.m.k === 'recenter' && !take) recentre();
      else if (v.m.k === 'rec') { if (v.m.on === true && !take) startTake(); else if (v.m.on !== true) endTake(); }
    }
  }
  function draw(url) {
    const m = qrMatrix(url), px = 4, side = (m.length + 8) * px;
    code.width = side; code.height = side;
    const g = code.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, side, side);
    g.fillStyle = '#1f1e1d';
    m.forEach((row, r) => row.forEach((dark, c) => { if (dark) g.fillRect((c + 4) * px, (r + 4) * px, px, px); }));
  }
  start.addEventListener('click', async () => {
    const b = bridge();
    signIn.hidden = true;
    if (!b?.signedIn?.()) { signIn.href = b?.signInUrl?.() ?? '#'; signIn.hidden = false; tell(false, 'Sign in to your Syok account first. The phone link runs on your own Worker.'); return; }
    start.disabled = true;
    try {
      const made = await b.api('/v1/owlive/rooms', { method: 'POST', body: JSON.stringify({ kind: 'phone' }) });
      room = b.openLive({ code: made.code, ticket: made.ticket, onMessage, onClose: () => end('The phone link was lost. Press the button to make a new one.') });
      if (!room) throw new Error('Your own Worker is not set up yet, so there is nowhere to make the link.');
      const url = new URL(`editor/phone.html#c=${made.code}`, location.href.split('#')[0]).href;
      link.href = url; link.textContent = url; short.textContent = `Code: ${made.code}`;
      try { draw(url); } catch { code.width = code.height = 0; }
      tell(true, 'Waiting for your phone...');
      refresh();
    } catch (e) { end(e.message); }
    start.disabled = false;
  });
  record.addEventListener('click', () => (take ? endTake() : startTake()));
  recenter.addEventListener('click', () => { recentre(); drive(); });
  stop.addEventListener('click', () => { room?.send({ t: 'close' }); end(''); tell(true, 'Phone disconnected.'); });
  pick.addEventListener('change', () => { base = null; shown = null; if (latest) drive(); });
  app.subscribe(() => { if (take) return; refresh(); if (saved) marker(chosen()?.id); });   // a redrawn marker stays hidden while driving
  window.addEventListener('pagehide', () => room?.close());
  refresh();
  root.dataset.mounted = 'true';
}
