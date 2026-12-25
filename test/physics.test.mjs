// Falling and colliding, with the real vendored Jolt library (the same files the page loads).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createWorld, validateWorld, loadWorld, saveWorld } from '../src/world.mjs';
import { applyOperations, OP_NAMES } from '../src/ops.mjs';
import { bakeMotion, partsOf } from '../src/physics.mjs';
import { poseAt, currentMotion, looseItems, motionKey, canBeLoose, turnVector, MAX_LOOSE } from '../src/motion.mjs';
import { parseFall, autoLoose } from '../src/falling.mjs';
import { parseIntents, compileIntents, wants } from '../src/director.mjs';
import { createTerrain, sampleHeight } from '../src/terrain.mjs';
import { worldToFragment, fragmentToWorld } from '../src/share.mjs';
import { kindDef, KINDS } from '../src/kinds.mjs';

let J;
before(async () => { J = await (await import('../site/vendor/jolt/jolt-physics.wasm.js')).default(); });

const item = (id, kind, position, extra = {}) => ({ id, kind, label: 'hand_made', position, ...extra });
const loose = (id, kind, position, extra = {}) => item(id, kind, position, { loose: true, ...extra });
const scene = (build = [], ground = []) => { const w = createWorld('falling'); w.layers.build.items.push(...build); w.layers.ground.items.push(...ground); return w; };
const bake = (w, seconds = 5) => { const r = bakeMotion(J, w, seconds); assert.ok(r.ok, r.message); return r.motion; };
const track = (m, id) => m.tracks.find((t) => t.id === id);
const end = (m, id) => poseAt(track(m, id), m.rate, m.seconds);
const tilt = (p) => (2 * Math.acos(Math.min(1, Math.abs(p.turn[3]))) * 180) / Math.PI;
// the lowest point of an item's parts in a pose
const lowest = (it, p) => {
  let low = Infinity;
  for (const part of partsOf(it)) for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const local = [part.offset[0] + (sx * part.size[0]) / 2, part.offset[1] + (sy * part.size[1]) / 2, part.offset[2] + (sz * part.size[2]) / 2];
    low = Math.min(low, part.shape === 'sphere' ? p.position[1] + turnVector(p.turn, [part.offset[0], part.offset[1], part.offset[2]])[1] - part.size[1] / 2 : p.position[1] + turnVector(p.turn, local)[1]);
  }
  return low;
};
// Carries out a sentence the way the page does, then bakes.
function say(w, sentence, context = {}, seconds = 8) {
  const intents = parseIntents(sentence, w);
  assert.ok(intents, `not read: ${sentence}`);
  const r = compileIntents(w, intents, context);
  assert.ok(r.ok, r.message);
  const next = applyOperations(w, r.ops, { internal: true });
  return { world: next, message: r.message, motion: bake(next, seconds) };
}

test('a box dropped above flat ground comes to rest on it', () => {
  const m = bake(scene([loose('c', 'crate', [0, 3, 0])]));
  const t = track(m, 'c');
  assert.deepEqual(poseAt(t, m.rate, 0).position.map((v) => Math.round(v * 100) / 100), [0, 3, 0], 'it starts where it was placed');
  const p = end(m, 'c');
  assert.ok(Math.abs(p.position[1]) < 0.02, `rests at ${p.position[1]}`);
  assert.ok(Math.abs(p.position[0]) < 0.05 && Math.abs(p.position[2]) < 0.05 && tilt(p) < 2);
  assert.ok(t.frames.length / 7 < 5 * 15, 'frames after it came to rest are not kept');
});

test('a box dropped on a solid thing lands on top of it, not through it', () => {
  const m = bake(scene([item('low', 'crate', [0, 0, 0]), loose('c', 'crate', [0, 3, 0])]));
  assert.ok(Math.abs(end(m, 'c').position[1] - 0.9) < 0.03);
  assert.equal(track(m, 'low'), undefined, 'a thing that is not loose never moves');
});

