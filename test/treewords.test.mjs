import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTrees } from '../src/treewords.mjs';
import { parseIntents, wants, compileIntents } from '../src/director.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';

const world = (...ops) => applyOperations(createWorld('t'), ops);
const add = (id, kind, x, z, extra = {}) => ({ op: 'add_item', layer: 'build', id, kind, position: [x, 0, z], ...extra });
const say = (w, sentence, context = {}) => {
  const intents = parseIntents(sentence, w);
  assert.ok(intents && intents[0].do === 'trees', `${sentence}: ${JSON.stringify(intents)}`);
  assert.ok(wants(sentence, w), sentence);
  const r = compileIntents(w, intents, context);
  return { ...r, world: r.ok ? applyOperations(w, r.ops, { internal: !!r.internal }) : w };
};
const items = (w) => w.layers.build.items;

test('plain sentences reach the trees', () => {
  const cases = {
    'add a cherry blossom tree by the pond': { act: 'add', kind: 'blossom_tree', count: 1, place: 'pond' },
    'three autumn trees behind the house': { act: 'add', kind: 'autumn_tree', count: 3, prep: 'behind', place: 'house' },
    'Please plant some white blossom trees.': { act: 'add', kind: 'blossom_tree', count: 3, colour: 1 },
    'add a red autumn tree': { act: 'add', kind: 'autumn_tree', colour: 0 },
    'put a bare winter tree near the house': null,
    'put two bare trees near the house': { act: 'add', kind: 'bare_tree', count: 2 },
    'add a row of fall trees': { act: 'add', kind: 'autumn_tree', count: 5, row: true },
    'add a cherry blossom': { act: 'add', kind: 'blossom_tree', count: 1 },
    'turn the trees into blossom trees': { act: 'turn', to: 'blossom_tree' },
    'make all the trees autumn trees': { act: 'turn', to: 'autumn_tree' },
    'turn the trees autumn': { act: 'turn', to: 'autumn_tree' },
    'make the blossom trees white': { act: 'turn', to: 'blossom_tree', from: 'blossom_tree', colour: 1 },
    'turn the autumn trees into normal trees': { act: 'turn', to: 'tree', from: 'autumn_tree' },
    'turn this tree into a bare tree': null,
    'turn this into a bare tree': { act: 'turn', to: 'bare_tree', selected: true },
    'remove the blossom trees': { act: 'remove', from: 'blossom_tree' },
  };
  for (const [s, want] of Object.entries(cases)) {
    if (!want) continue;
    const got = parseTrees(s);
    assert.ok(got, s);
    for (const [k, v] of Object.entries(want)) assert.deepEqual(got[k], v, `${s}: ${k}`);
  }
});

test('ordinary sentences are left to the words box', () => {
  for (const s of ['add a tree', 'add three trees by the pond', 'add a pine tree', 'make the trees taller', 'remove the trees', 'make the trees green', 'make it winter', 'make it autumn', 'turn the house into a shop',
    'add falling leaves', 'add a cherry', 'paint the ground with blossom', 'add a blossom tree and a bench', 'make the sky pink']) assert.equal(parseTrees(s), null, s);
});

test('adding by a place puts them there, one Undo step of valid operations', () => {
  const w = world(add('house-1', 'house', 0, 0), add('pond-1', 'pond', 20, 0));
  const behind = say(w, 'three autumn trees behind the house');
  assert.equal(behind.ok, true, behind.message);
  assert.equal(behind.message, 'Added 3 autumn trees behind the house.');
  const added = items(behind.world).filter((i) => i.kind === 'autumn_tree');
  assert.equal(added.length, 3);
  assert.ok(added.every((i) => i.position[2] < -3 && Math.abs(i.position[0]) < 9), JSON.stringify(added));
  assert.deepEqual(validateWorld(behind.world), []);
  const pond = say(w, 'add a cherry blossom tree by the pond');
  const tree = items(pond.world).find((i) => i.kind === 'blossom_tree');
  assert.ok(Math.hypot(tree.position[0] - 20, tree.position[2]) < 14 && Math.hypot(tree.position[0] - 20, tree.position[2]) > 5.5, JSON.stringify(tree));
  assert.equal(pond.message, 'Added a blossom tree beside the pond.');
  assert.match(say(w, 'add a blossom tree by the windmill').message, /could not find “windmill”/);
  assert.deepEqual(say(w, 'add a blossom tree by the pond').ops, pond.ops, 'the same sentence gives the same trees');
});

test('turning keeps place, size, turn and name; firs stay; back again works', () => {
  const w = applyOperations(world(add('a', 'tree', 1, 2, { params: { height: 9 }, rotationY: 30 }), add('b', 'tree', 5, 5), add('fir', 'tree', 9, 9, { params: { conifer: 1 } })),
    [{ op: 'set_name', layer: 'build', id: 'a', name: 'Old friend' }], { internal: true });
  const r = say(w, 'turn the trees into blossom trees');
  assert.equal(r.ok, true, r.message);
  assert.match(r.message, /^Turned 2 trees into blossom trees; 1 stayed/);
  const a = items(r.world).find((i) => i.id === 'a');
  assert.deepEqual([a.kind, a.position, a.rotationY, a.params, a.name], ['blossom_tree', [1, 0, 2], 30, { height: 9 }, 'Old friend']);
  assert.equal(items(r.world).find((i) => i.id === 'fir').kind, 'tree');
  assert.deepEqual(validateWorld(r.world), []);
  const white = say(r.world, 'make the blossom trees white');
  assert.ok(items(white.world).filter((i) => i.kind === 'blossom_tree').every((i) => i.params.colour === 1));
  const back = say(white.world, 'turn the blossom trees into ordinary trees');
  assert.ok(items(back.world).every((i) => i.kind === 'tree'), back.message);
  assert.equal(say(back.world, 'remove the blossom trees').ok, false);
  const gone = say(r.world, 'remove the blossom trees');
  assert.deepEqual(items(gone.world).map((i) => i.id), ['fir']);
});

test('one tree means the clicked one', () => {
  const w = world(add('a', 'tree', 0, 0), add('b', 'tree', 9, 0));
  assert.match(say(w, 'turn the tree into an autumn tree').message, /Click the one tree/);
  const r = say(w, 'turn this into an autumn tree', { selected: 'b' });
  assert.deepEqual(items(r.world).map((i) => [i.id, i.kind]).sort(), [['a', 'tree'], ['b', 'autumn_tree']]);
});
