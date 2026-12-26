import test from 'node:test';
import assert from 'node:assert/strict';
import { ENTRIES } from '../src/templates/nature.mjs';
import { TEMPLATE_NAMES, TEMPLATES } from '../src/templates.mjs';
import { KINDS, HIDDEN_KINDS, kindDef, buildKind, BOUND } from '../src/kinds.mjs';
import { NATURE_KINDS, NATURE_KIND_NAMES, NATURE_SOLID_KINDS } from '../src/kinds-nature.mjs';
import { SOLID_KINDS } from '../src/shotchecks.mjs';
import { validateWorld, saveWorld, loadWorld, createWorld } from '../src/world.mjs';
import { validateTerrain, heightRange, TERRAIN_ID } from '../src/terrain.mjs';
import { groundHeight } from '../src/walkgrid.mjs';
import { buildPrompt } from '../src/words.mjs';
import { applyOperations } from '../src/ops.mjs';
import { levelManifest } from '../src/levelexport.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';

const CATEGORIES = { Beach: 3, Seaside: 3, Cliff: 3, Caves: 3, Mountain: 2, Forest: 2, Desert: 2, Island: 2, Farm: 2, Historical: 2 };
const FIELDS = ['about', 'category', 'id', 'name', 'tags', 'type', 'world'];
const itemsOf = (w) => ['ground', 'build', 'cast'].flatMap((l) => w.layers[l].items);
const terrainOf = (w) => w.layers.ground.items.find((i) => i.id === TERRAIN_ID);
const groundAt = (w, x, z) => { const t = terrainOf(w); return groundHeight(t, x - t.position[0], z - t.position[2]); };
const byId = (id) => ENTRIES.find((e) => e.id === id);

test('at least 28 places, enough in each category, unique ids and names that do not repeat the older templates', () => {
  assert.ok(Object.isFrozen(ENTRIES));
  assert.ok(ENTRIES.length >= 28, String(ENTRIES.length));
  for (const [c, n] of Object.entries(CATEGORIES)) assert.ok(ENTRIES.filter((e) => e.category === c).length >= n, c);
  assert.equal(new Set(ENTRIES.map((e) => e.id)).size, ENTRIES.length);
  const names = ENTRIES.map((e) => e.name.toLowerCase());
  assert.equal(new Set(names).size, names.length);
  for (const k of TEMPLATE_NAMES) { assert.ok(!ENTRIES.some((e) => e.id === k), k); assert.ok(!names.includes(TEMPLATES[k]().name.toLowerCase()), k); }
});

test('every entry has the catalogue shape', () => {
  for (const e of ENTRIES) {
    assert.deepEqual(Object.keys(e).sort(), FIELDS, e.id);
    assert.match(e.id, /^[a-z0-9_]+$/);
    assert.equal(e.type, 'place');
    assert.ok(Object.hasOwn(CATEGORIES, e.category), e.category);
    const words = e.name.split(' ').length;
    assert.ok(words >= 2 && words <= 4, e.name);
    assert.ok(e.tags.length >= 1 && e.tags.length <= 6 && e.tags.every((t) => /^[a-z]+$/.test(t)), e.id);
    assert.ok(e.about.length <= 120 && e.about.endsWith('.'), `${e.id} ${e.about.length}`);
  }
});

test('every place is a valid world with its own ground, at most 160 items, known kinds, inside bounds, and built the same way twice', () => {
  for (const e of ENTRIES) {
    const w = e.world();
    assert.deepEqual(validateWorld(w), [], e.id);
    assert.deepEqual(e.world(), w, `${e.id} deterministic`);
    assert.deepEqual(loadWorld(saveWorld(w)), w, `${e.id} round trip`);
    assert.equal(validateTerrain(terrainOf(w)), null, e.id);
    const items = itemsOf(w);
    assert.ok(items.length >= 12 && items.length <= 160, `${e.id}: ${items.length}`);
    for (const it of items) {
      if (it.id === TERRAIN_ID) continue;
      assert.ok(kindDef(it.kind), `${e.id} ${it.kind}`);
      const [x, y, z] = it.position;
      assert.ok(Math.abs(x) <= 60 && Math.abs(z) <= 60 && y >= -3.5 && y <= 40, `${e.id} ${it.id} ${it.position}`);
    }
  }
});

