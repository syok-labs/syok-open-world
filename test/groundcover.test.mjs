// The film look's ground: where grass, flowers, pebbles and stones go, and the shapes that are copied there. Pure checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTerrain, applyBrush, validateTerrain, MATERIALS } from '../src/terrain.mjs';
import { groundHeight } from '../src/walkgrid.mjs';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { addCastOps, addWaypointOps } from '../src/editor/shoot-panel.mjs';
import { groundCover, keepOut, blockerIndex, COVER, COVER_KEYS, SINK } from '../src/groundcover.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { tuftShape, flowerShape, stoneShape, moundShape, moundTufts, noiseTile, TUFT_HEIGHT } from '../src/groundshapes.mjs';

const painted = (material, size = 33, cell = 2) => { const t = createTerrain({ size, cell }); t.materials.fill(MATERIALS.indexOf(material)); return t; };
const count = (c) => Object.fromEntries(COVER_KEYS.map((k) => [k, c[k].length / 16]));
const spots = (m4) => Array.from({ length: m4.length / 16 }, (_, i) => [m4[i * 16 + 12], m4[i * 16 + 13], m4[i * 16 + 14]]);

test('the same ground gives the same copies, another seed gives others', () => {
  const t = createTerrain({ size: 33, cell: 2, amplitude: 3, seed: 4 });
  const a = groundCover({ terrain: t, level: 'good', seed: 7 });
  assert.deepEqual(groundCover({ terrain: t, level: 'good', seed: 7 }), a);
  assert.notDeepEqual(groundCover({ terrain: t, level: 'good', seed: 8 }).tufts, a.tufts);
});

test('nothing at level plain', () => {
  assert.deepEqual(count(groundCover({ terrain: painted('grass'), level: 'plain' })), { tufts: 0, flowers: 0, pebbles: 0, stones: 0 });
});

test('every copy is on the ground it grows on, inside the ground, and the input is not changed', () => {
  const t = createTerrain({ size: 33, cell: 2, amplitude: 4, seed: 9 }), before = JSON.stringify(t);
  const c = groundCover({ terrain: t, level: 'good' });
  for (const key of COVER_KEYS) for (const [x, y, z] of spots(c[key])) {
    assert.ok(x >= 0 && x <= 64 && z >= 0 && z <= 64);
    const deep = groundHeight(t, x, z) - SINK - y;   // blades and flowers start at the ground; wide stones may be set deeper on a slope
    assert.ok(deep > -1e-4 && deep < (key === 'tufts' || key === 'flowers' ? 1e-4 : 0.5), `${key} is ${deep} under the ground at ${x},${z}`);
  }
  assert.equal(JSON.stringify(t), before);
  assert.equal(validateTerrain(t), null);
});

test('caps hold on the largest grounds, thinned evenly', () => {
  for (const level of ['good', 'best']) {
    const c = groundCover({ terrain: painted('grass', 513, 2), level });
    for (const key of COVER_KEYS) assert.ok(c[key].length / 16 <= COVER[level][key].max, `${level} ${key}`);
    assert.ok(c.tufts.length / 16 > COVER[level].tufts.max * 0.95);
    const quarter = [0, 0, 0, 0];
    for (const [x, , z] of spots(c.tufts)) quarter[(x > 512 ? 1 : 0) + (z > 512 ? 2 : 0)]++;
    for (const q of quarter) assert.ok(Math.abs(q / (c.tufts.length / 16) - 0.25) < 0.03, quarter.join());
  }
  // a small ground is not filled beyond the stated number per square metre
  const small = groundCover({ terrain: painted('grass', 9, 1), level: 'good' });
  assert.ok(small.tufts.length / 16 <= COVER.good.tufts.perM2 * 64 * 1.2);
});

test('what grows follows the paint: grass and flowers on grass, stones on rock, hardly anything on sand, snow and paths', () => {
  const g = count(groundCover({ terrain: painted('grass'), level: 'good' }));
  assert.ok(g.tufts > 8000 && g.flowers > 200 && g.pebbles === 0);
  const d = count(groundCover({ terrain: painted('dirt'), level: 'good' }));
  assert.ok(d.pebbles > 1000 && d.tufts < g.tufts / 10);
  const r = count(groundCover({ terrain: painted('rock'), level: 'good' }));
  assert.ok(r.stones > 500 && r.flowers === 0);
  for (const m of ['sand', 'snow', 'path']) {
    const c = count(groundCover({ terrain: painted(m), level: 'good' }));
    assert.ok(c.tufts < 200 && c.flowers === 0 && c.stones < 250, `${m} ${JSON.stringify(c)}`);
  }
});

