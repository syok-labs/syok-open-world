// The record of the real place (world.place): its shape, old worlds, the date in the map version, the kept tiles' limit, and the loader's
// "try the missing parts again" with a stubbed fetch. No real network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkPlace, makePlace, dataVersionDate, dayInWords, creditsText, makeKeep, MAX_KEPT_BYTES } from '../src/place.mjs';
import { createWorld, validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { creditFor } from '../src/mapplan.mjs';
import { worldToFragment, fragmentToWorld } from '../src/share.mjs';
import { createVersions, saveVersion, serializeVersions, parseVersions } from '../src/versions.mjs';
import { diffWorld, changeLine } from '../src/worlddiff.mjs';
import { createStore } from '../src/editor/store.mjs';
import { loadArea } from '../site/editor/mapload.js';

const F = (n) => readFileSync(new URL(`./fixtures/map/${n}`, import.meta.url));
const VERSION = '20261220_080001_pt';
const AREA = { lat: 3.139, lon: 101.6869, sideMetres: 500 };
const record = (over = {}) => makePlace({
  ...AREA, name: 'Central Kuala Lumpur', loadedAt: '2026-12-27T10:00:00.000Z', missing: [], counts: { buildings: 1, roads: 0 },
  sources: [{ id: 'osm_ofm', credit: creditFor(['osm_ofm']), dataVersion: VERSION }], ...over,
});
const loadOp = (place) => ({
  op: 'load_map', sources: ['osm_ofm'], credit: creditFor(['osm_ofm']), clearOthers: true, ...(place ? { place } : {}),
  buildings: [{ id: 'map-b-0', kind: 'extrusion', label: 'map_data', position: [0, 0, 0], ring: [[-2, -2], [2, -2], [2, 2], [-2, 2]], y0: -1, y1: 3 }],
});

test('the date of the map data comes from the version name; anything else gives none', () => {
  assert.equal(dataVersionDate(VERSION), '2026-12-20');
  assert.equal(dayInWords('2026-12-20'), '20 December 2026');
  assert.equal(dayInWords('2026-01-05T10:00:00Z'), '5 January 2026');
  for (const bad of ['20261320_080001_pt', '20260230_080001_pt', '20261220', '', null, 5]) assert.equal(dataVersionDate(bad), null, String(bad));
});

test('a made record is valid, holds licences and credits, and a nameless one is called by its position', () => {
  const p = record();
  assert.equal(checkPlace(p), null);
  assert.equal(p.sources[0].licence, 'Open Database Licence (ODbL) 1.0');
  assert.equal(p.sources[0].dataVersion, VERSION);
  assert.match(creditsText(p), /OpenStreetMap contributors.*OpenFreeMap/);
  assert.equal(record({ name: ' \n ' }).name, '3.1390, 101.6869');
  assert.equal(record({ name: 'x'.repeat(500) }).name.length, 120);
  assert.equal(checkPlace(record({ polygon: [[3.138, 101.686], [3.14, 101.686], [3.14, 101.688]] })), null);
});

test('a bad record is refused with the world', () => {
  const bad = [
    null, 5, {}, { ...record(), extra: 1 }, { ...record(), name: '' }, { ...record(), name: 'a\u0000' }, { ...record(), lat: 99 }, { ...record(), lon: '1' },
    { ...record(), sideMetres: 5000 }, { ...record(), loadedAt: 'yesterday' }, { ...record(), sources: [] }, { ...record(), sources: [{ id: 'osm_ofm' }] },
    { ...record(), sources: [{ ...record().sources[0], dataVersion: 'new' }] }, { ...record(), sources: [{ ...record().sources[0], credit: 'x'.repeat(1001) }] },
    { ...record(), missing: [5] }, { ...record(), missing: Array(21).fill('a.') }, { ...record(), counts: { buildings: -1, roads: 0 } },
    { ...record(), polygon: [[0, 0], [1, 1]] }, { ...record(), polygon: Array(61).fill([0, 0]) }, { ...record(), polygon: [[0, 0], [1, 1], [1, 0], [0, 1]] },
  ];
  for (const p of bad) {
    const w = { ...createWorld(), place: p };
    assert.ok(validateWorld(w).length > 0, JSON.stringify(p));
    assert.throws(() => loadWorld(JSON.stringify(w)), /invalid world/);
  }
  assert.throws(() => applyOperations(createWorld(), [loadOp({ ...record(), lat: 99 })], { internal: true }), /place latitude/);
});

test('old worlds have no record and open unchanged', () => {
  const old = applyOperations(createWorld('Old'), [loadOp(null)], { internal: true });
  assert.equal(Object.hasOwn(old, 'place'), false);
  const text = saveWorld(old);
  assert.equal(saveWorld(loadWorld(text)), text);
});

test('load_map saves the record as one Undo step, and it survives save, share link and versions', () => {
  const store = createStore(createWorld('Here'));
  store.apply([loadOp(record())], { internal: true });
  const w = store.getWorld();
  assert.deepEqual(w.place, record());
  assert.match(changeLine(diffWorld(createWorld('Here'), w)), /the place record/);
  assert.deepEqual(loadWorld(saveWorld(w)).place, record());
  assert.deepEqual(fragmentToWorld(worldToFragment(w)).place, record());
  const kept = saveVersion(createVersions(), w, 'one').store;
  assert.deepEqual(parseVersions(serializeVersions(kept)).store.versions[0].world.place, record());
  store.undo();
  assert.equal(store.getWorld().place, undefined);
  store.redo();
  assert.deepEqual(store.getWorld().place, record());
  // a later load with no record takes the old one away: it described map data that is gone
  store.apply([loadOp(null)], { internal: true });
  assert.equal(store.getWorld().place, undefined);
});

test('the store of kept tiles never holds more than its limit', () => {
  assert.equal(MAX_KEPT_BYTES, 32 * 1024 * 1024);
  const k = makeKeep(10);
  assert.equal(k.put('a', 'A', 6), true);
  assert.equal(k.put('b', 'B', 5), false);
  assert.equal(k.get('b'), undefined);
  assert.equal(k.put('c', 'C', 4), true);
  assert.equal(k.put('a', 'A2', 5), true);
  assert.equal(k.bytes, 9);
  assert.equal(k.get('a'), 'A2');
});

const server = (state) => async (url) => {
  const u = new URL(url);
  state.log.push(u.pathname);
  if (u.pathname === '/planet') return new Response(F('tilejson.json'), { status: 200, headers: { 'content-type': 'application/json' } });
  const m = /\/14\/12819\/(8048|8049)\.pbf$/.exec(u.pathname);
  if (m && !state.fail.includes(m[1])) return new Response(F(`v14-12819-${m[1]}.mvt`), { status: 200, headers: { 'content-type': 'application/vnd.mapbox-vector-tile' } });
  return new Response('no', { status: 500 });
};
async function withServer(fail, job) {
  const real = globalThis.fetch, state = { log: [], fail };
  globalThis.fetch = server(state);
  try { await job(state); } finally { globalThis.fetch = real; }
}

test('one failed building tile: the good one is kept, a second try asks only for the missing one', async () => {
  await withServer(['8049'], async (state) => {
    const first = await loadArea({ ...AREA, name: 'KL' }).catch((e) => e);
    assert.equal(first.code, 'tiles_missing');
    assert.match(first.message, /^Part of the area did not arrive: 1 of 2 building and road tiles \(unexpected status 500\)\. Buildings and roads did not load for the south/);
    state.log.length = 0; state.fail = [];
    const done = await loadArea({ ...AREA, name: 'KL', resume: true });
    // the ground height failed too (Node cannot decode pictures), so it is missing and asked for again; the good building tile is not
    assert.deepEqual(state.log.filter((p) => p.endsWith('.pbf') || p === '/planet'), [`/planet/${VERSION}/14/12819/8049.pbf`]);
    assert.equal(done.op.place.name, 'KL');
    assert.deepEqual(done.op.place.counts, { buildings: 43, roads: done.op.roads.length });   // updated: what is on the map. Two of the 43 are roofs over a street,
    assert.equal(done.op.buildings.length, 50);                                                //  drawn in 7 and 2 pieces
    assert.deepEqual(done.op.place.missing, ['The ground height did not load, so the ground is flat.']);
    assert.equal(done.op.place.sources[0].dataVersion, VERSION);
  });
});

test('Load what arrived asks for nothing and writes down what is missing; a fresh Load asks for everything again', async () => {
  await withServer(['8048'], async (state) => {
    const e = await loadArea(AREA).catch((x) => x);
    state.log.length = 0;
    const r = e.loadWhatArrived();
    assert.deepEqual(state.log, []);
    assert.match(r.op.place.missing[0], /^Buildings and roads did not load for the north/);
    assert.equal(checkPlace(r.op.place), null);
    state.fail = [];
    await loadArea(AREA);
    assert.equal(state.log.filter((p) => p.endsWith('.pbf')).length, 2);
  });
});

test('every building tile failing is still a plain failure', async () => {
  await withServer(['8048', '8049'], async () => {
    await assert.rejects(loadArea(AREA), (e) => !e.code && /^could not load the building and road tiles: /.test(e.message));
  });
});
