import test from 'node:test';
import assert from 'node:assert/strict';
import { levelManifest } from '../src/levelexport.mjs';
import { createWorld } from '../src/world.mjs';
import { createTerrain } from '../src/terrain.mjs';
import { createWalker, walkRoute, footprintDistance } from '../src/levelwalk.mjs';
import { slopeData, triangleSlope, cellWalkable, walkableTriangles, groundHeight, polysOverlap } from '../src/walkgrid.mjs';
import { localBoxes } from '../src/colliderkinds.mjs';

// ---- the test level: a 41 x 41 m height grid (1 m cells) with a gentle ramp (19.8 degrees, x 5..9), a plateau, and a steep ridge (59.5 degrees, x 30..33) ----
const RAMP = 0.36, RIDGE = 1.7;
function level() {
  const t = createTerrain({ size: 41, cell: 1 });
  const hx = (i) => (i < 5 ? 0 : i <= 9 ? (i - 4) * RAMP : i <= 14 ? 5 * RAMP : i <= 19 ? (19 - i) * RAMP : i < 30 ? 0 : i <= 33 ? (i - 30) * RIDGE : 3 * RIDGE);
  for (let j = 0; j < 41; j++) for (let i = 0; i < 41; i++) t.heights[j * 41 + i] = Math.round(hx(i) * 1e6) / 1e6;
  const w = createWorld('Walk test');
  const add = (layer, item) => w.layers[layer].items.push(item);
  add('ground', t);
  add('build', { id: 'house', kind: 'house', label: 'generated', position: [24, 0, 8] });                  // walls x 20..28, z 5..11, 3 m high
  add('build', { id: 'arch', kind: 'arch', label: 'generated', position: [24, 0, 20] });                   // posts at x 21.5..22.5 and 26.5..27.5, z 19.5..20.5
  add('build', { id: 'stairs', kind: 'stairs', label: 'generated', position: [24, 0, 26] });                // 8 steps of 0.2 m, z 25.85..28.25, 1.5 m wide
  add('build', { id: 'bridge', kind: 'bridge', label: 'generated', position: [24, 0, 34], params: { length: 10 } });   // deck 2 m up, piers at the two ends
  add('ground', { id: 'pond', kind: 'pond', label: 'generated', position: [3, 0, 34], params: { radius: 2 } });
  return { world: w, terrain: t, manifest: levelManifest(w).manifest };
}

// ---- an independent check of a recorded walk, written without src/levelwalk.mjs: it reads only the manifest ----
const rotInv = (x, z, deg) => { const a = (-deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; };
function overlapsAnyBox(manifest, p) {
  const { height, radius } = manifest.walkable[0].agent;
  return manifest.colliders.filter((c) => c.shape === 'box').filter((c) => {
    const [lx, lz] = rotInv(p.x - c.center[0], p.z - c.center[2], c.rotationY);
    const d = Math.hypot(Math.max(Math.abs(lx) - c.size[0] / 2, 0), Math.max(Math.abs(lz) - c.size[2] / 2, 0));
    const top = c.center[1] + c.size[1] / 2, bot = c.center[1] - c.size[1] / 2;
    return d < radius - 1e-6 && p.y < top - 1e-6 && p.y + height > bot + 1e-6;
  }).map((c) => c.id);
}
const insideOutline = (poly, x, z) => { let c = false; for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) { const [xi, zi] = poly[i], [xk, zk] = poly[k]; if ((zi > z) !== (zk > z) && x < ((xk - xi) * (z - zi)) / (zk - zi) + xi) c = !c; } return c; };
function checkTrace(manifest, trace, { onBoxOk = false } = {}) {
  const w = manifest.walkable[0];
  for (const p of trace) {
    assert.deepEqual(overlapsAnyBox(manifest, p), [], `body enters a collider at ${p.x.toFixed(2)},${p.z.toFixed(2)} y=${p.y.toFixed(2)}`);
    assert.ok(insideOutline(w.polygon, p.x, p.z), 'inside the outline');
    // On the ground, the cell under the walker must be walkable in the manifest. On top of a box (stairs) the box is the floor.
    if (!(onBoxOk && p.y > groundHeight_(manifest, p) + 0.01)) assert.ok(cellWalkable(w.slope, p.x, p.z), `walker leaves the walkable cells at ${p.x.toFixed(2)},${p.z.toFixed(2)}`);
  }
}
let T; const groundHeight_ = (m, p) => groundHeight(T, p.x - m.walkable[0].slope.origin[0], p.z - m.walkable[0].slope.origin[1]) + m.walkable[0].y;
const maxStep = (trace) => Math.max(...trace.slice(1).map((p, i) => Math.abs(p.y - trace[i].y)));

