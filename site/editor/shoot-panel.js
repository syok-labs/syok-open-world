// Shoot panel (browser layer): draws cast and cameras in the 3D view and lets you add, select, delete and edit them without typing JSON.
// Browser only: three.js and the DOM. All logic and every world change is in ./src/editor/shoot-panel.mjs and goes through
// store.apply (operations), so one click is one Undo step. Mounts into <div id="shoot-panel">.
//  - Cast: person = a small figure of simple shapes, each with its own look (./src/look.mjs; a `face` setting puts a real human head from the GNM model on it, see ./faces.js), vehicle = box with four wheels, crowd = figures like the people, each dressed differently, drawn together and laid out by generateCrowd.
//  - Cameras: small camera glyph with a frustum outline. Glyphs, route lines and waypoint markers sit in groups flagged
//    userData.helper, which recorder.js hides while it draws (the same rule it uses for lines and the grid). So do the name labels above people and the ring under the selected one. Cast is NOT hidden.
//  - The recorder calls scene.userData.setCastTime(t) before each frame so cast positions follow their routes; Preview uses the same function.
import * as THREE from 'three';
import { castList, cameraList, previewDuration, addCastOps, clearSpot, removeCastOps, buildCastPlan, poseAt, routeOf, addWaypointOps, removeLastWaypointOps, clearRouteOps, setSpeedOps, DEFAULT_SPEED, MAX_CROWD, MAX_SPEED, MAX_POINTS, addCameraOps, removeCameraOps, keyframeOps, cameraViews, cutRows, cutOps, MAX_DURATION } from './src/editor/shoot-panel.mjs';
import { isAnimalKind } from './src/kinds-animals.mjs';
import { BUILDS, BOTTOMS, HEADS, CARRIES, MIN_HEIGHT, MAX_HEIGHT, FIGURE_HEIGHT } from './src/look.mjs';
import { createWorldDraw, CAST_COLOURS } from './src/worlddraw.mjs';

import { checkShots, summarise } from './src/shotcheck.mjs';
import { places } from './src/director.mjs';
import { walkWarnings } from './src/navmesh.mjs';
import { createPersonStore } from './person-cast.js';
import { personPickBox } from './person-pick.js';
import { createActPanel } from './act-panel.js';
import { addFacePersonOps, BODY_HEIGHT, NECK_Y, HEAD_CENTRE } from './src/face.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const field = (label, input) => { const l = el('label', { textContent: label }); l.append(input); return l; };
const num = (id, label, tip, props) => ({ input: el('input', { id, tip, type: 'number', ...props }), label });
const SELECTED = CAST_COLOURS.selected, CAMERA = 0xff00ff;
const deg = Math.PI / 180;
const markerGeo = new THREE.SphereGeometry(0.2, 8, 6), ringGeo = new THREE.RingGeometry(0.38, 0.46, 32).rotateX(-Math.PI / 2);

