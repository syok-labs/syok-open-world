// What a person does and when (src/acts.mjs), in the world, the operation, the director and the tool book.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateActs, validateMoves, actAt, bodyAt, travelAt, neededGroups, BLEND } from '../src/acts.mjs';
import { CATALOG, encodeClip, clipToBase64, clipOf, decodeClip, forgetMovementData, qRot } from '../src/movements.mjs';
import { JOINT } from '../src/skeleton.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations, OP_NAMES, AGENT_OPS } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { createAgentApi } from '../src/agentapi.mjs';
import { memoryAdapter } from '../src/storage.mjs';
import { buildCastPlan, poseAt, addWaypointOps } from '../src/editor/shoot-panel.mjs';
import { parseIntents, compileIntents } from '../src/director.mjs';
import { toolById } from '../src/toolbook.mjs';
import { lookFromId } from '../src/look.mjs';
import { fk, loadAll } from './movements-help.mjs';

const look = (over = {}) => ({ ...lookFromId('x'), build: 'average', height: 1.7, ...over });
const walker = (speed, over = {}) => ({ id: 'p', kind: 'person', look: look(over), scale: 1, route: { points: [[0, 0], [0, 40]], speed }, base: { heading: 0 } });
const stander = (acts, over = {}) => ({ id: 'p', kind: 'person', look: look(), scale: 1, route: null, base: { heading: 0 }, acts, ...over });
const scene = () => applyOperations(createWorld('w'), [
  { op: 'add_cast', id: 'person-1', kind: 'person', name: 'Mei', position: [0, 0, 0] },
  { op: 'add_cast', id: 'person-2', kind: 'person', name: 'Along', position: [3, 0, 0] },
  { op: 'add_item', layer: 'build', id: 'bench-1', kind: 'bench', position: [0, 0, 6] },
]);
// 2 s of standing with a path that goes 1 m forward
const myMove = () => {
  loadAll();
  const c = decodeClip(encodeClip(clipOf('stand')), clipOf('stand').frames), of = (list) => Array.from({ length: 30 }, () => list[0]);
  return { frames: 30, D: of(c.D), hips: of(c.hips), low: of(c.low), travel: Array.from({ length: 30 }, (_, f) => [0, 0, f / 29]) };
};

test('a world without acts is as it was: no new fields, the same place, and the older walk while no data is loaded', () => {
  forgetMovementData();
  const w = scene(), plan = buildCastPlan(w);
  for (const e of plan) assert.ok(!('acts' in e) && !('moves' in e));
  assert.equal(bodyAt(plan[0], 1), null); assert.deepEqual(travelAt(plan[0], 5), [0, 0]);
  assert.deepEqual(poseAt(plan[0], 5).position, [0, 0, 0]); assert.deepEqual(validateWorld(w), []);
});

test('acts and own movements are checked', () => {
  assert.equal(validateActs([{ do: 'sit-down', at: 0 }, { do: 'sit', at: 1.3, speed: 0.5 }]), null);
  for (const bad of [[{ do: 'fly', at: 0 }], [{ do: 'sit', at: -1 }], [{ do: 'sit', at: 0.001 }], [{ do: 'sit', at: 1 }, { do: 'stand', at: 1 }], [{ do: 'sit', at: 0, speed: 9 }], [{ do: 'sit', at: 0, x: 1 }], Array.from({ length: 21 }, (_, i) => ({ do: 'sit', at: i })), 'sit']) assert.ok(validateActs(bad), JSON.stringify(bad).slice(0, 80));
  assert.match(validateActs([{ do: 'my:abcdefgh', at: 0 }], {}), /no movement/);
  const data = clipToBase64(new Uint16Array(3 * 60)), good = { name: 'n', text: '', fps: 15, frames: 3, loop: false, data };
  assert.equal(validateMoves({ abcdefgh: good }), null);
  for (const bad of [{ ABC: good }, { abcdefgh: { ...good, fps: 30 } }, { abcdefgh: { ...good, frames: 4 } }, { abcdefgh: { ...good, loop: true } }, { abcdefgh: { ...good, name: '' } }, { abcdefgh: { ...good, data: 'x' } }, { abcdefgh: { ...good, extra: 1 } }]) assert.ok(validateMoves(bad), JSON.stringify(bad).slice(0, 60));
});