test('the manifest carries the walker numbers, the slope mask and several boxes per kind', () => {
  const { manifest: m } = level(); const w = m.walkable[0];
  assert.deepEqual(w.agent, { height: 1.8, radius: 0.3, stepUp: 0.5, maxSlopeDegrees: 45 });
  assert.equal(w.slope.maxDegrees, 45); assert.deepEqual(w.slope.cells, [40, 40]); assert.equal(w.slope.rows.length, 40); assert.ok(w.slope.rows.every((r) => /^[0-3]{40}$/.test(r)));
  assert.equal(m.version, 1, 'additive: version 1 readers still work');
  for (const k of ['format', 'version', 'name', 'units', 'up', 'spawns', 'cameras', 'colliders', 'walkable', 'events', 'credits', 'counts', 'truncated']) assert.ok(k in m, k);
  for (const k of ['id', 'source', 'y', 'polygon', 'holes', 'flat']) assert.ok(k in w, `walkable.${k} is still there`);
  const per = {}; for (const c of m.colliders) per[c.source] = (per[c.source] || 0) + 1;
  assert.deepEqual(per, { 'ground/terrain': 1, 'build/house': 3, 'build/arch': 3, 'build/stairs': 8, 'build/bridge': 5 });
  assert.deepEqual(w.holes.length, 1 + 1 + 2 + 2, 'pond, house walls (roof is overhead), two arch posts, two bridge piers; stairs are climbed, the deck is overhead');
});

test('slope mask: flat ground, the 19.8 degree ramp and the 59.5 degree ridge are told apart; the maximum is stated and applied exactly', () => {
  const { terrain: t, manifest: m } = level(), s = m.walkable[0].slope;
  assert.ok(Math.abs(triangleSlope(t, 6, 3, 0) - 19.8) < 0.1); assert.ok(Math.abs(triangleSlope(t, 31, 3, 0) - 59.53) < 0.1); assert.equal(triangleSlope(t, 22, 3, 0), 0);
  assert.equal(cellWalkable(s, 2.5, 20.5), true, 'flat'); assert.equal(cellWalkable(s, 7.5, 20.5), true, 'gentle ramp');
  assert.equal(cellWalkable(s, 30.5, 20.5), false, 'steep ridge'); assert.equal(cellWalkable(s, 31.5, 20.5), false); assert.equal(cellWalkable(s, 32.5, 20.5), false);
  assert.equal(cellWalkable(s, 34.5, 20.5), true, 'the plateau on top is flat again'); assert.equal(cellWalkable(s, -1, 5), false, 'outside the grid');
  // The limit is exact: a 1:1 ramp is exactly 45 degrees and is walkable, one hair steeper is not.
  const e = createTerrain({ size: 3, cell: 1 }); [0, 1, 2].forEach((j) => { e.heights[j * 3] = 0; e.heights[j * 3 + 1] = 1; e.heights[j * 3 + 2] = 2; });
  assert.deepEqual(slopeData(e, [0, 0]).rows, ['33', '33'], '45.0 degrees is walkable');
  assert.deepEqual(slopeData(e, [0, 0], [], 44.9).rows, ['00', '00'], 'the same ground with a 44.9 degree limit is not');
  assert.equal(slopeData({ kind: 'heightgrid', size: 2 }, [0, 0]), null, 'a damaged grid gives nothing');
  for (const bad of [0, -5, 90, NaN, 'x']) assert.equal(slopeData(e, [0, 0], [], bad).maxDegrees, 45, `an unusable limit (${bad}) falls back to the stated 45`);
});

