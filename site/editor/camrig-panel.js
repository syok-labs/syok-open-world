// Camera feel: per camera, follow a person, handheld shake or a smooth gimbal. DOM only. The maths is in ./src/camrig.mjs (rigPose) and every
// change goes through app.setRig, so one change is one Undo step.
import { RIG_DEFAULTS, MAX_SMOOTHING_SECONDS, canFollow } from './src/camrig.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const select = (id, options, tip) => { const s = el('select', { id, tip }); for (const [value, textContent] of options) s.append(el('option', { value, textContent })); return s; };
const row = (label, input, ...after) => el('div', { className: 'camrig-row' }, el('label', { htmlFor: input.id, textContent: label }), input, ...after);
const slider = (id, tip) => el('input', { id, tip, type: 'range', min: 0, max: 1, step: 0.05 });
const out = (id) => el('output', { id: `${id}-value`, className: 'note' });

// mountCamrigPanel({ app, say }): mounts into #camrig-panel.
export function mountCamrigPanel({ app, say }) {
  const root = document.getElementById('camrig-panel');
  if (!root) return;
  const world = () => app.nlStore().getWorld();
  const camera = select('camrig-camera', [], 'Choose which camera these settings change.'), follow = select('camrig-follow', [], 'Choose a person, animal or vehicle for the camera to follow.');
  const size = select('camrig-size', [['wide', 'Wide'], ['medium', 'Medium'], ['closeup', 'Close-up']], 'Choose how close the camera frames the person.');
  const side = select('camrig-side', [['front', 'In front'], ['behind', 'Behind'], ['left', 'Their left'], ['right', 'Their right']], 'Choose which side of the person to film from.');
  const mode = select('camrig-mode', [['tripod', 'Tripod'], ['handheld', 'Handheld'], ['gimbal', 'Gimbal']], 'Choose a still, shaky or smooth camera.');
  const shake = slider('camrig-shake', 'Slide for a calmer or a shakier camera.'), speed = slider('camrig-speed', 'Slide to make the shaking slower or faster.'), smoothing = slider('camrig-smoothing', 'Slide to soften how the camera starts and stops.');
  const seed = el('input', { tip: 'Change this number to get a different shake.', id: 'camrig-seed', type: 'number', step: 1, min: 0, max: 999999 });
  const another = el('button', { tip: 'Tries a different shaking pattern.', id: 'camrig-newseed', type: 'button', textContent: 'New shake' });
  const shakeOut = out('camrig-shake'), speedOut = out('camrig-speed'), smoothOut = out('camrig-smoothing');
  const followBox = el('div', { id: 'camrig-follow-box' }, row('Shot size', size), row('Camera side', side),
    el('p', { className: 'note', textContent: 'Wide shows the whole body, medium waist up, close-up the head. The camera walks with them and keeps them in the middle. Extra keyframes still count: only the change from the first keyframe is added, so a keyframe 1 m higher lifts the camera 1 m.' }));
  const handBox = el('div', { id: 'camrig-hand-box' }, row('Shake strength', shake, shakeOut), row('Shake speed', speed, speedOut), row('Shake number', seed, another),
    el('p', { className: 'note', textContent: 'The same shake number gives exactly the same clip every time.' }));
  const gimbalBox = el('div', { id: 'camrig-gimbal-box' }, row('Smoothing', smoothing, smoothOut),
    el('p', { className: 'note', textContent: 'A gimbal is a steady hand-held mount. This softens the start, stop and turns between keyframes. More seconds is smoother.' }));
  const status = el('p', { id: 'camrig-status', className: 'note', role: 'status' });
  const form = el('div', { id: 'camrig-form' }, row('Camera', camera), row('Follow', follow), followBox, row('Camera feel', mode), el('p', { className: 'note', textContent: 'Tripod holds still, handheld shakes a little, gimbal glides.' }), handBox, gimbalBox);
  const empty = el('p', { id: 'camrig-empty', className: 'note', textContent: 'Add a camera first (Add camera, or Starter 3-camera shoot). Then choose how it moves here.' });
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Camera feel' }), empty, form, status));

  const cameras = () => world().layers.shoot.items.filter((i) => i.kind === 'camera');
  const people = () => world().layers.cast.items.filter((i) => canFollow(i.kind));
  const fill = (node, options, value) => {
    node.replaceChildren(...options.map(([v, textContent]) => el('option', { value: v, textContent })));
    node.value = options.some(([v]) => v === value) ? value : options[0]?.[0] ?? '';
  };
  const showValues = () => {
    shakeOut.textContent = `${Math.round(shake.value * 100)}%`; speedOut.textContent = `${Math.round(speed.value * 100)}%`;
    smoothOut.textContent = `${(smoothing.value * MAX_SMOOTHING_SECONDS).toFixed(2)} s`;
  };
  function refresh() {
    const cams = cameras(), who = people();
    empty.hidden = cams.length > 0; form.hidden = !cams.length;
    fill(camera, cams.map((c) => [c.id, c.name ?? c.id]), camera.value);
    const rig = { ...RIG_DEFAULTS, ...cams.find((c) => c.id === camera.value)?.rig };
    fill(follow, [['', 'Nobody'], ...who.map((p) => [p.id, p.name ?? p.id])], rig.follow ?? '');
    size.value = rig.size; side.value = rig.side; mode.value = rig.mode;
    shake.value = rig.shake; speed.value = rig.shakeSpeed; smoothing.value = rig.smoothing; seed.value = rig.seed;
    followBox.hidden = !follow.value; handBox.hidden = mode.value !== 'handheld'; gimbalBox.hidden = mode.value !== 'gimbal';
    showValues();
    root.dataset.rig = JSON.stringify(cams.find((c) => c.id === camera.value)?.rig ?? null);
  }
  // The controls -> the camera's rig. Only what differs from the defaults is kept; nothing left = no rig at all.
  function save() {
    const whole = Number(seed.value);
    const all = { size: size.value, side: side.value, mode: mode.value, shake: Number(shake.value), shakeSpeed: Number(speed.value), smoothing: Number(smoothing.value), seed: Number.isSafeInteger(whole) ? whole : RIG_DEFAULTS.seed };
    const rig = Object.fromEntries(Object.entries(all).filter(([k, v]) => v !== RIG_DEFAULTS[k]));
    if (follow.value) rig.follow = follow.value;
    const id = camera.value, before = cameras().find((c) => c.id === id)?.rig ?? null, next = Object.keys(rig).length ? rig : null;
    const plain = (r) => JSON.stringify(Object.entries(r ?? {}).sort());
    if (plain(before) === plain(next)) { refresh(); return; }   // nothing changed: no empty Undo step
    const focus = document.activeElement?.id;
    const result = app.setRig(id, next);
    status.textContent = result.message; status.dataset.ok = String(result.ok); say(result);
    refresh();
    if (focus && root.contains(document.getElementById(focus))) document.getElementById(focus).focus();
  }
  camera.addEventListener('change', () => { status.textContent = ''; refresh(); });
  for (const n of [follow, size, side, mode, shake, speed, smoothing, seed]) n.addEventListener('change', save);
  for (const n of [shake, speed, smoothing]) n.addEventListener('input', showValues);
  another.addEventListener('click', () => { seed.value = String((Number(seed.value) || 0) + 1); save(); });
  app.subscribe(refresh);
  refresh();
  root.dataset.mounted = 'true';
}