test('the act at a time is the last one that has started; it blends in over 0.3 s; a one-shot holds, a loop repeats', () => {
  loadAll();
  const e = stander([{ do: 'sit-down', at: 1 }, { do: 'sit', at: 3 }]);
  assert.equal(actAt(e, 0.5).id, 'stand'); assert.equal(actAt(e, 2).id, 'sit-down'); assert.equal(actAt(e, 3).id, 'sit'); assert.ok(Math.abs(actAt(e, 3 + BLEND / 2).blend - 0.5) < 1e-9);
  const hips = (t) => bodyAt(e, t).root[1];
  assert.ok(hips(0.5) > 0.75 && hips(2.9) < 0.65, 'sitting is lower than standing');
  assert.deepEqual(bodyAt(e, 2.6), bodyAt(e, 2.9), 'sit-down holds its last frame');
  const clip = clipOf('sit'), length = (clip.frames - 1) / clip.fps;
  const a = bodyAt(e, 4).rot.flat(), b = bodyAt(e, 4 + length).rot.flat();
  assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 1e-6), 'sit repeats');
  for (const t of [1, 3]) { const before = bodyAt(e, t - 1e-4), after = bodyAt(e, t + 1e-4); assert.ok(Math.abs(before.root[1] - after.root[1]) < 0.01, `no jump at ${t}`); }
  assert.deepEqual(bodyAt(e, 2.2), bodyAt(e, 2.2), 'same time, same pose');
});

test('a route is walked, jogged or sprinted by its speed; "walk" then "stand" at its end', () => {
  for (const [speed, id] of [[1.2, 'walk'], [3, 'jog'], [6, 'sprint']]) assert.equal(actAt(walker(speed), 1).id, id);
  assert.equal(actAt(walker(2), 25).id, 'stand'); assert.equal(actAt({ ...walker(1.2), route: null }, 1).id, 'stand');
});

test('walking feet do not slide on the ground: 3 cm at most from 1.0 to 1.6 m/s, every build', () => {
  loadAll();
  for (const build of ['slim', 'average', 'heavy']) for (const speed of [1.0, 1.3, 1.6]) {
    const e = walker(speed, { build });
    let worst = 0, stances = 0;
    for (const side of ['L', 'R']) for (const point of [[0, -0.08, -0.085], [0, -0.08, 0.165]]) {   // heel and toe
      let start = null;
      for (let t = 1; t < 6; t += 1 / 120) {
        const f = fk(e.look, bodyAt(e, t)), j = JOINT[`ankle_${side}`], w = qRot(f.R[j], point), p = [f.P[j][0] + w[0], f.P[j][1] + w[1], f.P[j][2] + w[2] + speed * t];
        if (p[1] < 0.012) { if (!start) { start = p; stances++; } worst = Math.max(worst, Math.hypot(p[0] - start[0], p[2] - start[2])); } else start = null;
      }
    }
    assert.ok(stances >= 8, `${build} ${speed}: the feet touch the ground (${stances})`);
    assert.ok(worst <= 0.03, `${build} ${speed} m/s: ${(worst * 100).toFixed(2)} cm`);
    console.log(`# foot slide ${build} ${speed} m/s: ${(worst * 100).toFixed(2)} cm`);
  }
});

test('a movement of the world\'s own made with a path carries the person on, only with no route under way', () => {
  const made = myMove(), packed = encodeClip(made), moves = { abcdefgh: { name: 'walk on', text: '', fps: 15, frames: 30, loop: false, data: clipToBase64(packed) } };
  assert.equal(validateMoves(moves), null);
  const e = stander([{ do: 'my:abcdefgh', at: 1 }], { moves });
  assert.deepEqual(travelAt(e, 1), [0, 0]);
  const [x, z] = travelAt(e, 10);
  assert.ok(Math.abs(x) < 1e-6 && z > 0.6 && z < 1.4, `${x} ${z}`);
  assert.deepEqual(travelAt(e, 20), [x, z]);
  const turned = travelAt({ ...e, base: { heading: 90 } }, 10);
  assert.ok(Math.abs(turned[0] - z) < 1e-6 && Math.abs(turned[1]) < 1e-6, 'it goes the way the person faces');
  const routed = { ...e, route: { points: [[0, 0], [0, 40]], speed: 1 } };
  assert.deepEqual(travelAt(routed, 10), [0, 0]);
});

test('the groups a world needs', () => {
  assert.deepEqual(neededGroups(createWorld('e')), []);
  const w = applyOperations(scene(), [{ op: 'act_person', id: 'person-1', acts: [{ do: 'sit down', at: 0 }, { do: 'dance', at: 2 }] }], { internal: true });
  assert.deepEqual(neededGroups(w).sort(), ['dance', 'everyday', 'sit', 'walk']);
});

