// The Look check (src/lookcheck.mjs): every check finds its cause, leaves a good world alone, its fix removes it, and it repeats exactly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { finishOf, parseFinish } from '../src/finish.mjs';
import { checkLook, planFixes, CHECKS, FIX_ORDER, MAX_FINDINGS, WEIGHTS, FLOAT_LIMIT } from '../src/lookcheck.mjs';
import { parseLookCheck } from '../src/lookcheckwords.mjs';
import { parseIntents, compileIntents, wants, places } from '../src/director.mjs';
import { pickTool } from '../src/toolpick.mjs';
import { sampleHeight } from '../src/terrain.mjs';
import { clampParams } from '../src/kinds.mjs';

const world = (items = [], sky) => {
  const w = createWorld('Test place');
  for (const [layer, list] of Object.entries(items.reduce((m, it) => ((m[it.layer ?? 'build'] ??= []).push(it), m), {}))) {
    w.layers[layer].items = list.map(({ layer: _, ...it }) => ({ label: 'hand_made', ...it }));
  }
  if (sky) w.sky = { hour: 16, weather: 'clear', amount: 1, ...sky };
  assert.deepEqual(validateWorld(w), []);
  return w;
};
const at = (id, kind, x, z, more = {}) => ({ id, kind, position: [x, more.y ?? 0, z], ...more });
const clean = ({ y, ...rest }) => rest;
const thing = (...a) => clean(at(...a));
const calm = { hour: 16, wind: 0.2 };
const house = thing('house-1', 'house', 0, 0);
const ids = (w, opts) => checkLook(w, opts).map((f) => f.id);
const find = (w, id, opts) => checkLook(w, opts).find((f) => f.id === id);
const fixed = (w, id) => applyOperations(w, find(w, id).fix.ops, { internal: true });
// finds it, the fix makes it go away, and it is the same every time
function cause(w, id) {
  const found = find(w, id);
  assert.ok(found?.fix?.ops.length, `${id} is found with a fix`);
  assert.deepEqual(find(structuredClone(w), id), found, 'the same every time');
  const before = JSON.stringify(w), after = fixed(w, id);
  assert.equal(JSON.stringify(w), before, 'looking changes nothing');
  assert.equal(find(after, id), undefined, `${id} is gone after its fix`);
  return after;
}

test('the plain look is found and turned into the film look; the other looks are left alone', () => {
  const w = { ...world([house], calm), finish: { style: 'plain' } };
  assert.equal(finishOf(cause(w, 'plain')).style, 'film');
  assert.ok(!ids(world([house], calm)).includes('plain'));
  assert.ok(!ids({ ...world([house], calm), finish: { style: 'natural' } }).includes('plain'));
});

test('a brand new world gets a little wear; the usual wear is fine', () => {
  const w = { ...world([house], calm), finish: { style: 'film', wear: 0 } };
  assert.equal(finishOf(cause(w, 'new')).wear, 0.3);
  assert.ok(!ids(world([house], calm)).includes('new'));
  // a plain world that is also brand new is one finding, and its fix settles both
  const both = { ...world([house], calm), finish: { style: 'plain', wear: 0 } };
  assert.ok(!ids(both).includes('new'));
  assert.ok(!ids(fixed(both, 'plain')).some((i) => i === 'new' || i === 'plain'));
});

test('flat empty ground becomes gently rolling ground, level under everything that stands', () => {
  const w = world([house, thing('tree-1', 'tree', 20, -10), thing('wall-1', 'wall', -15, 12, { rotationY: 30 })], calm);
  const after = cause(w, 'ground');
  const t = after.layers.ground.items.find((i) => i.kind === 'heightgrid'), [ox, , oz] = t.position;
  assert.ok(Math.max(...t.heights) > 0.2 && Math.min(...t.heights) < -0.2, 'it rolls');
  assert.ok(Math.max(...t.heights.map(Math.abs)) <= 0.8);
  for (const p of places(after).filter((q) => q.layer === 'build')) {
    for (const x of [p.box.x0, 0, p.box.x1]) for (const z of [p.box.z0, 0, p.box.z1]) {
      const a = ((p.rot) * Math.PI) / 180, wx = p.at[0] + x * Math.cos(a) + z * Math.sin(a), wz = p.at[1] - x * Math.sin(a) + z * Math.cos(a);
      assert.equal(sampleHeight(t, wx - ox, wz - oz), 0, `level under ${p.id}`);
    }
  }
  assert.ok(!ids(after).includes('floating'));
  assert.notDeepEqual(fixed({ ...w, name: 'Another place' }, 'ground').layers.ground.items[0].heights, t.heights, 'seeded from the name');
});

