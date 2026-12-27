// "Walk the camera down a street": the choices shown in the "Find a street" box once a street is picked, the typed sentence, and the preview that
// looks through the new camera. DOM only; the camera itself is worked out by ./src/streetcamera.mjs from the map already loaded (no request).
import { streetCamera, previewPose, findStreet } from './src/streetcamera.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
// The first road of the loaded map, as text: when it is gone or different, the street names no longer belong to what is in the world.
const mapMark = (world) => { for (const l of Object.values(world.layers)) { const it = l.items.find((i) => i.id === 'map-r-0'); if (it) return JSON.stringify(it); } return ''; };

export function mountStreetCamera({ app, say }) {
  let streets = [], mark = '', picked = null, made = null, view = null, running = null;
  const world = () => app.nlStore().getWorld();
  const select = (id, label, tip, options) => {
    const s = el('select', { id, tip }, ...options.map(([value, textContent]) => el('option', { value, textContent })));
    const l = el('label', { textContent: label }); l.append(s); return [s, l];
  };
  // one question only: how long. Everything else has a sensible start (walk, this way, look ahead) and can be said in words.
  const [length, lengthField] = select('street-length', 'Length', 'Choose a short clip or the whole street.', [['short', '15 seconds, ready for Make it real'], ['whole', 'Whole street']]);
  const hint = el('p', { id: 'street-walk-hint', className: 'note' });
  const title = el('p', { id: 'street-walk-title' });
  const make = el('button', { id: 'street-make', type: 'button', tip: 'Adds a camera that moves along this street.', textContent: 'Make the camera' });
  const play = el('button', { id: 'street-preview', type: 'button', tip: 'Shows the view from the new camera as it moves.', textContent: 'Preview it', hidden: true });
  const status = el('p', { id: 'street-walk-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const root = el('div', { id: 'street-walk', hidden: true }, title, el('div', { className: 'bar' }, lengthField), el('div', { className: 'bar' }, make, play), status, hint);
  root.setAttribute('role', 'group'); root.setAttribute('aria-labelledby', 'street-walk-title');
  document.getElementById('street-box')?.after(root);   // right under "Find a street"

  const show = (street) => { picked = street; root.hidden = !street; title.textContent = street ? `Walk the camera down ${street.name}` : ''; hint.textContent = street ? `To drive, start at the other end or look to one side, say so in the words box, for example: drive the camera down ${street.name} the other way, looking left.` : ''; };
  const answer = (r) => { status.textContent = r.message; status.dataset.ok = String(r.ok); say(r); return r; };

  function build(street, choices) {
    stop();
    if (mapMark(world()) !== mark) return answer({ ok: false, message: 'The loaded streets are no longer in this world. Press "Load this area" again. Nothing was changed.' });
    let r;
    try {
      r = streetCamera(world(), street, choices);
      if (r.ok) app.nlStore().apply(r.ops);   // one Undo step: the camera and its cut
    } catch (e) { r = { ok: false, message: `Could not make the camera: ${e.message}. Nothing was changed.` }; }
    made = r.ok ? r : null; play.hidden = !(made && view);
    return answer({ ok: r.ok, message: r.message });
  }

  // The typed sentence: the same as picking the street, setting the choices and pressing the button.
  function walk({ street: text, ...choices }) {
    if (!streets.length) return answer({ ok: false, message: 'First load a real area with "Load this area", then say it again. Nothing was changed.' });
    const found = findStreet(streets, text);
    if (!found.street) return answer({ ok: false, message: found.choices ? `Which street: ${found.choices.join(', ')}? Say the whole name. Nothing was changed.` : `There is no street called "${text}" in the loaded area. Nothing was changed.` });
    show(found.street);
    length.value = choices.length ?? 'short';
    return build(found.street, { ...choices, length: length.value });
  }

  // ---- preview: the 3D view follows the new camera in real time, then goes back to where it was ----
  function stop() {
    if (!running) return;
    const { back, hidden } = running; running = null;
    const { camera, controls, invalidate, host } = view;
    camera.position.copy(back.position); controls.target.copy(back.target); camera.fov = back.fov; camera.updateProjectionMatrix(); controls.update();
    for (const o of hidden) o.visible = true;
    delete host.dataset.streetPreview;
    play.textContent = 'Preview it'; play.setAttribute('aria-pressed', 'false'); invalidate();
  }
  function start() {
    const { scene, camera, controls, host } = view;
    if (!made || !previewPose(world(), made.cameraId, made.start)) { play.hidden = true; return answer({ ok: false, message: 'That camera is no longer in the world.' }); }
    const hidden = [];
    scene.traverse((o) => { if (o.userData.helper && o.visible) { o.visible = false; hidden.push(o); } });   // camera glyphs would be in the lens
    const run = running = { back: { position: camera.position.clone(), target: controls.target.clone(), fov: camera.fov }, hidden };
    play.textContent = 'Stop preview'; play.setAttribute('aria-pressed', 'true');
    host.scrollIntoView({ block: 'nearest' });
    const clip = made, t0 = performance.now();
    (function step(now) {
      if (running !== run) return;
      const t = clip.start + Math.max(0, now - t0) / 1000, p = previewPose(world(), clip.cameraId, Math.min(t, clip.end));
      if (!p || t >= clip.end) return stop();
      const scrub = document.getElementById('shoot-scrub');   // people and cars move on the same clock
      if (scrub) { scrub.value = String(t); scrub.dispatchEvent(new Event('input', { bubbles: true })); }
      camera.fov = p.vfov; camera.updateProjectionMatrix(); camera.position.set(...p.position); controls.target.set(...p.target); camera.lookAt(...p.target);
      host.dataset.streetPreview = [t, ...p.position].map((n) => Math.round(n * 100) / 100).join(',');
      view.invalidate();
      requestAnimationFrame(step);
    })(t0);
  }

  make.addEventListener('click', () => { if (picked) build(picked, { length: length.value }); });
  play.addEventListener('click', () => (running ? stop() : start()));
  document.addEventListener('syok:area-loaded', (ev) => {
    stop();
    streets = Array.isArray(ev.detail?.streets) ? ev.detail.streets : []; mark = mapMark(world()); made = null; play.hidden = true; status.textContent = ''; show(null);
  });
  document.addEventListener('syok:fly-to', (ev) => {
    const s = streets.find((x) => x.name === ev.detail?.name);
    if (!s) return;
    stop(); made = null; play.hidden = true; status.textContent = ''; show(s);
  });

  return {
    walk,
    useView(v) { view = v; for (const type of ['pointerdown', 'wheel']) v.host.addEventListener(type, stop, { passive: true }); },
  };
}
