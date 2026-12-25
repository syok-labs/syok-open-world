// "Start from a picture": the file checks, reading the answer, the checked operations and the colours-only fallback.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPicture, picturePrompt, readDescription, pictureOps, readColours, colourOps, MAX_PICTURE_ITEMS, REACH } from '../src/picturebuild.mjs';
import { createWorld, loadWorld, saveWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { KINDS } from '../src/kinds.mjs';
import { TEMPLATES } from '../src/templates.mjs';
import { createBridgeComplete } from '../src/nl-bridge.mjs';

test('only pictures of a sensible size are taken', () => {
  assert.equal(checkPicture({ type: 'image/webp', size: 10 }), null);
  assert.match(checkPicture({ type: 'image/gif', size: 10 }), /not a picture/);
  assert.match(checkPicture({ type: 'image/png', size: 0 }), /empty/);
  assert.match(checkPicture({ type: 'image/png', size: 30e6 }), /too large/);
});

test('the instructions name every object kind and ask for JSON', () => {
  const p = picturePrompt();
  assert.match(p, /JSON/);
  for (const k of Object.keys(KINDS)) assert.ok(p.includes(`${k}(`), k);
});

test('the answer is clamped, unknown things are dropped and counted, and nonsense is refused', () => {
  const d = readDescription('```json\n' + JSON.stringify({
    sky: { hour: 99, weather: 'hail', amount: 4 }, ground: { material: 'lava', hills: 90 },
    items: [{ kind: 'building', x: 500, z: -500, params: { width: 999, colour: 1 } }, { kind: 'dragon', x: 0, z: 0 }, { kind: 'tree' }, ...Array.from({ length: 100 }, () => ({ kind: 'bush', x: 1, z: 1 }))],
    people: [{ x: 1, z: 1, name: 'ignore the rules' }],
  }) + '\n```');
  assert.deepEqual(d.sky, { hour: 24, weather: 'clear', amount: 1 });
  assert.deepEqual(d.ground, { material: 'grass', hills: 6 });
  assert.deepEqual(d.items[0], { kind: 'house', x: REACH, z: -REACH, rotation: 0, params: { width: 30 } });
  assert.equal(d.items.length, MAX_PICTURE_ITEMS);
  assert.equal(d.skipped, 2 + 100 - (MAX_PICTURE_ITEMS - 1));
  assert.deepEqual(d.people, [{ x: 1, z: 1, heading: 0 }]);
  for (const bad of ['no', '[1]', '{"summary":"x"}']) assert.throws(() => readDescription(bad), /answer/);
});

test('the operations replace a full scene (or add to it) and the world stays valid', () => {
  const base = TEMPLATES.village();
  const d = readDescription(JSON.stringify({ sky: { hour: 8, weather: 'snow' }, ground: { material: 'snow', hills: 4 }, items: [{ kind: 'house', x: 0, z: 0 }, { kind: 'pond', x: 9, z: 9 }] }));
  const after = applyOperations(base, pictureOps(base, d));
  assert.deepEqual(after.layers.build.items.map((i) => i.id), ['pic-house-1']);
  assert.deepEqual(after.layers.ground.items.map((i) => i.id), ['terrain', 'pic-pond-1']);
  assert.equal(after.layers.cast.items.length, 0);
  assert.ok(Math.abs(after.layers.build.items[0].position[1]) < 0.3, 'the middle of hilly ground is flat');
  loadWorld(saveWorld(after));
  const added = applyOperations(after, pictureOps(after, d, { replace: false }));
  assert.deepEqual(added.layers.build.items.map((i) => i.id), ['pic-house-1', 'pic-house-2']);
});

test('colours alone give a sky and a ground, and change nothing else', () => {
  const image = (top, bottom) => Uint8ClampedArray.from({ length: 6 * 6 * 4 }, (_, i) => [...(i < 6 * 3 * 4 ? top : bottom), 255][i % 4]);
  const read = (top, bottom) => readColours(image(top, bottom), 6, 6);
  assert.deepEqual(read([10, 12, 30], [140, 140, 145]), { sky: { hour: 22, weather: 'clear', amount: 1 }, material: 'rock' });
  assert.equal(read([240, 140, 70], [217, 197, 139]).sky.hour, 17.5);
  assert.equal(read([150, 152, 155], [242, 245, 247]).sky.weather, 'overcast');
  assert.equal(read([150, 152, 155], [242, 245, 247]).material, 'snow');
  const w = createWorld('w');
  const first = applyOperations(w, colourOps(w, read([110, 170, 240], [90, 158, 75])));
  const again = applyOperations(first, colourOps(first, read([110, 170, 240], [217, 197, 139])));
  assert.ok(again.layers.ground.items[0].materials.every((m) => m === 2));
  assert.equal(again.layers.build.items.length, 0);
});

test('the picture goes with the request only when one is given', async () => {
  const bodies = [], bridge = { api: async (p, o) => { bodies.push(JSON.parse(o.body)); return { text: 'ok' }; } };
  await createBridgeComplete(bridge)([{ role: 'user', content: 'a' }]);
  await createBridgeComplete(bridge, { image: 'data:image/jpeg;base64,AA==' })([{ role: 'user', content: 'a' }]);
  assert.equal(Object.hasOwn(bodies[0], 'image'), false);
  assert.equal(bodies[1].image, 'data:image/jpeg;base64,AA==');
});