test('act_person: plain names, one Undo step, an empty list takes them away, never in the typed-words operations', () => {
  assert.ok(!OP_NAMES.includes('act_person') && AGENT_OPS.act_person);
  const store = createStore(scene()), before = store.getWorld();
  store.apply([{ op: 'act_person', id: 'person-1', acts: [{ do: 'call out', at: 2 }, { do: 'sit down', at: 0.504 }] }], { internal: true });
  assert.deepEqual(store.getWorld().layers.cast.items[0].acts, [{ do: 'sit-down', at: 0.5 }, { do: 'lean-call', at: 2 }]);
  assert.deepEqual(validateWorld(store.getWorld()), []);
  assert.ok(store.undo()); assert.deepEqual(store.getWorld(), before);
  const away = applyOperations(applyOperations(before, [{ op: 'act_person', id: 'person-1', acts: [{ do: 'sit', at: 0 }] }], { internal: true }), [{ op: 'act_person', id: 'person-1', acts: [] }], { internal: true });
  assert.deepEqual(away.layers.cast.items, before.layers.cast.items);
  for (const bad of [{ id: 'nobody', acts: [{ do: 'sit', at: 0 }] }, { id: 'person-1', acts: [{ do: 'levitate', at: 0 }] }, { id: 'person-1' }, { id: 'person-1', acts: [{ do: 'my:abcdefgh', at: 0 }] }]) assert.throws(() => applyOperations(before, [{ op: 'act_person', ...bad }], { internal: true }), JSON.stringify(bad));
  assert.throws(() => applyOperations(before, [{ op: 'act_person', id: 'person-1', acts: [] }]), 'not an ordinary operation');
});

test('an outside agent can use act_person, and undo it; other internal operations stay refused', () => {
  const app = createEditorApp({ adapter: memoryAdapter(), template: 'seaside_town' }), api = createAgentApi({ app });
  assert.equal(api.call('apply', { ops: [{ op: 'add_cast', id: 'agent-p', kind: 'person', position: [1, 0, 2] }] }).ok, true);
  const r = api.call('apply', { ops: [{ op: 'act_person', id: 'agent-p', acts: [{ do: 'sit down', at: 0 }] }] });
  assert.equal(r.ok, true, r.error);
  const me = () => app.nlStore().getWorld().layers.cast.items.find((m) => m.id === 'agent-p');
  assert.equal(me().acts[0].do, 'sit-down');
  assert.equal(api.call('undo').ok, true); assert.equal(me().acts, undefined);
  assert.equal(api.call('apply', { ops: [{ op: 'act_person', id: 'agent-p', acts: [] }, { op: 'set_bible', bible: {} }] }).ok, false);
});

test('"Mei walks to the bench and sits down": a path, then the movement when she arrives', () => {
  const w = scene(), intents = parseIntents('Mei walks to the bench and sits down', w);
  assert.ok(intents);
  const r = compileIntents(w, intents);
  assert.ok(r.ok, r.message);
  const after = applyOperations(w, r.ops, { internal: r.internal });
  const mei = after.layers.cast.items.find((m) => m.id === 'person-1');
  assert.equal(mei.acts?.[0].do, 'sit-down', r.message);
  assert.ok(mei.acts[0].at > 2, `she sits after walking there: ${mei.acts[0].at}`);
  const e = buildCastPlan(after).find((x) => x.id === 'person-1');
  loadAll();
  assert.equal(actAt(e, 1).id, 'walk'); assert.equal(actAt(e, mei.acts[0].at + 1).id, 'sit-down');
});

test('the built-in AI knows the movements by name', () => {
  const t = toolById('person-act');
  for (const m of CATALOG) assert.ok(t.does.includes(m.id), m.id);
  assert.match(t.does, /act_person/); assert.match(t.auto, /sits down/);
});

test('what somebody sits on: "on" and "spot" are checked, and kept by act_person', () => {
  assert.equal(validateActs([{ do: 'sit-down', at: 0, on: 'bench-1' }, { do: 'sit', at: 2, on: 'bench-1', spot: 99 }, { do: 'sit-talk', at: 3, on: 'x'.repeat(80), spot: 0 }]), null);
  for (const bad of [{ do: 'sit', on: '' }, { do: 'sit', on: 3 }, { do: 'sit', on: null }, { do: 'sit', on: 'x'.repeat(81) }, { do: 'dance', on: 'bench-1' }, { do: 'stand-up', on: 'bench-1' }, { do: 'walk', on: 'bench-1' },
    { do: 'sit', spot: 0 }, { do: 'sit', on: 'b', spot: -1 }, { do: 'sit', on: 'b', spot: 100 }, { do: 'sit', on: 'b', spot: 1.5 }, { do: 'sit', on: 'b', spot: '1' }, { do: 'sit', on: 'b', spot: null }]) {
    assert.ok(validateActs([{ at: 0, ...bad }]), JSON.stringify(bad).slice(0, 80));
    assert.throws(() => applyOperations(scene(), [{ op: 'act_person', id: 'person-1', acts: [{ at: 0, ...bad }] }], { internal: true }), JSON.stringify(bad).slice(0, 80));
  }
  const w = applyOperations(scene(), [{ op: 'act_person', id: 'person-1', acts: [{ do: 'sit down', at: 0, on: 'bench-1', spot: 1 }] }], { internal: true });
  assert.deepEqual(w.layers.cast.items[0].acts, [{ do: 'sit-down', at: 0, on: 'bench-1', spot: 1 }]);
  assert.deepEqual(validateWorld(w), []);
  assert.deepEqual(Object.keys(buildCastPlan(w)[0].seats), ['bench-1 1']);
  assert.ok(!('seats' in buildCastPlan(w)[1]));
});
