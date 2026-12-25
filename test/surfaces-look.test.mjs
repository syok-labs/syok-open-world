import test from 'node:test';
import assert from 'node:assert/strict';
import { PATTERNS, PATTERN_NAMES, PATTERN_SIZE, makePattern, patternBytes, hash2 } from '../src/surfacepatterns.mjs';
import { partShape, edgeRadius, MAX_TRIANGLES, SIDES } from '../src/surfaceshapes.mjs';
import { ruleFor, SURFACES, COLOUR_NAMES, GLOW_TABLE, wearAmounts, darkness, nearestLamps, LAMP_LIGHTS, DEFAULT_WEAR } from '../src/surfacerules.mjs';
import { KINDS, HIDDEN_KINDS, buildKind } from '../src/kinds.mjs';
import { MATERIAL_PRESETS, MATERIAL_NAMES } from '../src/materials.mjs';

const ALL = { ...KINDS, ...HIDDEN_KINDS };

test('patterns: the same bytes every time, the right size, a brick-sized tile, and no seam at the edges', () => {
  for (const n of PATTERN_NAMES) {
    const a = makePattern(n, 64), b = makePattern(n, 64);
    assert.deepEqual(a.colour, b.colour, n); assert.deepEqual(a.data, b.data, n);
    assert.equal(a.colour.length, 64 * 64 * 4);
    assert.ok(a.mean.every((v) => v > 0.2 && v <= 1), n);
    assert.ok(a.tile.every((v) => v > 0.2 && v <= 2), n);
  }
  assert.equal(makePattern('nothing'), null);
  assert.deepEqual(PATTERNS.brick.tile, [0.96, 0.6]);   // 4 bricks of 240 mm, 8 courses of 75 mm
  // the value across the seam changes no more than inside the tile
  for (const n of PATTERN_NAMES) for (const v of [0.11, 0.43, 0.77]) {
    const a = PATTERNS[n].at(0.9999, v)[0], b = PATTERNS[n].at(0.0001, v)[0];
    const jumps = []; for (let i = 0; i < 200; i++) jumps.push(Math.abs(PATTERNS[n].at(i / 200 + 0.0025, v)[0] - PATTERNS[n].at(i / 200, v)[0]));
    assert.ok(Math.abs(a - b) <= Math.max(...jumps) + 0.05, n);
  }
  assert.ok(hash2(1, 2, 3) === hash2(1, 2, 3) && hash2(1, 2, 3) !== hash2(2, 1, 3));
  // memory: every pattern at once
  assert.ok(patternBytes(PATTERN_SIZE.good) * PATTERN_NAMES.length < 2.2 * 1024 * 1024);
  assert.ok(patternBytes(PATTERN_SIZE.best) * PATTERN_NAMES.length < 8.5 * 1024 * 1024);
});

const bounds = (g, size) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < g.positions.length; i += 3) for (let a = 0; a < 3; a++) { const v = g.positions[i + a] * (size[a] || 1); lo[a] = Math.min(lo[a], v); hi[a] = Math.max(hi[a], v); }
  return [lo, hi];
};
// every triangle faces the way its normals point (so nothing is drawn inside out)
function facesOut(g, size, label) {
  const p = (i) => [0, 1, 2].map((a) => g.positions[i * 3 + a] * (size[a] || 1));
  const n = (i) => [0, 1, 2].map((a) => g.normals[i * 3 + a] / (size[a] || 1));
  for (let t = 0; t < g.indices.length; t += 3) {
    const [i, j, k] = [g.indices[t], g.indices[t + 1], g.indices[t + 2]], A = p(i), B = p(j), C = p(k);
    const u = B.map((v, a) => v - A[a]), w = C.map((v, a) => v - A[a]);
    const f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (Math.hypot(...f) < 1e-9) continue;
    const m = [0, 1, 2].map((a) => n(i)[a] + n(j)[a] + n(k)[a]);
    assert.ok(f[0] * m[0] + f[1] * m[1] + f[2] * m[2] > 0, `${label}: triangle ${t / 3} faces inward`);
  }
}