test('holes are cut out of the walkable triangles: footprints and the pond are not walkable, nothing else far from them is lost', () => {
  const { terrain: t, manifest: m } = level(), s = m.walkable[0].slope;
  assert.equal(cellWalkable(s, 24, 8), false, 'inside the house walls'); assert.equal(cellWalkable(s, 3, 34), false, 'inside the pond');
  assert.equal(cellWalkable(s, 24, 20), true, 'the arch doorway stays walkable'); assert.equal(cellWalkable(s, 22, 20), false, 'under an arch post');
  assert.equal(cellWalkable(s, 24, 27), true, 'the stairs are not cut out'); assert.equal(cellWalkable(s, 24, 34), true, 'under the bridge deck');
  assert.equal(cellWalkable(s, 19.5, 34), false, 'a bridge pier'); assert.equal(cellWalkable(s, 24, 14), true);
  const none = slopeData(t, [0, 0]), withHoles = m.walkable[0].slope;
  assert.equal(none.triangles.cutByHoles, 0); assert.ok(withHoles.triangles.cutByHoles > 0);
  assert.equal(withHoles.triangles.walkable + withHoles.triangles.steep + withHoles.triangles.cutByHoles, withHoles.triangles.total, 'every triangle is walkable, steep or cut');
  assert.ok(polysOverlap([[0, 0], [2, 0], [2, 2]], [[1, 0.5], [3, 0.5], [3, 3]]) && !polysOverlap([[0, 0], [1, 0], [1, 1]], [[5, 5], [6, 5], [6, 6]]));
  // The walkable triangles come out as world triangles on the ground: all of them within the slope limit, none inside a footprint.
  const tris = walkableTriangles(t, s, m.walkable[0].y); assert.equal(tris.length, s.triangles.walkable);
  for (const tr of tris) { const n = (a, b) => [b[0] - a[0], b[1] - a[1], b[2] - a[2]], u = n(tr[0], tr[1]), v = n(tr[0], tr[2]), c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    assert.ok(c[1] > 0, 'counter-clockwise seen from above (normal up)'); assert.ok(Math.atan(Math.hypot(c[0], c[2]) / c[1]) * 180 / Math.PI <= 45 + 1e-6, 'within the limit'); }
});

test('a character walks the level across the slope, through the arch, up and down the stairs and under the bridge, without entering a collider or leaving the walkable cells', () => {
  const { terrain, manifest } = level(); T = terrain;
  const walker = createWalker(manifest, terrain);
  const route = [[2, 15], [12, 15], [19, 15], [24, 15], [24, 17], [24, 23], [24, 24], [24, 28.1], [24, 24], [27, 24], [27, 38], [29.5, 38]];
  const r = walkRoute(walker, route);
  assert.equal(r.blocked, null, JSON.stringify(r.blocked)); assert.equal(r.reached, true);
  assert.ok(r.trace.length > 400, `a long walk (${r.trace.length} steps)`);
  checkTrace(manifest, r.trace, { onBoxOk: true });
  const ys = r.trace.map((p) => p.y);
  assert.ok(Math.abs(Math.max(...ys) - 1.8) < 1e-9, `walker rose with the ground (plateau 1.8 m), max ${Math.max(...ys)}`);
  assert.ok(r.trace.some((p) => p.x > 9 && p.x < 14 && Math.abs(p.y - 1.8) < 1e-6), 'walked over the plateau at 1.8 m');
  const onStairs = r.trace.filter((p) => p.z > 25.8 && p.z < 28.3 && Math.abs(p.x - 24) < 0.7);
  assert.ok(Math.max(...onStairs.map((p) => p.y)) > 1.4, 'climbed the stairs'); assert.ok(maxStep(r.trace) <= 0.5 + 1e-9, 'no single move changes the feet height by more than 0.5 m');
  assert.ok(r.trace.some((p) => p.z > 33 && p.z < 35 && p.y === 0 && Math.abs(p.x - 27) < 0.1), 'walked under the bridge deck (2 m up, head 1.8 m)');
  assert.deepEqual(manifest.walkable[0].agent, walker.agent);
});

test('the one-box version of the same level refuses the same walk at the arch (the doorway was solid)', () => {
  const { terrain, manifest } = level();
  const old = { ...manifest, colliders: manifest.colliders.filter((c) => c.source !== 'build/arch') };
  const ps = localBoxes('arch', {}), mn = [0, 1, 2].map((k) => Math.min(...ps.map((b) => b.min[k]))), mx = [0, 1, 2].map((k) => Math.max(...ps.map((b) => b.max[k])));
  old.colliders.push({ id: 'col-build/arch', source: 'build/arch', shape: 'box', center: [24 + (mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, 20], size: [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]], rotationY: 0 });
  const r = walkRoute(createWalker(old, terrain), [[24, 17], [24, 23]]);
  assert.equal(r.reached, false); assert.equal(r.blocked.reason, 'wall'); assert.equal(r.blocked.box, 'col-build/arch');
  const now = walkRoute(createWalker(manifest, terrain), [[24, 17], [24, 23]]); assert.equal(now.reached, true, 'with the arch as posts and a lintel the doorway is open');
});