test('things that stand on land sit on the ground at their spot, not floating and not buried', () => {
  const standing = new Set(['tree', 'palm_tree', 'house', 'shop', 'bench', 'lamp_post', 'sign', 'tent', 'cactus', 'bamboo_clump', 'bush', 'beach_umbrella', 'car', 'picnic_table', 'fountain', 'statue', 'column', 'forklift', 'crane', 'gazebo', 'tower']);
  for (const e of ENTRIES) {
    const w = e.world();
    for (const it of itemsOf(w)) {
      if (!standing.has(it.kind) || groundAt(w, it.position[0], it.position[2]) < -0.2) continue;   // over water it stands on a pier deck or a wall
      const gap = it.position[1] - groundAt(w, it.position[0], it.position[2]);
      assert.ok(gap <= 0.02 && gap >= -1.2, `${e.id} ${it.id}: ${gap.toFixed(2)} m from the ground`);
    }
  }
});

test('cliffs, mountains and hill caves are made of real height, and open water lies over lower ground', () => {
  for (const e of ENTRIES) {
    const w = e.world(), { min, max } = heightRange(terrainOf(w));
    if (e.category === 'Cliff' || e.category === 'Mountain') assert.ok(max - min >= 10, `${e.id}: ${max - min}`);
    if (e.id === 'cave_mouth' || e.id === 'cave_mine') assert.ok(max >= 12, e.id);
    for (const sea of w.layers.ground.items.filter((i) => i.kind === 'sea_water' && e.category !== 'Farm')) {
      const t = terrainOf(w);
      assert.ok(t.heights.filter((h) => h < sea.position[1]).length > t.size, `${e.id}: ground goes under the water`);
    }
  }
});

test('a camera inside a cave chamber has rock all round and overhead, except the way in', () => {
  for (const id of ['cave_chamber', 'cave_pool']) {
    const rocks = byId(id).world().layers.build.items.filter((i) => i.kind === 'rock').map((i) => {
      const [{ size, offset }] = buildKind('rock', i.params);
      return { c: [i.position[0], i.position[1] + offset[1], i.position[2]], r: size.map((v) => v / 2) };
    });
    const hits = (from, dir) => rocks.some(({ c, r }) => {
      const o = from.map((v, k) => (v - c[k]) / r[k]), d = dir.map((v, k) => v / r[k]);
      const a = d.reduce((s, v) => s + v * v, 0), b = 2 * d.reduce((s, v, k) => s + v * o[k], 0), cc = o.reduce((s, v) => s + v * v, 0) - 1;
      const q = b * b - 4 * a * cc;
      return q >= 0 && (-b + Math.sqrt(q)) / (2 * a) > 0;
    });
    const eye = [0, 1.7, 2];
    let seen = 0, total = 0;
    for (let turn = 0; turn < 360; turn += 5) for (const up of [0, 15, 30, 45, 60, 75, 90]) {
      if (turn >= 55 && turn <= 125 && up <= 45) continue;   // the way in, toward +z
      const a = (turn * Math.PI) / 180, h = (up * Math.PI) / 180;
      total++; if (hits(eye, [Math.cos(a) * Math.cos(h), Math.sin(h), Math.sin(a) * Math.cos(h)])) seen++;
    }
    assert.equal(seen, total, `${id}: ${seen} of ${total} directions meet rock`);
    assert.ok(!hits(eye, [0, 0.05, 1]), `${id}: the way in is open`);
  }
});