test('a stack left alone stands; pushed, it falls over', () => {
  const stack = (push) => scene([0, 1, 2].map((i) => loose(`c${i}`, 'crate', [0, i * 0.9, 0], push ? { push: [0, -5] } : {})));
  assert.ok(Math.abs(end(bake(stack(false)), 'c2').position[1] - 1.8) < 0.03);
  const m = bake(stack(true));
  assert.ok(end(m, 'c2').position[1] < 0.6, 'the top crate came down');
  assert.ok(end(m, 'c2').position[2] < -1, 'away along the push');
});

test('a ball rolls down a slope', () => {
  const t = createTerrain({ size: 33, cell: 1 });
  for (let j = 0; j < 33; j++) for (let i = 0; i < 33; i++) t.heights[j * 33 + i] = (32 - i) * 0.2;   // falls towards +x
  const y = sampleHeight(t, 8, 16);
  const m = bake(scene([loose('b', 'ball', [8, y, 16])], [t]));
  const p = end(m, 'b');
  assert.ok(p.position[0] > 14, `rolled to x ${p.position[0]}`);
  assert.ok(p.position[1] < y - 1, 'and went down');
  // never under the ground on the way (the bottom of a turning ball is under its middle)
  for (let s = 0; s <= 5; s += 0.2) {
    const q = poseAt(track(m, 'b'), m.rate, s), middle = turnVector(q.turn, [0, 0.3, 0]).map((v, k) => v + q.position[k]);
    assert.ok(middle[1] - 0.3 > sampleHeight(t, middle[0], middle[2]) - 0.06, `under the slope at ${s} s`);
  }
});

test('a loose thing never ends below the ground, even when placed inside it', () => {
  const list = [loose('deep', 'crate', [0, -4, 0]), loose('fast', 'crate', [4, 40, 0]), loose('chair', 'chair', [8, 0, 0], { push: [20, 20] }), loose('ball', 'ball', [12, 6, 0]), loose('tree', 'tree', [20, 2, 0], { push: [3, 0] })];
  const m = bake(scene(list), 8);
  for (const it of list) assert.ok(lowest(it, end(m, it.id)) > -0.06, `${it.id} ${lowest(it, end(m, it.id))}`);
});

test('the same world gives exactly the same numbers, on this and on other machines', () => {
  const w = scene([...Array.from({ length: 8 }, (_, i) => loose(`c${i}`, 'crate', [(i % 2) * 0.4, i * 1.1, 0], { push: [2, -1], rotationY: i * 13 })), loose('b', 'ball', [5, 3, 0], { push: [-4, 0] })]);
  const a = bake(w), b = bake(w);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  // pinned: written on the machine that made this test, checked again wherever the tests run
  assert.equal(createHash('sha256').update(JSON.stringify(a.tracks)).digest('hex'), 'bd215d63704e46e68c4c395cedde20218088b4cd1ebe04188c745916714b7133');
});

test('limits: more than 60 loose things or more than 20 seconds bakes nothing and says why', () => {
  const many = scene(Array.from({ length: MAX_LOOSE + 1 }, (_, i) => loose(`c${i}`, 'crate', [i * 2, 0, 0])));
  assert.match(bakeMotion(J, many, 5).message, /at most 60 loose things and this scene has 61, so nothing was worked out/);
  assert.match(bakeMotion(J, scene([loose('c', 'crate', [0, 0, 0])]), 21).message, /up to 20 seconds/);
  assert.equal(bakeMotion(J, scene([]), 5).ok, false);
  assert.ok(bakeMotion(J, scene(many.layers.build.items.slice(0, MAX_LOOSE)), 20).ok);
});