export function mountShootPanel({ app, scene, camera, controls, renderer, host, say, faces = null }) {
  const root = document.getElementById('shoot-panel');
  if (!root) return;
  const world = () => app.nlStore().getWorld();
  const status = el('p', { id: 'shoot-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const run = (ops, message) => {
    try { app.nlStore().apply(ops); tell(true, [message, app.takeRouteNote()].filter(Boolean).join(' ')); return true; }
    catch (e) { tell(false, e.message.replace(/^operation \d+: /, '')); return false; }
  };

  // ---- state ----
  let selected = null;            // { type: 'cast' | 'camera', id }
  let plan = [], routeMode = false, t = 0, playing = false, last = 0;
  const acting = createActPanel({ app, tell, time: () => t });   // "What should this person do?"

  // ---- panel DOM ----
  const crowdCount = el('input', { tip: 'Set how many people the next crowd has.', id: 'shoot-crowd-count', type: 'number', min: 1, max: MAX_CROWD, step: 1, value: 10 });
  const btn = (id, text, tip, extra = {}) => el('button', { id, tip, type: 'button', textContent: text, ...extra });
  const addPerson = btn('shoot-add-person', 'Add person', 'Puts a new person into the scene.'), addVehicle = btn('shoot-add-vehicle', 'Add vehicle', 'Puts a new car into the scene.');
  const addCrowd = btn('shoot-add-crowd', 'Add crowd', 'Puts a group of people into the scene.'), addCam = btn('shoot-add-camera', 'Add camera', 'Puts a new film camera into the scene.');
  const addFace = btn('shoot-add-person-face', 'Add person with a face', 'Puts in a person with a real-looking head.', { hidden: !faces });
  const list = el('ul', { id: 'shoot-list', className: 'shoot-list' }); list.setAttribute('aria-label', 'Cast and cameras');
  const names = el('input', { tip: 'Shows or hides name labels over people and places.', id: 'shoot-names', type: 'checkbox', checked: true });
  const detail = el('div', { id: 'shoot-detail' });
  const play = btn('shoot-play', 'Play preview', 'Starts or pauses a preview of the movement.');
  const scrub = el('input', { tip: 'Slide to look at another moment of the preview.', id: 'shoot-scrub', type: 'range', min: 0, max: 10, step: 0.01, value: 0 }); scrub.setAttribute('aria-label', 'Preview time in seconds');
  const timeText = el('span', { id: 'shoot-time', className: 'note', textContent: '0.00 s' });
  const cutBox = el('div', { id: 'shoot-cuts' });
  const checkBtn = btn('shoot-check', 'Check shots', 'Finds filming problems before you spend any money.');
  const checkList = el('ul', { id: 'shoot-check-results', className: 'shoot-list' }); checkList.setAttribute('aria-label', 'Shot check results'); checkList.setAttribute('aria-live', 'polite');
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Shoot: cast and cameras' }),
    el('div', { className: 'bar' }, addPerson, addFace, addVehicle, field('Crowd size (1 to 60)', crowdCount), addCrowd, addCam),
    el('p', { id: 'shoot-face-note', className: 'note', hidden: !faces, textContent: 'A person with a face gets a real human head (Google GNM Head, Apache-2.0). The first one downloads about 32 MB, once; nothing is downloaded before that. Change it by typing, for example: give face-1 a happy expression.' }),
    list, el('div', { className: 'bar' }, field('Show names above people and places (never in recordings)', names)), detail,
    el('div', { className: 'bar' }, play, field('Preview time', scrub), timeText), cutBox, el('div', { className: 'bar' }, checkBtn, el('span', { className: 'note', textContent: 'Looks for problems before you pay for a video: a camera inside a building or through a wall, a subject too small, action no camera sees.' })), checkList, status));
  list.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const w = world(), { type, id } = b.dataset;
    if (b.dataset.act === 'select') { selected = { type, id }; routeMode = false; refresh(); return; }
    if (b.dataset.act === 'delete') {
      try { run(type === 'cast' ? removeCastOps(w, id) : removeCameraOps(w, id), `Deleted ${id}. Undo brings it back.`); } catch (err) { tell(false, err.message); }
    }
  });

  // ---- 3D: cast ----
  const draw = createWorldDraw(THREE); // the same drawing code View Maker uses
  // people drawn as the user's own 3D models: the view is made again when one has loaded (not while recording, which waits first)
  const models = createPersonStore(() => { if (!scene.userData.recording) refresh(); });
  scene.userData.peopleReady = async () => { await models.ready(plan); if (plan.some((e) => e.model)) { drawCast(); placeCast(t); } };
  document.addEventListener('syok:library', () => { if (models.retry() && !scene.userData.recording) refresh(); });
  const castGroup = new THREE.Group(), helperGroup = new THREE.Group();
  helperGroup.userData.helper = true;
  scene.add(castGroup, helperGroup);
  const disposables = [];
  const own = (m) => { disposables.push(m); return m; };
  let objs = new Map(); // cast id -> { entry, object, kind }

  // ---- names above people: helpers, so the recorder and its depth range leave them out ----
  const labelGroup = new THREE.Group(); labelGroup.userData.helper = true; labelGroup.userData.viewTool = true; scene.add(labelGroup);
  function nameLabel(text) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), font = '600 44px system-ui, sans-serif';
    const short = text.length > 24 ? `${text.slice(0, 23)}…` : text;
    g.font = font; c.width = Math.ceil(g.measureText(short).width) + 36; c.height = 64;
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(16,16,24,0.78)'; g.beginPath(); g.roundRect(0, 0, c.width, c.height, 18); g.fill();
    g.fillStyle = '#ffffff'; g.fillText(short, c.width / 2, c.height / 2 + 2);
    const map = own(new THREE.CanvasTexture(c)); map.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(own(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, toneMapped: false, fog: false })));
    s.material.allowOverride = false; // "Show original" paints every shape one plain colour; a name stays a name
    s.scale.set((0.17 * c.width) / c.height, 0.17, 1); s.renderOrder = 10; s.userData.helper = true;
    return s;
  }
  const noteLabels = () => { root.dataset.placeLabels = names.checked ? JSON.stringify(placeLabels) : '[]'; };
  let placeLabels = [];
  names.addEventListener('change', () => { labelGroup.visible = names.checked; noteLabels(); });
  function drawCast() {
    for (const o of objs.values()) castGroup.remove(o.object);
    while (disposables.length) disposables.pop().dispose();
    objs = new Map(); labelGroup.clear();
    models.keep(plan);
    if (faces?.state() === 'idle' && plan.some((e) => e.face)) faces.ensure(); // heads are boxes until the model has loaded
    for (const e of plan) {
      const sel = selected?.type === 'cast' && selected.id === e.id;
      // a person keeps their colours while being dressed, with a ring on the ground; a vehicle or crowd turns the selected colour
      const { object, rig } = draw.castObject(e, { own, faces, selected: sel, models });
      let name = null;
      if (e.kind === 'person' || e.height) { // people, and anything else in the cast that states its height (animals)
        name = nameLabel(e.name || e.id); labelGroup.add(name);
        if (sel) {
          const ring = new THREE.Mesh(ringGeo, own(new THREE.MeshBasicMaterial({ color: SELECTED }))); ring.userData.helper = true; ring.position.y = 0.02; object.add(ring);
        }
      }
      object.userData.castId = e.id;
      castGroup.add(object); objs.set(e.id, { entry: e, object, rig, name });
    }
    drawPlaceNames();
  }
  // The names people gave to places, above the top of each, in the same bubbles (and behind the same switch) as people's names.
  const PLACE_LABEL = 8; // a place is looked at from much further off than a face, so its bubble is bigger
  function drawPlaceNames() {
    const w = world(); placeLabels = [];
    if (['ground', 'build'].some((l) => w.layers[l].items.some((it) => it.name))) for (const p of places(w)) {
      if (!p.item.name) continue;
      const s = nameLabel(p.item.name); s.scale.multiplyScalar(PLACE_LABEL); s.position.set(p.at[0], p.item.position[1] + p.box.h + 0.6, p.at[1]); labelGroup.add(s); placeLabels.push(p.item.name);
    }
    noteLabels();
  }
  let heads = {};   // where the head of each person posed by a movement is, in metres, so a test can see what they are doing
  function placeCast(time) {
    let posed = false;
    heads = {};
    const swung = {}, stepped = {}, worn = {}, seated = {};
    for (const { entry: e, object, rig, name } of objs.values()) {
      const { position, anim, sway, gait, head, feet } = draw.poseCast(e, object, rig, time);
      if (e.model) worn[e.id] = { state: models.get(e).state, ...(feet ? { feet: feet.map((v) => Math.round(v * 1000) / 1000) } : {}) };
      if (gait) stepped[e.id] = gait;
      if (head) heads[e.id] = head.map((v) => Math.round(v * 1000) / 1000);
      if (sway) swung[e.id] = sway;
      if (e.seats) { const p = poseAt(e, time); seated[e.id] = [...position.map((v) => Math.round(v * 1000) / 1000), Math.round((((p.heading % 360) + 360) % 360) * 10) / 10]; }
      if (e.walk) root.dataset.crowd = JSON.stringify({ id: e.id, t: time, people: e.walk(time).map((c) => [Math.round(c.x * 100) / 100, Math.round(c.z * 100) / 100]) });
      if (!name) continue;
      if (e.kind === 'person' && !posed) { posed = true; root.dataset.pose = JSON.stringify({ id: e.id, t: time, ...anim }); } // first person only: lets a test read the pose
      if (head) name.position.set(head[0], head[1] + 0.52 * object.scale.y, head[2]);   // sitting or lying down, the name stays over the head
      else name.position.set(position[0], position[1] + (e.kind === 'person' ? (FIGURE_HEIGHT + 0.32) * object.scale.y : (e.height + 0.25) * e.scale), position[2]);
    }
    root.dataset.acting = JSON.stringify({ t: time, items: heads });
    root.dataset.seated = JSON.stringify({ t: time, items: seated });   // people with a seat: where they stand (x, y, z) and the way they face
    root.dataset.own = JSON.stringify({ t: time, items: worn });   // people drawn as their own 3D model: loaded or not, and where the ankles are
    root.dataset.gait = JSON.stringify({ t: time, items: stepped });   // the same for animals' legs, wings and tails
    root.dataset.sway = JSON.stringify({ t: time, items: swung });   // lets a test read how far the loose parts have turned, in degrees
  }

  // ---- 3D: cameras, routes (helpers: hidden while recording) ----
  const frustum = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([[0, 0, 0], [-1, -1, 1], [0, 0, 0], [1, -1, 1], [0, 0, 0], [-1, 1, 1], [0, 0, 0], [1, 1, 1], [-1, -1, 1], [1, -1, 1], [1, -1, 1], [1, 1, 1], [1, 1, 1], [-1, 1, 1], [-1, 1, 1], [-1, -1, 1]].map((v) => new THREE.Vector3(...v))), new THREE.LineBasicMaterial({ color: CAMERA }));
  const bodyGeo = new THREE.BoxGeometry(0.5, 0.35, 0.4), lensGeo = new THREE.ConeGeometry(0.16, 0.3, 12).rotateX(Math.PI / 2).translate(0, 0, 0.3);
  let glyphs = new Map(), routeObjs = [];
  const FRUSTUM_LENGTH = 3;
  function drawHelpers() {
    for (const g of glyphs.values()) helperGroup.remove(g);
    for (const r of routeObjs) { helperGroup.remove(r); r.geometry?.dispose(); r.material?.dispose?.(); }
    while (helperGroup.children.length) helperGroup.remove(helperGroup.children[0]);
    glyphs = new Map(); routeObjs = [];
    const w = world();
    for (const c of cameraList(w)) {
      if (!c.keyframes.length) continue;
      const sel = selected?.type === 'camera' && selected.id === c.id, colour = sel ? SELECTED : CAMERA;
      const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: colour });
      g.add(new THREE.Mesh(bodyGeo, m), new THREE.Mesh(lensGeo, m));
      const f = frustum.clone(); f.material = new THREE.LineBasicMaterial({ color: colour }); g.add(f); g.userData.frustum = f;
      g.userData.helper = true; g.name = `camera-glyph-${c.id}`; helperGroup.add(g); glyphs.set(c.id, g);
    }
    for (const e of plan) {
      const r = routeOf(w, e.id); if (!r) continue;
      const sel = selected?.type === 'cast' && selected.id === e.id;
      const colour = sel ? SELECTED : 0xffffff;
      if (r.points.length > 1) { const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(r.points.map(([x, z]) => new THREE.Vector3(x, 0.05, z))), new THREE.LineBasicMaterial({ color: colour })); helperGroup.add(line); routeObjs.push(line); }
      r.points.forEach(([x, z]) => { const s = new THREE.Mesh(markerGeo, new THREE.MeshBasicMaterial({ color: colour })); s.position.set(x, 0.2, z); s.userData.helper = true; helperGroup.add(s); routeObjs.push(s); });
    }
  }
  const look = new THREE.Vector3();
  function placeCameras(time) {
    for (const v of cameraViews(world(), time)) {
      const g = glyphs.get(v.id); if (!g) continue;
      g.position.set(...v.position); look.set(...v.target); g.lookAt(look);
      const f = g.userData.frustum;
      f.scale.set(FRUSTUM_LENGTH * Math.tan((v.hfov * deg) / 2), FRUSTUM_LENGTH * Math.tan((v.vfov * deg) / 2), FRUSTUM_LENGTH);
    }
  }

  // ---- time: Preview and the recorder share one function ----
  const recorded = { calls: 0, times: new Set(), first: null, last: null };
  function showTime(time) { timeText.textContent = `${time.toFixed(2)} s`; scrub.value = String(time); }
  function applyPreview() { placeCast(t); placeCameras(t); scene.userData.poseMotion?.(t); showTime(t); }
  const actFrames = {};
  const swayFrames = {};   // the loose parts at each whole quarter second a recording drew, so a test can compare them with the preview
  scene.userData.setCastTime = (time) => { // recorder: cast at the frame's time
    placeCast(time);
    if (Number.isInteger(time * 4) && time <= 10) { swayFrames[time] = JSON.parse(root.dataset.sway).items; root.dataset.swayRender = JSON.stringify(swayFrames); actFrames[time] = heads; root.dataset.actingRender = JSON.stringify(actFrames); }
    scene.userData.poseMotion?.(time);
    recorded.calls++; recorded.times.add(time);
    const m = plan[0]; if (m) { const p = poseAt(m, time).position; recorded.first ??= { id: m.id, position: p }; recorded.last = { id: m.id, position: p }; }
    root.dataset.castRender = JSON.stringify({ calls: recorded.calls, distinctTimes: recorded.times.size, first: recorded.first, last: recorded.last });
  };
  scene.userData.restoreCast = () => { placeCast(t); scene.userData.poseMotion?.(t); };

  // ---- list and detail ----
  const label = (m) => m.name ?? m.id;
  function refreshList(w) {
    list.replaceChildren();
    const items = [...castList(w).map((m) => ({ type: 'cast', id: m.id, text: `${label(m)} (${isAnimalKind(m.kind) ? 'animal' : m.kind}${m.kind === 'crowd' ? `, ${m.count} people` : ''})` })), ...cameraList(w).map((c) => ({ type: 'camera', id: c.id, text: `${label(c)} (camera, ${c.keyframes.length} keyframe${c.keyframes.length === 1 ? '' : 's'})` }))];
    if (!items.length) list.append(el('li', { className: 'note', textContent: 'Nothing yet. Add a person, vehicle, crowd or camera.' }));
    for (const it of items) {
      const on = selected?.type === it.type && selected.id === it.id;
      const s = btn(`shoot-select-${it.id}`, it.text, `Chooses ${it.text} so you can change it.`, { ariaPressed: String(on) }); s.dataset.act = 'select'; s.dataset.type = it.type; s.dataset.id = it.id; s.setAttribute('aria-pressed', String(on));
      const d = btn(`shoot-delete-${it.id}`, 'Delete', `Removes ${it.text} from the scene.`, { title: `Delete ${it.text}` }); d.dataset.act = 'delete'; d.dataset.type = it.type; d.dataset.id = it.id; d.setAttribute('aria-label', `Delete ${it.text}`);
      list.append(el('li', { className: 'bar' }, s, d));
    }
  }
  // Look of a person: one change = one set_look = one Undo step. The fields show what is drawn, whether the user chose it or it came from the id.
  const WORDS = { short_hair: 'Short hair', long_hair: 'Long hair', bun: 'Hair in a bun', big_hair: 'Big hair', bald: 'Bald', cap: 'Cap', sun_hat: 'Sun hat', round_cap: 'Round cap', headscarf: 'Headscarf', guitar_case: 'Guitar case', none: 'Nothing' };
  const words = (v) => WORDS[v] ?? v[0].toUpperCase() + v.slice(1);
  function lookBox(m) {
    const { look } = plan.find((e) => e.id === m.id), real = !!m.face;
    const set = (name, value) => { const r = app.setLook(m.id, name, value); tell(r.ok, r.message); if (!r.ok) refresh(); };
    const input = (name, tip, props) => { const i = el('input', { tip, id: `shoot-look-${name}`, value: look[name], ...props }); i.addEventListener('change', () => set(name, props.type === 'number' ? (i.value === '' ? null : Number(i.value)) : i.value)); return i; };
    const select = (name, tip, values) => { const n = el('select', { tip, id: `shoot-look-${name}` }, ...values.map((v) => el('option', { value: v, textContent: words(v) }))); n.value = look[name]; n.addEventListener('change', () => set(name, n.value)); return n; };
    const reset = btn('shoot-look-clear', 'Automatic look', 'Lets the editor choose this look again.', { disabled: !m.look }); reset.addEventListener('click', () => set('clear'));
    const hair = [field('Hair or hat', select('head', 'Choose the hair style or hat.', HEADS)), field('Hair or hat colour', input('headColour', 'Pick the colour of the hair or hat.', { type: 'color' }))];
    return el('fieldset', { className: 'panel' }, el('legend', { textContent: `Look of ${label(m)}` }),
      el('div', { className: 'bar' }, field('Height (metres)', input('height', 'Set how tall this person is.', { type: 'number', min: MIN_HEIGHT, max: MAX_HEIGHT, step: 0.01, value: Math.round(look.height * 100) / 100 })), field('Build', select('build', 'Choose a slim or heavy body shape.', BUILDS)), field('Skin', input('skin', 'Pick the skin colour.', { type: 'color', disabled: !!m.face?.skin }))),
      el('div', { className: 'bar' }, field('Top colour', input('top', 'Pick the colour of the top.', { type: 'color' })), field('Lower body', select('bottom', 'Choose trousers, a skirt or shorts.', BOTTOMS)), field('Lower body colour', input('bottomColour', 'Pick the colour of the legs or skirt.', { type: 'color' }))),
      el('div', { className: 'bar' }, ...(real ? [] : hair), field('Carries', select('carry', 'Choose what this person holds.', CARRIES)), reset),
      el('p', { className: 'note', textContent: `Everyone gets their own look automatically. Change what you like; the rest stays.${real ? ' This person has a real head, so hair and hats are not drawn.' : ''}` }));
  }
  function refreshDetail(w) {
    const focus = detail.contains(document.activeElement) ? document.activeElement.id : null;
    drawDetail(w);
    if (focus) document.getElementById(focus)?.focus(); // the fields are rebuilt after a change; keep the keyboard where it was
  }
  function drawDetail(w) {
    detail.replaceChildren();
    if (!selected) { detail.append(el('p', { className: 'note', textContent: 'Select a cast member or camera to edit its route or keyframes.' })); return; }
    if (selected.type === 'cast') {
      const m = castList(w).find((x) => x.id === selected.id); if (!m) return;
      const r = routeOf(w, m.id), n = r ? r.points.length : 0;
      const speed = num('shoot-speed', 'Speed (metres per second)', 'Set how fast they walk the route.', { min: 0.1, max: MAX_SPEED, step: 0.1, value: r ? r.speed : DEFAULT_SPEED });
      const x = num('shoot-wp-x', 'Waypoint X (metres)', 'Set how far left or right the next point is.', { step: 0.5, value: 0 }), z = num('shoot-wp-z', 'Waypoint Z (metres)', 'Set how far forward or back the point is.', { step: 0.5, value: 0 });
      const draw = btn('shoot-route-draw', routeMode ? 'Stop drawing route' : 'Draw route on the ground', 'Click on the ground to show where they walk.', { ariaPressed: String(routeMode) }); draw.setAttribute('aria-pressed', String(routeMode));
      const addWp = btn('shoot-wp-add', 'Add waypoint', 'Adds the typed spot to the walking route.'), undoWp = btn('shoot-wp-remove', 'Remove last waypoint', 'Takes away the newest point of the route.', { disabled: n === 0 }), clear = btn('shoot-route-clear', 'Clear route', 'Removes the whole walking route.', { disabled: n === 0 });
      draw.addEventListener('click', () => { routeMode = !routeMode; renderer.domElement.style.cursor = routeMode ? 'crosshair' : ''; if (routeMode) tell(true, 'Click on the ground to add waypoints. Press the button again to stop.'); refresh(); });
      addWp.addEventListener('click', () => { try { run(addWaypointOps(world(), m.id, [Number(x.input.value), Number(z.input.value)]), 'Waypoint added.'); } catch (e) { tell(false, e.message); } });
      undoWp.addEventListener('click', () => { try { run(removeLastWaypointOps(world(), m.id), 'Last waypoint removed.'); } catch (e) { tell(false, e.message); } });
      clear.addEventListener('click', () => { try { run(clearRouteOps(world(), m.id), 'Route cleared.'); } catch (e) { tell(false, e.message); } });
      speed.input.addEventListener('change', () => { try { if (run(setSpeedOps(world(), m.id, Number(speed.input.value)), 'Speed changed.')) return; } catch (e) { tell(false, e.message); } refresh(); });
      const wait = num('shoot-start', 'Starts at (seconds)', 'Set how long they wait before walking.', { min: 0, max: MAX_DURATION, step: 0.5, value: r?.start ?? 0 });
      wait.input.disabled = !n;
      wait.input.addEventListener('change', () => { try { if (run(setSpeedOps(world(), m.id, r.speed, Number(wait.input.value)), 'Start time changed.')) return; } catch (e) { tell(false, e.message); } refresh(); });
      const info = el('p', { id: 'shoot-route-info', className: 'note', textContent: n === 0 ? `${label(m)} has no route. It stands still.` : n === 1 ? `${label(m)} has 1 waypoint. Add a second one and it ${m.kind === 'vehicle' ? 'drives' : 'walks'}.` : `${label(m)}${r.start ? ` waits until ${r.start} s, then` : ''} ${m.kind === 'vehicle' ? 'drives' : 'walks'} ${n} waypoints at ${r.speed} m/s, then stops at the last one.` });
      detail.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: `Route of ${label(m)}` }),
        el('div', { className: 'bar' }, field(speed.label, speed.input), field(wait.label, wait.input), draw), el('div', { className: 'bar' }, field(x.label, x.input), field(z.label, z.input), addWp, undoWp, clear), info));
      if (m.kind === 'person') detail.append(acting.box(m, plan.find((e) => e.id === m.id)), lookBox(m), personPickBox({ app, member: m, models, entry: plan.find((e) => e.id === m.id), tell }));
    } else {
      const c = cameraList(w).find((x) => x.id === selected.id); if (!c) return;
      const set = btn('shoot-keyframe', 'Set keyframe from current view', 'Saves where you are looking as this camera position.');
      set.addEventListener('click', () => {
        try { run(keyframeOps(world(), c.id, t, { position: camera.position.toArray(), target: controls.target.toArray() }), `Keyframe set for ${label(c)} at ${t.toFixed(2)} s from the current view.`); } catch (e) { tell(false, e.message); }
      });
      detail.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: `Keyframes of ${label(c)}` }),
        el('div', { className: 'bar' }, set), el('p', { id: 'shoot-keyframe-info', className: 'note', textContent: `Keyframes at: ${c.keyframes.map((k) => `${k.t} s`).join(', ') || 'none yet'}. Move the preview time, orbit the 3D view, then press the button. It is saved at the preview time.` })));
    }
  }
  // Cut list: one row per cut, plus a blank row for each camera that has none; checked by shoot.mjs when applied.
  function refreshCuts(w) {
    cutBox.replaceChildren();
    const rows = cutRows(w), names = new Map(cameraList(w).map((c) => [c.id, label(c)]));
    if (!names.size) { cutBox.append(el('p', { className: 'note', textContent: 'Cut list: add a camera first.' })); return; }
    const dur = num('shoot-duration', 'Clip length (seconds)', 'Set how many seconds the video lasts.', { min: 1, max: 600, step: 0.5, value: previewDuration(w) });
    const body = el('div', { id: 'shoot-cut-rows' });
    const inputs = rows.map((r, i) => {
      const s = el('input', { tip: 'Set when this camera comes on, in seconds.', id: `shoot-cut-start-${i}`, type: 'number', min: 0, step: 0.5, value: r.start ?? '' }), e = el('input', { tip: 'Set when this camera goes off, in seconds.', id: `shoot-cut-end-${i}`, type: 'number', min: 0, step: 0.5, value: r.end ?? '' });
      s.setAttribute('aria-label', `${names.get(r.camera)} cut start, seconds`); e.setAttribute('aria-label', `${names.get(r.camera)} cut end, seconds`);
      body.append(el('div', { className: 'bar' }, el('span', { textContent: names.get(r.camera) ?? r.camera }), field('Start (s)', s), field('End (s)', e)));
      return { camera: r.camera, s, e };
    });
    const apply = btn('shoot-cuts-apply', 'Apply cut list', 'Uses these times for switching between cameras.');
    apply.addEventListener('click', () => {
      try { run(cutOps(world(), inputs.map((x) => ({ camera: x.camera, start: x.s.value, end: x.e.value })), dur.input.value), 'Cut list updated.'); } catch (e) { tell(false, e.message); }
    });
    cutBox.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Cut list' }), el('div', { className: 'bar' }, field(dur.label, dur.input), apply), body,
      el('p', { className: 'note', textContent: 'Cuts must follow each other with no gap and no overlap, from 0 to the clip length. Leave both boxes empty for a camera that is not used.' })));
  }

  function refresh() {
    const w = world();
    if (selected && !(selected.type === 'cast' ? castList(w) : cameraList(w)).some((x) => x.id === selected.id)) { selected = null; routeMode = false; }
    plan = buildCastPlan(w);
    delete root.dataset.crowd;
    scene.userData.walking?.attachCrowds(w, plan, () => { if (!scene.userData.recording) refresh(); });   // moving crowds walk person by person
    scrub.max = String(previewDuration(w));
    t = Math.min(t, previewDuration(w));
    refreshList(w); refreshDetail(w); refreshCuts(w);
    drawCast(); drawHelpers();
    applyPreview();
    root.dataset.cast = String(plan.length); root.dataset.cameras = String(cameraList(w).length);
    renderer.domElement.style.cursor = routeMode ? 'crosshair' : '';
  }
  scene.userData.refreshCast = refresh;
  app.subscribe(() => { if (scene.userData.recording) return; refresh(); });

  // The model finished loading (or failed): draw the heads again. Not while recording, which draws from a fixed set of objects.
  faces?.on((st) => { if (st !== 'loading' && !scene.userData.recording) { drawCast(); placeCast(t); } });

  // ---- Check shots: the checks live in ./src/shotcheck.mjs; this only lists them ----
  checkBtn.addEventListener('click', () => {
    const results = [...checkShots(world(), { prepare: (p) => scene.userData.walking?.attachCrowds(world(), p, () => {}) }), ...walkWarnings(world())];
    checkList.replaceChildren(...results.map((r) => { const li = el('li', { className: 'note', textContent: `${r.level === 'block' ? 'Fix first' : 'Warning'}: ${r.message}` }); li.dataset.level = r.level; li.dataset.code = r.code; return li; }));
    root.dataset.checked = String(results.length);
    tell(!results.some((r) => r.level === 'block'), summarise(results));
  });

  // ---- add buttons: new things appear where the 3D view is looking ----
  const aim = () => [controls.target.x, controls.target.z];
  const addCast = (kind) => { try { const r = addCastOps(world(), kind, { at: aim(), count: Number(crowdCount.value) }); if (run(r.ops, `Added ${r.id}.`)) { selected = { type: 'cast', id: r.id }; refresh(); } } catch (e) { tell(false, e.message); } };
  addPerson.addEventListener('click', () => addCast('person'));
  addVehicle.addEventListener('click', () => addCast('vehicle'));
  addFace.addEventListener('click', () => {
    try {
      const r = addFacePersonOps(world(), { at: clearSpot(world(), aim()) });
      if (!run(r.ops, `Added ${r.id} with a face. The camera moved to look at it.`)) return;
      selected = { type: 'cast', id: r.id }; refresh();
      const m = plan.find((x) => x.id === r.id), c = [m.base.position[0], m.base.position[1] + (BODY_HEIGHT - NECK_Y + HEAD_CENTRE[1]) * m.scale, m.base.position[2]];
      controls.target.set(...c); camera.position.set(c[0] + 0.45 * m.scale, c[1] + 0.12 * m.scale, c[2] + 1.15 * m.scale); controls.update();
    } catch (e) { tell(false, e.message); }
  });
  addCrowd.addEventListener('click', () => addCast('crowd'));
  addCam.addEventListener('click', () => {
    try { const r = addCameraOps(world(), { position: camera.position.toArray(), target: controls.target.toArray() }); if (run(r.ops, `Added ${r.id} at the current view.`)) { selected = { type: 'camera', id: r.id }; refresh(); } } catch (e) { tell(false, e.message); }
  });

  // ---- click on the ground to add waypoints (a drag is an orbit, not a click) ----
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!routeMode || selected?.type !== 'cast' || !down || e.button !== 0 || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(ground, hit)) { tell(false, 'That click does not reach the ground. Look further down and try again.'); return; }
    try { run(addWaypointOps(world(), selected.id, [hit.x, hit.z]), `Waypoint added at ${hit.x.toFixed(1)}, ${hit.z.toFixed(1)}.`); } catch (err) { tell(false, err.message); }
  });

  // ---- preview ----
  scene.userData.previewPlaying = () => playing; // the view keeps drawing while the preview runs
  scene.userData.previewTime = () => (!document.documentElement.dataset.playing && (playing || t > 0) ? t : null); // effects show the moment the preview is at; in Play they run on their own
  // Play (play-panel.js): the preview stops, then everyone is placed at Play's own time. Returns the cast plan, for walking among them.
  scene.userData.stopPreview = () => { if (playing) play.click(); };
  scene.userData.playCast = (time) => { placeCast(time); return plan; };
  scrub.addEventListener('input', () => {
    t = Number(scrub.value); if (!scene.userData.recording) applyPreview();
    scene.userData.prepareMotion?.();   // loose things with no motion yet get it now
  });
  let preparing = false;
  play.addEventListener('click', async () => {
    if (preparing) return;
    const wait = playing ? null : scene.userData.prepareMotion?.();
    if (wait) { preparing = true; try { await wait; } finally { preparing = false; } t = 0; }   // new motion plays from its start
    playing = !playing; play.textContent = playing ? 'Pause preview' : 'Play preview'; play.setAttribute('aria-pressed', String(playing));
    if (playing) { last = performance.now(); requestAnimationFrame(tick); }
  });
  function tick(now) {
    if (!playing) return;
    if (!scene.userData.recording) { const d = previewDuration(world()); t = (t + (now - last) / 1000) % d; applyPreview(); }
    last = now; requestAnimationFrame(tick);
  }
  refresh();
}
