// The director (src/director.mjs): which sentences it takes, what it makes of them, and that it never guesses a name or a place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { rigPose } from '../src/camrig.mjs';
import { buildCastPlan, poseAt, routeOf, cameraList } from '../src/editor/shoot-panel.mjs';
import { buildTemplate, TEMPLATE_NAMES } from '../src/templates.mjs';
import { DIRECTOR_PROMPT_MAX, wants, parseIntents, compileIntents, answer, directorPrompt, askModel, findPlaces } from '../src/director.mjs';

const world = () => applyOperations(createWorld('w'), [
  { op: 'add_cast', id: 'person-1', kind: 'person', name: 'Along', role: 'hunter', position: [-6, 0, 4] },
  { op: 'add_cast', id: 'person-2', kind: 'person', name: 'Mei', position: [-4.5, 0, 4] },
  { op: 'add_item', layer: 'build', id: 'cave-1', kind: 'house', position: [6, 0, -4] },
  { op: 'add_item', layer: 'build', id: 'tree-1', kind: 'tree', position: [0, 0, 0] },
]);
const run = (w, sentence, context) => {
  const intents = parseIntents(sentence, w);
  assert.ok(intents, `not read with no model: ${sentence}`);
  const r = compileIntents(w, intents, context);
  return { ...r, intents, world: r.ok ? applyOperations(w, r.ops, { internal: r.internal }) : w };
};
const cams = (w) => cameraList(w).map((c) => ({ ...c, at: c.keyframes[0].position, look: c.keyframes[0].target }));
const endOf = (w, id) => poseAt(buildCastPlan(w).find((e) => e.id === id), 600).position;

test('director sentences are taken; building and changing sentences stay with the words box', () => {
  const w = world();
  for (const s of ['Along runs to the cave mouth', 'give me three shots of the two of them talking', 'follow her with a medium shot', 'walk Along to the tree',
    'reverse shot of camera 2', 'three shots', 'a close-up of Mei', 'film them talking', 'Bob walks to the tree', 'have them circle the tree', 'call person 1 Ali', 'a wide of the two of them', 'give me a wide', 'reverse shot', 'give me a wide and two close-ups']) assert.ok(wants(s, w), s);
  for (const s of ['add a lighthouse', 'add another lighthouse', 'move the house to the left', 'make it night', 'add a road that runs to the house', 'put the bridge at street level',
    'make the city twice as big', 'build a street corner in Berlin', 'remove the tree', 'add a camera', 'remove camera 1', 'the river runs to the sea', 'make the tower taller',
    'put a house next to the camera', 'add three trees in a row', 'put a wide road on the left', 'make a wide bridge', 'add a wide, flat house', 'reverse the order of the houses', 'make a medium house']) assert.ok(!wants(s, w), s);
});

test('"Along runs to the cave mouth" makes a path that ends at the front of the cave, with timing, in one Undo step', () => {
  const store = createStore(world());
  const before = store.getWorld();
  const r = run(before, 'Along runs to the cave mouth');
  assert.ok(r.ok, r.message);
  store.apply(r.ops);
  const w = store.getWorld();
  const route = routeOf(w, 'person-1');
  assert.equal(route.speed, 4);
  assert.deepEqual(route.points[0], [-6, 4]);
  const [x, , z] = endOf(w, 'person-1');
  assert.ok(Math.abs(x - 6) < 0.01 && z > -4 + 2.9 && z < -4 + 4.6, `just in front of the cave, not inside it: ${x},${z}`);
  assert.match(r.message, /Along runs [\d.]+ m to the front of the cave in [\d.]+ s\./);
  assert.ok(store.undo());
  assert.deepEqual(store.getWorld(), before);
});

