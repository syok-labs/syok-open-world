import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readCentres, buildProxy, checkProxyTerrain, proxyIsCurrent, proxyHeightAt, MAX_PROXY_SIZE, MAX_READ, MIN_USED, MODES } from '../src/splatproxy.mjs';
import { setCapturedOp, makeSplatItem, findSplatItem } from '../src/splatlayer.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { createTerrain } from '../src/terrain.mjs';
import { levelManifest, levelFile } from '../src/levelexport.mjs';
import { worldToFragment, fragmentToWorld } from '../src/share.mjs';
import { ply, splat, plyFromPoints, planePoints } from './helpers/synthetic-splat.mjs';
import { measure, table, surface, levelledItem, SHAPES, CELLS, SIDE } from './helpers/proxy-measure.mjs';

const lev = (extra = {}) => ({ ...levelledItem(), ...extra });
const gz = (u8) => u8;

test('readCentres: a .ply and a .splat give the same points as were written; hostile and unsupported files are refused', () => {
  const pts = planePoints(900, 6), p = readCentres({ fileName: 'a.ply', bytes: ply(900, 6), format: 'ply' });
  assert.ok(p.ok, p.message); assert.equal(p.read, 900); assert.equal(p.sampleEvery, 1);
  pts.forEach((q, i) => { assert.ok(Math.abs(p.centres[i * 3] - q.x) < 1e-5 && Math.abs(p.centres[i * 3 + 2] - q.z) < 1e-5); });
  const s = readCentres({ fileName: 'a.splat', bytes: splat(900, 6), format: 'splat' });
  assert.ok(s.ok); assert.equal(s.read, 900); assert.deepEqual(Array.from(s.centres.subarray(0, 30)), Array.from(p.centres.subarray(0, 30)));
  assert.match(readCentres({ fileName: 'a.spz', bytes: Uint8Array.of(1, 2, 3), format: 'spz' }).message, /\.spz files are not read/);
  assert.match(readCentres({ fileName: 'a.ply', bytes: new Uint8Array(0), format: 'ply' }).message, /empty/);
  assert.match(readCentres({ fileName: 'a.ply', bytes: new TextEncoder().encode('hello'), format: 'ply' }).message, /not a \.ply/);
  assert.match(readCentres({ fileName: 'a.splat', bytes: new Uint8Array(32 * 500 + 3), format: 'splat' }).message, /multiple of 32/);
  assert.match(readCentres({ fileName: 'a.xyz', bytes: new Uint8Array(32 * 500), format: 'xyz' }).message, /Only \.ply and \.splat/);
  assert.match(readCentres({ fileName: 'a.ply', bytes: ply(900, 6).subarray(0, 3000), format: 'ply' }).message, /cut off|shorter/);
  assert.match(readCentres({ fileName: 'a.ply', bytes: null, format: 'ply' }).message, /empty/);
});
test('readCentres ignores faint blobs, non-finite positions, and thins a big file to the stated cap', () => {
  const pts = planePoints(900, 6).map((p) => ({ ...p }));
  // alpha 0: logit -20 in a .ply; make the file with every 3rd blob invisible by rewriting the opacity column
  const bytes = ply(900, 6), head = new TextDecoder().decode(bytes.subarray(0, 400)), start = head.indexOf('end_header\n') + 11, dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < 900; i += 3) dv.setFloat32(start + i * 56 + 6 * 4, -20, true);
  const r = readCentres({ fileName: 'a.ply', bytes, format: 'ply' }); assert.ok(r.ok); assert.equal(r.dropped, 300); assert.equal(r.read, 600);
  const nan = ply(900, 6), dv2 = new DataView(nan.buffer); dv2.setFloat32(start, NaN, true);
  assert.equal(readCentres({ fileName: 'a.ply', bytes: nan, format: 'ply' }).dropped, 1);
  const none = ply(900, 6), dv3 = new DataView(none.buffer); for (let i = 0; i < 900; i++) dv3.setFloat32(start + i * 56 + 24, -20, true);
  assert.match(readCentres({ fileName: 'a.ply', bytes: none, format: 'ply' }).message, /usable points/);
  const big = readCentres({ fileName: 'big.splat', bytes: splat(MAX_READ * 3 + 100, 40), format: 'splat' });
  assert.ok(big.ok); assert.ok(big.sampleEvery >= 3 && big.read <= MAX_READ + 1, `${big.sampleEvery} ${big.read}`);
});
test('buildProxy: a flat floor gives a flat grid with the stated size, a valid heightgrid item, and the level export writes it as the ground heightfield', () => {
  const r = buildProxy({ centres: surface(() => 0), item: lev(), cell: 1, bounds: [-10, -10, 10, 10], fileName: 'x.ply' }); assert.ok(r.ok, r.message);
  assert.equal(r.terrain.size, 21); assert.equal(r.terrain.cell, 1); assert.equal(r.terrain.label, 'captured'); assert.deepEqual(r.terrain.position, [-10, 0, -10]);
  assert.ok(r.terrain.heights.every((h) => h === 0)); assert.equal(checkProxyTerrain(r.terrain), null);
  assert.equal(r.stats.cellsUnknown, 0); assert.equal(r.stats.outside, 0);
  const w = createWorld('proxy'); w.layers.ground.items.push(lev()); w.layers.ground.items.push(r.terrain);
  assert.deepEqual(validateWorld(w), []);
  const m = levelManifest(w); assert.ok(m.ok);
  const c = m.manifest.colliders.find((x) => x.shape === 'heightfield');
  assert.ok(c && c.label === 'captured' && c.approximate === true && c.size[0] === 21 && c.cell === 1 && c.minHeight === 0 && c.maxHeight === 0, JSON.stringify(c));
  assert.ok(m.warnings.some((x) => /coarse proxy made from the centre points of a captured splat/.test(x)));
  assert.ok(m.warnings.some((x) => /splat file itself is not in this level file/.test(x)));
  assert.ok(!m.warnings.some((x) => /no collision proxy/.test(x)));
  assert.equal(m.manifest.walkable[0].source, 'ground/terrain'); assert.equal(m.manifest.walkable[0].polygon.length, 4);
  assert.ok(levelFile(w).ok);
});
test('a captured place with no proxy says so in the level export; an ordinary terrain gets no captured wording', () => {
  const w = createWorld('x'); w.layers.ground.items.push(lev());
  assert.ok(levelManifest(w).warnings.some((x) => /no collision proxy, so nothing in the level can stand on it/.test(x)));
  const w2 = createWorld('x'); w2.layers.ground.items.push(createTerrain({ size: 5 }));
  const m = levelManifest(w2); assert.ok(m.manifest.colliders[0].label === undefined && !m.warnings.some((x) => /captured/.test(x)));
});
test('caps and refusals: too big a place for the cell, not levelled, bad cell or mode, absurd heights, too few points, bad bounds', () => {
  const c = surface(() => 0);
  const big = buildProxy({ centres: c, item: lev(), cell: 0.1, bounds: [-10, -10, 10, 10] }); assert.ok(!big.ok); assert.match(big.message, /needs 201 points per side.*the most allowed is 129.*cell of 0\.25 m or larger/);
  const edge = buildProxy({ centres: c, item: lev(), cell: SIDE / (MAX_PROXY_SIZE - 1) + 1e-9, bounds: [-10, -10, 10, 10] }); assert.ok(edge.ok && edge.terrain.size <= MAX_PROXY_SIZE);
  assert.match(buildProxy({ centres: c, item: { ...lev(), levelled: false }, cell: 1 }).message, /Level the ground first/);
  for (const cell of [0, -1, NaN, 'a', 101]) assert.match(buildProxy({ centres: c, item: lev(), cell }).message, /cell size/);
  assert.match(buildProxy({ centres: c, item: lev(), cell: 1, mode: 'sky' }).message, /Mode must be/);
  assert.match(buildProxy({ centres: surface(() => 150), item: lev(), cell: 2 }).message, /outside -100 to 100 m/);
  assert.match(buildProxy({ centres: new Float32Array(30), item: lev(), cell: 1 }).message, /not enough readable points/);
  assert.match(buildProxy({ centres: c, item: lev(), cell: 1, bounds: [1, 1, 0, 0] }).message, /bounds must be/);
  assert.match(buildProxy({ centres: Float32Array.from({ length: MIN_USED * 3 }, () => 5), item: lev(), cell: 1 }).message, /one line or one spot/);
  assert.match(buildProxy({ centres: c, item: null, cell: 1 }).message, /no captured place/);
  assert.match(buildProxy({ centres: c, item: lev(), cell: 1, bounds: [100, 100, 101, 101] }).message, /fall inside/);
  assert.ok(MAX_PROXY_SIZE === 129 && MAX_READ === 200000);
});
test('empty cells are filled from neighbours or counted as unknown, never silently', () => {
  // two separate patches 28 m apart with a 1 m cell (the fill reaches 4 cells): the middle is empty
  const pts = []; for (const x0 of [-16, 14]) for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) pts.push([x0 + i * 0.1, 0, -1 + j * 0.1]);
  const r = buildProxy({ centres: Float32Array.from(pts.flat()), item: lev(), cell: 1, bounds: [-16, -2, 16, 2] }); assert.ok(r.ok, r.message);
  assert.ok(r.stats.cellsFilled > 0 && r.stats.cells > r.stats.cellsFilled);
  assert.equal(r.stats.cellsFilled + r.stats.cellsEmptyFilled + r.stats.cellsUnknown, r.stats.cells);
  assert.equal(r.terrain.proxy.emptyCells, r.stats.cells - r.stats.cellsFilled); assert.equal(r.terrain.proxy.unknownCells, r.stats.cellsUnknown);
  assert.ok(r.stats.cellsUnknown > 0, 'a hole wider than the fill reach is reported as unknown');
});
test('top surface versus lowest surface: a room with a ceiling 2.5 m above the floor', () => {
  const c = surface(() => 0, 'ceiling');
  const top = buildProxy({ centres: c, item: lev(), cell: 2, mode: 'top', bounds: [-10, -10, 10, 10] }), floor = buildProxy({ centres: c, item: lev(), cell: 2, mode: 'floor', bounds: [-10, -10, 10, 10] });
  assert.ok(top.ok && floor.ok); assert.ok(top.terrain.heights.every((h) => h === 2.5), 'top: the ceiling'); assert.ok(floor.terrain.heights.every((h) => h === 0), 'floor: the floor');
  assert.ok(MODES.top.percentile > MODES.floor.percentile);
});
test('height-above-ground follows the item: levelled, rotated and scaled files give the proxy in world metres', () => {
  // a file drawn at scale 2 whose ground is at file height 1.5 (so the item's ground point is [0,1.5,0] and its position y is -3)
  const item = lev({ scale: 2, groundPoint: [0, 1.5, 0], position: [0, -3, 0] });
  const c = surface((x, z) => 1.5 + (x > 100 ? 1 : 0));
  const r = buildProxy({ centres: c, item, cell: 2, bounds: [-20, -20, 20, 20] }); assert.ok(r.ok, r.message);
  assert.ok(r.terrain.heights.every((h) => Math.abs(h) < 0.011), 'the ground (file height 1.5, scale 2, position -3) comes out at world height 0');
  assert.equal(r.terrain.proxy.scale, 2); assert.equal(r.terrain.proxy.positionY, -3);
  assert.equal(proxyIsCurrent(r.terrain, item), true); assert.equal(proxyIsCurrent(r.terrain, { ...item, scale: 3 }), false); assert.equal(proxyIsCurrent(r.terrain, { ...item, rotation: [1, 0, 0] }), false);
});
test('the world check refuses a damaged or mislabelled proxy', () => {
  const r = buildProxy({ centres: surface(() => 0), item: lev(), cell: 2, bounds: [-10, -10, 10, 10] }), t = r.terrain;
  for (const [bad, re] of [[{ ...t, label: 'map_data' }, /label "captured"/], [{ ...t, id: 'other' }, /id "terrain"/], [{ ...t, proxy: undefined }, /proxy note/], [{ ...t, heights: t.heights.slice(1) }, /bad heights/], [{ ...t, position: [0, 0] }, /position/], [{ ...t, size: 200 }, /bad heights|at most 129/], [null, /object/]]) assert.match(String(checkProxyTerrain(bad)), re);
});
test('set_captured with a proxy: one undo step; a new splat file or removal takes the proxy away; another height grid is never overwritten', () => {
  const item = lev(), r = buildProxy({ centres: surface(() => 0), item, cell: 2, bounds: [-10, -10, 10, 10] });
  const store = createStore(createWorld('t'));
  store.apply([setCapturedOp(item)], { internal: true });
  store.apply([setCapturedOp(item, r.terrain)], { internal: true });
  const g = () => store.getWorld().layers.ground.items;
  assert.equal(g().filter((x) => x.id === 'terrain').length, 1); assert.equal(store.historySize().undo, 2);
  store.apply([setCapturedOp({ ...item, hidden: true })], { internal: true }); assert.equal(g().filter((x) => x.id === 'terrain').length, 1, 'left alone when the op has no terrain');
  store.apply([setCapturedOp(item, null)], { internal: true }); assert.equal(g().filter((x) => x.id === 'terrain').length, 0);
  store.undo(); assert.equal(g().filter((x) => x.id === 'terrain').length, 1, 'undo brings the proxy back in one step');
  store.apply([setCapturedOp(null)], { internal: true }); assert.equal(g().length, 0, 'removing the captured place removes its proxy too');
  store.undo(); assert.equal(g().length, 2);
  // another terrain that is not a captured proxy
  const w = applyOperations(createWorld('t'), [{ op: 'terrain_create', size: 5, cell: 1 }]);
  assert.throws(() => applyOperations(w, [setCapturedOp(item, r.terrain)], { internal: true }), /already has its own ground height grid/);
  const w2 = applyOperations(w, [setCapturedOp(item)], { internal: true }); assert.equal(w2.layers.ground.items.filter((x) => x.id === 'terrain').length, 1, 'an ordinary terrain survives a captured place being added');
  assert.equal(applyOperations(w2, [setCapturedOp(null)], { internal: true }).layers.ground.items.filter((x) => x.id === 'terrain').length, 1, 'and survives its removal');
  assert.throws(() => applyOperations(createWorld('t'), [{ op: 'set_captured', item: null, terrain: r.terrain }], { internal: true }), /needs a captured place/);
  assert.throws(() => applyOperations(createWorld('t'), [{ op: 'set_captured', item, terrain: { ...r.terrain, label: 'hand_made' } }], { internal: true }), /label "captured"/);
  assert.throws(() => applyOperations(createWorld('t'), [{ op: 'set_captured', item: { ...item, position: [0, 5, 0] } }], { internal: true }), /does not match the levelling/);
});
test('the proxy world survives a share link and is labelled honestly there (grid in, splat file not)', () => {
  const item = lev(), r = buildProxy({ centres: surface(() => 0), item, cell: 4, bounds: [-10, -10, 10, 10] });
  const w = createWorld('shared'); w.layers.ground.items.push(item, r.terrain);
  const back = fragmentToWorld(worldToFragment(w), { remix: false });
  assert.equal(findSplatItem(back).levelled, true); assert.equal(back.layers.ground.items.find((x) => x.id === 'terrain').label, 'captured');
  assert.match(back.shareNotice, /NOT the splat file/);
});

