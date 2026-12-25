// Sway: the chain of points, which parts hang loose, names in imported models, the sentences, and worlds with and without the number.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSway, animalChains, personChains, windPose, looseName, looseNodes, swayOf, angleOf, qrot, qmul, STEP, SWAY_DEFAULT, SWAY_OFF } from '../src/sway.mjs';
import { parseSway, compileSway } from '../src/swaywords.mjs';
import { parseIntents, compileIntents, wants, findPeople } from '../src/director.mjs';
import { applyOperations, checkOperation, OP_NAMES } from '../src/ops.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { buildKind, kindDef } from '../src/kinds.mjs';
import { ANIMAL_KIND_NAMES } from '../src/kinds-animals.mjs';
import { figureParts, lookFromId } from '../src/look.mjs';
import { buildCastPlan } from '../src/editor/shoot-panel.mjs';
import { buildScene, sceneToGlbParts } from '../src/editor/scene.mjs';
import { pickTool } from '../src/toolpick.mjs';
import { levelManifest } from '../src/levelexport.mjs';
import { worldToFragment, fragmentToWorld } from '../src/share.mjs';

const still = () => ({ position: [0, 0, 0], heading: 0 });
// stands until 1 s, walks along +z at 1.5 m/s for 2 s, then stands again
const walk = (t) => ({ position: [0, 0, 1.5 * Math.min(2, Math.max(0, t - 1))], heading: 0 });
const tail = [{ name: 'tail', type: 'tail', segments: [{ pivot: [0, 0.5, 0], tip: [0, 0.5, -0.25] }, { pivot: [0, 0.5, -0.25], tip: [0, 0.7, -0.25] }] }];
const deg = (q) => (angleOf(q) * 180) / Math.PI;
const most = (s, t) => Math.max(...s.at(t).flat().map(deg));

test('a chain at rest stays exactly at rest', () => {
  const s = createSway(still, tail);
  for (const t of [0, 0.5, 3, 60]) assert.deepEqual(s.at(t), [[[0, 0, 0, 1], [0, 0, 0, 1]]]);
});
test('it lags behind on a sudden move, then settles', () => {
  const s = createSway(walk, tail);
  assert.equal(most(s, 1), 0);
  assert.ok(most(s, 1.2) > 5, String(most(s, 1.2)));
  // walking forward (+z), the upright piece at the end of the tail tips backward
  const tip = qrot(qmul(...s.at(1.2)[0]), [0, 1, 0]);
  assert.ok(tip[2] < -0.05, String(tip));
  assert.ok(most(s, 8) < 0.5, String(most(s, 8)));
});
test('the same time gives the same numbers, however it is reached', () => {
  const a = createSway(walk, tail), b = createSway(walk, tail);
  const want = a.at(2.5);
  b.at(9); b.at(0.3); b.at(4);
  assert.deepEqual(b.at(2.5), want);
  assert.deepEqual(a.at(2.5), want);
  assert.deepEqual(createSway(walk, tail).at(2.5), want);
  assert.deepEqual(a.at(2.5 + STEP / 8), want, 'times within one step share a pose');
});
test('nothing explodes for any slider value, a jump of the root or a 10 second jump in time', () => {
  const wild = (t) => ({ position: [Math.floor(t * 3) % 2 ? 40 : -40, (t * 7) % 3, t * 60], heading: (t * 777) % 360 });
  for (let sway = 0; sway < SWAY_OFF; sway += 0.5) for (const wind of [-1, 0, 1]) for (const size of [0.01, 0.2, 8]) {
    const chains = [{ name: 'x', type: 'cape', segments: [{ pivot: [0, 1, 0], tip: [0, 1 - size, 0] }, { pivot: [0, 1 - size, 0], tip: [0, 1 - 2 * size, 0] }] }];
    const s = createSway(wild, chains, { sway, wind });
    for (const t of [0.1, 10.1, 3, 13, 600, 99999]) for (const q of s.at(t).flat()) {
      assert.ok(q.every(Number.isFinite), `${sway} ${size} ${t}`);
      assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-6);
      assert.ok(deg(q) <= 180);
    }
  }
});
test('softer swings further than stiffer, and off is nothing at all', () => {
  const peak = (sway) => Math.max(...[1.1, 1.2, 1.3, 1.5, 3.2, 3.4].map((t) => most(createSway(walk, tail, { sway }), t)));
  assert.ok(peak(1) > peak(SWAY_DEFAULT) && peak(SWAY_DEFAULT) > peak(9), `${peak(1)} ${peak(5)} ${peak(9)}`);
  assert.equal(createSway(walk, tail, { sway: SWAY_OFF }), null);
  assert.equal(createSway(walk, []), null);
});
test('wind holds a loose part to its side; without wind it stays at rest', () => {
  const hang = [{ name: 'hair', type: 'hair', segments: [{ pivot: [0, 1.6, 0], tip: [0, 1.2, 0] }] }];
  const east = qrot(createSway(still, hang, { wind: 1 }).at(3)[0][0], [0, -1, 0]), west = qrot(createSway(still, hang, { wind: -1 }).at(3)[0][0], [0, -1, 0]);
  assert.ok(east[0] > 0.1 && west[0] < -0.1, `${east} ${west}`);
  assert.equal(createSway(still, hang, { wind: 0 }).at(3)[0][0][3], 1);
});

