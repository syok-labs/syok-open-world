// Play (browser layer): walk the scene at eye height, with the keys and the mouse, or on-screen arrows. The walking itself is
// ./src/play.mjs, on the same library as falling and colliding (loaded on first use). Nothing in the world is changed by playing.
import * as THREE from 'three';
import { createWalk, freeStart, EYE } from './src/play.mjs';

const TURN = 1.8, LOOK = 0.005, TILT = 1.2; // radians a second, radians a pixel, the most the head tips
const KEYS = { w: 'ahead', arrowup: 'ahead', s: 'back', arrowdown: 'back', a: 'left', d: 'right', arrowleft: 'turnleft', arrowright: 'turnright' };
export const NO_PLAY = 'Physics is not available in this browser, so Play is off.';

export function mountPlay({ app, scene, camera, controls, renderer, invalidate, say }) {
  const root = document.documentElement, $ = (id) => document.getElementById(id);
  const open = $('view-play'), hud = $('play-hud'), leaveButton = $('play-leave'), canvas = renderer.domElement;
  const keys = new Set(), pads = new Map(); // keys held, and fingers on the on-screen arrows
  let play = null, starting = false;

  const down = (name) => keys.has(name) || [...pads.values()].includes(name);
  const show = () => {
    const [x, y, z] = play.walker.feet(), { yaw, pitch } = play;
    camera.position.set(x, y + EYE, z);
    controls.target.set(x - Math.sin(yaw) * Math.cos(pitch), y + EYE + Math.sin(pitch), z - Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(controls.target);
    root.dataset.play = JSON.stringify({ x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round(yaw * 100) / 100 });
    invalidate();
  };
  const tick = (now) => {
    if (!play) return;
    const seconds = Math.min(0.25, Math.max(0, (now - play.last) / 1000)); play.last = now;
    play.yaw += (Number(down('turnleft')) - Number(down('turnright'))) * TURN * seconds;
    play.walker.advance({ forward: Number(down('ahead')) - Number(down('back')), strafe: Number(down('right')) - Number(down('left')), yaw: play.yaw, run: keys.has('shift') }, seconds);
    show();
    play.frame = requestAnimationFrame(tick);
  };

  async function enter() {
    if (play || starting) return;
    starting = true;
    let lib;
    try { lib = await app.physics.load(); } finally { starting = false; }
    if (!lib) return void say({ ok: false, message: NO_PLAY });
    const world = app.nlStore().getWorld();
    const view = { position: camera.position.clone(), target: controls.target.clone(), enabled: controls.enabled };
    // start where the view looks, facing the way it looks; inside something solid, step back towards the eye
    const yaw = Math.atan2(view.position.x - view.target.x, view.position.z - view.target.z);
    let walker;
    try { walker = createWalk(lib, world, { ...freeStart(world, view.target.x, view.target.z, yaw), yaw }); }
    catch { return void say({ ok: false, message: 'This scene could not be made walkable, so Play is off.' }); }
    scene.userData.poseMotion?.(0); // loose things are solid where they start, so they are shown there
    const hidden = scene.children.filter((o) => o.userData.helper && o.visible);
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
    play = { walker, yaw, pitch: 0, last: performance.now(), view, hidden, floor, look: null };
    root.dataset.playing = 'true'; hud.hidden = false; open.setAttribute('aria-pressed', 'true');
    window.dispatchEvent(new Event('resize')); // the view may now be bigger
    leaveButton.focus({ preventScroll: true });
    show();
    play.frame = requestAnimationFrame(tick);
  }

  function leave() {
    if (!play) return;
    const was = play; play = null;
    cancelAnimationFrame(was.frame);
    was.walker.dispose();
    for (const o of was.hidden) o.visible = true;
    if (was.floor) { scene.remove(was.floor); was.floor.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); }
    keys.clear(); pads.clear();
    delete root.dataset.playing; delete root.dataset.play; hud.hidden = true; open.setAttribute('aria-pressed', 'false');
    window.dispatchEvent(new Event('resize'));
    controls.enabled = was.view.enabled;
    camera.position.copy(was.view.position); controls.target.copy(was.view.target); camera.lookAt(controls.target);
    scene.userData.restoreCast?.();
    invalidate();
    open.focus({ preventScroll: true });
  }

  open.addEventListener('click', () => (play ? leave() : enter()));
  leaveButton.addEventListener('click', leave);
  document.addEventListener('syok:route', leave);
  // while playing the keys walk, and nothing else on the page hears them (so no key deletes or undoes by accident)
  window.addEventListener('keydown', (e) => {
    if (!play) return;
    const k = String(e.key).toLowerCase();
    if (k === 'tab' || ((k === 'enter' || k === ' ') && hud.contains(e.target))) return;
    e.stopImmediatePropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (k === 'escape') return void leave();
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
  const release = (e) => { pads.delete(e.pointerId); if (play?.look?.id === e.pointerId) play.look = null; };
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  for (const b of hud.querySelectorAll('button[data-walk]')) {
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); pads.set(e.pointerId, b.dataset.walk); });
    // from the keyboard: holding Enter or Space on an arrow walks
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') keys.add(b.dataset.walk); });
    b.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') keys.delete(b.dataset.walk); });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  return { leave };
}