test('painting sand removes the grass there and leaves the rest where it was', () => {
  const t = createTerrain({ size: 33, cell: 2 });
  const sand = applyBrush(t, { tool: 'paint', material: 'sand', x: 32, z: 32, radius: 10, strength: 1 });
  const near = (c) => spots(c.tufts).filter(([x, , z]) => Math.hypot(x - 32, z - 32) < 4.5).length;
  const a = groundCover({ terrain: t, level: 'good' }), b = groundCover({ terrain: sand, level: 'good' });
  assert.ok(near(a) > 100, `${near(a)}`);
  assert.ok(near(b) < 10);
});

test('nothing grows on a house, a road, a pond, a paved patch or a walked route; a tree keeps only its trunk free', () => {
  let w = createWorld('t');
  w = applyOperations(w, [
    { op: 'add_item', layer: 'build', kind: 'house', id: 'house-1', position: [20, 0, 20] },
    { op: 'add_item', layer: 'build', kind: 'road', id: 'road-1', position: [32, 0, 44], params: { length: 40, width: 6 } },
    { op: 'add_item', layer: 'ground', kind: 'pond', id: 'pond-1', position: [48, 0, 16] },
    { op: 'add_item', layer: 'ground', kind: 'city_ground', id: 'paving-1', position: [10, 0, 56], params: { width: 8, depth: 8, tone: 1 } },
    { op: 'add_item', layer: 'build', kind: 'tree', id: 'tree-1', position: [50, 0, 56], params: { height: 8, crownRadius: 3 } },
  ]);
  const walker = addCastOps(w, 'person', { at: [4, 32] });
  w = applyOperations(w, walker.ops);
  for (const p of [[4, 32], [60, 32]]) { const o = addWaypointOps(w, walker.id, p); w = applyOperations(w, o.ops ?? o); }
  const t = createTerrain({ size: 33, cell: 2 });
  const blocked = blockerIndex(keepOut(w), [0, 0, 64, 64]);
  const c = groundCover({ terrain: t, level: 'best', blocked });
  const all = COVER_KEYS.flatMap((k) => spots(c[k]));
  const inRect = (cx, cz, hx, hz) => all.filter(([x, , z]) => Math.abs(x - cx) < hx && Math.abs(z - cz) < hz).length;
  assert.equal(inRect(20, 20, 4, 3), 0, 'house');
  assert.equal(inRect(32, 44, 20, 3), 0, 'road');
  assert.equal(inRect(48, 16, 3.5, 3.5), 0, 'pond');
  assert.equal(inRect(10, 56, 4, 4), 0, 'paving');
  assert.equal(inRect(32, 32, 28, 0.45), 0, 'walked route');
  assert.equal(inRect(50, 56, 0.15, 0.15), 0, 'trunk');
  assert.ok(inRect(50, 56, 2.5, 2.5) > 50, 'grass under the crown');
  assert.ok(inRect(32, 8, 8, 6) > 200, 'grass elsewhere');
});

test('a moved ground keeps clear in world places', () => {
  const t = createTerrain({ size: 33, cell: 2 });
  const blocked = (x, z) => Math.abs(x) < 5 && Math.abs(z) < 5;
  const c = groundCover({ terrain: t, origin: [-32, 0, -32], level: 'good', blocked });
  assert.equal(spots(c.tufts).filter(([x, , z]) => Math.abs(x - 32) < 5 && Math.abs(z - 32) < 5).length, 0);
});