test('which animals have which loose parts; they look the same at rest', () => {
  const types = Object.fromEntries(ANIMAL_KIND_NAMES.map((k) => [k.slice(7), [...new Set(animalChains(buildKind(k)).map((c) => c.name))].sort().join(' ')]));
  const both = 'earL earR tail';
  assert.deepEqual(types, { dog: both, cat: both, horse: both, cow: both, sheep: both, pig: both, chicken: 'tail', duck: 'tail', bird: 'tail', deer: both, bear: both,
    elephant: both, lion: both, monkey: both, fish: 'tail', shark: 'tail', dolphin: 'tail', crocodile: 'tail', snake: '', rabbit: both });
  assert.equal(animalChains(buildKind('animal_dog'))[2].segments.length, 2, 'a dog tail has two pieces');
  // size scales the joint with the part
  const big = kindDef('animal_dog').build({ size: 2 }).find((p) => p.loose === 'tail'), one = buildKind('animal_dog').find((p) => p.loose === 'tail');
  assert.deepEqual(big.hinge, one.hinge.map((v) => Math.round(v * 2e4) / 1e4));
});
test('long hair swings out behind but hardly ever into the head and back, even on a sudden stop', () => {
  const hair = personChains(figureParts({ ...lookFromId('p'), head: 'long_hair', bottom: 'trousers' }));
  for (const sway of [0, 5, 9]) {
    const s = createSway(walk, hair, { sway });
    let back = 0, forward = 0;
    for (let t = 0; t <= 5; t += 0.05) { const z = qrot(s.at(t)[0][0], [0, -1, 0])[2]; back = Math.min(back, z); forward = Math.max(forward, z); }
    assert.ok(back < -0.02, `it trails when she sets off (${sway}: ${back})`);
    assert.ok(forward < 0.06, `and stays out of the body when she stops (${sway}: ${forward})`);
  }
});
test('people: only what is really on the figure', () => {
  const look = { ...lookFromId('a'), head: 'short_hair', bottom: 'trousers' };
  assert.deepEqual(personChains(figureParts(look)), []);
  assert.deepEqual(personChains(figureParts({ ...look, head: 'long_hair', bottom: 'skirt' })).map((c) => c.type), ['skirt', 'hair']);
  assert.deepEqual(personChains(figureParts({ ...look, head: 'headscarf', bottom: 'sarong' })).map((c) => c.type), ['skirt', 'scarf']);
  assert.deepEqual(personChains(figureParts({ ...look, head: 'long_hair' }, { realHead: true })), [], 'a real head has no hair drawn');
});

