// The detailed buildings and street things (src/richbuildings.mjs): same every time, inside the plain size, within the triangle caps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRich, BUILDING_LOOK_KINDS, TRIANGLE_CAPS } from '../src/richbuildings.mjs';
import { triangleCount } from '../src/buildkit.mjs';
import { buildKind, clampParams, kindDef } from '../src/kinds.mjs';

const LEVELS = ['good', 'best'];
const SEEDS = Array.from({ length: 12 }, (_, i) => i * 7919 + 1);
const EPS = 0.0015;
const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

// smallest, default, largest, and every mix of smallest and largest
function paramSets(kind) {
  const spec = kindDef(kind).params, of = (f) => Object.fromEntries(spec.map((s, i) => [s.name, f(s, i)]));
  const sets = [of((s) => s.min), of((s) => s.default), of((s) => s.max)];
  for (let m = 1; m < (1 << spec.length) - 1; m++) sets.push(of((s, i) => ((m >> i) & 1 ? s.max : s.min)));
  return sets;
}
function plainBox(kind, params) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of buildKind(kind, params)) for (let a = 0; a < 3; a++) {
    lo[a] = Math.min(lo[a], p.offset[a] - p.size[a] / 2); hi[a] = Math.max(hi[a], p.offset[a] + p.size[a] / 2);
  }
  return { lo, hi };
}
// every vertex of every copy, in item space
function eachVertex(rich, fn) {
  for (const m of rich.meshes) {
    const inst = m.instances ?? IDENTITY;
    for (let c = 0; c < inst.length; c += 16) for (let v = 0; v < m.positions.length; v += 3) {
      const x = m.positions[v], y = m.positions[v + 1], z = m.positions[v + 2];
      fn(inst[c] * x + inst[c + 4] * y + inst[c + 8] * z + inst[c + 12], inst[c + 1] * x + inst[c + 5] * y + inst[c + 9] * z + inst[c + 13], inst[c + 2] * x + inst[c + 6] * y + inst[c + 10] * z + inst[c + 14], m);
    }
  }
}
const item = (kind, params, more = {}) => ({ id: 'x', layer: 'build', kind, params: clampParams(kind, params), ...more });

test('all 21 building and street kinds have a detailed shape', () => {
  assert.deepEqual([...BUILDING_LOOK_KINDS].sort(), ['arch', 'bench', 'bridge', 'column', 'door', 'fence', 'flag', 'gazebo', 'house', 'lamp_post', 'lighthouse', 'pier', 'roof', 'shop', 'sign', 'stairs', 'tower', 'tower_block', 'wall', 'warehouse', 'window_frame']);
});

test('nothing changes at level plain, and other kinds are left alone', () => {
  for (const kind of BUILDING_LOOK_KINDS) assert.equal(buildRich(item(kind, {}), { level: 'plain', seed: 1 }), null);
  assert.equal(buildRich(item('house', {}), {}), null);
  assert.equal(buildRich(item('tree', {}), { level: 'best', seed: 1 }), null);
  assert.ok(buildRich({ ...item('house', {}), kind: 'building' }, { level: 'good', seed: 1 }), 'the alias "building" is a house');
});

test('the same item gives the same numbers, and the seed changes the arrangement', () => {
  for (const kind of BUILDING_LOOK_KINDS) for (const level of LEVELS) {
    assert.deepStrictEqual(buildRich(item(kind, {}), { level, seed: 42 }), buildRich(item(kind, {}), { level, seed: 42 }), kind);
  }
  const shapes = new Set(SEEDS.map((seed) => JSON.stringify(buildRich(item('house', {}), { level: 'good', seed }).meshes.map((m) => [m.positions.length, m.surface.colour]))));
  assert.ok(shapes.size >= 4, `houses should differ by seed, got ${shapes.size}`);
  // a tower with battlements has a narrower roof standing inside them
  const towers = new Set(SEEDS.map((seed) => buildRich(item('tower', {}), { level: 'good', seed }).meshes
    .filter((m) => m.surface.texture === 'tiles').every((m) => [...m.positions].filter((_, i) => i % 3 === 0).every((x) => Math.abs(x) <= 3))));
  assert.equal(towers.size, 2, 'some towers have battlements and some do not');
});

