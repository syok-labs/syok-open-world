// "Draw the area on a small map": the geometry (src/polygon.mjs), the preview numbers (src/drawarea.mjs) and buildMap with and without a shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { shapeProblem, sizeProblem, pointInShape, cutLineToShape, shapeArea, boxForShape, latLonShapeProblem, MAX_CORNERS } from '../src/polygon.mjs';
import { mapView, mapShapes, previewShape, previewText, saveLoadTime, readLoadTime, planMapTiles, LOAD_TIME_KEY } from '../src/drawarea.mjs';
import { buildMap, areaBox } from '../src/mapbuild.mjs';
import { bboxSizeMetres } from '../src/geo.mjs';
import { encodeTile, rect } from './helpers/mvt-encode.mjs';
import { tileToLatLon, latLonToTile } from '../src/elevation.mjs';

const F = (n) => new Uint8Array(readFileSync(new URL(`./fixtures/map/${n}`, import.meta.url)));
const square = [[0, 0], [200, 0], [200, 200], [0, 200]];
const L = [[0, 0], [300, 0], [300, 100], [100, 100], [100, 300], [0, 300]];     // concave

test('a shape is refused when its edges cross or touch, or its corners are wrong', () => {
  assert.equal(shapeProblem(square), '');
  assert.equal(shapeProblem(L), '');
  assert.equal(shapeProblem([[0, 0], [200, 200], [200, 0], [0, 200]]), 'Two edges of the shape cross or touch.');
  assert.match(shapeProblem([[0, 0], [300, 0], [300, 100], [150, 0], [0, 100]]), /cross or touch/);      // a corner on an edge
  assert.match(shapeProblem([[0, 0], [100, 0]]), /at least 3/);
  assert.match(shapeProblem([[0, 0], [0, 0.2], [100, 100]]), /same spot/);
  assert.match(shapeProblem([[0, 0], [100, 0], [200, 0]]), /room|cross|fold/);
  assert.match(shapeProblem(Array.from({ length: MAX_CORNERS + 1 }, (_, i) => [i * 10, i * i])), /at most 60/);
  assert.match(shapeProblem([[0, 0], [NaN, 0], [1, 1]]), /not numbers/);
});

test('size limits: 100 to 1000 m each way', () => {
  const box = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
  assert.equal(sizeProblem(box(100, 100)), '');
  assert.equal(sizeProblem(box(1000, 1000)), '');
  assert.match(sizeProblem(box(99, 500)), /at least 100 m/);
  assert.match(sizeProblem(box(500, 40)), /at least 100 m/);
  assert.match(sizeProblem(box(1001, 500)), /at most 1000 m/);
  assert.match(sizeProblem(box(500, 1200)), /500 m by 1200 m/);
});

test('point in shape, and a line cut at the edge of a concave shape', () => {
  assert.equal(pointInShape(50, 200, L), true);
  assert.equal(pointInShape(200, 200, L), false);      // in the notch
  assert.equal(pointInShape(100, 100, L), true);       // on the edge counts
  assert.equal(shapeArea(L), 50000);
  assert.deepEqual(cutLineToShape([[-50, 50], [400, 50]], L), [[[0, 50], [300, 50]]]);
  // in through the lower arm, out into the notch, and back in through the other arm: two pieces
  const runs = cutLineToShape([[200, -50], [200, 50], [200, 200], [50, 200], [-50, 200]], L);
  assert.deepEqual(runs, [[[200, 0], [200, 50], [200, 100]], [[100, 200], [50, 200], [0, 200]]]);
  assert.deepEqual(cutLineToShape([[500, 500], [600, 600]], L), []);
});

test('the square box for a shape holds every corner and stays within the loader limits', () => {
  const view = mapView(3.139, 101.6869);
  const poly = [[-200, -50], [180, -50], [180, 90], [-200, 90]].map(([x, z]) => view.toLatLon(x, z));
  assert.equal(latLonShapeProblem(poly), '');
  const b = boxForShape(poly);
  assert.ok(Math.abs(b.width - 380) < 0.1 && Math.abs(b.height - 140) < 0.1, JSON.stringify(b));
  assert.ok(b.sideMetres >= 381 && b.sideMetres <= 383, String(b.sideMetres));
  const box = areaBox(b);
  for (const [lat, lon] of poly) assert.ok(lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east);
  assert.ok(bboxSizeMetres(box).width >= b.width);
  assert.match(latLonShapeProblem([[1, 2]]), /at least 3/);
  assert.match(latLonShapeProblem('x'), /3 to 60 corners/);
});

test('the preview numbers: size, area, the tiles a load asks for and the most they weigh', () => {
  const view = mapView(3.139, 101.6869);
  const poly = [[-200, -150], [200, -150], [200, 150], [-200, 150]].map(([x, z]) => view.toLatLon(x, z));
  const p = previewShape(poly, view);
  assert.equal(p.ok, true, p.why);
  assert.equal(Math.round(p.width), 400); assert.equal(Math.round(p.height), 300);
  assert.ok(Math.abs(p.areaSquareMetres - 120000) < 100);
  assert.ok(p.vectorTiles >= 1 && p.terrainTiles >= 1);
  assert.equal(p.downloads, 1 + p.vectorTiles + p.terrainTiles);
  assert.equal(p.maxBytes, 65536 + p.vectorTiles * 3145728 + p.terrainTiles * 524288);   // updated: a map tile may be 3 MiB now (was 1), so that the middle of Paris loads
  const text = previewText(p, null);
  assert.match(text, /Size: 400 m by 300 m\. Area: (119,9\d\d|120,0\d\d) square metres\./);
  assert.match(text, /Rough time: not measured yet in this browser\./);
  assert.match(previewText(p, { seconds: 4, downloads: 4 }), /about 4 s, as your last load here took \(4 downloads\)/);
  assert.match(previewShape([[-30, -30], [30, -30], [30, 30]].map(([x, z]) => view.toLatLon(x, z)), view).why, /at least 100 m/);
  assert.match(previewShape([[0, 0], [200, 200], [200, 0], [0, 200]].map(([x, z]) => view.toLatLon(x, z)), view).why, /cross or touch/);
});