test('names in an imported model: the loose ones, and nothing else', () => {
  const yes = { Tail: 'tail', tail_01: 'tail', TAIL: 'tail', 'tail.001': 'tail', mixamorigTail1: 'tail', TailBone: 'tail', Ear_L: 'ear', leftEar: 'ear', 'ears': 'ear', LeftEar: 'ear', rightear: 'ear',
    Hair: 'hair', HairFront: 'hair', J_Sec_Hair1_01: 'hair', ponytail: 'hair', Cape: 'cape', 'cape-2': 'cape', Cloak: 'cape', Cloth: 'cloth', SkirtBack: 'skirt', Scarf: 'cloth', Flag: 'flag', flags: 'flag', Antenna_R: 'antenna', antennae: 'antenna' };
  for (const [name, type] of Object.entries(yes)) assert.equal(looseName(name), type, name);
  for (const name of ['Forearm', 'forearm_L', 'Bear', 'Chair', 'Gear', 'Detail', 'Retail', 'Cocktail', 'Landscape', 'Escape', 'Earth', 'Rear', 'Heart', 'Flagstone', 'Hairdresser', 'Clothesline_post', 'Head', 'Spine', 'Hips', 'LeftArm', 'Leg', 'Body', 'Wheel', '', undefined]) assert.equal(looseName(name), null, String(name));
});
test('named pieces of a model: topmost first, pieces under them follow, a piece being animated is left alone', () => {
  const n = (name, ...children) => ({ name, children });
  const tree = n('root', n('Hips', n('Tail1', n('Tail2', n('helper', n('Tail3')))), n('Spine', n('Forearm'), n('Ear_L'))), n('Cape'));
  assert.deepEqual(looseNodes(tree).map((c) => [c.type, c.nodes.map((x) => x.name)]), [['tail', ['Tail1', 'Tail2', 'Tail3']], ['ear', ['Ear_L']], ['cape', ['Cape']]]);
  assert.deepEqual(looseNodes(tree, new Set(['Tail1', 'Cape'])).map((c) => c.type), ['ear']);
});

test('flags and tree tops: still without wind, the same at the same time with it', () => {
  const flag = buildKind('flag').find((p) => p.loose), tree = buildKind('tree').find((p) => p.loose);
  assert.equal(flag.loose, 'flag'); assert.equal(tree.loose, 'top');
  assert.ok(buildKind('palm_tree').filter((p) => p.loose === 'top').length >= 8);
  assert.equal(windPose(flag, 0, 0, 2), null);
  assert.equal(windPose(buildKind('house')[0], 1, 0, 2), null);
  assert.deepEqual(windPose(tree, 0.8, 30, 2.5, 0.2), windPose(tree, 0.8, 30, 2.5, 0.2));
  // the flag streams downwind whatever way its pole was turned, and the tree top leans downwind
  for (const rotationY of [0, 90, 180, 250]) for (const wind of [1, -1]) {
    const r = (rotationY * Math.PI) / 180, along = qrot(windPose(flag, wind, rotationY, 1).turn, [Math.cos(r), 0, -Math.sin(r)]);
    assert.ok(along[0] * wind > 0.8, `${rotationY} ${wind} ${along}`);
  }
  assert.ok(qrot(windPose(tree, 1, 0, 1).turn, [0, 1, 0])[0] > 0.02);
});

const world = () => applyOperations(createWorld('Sway'), [
  { op: 'add_cast', id: 'dog-1', kind: 'animal_dog', name: 'Rex', position: [0, 0, 0] },
  { op: 'add_cast', id: 'cat-1', kind: 'animal_cat', name: 'Mimi', position: [2, 0, 0] },
  { op: 'add_cast', id: 'p1', kind: 'person', name: 'Mei', position: [4, 0, 0] },
  { op: 'set_look', id: 'p1', head: 'long_hair', bottom: 'skirt' },
  { op: 'add_cast', id: 'car-1', kind: 'vehicle', position: [8, 0, 0] },
], { internal: true });