test('three shots of two people: medium close-up at 50 mm, its true reverse, and a wide, all on one side of the line', () => {
  const store = createStore(world());
  const before = store.getWorld();
  const r = run(before, 'give me three shots of the two of them talking');
  assert.ok(r.ok, r.message);
  store.apply(r.ops);
  const w = store.getWorld();
  const [a, b, wide] = cams(w);
  assert.deepEqual([a.focalLength, b.focalLength, wide.focalLength], [50, 50, 28]);
  assert.match(a.name, /Along medium close-up/); assert.match(b.name, /Mei medium close-up/); assert.match(wide.name, /wide/);
  const mid = -5.25;   // the people stand at x -6 and -4.5, z 4: the line between them runs along x
  assert.ok(Math.abs((a.at[0] - mid) + (b.at[0] - mid)) < 0.002 && Math.abs(a.at[2] - b.at[2]) < 0.002, 'the reverse is the mirror of the first camera');
  assert.ok(Math.abs((a.look[0] - mid) + (b.look[0] - mid)) < 0.002, 'and looks at the other person');
  assert.equal(a.look[0], -6); assert.equal(b.look[0], -4.5);
  const sides = [a, b, wide].map((c) => Math.sign(c.at[2] - 4));
  assert.ok(sides[0] !== 0 && sides.every((s) => s === sides[0]), `180 degree rule: ${sides}`);
  assert.equal(w.layers.shoot.cuts.length, 3, 'with no cut list yet the three cameras share the clip');
  assert.deepEqual(validateWorld(w), []);
  assert.ok(store.undo());
  assert.deepEqual(store.getWorld(), before);
});

test('two people on the same spot: nothing moves without a yes; with a yes they stand face to face and get the shots', () => {
  const w = applyOperations(createWorld('w'), [{ op: 'add_cast', id: 'person-1', kind: 'person', name: 'Ana', position: [2, 0, 2] }, { op: 'add_cast', id: 'person-2', kind: 'person', name: 'Ben', position: [2, 0, 2] }]);
  const r = run(w, 'three shots');
  assert.equal(r.ops.length, 0);
  assert.match(r.ask.question, /same spot/);
  assert.equal(answer(r.intents, r.ask, null), null);
  const yes = compileIntents(w, answer(r.intents, r.ask, true));
  assert.ok(yes.ok, yes.message);
  const next = applyOperations(w, yes.ops);
  assert.deepEqual(next.layers.cast.items[1].position, [3.5, 0, 2]);
  assert.equal(cameraList(next).length, 3);
});

test('an existing cut list is left alone', () => {
  let w = run(world(), 'three shots').world;
  const cuts = structuredClone(w.layers.shoot.cuts);
  const r = run(w, 'a close-up of Mei');
  assert.match(r.message, /cut list is unchanged/);
  assert.deepEqual(r.world.layers.shoot.cuts, cuts);
});

test('reverse shot of camera 1 mirrors it across the middle and keeps the side; a wide from the middle has no reverse', () => {
  const w = run(world(), 'give me a medium close-up of Along').world;
  const r = run(w, 'reverse shot of camera 1');
  assert.ok(r.ok, r.message);
  const [a, b] = cams(r.world);
  assert.ok(Math.abs((a.at[0] + 5.25) + (b.at[0] + 5.25)) < 0.002);
  assert.equal(Math.sign(a.at[2] - 4), Math.sign(b.at[2] - 4));
  assert.equal(b.focalLength, 50);
  assert.equal(b.look[0], -4.5, 'it looks at Mei');
  const w3 = run(world(), 'three shots').world;
  assert.match(run(w3, 'reverse shot of camera 3').message, /same picture/);
  assert.match(run(world(), 'reverse shot of camera 2').message, /no camera yet/);
});

test('follow: the camera moves with the person; "her" is the person just spoken about, and is asked when it could be either', () => {
  const moved = run(world(), 'Along runs to the cave mouth');
  const asked = run(moved.world, 'follow her with a medium shot');
  assert.equal(asked.ok, false);
  assert.match(asked.ask.question, /her/);
  assert.deepEqual(asked.ask.choices.map((c) => c.label), ['Along, hunter', 'Mei']);
  const r = run(moved.world, 'follow her with a medium shot', { last: moved.last });
  assert.ok(r.ok, r.message);
  const c = cameraList(r.world)[0];
  assert.equal(c.focalLength, 35);
  assert.deepEqual(c.rig, { follow: 'person-1', size: 'medium', side: c.rig.side });
  const plan = buildCastPlan(r.world).find((e) => e.id === 'person-1');
  const at = (t) => rigPose(c, r.world, t);
  for (const t of [0, 1, 2, 3]) { const p = poseAt(plan, t).position, v = at(t).target; assert.ok(Math.abs(p[0] - v[0]) < 0.01 && Math.abs(p[2] - v[2]) < 0.01, `looks at them at ${t} s`); }
  assert.ok(Math.hypot(at(3).position[0] - at(0).position[0], at(3).position[2] - at(0).position[2]) > 8, 'the camera travels');
  c.keyframes[0].position.forEach((v, k) => assert.ok(Math.abs(v - at(0).position[k]) < 0.002));
  assert.equal(cameraList(run(moved.world, 'follow Along from the front').world)[0].rig.side, 'front');
});

