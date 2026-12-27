import test from 'node:test';
import assert from 'node:assert/strict';
import { ENTRIES } from '../src/templates/indoor.mjs';
import { validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { validateCastMember } from '../src/cast.mjs';
import { KINDS, HIDDEN_KINDS, kindDef, buildKind, BOUND } from '../src/kinds.mjs';
import { INDOOR_KIND_NAMES, INDOOR_SOLID_KINDS } from '../src/kinds-indoor.mjs';
import { SOLID_KINDS, PASSABLE_KINDS } from '../src/shotchecks.mjs';
import { buildPrompt } from '../src/words.mjs';
import { createWorld } from '../src/world.mjs';

const CATEGORIES = ['Indoor', 'Office', 'Shops and cafes', 'Public rooms'];
const items = (w) => Object.values(w.layers).flatMap((l) => l.items);
// World boxes of every part of an item (turns are quarter turns in these rooms, so an axis box is exact).
function boxes(it) {
  const a = ((it.rotationY ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return buildKind(it.kind, it.params).map((p) => {
    const [ox, oy, oz] = p.offset, x = it.position[0] + ox * c + oz * s, z = it.position[2] - ox * s + oz * c;
    const sx = Math.abs(p.size[0] * c) + Math.abs(p.size[2] * s), sz = Math.abs(p.size[0] * s) + Math.abs(p.size[2] * c);
    return { x0: x - sx / 2, x1: x + sx / 2, y0: it.position[1] + oy - p.size[1] / 2, y1: it.position[1] + oy + p.size[1] / 2, z0: z - sz / 2, z1: z + sz / 2 };
  });
}
const cross = (a, b, m = 0.005) => a.x0 < b.x1 - m && a.x1 > b.x0 + m && a.y0 < b.y1 - m && a.y1 > b.y0 + m && a.z0 < b.z1 - m && a.z1 > b.z0 + m;

test('at least 24 entries, unique ids, at least 5 in each indoor category', () => {
  assert.ok(ENTRIES.length >= 24);
  assert.equal(new Set(ENTRIES.map((e) => e.id)).size, ENTRIES.length);
  assert.equal(new Set(ENTRIES.map((e) => e.name)).size, ENTRIES.length);
  for (const c of CATEGORIES) assert.ok(ENTRIES.filter((e) => e.category === c).length >= 5, c);
});

for (const e of ENTRIES) {
  test(`template ${e.id}: entry shape, deterministic valid world within limits`, () => {
    assert.deepEqual(Object.keys(e).sort(), ['about', 'category', 'id', 'name', 'tags', 'type', 'world']);
    assert.match(e.id, /^[a-z0-9_]+$/);
    assert.equal(e.type, 'place');
    assert.ok(CATEGORIES.includes(e.category), e.category);
    const words = e.name.split(' ').length;
    assert.ok(words >= 1 && words <= 4, e.name);
    assert.ok(e.tags.length >= 1 && e.tags.length <= 6 && e.tags.every((t) => /^[a-z]+$/.test(t)));
    assert.ok(e.about.length <= 120 && e.about.endsWith('.'), `${e.about.length} ${e.about}`);
    const w = e.world();
    assert.deepEqual(validateWorld(w), []);
    assert.equal(JSON.stringify(e.world()), JSON.stringify(w));
    assert.deepEqual(loadWorld(saveWorld(w)), w);
    assert.equal(w.name, e.name);
    const all = items(w);
    assert.ok(all.length >= 10 && all.length <= 160, `${all.length} items`);
    assert.equal(new Set(all.map((i) => i.id)).size, all.length);
    for (const c of w.layers.cast.items) assert.equal(validateCastMember(c), null);
    for (const it of [...w.layers.ground.items, ...w.layers.build.items]) {
      assert.ok(kindDef(it.kind), it.kind);
      for (const b of boxes(it)) assert.ok(Math.abs(b.x0) <= BOUND.x && Math.abs(b.x1) <= BOUND.x && Math.abs(b.z0) <= BOUND.z && Math.abs(b.z1) <= BOUND.z && b.y0 >= -1e-9, it.id);
    }
  });

  test(`template ${e.id}: nothing runs through a wall or another piece, doorways are clear, people stand in free space`, () => {
    const w = e.world();
    const floor = w.layers.ground.items[0].params;
    const solid = w.layers.build.items.filter((i) => !['floor_slab', 'window_frame', 'ceiling'].includes(i.kind));   // updated: why: a ceiling rests on the walls
    // and nothing in the room rises through it (walls may: an attic gable stands above its ceiling)
    const top = w.layers.build.items.find((i) => i.kind === 'ceiling').position[1];
    for (const it of solid) if (it.kind !== 'wall') assert.ok(boxes(it).every((b) => b.y1 <= top + 0.011), `${it.id} goes through the ceiling`);
    const bx = solid.map(boxes);
    const shell = (k) => k === 'wall' || k === 'door';
    for (let i = 0; i < solid.length; i++) {
      for (let j = i + 1; j < solid.length; j++) {
        if (shell(solid[i].kind) && shell(solid[j].kind)) continue;
        assert.ok(!bx[i].some((a) => bx[j].some((b) => cross(a, b))), `${solid[i].id} runs into ${solid[j].id}`);
      }
      if (!shell(solid[i].kind)) for (const b of bx[i]) assert.ok(b.x0 >= -floor.width / 2 + 0.09 && b.x1 <= floor.width / 2 - 0.09 && b.z0 >= -floor.depth / 2 + 0.09 && b.z1 <= floor.depth / 2 - 0.09, `${solid[i].id} leaves the room`);
    }
    for (const door of solid.filter((i) => i.kind === 'door')) {
      const a = (door.rotationY ?? 0) * Math.PI / 180, fx = Math.round(Math.sin(a)), fz = Math.round(Math.cos(a)), half = door.params.width / 2;
      const [x, , z] = door.position;
      const clear = { x0: fx ? Math.min(x, x + fx * 0.8) : x - half, x1: fx ? Math.max(x, x + fx * 0.8) : x + half, y0: 0.05, y1: 2, z0: fz ? Math.min(z, z + fz * 0.8) : z - half, z1: fz ? Math.max(z, z + fz * 0.8) : z + half };
      for (let i = 0; i < solid.length; i++) if (!shell(solid[i].kind)) assert.ok(!bx[i].some((b) => cross(b, clear)), `${solid[i].id} blocks ${door.id}`);
    }
    for (const p of w.layers.cast.items) {
      const [x, y, z] = p.position, body = { x0: x - 0.2, x1: x + 0.2, y0: y + 0.05, y1: y + 1.7, z0: z - 0.2, z1: z + 0.2 };
      assert.ok(Math.abs(x) < floor.width / 2 - 0.3 && Math.abs(z) < floor.depth / 2 - 0.3, `${p.id} outside`);
      for (let i = 0; i < solid.length; i++) assert.ok(!bx[i].some((b) => cross(b, body)), `${p.id} stands inside ${solid[i].id}`);
    }
  });
}

test('the walls of every room are whole: each wall side is covered except at its doors', () => {
  for (const e of ENTRIES) {
    const w = e.world(), { width, depth } = w.layers.ground.items[0].params, list = w.layers.build.items;
    for (const [axis, fixed, len] of [['x', -depth / 2, width], ['x', depth / 2, width], ['z', -width / 2, depth], ['z', width / 2, depth]]) {
      const on = (i) => Math.abs((axis === 'x' ? i.position[2] : i.position[0]) - fixed) < 1e-6 && ((i.rotationY ?? 0) % 180 === 0) === (axis === 'x');
      const walls = list.filter((i) => i.kind === 'wall' && on(i) && !i.position[1]).reduce((n, i) => n + i.params.length, 0);
      const doors = list.filter((i) => i.kind === 'door' && on(i)).reduce((n, i) => n + i.params.width, 0);
      assert.ok(Math.abs(walls - (len - doors)) < 0.002, `${e.id}: ${axis}=${fixed} has ${walls} of ${len - doors}`);
    }
  }
});

test('indoor kinds are hidden, classed for shot checks, finite at any params, and do not grow the words prompt', () => {
  const sys = buildPrompt('x', createWorld('w'))[0].content;
  assert.ok(sys.length < 4200);
  for (const n of INDOOR_KIND_NAMES) {
    assert.ok(HIDDEN_KINDS[n] && !KINDS[n], n);
    assert.ok(!sys.includes(n), n);
    assert.equal(SOLID_KINDS.includes(n), INDOOR_SOLID_KINDS.includes(n), n);
    assert.ok(!PASSABLE_KINDS.includes(n), n);
    for (const pick of [(s) => s.default, (s) => s.min, (s) => s.max, () => NaN]) {
      const params = Object.fromEntries(kindDef(n).params.map((s) => [s.name, pick(s)]));
      const parts = buildKind(n, params);
      assert.ok(parts.length > 0 && parts.length <= 160, n);
      for (const p of parts) assert.ok(p.size.every((v) => Number.isFinite(v) && v >= 0) && p.offset.every(Number.isFinite) && /^#[0-9a-f]{6}$/i.test(p.colour)
        && Math.abs(p.offset[0]) + p.size[0] / 2 <= BOUND.x && p.offset[1] - p.size[1] / 2 >= -1e-9 && p.offset[1] + p.size[1] / 2 <= BOUND.yMax && Math.abs(p.offset[2]) + p.size[2] / 2 <= BOUND.z, n);
    }
  }
  const used = new Set(ENTRIES.flatMap((e) => items(e.world()).map((i) => i.kind)));
  for (const n of INDOOR_KIND_NAMES) assert.ok(used.has(n), `${n} is used by a template`);
});
