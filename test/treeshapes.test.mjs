import test from 'node:test';
import assert from 'node:assert/strict';
import { richTree, plainBox, measure, RICH_TREE_KINDS, COPY_CAP, SURFACE_WOOD, SURFACE_LEAF, SURFACE_PETAL } from '../src/treeshapes.mjs';
import { KINDS, HIDDEN_KINDS, kindDef, buildKind, BOUND } from '../src/kinds.mjs';
import { TREE_KINDS, TREE_KIND_NAMES } from '../src/kinds-trees.mjs';
import { SOLID_KINDS } from '../src/shotchecks.mjs';

const LEVELS = ['good', 'best'];
// the smallest, the usual and the largest sizes of a kind, and both sorts of tree
const sizes = (kind) => {
  const k = kindDef(kind), at = (pick) => Object.fromEntries(k.params.map((s) => [s.name, s[pick]]));
  const out = [undefined, at('min'), at('max')];
  for (const s of k.params) out.push({ [s.name]: s.max }, { [s.name]: s.min });
  if (kind === 'tree') out.push({ conifer: 1 }, { height: 30, crownRadius: 0.5 }, { height: 1, crownRadius: 10 }, { height: 30, crownRadius: 0.5, conifer: 1 });
  return out;
};

test('the three new trees are hidden kinds with names nothing else has, solid like a tree, and inside the world bounds', () => {
  assert.deepEqual(TREE_KIND_NAMES, ['blossom_tree', 'autumn_tree', 'bare_tree']);
  for (const k of TREE_KINDS) {
    assert.ok(HIDDEN_KINDS[k.name] && !KINDS[k.name], k.name);
    assert.equal(HIDDEN_KINDS[k.name].build, k.build, `${k.name}: another kind took the same name`);
    assert.ok(SOLID_KINDS.includes(k.name), k.name);
    for (const params of sizes(k.name)) for (const p of buildKind(k.name, params)) for (let a = 0; a < 3; a++) {
      const lo = p.offset[a] - p.size[a] / 2, hi = p.offset[a] + p.size[a] / 2;
      if (a === 1) assert.ok(lo >= -1e-9 && hi <= BOUND.yMax, `${k.name} y`);
      else assert.ok(Math.abs(lo) <= BOUND.x && Math.abs(hi) <= BOUND.x, `${k.name} across`);
    }
  }
});

test('level plain, a chosen material and other kinds keep the plain parts', () => {
  assert.equal(richTree({ kind: 'tree' }, { level: 'plain', seed: 1 }), null);
  assert.equal(richTree({ kind: 'tree', material: 'gold' }, { level: 'good', seed: 1 }), null);
  assert.equal(richTree({ kind: 'house' }, { level: 'best', seed: 1 }), null);
});

test('the same tree is the same tree every time, and another seed is another tree', async () => {
  // a second copy of the module has its own empty memory, so this really builds everything twice
  const again = (await import('../src/treeshapes.mjs?again')).richTree;
  for (const kind of RICH_TREE_KINDS) for (const level of LEVELS) {
    const a = richTree({ kind }, { level, seed: 77 }), b = again({ kind }, { level, seed: 77 });
    assert.notEqual(a, b);
    assert.deepEqual(a, b, `${kind} ${level}`);
    assert.equal(richTree({ kind }, { level, seed: 77 }), a, 'a redraw gets the very same arrays');
  }
  assert.notDeepEqual(richTree({ kind: 'tree' }, { level: 'good', seed: 1 }), richTree({ kind: 'tree' }, { level: 'good', seed: 2 }));
});

test('every shape stays inside the space its plain shape takes, at every size, and obeys the copy caps', () => {
  for (const kind of RICH_TREE_KINDS) for (const params of sizes(kind)) for (const level of LEVELS) {
    const rich = richTree({ kind, params }, { level, seed: 9 }), box = plainBox(kind, params), where = `${kind} ${JSON.stringify(params)} ${level}`;
    const slack = 1e-3;
    const check = (x, y, z) => [x, y, z].forEach((v, a) => assert.ok(Number.isFinite(v) && v >= box.lo[a] - slack && v <= box.hi[a] + slack, `${where}: axis ${a} ${v} outside ${box.lo[a]}..${box.hi[a]}`));
    for (const m of rich.meshes) {
      assert.ok([SURFACE_WOOD, SURFACE_LEAF, SURFACE_PETAL].includes(m.surface.kind), where);
      const n = m.positions.length / 3;
      assert.ok(m.normals.length === n * 3 && m.colors.length === n * 3 && m.sway.length === n, where);
      assert.ok(m.indices.every((i) => i < n), where);
      assert.ok(m.sway.every((v) => v >= 0 && v <= 1), where);
      const p = m.positions;
      if (!m.instances) { for (let i = 0; i < p.length; i += 3) check(p[i], p[i + 1], p[i + 2]); continue; }
      const t = m.instances;
      for (let k = 0; k < t.length; k += 16) {
        assert.deepEqual([t[k + 3], t[k + 7], t[k + 11], t[k + 15]], [0, 0, 0, 1], where);
        for (let i = 0; i < p.length; i += 3) check(...[0, 1, 2].map((a) => t[k + a] * p[i] + t[k + 4 + a] * p[i + 1] + t[k + 8 + a] * p[i + 2] + t[k + 12 + a]));
      }
    }
    const { copies, triangles } = measure(rich);
    assert.ok(copies <= COPY_CAP[level], `${where}: ${copies} copies`);
    assert.ok(triangles <= (level === 'good' ? 20000 : 110000), `${where}: ${triangles} triangles`);
  }
});

test('the indoor plant and the cactus stay still in the wind; trees do not', () => {
  const sways = (kind) => richTree({ kind }, { level: 'good', seed: 3 }).meshes.some((m) => m.sway.some((v) => v > 0));
  assert.equal(sways('plant_pot'), false);
  assert.equal(sways('cactus'), false);
  for (const kind of ['tree', 'bush', 'palm_tree', 'bamboo_clump', 'blossom_tree', 'autumn_tree', 'bare_tree']) assert.equal(sways(kind), true, kind);
});

test('blossom has petals to drop, a bare tree has no leaves, and the colours follow the colour setting', () => {
  const kinds = (item) => richTree(item, { level: 'good', seed: 3 }).meshes.map((m) => m.surface.kind);
  assert.ok(kinds({ kind: 'blossom_tree' }).includes(SURFACE_PETAL));
  assert.deepEqual(kinds({ kind: 'bare_tree' }), [SURFACE_WOOD]);
  const leaf = (kind, colour) => richTree({ kind, params: { colour } }, { level: 'good', seed: 3 }).meshes[1].surface.colour;
  assert.notEqual(leaf('blossom_tree', 0), leaf('blossom_tree', 1));
  assert.equal(new Set([leaf('autumn_tree', 0), leaf('autumn_tree', 1), leaf('autumn_tree', 2)]).size, 3);
});