const bounds = (p) => [0, 1, 2].map((a) => { let lo = Infinity, hi = -Infinity; for (let i = a; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return [lo, hi]; });

test('the copied shapes are small, the same every time, and use few triangles', () => {
  for (const [shape, most] of [[() => tuftShape('good'), 24], [() => tuftShape('best'), 42], [() => flowerShape(), 10], [() => stoneShape({ radius: 0.1, height: 0.1, detail: 0 }), 20]]) {
    const a = shape();
    assert.deepEqual(shape(), a);
    assert.ok(a.indices.length / 3 <= most, `${a.indices.length / 3}`);
    const [x, y, z] = bounds(a.positions);
    assert.ok(x[0] > -0.3 && x[1] < 0.3 && z[0] > -0.3 && z[1] < 0.3 && y[0] >= 0 && y[1] <= TUFT_HEIGHT * 1.4);
  }
  const t = tuftShape();
  assert.equal(t.sway.length, t.positions.length / 3);
  assert.ok(t.sway.some((v) => v === 0) && t.sway.some((v) => v === 1));
});

test('a rock is irregular and stays inside its kind size; the mound too', () => {
  for (const seed of [1, 2, 3]) for (const detail of [2, 3]) {
    const r = stoneShape({ radius: 2, height: 2.8, seed, detail, sink: 0.25 });
    assert.deepEqual(stoneShape({ radius: 2, height: 2.8, seed, detail, sink: 0.25 }), r);
    const [x, y, z] = bounds(r.positions);
    assert.ok(x[0] >= -2 && x[1] <= 2 && z[0] >= -2 && z[1] <= 2 && y[0] >= -1e-6 && y[1] <= 2.8 + 1e-6, JSON.stringify([x, y, z]));
    // it fills the kind's box, so the view frames the same as with the plain ball
    for (const [got, want] of [[x, [-2, 2]], [y, [0, 2.8]], [z, [-2, 2]]]) assert.ok(Math.abs(got[0] - want[0]) < 1e-5 && Math.abs(got[1] - want[1]) < 1e-5, `${got} ${want}`);
    const radii = new Set(); for (let i = 0; i < r.positions.length; i += 3) radii.add(Math.hypot(r.positions[i], r.positions[i + 2]).toFixed(1));
    assert.ok(radii.size > 8);
    assert.equal(r.indices.length / 3, detail === 2 ? 320 : 1280);
  }
  assert.notDeepEqual(stoneShape({ radius: 1, height: 1, seed: 1 }).positions, stoneShape({ radius: 1, height: 1, seed: 2 }).positions);
  const m = moundShape({ radius: 10, height: 3 });
  const [x, y, z] = bounds(m.positions);
  assert.ok(x[0] >= -10 && x[1] <= 10 && z[0] >= -10 && z[1] <= 10 && y[0] >= -1e-6 && y[1] <= 3 + 1e-6);
  for (const [px, py, pz] of spots(moundTufts({ radius: 10, height: 3 }))) assert.ok(Math.hypot(px, pz) <= 10 && py >= 1.5 - 0.03 && py <= 3);
});

test('the noise picture repeats without a seam and is the same every time', () => {
  const a = noiseTile(64);
  assert.deepEqual(noiseTile(64), a);
  let across = 0, inside = 0;
  for (let j = 0; j < 64; j++) { across += Math.abs(a[(j * 64 + 63) * 4] - a[j * 64 * 4]); inside += Math.abs(a[(j * 64 + 31) * 4] - a[(j * 64 + 32) * 4]); }
  assert.ok(across < inside * 2 + 64 * 6, `${across} ${inside}`);
});

test('the height grid carries what stands on the ground: small footprints and routes only, and they follow a move', () => {
  let w = createWorld('k');
  w = applyOperations(w, [{ op: 'terrain_create', size: 33, cell: 2, amplitude: 0 }, { op: 'add_item', layer: 'build', kind: 'house', id: 'house-1', position: [20, 0, 20] }]);
  const keep = () => buildScene(w).meshes.find((m) => m.type === 'terrain').item.params.keep;
  const first = keep();
  assert.ok(first.length >= 1);
  for (const s of first) assert.deepEqual(Object.keys(s).length, 1);
  assert.ok(first.every((s) => (s.e ?? s.line ?? s.poly).length > 0) && JSON.stringify(first).length < 600, JSON.stringify(first));
  w = applyOperations(w, [{ op: 'move_item', layer: 'build', id: 'house-1', position: [40, 0, 20] }]);
  assert.notDeepEqual(keep(), first);
});

test('the drawing code works the grass out again when a thing moves, and keeps it while nothing changes', async () => {
  const THREE = await import('../site/vendor/three/three.module.js');
  const { createWorldDraw } = await import('../src/worlddraw.mjs');
  const draw = createWorldDraw(THREE), finish = { style: 'film', level: 'good' };
  let w = applyOperations(createWorld('k'), [{ op: 'terrain_create', size: 33, cell: 2, amplitude: 0 }, { op: 'add_item', layer: 'build', kind: 'house', id: 'house-1', position: [20, 0, 20] }]);
  const grass = () => {
    const extras = draw.terrainExtras(buildScene(w).meshes.find((m) => m.type === 'terrain'), { finish });
    const tufts = extras.children.reduce((a, b) => (b.count > a.count ? b : a));   // the largest set of copies: the grass tufts
    return { geometry: tufts.geometry, places: Array.from(tufts.instanceMatrix.array) };
  };
  const first = grass(), again = grass();
  assert.equal(again.geometry, first.geometry, 'nothing changed: what was made is kept');
  assert.deepEqual(again.places, first.places);
  w = applyOperations(w, [{ op: 'move_item', layer: 'build', id: 'house-1', position: [44, 0, 44] }]);
  const moved = grass();
  assert.notDeepEqual(moved.places, first.places, 'the grass under the old and the new place of the house is worked out again');
  const under = (places, x, z) => { let n = 0; for (let o = 0; o < places.length; o += 16) if (Math.abs(places[o + 12] - x) < 2 && Math.abs(places[o + 14] - z) < 2) n++; return n; };
  assert.equal(under(moved.places, 44, 44), 0, 'no grass through the house where it stands now');
  assert.ok(under(moved.places, 20, 20) > 0, 'grass is back where the house stood');
  assert.equal(under(first.places, 20, 20), 0);
});