test('the ground is never replaced where a scan, map data, a floor, water or something on the ground layer is', () => {
  const cases = [
    [thing('g', 'city_ground', 0, 0, { layer: 'ground' })], [thing('f', 'floor_slab', 0, 0)], [thing('s', 'shelf', 0, 0)],
    [thing('p', 'pond', 0, 0)], [thing('r', 'road', 0, 0, { layer: 'ground' })],
  ];
  for (const items of cases) assert.ok(!ids(world(items, calm)).includes('ground'), items[0].kind);
  const map = world([house], calm);
  map.layers.build.items[0].label = 'map_data';
  map.layers.build.credit = 'x';
  assert.equal(CHECKS.ground(map), null);
  // too far apart for one patch of ground: said, but nothing is offered
  const far = find(world([house, thing('tree-1', 'tree', 900, 0)], calm), 'ground');
  assert.equal(far.fix, null);
});

test('three identical plants look copied; turning and resizing keeps their places', () => {
  const trees = [0, 1, 2, 3, 4].map((i) => thing(`tree-${i}`, 'tree', i * 6, 0));
  const w = world(trees, calm);
  const after = cause(w, 'copies');
  assert.deepEqual(after.layers.build.items.map((i) => i.position), w.layers.build.items.map((i) => i.position));
  for (const it of after.layers.build.items) {
    const h = clampParams('tree', it.params).height;
    assert.ok(h >= 6 * 0.85 - 0.01 && h <= 6 * 1.15 + 0.01);
  }
  assert.equal(new Set(after.layers.build.items.map((i) => i.rotationY)).size, 5);
  assert.ok(!ids(world(trees.slice(0, 2), calm)).includes('copies'), 'two alike is fine');
  assert.ok(!ids(world(trees.map((t, i) => ({ ...t, rotationY: i * 50 })), calm)).includes('copies'), 'already turned');
  assert.ok(!ids(world([0, 1, 2].map((i) => thing(`h-${i}`, 'house', i * 20, 0)), calm)).includes('copies'), 'houses line up on purpose');
});

test('bare buildings get a tree, bushes and a bench on free ground', () => {
  const road = thing('road-1', 'road', 0, 8, { layer: 'ground', params: { length: 40, width: 4 } });
  const w = world([house, thing('tower-1', 'tower', 9, -2), road], calm);
  const after = cause(w, 'bare');
  const added = after.layers.build.items.filter((i) => i.id.startsWith('look-'));
  assert.ok(added.length >= 2 && added.length <= 6);
  assert.deepEqual(added.map((i) => i.kind).filter((k) => !['tree', 'bush', 'bench'].includes(k)), []);
  for (const it of added) {
    const [x, , z] = it.position;
    assert.ok(Math.abs(z - 8) > 2.5, `${it.id} is off the road`);
    assert.ok(!(Math.abs(x) < 4 && Math.abs(z) < 3), `${it.id} is not inside the house`);
    assert.ok(Math.hypot(x - 9, z + 2) > 3, `${it.id} is not inside the tower`);
  }
  assert.ok(!ids(after).includes('copies'), 'what was added does not look copied');
  assert.ok(!ids(world([house, thing('b', 'bench', 0, 6)], calm)).includes('bare'));
  assert.ok(!ids(world([thing('r', 'rock', 0, 0)], calm)).includes('bare'), 'no buildings');
});