test('the number is optional, one operation is one change, and old worlds are untouched', () => {
  const w = world();
  assert.deepEqual(validateWorld(w), []);
  assert.ok(!JSON.stringify(w).includes('"sway"'));
  assert.equal(swayOf(w.layers.cast.items[0]), SWAY_DEFAULT);
  assert.ok(!OP_NAMES.includes('set_sway'), 'never offered to a model');
  const soft = applyOperations(w, [{ op: 'set_sway', layer: 'cast', id: 'dog-1', sway: 2 }], { internal: true });
  assert.equal(soft.layers.cast.items[0].sway, 2);
  assert.deepEqual(validateWorld(soft), []);
  assert.deepEqual(applyOperations(soft, [{ op: 'set_sway', layer: 'cast', id: 'dog-1', sway: SWAY_DEFAULT }], { internal: true }), w, 'the middle stores nothing');
  for (const bad of [-1, 11, NaN, '3']) assert.notEqual(checkOperation({ op: 'set_sway', layer: 'cast', id: 'dog-1', sway: bad }, { internal: true }), null);
  assert.throws(() => applyOperations(w, [{ op: 'set_sway', layer: 'cast', id: 'car-1', sway: 3 }], { internal: true }), /nothing that can sway/);
  const broken = structuredClone(w); broken.layers.cast.items[0].sway = 99;
  assert.ok(validateWorld(broken).some((e) => /sway/.test(e)));
  // a moving or set number keeps through other changes to the person
  const moved = applyOperations(soft, [{ op: 'set_cast', id: 'dog-1', position: [1, 0, 1] }]);
  assert.equal(moved.layers.cast.items[0].sway, 2);
});
test('the plan carries the number and the wind only when there are any', () => {
  const plan = buildCastPlan(world())[0];
  assert.ok(!('sway' in plan) && !('wind' in plan));
  const w = applyOperations(world(), [{ op: 'set_sway', layer: 'cast', id: 'dog-1', sway: 8 }, { op: 'set_sky', wind: 0.5 }], { internal: true });
  const next = buildCastPlan(w)[0];
  assert.equal(next.sway, 8); assert.equal(next.wind, 0.5);
});
test('export keeps the rest pose: wind changes nothing in the exported shapes', () => {
  const w = applyOperations(world(), [{ op: 'add_item', layer: 'build', id: 'flag-1', kind: 'flag', position: [0, 0, 5] }]);
  const windy = applyOperations(w, [{ op: 'set_sky', wind: 1 }]);
  assert.deepEqual(sceneToGlbParts(buildScene(windy)), sceneToGlbParts(buildScene(w)));
});