test('arrays are well formed and every face looks outward', () => {
  for (const kind of BUILDING_LOOK_KINDS) for (const level of LEVELS) for (const params of paramSets(kind)) {
    for (const m of buildRich(item(kind, params), { level, seed: 5 }).meshes) {
      const n = m.positions.length / 3;
      assert.ok(m.positions instanceof Float32Array && m.normals instanceof Float32Array && m.indices instanceof Uint32Array && m.uvs instanceof Float32Array);
      assert.equal(m.normals.length, n * 3); assert.equal(m.uvs.length, n * 2); assert.equal(m.indices.length % 3, 0);
      assert.ok(m.surface && /^#[0-9a-f]{6}$/.test(m.surface.colour), `${kind} colour ${m.surface?.colour}`);
      assert.ok(['wood', 'brick', 'concrete', 'plaster', 'stone', 'tiles', 'metal', 'asphalt', 'fabric', 'glass', 'glow'].includes(m.surface.texture), `${kind} texture ${m.surface.texture}`);
      if (m.sway) { assert.equal(m.sway.length, n); assert.ok(m.sway.every((v) => v >= 0 && v <= 1)); }
      if (m.instances) assert.equal(m.instances.length % 16, 0);
      for (const v of m.positions) assert.ok(Number.isFinite(v), `${kind}: a number is not finite`);
      let wrong = 0;
      for (let i = 0; i < m.indices.length; i += 3) {
        const [a, b, c] = [m.indices[i], m.indices[i + 1], m.indices[i + 2]];
        assert.ok(a < n && b < n && c < n);
        const P = (k, j) => m.positions[k * 3 + j];
        const u = [0, 1, 2].map((j) => P(b, j) - P(a, j)), w = [0, 1, 2].map((j) => P(c, j) - P(a, j));
        const face = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const dot = [0, 1, 2].reduce((s, j) => s + face[j] * (m.normals[a * 3 + j] + m.normals[b * 3 + j] + m.normals[c * 3 + j]), 0);
        if (dot < -1e-7 && !m.surface.doubleSide) wrong++;
      }
      assert.equal(wrong, 0, `${kind} ${level} ${JSON.stringify(params)}: ${wrong} faces point inward (${m.surface.texture})`);
    }
  }
});

// Only a roof edge may reach out past the plain shape, sideways, by at most 0.3 m: the roofs of a house and a roof, and a shop's roof rim.
const ROOF_EDGE = { house: () => 0, roof: () => 0, shop: (p) => p.height };

test('every shape stays inside the plain size at the smallest, default, largest and mixed params', () => {
  for (const kind of BUILDING_LOOK_KINDS) for (const params of paramSets(kind)) {
    const { lo, hi } = plainBox(kind, params), from = ROOF_EDGE[kind]?.(params);
    for (const level of LEVELS) for (const seed of SEEDS) {
      let worst = 0, at = null;
      eachVertex(buildRich(item(kind, params), { level, seed }), (x, y, z) => {
        const reach = from !== undefined && y >= from - EPS ? 0.3 : 0;
        const over = Math.max(lo[1] - y, y - hi[1], lo[0] - reach - x, x - hi[0] - reach, lo[2] - reach - z, z - hi[2] - reach);
        if (over > worst) { worst = over; at = [x, y, z]; }
      });
      assert.ok(worst <= EPS, `${kind} ${level} seed ${seed} ${JSON.stringify(params)} sticks out ${worst.toFixed(3)} at ${at?.map((v) => v.toFixed(3))}`);
    }
  }
});

test('house walls stay on the plain walls, and the door stays where the plain door is', () => {
  for (const params of paramSets('house')) for (const seed of SEEDS) {
    const p = clampParams('house', params), dw = Math.min(1.2, p.width / 3), dh = Math.min(2, p.height * 0.8);
    const rich = buildRich(item('house', params), { level: 'best', seed });
    eachVertex(rich, (x, y, z) => {
      if (y < p.height * 0.7) assert.ok(Math.abs(x) <= p.width / 2 + 0.07 + EPS && z >= -p.depth / 2 - 0.07 - EPS && (z <= p.depth / 2 + 0.07 + EPS || (y <= 0.09 + EPS && Math.abs(x) <= dw / 2 + 0.16 + EPS)),
        `wall detail out at ${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)} ${JSON.stringify(p)}`);
    });
    const leaf = rich.meshes.find((m) => !m.instances && m.surface.texture === 'wood' && m.positions.some((v, i) => i % 3 === 2 && Math.abs(v - (p.depth / 2 + 0.048)) < 1e-4));
    assert.ok(leaf, 'door leaf with raised panels on the front face');
    const xs = [...leaf.positions].filter((_, i) => i % 3 === 0 && Math.abs(leaf.positions[i + 2] - p.depth / 2) < 1e-4);
    assert.ok(Math.abs(Math.min(...xs) + dw / 2) < 1e-4 && Math.abs(Math.max(...xs) - dw / 2) < 1e-4, 'door is as wide as the plain door');
    const top = Math.max(...[...leaf.positions].filter((_, i) => i % 3 === 1));
    assert.ok(Math.abs(top - dh) < 1e-4, 'door is as tall as the plain door');
  }
});

test('an arch keeps its way through open up to where the curve starts, at least 70 percent of the plain height', () => {
  for (const params of paramSets('arch')) {
    const p = clampParams('arch', params), inner = p.width / 2 - p.thickness / 2;
    const spring = p.height - Math.min(inner, p.height * 0.3);
    assert.ok(spring >= 0.7 * p.height - EPS);
    for (const level of LEVELS) eachVertex(buildRich(item('arch', params), { level, seed: 3 }), (x, y) => {
      if (inner > 0 && y < spring - EPS) assert.ok(Math.abs(x) >= inner - EPS, `inside the way through at ${x.toFixed(2)},${y.toFixed(2)}`);
    });
  }
});

test('triangles per item stay under the caps at every params', () => {
  for (const kind of BUILDING_LOOK_KINDS) for (const params of paramSets(kind)) for (const seed of SEEDS) {
    for (const level of LEVELS) {
      const cap = level === 'good' && kind === 'house' ? TRIANGLE_CAPS.houseGood : TRIANGLE_CAPS[level];
      const n = triangleCount(buildRich(item(kind, params), { level, seed }));
      assert.ok(n > 0 && n <= cap, `${kind} ${level} ${JSON.stringify(params)}: ${n} triangles, cap ${cap}`);
    }
  }
});

test('repeated pieces are copies, and one item is a handful of draw calls', () => {
  for (const kind of ['house', 'bridge', 'tower_block', 'wall', 'pier', 'fence']) assert.ok(buildRich(item(kind, {}), { level: 'good', seed: 1 }).meshes.some((m) => m.instances && m.instances.length >= 64), kind);
  for (const kind of BUILDING_LOOK_KINDS) for (const level of LEVELS) for (const seed of SEEDS) {
    const n = buildRich(item(kind, {}), { level, seed }).meshes.length;
    assert.ok(n <= 24, `${kind}: ${n} meshes`);
  }
});

test('an item\'s material changes its main body only', () => {
  const colours = (kind, material) => new Set(buildRich(item(kind, {}, material ? { material } : {}), { level: 'good', seed: 2 }).meshes.map((m) => `${m.surface.texture} ${m.surface.colour}`));
  const plain = colours('house'), bricked = colours('house', 'brick');
  assert.ok(plain.has('plaster #d9c9a8'));
  assert.ok(bricked.has('brick #9c4a3a') && !bricked.has('plaster #d9c9a8'));
  assert.ok([...bricked].some((c) => c.startsWith('tiles ')), 'the roof is still tiled');
  for (const kind of BUILDING_LOOK_KINDS) assert.ok(buildRich(item(kind, {}, { material: 'glass' }), { level: 'good', seed: 2 }));
});

test('lamps shine, and windows are see-through', () => {
  for (const kind of ['lamp_post', 'lighthouse']) assert.ok(buildRich(item(kind, {}), { level: 'good', seed: 1 }).meshes.some((m) => m.surface.kind === 'glow'), kind);
  for (const kind of ['shop', 'window_frame', 'lighthouse', 'lamp_post']) assert.ok(buildRich(item(kind, {}), { level: 'good', seed: 1 }).meshes.some((m) => m.surface.kind === 'glass'), kind);
});

test('a window with a wall behind it is a dark pane lit after dark, never see-through', () => {
  for (const kind of ['house', 'tower_block', 'warehouse']) for (const level of LEVELS) {
    const { meshes } = buildRich(item(kind, {}), { level, seed: 3 });
    assert.ok(!meshes.some((m) => m.surface.kind === 'glass' || m.surface.texture === 'glass'), `${kind} has see-through glass`);
    const panes = meshes.filter((m) => m.surface.kind === 'glow');
    assert.ok(panes.length && panes.every((m) => m.surface.when === 'dark'), kind);
  }
});
