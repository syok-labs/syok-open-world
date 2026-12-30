// What is around sitting on real seats (src/seats.mjs, src/sit.mjs): the follow camera, the words about the people for a video engine, a copied
// person, and what an outside agent is told.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import { applyOperations, AGENT_OPS } from '../src/ops.mjs';
import { buildCastPlan, poseAt } from '../src/editor/shoot-panel.mjs';
import { followed } from '../src/camrig.mjs';
import { castPieces } from '../src/actions.mjs';
import { planCopy } from '../src/duplicate.mjs';
import { toolById } from '../src/toolbook.mjs';

const apply = (w, ops) => applyOperations(w, ops, { internal: true });
const world = (acts) => apply(createWorld('Seats'), [
  { op: 'add_item', layer: 'build', id: 'bench-1', kind: 'bench', position: [10, 0, 10], rotationY: 90 },
  { op: 'add_cast', id: 'mei', kind: 'person', name: 'Mei', position: [12, 0, 10], heading: 180 },
  { op: 'act_person', id: 'mei', acts },
  { op: 'add_camera', id: 'cam', name: 'Front', focalLength: 35, aspect: 16 / 9, keyframes: [{ t: 0, position: [18, 1.6, 10], target: [10, 0.9, 10], focalLength: 35 }] },
  { op: 'set_cut_list', cuts: [{ camera: 'cam', start: 0, end: 6 }], duration: 6 }]);
const ON = [{ do: 'sit-down', at: 2, on: 'bench-1' }, { do: 'sit', at: 3.33, on: 'bench-1' }];

test('a follow camera goes with somebody to their seat and turns with them', () => {
  const w = world(ON), f = followed(w, 'mei'), e = buildCastPlan(w).find((c) => c.id === 'mei');
  for (const t of [0, 1.2, 1.7, 2, 5]) {
    const p = poseAt(e, t);
    assert.ok(Math.hypot(f.position(t)[0] - p.position[0], f.position(t)[2] - p.position[2]) < 1e-6, `at ${t} s`);
    assert.ok(Math.abs((((f.heading(t) - p.heading) % 360) + 540) % 360 - 180) < 1e-6, `heading at ${t} s`);
  }
  assert.ok(Math.abs(f.position(0)[0] - f.position(5)[0]) > 1, 'they did move to the bench');
});

test('the words for a video engine say what they sit on, once', () => {
  const shot = { cameraId: 'cam', start: 0, end: 6 };
  assert.ok(castPieces(world(ON), shot).includes('Mei moves: Sit down on the bench, then Sit.'));
  assert.ok(castPieces(world([{ do: 'sit', at: 0 }]), shot).includes('Mei moves: Sit.'));
  const gone = apply(world(ON), [{ op: 'remove_item', layer: 'build', id: 'bench-1' }]);
  assert.ok(castPieces(gone, shot).includes('Mei moves: Sit down, then Sit.'), 'a seat that is gone is not mentioned');
});

test('a copy of a seated person does not take the same place on the same seat', () => {
  const w = world(ON), plan = planCopy(w, 'cast', 'mei'), next = apply(w, [plan.op]);
  const copy = next.layers.cast.items.find((m) => m.id === plan.id);
  assert.deepEqual(copy.acts, [{ do: 'sit-down', at: 2 }, { do: 'sit', at: 3.33 }]);
  assert.deepEqual(next.layers.cast.items.find((m) => m.id === 'mei').acts, ON);
  assert.match(plan.message, /The seat stays with the original\./);
});

test('agents and the tool book are told what "on" and "spot" mean', () => {
  for (const text of [AGENT_OPS.act_person, toolById('person-act').does]) assert.ok(text.includes('"on"') && text.includes('"spot"'), text);
});
