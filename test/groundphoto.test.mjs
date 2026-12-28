// The Dutch aerial photo on the ground: which places get it, the tile numbers, the limits, the saved setting and its one Undo step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/groundphoto.mjs';
import { checkRequest, checkResponse, hostFor, HOSTS } from '../src/mapplan.mjs';
import { createWorld, validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { applyOperations, checkOperation, OP_NAMES } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { makePlace } from '../src/place.mjs';

const DAM = Object.freeze({ lat: 52.373056, lon: 4.892222 });   // Dam square, Amsterdam
const dam = (sideMetres = 500) => ({ ...DAM, sideMetres });

test('Dutch cities are inside the outline; places just over the border and far away are not', () => {
  for (const [name, lat, lon] of [['Amsterdam', 52.3731, 4.8922], ['Rotterdam', 51.9225, 4.4792], ['Maastricht', 50.8514, 5.6910], ['Enschede', 52.2215, 6.8937], ['Groningen', 53.2194, 6.5665],
    ['Venlo', 51.3704, 6.1724], ['Middelburg', 51.4988, 3.6109], ['Den Helder', 52.9563, 4.7601], ['Terschelling', 53.3605, 5.2150], ['Vaals', 50.7712, 6.0180]]) assert.equal(G.inNetherlands(lat, lon), true, name);
  for (const [name, lat, lon] of [['Antwerp', 51.2194, 4.4025], ['Brussels', 50.8503, 4.3517], ['Aachen', 50.7753, 6.0839], ['Emden', 53.3670, 7.2060], ['Dusseldorf', 51.2277, 6.7735],
    ['Liege', 50.6326, 5.5797], ['Kleve', 51.7895, 6.1382], ['London', 51.5072, -0.1276], ['Kuala Lumpur', 3.139, 101.6869], ['North Sea', 52.5, 3.5]]) assert.equal(G.inNetherlands(lat, lon), false, name);
  assert.equal(G.inNetherlands(NaN, 4.9), false);
  assert.equal(G.inNetherlands(4.9, 52.37), false, 'latitude and longitude the wrong way round');
});

test('tile numbers at Dam square', () => {
  const at = G.tileAt(52.3731, 4.8926, 18);
  // 18/134634/86146 was asked from the real service on 28 Dec 2026 and answered with a picture of the square
  assert.deepEqual([Math.floor(at.x), Math.floor(at.y)], [134634, 86146]);
  assert.deepEqual(G.tileAt(0, 0, 1), { x: 1, y: 1 });
});

test('the plan covers the ground with at most 64 tiles of one layer, every request inside the allowlist and its limits', () => {
  for (const side of [100, 250, 500, 1000]) {
    const p = G.planAerial(dam(side));
    assert.ok(p.tiles.length <= 64 && p.tiles.length === p.cols * p.rows, `${side}: ${p.tiles.length}`);
    assert.ok(p.cols * 256 <= 2304 && p.rows * 256 <= 2304, 'a picture small enough for a graphics chip');
    const t = G.tileAt(DAM.lat, DAM.lon, p.zoom);
    assert.ok(t.x > p.x0 && t.x < p.x0 + p.cols && t.y > p.y0 && t.y < p.y0 + p.rows, 'the centre is inside');
    for (const { request } of p.tiles) {
      assert.equal(checkRequest(request), null);
      assert.equal(hostFor(request.hostKey), 'service.pdok.nl');
      assert.match(request.path, new RegExp(`^/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/${p.zoom}/\\d+/\\d+\\.jpeg$`));
      assert.equal(request.maxBytes, 256 * 1024);
    }
  }
  assert.equal(G.planAerial(dam(500)).zoom, 18);
  assert.ok(G.planAerial(dam(100)).zoom > G.planAerial(dam(1000)).zoom, 'a smaller area is sharper');
  assert.throws(() => G.planAerial(dam(), { maxTiles: 65 }), /1\.\.64/);
  assert.equal(G.MAX_AERIAL_BYTES, 8 * 1024 * 1024);
  assert.equal(G.AERIAL_IN_FLIGHT, 2);
});

test('refused outside the Netherlands and for sizes or addresses that are out of bounds', () => {
  assert.throws(() => G.planAerial({ lat: 51.2194, lon: 4.4025, sideMetres: 500 }), /only for places in the Netherlands/);
  assert.throws(() => G.planAerial(dam(5000)), /only for places in the Netherlands/);
  assert.throws(() => G.planAerial(null), /Netherlands/);
  const good = G.planAerial(dam()).tiles[0].request;
  for (const path of ['/hwh/luchtfotorgb/wmts/v1_0/2016_ortho25/EPSG:3857/18/1/1.jpeg', '/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/18/1/1.jpeg?x=1', '/other/EPSG:3857/1/1/1.jpeg']) assert.ok(checkRequest({ ...good, path }), path);
  assert.ok(checkRequest({ ...good, hostKey: 'vector_ofm' }), 'the colon is for the photo host only');
  assert.equal(checkResponse(good, { status: 200, contentType: 'image/jpeg', contentLength: 1000 }), null);
  assert.match(checkResponse(good, { status: 200, contentType: 'text/html', contentLength: 100 }), /content type/);
  assert.match(checkResponse(good, { status: 200, contentType: 'image/jpeg', contentLength: 300000 }), /above the/);
  assert.equal(HOSTS.aerial_pdok, 'service.pdok.nl');
});

test('each ground point has its place on the picture: centre near the centre, north up, the whole square inside', () => {
  const plan = G.planAerial(dam()), uv = G.photoUV(dam(), plan);
  const c = G.tileAt(DAM.lat, DAM.lon, plan.zoom), [u, v] = uv(0, 0);
  assert.ok(Math.abs(u * plan.cols - (c.x - plan.x0)) * 256 < 3, 'within a few pixels east-west');
  assert.ok(Math.abs((1 - v) * plan.rows - (c.y - plan.y0)) * 256 < 3, 'within a few pixels north-south');
  assert.ok(uv(0, -100)[1] > v, 'north (negative z) is higher on the picture');
  assert.ok(uv(100, 0)[0] > u, 'east is further right');
  for (const [x, z] of [[-250, -250], [250, -250], [-250, 250], [250, 250]]) for (const n of uv(x, z)) assert.ok(n >= -0.001 && n <= 1.001, `${x},${z}: ${n}`);
});

const place = (lat, lon) => makePlace({ name: 'x', lat, lon, sideMetres: 500, loadedAt: '2026-12-28T00:00:00Z', sources: [{ id: 'osm_ofm', credit: 'c', dataVersion: null }], counts: { buildings: 0, roads: 0 } });
const terrain = { id: 'terrain', kind: 'heightgrid', label: 'map_data', size: 3, cell: 250, position: [-250, 0, -250], heights: Array(9).fill(0), materials: Array(9).fill(0) };
const dutchWorld = () => { const w = createWorld('d'); w.layers.ground.items.push({ ...terrain }); w.layers.ground.credit = 'c'; w.place = place(DAM.lat, DAM.lon); return w; };

test('only the setting is saved: on is the default, off is one Undo step, old worlds are unchanged', () => {
  const w = dutchWorld();
  assert.deepEqual(validateWorld(w), []);
  assert.equal('aerialPhoto' in w, false);
  assert.equal(G.photoWanted(w), true);
  const store = createStore(w);
  store.apply([{ op: 'set_ground_photo', on: false }], { internal: true });
  assert.equal(store.getWorld().aerialPhoto, false);
  assert.equal(G.photoWanted(store.getWorld()), false);
  assert.equal(G.photoCredit(store.getWorld()), null);
  assert.equal(loadWorld(saveWorld(store.getWorld())).aerialPhoto, false);
  store.undo();
  assert.equal('aerialPhoto' in store.getWorld(), false);
  assert.equal(G.photoCredit(store.getWorld()), G.AERIAL_CREDIT);
  assert.equal('aerialPhoto' in applyOperations(applyOperations(w, [{ op: 'set_ground_photo', on: false }], { internal: true }), [{ op: 'set_ground_photo', on: true }], { internal: true }), false);
  assert.ok(validateWorld({ ...w, aerialPhoto: true }).length, 'true is not stored');
  assert.ok(checkOperation({ op: 'set_ground_photo', on: 'no' }, { internal: true }));
  assert.ok(checkOperation({ op: 'set_ground_photo', on: true }), 'not offered to the words box');
  assert.ok(!OP_NAMES.includes('set_ground_photo'));
});

test('the drawn ground is marked for a photo only for a wanted Dutch place', () => {
  const mark = (w) => buildScene(w).meshes.find((m) => m.type === 'terrain').photo;
  const w = dutchWorld();
  assert.equal(mark(w), G.photoKey(w.place));
  assert.equal(mark({ ...w, aerialPhoto: false }), undefined);
  assert.equal(mark({ ...w, place: place(3.139, 101.6869) }), undefined);
  const { place: _gone, ...bare } = w;
  assert.equal(mark(bare), undefined);
});

test('at most two pictures are kept', () => {
  for (const k of ['a', 'b', 'c']) G.keepPhoto(k, { k });
  assert.equal(G.heldPhoto('a'), null);
  assert.deepEqual(G.heldPhoto('c'), { k: 'c' });
});

// ---- the white "no photo" pixels along the border, and where the credit goes ----
const tile = (paint) => {
  const d = new Uint8ClampedArray(256 * 256 * 4);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) d.set([...paint(x, y), 255], (y * 256 + x) * 4);
  return d;
};
const alpha = (d, x, y) => d[(y * 256 + x) * 4 + 3];