const FIND = { people: findPeople };
const run = (sentence, w = world(), context = {}) => {
  const intents = parseIntents(sentence, w);
  assert.ok(intents, sentence);
  assert.equal(intents[0].do, 'sway', sentence);
  const r = compileIntents(w, intents, context);
  return { ...r, sways: Object.fromEntries(r.ops.map((o) => [o.id, o.sway])) };
};
test('sentences are done on this device, in one change, and the line says Sway', () => {
  const cases = [
    ['make the tail stiffer', { 'dog-1': 7, 'cat-1': 7 }], ['turn off sway for Rex', { 'dog-1': 10 }], ['Turn off the sway', { 'dog-1': 10, 'cat-1': 10, p1: 10 }],
    ['more sway', { 'dog-1': 3, 'cat-1': 3, p1: 3 }], ['less sway for Mei', { p1: 7 }], ['stop the hair moving', { p1: 10 }], ["make Rex's ears a bit softer", { 'dog-1': 4 }],
    ['make Mimi less floppy', { 'cat-1': 7 }], ['make the dog floppier', { 'dog-1': 3 }], ['stiffer tail', { 'dog-1': 7, 'cat-1': 7 }], ["make Mei's skirt sway more", { p1: 3 }],
    ["stop Rex's tail wagging", { 'dog-1': 10 }], ['make her hair softer', { p1: 3 }],
  ];
  for (const [sentence, want] of cases) {
    const r = run(sentence);
    assert.ok(r.ok, `${sentence}: ${r.message}`);
    assert.deepEqual(r.sways, want, sentence);
    assert.match(r.message, /Sway/, sentence);
    assert.ok(wants(sentence, world()), sentence);
  }
});
test('the selected one comes first; turning on again, and plain answers when nothing changes', () => {
  assert.deepEqual(run('make it less floppy', world(), { selected: 'cat-1' }).sways, { 'cat-1': 7 });
  assert.deepEqual(run('more sway', world(), { selected: 'p1' }).sways, { p1: 3 });
  const off = applyOperations(world(), [{ op: 'set_sway', layer: 'cast', id: 'dog-1', sway: 10 }], { internal: true });
  assert.deepEqual(run('turn on sway for Rex', off).sways, { 'dog-1': 5 });
  assert.match(run('make the tail move', world()).message, /Sway is already on/);
  assert.match(run('turn off sway for Rex', off).message, /already off/);
  const cape = run('make her cape softer', world(), { selected: 'p1' });
  assert.equal(cape.ok, false);
  assert.match(cape.message, /Sway: Mei has no cape\. What can sway on Mei: skirt and long hair\./);
  assert.match(run('stop the flag moving').message, /follow the wind/);
  // an imported model may have a cape: its pieces are in its file, so the sentence reaches it
  const m = applyOperations(world(), [{ op: 'place_model', id: 'model-1', position: [0, 0, 3], model: { hash: 'a'.repeat(64), name: 'hero.glb', size: 10 } }], { internal: true });
  assert.deepEqual(run('make her cape softer', m, { selected: 'model-1' }).sways, { 'model-1': 3 });
  assert.deepEqual(run('make the cape stiffer', m).sways, { 'model-1': 7 });
});
test('ordinary sentences are not taken', () => {
  for (const s of ['make the light softer', 'make it softer', 'make it rain', 'stop the rain', 'stop Rex moving', 'make Rex move to the tree', 'add a tree with a flag', 'make the house bigger', 'the tail of the river', 'make her walk around the house', 'make the boxes fall', 'move the flag left', 'turn off the lights', 'no more smoke']) {
    assert.equal(parseSway(s, world(), FIND), null, s);
  }
});
test('the tool book finds the tool', () => {
  for (const s of ['make the tail move', 'sway settings', 'make it less floppy', 'turn off sway']) assert.equal(pickTool(s)?.tool.id, 'sway', s);
});
test('compileSway with nothing that can sway says so', () => {
  const r = compileSway(createWorld('x'), { do: 'sway', set: 'off' }, {}, FIND);
  assert.match(r.error, /nothing here/);
});

test('fits: a share link and a saved copy keep the setting; the level export is the same with or without it', () => {
  const plain = applyOperations(createWorld('Fit'), [{ op: 'add_cast', id: 'dog-1', kind: 'animal_dog', name: 'Rex', position: [0, 0, 0] }]);
  const set = applyOperations(plain, [{ op: 'set_sway', layer: 'cast', id: 'dog-1', sway: 8 }], { internal: true });
  const opened = fragmentToWorld(worldToFragment(set));
  assert.equal((opened.world ?? opened).layers.cast.items[0].sway, 8);
  assert.equal(JSON.parse(JSON.stringify(set)).layers.cast.items[0].sway, 8);
  const level = (w) => levelManifest(w).manifest.spawns;
  assert.deepEqual(level(set), level(plain));
});