test('a dark night gets two street lamps by the biggest building, or along the road', () => {
  const night = { hour: 22, wind: 0.2 };
  const after = cause(world([house], night), 'dark');
  assert.equal(after.layers.build.items.filter((i) => i.kind === 'lamp_post').length, 2);
  const road = thing('road-1', 'road', 0, 0, { layer: 'ground', params: { width: 4 } });
  const lit = cause(world([road], night), 'dark').layers.build.items;
  assert.equal(lit.length, 2);
  for (const l of lit) assert.ok(Math.abs(l.position[2]) > 2, 'beside the road, not on it');
  assert.ok(!ids(world([house], calm)).includes('dark'), 'day');
  assert.ok(!ids(world([house, thing('l', 'lamp_post', 5, 5)], night)).includes('dark'), 'has a lamp');
  assert.equal(find(world([], night), 'dark').fix, null, 'nothing to light');
});

test('flat noon light and still air are each found and set right with one change to the sky', () => {
  const noon = cause(world([house], { hour: 12, wind: 0.2 }), 'noon');
  assert.equal(noon.sky.hour, 17);
  assert.ok(find(world([house]), 'noon'), 'a world that never set the hour is at noon');
  assert.ok(!ids(world([house], { hour: 12, weather: 'fog' })).includes('noon'));
  assert.ok(!ids(world([house], calm)).includes('noon'));
  const still = cause(world([thing('tree-1', 'tree', 0, 0)], { hour: 16 }), 'still');
  assert.equal(still.sky.wind, 0.25);
  assert.ok(!ids(world([house], { hour: 16 })).includes('still'), 'nothing that moves');
});

test('floating and sunk things are set on the ground, with what rests on them, and nothing supported is touched', () => {
  const w = world([thing('crate-1', 'crate', 0, 0, { y: 2 }), thing('crate-2', 'crate', 0, 0, { y: 2.9 }), thing('rock-1', 'rock', 10, 0, { y: -1 })], calm);
  const after = cause(w, 'floating');
  assert.deepEqual(after.layers.build.items.map((i) => i.position[1]), [0, 0.9, 0]);
  const fine = world([house, thing('roof-1', 'roof', 0, 0, { y: 3 }), thing('crate-1', 'crate', 20, 0), thing('crate-2', 'crate', 20, 0, { y: 0.9 }),
    thing('bench-1', 'bench', 30, 0, { y: FLOAT_LIMIT }), thing('boat-1', 'boat', 40, 0, { y: -0.6 }), thing('crate-3', 'crate', 0, 0, { y: 5 })], calm);
  assert.ok(!ids(fine).includes('floating'));
  // on a slope, a thing that touches the ground somewhere is left alone
  const hill = applyOperations(world([], calm), [{ op: 'terrain_create', size: 33, cell: 1 }, { op: 'terrain_brush', tool: 'raise', x: 16, z: 16, radius: 10, strength: 4 }]);
  hill.layers.build.items.push({ id: 'crate-1', kind: 'crate', label: 'hand_made', position: [16, 0, 16] });
  const sunk = fixed(hill, 'floating').layers.build.items[0].position[1];
  assert.equal(sunk, 4);
});

test('the picture quality line has no fix and only shows where the film look is off', () => {
  const w = world([house], calm);
  const f = find(w, 'quality', { level: 'plain' });
  assert.equal(f.fix, null);
  assert.match(f.why, /Picture quality/);
  for (const level of ['good', 'best', null]) assert.ok(!ids(w, { level }).includes('quality'));
  assert.ok(!ids({ ...w, finish: { style: 'plain' } }, { level: 'plain' }).includes('quality'), 'said once, as the plain look');
});

// a world with as many causes as fit together
const messy = () => ({ ...world([house, ...[0, 1, 2].map((i) => thing(`rock-${i}`, 'rock', 30 + i * 4, 0, { y: 1 }))], { hour: 12 }), finish: { style: 'plain', wear: 0 } });

