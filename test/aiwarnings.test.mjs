// What the validator does not know is named, every refusal has a short type, and a retry carries the type and the valid names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOperations, opWarnings, refusalOf, refusalType, validNames, checkOperation, OP_FIELDS, OP_NAMES, REFUSAL_TYPES } from '../src/ops.mjs';
import { createNl, retryHint, RETRY_HINT_ROOM } from '../src/nl.mjs';
import { createAgentApi } from '../src/agentapi.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createWorld } from '../src/world.mjs';
import { memoryAdapter } from '../src/storage.mjs';

const tree = { op: 'add_item', layer: 'build', id: 't1', kind: 'tree', position: [0, 0, 0] };
const scripted = (...r) => { let i = 0; const seen = []; const f = async (m) => { seen.push(structuredClone(m)); return r[Math.min(i++, r.length - 1)]; }; f.seen = seen; return f; };

test('every operation a model may use has its known fields written down', () => {
  assert.deepEqual(Object.keys(OP_FIELDS).sort(), [...OP_NAMES].sort());
});
test('a field the validator does not know is named in a warning; the operation still runs as before', () => {
  const ops = [{ ...tree, rotation: 90, colour: 'red' }, { op: 'set_sky', hour: 8, season: 'winter' }];
  assert.equal(checkOperation(ops[0]), null);
  const w = applyOperations(createWorld('w'), ops);
  assert.ok(!('rotation' in w.layers.build.items[0]) && !('colour' in w.layers.build.items[0]), 'these were dropped without a word before');
  assert.deepEqual(opWarnings(ops).map((x) => [x.index, x.type, x.field]), [[0, 'unknown_field', 'rotation'], [0, 'unknown_field', 'colour'], [1, 'unknown_field', 'season']]);
  assert.match(opWarnings(ops)[0].message, /"add_item" has no field "rotation"/);
  assert.deepEqual(opWarnings([tree, { op: 'load_map' }, null, { op: 'nope', x: 1 }]), []);
});
test('each refusal has a type beside its message', () => {
  const type = (o) => refusalOf(o)?.type;
  assert.equal(type({ op: 'explode' }), 'unknown_op');
  assert.equal(type({ op: 'load_map' }), 'unknown_op');
  assert.equal(type({ op: 'add_cast', id: 'p', kind: 'person', hat: 1 }), 'unknown_field');
  assert.equal(type({ ...tree, params: { wheels: 4 } }), 'unknown_field');
  assert.equal(type({ ...tree, kind: 'dragon', params: {} }), 'bad_value');
  assert.equal(type({ op: 'move_item', layer: 'build', id: 't1' }), 'missing_field');
  assert.equal(type({ op: 'set_sky' }), 'missing_field');
  assert.equal(type({ op: 'move_item', layer: 'build', id: 't1', position: 'left' }), 'bad_value');
  assert.equal(refusalOf(tree), null);
  const thrown = (ops, opts) => { try { applyOperations(createWorld('w'), ops, opts); } catch (e) { return e; } return null; };
  assert.equal(thrown([{ op: 'remove_item', layer: 'build', id: 'ghost' }]).type, 'not_found');
  assert.equal(thrown([tree, tree]).type, 'bad_value');
  assert.equal(thrown([{ op: 'set_sound', items: new Array(5000).fill({}) }], { internal: true }).type, 'too_many');
  assert.match(thrown([{ op: 'explode' }]).message, /^operation 0: unknown operation "explode"$/, 'the message is unchanged');
  for (const m of ['unknown operation "x"', 'x']) assert.ok(REFUSAL_TYPES.includes(refusalType(m)));
  assert.equal(validNames('unknown_field', { op: 'move_item' }), 'layer, id, position');
});
test('the one retry carries the type and the valid names, without a longer first prompt', async () => {
  const bad = JSON.stringify([{ op: 'paint_item', layer: 'build' }]);
  const c = scripted(bad, JSON.stringify([tree]));
  const r = await createNl({ store: createStore(createWorld('w')), complete: c }).run('add a tree');
  assert.equal(r.ok, true); assert.equal(c.seen.length, 2, 'no extra call');
  const retry = c.seen[1].at(-1).content;
  assert.match(retry, /^That failed: .+\nError type: unknown_op\. Valid names: add_item, .+\.\nAnswer again/s);
  assert.ok(!c.seen[0].some((m) => m.content.includes('Error type')));
  assert.match(retryHint('[{"op":"move_item","layer":"build","id":"t1"}]', createWorld('w')), /^Error type: missing_field\. Valid names: layer, id, position\.$/);
  assert.equal(retryHint('no json here', createWorld('w')), 'Error type: bad_value.');
  assert.equal(retryHint('[]', createWorld('w')), '');
});
test('a retry that is already long is left alone', async () => {
  const bad = JSON.stringify([{ op: 'paint_item', note: 'x'.repeat(3000) }]);
  const c = scripted(bad, JSON.stringify([tree]));
  await createNl({ store: createStore(createWorld('w')), complete: c }).run('add a tree');
  const extra = c.seen[1].slice(2).reduce((n, m) => n + m.content.length, 0);
  assert.ok(extra <= RETRY_HINT_ROOM, `${extra}`);
});
test('the words run and the agent interface both report warnings; the agent says what really changed', async () => {
  const run = await createNl({ store: createStore(createWorld('w')), complete: scripted(JSON.stringify([{ ...tree, rotation: 9 }])) }).run('add a tree');
  assert.deepEqual(run.warnings.map((x) => x.field), ['rotation']);
  const app = createEditorApp({ adapter: memoryAdapter() });
  app.openWorld(createWorld('w'));
  const api = createAgentApi({ app });
  const added = api.call('apply', { ops: [{ ...tree, rotation: 9 }] });
  assert.equal(added.message, 'Applied 1 operation as one undo step. Developer: Added 1 tree.');
  assert.equal(added.changed, true); assert.equal(added.warnings[0].field, 'rotation');
  const nothing = api.call('apply', { ops: [{ op: 'move_item', layer: 'build', id: 't1', position: [0, 0, 0] }] });
  assert.equal(nothing.message, 'Developer: Nothing changed.'); assert.equal(nothing.changed, false);
  assert.ok(!/Applied/.test(nothing.message));
  api.call('undo');
  assert.equal(api.call('undo').line, 'Removed 1 tree.');
  const refused = api.call('apply', { ops: [{ op: 'remove_item', layer: 'build', id: 'ghost' }] });
  assert.equal(refused.type, 'not_found'); assert.equal(refused.code, 'refused');
  const checked = api.call('check', { ops: [{ op: 'explode' }] });
  assert.equal(checked.type, 'unknown_op'); assert.equal(checked.problems[0].type, 'unknown_op');
});