test('the load time is kept only when it was measured, and junk is ignored', () => {
  const store = new Map(), s = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(readLoadTime(s), null);
  saveLoadTime(s, 3600, 4);
  assert.deepEqual(readLoadTime(s), { seconds: 4, downloads: 4 });
  for (const junk of ['{', 'null', '{"seconds":-1,"downloads":4}', '{"seconds":"3","downloads":4}']) { store.set(LOAD_TIME_KEY, junk); assert.equal(readLoadTime(s), null, junk); }
  assert.equal(readLoadTime(null), null);
});

test('the small map: the same tiles source, and roads, buildings and street names in metres', () => {
  const plan = planMapTiles(3.139, 101.6869, '20261220_080001_pt');
  assert.ok(plan.requests.length >= 1 && plan.requests.length <= 9);
  assert.ok(plan.requests.every((r) => r.hostKey === 'vector_ofm'));
  const view = mapView(3.139, 101.6869), t = latLonToTile(3.139, 101.6869, 14);
  const corner = tileToLatLon(t.x + 0.5, t.y + 0.5, 14), mid = mapView(corner.lat, corner.lon);
  const bytes = encodeTile({ layers: [
    { name: 'building', features: [{ type: 'polygon', props: {}, geometry: [rect(2000, 2000, 2100, 2100)] }] },
    { name: 'transportation', features: [{ type: 'line', props: { class: 'primary' }, geometry: [[[1900, 2048], [2200, 2048]]] }, { type: 'line', props: { class: 'rail' }, geometry: [[[0, 0], [1, 1]]] }] },
    { name: 'transportation_name', features: [{ type: 'line', props: { class: 'primary', name: 'Jalan Test' }, geometry: [[[1900, 2048], [2200, 2048]]] }] },
  ] });
  const m = mapShapes([{ ...t, bytes }], mid);
  assert.equal(m.buildings.length, 1); assert.equal(m.roads.length, 1); assert.equal(m.names[0].name, 'Jalan Test');
  assert.ok(Math.abs(m.roads[0].line[0][1]) < 1, 'the road runs through the middle');
  assert.ok(view.toMetres(view.lat, view.lon).every((v) => Math.abs(v) < 1e-9));
});

/* ---------- buildMap ---------- */
const heights = new Float32Array(512 * 512).map((_, i) => 30 + (i % 512) * 0.05);
const input = () => ({ lat: 3.139, lon: 101.6869, sideMetres: 500, vectorTiles: [8048, 8049].map((y) => ({ z: 14, x: 12819, y, bytes: F(`v14-12819-${y}.mvt`) })), terrainTiles: [{ z: 12, x: 3204, y: 2012, size: 512, heights }] });
const hash = (r) => createHash('sha256').update(JSON.stringify([r.op.buildings, r.op.roads, r.op.terrain])).digest('hex');

test('buildMap without a shape gives exactly what it gave before shapes existed, on the recorded tiles', () => {
  const plain = buildMap(input());
  // the hash of the same call run on origin/main at 993b461, before this argument existed
  assert.equal(hash(plain), '8f7ccf49524b52703ffe1cb011d50a1f2702899d85b905efea17b1260ba4a5f7');
  assert.equal(JSON.stringify(buildMap({ ...input(), polygon: null })), JSON.stringify(plain));
});

test('buildMap with a shape keeps only buildings whose middle is inside, cuts roads at the edge and keeps the whole ground', () => {
  const view = mapView(3.139, 101.6869), pts = [[-160, -160], [120, -140], [0, 0], [130, 150], [-150, 130]];
  const plain = buildMap(input()), cut = buildMap({ ...input(), polygon: pts.map(([x, z]) => view.toLatLon(x, z)) });
  assert.ok(cut.op.buildings.length > 0 && cut.op.buildings.length < plain.op.buildings.length, String(cut.op.buildings.length));
  const inside = (x, z, slack) => pointInShape(x, z, pts) || [[slack, 0], [-slack, 0], [0, slack], [0, -slack]].some(([a, b]) => pointInShape(x + a, z + b, pts));
  const centre = (b) => [b.position[0], b.position[2]];
  assert.ok(cut.op.buildings.every((b) => inside(...centre(b), 0.1)));
  const kept = new Set(cut.op.buildings.map((b) => String(centre(b))));
  assert.ok(plain.op.buildings.filter((b) => inside(...centre(b), 0)).every((b) => kept.has(String(centre(b)))), 'nothing inside was dropped');
  assert.ok(cut.op.roads.length > 0);
  for (const r of cut.op.roads) for (const [x, , z] of r.path) assert.ok(inside(r.position[0] + x, r.position[2] + z, 0.1), `road point ${r.position[0] + x}, ${r.position[2] + z} is outside`);
  assert.deepEqual(cut.op.terrain, plain.op.terrain, 'the ground stays the same square');
  assert.ok(cut.report.skipped['outside the drawn shape'] > 0);
  assert.throws(() => buildMap({ ...input(), polygon: [[3.139, 101.686], [3.140, 101.687], [3.140, 101.686], [3.139, 101.687]] }), /cross or touch/);
});