test('shapes: every part of every kind keeps exactly its own outer size, faces outward, and stays under the triangle cap', () => {
  let most = { good: 0, best: 0 }, seen = 0;
  for (const kind of Object.keys(ALL)) for (const part of buildKind(kind, {})) for (const level of ['good', 'best']) {
    const g = partShape(part.shape, part.size, level, [1, 1]);
    if (!g) continue;
    seen++;
    const tris = g.indices.length / 3;
    most[level] = Math.max(most[level], tris);
    assert.ok(tris <= MAX_TRIANGLES[level], `${kind} ${part.shape} ${level}: ${tris}`);
    assert.ok([...g.positions, ...g.normals, ...g.uvs].every(Number.isFinite), kind);
    const [lo, hi] = bounds(g, part.size);
    for (let a = 0; a < 3; a++) {
      const half = part.shape === 'plane' && a === 1 ? 0 : part.size[a] / 2;
      assert.ok(Math.abs(hi[a] - half) < 1e-4 && Math.abs(lo[a] + half) < 1e-4, `${kind} ${part.shape} axis ${a}: ${lo[a]}..${hi[a]} for ${half}`);
    }
  }
  assert.ok(seen > 500 && most.good > 100 && most.best > most.good);
  for (const [type, size] of [['box', [3, 2, 0.5]], ['box', [0.5, 3, 0.01]], ['cylinder', [2, 1, 2]], ['cone', [3, 2, 3]], ['sphere', [2, 1, 3]], ['plane', [4, 0, 2]]]) {
    const g = partShape(type, size, 'good', [1, 1]);
    facesOut(g, size, type);
    assert.deepEqual(g.positions, partShape(type, size, 'good', [1, 1]).positions);
  }
});

test('shapes: plain keeps today\'s unit shapes; patterns are measured in metres; wood grain runs along the long side', () => {
  assert.equal(partShape('box', [1, 1, 1], 'plain'), null);
  assert.equal(partShape('box', [0.05, 0.05, 0.05], 'good'), null, 'tiny parts are left as they are');
  assert.equal(partShape('box', [NaN, 1, 1], 'good'), null);
  assert.ok(edgeRadius([10, 3, 1]) <= 0.035 && edgeRadius([1, 1, 0.05]) <= 0.0101);
  const uMax = (g) => Math.max(...g.uvs.filter((_, i) => i % 2 === 0)), vMax = (g) => Math.max(...g.uvs.filter((_, i) => i % 2 === 1));
  // a wall 10 m long gets ten times the bricks of one 1 m long: the brick stays the same size
  const short = partShape('box', [1, 3, 0.4], 'good', [0.96, 0.6]), long = partShape('box', [10, 3, 0.4], 'good', [0.96, 0.6]);
  assert.ok(Math.abs(uMax(long) - 10 / 0.96) < 0.03 && Math.abs(uMax(short) - 1 / 0.96) < 0.03);
  assert.ok(Math.abs(vMax(long) - 3 / 0.6) < 0.04);
  const post = partShape('box', [0.12, 3, 0.12], 'good', [1.2, 0.6], true);
  assert.ok(Math.abs(uMax(post) - 3 / 1.2) < 0.02, 'the grain follows the post upward');
  assert.ok(SIDES.best.around > SIDES.good.around && SIDES.good.edge < SIDES.best.edge);
});

test('rules: every colour of every kind has a name, so nothing is drawn by chance', () => {
  const missing = new Set();
  for (const kind of Object.keys(ALL)) for (const params of [{}, Object.fromEntries(ALL[kind].params.map((p) => [p.name, p.max]))]) {
    const isAnimal = ruleFor({ kind, colour: '#000000' }).is === 'skin';
    for (const part of buildKind(kind, params)) if (!isAnimal && !COLOUR_NAMES[part.colour.toLowerCase()]) missing.add(`${kind} ${part.colour}`);
  }
  // goods on shelves, clothes and floors have many colours of their own; they are smooth paint or cloth
  const ok = /^(goods_shelf|clothes_rail|floor_slab|wall_board|curtain|hospital_bed) /;
  assert.deepEqual([...missing].filter((m) => !ok.test(m)), []);
});