test('camera feel and following through set_rig', () => {
  const w = run(world(), 'a close-up of Mei').world;
  assert.equal(cameraList(run(w, 'make camera 1 handheld').world)[0].rig.mode, 'handheld');
  assert.equal(cameraList(run(w, 'camera 1 follows Along').world)[0].rig.follow, 'person-1');
  const both = run(run(w, 'make camera 1 handheld').world, 'reverse shot of camera 1').world;
  assert.equal(cameraList(both)[1].rig.mode, 'handheld');
});

test('an unknown name or place asks one question with choices and changes nothing; the answer finishes the request', () => {
  const w = world();
  const bob = run(w, 'Bob walks to the tree');
  assert.equal(bob.ok, false); assert.equal(bob.ops.length, 0);
  assert.match(bob.ask.question, /nobody called “Bob”/);
  assert.deepEqual(bob.ask.choices.map((c) => c.label), ['Along, hunter', 'Mei', 'Add a new person called Bob']);
  const mei = compileIntents(w, answer(bob.intents, bob.ask, 'person-2'));
  assert.ok(mei.ok);
  assert.ok(routeOf(applyOperations(w, mei.ops), 'person-2'));
  const added = compileIntents(w, answer(bob.intents, bob.ask, bob.ask.choices[2].value));
  const next = applyOperations(w, added.ops);
  assert.equal(next.layers.cast.items.length, 3);
  assert.equal(next.layers.cast.items[2].name, 'Bob');

  const lake = run(w, 'walk Along to the lake');
  assert.match(lake.ask.question, /cannot find “lake”/);
  assert.ok(lake.ask.choices.length >= 2 && lake.ask.choices.length <= 4);
  const chosen = compileIntents(w, answer(lake.intents, lake.ask, 'tree-1'));
  assert.ok(chosen.ok, chosen.message);
  assert.equal(answer(lake.intents, lake.ask, null), null);

  const two = applyOperations(w, [{ op: 'add_item', layer: 'build', id: 'tree-2', kind: 'tree', position: [8, 0, 8] }]);
  assert.match(run(two, 'Along walks to the tree').ask.question, /Which tree/);
  assert.equal(findPlaces(two, 'tree 2').hits.length, 1);
});

test('names, roles, pace, directions, "then" and two people at once', () => {
  const w = world();
  assert.equal(routeOf(run(w, 'the hunter sneaks to the tree').world, 'person-1').speed, 0.7);
  const left = run(w, 'Along walks 5 metres left').world;
  assert.deepEqual(routeOf(left, 'person-1').points.at(-1), [-11, 4]);
  const chain = run(w, 'walk Along to the tree then run to the cave');
  assert.ok(routeOf(chain.world, 'person-1').points.length >= 3);
  const both = run(w, 'Along and Mei walk to the tree').world;
  assert.ok(routeOf(both, 'person-1') && routeOf(both, 'person-2'));
  const timed = run(w, 'Along walks to 4, 4 in 5 seconds').world;
  assert.equal(routeOf(timed, 'person-1').speed, 2);
  assert.equal(run(w, 'call person 1 Ali').world.layers.cast.items[0].name, 'Ali');
});

test('written actions go through set_actions', () => {
  const w = run(world(), 'three shots').world;
  const act = run(w, 'Along waves from 2 to 4 seconds');
  assert.ok(act.ok, act.message);
  const row = act.world.layers.events.items.find((i) => i.kind === 'action_row');
  assert.deepEqual([row.cast, row.start, row.end, row.text], ['person-1', 2, 4, 'waves']);
});

test('every starting template with two people: three shots and a walk give valid worlds', () => {
  for (const name of TEMPLATE_NAMES) {
    let w = buildTemplate(name);
    w.layers.cast.items = [];
    w = applyOperations(w, [{ op: 'add_cast', id: 'person-1', kind: 'person', name: 'Ana', position: [1, 0, 12] }, { op: 'add_cast', id: 'person-2', kind: 'person', name: 'Ben', position: [2.6, 0, 12] }]);
    w.layers.shoot.items = []; delete w.layers.shoot.cuts;
    for (const s of ['three shots', 'Ana walks to 5, 20']) {
      const r = run(w, s);
      assert.ok(r.ok, `${name}: ${s}: ${r.message}`);
      assert.deepEqual(validateWorld(r.world), [], name);
    }
  }
});

