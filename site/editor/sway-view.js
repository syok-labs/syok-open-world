// Sway (browser layer): flags and tree tops in the weather's wind, and the one "Sway" slider in the Inspector. The rules and sums are in
// ./src/sway.mjs. People and animals are posed by ./src/worlddraw.mjs, imported models by ./glbimport-panel.js. No network calls.
import * as THREE from 'three';
import { buildKind } from './src/kinds.mjs';
import { animalChains, personChains, windPose, phaseOf, swayOf, WIND_KINDS, SWAY_OFF, SWAY_DEFAULT } from './src/sway.mjs';
import { windOf } from './src/weather.mjs';
import { castLooks, figureParts } from './src/look.mjs';
import { isAnimalKind } from './src/kinds-animals.mjs';

export const swayWord = (v) => (v >= SWAY_OFF ? 'Off: nothing swings.' : v <= 2 ? 'Very soft.' : v < SWAY_DEFAULT ? 'Soft.' : v === SWAY_DEFAULT ? 'Middle (the usual).' : v <= 7 ? 'Stiff.' : 'Very stiff.');
const NOTHING = 'Nothing on this one hangs loose, so there is nothing to sway.';

export function mountSway({ app, scene, say }) {
  const root = document.documentElement, $ = (id) => document.getElementById(id);
  const world = () => app.nlStore().getWorld();

  // ---- flags and tree tops ----
  const q = new THREE.Quaternion(), arm = new THREE.Vector3();
  function poseItems(group, time) {
    const w = world(), wind = windOf(w.sky), items = new Map();
    for (const layer of ['ground', 'build']) for (const it of w.layers[layer].items) if (WIND_KINDS.includes(it.kind) && !it.loose) items.set(`${layer}/${it.id}`, { it, parts: buildKind(it.kind, it.params), n: 0 });
    let moved = null;
    for (const mesh of items.size ? group.children : []) {
      const found = items.get(`${mesh.userData.layer}/${mesh.userData.id}`);
      if (!found || mesh.userData.rich) continue;   // a detailed shape of the Look is not one mesh per part; its surface moves it
      const part = found.parts[found.n++];   // one mesh per part, in the kind's order
      const rest = mesh.userData.sway;
      const pose = part && windPose(part, wind, found.it.rotationY, time, phaseOf(found.it.id));
      if (!pose) { if (rest) { mesh.position.copy(rest.position); mesh.quaternion.copy(rest.turn); } continue; }
      const at = rest ?? (mesh.userData.sway = { position: mesh.position.clone(), turn: mesh.quaternion.clone() });
      const hinge = pose.hinge.map((v, i) => v + (found.it.position?.[i] ?? 0));
      q.fromArray(pose.turn);
      arm.set(at.position.x - hinge[0], at.position.y - hinge[1], at.position.z - hinge[2]).applyQuaternion(q);
      mesh.position.set(hinge[0] + arm.x, hinge[1] + arm.y, hinge[2] + arm.z);
      mesh.quaternion.copy(q).multiply(at.turn);
      moved ??= { id: found.it.id, t: time, turn: pose.turn.map((v) => Math.round(v * 1e5) / 1e5) };
    }
    if (moved) root.dataset.wind = JSON.stringify(moved); else delete root.dataset.wind;   // lets a test read it
  }

  // ---- the Inspector's slider ----
  const row = $('insp-sway-row'), slider = $('insp-sway'), note = $('insp-sway-word');
  const selected = () => {
    const s = app.selectedItem(), it = s && world().layers[s.layer].items.find((i) => i.id === s.id);
    return it ? { layer: s.layer, it } : null;
  };
  // true: something hangs loose; false: nothing does; null: not a person, animal or model (no row), or a model still being read
  function hasLoose({ layer, it }) {
    if (layer === 'cast' && it.kind === 'person') return personChains(figureParts(castLooks(world().layers.cast.items).get(it.id), { realHead: !!it.face })).length > 0;
    if (layer === 'cast' && isAnimalKind(it.kind)) return animalChains(buildKind(it.kind)).length > 0;
    if (layer === 'build' && it.kind === 'model' && it.model) return scene?.userData.modelSways?.(it.model.hash) ?? null;
    return null;
  }
  function draw() {
    if (!row) return;
    const sel = selected(), has = sel && hasLoose(sel);
    row.hidden = has !== true && has !== false;
    if (row.hidden) return;
    slider.disabled = !has;
    const v = swayOf(sel.it);
    slider.dataset.for = `${sel.layer}/${sel.it.id}`;
    slider.value = String(v);
    note.textContent = has ? `${swayWord(v)} Left is soft, far right is off.` : NOTHING;
  }
  slider?.addEventListener('input', () => { note.textContent = `${swayWord(Number(slider.value))} Left is soft, far right is off.`; });
  // one change (the slider is let go, or an arrow key) is one Undo step
  slider?.addEventListener('change', () => {
    const sel = selected(), v = Number(slider.value);
    if (!sel || slider.dataset.for !== `${sel.layer}/${sel.it.id}` || v === swayOf(sel.it)) return draw();
    const r = app.applyInternal([{ op: 'set_sway', layer: sel.layer, id: sel.it.id, sway: v }]);
    say(r.ok ? { ok: true, message: v >= SWAY_OFF ? 'Sway is off for this one. Undo takes it back.' : `Sway changed: ${swayWord(v).toLowerCase().replace(/\.$/, '')}. Press Play preview to see it. Undo takes it back.` } : r);
    draw();
  });
  app.subscribe(draw);
  document.addEventListener('syok:sway-parts', draw);   // an imported model has just been read
  draw();
  return { poseItems };
}