// ---- measured error on synthetic shapes: the table in the docs is exactly what this prints ----
test('measured error on synthetic shapes: bounds the method must meet, and the docs table is the measured one', () => {
  for (const c of CELLS) { const m = measure('flat', c); assert.ok(m.ok && m.max < 0.001, `flat ${c}`); }
  for (const c of [0.25, 0.5, 1]) assert.ok(measure('ramp', c).max < 0.02, `ramp ${c}: under 2 cm`);
  assert.ok(measure('ramp', 2).max < 0.1 && measure('ramp', 4).max < 0.4);
  assert.ok(measure('hill', 0.5).max < 0.03 && measure('hill', 1).max < 0.08 && measure('hill', 2).max < 0.2 && measure('hill', 4).max < 0.7);
  // a sharp step: away from the edge (more than TWO cells; the cell next to it still leaks a little of the other level) the heights are right; the edge cells carry the error, which is at most the step height
  for (const c of CELLS) {
    const r = buildProxy({ centres: surface(SHAPES.step.f), item: levelledItem(), cell: c, bounds: [-SIDE / 2, -SIDE / 2, SIDE / 2, SIDE / 2] });
    let far = 0, near = 0;
    for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) { const x = -8 + (16 * i) / 40 + 0.0137, z = -8 + (16 * j) / 40 + 0.0091, e = Math.abs(proxyHeightAt(r.terrain, x, z) - SHAPES.step.f(x)); if (Math.abs(x) > 2 * c) far = Math.max(far, e); else near = Math.max(near, e); }
    assert.ok(far < 0.001, `step ${c}: ${far} m more than two cells from the edge`); assert.ok(near <= 1.0001, `step ${c}: the edge error never exceeds the 1 m step (${near})`);
  }
  const doc = readFileSync(new URL('../docs/phase6-captured-places.md', import.meta.url), 'utf8');
  assert.ok(doc.includes(table()), 'docs/phase6-captured-places.md must hold exactly this measured table (run node -e "import(\'./test/helpers/proxy-measure.mjs\').then(m=>console.log(m.table()))")');
});
test('the modules have no DOM, no network, no three.js', () => {
  const src = readFileSync(new URL('../src/splatproxy.mjs', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|document|window|localStorage|import\s*\()|from\s+'three/.test(src));
  assert.deepEqual([...src.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]).sort(), ['./splatlayer.mjs', './splatlevel.mjs', './terrain.mjs']);
});