test('a part-white tile: the pure white side and its pale JPEG edge become see-through, the photo side stays', () => {
  const d = tile((x) => (x < 100 ? [90, 120, 70] : x === 100 ? [232, 236, 230] : [255, 255, 255]));
  assert.equal(G.clearNoData(d), 256 * 156);
  assert.equal(alpha(d, 99, 10), 255);
  assert.equal(alpha(d, 100, 10), 0);
  assert.equal(alpha(d, 255, 255), 0);
});

test('white that is not "no photo" is kept: a roof inside the tile, a small patch on the edge, and a pale field that is not pure white', () => {
  for (const paint of [
    (x, y) => (x > 60 && x < 120 && y > 60 && y < 120 ? [255, 255, 255] : [90, 120, 70]),
    (x, y) => (x < 7 && y < 7 ? [255, 255, 255] : [90, 120, 70]),
    (x) => (x > 128 ? [251, 252, 251] : [90, 120, 70]),
  ]) assert.equal(G.clearNoData(tile(paint)), 0);
});

test('only tiles near or beyond the Dutch border are cleaned', () => {
  const at = (lat, lon) => { const t = G.tileAt(lat, lon, 18); return G.tileNearBorder(18, Math.floor(t.x), Math.floor(t.y)); };
  assert.equal(at(DAM.lat, DAM.lon), false);
  assert.equal(at(50.7712, 6.0180), true);    // Vaals, on the border
  assert.equal(at(51.2194, 4.4025), true);    // Antwerp, outside
});

test('the credit goes into downloads only while the photo is really on the ground of that world', () => {
  const w = dutchWorld();
  assert.equal(G.photoShown(w), false, 'not downloaded in this visit');
  G.keepPhoto(G.photoKey(w.place), { canvas: null });
  assert.equal(G.photoShown(w), true);
  assert.equal(G.photoShown({ ...w, aerialPhoto: false }), false, 'switched off');
  assert.equal(G.photoShown({ ...w, layers: { ...w.layers, ground: { ...w.layers.ground, items: [] } } }), false, 'no map ground');
});
