import test from 'node:test';
import assert from 'node:assert/strict';
import { createTerrain, applyBrush, sampleHeight, validateTerrain, falloff, MAX_HEIGHT, MIN_HEIGHT, MATERIALS } from '../src/terrain.mjs';
import { createWorld } from '../src/world.mjs';
import { applyOperations, checkOperation, OP_NAMES, OP_SHAPES } from '../src/ops.mjs';

const at = (t, i, j) => t.heights[j * t.size + i];
const flat = () => createTerrain({ size: 33, cell: 1 });

test('createTerrain is deterministic per seed and differs between seeds', () => {
  const a = createTerrain({ seed: 7, amplitude: 10 }), b = createTerrain({ seed: 7, amplitude: 10 }), c = createTerrain({ seed: 8, amplitude: 10 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.heights, c.heights);
  assert.ok(a.heights.every((h) => Math.abs(h) <= 10));
  assert.ok(a.heights.some((h) => h !== 0));
  assert.ok(flat().heights.every((h) => h === 0));
  assert.equal(validateTerrain(a), null);
});
test('createTerrain refuses bad sizes and cells', () => {
  assert.throws(() => createTerrain({ size: 1 }));
  assert.throws(() => createTerrain({ size: 2.5 }));
  assert.throws(() => createTerrain({ size: 9999 }));
  assert.throws(() => createTerrain({ cell: 0 }));
});
test('brushes are deterministic and never change their input', () => {
  const t = createTerrain({ seed: 3, amplitude: 5 });
  const snap = structuredClone(t);
  const b = { tool: 'raise', x: 10.3, z: 12.7, radius: 6, strength: 2 };
  assert.deepEqual(applyBrush(t, b), applyBrush(t, b));
  assert.deepEqual(t, snap);
});
test('raise and lower are symmetric about the brush centre and mirror each other', () => {
  const up = applyBrush(flat(), { tool: 'raise', x: 16, z: 16, radius: 8, strength: 3 });
  assert.equal(at(up, 16, 16), 3);
  for (const [dx, dz] of [[1, 0], [3, 2], [5, 5], [0, 7]]) {
    const v = at(up, 16 + dx, 16 + dz);
    for (const [sx, sz] of [[-1, 1], [1, -1], [-1, -1]]) assert.ok(Math.abs(at(up, 16 + sx * dx, 16 + sz * dz) - v) < 1e-9);
    assert.ok(v >= 0 && v <= 3);
  }
  assert.equal(at(up, 24, 16), 0); // at the radius, no change
  assert.equal(at(up, 30, 30), 0); // outside, untouched
  const down = applyBrush(flat(), { tool: 'lower', x: 16, z: 16, radius: 8, strength: 3 });
  assert.deepEqual(down.heights, up.heights.map((h) => -h || 0).map((h) => (h === 0 ? 0 : h)));
});
test('falloff is 1 at the centre, decreases, and is 0 at the radius', () => {
  assert.equal(falloff(0, 5), 1);
  assert.equal(falloff(5, 5), 0);
  assert.equal(falloff(9, 5), 0);
  let prev = 1;
  for (let d = 0.5; d <= 5; d += 0.5) { const f = falloff(d, 5); assert.ok(f < prev); prev = f; }
});
test('heights clamp to the documented range however hard the brush', () => {
  let t = flat();
  // updated: more strokes (one stroke moves at most 10 m), because the range is now -500 to 9000 m; it was -100 to 100 m
  for (let n = 0; n < 1000; n++) t = applyBrush(t, { tool: 'raise', x: 16, z: 16, radius: 5, strength: 1e9 });
  assert.equal(at(t, 16, 16), MAX_HEIGHT);
  assert.ok(t.heights.every((h) => h <= MAX_HEIGHT && h >= MIN_HEIGHT));
  for (let n = 0; n < 1000; n++) t = applyBrush(t, { tool: 'lower', x: 16, z: 16, radius: 5, strength: 1e9 });
  assert.equal(at(t, 16, 16), MIN_HEIGHT);
  assert.equal(validateTerrain(t), null);
});
test('negative strength never inverts a brush', () => {
  const t = applyBrush(flat(), { tool: 'raise', x: 16, z: 16, radius: 5, strength: -4 });
  assert.deepEqual(t.heights, flat().heights);
});
test('brush at the edge and far outside the grid stays in bounds', () => {
  const e = applyBrush(flat(), { tool: 'raise', x: 0, z: 0, radius: 4, strength: 2 });
  assert.equal(at(e, 0, 0), 2);
  assert.equal(e.heights.length, 33 * 33);
  assert.deepEqual(applyBrush(flat(), { tool: 'raise', x: 500, z: -500, radius: 4, strength: 2 }).heights, flat().heights);
});
test('smooth reduces roughness and keeps the mean close', () => {
  const rough = flat();
  for (let j = 0; j < 33; j++) for (let i = 0; i < 33; i++) rough.heights[j * 33 + i] = (i + j) % 2 ? 5 : -5; // checkerboard: genuinely rough
  let t = rough;
  for (let n = 0; n < 5; n++) t = applyBrush(t, { tool: 'smooth', x: 16, z: 16, radius: 30, strength: 1 });
  const rms = (g) => { let s = 0; for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) s += (g[j * 33 + i] - g[j * 33 + i + 1]) ** 2; return s; };
  assert.ok(rms(t.heights) < rms(rough.heights) * 0.5);
  const mean = (g) => g.reduce((a, b) => a + b) / g.length;
  assert.ok(Math.abs(mean(t.heights) - mean(rough.heights)) < 2);
});
test('smooth leaves flat ground unchanged', () => {
  assert.deepEqual(applyBrush(flat(), { tool: 'smooth', x: 16, z: 16, radius: 9, strength: 1 }).heights, flat().heights);
});
test('flatten pulls toward the target and reaches it at full strength at the centre', () => {
  const hill = applyBrush(flat(), { tool: 'raise', x: 16, z: 16, radius: 10, strength: 8 });
  const f = applyBrush(hill, { tool: 'flatten', x: 16, z: 16, radius: 10, strength: 1, height: 2 });
  assert.equal(at(f, 16, 16), 2);
  for (let i = 12; i <= 20; i++) assert.ok(Math.abs(at(f, i, 16) - 2) <= Math.abs(at(hill, i, 16) - 2) + 1e-9);
  const auto = applyBrush(hill, { tool: 'flatten', x: 16, z: 16, radius: 10, strength: 1 });
  assert.equal(at(auto, 16, 16), at(hill, 16, 16)); // default target = height under the centre
  const clamped = applyBrush(flat(), { tool: 'flatten', x: 16, z: 16, radius: 5, strength: 1, height: 1e6 });
  assert.equal(at(clamped, 16, 16), MAX_HEIGHT);
});
test('paint sets material near the centre only, heights unchanged, strength gates it', () => {
  const p = applyBrush(flat(), { tool: 'paint', x: 16, z: 16, radius: 6, strength: 1, material: 'rock' });
  assert.equal(p.materials[16 * 33 + 16], MATERIALS.indexOf('rock'));
  assert.equal(p.materials[16 * 33 + 22], 0);
  assert.equal(p.materials[0], 0);
  assert.deepEqual(p.heights, flat().heights);
  const weak = applyBrush(flat(), { tool: 'paint', x: 16, z: 16, radius: 6, strength: 0.1, material: 'rock' });
  assert.deepEqual(weak.materials, flat().materials);
  assert.equal(validateTerrain(p), null);
});
test('bad brushes are refused', () => {
  const t = flat();
  for (const b of [null, { tool: 'melt', x: 1, z: 1, radius: 3 }, { tool: 'raise', x: NaN, z: 1, radius: 3 }, { tool: 'raise', x: 1, z: 1, radius: 0 }, { tool: 'paint', x: 1, z: 1, radius: 3, material: 'lava' }, { tool: 'raise', x: 1, z: 1, radius: 3, strength: Infinity }])
    assert.throws(() => applyBrush(t, b), undefined, JSON.stringify(b));
  assert.throws(() => applyBrush({ kind: 'heightgrid', size: 3, cell: 1, heights: [0], materials: [] }, { tool: 'raise', x: 1, z: 1, radius: 3 }));
});
test('sampleHeight interpolates and clamps to the edges', () => {
  const t = applyBrush(flat(), { tool: 'raise', x: 16, z: 16, radius: 4, strength: 2 });
  assert.equal(sampleHeight(t, 16, 16), 2);
  assert.ok(sampleHeight(t, 16.5, 16) < 2 && sampleHeight(t, 16.5, 16) > at(t, 17, 16));
  assert.equal(sampleHeight(t, -50, -50), at(t, 0, 0));
  assert.equal(sampleHeight(t, 999, 999), at(t, 32, 32));
});

