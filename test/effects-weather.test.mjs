// Changing and removing effects by sentence, effects kept out of buildings, the roof map for rain and snow, and the effect sounds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { effectEditIntent, effectItems } from '../src/effects.mjs';
import { parseIntents, compileIntents, openSpot } from '../src/director.mjs';
import { roofGrid, roofAt, roomRects, NO_ROOF } from '../src/shelter.mjs';
import { ambienceFromScene, effectSounds } from '../src/scenesound.mjs';
import { soundRecipe, SOUNDS } from '../src/soundmake.mjs';

const item = (id, kind, x, z, extra = {}) => ({ op: 'add_item', layer: 'build', id, kind, position: [x, 0, z], ...extra });
const base = () => applyOperations(createWorld('t'), [item('house-1', 'house', 0, 0), item('house-2', 'house', 14, 0)]);
const say = (world, sentence, context = {}) => {
  const intents = parseIntents(sentence, world);
  assert.ok(intents, `not read: ${sentence}`);
  const r = compileIntents(world, intents, context);
  return { ...r, world: r.ok ? applyOperations(world, r.ops, { internal: true }) : world };
};
const lit = () => {
  let w = base();
  for (const s of ['add a campfire by the first house', 'add thick smoke by house-2', 'add sparks by house-1']) w = say(w, s).world;
  return w;
};
const of = (w, effect) => effectItems(w).filter((i) => i.effect === effect);

test('put out, remove, resize and re-time an effect by sentence, one set of operations each', () => {
  let w = lit();
  for (const s of ['put out the fire', 'put the fire out', 'please extinguish the campfire', 'remove the campfire', 'stop the fire']) {
    const r = say(w, s);
    assert.ok(r.ok, `${s}: ${r.message}`);
    assert.equal(of(r.world, 'campfire').length, 0, s);
    assert.equal(effectItems(r.world).length, 2, s);
  }
  assert.equal(of(say(w, 'make the smoke bigger').world, 'thick_smoke')[0].size, 1.5);
  assert.equal(of(say(w, 'make the smoke much smaller').world, 'thick_smoke')[0].size, 0.5);
  assert.equal(of(say(w, 'bigger smoke').world, 'thick_smoke')[0].size, 1.5);
  assert.equal(of(say(w, 'make the fire twice as big').world, 'campfire')[0].size, 2);
  assert.equal(of(say(w, 'make the fire last 20 seconds').world, 'campfire')[0].length, 20);
  assert.equal(of(say(w, 'make the sparks start after 3 seconds').world, 'sparks')[0].start, 3);
  assert.equal(effectItems(say(w, 'remove all effects').world).length, 0);
  w = say(w, 'make the smoke much bigger').world; w = say(w, 'make the smoke much bigger').world;
  assert.equal(of(w, 'thick_smoke')[0].size, 4);
  assert.match(say(w, 'make the smoke bigger').message, /cannot get any bigger/);
});
test('a named place picks the nearest one; nothing there is said plainly; things that are not effects are left alone', () => {
  let w = say(lit(), 'add a campfire by house-2').world;
  const r = say(w, 'put out the fire by house-2');
  assert.equal(of(r.world, 'campfire').length, 1);
  assert.ok(of(r.world, 'campfire')[0].position[0] < 7, 'the fire by the other house stays');
  const none = say(base(), 'put out the fire');
  assert.equal(none.ok, false);
  assert.match(none.message, /no fire effect/);
  for (const s of ['remove the campfire', 'remove the fountain', 'make the torch bigger', 'remove the portal']) assert.equal(parseIntents(s, base())?.[0]?.do === 'effect_edit', false, s);
  for (const s of ['make the house bigger', 'remove the tent', 'stop the rain', 'clear the sky', 'add smoke']) assert.equal(effectEditIntent(s), null, s);
});
test('an effect nobody pointed anywhere never lands inside a building; inside is only by asking', () => {
  const centre = { centre: { x: 0, z: 0 } };
  for (const s of ['add a campfire', 'add a campfire in the middle', 'add smoke in the middle of the view', 'add a campfire in the middle of the view', 'add a campfire by the unicorn']) {
    const r = say(base(), s, centre);
    const [x, , z] = effectItems(r.world)[0].position;
    assert.ok(Math.abs(x) > 4.3 || Math.abs(z) > 3.3, `${s} is at ${x}, ${z}, inside the house`);
    assert.match(r.message, /just outside the house/);
    assert.doesNotMatch(r.message, /could not find “the/);
  }
  const inside = say(base(), 'add a campfire in the middle of house-1', centre);
  assert.ok(Math.abs(effectItems(inside.world)[0].position[0]) < 1);
  assert.deepEqual(openSpot(base(), [30, 30]), { at: [30, 30], moved: null });
  const room = applyOperations(createWorld('r'), [{ op: 'furnish_room', prefix: 'room', origin: [0, 0, 0], room: { width: 6, depth: 5, height: 3, style: 'living', doors: [{ wall: 'south', offset: 3 }], windows: [] } }], { internal: true });
  const [rect] = roomRects(room);
  assert.ok(rect && rect.x1 - rect.x0 > 5 && rect.z1 - rect.z0 > 4);
  const spot = openSpot(room, [3, 2.5]).at;
  assert.ok(spot[0] < rect.x0 || spot[0] > rect.x1 || spot[1] < rect.z0 || spot[1] > rect.z1, `${spot} is inside the room`);
});
test('the roof map holds the highest cover over each spot, and nothing where the sky is open', () => {
  const quad = (x0, z0, x1, z1, y) => [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z0, x1, y, z1, x0, y, z1];
  const wall = [0, 0, 0, 0, 3, 0, 0, 3, 8];
  const g = roofGrid([...quad(0, 0, 4, 4, 3), ...quad(1, 1, 2, 2, 5), ...wall], [{ x0: 10, x1: 14, z0: 0, z1: 4, y: 2.5 }]);
  assert.equal(roofAt(g, 3, 3), 3);
  assert.equal(roofAt(g, 1.5, 1.5), 5);
  assert.equal(roofAt(g, 12, 2), 2.5);
  assert.equal(roofAt(g, 7, 2), NO_ROOF);
  assert.equal(roofAt(g, 2, 6), NO_ROOF);
  assert.equal(roofAt(g, -50, 2), NO_ROOF);
  assert.equal(roofAt(roofGrid([]), 0, 0), NO_ROOF);
  const wide = roofGrid(quad(0, 0, 2000, 10, 4));
  assert.ok(wide.nx <= 512);
  assert.equal(roofAt(wide, 1999, 5), 4);
});
test('effects bring their sounds into the film sound plan', () => {
  for (const k of ['fire', 'blast', 'splash']) {
    assert.ok(SOUNDS[k]);
    const r = soundRecipe(k, { seed: 2 });
    assert.ok(r.hits.length + r.tones.length > 3 && r.peak > 0, k);
    assert.deepEqual(soundRecipe(k, { seed: 2 }), r);
  }
  let w = say(base(), 'add a campfire').world;
  w = say(w, 'add a water splash after 2 seconds').world;
  w = say(w, 'add an explosion after 4 seconds').world;
  const out = ambienceFromScene(w);
  const found = (sound) => out.filter((p) => p.sound === sound);
  assert.equal(found('fire').length, 1);
  assert.equal(found('fire')[0].end, null);
  assert.equal(found('splash')[0].start, 2);
  assert.equal(found('blast')[0].start, 4);
  assert.equal(new Set(out.map((p) => p.key)).size, out.length);
  assert.equal(effectSounds(base()).length, 0);
});
