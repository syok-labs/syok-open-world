// Sentences that ask for a real thing from Poly Haven, and which entry of its list they get. Pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseThing, bestThing } from '../src/thingwords.mjs';
import { pickTool } from '../src/toolpick.mjs';

test('a sentence that names a real or made-of thing is read', () => {
  assert.deepEqual(parseThing('add a wooden picnic table'), { noun: ['picnic', 'table'], look: ['wood'], sure: false });
  assert.deepEqual(parseThing('Please put a real armchair.'), { noun: ['armchair'], look: [], sure: true });
  assert.deepEqual(parseThing('can you add an old wooden barrel'), { noun: ['barrel'], look: ['old', 'wood'], sure: false });
  assert.deepEqual(parseThing('add a sofa from poly haven'), { noun: ['sofa'], look: [], sure: true });
  assert.deepEqual(parseThing('give me a realistic leather arm chair'), { noun: ['arm', 'chair'], look: ['leather'], sure: true });
  for (const s of ['add a wooden picnic table', 'put a real armchair']) assert.equal(pickTool(s), null, 'the tool picker leaves it alone');
});

test('ordinary build sentences, places, buildings, weather and tools are not read', () => {
  for (const s of ['add a picnic table', 'add a house by the road', 'add a wooden house', 'put a wooden table by the house', 'add a stone wall', 'add three wooden chairs', 'add a wooden table and two chairs',
    'give me a real sky', 'add a real person', 'add a real car', 'add a real thing', 'add a real object', 'make it real', 'find a wooden table', 'load real streets', 'bring in a real city block',
    'add an old man', 'add a glass building', 'add a wooden', 'add a real', 'remove the wooden table', '', null, 'add a wooden table '.repeat(6)]) assert.equal(parseThing(s), null, String(s));
});

test('only the thing asked for is taken, never a near miss', () => {
  const list = [
    { id: 'a', name: 'Coffee Table 01', tags: ['wood', 'table'] },
    { id: 'b', name: 'Picnic Basket', tags: ['picnic'] },
    { id: 'c', name: 'Painted Picnic Table', tags: ['metal', 'outdoor'] },
    { id: 'd', name: 'Wooden Picnic Table', tags: ['wood', 'outdoor'] },
    { id: 'e', name: 'Arm Chair 01', tags: ['chair', 'wood'] },
    { id: 'f', name: 'Barrel 01', tags: ['wooden', 'old'] },
  ];
  assert.equal(bestThing(list, parseThing('add a wooden picnic table')).id, 'd');
  assert.equal(bestThing(list, parseThing('add a real armchair')).id, 'e');
  assert.equal(bestThing(list, parseThing('add a wooden barrel')).id, 'f');
  assert.equal(bestThing(list, parseThing('add a real chair')).id, 'e');
  assert.equal(bestThing(list, parseThing('add a wooden canoe')), null);
  assert.equal(bestThing(list, parseThing('add a real basket table')), null);
  assert.equal(bestThing([], parseThing('add a real chair')), null);
});

test('a link asks for no file when every model can be downloaded again', async () => {
  const { noticeFor, MODEL_NOTICE } = await import('../src/share.mjs');
  const item = (origin) => ({ id: 'm', kind: 'model', model: {}, ...(origin ? { origin: { from: 'polyhaven', id: 'x', size: '1k' } } : {}) });
  const world = (...items) => ({ layers: { build: { items } } });
  assert.equal(noticeFor(world(item(true))), null);
  assert.equal(noticeFor(world(item(true), item(false))), MODEL_NOTICE);
});