test('refused at a wall: stops about one radius from the house wall, the body never enters it', () => {
  const { terrain, manifest } = level(); T = terrain;
  const r = walkRoute(createWalker(manifest, terrain), [[24, 1], [24, 9]]);
  assert.equal(r.reached, false); assert.equal(r.blocked.reason, 'wall'); assert.equal(r.blocked.box, 'col-build/house#0');
  const last = r.trace.at(-1); assert.ok(last.z <= 5 - 0.3 + 1e-6 && last.z > 5 - 0.3 - 0.11, `stopped at z=${last.z} (the wall face is z=5, the radius 0.3)`);
  checkTrace(manifest, r.trace);
  // Beside the wall the walkable data is cut one cell wider than the box (a triangle that a footprint touches is cut), so the walker is refused as 'hole'
  // up to one cell (1 m here) before an arch post; where a footprint lines up with the cells (bridge pier, house wall) the box itself refuses it.
  for (const [a, b, reason, box] of [[[19.5, 30], [19.5, 38], 'wall', 'col-build/bridge#3'], [[10, 8], [20, 8], 'wall', 'col-build/house#0'], [[21.5, 17], [21.5, 23], 'hole', undefined]]) {
    const q = walkRoute(createWalker(manifest, terrain), [a, b]); assert.equal(q.blocked?.reason, reason, JSON.stringify(q.blocked)); assert.equal(q.blocked.box, box);
    checkTrace(manifest, q.trace);
  }
  const post = walkRoute(createWalker(manifest, terrain), [[21.5, 17], [21.5, 23]]).trace.at(-1); assert.ok(post.z >= 18.5 && post.z <= 19.5 - 0.3, `stopped at z=${post.z} before the post face at z=19.5`);
});

test('refused at a steep slope: the 19.8 degree ramp is walked, the 59.5 degree ridge is refused at its foot', () => {
  const { terrain, manifest } = level(); T = terrain;
  const ok = walkRoute(createWalker(manifest, terrain), [[1, 15], [19, 15]]); assert.equal(ok.reached, true);
  const r = walkRoute(createWalker(manifest, terrain), [[26, 15], [37, 15]]);
  assert.equal(r.reached, false); assert.equal(r.blocked.reason, 'steep');
  const last = r.trace.at(-1); assert.ok(last.x >= 29.85 && last.x <= 30 + 1e-9, `stopped at the foot of the ridge, x=${last.x}`);
  checkTrace(manifest, r.trace);
  // The same ground with a 70 degree limit is walkable, so the refusal comes from the stated limit and nothing else.
  const lax = JSON.parse(JSON.stringify(manifest)); lax.walkable[0].slope = slopeData(terrain, lax.walkable[0].slope.origin, lax.walkable[0].holes, 70); lax.walkable[0].agent.maxSlopeDegrees = 70;
  assert.equal(walkRoute(createWalker(lax, terrain), [[26, 15], [37, 15]]).reached, true);
});

test('refused at a hole (the pond), a drop off the stairs top, and outside the level', () => {
  const { terrain, manifest } = level(); T = terrain;
  const pond = walkRoute(createWalker(manifest, terrain), [[3, 28], [3, 34]]); assert.equal(pond.blocked?.reason, 'hole');
  checkTrace(manifest, pond.trace);
  const drop = walkRoute(createWalker(manifest, terrain), [[24, 24], [24, 27.9], [27, 27.9]]);
  assert.equal(drop.reached, false); assert.equal(drop.blocked.reason, 'step', 'a 1.6 m drop from the top step is not walkable');
  assert.ok(Math.max(...drop.trace.map((p) => p.y)) > 1.4);
  const out = walkRoute(createWalker(manifest, terrain), [[2, 2], [-5, 2]]); assert.equal(out.blocked.reason, 'outside');
  for (const bad of [null, [], [[1, 1]], [[1, 1], ['a', 2]]]) assert.equal(walkRoute(createWalker(manifest, terrain), bad).blocked.reason, 'bad_route');
  assert.equal(walkRoute(createWalker(manifest, terrain), [[24, 8], [24, 20]]).blocked.reason, 'start_inside');
  assert.throws(() => createWalker({ walkable: [] }), /agent/);
});

test('flat ground without a height grid: the walker still stops at walls and holes', () => {
  const w = createWorld('Flat'); w.layers.build.items.push({ id: 'h', kind: 'house', label: 'generated', position: [0, 0, 0] }, { id: 'a', kind: 'arch', label: 'generated', position: [20, 0, 0] });
  const m = levelManifest(w).manifest; assert.equal(m.walkable[0].slope, undefined);
  const wk = createWalker(m, null);
  assert.equal(walkRoute(wk, [[0, -8], [0, 0]]).blocked.reason, 'wall');
  assert.equal(walkRoute(wk, [[20, -5], [20, 5]]).reached, true, 'through the arch doorway');
  assert.equal(walkRoute(wk, [[17.5, -5], [17.5, 5]]).blocked.reason, 'wall');
});