test('the motion goes stale when the world it came from changes, not when a thing is renamed or repainted', () => {
  const w = scene([loose('c', 'crate', [0, 3, 0]), item('h', 'house', [20, 0, 0])]);
  w.motion = bake(w);
  assert.deepEqual(validateWorld(w), []);
  assert.ok(currentMotion(w, 5));
  assert.equal(currentMotion(w, 6), null, 'another shot length');
  const named = applyOperations(w, [{ op: 'set_material', layer: 'build', id: 'h', material: 'wood' }], { internal: true });
  assert.ok(currentMotion(named, 5));
  for (const op of [{ op: 'move_item', layer: 'build', id: 'c', position: [1, 3, 0] }, { op: 'move_item', layer: 'build', id: 'h', position: [0, 0, 0] }, { op: 'remove_item', layer: 'build', id: 'c' }]) {
    assert.equal(currentMotion(applyOperations(w, [op]), 5), null, op.op);
  }
  assert.equal(motionKey(w, 5), w.motion.key);
});

test('the two operations are for the editor only; a bad motion or push makes the world invalid; old worlds load', () => {
  assert.ok(!OP_NAMES.includes('set_loose') && !OP_NAMES.includes('set_motion'));
  const w = scene([item('c', 'crate', [0, 0, 0]), item('r', 'road', [0, 0, 0])]);
  assert.throws(() => applyOperations(w, [{ op: 'set_loose', layer: 'build', id: 'c', loose: true }]), /unknown operation/);
  assert.throws(() => applyOperations(w, [{ op: 'set_loose', layer: 'build', id: 'r', loose: true }], { internal: true }), /cannot be made loose/);
  assert.throws(() => applyOperations(w, [{ op: 'set_loose', layer: 'build', id: 'c', loose: true, push: [99, 0] }], { internal: true }), /push/);
  assert.throws(() => applyOperations(w, [{ op: 'set_motion', motion: { version: 1 } }], { internal: true }), /motion/);
  const on = applyOperations(w, [{ op: 'set_loose', layer: 'build', id: 'c', loose: true, push: [1, 0] }], { internal: true });
  assert.equal(looseItems(on).length, 1);
  const off = applyOperations(on, [{ op: 'set_loose', layer: 'build', id: 'c', loose: false }], { internal: true });
  assert.deepEqual(off.layers.build.items[0], w.layers.build.items[0]);
  for (const bad of [{ version: 2 }, { version: 1, rate: 15, seconds: 5, key: 'k', tracks: [{ layer: 'build', id: 'c', pivot: [0, 0, 0], frames: [1, 2, 3] }] }]) assert.ok(validateWorld({ ...w, motion: bad }).length);
  assert.ok(validateWorld(scene([item('c', 'crate', [0, 0, 0], { loose: 'yes' })])).length);
  assert.deepEqual(validateWorld(createWorld('old')), []);
  on.motion = bake(on);
  const back = loadWorld(saveWorld(on));
  assert.deepEqual(back.motion, on.motion);
  assert.ok(currentMotion(back, 5), 'still current after save and load');
});

test('a share link leaves the baked numbers out and keeps the loose marks, so the motion is worked out again the same', () => {
  const w = scene([loose('c', 'crate', [0, 3, 0])]);
  w.motion = bake(w);
  const got = fragmentToWorld(worldToFragment(w));
  const back = got.world ?? got;
  assert.equal(back.motion, undefined);
  assert.equal(back.layers.build.items[0].loose, true);
  assert.deepEqual(bake(back), w.motion);
});

test('crate and ball are hidden kinds; flat things and models cannot be loose', () => {
  for (const k of ['crate', 'ball']) assert.ok(kindDef(k) && !KINDS[k], k);
  for (const k of ['road', 'pond', 'hill_marker', 'sea_water']) assert.equal(canBeLoose('build', { kind: k }), false, k);
  assert.equal(canBeLoose('cast', { kind: 'crate' }), false);
  assert.equal(canBeLoose('build', { kind: 'house', model: {} }), false);
});