test('findings are sorted by weight, at most eight, one of each, in plain words', () => {
  const list = checkLook(messy(), { level: 'plain' });
  assert.ok(list.length <= MAX_FINDINGS);
  assert.deepEqual(list.map((f) => f.weight), [...list.map((f) => f.weight)].sort((a, b) => b - a));
  assert.equal(new Set(list.map((f) => f.id)).size, list.length);
  for (const f of list) assert.doesNotMatch(`${f.what} ${f.why} ${f.fix?.label ?? ''}`, /voxel|mesh|heightmap|terrain|PBR|shader|param/i, f.id);
  assert.deepEqual(Object.keys(CHECKS).sort(), Object.keys(WEIGHTS).sort());
  assert.deepEqual([...FIX_ORDER].sort(), Object.keys(CHECKS).filter((k) => k !== 'quality').sort());
});

test('fixing everything leaves nothing to fix, twice the same; ticked ones only fix those', () => {
  const w = messy();
  const plan = planFixes(w);
  assert.deepEqual(planFixes(structuredClone(w)), plan);
  const after = applyOperations(w, plan.ops, { internal: true });
  assert.deepEqual(checkLook(after, { level: 'good' }).filter((f) => f.fix), []);
  const some = planFixes(w, ['noon']);
  assert.deepEqual(some.done.map((d) => d.id), ['noon']);
  assert.deepEqual(some.ops, [{ op: 'set_sky', hour: 17 }]);
  assert.deepEqual(planFixes(after), { ops: [], done: [] });
  assert.deepEqual(planFixes(w, []).ops, []);
});

test('sentences open the check or fix it, and other sentences are not taken', () => {
  const w = world([house]);
  for (const s of ['check the look', 'Check the look.', 'look check', 'What looks fake?', 'what looks fake here', 'find what looks fake', 'why does it look fake', 'Can you check the look of my world?', 'open the look check']) {
    assert.deepEqual(parseLookCheck(s), { act: 'check' }, s);
    assert.deepEqual(parseIntents(s, w), [{ do: 'lookcheck', act: 'check' }], s);
    assert.ok(wants(s, w), s);
    assert.equal(parseFinish(s), null, s);
  }
  for (const s of ['fix what looks fake', 'Fix the look', 'please fix the look of the scene']) assert.deepEqual(parseLookCheck(s), { act: 'fix' }, s);
  for (const s of ['make it look real', 'make it look like a film', 'natural look', 'plain look', 'film look', 'turn off the film look', 'check my shots', 'fix the road', 'look at the house',
    'what looks good', 'make it look fake', 'check the look of the tall man', 'add a house that looks fake', 'make the ground snowy', 'change the look', 'fix the look and add a tree', '']) {
    assert.equal(parseLookCheck(s), null, s);
  }
  assert.equal(pickTool('add a fake rock by the house'), null);
  assert.equal(pickTool('it looks fake')?.tool.id, 'look-check');
});

test('"fix the look" is one list of operations and says what it did and with which tool', () => {
  const w = messy();
  const r = compileIntents(w, parseIntents('fix the look', w));
  assert.ok(r.ok && r.internal);
  assert.match(r.message, /^Fixed with the Look check: .+\.$/);
  assert.deepEqual(r.ops, planFixes(w).ops);
  const done = applyOperations(w, r.ops, { internal: true });
  const again = compileIntents(done, parseIntents('fix what looks fake', done));
  assert.equal(again.ok, false);
  assert.match(again.message, /nothing it can fix/);
});

test('the Look check sentences and the Look sentences never take each other', () => {
  for (const s of ['make it look older', 'make it look newer', 'make it look brand new', 'make the scene look new', 'make it look like a film', 'plain look']) {
    assert.ok(parseFinish(s), s);
    assert.equal(parseLookCheck(s), null, s);
  }
  for (const s of ['check the look', 'what looks fake', 'why does it look fake', 'fix the look', 'fix what looks fake']) assert.equal(parseFinish(s), null, s);
});
