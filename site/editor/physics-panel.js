// Falling and colliding (browser layer). The physics library is loaded from this site's own folder the first time it is needed, never when
// the page opens. The motion of a shot is worked out once and written into the world as plain numbers (./src/motion.mjs), so Preview and the
// recorder play the same motion every time, also after a reload. The rules are in ./src/physics.mjs and ./src/falling.mjs.
import * as THREE from 'three';
import { bakeMotion } from './src/physics.mjs';
import { canBeLoose, currentMotion, looseItems, poseAt } from './src/motion.mjs';
import { FALL_WORDS, autoLoose } from './src/falling.mjs';
import { applyOperations } from './src/ops.mjs';
import { previewDuration } from './src/editor/shoot-panel.mjs';

const JOLT = '../vendor/jolt/jolt-physics.wasm.js';
export const NO_PHYSICS = 'Physics is not available in this browser, so loose things stay where they are.';
const BAKED = 'Worked out how the loose things move (Falling and colliding). Press Play preview to watch.';

export function mountPhysics({ app, say }) {
  const root = document.documentElement, $ = (id) => document.getElementById(id);
  let jolt = null, loading = null, cache = null, words = null;
  const world = () => app.nlStore().getWorld();

  const load = () => {
    loading ??= (async () => {
      try {
        const started = performance.now();
        const lib = await import(JOLT);
        jolt = await lib.default();
        root.dataset.physics = 'ready'; root.dataset.physicsMs = String(Math.round(performance.now() - started));
      } catch { jolt = null; loading = null; root.dataset.physics = 'unavailable'; }
      return jolt;
    })();
    return loading;
  };

  // The motion for the world as it is, worked out now. { ok, motion } or { ok: false, message }. load() first.
  const bake = (w) => {
    if (!jolt) return { ok: false, message: NO_PHYSICS };
    try {
      const started = performance.now(), r = bakeMotion(jolt, w, previewDuration(w));
      root.dataset.bakeMs = String(Math.round(performance.now() - started));
      return r;
    } catch { return { ok: false, message: 'The motion could not be worked out, so loose things stay where they are.' }; }
  };

  // The motion that belongs to the world as it is now, or null. Kept until the world changes.
  const current = () => {
    if (!cache) { const w = world(), m = currentMotion(w, previewDuration(w)); cache = { motion: m, tracks: new Map((m?.tracks ?? []).map((t) => [`${t.layer}/${t.id}`, t])), items: new Map(looseItems(w).map(({ layer, item }) => [`${layer}/${item.id}`, item])) }; }
    return cache;
  };
  const needed = () => { const w = world(); return looseItems(w).length > 0 && !currentMotion(w, previewDuration(w)); };
  // Makes sure a shot with loose things has its motion (one Undo step). Returns null when there is nothing to do, else a promise.
  const ensure = () => (needed() ? (async () => {
    await load();
    if (!needed()) return true;
    const r = bake(world());
    const done = r.ok ? app.applyInternal([{ op: 'set_motion', motion: r.motion }]) : r;
    say(done.ok ? { ok: true, message: BAKED } : done);
    return done.ok;
  })() : null);

  // ---- showing it: every mesh of a loose item is moved from where it was placed ----
  const turn = new THREE.Quaternion(), arm = new THREE.Vector3();
  const pose = (group, time) => {
    const { motion, tracks, items } = current();
    let moved = 0;
    for (const mesh of group.children) {
      const key = `${mesh.userData.layer}/${mesh.userData.id}`, track = tracks.get(key);
      const rest = mesh.userData.rest;
      if (!track) { if (rest) { mesh.position.copy(rest.position); mesh.quaternion.copy(rest.turn); } continue; }
      const at = rest ?? (mesh.userData.rest = { position: mesh.position.clone(), turn: mesh.quaternion.clone() });
      const p = poseAt(track, motion.rate, time), origin = items.get(key).position ?? [0, 0, 0];
      turn.fromArray(p.turn);
      arm.set(at.position.x - origin[0], at.position.y - origin[1], at.position.z - origin[2]).applyQuaternion(turn);
      mesh.position.set(p.position[0] + arm.x, p.position[1] + arm.y, p.position[2] + arm.z);
      mesh.quaternion.copy(turn).multiply(at.turn);
      moved++;
    }
    // lets a test read where the first loose thing is
    const first = motion?.tracks[0];
    if (first && moved) { const p = poseAt(first, motion.rate, time); root.dataset.falling = JSON.stringify({ id: first.id, t: Math.round(time * 100) / 100, position: p.position.map((v) => Math.round(v * 100) / 100), meshes: moved }); }
    else delete root.dataset.falling;
  };

  // ---- the words box: a sentence about falling marks what it adds in the air as loose, and bakes, in the same Undo step ----
  const storeForWords = (store) => ({
    getWorld: store.getWorld,
    apply(ops) {
      if (!words) return store.apply(ops);
      const before = store.getWorld(), after = applyOperations(before, ops);   // checked as the model's own operations first
      const extra = autoLoose(before, after);
      if (!extra.length) return store.apply(ops);
      const r = bake(applyOperations(after, extra, { internal: true }));
      const all = [...ops, ...extra, ...(r.ok ? [{ op: 'set_motion', motion: r.motion }] : [])];
      const done = app.applyInternal(all);
      if (!done.ok) throw new Error(done.message);
      if (!r.ok) say(r);
      return store.getWorld();
    },
  });
  const wordsController = (ctl) => ({
    ...ctl,
    async submit(sentence) {
      words = FALL_WORDS.test(String(sentence)) ? sentence : null;
      try { if (words) await load(); return await ctl.submit(sentence); } finally { words = null; }
    },
  });

  // ---- the switch in the Inspector ----
  const row = $('insp-loose-row'), box = $('insp-loose');
  const drawSwitch = () => {
    const sel = app.selectedItem();
    const item = sel ? world().layers[sel.layer]?.items.find((i) => i.id === sel.id) : null;
    row.hidden = !(item && canBeLoose(sel.layer, item));
    box.checked = !!item?.loose;
  };
  box.addEventListener('change', () => {
    const sel = app.selectedItem();
    if (!sel) return;
    const on = box.checked, r = app.applyInternal([{ op: 'set_loose', layer: sel.layer, id: sel.id, loose: on }]);
    say(r.ok ? { ok: true, message: on ? 'Loose: it can fall and be pushed (Falling and colliding). Press Play preview to watch. Undo reverses it.' : 'It stays where it is again. Undo reverses it.' } : r);
    drawSwitch();
  });
  app.subscribe(() => { cache = null; drawSwitch(); });
  drawSwitch();

  return { load, bake, ensure, pose, storeForWords, wordsController };
}