test('rules: what parts are made of, glass that can be seen through, and the material picker', () => {
  const r = (kind, colour, extra = {}) => ruleFor({ kind, colour, ...extra });
  assert.equal(r('bench', '#8a5a33').texture, 'wood');
  assert.equal(r('wall', '#8d9096').texture, 'stone');
  assert.equal(r('house', '#d9c9a8').texture, 'plaster');
  assert.equal(r('house', '#8b3a2f', { type: 'cone' }).texture, 'rooftile');
  assert.ok(r('bridge', '#6c7a89').metalness > 0.5);
  assert.equal(r('bus_stop', '#9fd3e6').glass, 'see');
  assert.equal(r('tram_stop', '#9fd3e6').glass, 'see');
  for (const k of ['house', 'shop', 'car', 'bus_vehicle', 'window_frame']) assert.equal(r(k, '#9fd3e6').glass, 'pane', k + ' has a closed body behind the glass');
  for (const m of MATERIAL_NAMES) {
    const got = r('house', '#8a5a33', { material: m });
    assert.equal(got.is, m, m);
    assert.equal(got.texture, SURFACES[m].texture, m);
    assert.equal(got.glow, null);
  }
  assert.equal(r('house', '#9fd3e6', { material: { name: 'glass' } }).glass, 'see');
  assert.equal(r('animal_dog', '#a8713f').texture, null);
  assert.equal(MATERIAL_PRESETS.brick.colour, '#9c4a3a');
});

test('rules: the table of what glows', () => {
  const g = (kind, colour, type = 'box') => ruleFor({ kind, colour, type }).glow;
  assert.equal(g('lamp_post', '#e8c547', 'sphere').when, 'dark');
  assert.equal(g('traffic_light', '#c0392b', 'sphere').when, 'always');
  assert.equal(g('screen', '#9fd3e6').when, 'always');
  assert.equal(g('house', '#9fd3e6').role, 'window');
  assert.equal(g('tower_block', '#5d7f93').when, 'dark');
  assert.equal(g('sign', '#f2f2f2').role, 'sign');
  for (const [kind, colour] of [['house', '#d9c9a8'], ['car', '#9fd3e6'], ['forklift', '#e8c547'], ['tent', '#e8c547'], ['bench', '#8a5a33']]) assert.equal(g(kind, colour), null, kind);
  // every row of the table is reached by a part of that kind
  for (const row of GLOW_TABLE) {
    const parts = buildKind(row.kind, {}).concat(row.kind === 'tower_block' ? buildKind(row.kind, { tone: 2 }) : []);
    const hit = parts.some((p) => ruleFor({ kind: row.kind, colour: p.colour, type: p.shape }).glow?.role === row.role);
    assert.ok(hit, `no part reaches glow row ${row.kind} ${row.is}`);
  }
});

test('rules: signs of age grow with wear, start at none, and never touch what glows or lives', () => {
  const stone = ruleFor({ kind: 'wall', colour: '#8d9096' });
  assert.deepEqual(wearAmounts(stone, 0), { dirt: 0, streak: 0, fade: 0, moss: 0, rust: 0 });
  const a = wearAmounts(stone, DEFAULT_WEAR), b = wearAmounts(stone, 1);
  assert.ok(a.moss > 0 && a.moss < b.moss && a.dirt < b.dirt);
  assert.equal(b.rust, 0);
  assert.ok(wearAmounts(ruleFor({ kind: 'bridge', colour: '#6c7a89' }), 1).rust > 0.5);
  assert.deepEqual(wearAmounts(stone, undefined), a);
  assert.deepEqual(wearAmounts(stone, 7), b);
  assert.ok(Object.values(wearAmounts(ruleFor({ kind: 'animal_dog', colour: '#a8713f' }), 1)).every((v) => v === 0));
  assert.ok(Object.values(wearAmounts(ruleFor({ kind: 'lamp_post', colour: '#e8c547', type: 'sphere' }), 1)).every((v) => v === 0));
});

test('rules: lamps come on in the dark, and only the nearest few light the ground', () => {
  assert.equal(darkness([0, 0.9, 0]), 0);
  assert.equal(darkness([0, -0.5, 0]), 1);
  assert.ok(darkness([1, 0.02, 0]) > 0 && darkness([1, 0.02, 0]) < 1);
  const lamps = Array.from({ length: 20 }, (_, i) => [i * 3, 4, 0]);
  assert.equal(nearestLamps(lamps, [30, 2, 0], LAMP_LIGHTS.good).length, 3);
  assert.deepEqual(nearestLamps(lamps, [30, 2, 0], 3).map((p) => p[0]), [30, 27, 33]);
});
