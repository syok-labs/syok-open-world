import test from 'node:test';
import assert from 'node:assert/strict';
import { godotLevel, triangulateArea, COL, NAVMESH, MAX_RING_POINTS } from '../src/godotexport.mjs';
import { levelManifest } from '../src/levelexport.mjs';
import { sceneToGlb } from '../src/glb.mjs';
import { buildTemplate, TEMPLATE_NAMES } from '../src/templates.mjs';
import { buildScene, sceneToGlbParts } from '../src/editor/scene.mjs';
import { createWorld } from '../src/world.mjs';

const deepFreeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); } return o; };
const rect = (x0, z0, x1, z1) => [[x0, z0], [x0, z1], [x1, z1], [x1, z0]];                 // x east, z south: this order is counter-clockwise as the manifest defines it (negative shoelace sum)
const hole = (x0, z0, x1, z1) => [...rect(x0, z0, x1, z1)].reverse();                       // clockwise
const inPoly = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = [poly[i], poly[j]]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const triOf = (r, k) => [0, 1, 2].map((n) => { const i = r.indices[k * 3 + n]; return [r.positions[i * 3], r.positions[i * 3 + 2]]; });
const inTri = (p, [a, b, c]) => { const s = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]); const d = [s(a, b, p), s(b, c, p), s(c, a, p)]; return d.every((x) => x < 0) || d.every((x) => x > 0); };
// Every sample point strictly inside the walkable area is covered by exactly one triangle, every other point by none.
function checkCoverage(r, outline, holes, step = 0.37) {
  const tris = Array.from({ length: r.triangles }, (_, k) => triOf(r, k));
  const xs = outline.map((p) => p[0]), zs = outline.map((p) => p[1]);
  let samples = 0;
  for (let x = Math.min(...xs) - 1.013; x < Math.max(...xs) + 1; x += step) for (let z = Math.min(...zs) - 1.007; z < Math.max(...zs) + 1; z += step) {
    const free = inPoly([x, z], outline) && !holes.some((h) => inPoly([x, z], h));
    const n = tris.filter((t) => inTri([x, z], t)).length;
    assert.equal(n, free ? 1 : 0, `point ${x.toFixed(3)},${z.toFixed(3)} free=${free} covered by ${n}`);
    samples++;
  }
  return samples;
}

