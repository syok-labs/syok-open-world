import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { parseWater } from '../src/waterwords.mjs';
import { parseIntents, compileIntents } from '../src/director.mjs';
import { buildKind } from '../src/kinds.mjs';

const say = (world, sentence) => {
  const r = compileIntents(world, parseIntents(sentence, world), {});
  assert.ok(r.ok, `${sentence}: ${r.message}`);
  return { world: applyOperations(world, r.ops, { internal: r.internal }), message: r.message };
};
const of = (w, kind) => w.layers.build.items.filter((i) => i.kind === kind);

test('water words: stream and lily pad sentences are read without a model; other sentences are left alone', () => {
  assert.deepEqual(parseWater('Add a stream behind the house.'), { do: 'water', act: 'add', what: 'stream', prep: 'behind', place: 'house' });
  assert.equal(parseWater('put lily pads on the pond').what, 'lily_pads');
  assert.equal(parseWater('make a long river').length, 30);
  assert.deepEqual(parseWater('remove the stream'), { do: 'water', act: 'remove', what: 'stream' });
  for (const no of ['make it rain', 'add a tree', 'walk to the stream', 'add a stream and a bridge', 'live stream the shot']) assert.equal(parseWater(no), null, no);
});

test('water words: a stream goes where it was asked, lily pads go on the pond, and a world with no pond gets one', () => {
  let w = applyOperations(createWorld('t'), [{ op: 'add_item', layer: 'build', id: 'h', kind: 'house', position: [0, 0, 0] }]);
  const behind = say(w, 'add a stream behind the house');
  assert.equal(behind.message, 'Added a stream behind the house.');
  assert.ok(of(behind.world, 'stream')[0].position[2] < -3, 'north of the house, not through it');
  const loose = say(w, 'add a stream').world;
  assert.ok(of(loose, 'stream')[0].position[2] >= 4, 'it steps past the house');

  const pads = say(w, 'add lily pads');
  assert.equal(of(pads.world, 'pond').length, 1);
  assert.equal(pads.message, 'Added a pond with lily pads in the middle of your view.');
  const more = say(pads.world, 'add lily pads on the pond').world;
  assert.equal(of(more, 'pond').length, 1);
  const [a, b] = of(more, 'lily_pads'), pond = of(more, 'pond')[0];
  assert.notDeepEqual(a.position, b.position);
  for (const p of [a, b]) assert.ok(Math.hypot(p.position[0] - pond.position[0], p.position[2] - pond.position[2]) + p.params.radius <= pond.params.radius + 0.01, 'on the water');
  assert.equal(of(say(more, 'remove the lily pads').world, 'lily_pads').length, 0);
  const crossed = say(say(createWorld('s'), 'add a stream').world, 'add lily pads').world;
  assert.ok(of(crossed, 'pond')[0].position[2] - of(crossed, 'stream')[0].position[2] >= 6.4, 'the new pond does not lie across the stream');
});

test('water kinds: the pads float above the pond water, and both stay small enough to draw', () => {
  const pads = buildKind('lily_pads', { radius: 4 });
  assert.ok(pads.every((p) => p.offset[1] - p.size[1] / 2 >= 0.12));
  assert.ok(pads.length <= 160 && buildKind('stream', { length: 60, width: 8 }).length <= 160);
});