test('the director prompt names people, roles and places and stays within its limit', () => {
  let w = world();
  const p = directorPrompt(w);
  for (const bit of ['person-1 "Along" "hunter" -6,4', 'cave-1 "cave" 6,-4', 'tree-1']) assert.ok(p.includes(bit), bit);
  for (let i = 3; i < 60; i++) w = applyOperations(w, [{ op: 'add_cast', id: `person-${i}`, kind: 'person', name: `A rather long name ${i}`, position: [i, 0, i] }, { op: 'add_item', layer: 'build', id: `shed-${i}`, kind: 'house', position: [i, 0, 0] }]);
  assert.ok(directorPrompt(w).length <= DIRECTOR_PROMPT_MAX);
});

test('the model stage: its intents go through the same checks, a bad reply is retried once, an unknown name still asks', async () => {
  const w = world();
  const sent = [];
  const replies = ['sorry, here you go', '[{"do":"move","who":"person-1","to":["tree-1",[5,5]],"pace":"jog"}]'];
  const r = await askModel('have Along loop past the tree', w, async (m) => { sent.push(m); return replies.shift(); });
  assert.ok(r.ok, r.message);
  assert.equal(sent.length, 2);
  assert.match(sent[0][0].content, /^You direct a 3D scene/);
  assert.equal(routeOf(applyOperations(w, r.ops), 'person-1').speed, 2.5);
  const unknown = await askModel('Zed circles the tree', w, async () => '[{"do":"move","who":"Zed","to":["tree-1"]}]');
  assert.match(unknown.ask.question, /Zed/);
  assert.equal((await askModel('x', w, async () => '[]')).ok, false);
  assert.match((await askModel('x', w, async () => '[{"do":"explode"}]')).message, /cannot do that/);
  const off = await askModel('x', w, async () => { throw Object.assign(new Error('Please sign in.'), { friendly: true }); });
  assert.equal(off.message, 'Please sign in.');
});

// ---------- sitting on a seat ----------
const seatWorld = (at = [1, 0, 8]) => applyOperations(createWorld('w'), [
  { op: 'add_cast', id: 'person-1', kind: 'person', name: 'Mei', position: at },
  { op: 'add_item', layer: 'build', id: 'bench-1', kind: 'bench', position: [0, 0, 0] },
  { op: 'add_item', layer: 'build', id: 'table-1', kind: 'table', position: [6, 0, 1] },
  { op: 'add_item', layer: 'build', id: 'chair-1', kind: 'chair', position: [6, 0, 0] },
]);
const meiActs = (w) => w.layers.cast.items[0].acts ?? [];
for (const [sentence, seat] of [['Mei sits on the bench', 'bench-1'], ['Mei walks to the chair and sits', 'chair-1'], ['Mei sits at the table', 'chair-1']]) {
  test(`director: "${sentence}" walks there and sits on ${seat}`, () => {
    const r = run(seatWorld(), sentence);
    assert.ok(r.ok, r.message);
    assert.deepEqual(meiActs(r.world).filter((a) => a.on).map((a) => [a.do, a.on]), [['sit-down', seat], ['sit', seat]], r.message);
    assert.deepEqual(validateWorld(r.world), []);
    const down = meiActs(r.world).find((a) => a.do === 'sit-down').at, route = routeOf(r.world, 'person-1');
    let len = 0; for (let i = 1; i < route.points.length; i++) len += Math.hypot(route.points[i][0] - route.points[i - 1][0], route.points[i][1] - route.points[i - 1][1]);
    assert.ok(down >= (route.start ?? 0) + len / route.speed, `sits after arriving: ${down}`);
  });
}
test('director: "Mei sits on the floor" beside a bench stays on the floor', () => {
  const r = run(seatWorld([0, 0, 2]), 'Mei sits on the floor');
  assert.ok(r.ok, r.message);
  assert.ok(meiActs(r.world).every((a) => !a.on), `${r.message} ${JSON.stringify(meiActs(r.world))}`);
});
test('director: a seat that is not there is refused and nothing changes', () => {
  const r = run(seatWorld(), 'Mei sits on the trampoline');
  assert.equal(r.ok, false); assert.equal(r.ops.length, 0); assert.match(r.message, /trampoline/);
});
