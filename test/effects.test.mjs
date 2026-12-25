// Effects: the catalogue, the same time giving the same particles, the three checked operations, old worlds, the sentences and the Film words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations, OP_NAMES } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { CATEGORIES, EFFECTS, SAMPLES, MAX_EFFECTS, effectItems, effectIntent, addEffectOp, effectWords, isEffectFile } from '../src/effects.mjs';
import { particlesAt, lightAt, OWN_IDS, FRAME, STRIDE, MAX_PARTICLES } from '../src/effects-particles.mjs';
import { parseIntents, compileIntents } from '../src/director.mjs';
import { levelManifest } from '../src/levelexport.mjs';

const item = (effect, extra = {}) => ({ id: `${effect}-1`, kind: 'effect', effect, position: [0, 0, 0], size: 1, start: 0, length: 10, loop: true, ...extra });
const camp = () => applyOperations(createWorld('Camp'), [
  { op: 'add_item', layer: 'build', id: 'tent-1', kind: 'tent', position: [5, 0, 0] },
  { op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [-8, 0, 0] },
  { op: 'add_cast', id: 'person-1', kind: 'person', role: 'welder', position: [0, 0, 0] },
  { op: 'add_cast', id: 'vehicle-1', kind: 'vehicle', position: [0, 0, 8] },
]);
const internal = { internal: true };