test('the sentence forms: stack, knock over, fall, drop, push and roll', () => {
  let r = say(createWorld('s'), 'stack crates and knock them over');
  assert.match(r.message, /Stacked 3 crates and knocked them over with Falling and colliding/);
  assert.equal(looseItems(r.world).length, 3);
  assert.ok(end(r.motion, 'crate-3').position[1] < 0.6);

  r = say(createWorld('s'), 'Stack six crates.');
  assert.equal(r.world.layers.build.items.length, 6);
  assert.ok(end(r.motion, 'crate-6').position[1] > 1.7, 'the stack stands');
  const knocked = say(r.world, 'knock the crates over');
  assert.ok(end(knocked.motion, 'crate-6').position[1] < 1);

  const old = scene([item('stack-1', 'crate_stack', [0, 0, 0])]);
  r = say(old, 'make the boxes fall');
  assert.deepEqual(r.world.layers.build.items.map((i) => i.kind), ['crate', 'crate', 'crate'], 'a stack made as one thing comes apart');
  assert.ok(r.motion.tracks.every((t) => tilt(end(r.motion, t.id)) > 45));

  r = say(createWorld('s'), 'drop a ball');
  assert.equal(r.world.layers.build.items[0].position[1], 3);
  assert.ok(Math.abs(end(r.motion, 'ball-1').position[1]) < 0.05);
  r = say(scene([item('chair-1', 'chair', [0, 0, 0])]), 'drop it', { selected: 'chair-1' });
  assert.equal(r.world.layers.build.items[0].position[1], 3);
  r = say(scene([item('chair-1', 'chair', [0, 0, 0])]), 'push the chair left', {}, 3);
  assert.ok(end(r.motion, 'chair-1').position[0] < -0.3);

  r = say(createWorld('s'), 'let the ball roll down the hill');
  assert.match(r.message, /There is no hill here/);
  r = say(scene([], [item('hill', 'hill_marker', [0, 0, 0])]), 'let the ball roll down the hill');
  assert.match(r.message, /on the hill and let it roll down/);
  assert.ok(end(r.motion, 'ball-1').position[2] > 8 && end(r.motion, 'ball-1').position[1] < 1);

  // the push comes from the side the person looks from
  const from = (x) => say(scene([item('c', 'crate', [0, 0, 0])]), 'knock the crate over', { viewFrom: [x, 3, 0] }).motion;
  assert.ok(end(from(10), 'c').position[0] < -0.2);
  assert.ok(end(from(-10), 'c').position[0] > 0.2);
});

test('other sentences are not taken: building, walking, and words about people', () => {
  const w = scene([item('house-1', 'house', [0, 0, 0])]);
  w.layers.cast.items.push({ id: 'person-1', kind: 'person', name: 'Mei', label: 'hand_made', position: [3, 0, 3], heading: 0, scale: 1 });
  const find = { places: () => [], people: (world, ref) => (/^mei$/i.test(ref) ? [1] : []) };
  for (const s of ['add a waterfall', 'build a house', 'knock on the door', 'roll the credits', 'push the button', 'drop the weather', 'make Mei fall', 'push him', 'Mei walks to the house', 'make it rain', 'add falling snow']) {
    assert.equal(parseFall(s, w, find), null, s);
    assert.ok(!parseIntents(s, w)?.some((i) => i.do === 'fall'), s);
  }
  assert.ok(wants('make the boxes fall', w));
  assert.match(compileIntents(w, parseIntents('drop it', w), {}).message, /Click the thing first/);
  assert.match(compileIntents(w, parseIntents('knock the crates over', w), {}).message, /There is no crates here/);
});

test('what the words box adds in the air or on top of something is loose by itself; what it adds on the ground is not', () => {
  const before = scene([item('h', 'house', [0, 0, 0])]);
  const after = applyOperations(before, [{ op: 'add_item', layer: 'build', id: 'up', kind: 'crate', position: [5, 2, 0] }, { op: 'add_item', layer: 'build', id: 'down', kind: 'crate', position: [8, 0, 0] }]);
  assert.deepEqual(autoLoose(before, after), [{ op: 'set_loose', layer: 'build', id: 'up', loose: true }]);
});