test('triangulateArea: a plain rectangle is two triangles facing up', () => {
  const r = triangulateArea(rect(0, 0, 10, 6), [], 2);
  assert.equal(r.ok, true); assert.equal(r.triangles, 2); assert.equal(r.indices.length, 6); assert.equal(r.positions.length, 12);
  assert.ok(Math.abs(r.area - 60) < 1e-9);
  assert.ok(r.positions.every((v, i) => i % 3 !== 1 || v === 2), 'flat at y');
  for (let k = 0; k < r.triangles; k++) { const [a, b, c] = triOf(r, k); assert.ok((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0, 'normal +y (same winding as the glb plane)'); }
  checkCoverage(r, rect(0, 0, 10, 6), []);
});
test('triangulateArea: footprints are cut out, overlapping ones too, and the coverage is exact', () => {
  const outline = rect(0, 0, 40, 30);
  const holes = [hole(5, 5, 12, 9), hole(10, 7, 18, 14), hole(25, 20, 30, 28), hole(0, 12, 4, 16) /* touches the edge */, hole(33, 3, 36, 6)];
  const r = triangulateArea(outline, holes);
  assert.equal(r.ok, true, r.reason);
  assert.ok(checkCoverage(r, outline, holes) > 1000);
  const union = 7 * 4 + 8 * 7 - 2 * 2 + 5 * 8 + 4 * 4 + 3 * 3;   // 28 + 56 - 4 + 40 + 16 + 9
  assert.ok(Math.abs(r.area - (1200 - union)) < 1e-3, `area ${r.area}`);
});
test('triangulateArea: rotated boxes (diamonds), a footprint poking out of the outline and shared edges', () => {
  const outline = rect(-20, -20, 20, 20);
  const diamond = [[0, -6], [6, 0], [0, 6], [-6, 0]];   // clockwise as the manifest wants: area2 > 0
  const holes = [diamond, hole(15, -3, 25, 3), hole(-20, -20, -10, -10), hole(-10, -20, -4, -10), diamond.map(([x, z]) => [x + 3, z + 2])];
  const r = triangulateArea(outline, holes);
  assert.equal(r.ok, true, r.reason);
  checkCoverage(r, outline, holes, 0.43);
});
test('triangulateArea: refuses bad input and says why, never throws', () => {
  assert.equal(triangulateArea(rect(0, 0, 4, 4).reverse(), []).ok, false);
  assert.match(triangulateArea(rect(0, 0, 4, 4).reverse(), []).reason, /counter-clockwise/);
  assert.match(triangulateArea(rect(0, 0, 4, 4), [rect(1, 1, 2, 2)]).reason, /clockwise/);
  assert.equal(triangulateArea(rect(0, 0, 4, 4), [hole(-1, -1, 5, 5)]).ok, false, 'a footprint covering everything leaves nothing');
  for (const junk of [null, undefined, 'x', [[0, 0]], [[0, 0], [1, NaN], [2, 2]]]) assert.equal(triangulateArea(junk, []).ok, false);
  assert.equal(triangulateArea(rect(0, 0, 4, 4), 'no').ok, false);
  assert.equal(triangulateArea(rect(0, 0, 4, 4), [], NaN).ok, false);
  const many = Array.from({ length: MAX_RING_POINTS }, (_, i) => hole(i, 1, i + 0.5, 2));
  assert.match(triangulateArea(rect(0, 0, 9000, 5), many).reason, /more than/);
});

function templateParts(name) {
  const w = buildTemplate(name), m = levelManifest(w);
  return { w, m, parts: sceneToGlbParts(buildScene(w, null)) };
}

test('godotLevel: solid shapes get -col, the rest does not, names stay unique and stable', () => {
  const { m, parts } = templateParts('seaside_town');
  const r = godotLevel({ parts, manifest: m.manifest });
  assert.equal(r.ok, true);
  const names = r.parts.map((p) => p.id);
  assert.equal(new Set(names).size, names.length, 'unique');
  assert.equal(r.parts.length, parts.length + 1, 'only the navmesh is added');
  const sources = new Set(m.manifest.colliders.map((c) => c.source));
  let cols = 0;
  parts.forEach((p, i) => {
    const q = r.parts[i], src = [...sources].find((s) => p.id === s || p.id.startsWith(s + '#') || p.id.startsWith(s + '/'));
    if (src) { assert.equal(q.id, p.id + COL); cols++; } else assert.equal(q.id, p.id, `${p.id} is not solid`);
    assert.deepEqual({ ...q, id: 0 }, { ...p, id: 0 }, 'only the name changes');
  });
  assert.equal(cols, r.counts.collisionMeshes); assert.ok(cols >= 10);
  assert.deepEqual(godotLevel({ parts, manifest: m.manifest }).parts.map((p) => p.id), names, 'stable');
  const nav = r.parts.at(-1);
  assert.match(nav.id, /^walkable\/walk-1-navmesh$/); assert.ok(nav.id.endsWith(NAVMESH));
  assert.equal(nav.kind, 'trimesh'); assert.equal(r.counts.navmeshes, 1);
  assert.equal(r.extras.syokLevel, m.manifest);
});
test('godotLevel: people, roads and ponds are not solid; a clash gets a number before the suffix', () => {
  const w = createWorld('T');
  w.layers.build.items.push({ id: 'h1', kind: 'house', label: 'generated', position: [10, 0, 20], params: { width: 8, depth: 4, height: 3, roofHeight: 2 } });
  w.layers.build.items.push({ id: 'r1', kind: 'road', label: 'generated', position: [0, 0, 0] });
  const m = levelManifest(w).manifest;
  const parts = [{ id: 'build/h1#0', kind: 'box' }, { id: 'build/h1#0-col', kind: 'box' }, { id: 'build/h10#0', kind: 'box' }, { id: 'build/r1#0', kind: 'plane' }, { id: 'walkable/walk-1-navmesh', kind: 'box' }, { kind: 'box' }, null];
  const r = godotLevel({ parts, manifest: m });
  assert.equal(r.ok, true);
  // h1#0 collides with the existing 'build/h1#0-col', so the number goes before the suffix; that existing name is itself solid and is renamed too
  assert.deepEqual(r.parts.slice(0, 5).map((p) => p.id), ['build/h1#0_2-col', 'build/h1#0-col-col', 'build/h10#0', 'build/r1#0', 'walkable/walk-1-navmesh']);
  assert.equal(new Set(r.parts.map((p) => p?.id)).size, r.parts.length - 1, 'every named node is unique (one part has no name, one is null)');
  assert.equal(r.parts.at(-1).id, 'walkable/walk-1_2-navmesh', 'the navmesh name clashed with an existing node and got a number');
  assert.equal(r.parts[2].id, 'build/h10#0', 'h10 is not h1');
});
test('godotLevel: does not change its input and never throws on junk', () => {
  const { m, parts } = templateParts('village');
  deepFreeze(parts); deepFreeze(m.manifest);
  assert.doesNotThrow(() => godotLevel({ parts, manifest: m.manifest }));
  for (const junk of [undefined, null, {}, { parts: 1 }, { parts: [], manifest: {} }, { parts: [], manifest: { format: 'syok-level', colliders: 1, walkable: [] } }, { parts: [null, 5, 'x', {}], manifest: { format: 'syok-level', colliders: [null, { source: 1 }], walkable: [null, { polygon: 'x' }] } }]) {
    let r; assert.doesNotThrow(() => { r = godotLevel(junk); });
    assert.equal(typeof r.ok, 'boolean');
  }
  const bad = godotLevel({ parts: [], manifest: { format: 'syok-level', colliders: [], walkable: [{ id: 'w', polygon: rect(0, 0, 4, 4).reverse(), holes: [] }] } });
  assert.equal(bad.ok, true); assert.equal(bad.counts.navmeshes, 0);
  assert.ok(bad.warnings.some((x) => /no navigation mesh/.test(x)) && bad.warnings.some((x) => /No solid object/.test(x)));
});
test('every template: a navmesh whose triangles match the walkable area and the footprints', () => {
  for (const name of TEMPLATE_NAMES) {
    const { m, parts } = templateParts(name);
    const r = godotLevel({ parts, manifest: m.manifest });
    assert.equal(r.ok, true, name); assert.equal(r.counts.navmeshes, 1, `${name}: ${r.warnings}`);
    const w = m.manifest.walkable[0], t = triangulateArea(w.polygon, w.holes, w.y);
    assert.equal(t.ok, true, name);
    const nav = r.parts.at(-1);
    assert.deepEqual(nav.positions, t.positions); assert.deepEqual(nav.indices, t.indices);
    assert.equal(nav.normals.length, nav.positions.length);
    assert.ok(nav.normals.every((v, i) => v === (i % 3 === 1 ? 1 : 0)));
    assert.ok(nav.indices.every((i) => Number.isInteger(i) && i < nav.positions.length / 3));
    checkCoverage(t, w.polygon, w.holes, 1.9);
    const glb = sceneToGlb({ name, parts: r.parts, extras: r.extras });
    assert.ok(glb.length > 0);
    assert.equal(new Set(r.parts.map((p) => p.id)).size, r.parts.length, `${name}: names unique`);
  }
});
test('the Godot file passes the official gltf-validator and carries the manifest and the names', async () => {
  const validator = await import('gltf-validator');
  for (const name of ['seaside_town', 'farm', 'concert_stage']) {
    const { m, parts } = templateParts(name);
    const r = godotLevel({ parts, manifest: m.manifest, name });
    const glb = sceneToGlb({ name, parts: r.parts, extras: r.extras, credits: ['c'] });
    const v = await validator.validateBytes(glb);
    assert.equal(v.issues.numErrors, 0, JSON.stringify(v.issues.messages)); assert.equal(v.issues.numWarnings, 0, JSON.stringify(v.issues.messages));
    const dv = new DataView(glb.buffer, glb.byteOffset), len = dv.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len)));
    assert.deepEqual(json.scenes[0].extras.syokLevel, JSON.parse(JSON.stringify(m.manifest)));
    const nodeNames = json.nodes.map((n) => n.name);
    assert.equal(nodeNames.filter((n) => n.endsWith('-navmesh')).length, 1);
    assert.equal(nodeNames.filter((n) => n.endsWith('-col')).length, r.counts.collisionMeshes);
    assert.equal(new Set(nodeNames).size, nodeNames.length);
    assert.deepEqual(json.meshes.map((x) => x.name), nodeNames, 'mesh names follow node names');
  }
});
test('the default (non-Godot) file for the same scene has no suffixes and no extras', () => {
  const { m, parts } = templateParts('seaside_town');
  const plain = sceneToGlb({ name: 'x', parts });
  const dv = new DataView(plain.buffer, plain.byteOffset), json = JSON.parse(new TextDecoder().decode(plain.subarray(20, 20 + dv.getUint32(12, true))));
  assert.ok(json.nodes.every((n) => !/-(col|navmesh)$/.test(n.name)));
  assert.equal('extras' in json.scenes[0], false);
  assert.ok(m.ok);
});
test('triangulateArea: no T-junctions (no corner lies inside another triangle edge) in any template', () => {
  for (const name of TEMPLATE_NAMES) {
    const w = levelManifest(buildTemplate(name)).manifest.walkable[0], r = triangulateArea(w.polygon, w.holes, w.y);
    assert.equal(r.ok, true, name);
    const verts = Array.from({ length: r.positions.length / 3 }, (_, i) => [r.positions[i * 3], r.positions[i * 3 + 2]]);
    for (let k = 0; k < r.triangles; k++) {
      const t = [0, 1, 2].map((n) => r.indices[k * 3 + n]);
      for (let e = 0; e < 3; e++) {
        const a = verts[t[e]], b = verts[t[(e + 1) % 3]];
        for (const [i, p] of verts.entries()) {
          if (i === t[e] || i === t[(e + 1) % 3]) continue;
          const c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
          const d = (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]), len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
          assert.ok(!(Math.abs(c) < 1e-6 * Math.sqrt(len2) && d > 1e-6 && d < len2 - 1e-6), `${name}: a corner lies inside an edge`);
        }
      }
    }
  }
});