test('the catalogue: the fifteen effects asked for, in the seven kinds, each with its own particles and a plain sentence', () => {
  assert.deepEqual(EFFECTS.map((e) => e.id), ['campfire', 'torch', 'chimney_smoke', 'thick_smoke', 'sparks', 'explosion', 'big_explosion', 'fountain', 'splash', 'steam', 'leaves', 'dust', 'fireflies', 'sparkle', 'portal']);
  assert.deepEqual([...OWN_IDS].sort(), EFFECTS.map((e) => e.id).sort());
  for (const c of CATEGORIES) assert.ok(EFFECTS.some((e) => e.category === c), c);
  for (const e of [...EFFECTS, ...SAMPLES]) { assert.ok(CATEGORIES.includes(e.category) || e.category === 'Effekseer samples'); assert.ok(e.about.split(' ').length >= 3 && e.about.endsWith('.'), e.id); }
  for (const e of EFFECTS) assert.ok(FRAME[e.id], e.id);
});
test('every sample is a shipped, pinned file and none of the sounds or the photo texture is', () => {
  const pinned = JSON.parse(readFileSync(new URL('../policy/vendor.json', import.meta.url), 'utf8')).entries.map((x) => x.path);
  for (const s of SAMPLES) assert.ok(pinned.includes(`site/vendor/effekseer/samples/${s.sample}`) && existsSync(new URL(`../site/vendor/effekseer/samples/${s.sample}`, import.meta.url)), s.sample);
  assert.ok(!pinned.some((p) => /\.wav$|stonewall|block\.efk/.test(p)));
});
test('the same time gives the same particles, another time gives others, and no effect passes its limit', () => {
  for (const e of EFFECTS) {
    const it = item(e.id, { length: e.length, loop: e.loop });
    const t = FRAME[e.id][3], a = particlesAt(it, t);
    assert.deepEqual(particlesAt(structuredClone(it), t), a, e.id);
    assert.notDeepEqual(particlesAt(it, t + 0.11).data, a.data, e.id);
    assert.ok(a.count > 0 && a.data.length === a.count * STRIDE, e.id);
    for (let s = 0; s <= 12; s += 0.37) { const p = particlesAt({ ...it, size: 4 }, s); assert.ok(p.count <= MAX_PARTICLES, `${e.id}: ${p.count}`); assert.ok(p.data.every(Number.isFinite), e.id); }
    assert.deepEqual(lightAt(it, t), lightAt(it, t));
  }
});
test('nothing shows before the start, a one-off ends, and a fire that is switched off burns out', () => {
  assert.equal(particlesAt(item('campfire', { start: 3 }), 2.9).count, 0);
  assert.equal(particlesAt(item('explosion', { start: 3, length: 2, loop: false }), 2.9).count, 0);
  assert.equal(particlesAt(item('explosion', { length: 2, loop: false }), 6).count, 0);
  assert.equal(particlesAt(item('sparks', { length: 2, loop: false }), 5).count, 0);
});
test('add, set and remove are checked operations, one Undo step each, and are kept out of the words prompt', () => {
  for (const op of ['add_effect', 'set_effect', 'remove_effect']) assert.ok(!OP_NAMES.includes(op), op);
  const store = createStore(camp()), before = store.getWorld();
  store.apply([addEffectOp(before, 'campfire', [1, 0, 2])], internal);
  assert.deepEqual(effectItems(store.getWorld()), [{ id: 'campfire-1', kind: 'effect', label: 'hand_made', position: [1, 0, 2], effect: 'campfire', size: 1, start: 0, length: 10, loop: true }]);
  store.apply([{ op: 'set_effect', id: 'campfire-1', size: 99, start: 2 }], internal);
  assert.deepEqual([effectItems(store.getWorld())[0].size, effectItems(store.getWorld())[0].start], [4, 2]);
  store.apply([{ op: 'remove_effect', id: 'campfire-1' }], internal);
  assert.equal(effectItems(store.getWorld()).length, 0);
  store.undo(); store.undo(); store.undo();
  assert.deepEqual(store.getWorld(), before);
  for (const bad of [{ op: 'add_effect', id: 'x', effect: 'nothing' }, { op: 'add_effect', id: 'x', effect: 'campfire', colour: 'red' }, { op: 'add_effect', id: 'x', effect: 'file' }, { op: 'set_effect', id: 'campfire-1' }, { op: 'remove_effect', id: 'house-1' }]) {
    assert.throws(() => applyOperations(before, [bad], internal), JSON.stringify(bad));
  }
  assert.throws(() => applyOperations(before, Array.from({ length: MAX_EFFECTS + 1 }, (_, i) => ({ op: 'add_effect', id: `f${i}`, effect: 'campfire' })), internal));
});
test('old worlds load, a world with effects is valid, and a broken effect is refused', () => {
  assert.deepEqual(validateWorld(createWorld('old')), []);
  const w = applyOperations(camp(), [{ op: 'add_effect', id: 'campfire-1', effect: 'campfire', position: [0, 0, 0] }], internal);
  assert.deepEqual(validateWorld(w), []);
  const bad = structuredClone(w); bad.layers.events.items[0].size = 100;
  assert.match(validateWorld(bad).join(' '), /size must be/);
});
test('sentences place effects by themselves', () => {
  const at = (sentence) => {
    const w = camp(), i = parseIntents(sentence, w);
    assert.equal(i?.[0]?.do, 'effect', sentence);
    const r = compileIntents(w, i, { centre: { x: 1, z: 2 } });
    assert.ok(r.ok, `${sentence}: ${r.message}`);
    assert.equal(r.internal, true);
    return { ...r.ops[0], message: r.message };
  };
  assert.deepEqual([at('a campfire by the tent').effect, at('a campfire by the tent').position], ['campfire', [5, 0, 3]]);
  assert.equal(at('smoke from the chimney').effect, 'chimney_smoke');
  assert.ok(at('smoke from the chimney').position[1] > 2, 'on top of the house');
  assert.deepEqual([at('an explosion at the car after 3 seconds').start, at('an explosion at the car after 3 seconds').position[2]], [3, 8]);
  assert.equal(at('sparks at the welder').position[1], 1);
  assert.match(at('fireflies in the garden').message, /could not find “garden”/);
  for (const [s, effect] of [['add fire', 'campfire'], ['make an explosion', 'explosion'], ['smoke', 'thick_smoke'], ['sparks', 'sparks'], ['add a campfire', 'campfire'], ['add a big explosion', 'big_explosion']]) assert.equal(at(s).effect, effect, s);
});
test('other sentences are left to the words pipeline', () => {
  for (const s of ['add a fire station', 'add a fountain', 'add a tent', 'add a splash of colour', 'add a fire truck by the house', 'walk to the fire', 'a campfire by the tent and a house', 'open effects', 'remove the campfire']) {
    assert.equal(effectIntent(s), null, s);
  }
});
test('the Film prompt names the effects seen in the shot, and a level export lists them', () => {
  const w = applyOperations(camp(), [{ op: 'add_effect', id: 'campfire-1', effect: 'campfire' }, { op: 'add_effect', id: 'explosion-1', effect: 'explosion', start: 8, loop: false }], internal);
  assert.deepEqual(effectWords(w, { start: 0, end: 4 }), ['A campfire is burning.']);
  assert.match(effectWords(w, { start: 7, end: 10 }).join(' '), /small explosion/);
  assert.deepEqual(effectWords(camp(), { start: 0, end: 4 }), []);
  const level = levelManifest(w);
  assert.ok(level.ok);
  assert.match(JSON.stringify(level), /"effect":"campfire"/);
});
test('an effect file is told by its first four bytes', () => {
  assert.ok(isEffectFile(readFileSync(new URL('../site/vendor/effekseer/samples/Laser01.efk', import.meta.url))));
  assert.ok(!isEffectFile(Buffer.from('just some words')));
});