test('ops: terrain_create and terrain_brush work through applyOperations on the ground layer', () => {
  const w = createWorld('t');
  const out = applyOperations(w, [
    { op: 'terrain_create', size: 17, seed: 1, amplitude: 4 },
    { op: 'terrain_brush', tool: 'raise', x: 8, z: 8, radius: 4, strength: 2 },
    { op: 'terrain_brush', tool: 'paint', x: 8, z: 8, radius: 4, material: 'sand' },
  ]);
  assert.equal(w.layers.ground.items.length, 0); // original untouched
  const t = out.layers.ground.items.find((x) => x.id === 'terrain');
  assert.equal(t.size, 17);
  assert.equal(t.materials[8 * 17 + 8], MATERIALS.indexOf('sand'));
  assert.deepEqual(out, applyOperations(w, [
    { op: 'terrain_create', size: 17, seed: 1, amplitude: 4 },
    { op: 'terrain_brush', tool: 'raise', x: 8, z: 8, radius: 4, strength: 2 },
    { op: 'terrain_brush', tool: 'paint', x: 8, z: 8, radius: 4, material: 'sand' },
  ]));
  assert.equal(JSON.parse(JSON.stringify(out)).layers.ground.items[0].heights.length, 17 * 17);
});
test('ops: brush without terrain, bad brush, bad size are refused and nothing half-applies', () => {
  const w = createWorld('t');
  assert.throws(() => applyOperations(w, [{ op: 'terrain_brush', tool: 'raise', x: 1, z: 1, radius: 2 }]), /terrain_create/);
  assert.ok(checkOperation({ op: 'terrain_brush', tool: 'melt', x: 1, z: 1, radius: 2 }));
  assert.equal(checkOperation({ op: 'terrain_brush', tool: 'raise', x: 1, z: 1, radius: 2 }), null);
  assert.throws(() => applyOperations(w, [{ op: 'terrain_create', size: 1 }]));
  assert.throws(() => applyOperations(w, [{ op: 'terrain_create' }, { op: 'terrain_brush', tool: 'raise', x: 1, z: 1, radius: -1 }]));
  assert.equal(w.layers.ground.items.length, 0);
  for (const n of ['terrain_create', 'terrain_brush']) assert.ok(OP_NAMES.includes(n) && OP_SHAPES[n]);
});