test('the nature kinds are hidden, stay above the floor and inside the kinds bound, and do not grow the words prompt', () => {
  assert.equal(NATURE_KINDS.length, NATURE_KIND_NAMES.length);
  const sys = buildPrompt('x', createWorld('w'))[0].content;
  for (const k of NATURE_KINDS) {
    assert.ok(HIDDEN_KINDS[k.name] && !KINDS[k.name], k.name);
    assert.ok(!sys.includes(k.name), k.name);
    for (let m = 0; m < 1 << k.params.length; m++) {
      const params = Object.fromEntries(k.params.map((s, i) => [s.name, m & (1 << i) ? s.max : s.min]));
      for (const p of buildKind(k.name, params)) {
        assert.ok(p.size.every((n) => Number.isFinite(n) && n >= 0) && /^#[0-9a-f]{6}$/.test(p.colour), k.name);
        assert.ok(Math.abs(p.offset[0]) + p.size[0] / 2 <= BOUND.x && Math.abs(p.offset[2]) + p.size[2] / 2 <= BOUND.z, `${k.name} across`);
        assert.ok(p.offset[1] - p.size[1] / 2 >= -1e-9 && p.offset[1] + p.size[1] / 2 <= BOUND.yMax, `${k.name} up`);
      }
    }
  }
  for (const k of NATURE_SOLID_KINDS) assert.ok(SOLID_KINDS.includes(k), k);
});

test('in the game level file open water is a hole, not a block, and rail track is flat', () => {
  const beach = levelManifest(byId('beach_cove').world()).manifest;
  assert.ok(!beach.colliders.some((c) => c.source.includes('sea_water')));
  assert.ok(beach.walkable[0].holes.length >= 1);
  const mine = levelManifest(byId('cave_mine').world()).manifest;
  assert.ok(!mine.colliders.some((c) => c.source.includes('rail_track')));
});

test('every place opens in the editor, and its GLB passes the official validator with 0 errors and 0 warnings', async () => {
  const validator = await import('gltf-validator');
  const app = createEditorApp({ adapter: memoryAdapter() });
  for (const e of ENTRIES) {
    assert.equal(app.openWorld(e.world()).ok, true, e.id);
    const r = app.exportGlb(); assert.ok(r.ok, e.id);
    const v = await validator.validateBytes(r.bytes);
    assert.equal(v.issues.numErrors, 0, e.id + JSON.stringify(v.issues.messages));
    assert.equal(v.issues.numWarnings, 0, e.id + JSON.stringify(v.issues.messages));
  }
});

test('the jungle and camp kinds: a tall tree on buttress roots, a log, a stump, a camp fire and a fern, each to its measures', () => {
  const top = (parts) => Math.max(...parts.map((p) => p.offset[1] + p.size[1] / 2));
  const wide = (parts, a) => Math.max(...parts.map((p) => Math.abs(p.offset[a]) + p.size[a] / 2));
  for (const n of ['jungle_tree', 'log', 'tree_stump', 'campfire', 'fern']) assert.ok(NATURE_KIND_NAMES.includes(n) && HIDDEN_KINDS[n] && !KINDS[n], n);
  const tree = buildKind('jungle_tree', { height: 40, crownRadius: 8 });
  assert.ok(Math.abs(top(tree) - 40) < 2.5, `a 40 m tree stands ${top(tree)} m`);
  const trunk = tree.find((p) => p.shape === 'cylinder'), crown = tree.filter((p) => p.shape === 'sphere');
  assert.ok(Math.min(...crown.map((p) => p.offset[1] - p.size[1] / 2)) > 40 * 0.55, 'the crown starts above half the height, the trunk below it is bare');
  assert.ok(trunk.size[0] >= 1 && trunk.size[0] <= 1.6, 'a trunk a person can hide behind');
  assert.equal(tree.filter((p) => p.shape === 'box').length, 4, 'four buttress roots');
  const log = buildKind('log', { length: 6, diameter: 0.5, moss: 0 }), mossy = buildKind('log', { length: 6, diameter: 0.5, moss: 1 });
  assert.ok(Math.abs(wide(log, 0) - 3) < 0.01 && top(log) <= 0.5 + 1e-9 && wide(log, 2) <= 0.25 + 1e-9, 'a log lies along x, as long and thick as asked');
  assert.equal(mossy.length, log.length + 1); assert.ok(top(mossy) > top(log));
  const stump = buildKind('tree_stump', { radius: 0.6, height: 1.2 });
  assert.ok(Math.abs(top(stump) - 1.24) < 0.01 && stump[0].size[0] === 1.2, 'a stump of the asked height and width, flat on top');
  const fire = buildKind('campfire', { radius: 0.6, lit: 1 }), cold = buildKind('campfire', { radius: 0.6, lit: 0 });
  assert.equal(fire.filter((p) => p.shape === 'sphere').length, 8, 'eight stones in the ring');
  assert.equal(fire.filter((p) => p.shape === 'cone').length, 2); assert.equal(cold.filter((p) => p.shape === 'cone').length, 0, 'unlit: no flame');
  assert.ok(top(buildKind('fern', { radius: 0.6 })) < 0.6, 'a fern stays below the knee');
  const w = createWorld('jungle'), ops = ['jungle_tree', 'log', 'tree_stump', 'campfire', 'fern'].map((kind, i) => ({ op: 'add_item', layer: 'build', kind, id: `j${i}`, position: [i * 3, 0, 0] }));
  const out = applyOperations(w, ops);
  assert.deepEqual(validateWorld(out), []); assert.equal(out.layers.build.items.length, w.layers.build.items.length + 5);
});
