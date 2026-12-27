// Play (browser layer): walk the scene at eye height, with the keys and the mouse, or on-screen arrows. The walking itself is
// ./src/play.mjs, on the same library as falling and colliding (loaded on first use). While you play, people, crowds, animals and vehicles
// follow their routes, flags, trees, weather and effects move, and loose things can be pushed, picked up and put down. Playing never changes
// the saved world; only the "Keep it like this" button does, as one Undo step.
import * as THREE from 'three';
import { createWalk, freeStart, castSolids, castPlaces, EYE } from './src/play.mjs';
import { turnVector } from './src/motion.mjs';

const TURN = 1.8, LOOK = 0.005, TILT = 1.2; // radians a second, radians a pixel, the most the head tips
const KEYS = { w: 'ahead', arrowup: 'ahead', s: 'back', arrowdown: 'back', a: 'left', d: 'right', arrowleft: 'turnleft', arrowright: 'turnright' };
export const NO_PLAY = 'Physics is not available in this browser, so Play is off.';
const HELP = {
  keys: 'Walk: W S or up and down. Side step: A D. Turn: left and right, or drag.',
  touch: 'Walk: hold the arrows. Look around: drag on the picture.',
};

export function mountPlay({ app, scene, camera, controls, renderer, invalidate, say, groups }) {
  const root = document.documentElement, $ = (id) => document.getElementById(id);
  const open = $('view-play'), hud = $('play-hud'), leaveButton = $('play-leave'), canvas = renderer.domElement;
  const help = hud.querySelector('.play-help'), acts = hud.querySelector('.play-acts');
  // the two extra buttons are on the page only while they would do something
  const extra = (id, tip, text) => { const b = Object.assign(document.createElement('button'), { id, type: 'button', textContent: text }); b.dataset.tip = tip; return b; };
  const pickButton = extra('play-pick', 'Picks up the loose thing in front, or sets it down.', '');
  const keepButton = extra('play-keep', 'Saves where you moved things, as one Undo step.', 'Keep it like this');
  const keys = new Set(), pads = new Map(); // keys held, and fingers on the on-screen arrows
  let play = null, starting = false;
  // a finger, not a mouse: the help then names touch, not keys
  let touch = matchMedia('(hover: none), (pointer: coarse)').matches;
  window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && !touch) { touch = true; hints(); } }, true);
  const still = () => root.dataset.reduceMotion === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches;

  const down = (name) => keys.has(name) || [...pads.values()].includes(name);
  const show = () => {
    const [x, y, z] = play.walker.feet(), { yaw, pitch } = play;
    camera.position.set(x, y + EYE, z);
    controls.target.set(x - Math.sin(yaw) * Math.cos(pitch), y + EYE + Math.sin(pitch), z - Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(controls.target);
    root.dataset.play = JSON.stringify({ x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round(yaw * 100) / 100 });
    invalidate();
  };

  // every mesh of a loose thing is moved from where it was placed to where it is now (the same "rest" falling uses, so leaving puts it back)
  const turn = new THREE.Quaternion(), arm = new THREE.Vector3();
  const showThings = () => {
    const now = new Map(play.walker.things().map((t) => [`${t.layer}/${t.id}`, t]));
    for (const mesh of now.size ? groups().children : []) {
      const key = `${mesh.userData.layer}/${mesh.userData.id}`, t = now.get(key);
      if (!t) continue;
      const rest = mesh.userData.rest ?? (mesh.userData.rest = { position: mesh.position.clone(), turn: mesh.quaternion.clone() });
      const from = play.origins.get(key);
      turn.fromArray(t.turn);
      arm.set(rest.position.x - from[0], rest.position.y - from[1], rest.position.z - from[2]).applyQuaternion(turn);
      mesh.position.set(t.position[0] + arm.x, t.position[1] + arm.y, t.position[2] + arm.z);
      mesh.quaternion.copy(turn).multiply(rest.turn);
    }
    // lets a test read where the loose things are (the middle of each)
    root.dataset.playThings = JSON.stringify([...now.values()].map((t) => ({ id: t.id, carried: t.carried, position: t.position.map((v, i) => Math.round((v + turnVector(t.turn, [0, 0.4, 0])[i]) * 100) / 100) })));
  };

  // shows the extra buttons that would do something now; the help says what the keys or fingers do
  function hints() {
    if (!play) return;
    const held = play.walker.holding(), seen = held ? null : play.walker.reach(play.yaw);
    const canPick = !!held || !!(seen && !seen.big);
    const label = held ? `Put down the ${held.name}` : seen ? `Pick up the ${seen.name}` : '';
    if (canPick) { const text = touch ? label : `${label} (E)`; if (pickButton.textContent !== text) pickButton.textContent = text; if (!pickButton.isConnected) acts.prepend(pickButton); }
    else pickButton.remove();
    if (!keepButton.isConnected && play.walker.kept().length) acts.append(keepButton);
    let line = touch ? HELP.touch : HELP.keys;
    if (play.walker.count()) line += held || (seen && !seen.big) ? '' : seen ? ` The ${seen.name} is too big to lift: walk into it.` : ' Walk into loose things to push them.';
    else line += ' To push a crate or ball here, tick Loose on it first.';
    line += touch ? ' Leave goes back.' : ' Esc leaves.';
    if (help.textContent !== line) help.textContent = line;
  }

  const tick = (now) => {
    if (!play) return;
    const seconds = Math.min(0.25, Math.max(0, (now - play.last) / 1000)); play.last = now;
    play.clock += seconds;
    play.yaw += (Number(down('turnleft')) - Number(down('turnright'))) * TURN * seconds;
    const plan = scene.userData.playCast(play.clock);
    if (!still()) scene.userData.playMotion?.(play.clock); // flags, tree tops and swinging parts, unless motion is paused
    play.walker.advance({ forward: Number(down('ahead')) - Number(down('back')), strafe: Number(down('right')) - Number(down('left')), yaw: play.yaw, run: keys.has('shift') }, seconds, castPlaces(plan, play.clock));
    showThings(); show();
    if (now - play.hinted > 150) { play.hinted = now; hints(); }
    play.frame = requestAnimationFrame(tick);
  };

  function pickOrPut() {
    if (!play) return;
    const r = play.walker.holding() ? play.walker.put(play.yaw) : play.walker.pick(play.yaw);
    say(r); play.said = r.message;
    hints();
    if (!r.ok) help.textContent = r.message;
  }

  // the walk for the world as it is, from `at` (x, z) facing yaw; null when it cannot be made
  function walkFrom(lib, world, at, yaw, clock) {
    const plan = scene.userData.playCast(clock), solids = castSolids(plan), places = castPlaces(plan, clock);
    const others = solids.map((s) => ({ ...places.get(s.key), r: s.shape === 'capsule' ? s.size[0] : Math.max(s.size[0], s.size[2]) / 2 }));
    try {
      const walker = createWalk(lib, world, { ...freeStart(world, at.x, at.z, yaw, others), yaw }, { solids, places });
      const origins = new Map(walker.things().map((t) => [`${t.layer}/${t.id}`, t.position]));
      return { walker, origins, world: JSON.stringify(world) };
    } catch { return null; }
  }

  async function enter() {
    if (play || starting || scene.userData.recording) return;
    starting = true;
    let lib;
    try {
      lib = await app.physics.load();
      // a moving crowd must be walking person by person first, as for a recording
      if (lib) await scene.userData.walking?.crowdsReady(app.nlStore().getWorld(), scene.userData.refreshCast);
    } finally { starting = false; }
    if (!lib) return void say({ ok: false, message: NO_PLAY });
    const world = app.nlStore().getWorld();
    const view = { position: camera.position.clone(), target: controls.target.clone(), enabled: controls.enabled };
    scene.userData.stopPreview?.();
    scene.userData.poseMotion?.(0); // loose things are solid where they start, so they are shown there
    // start where the view looks, facing the way it looks; inside something solid, step back towards the eye
    const yaw = Math.atan2(view.position.x - view.target.x, view.position.z - view.target.z);
    const made = walkFrom(lib, world, view.target, yaw, 0);
    if (!made) { scene.userData.restoreCast?.(); return void say({ ok: false, message: 'This scene could not be made walkable, so Play is off.' }); }
    const hidden = [];
    scene.traverse((o) => { if (o.userData.helper && o.visible) hidden.push(o); });
    for (const o of hidden) o.visible = false;
    controls.enabled = false;
    // the editor draws no ground when there is no terrain; while playing there is one to walk on
    let floor = null;
    if (!(world.layers.ground.items ?? []).some((i) => i.kind === 'heightgrid')) {
      floor = new THREE.Group(); floor.userData.helper = true;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xcfcdc4 }));
      const lines = new THREE.GridHelper(400, 200, 0xaaa89f, 0xbab8af);
      plane.position.y = -0.02; lines.position.y = -0.01;
      floor.add(plane, lines); scene.add(floor);
    }
    play = { ...made, lib, yaw, pitch: 0, clock: 0, hinted: 0, last: performance.now(), view, hidden, floor, look: null };
    root.dataset.playing = 'true'; hud.hidden = false; acts.replaceChildren(); open.setAttribute('aria-pressed', 'true');
    window.dispatchEvent(new Event('resize')); // the view may now be bigger
    leaveButton.focus({ preventScroll: true });
    show(); showThings(); hints();
    play.frame = requestAnimationFrame(tick);
  }

  function leave({ kept = false } = {}) {
    if (!play) return;
    const was = play, moved = !kept && was.walker.kept().length; play = null;
    cancelAnimationFrame(was.frame);
    was.walker.dispose();
    for (const o of was.hidden) o.visible = true;
    if (was.floor) { scene.remove(was.floor); was.floor.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); }
    keys.clear(); pads.clear();
    delete root.dataset.playing; delete root.dataset.play; delete root.dataset.playThings; hud.hidden = true; open.setAttribute('aria-pressed', 'false');
    window.dispatchEvent(new Event('resize'));
    controls.enabled = was.view.enabled;
    camera.position.copy(was.view.position); controls.target.copy(was.view.target); camera.lookAt(controls.target);
    scene.userData.restoreCast?.(); // the cast and every loose thing go back to where the editor had them
    invalidate();
    open.focus({ preventScroll: true });
    if (moved) say({ ok: true, message: 'The things you moved are back where they were. In Play, press Keep it like this to keep them.' });
  }

  // "Keep it like this": the things that were moved stay where they lie, as one Undo step
  function keep() {
    if (!play) return;
    if (play.walker.holding()) {
      const r = play.walker.put(play.yaw);
      if (!r.ok) { say(r); help.textContent = r.message; return; }
    }
    const moved = play.walker.kept(), world = app.nlStore().getWorld(), ops = [];
    for (const m of moved) {
      const item = world.layers[m.layer].items.find((i) => i.id === m.id);
      if (!item) continue;
      ops.push({ op: 'move_item', layer: m.layer, id: m.id, position: m.position });
      if (Math.abs(m.rotationY - (item.rotationY ?? 0)) > 0.5) ops.push({ op: 'rotate_item', layer: m.layer, id: m.id, rotationY: m.rotationY });
      if (item.push) ops.push({ op: 'set_loose', layer: m.layer, id: m.id, loose: true, push: null }); // or a shot would knock it over again
    }
    leave({ kept: true });
    if (!ops.length) return void say({ ok: true, message: 'Nothing had moved, so nothing changed.' });
    const done = app.applyInternal(ops);
    say(done.ok ? { ok: true, message: `Kept ${moved.length} moved ${moved.length === 1 ? 'thing' : 'things'} where ${moved.length === 1 ? 'it lies' : 'they lie'}, standing upright. Undo puts ${moved.length === 1 ? 'it' : 'them'} back.` } : done);
  }

  // the world changed under a walk (a friend's edit, the phone camera): walk on in the new one, from the same spot
  app.subscribe(() => {
    if (!play || JSON.stringify(app.nlStore().getWorld()) === play.world) return;
    const [x, , z] = play.walker.feet(), made = walkFrom(play.lib, app.nlStore().getWorld(), { x, z }, play.yaw, play.clock);
    if (!made) return leave();
    play.walker.dispose();
    Object.assign(play, made);
  });

  open.addEventListener('click', () => (play ? leave() : enter()));
  leaveButton.addEventListener('click', () => leave());
  pickButton.addEventListener('click', pickOrPut);
  keepButton.addEventListener('click', keep);
  document.addEventListener('syok:route', () => leave());
  // while playing the keys walk, and nothing else on the page hears them (so no key deletes or undoes by accident)
  window.addEventListener('keydown', (e) => {
    if (!play) return;
    const k = String(e.key).toLowerCase();
    if (k === 'tab' || ((k === 'enter' || k === ' ') && hud.contains(e.target))) return;
    e.stopImmediatePropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (k === 'escape') return void leave();
    if (k === 'e') { if (!e.repeat) pickOrPut(); return; }
    if (k === 'shift') keys.add('shift');
    else if (Object.hasOwn(KEYS, k)) keys.add(KEYS[k]);
  }, true);
  window.addEventListener('keyup', (e) => { const k = String(e.key).toLowerCase(); keys.delete(k === 'shift' ? 'shift' : KEYS[k]); }, true);
  window.addEventListener('blur', () => { keys.clear(); pads.clear(); if (play) play.look = null; });

  // drag on the view to look around; the press never reaches the editor's own click-to-select or orbit
  window.addEventListener('pointerdown', (e) => {
    if (!play || e.target !== canvas) return;
    e.stopPropagation(); e.preventDefault();
    play.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }, true);
  window.addEventListener('pointermove', (e) => {
    const l = play?.look;
    if (!l || l.id !== e.pointerId) return;
    play.yaw -= (e.clientX - l.x) * LOOK;
    play.pitch = THREE.MathUtils.clamp(play.pitch - (e.clientY - l.y) * LOOK, -TILT, TILT);
    l.x = e.clientX; l.y = e.clientY;
  }, true);
  // a quick tap on an arrow is one clear step or turn, not a movement too small to see
  const TAP_MS = 450, since = new Map(), ends = new Map();
  const lift = (id) => {
    if (!pads.has(id)) return;
    const rest = TAP_MS - (performance.now() - since.get(id));
    if (rest > 0) ends.set(id, setTimeout(() => pads.delete(id), rest)); else pads.delete(id);
  };
  const release = (e) => { lift(e.pointerId); if (play?.look?.id === e.pointerId) play.look = null; };
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  for (const b of hud.querySelectorAll('button[data-walk]')) {
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); clearTimeout(ends.get(e.pointerId)); since.set(e.pointerId, performance.now()); pads.set(e.pointerId, b.dataset.walk); });
    // from the keyboard: holding Enter or Space on an arrow walks
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') keys.add(b.dataset.walk); });
    b.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') keys.delete(b.dataset.walk); });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  return { leave };
}
