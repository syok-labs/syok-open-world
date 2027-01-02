// The real parts near the camera (src/frontrig.mjs): every part it asks for is in the kit, the choice keeps its budget, and the parts stand where
// they should: on or outside the walls, and never on a road.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeKit } from '../src/frontkit.mjs';
import { partsOf, chooseParts, NEAR } from '../src/frontrig.mjs';
import { frontsOf } from '../src/fronts.mjs';
import { pointInShape } from '../src/polygon.mjs';
import { KL, PARIS, SINGAPORE, house, street, row } from './helpers/fronts-places.mjs';

const dir = new URL('../site/editor/fronts/', import.meta.url);
const bin = readFileSync(new URL('parts.bin', dir));
const kit = decodeKit(JSON.parse(readFileSync(new URL('parts.json', dir), 'utf8')), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
const triangles = (part, size) => Object.values(kit.get(part).sizes[size] ?? kit.get(part).sizes.full).reduce((n, g) => n + g.indices.length / 3, 0);

// a street with shop rows and taller houses on both sides of it
const roads = [street(-6, 8, 'minor', -250, 250), street(40, 6, 'minor', -250, 250)];
const town = () => {
  const out = [];
  for (let i = 0; i < 24; i++) {
    const x = -120 + i * 10;
    out.push(house(`n${i}`, x, 0, x + 10, 14, i % 5 === 4 ? { use: 'home', y1: 26 } : i % 7 === 3 ? { use: 'office', y1: 20 } : { use: 'shops', y1: i % 3 ? 7.5 : 10.5 }));
    out.push(house(`s${i}`, x, -30, x + 10, -11.5, i % 4 === 1 ? { use: 'home', y1: 6, roof: 1.5 } : { use: 'shops' }));
  }
  return out;
};
const lists = [KL, SINGAPORE, PARIS].map((where) => frontsOf({ buildings: town(), roads, ...where, paving: true }).list);

test('every part the fronts can ask for is in the kit', () => {
  const source = readFileSync(new URL('../src/frontrig.mjs', import.meta.url), 'utf8');
  const named = [...source.matchAll(/'((?:ac|grille|laundry|plant|prop|street|roof|awning)-[a-z-]+|pipe)'/g)].map((m) => m[1]);
  assert.ok(named.length > 30);
  for (const name of [...named, 'balcony-open', 'balcony-closed', 'balcony-solid']) assert.ok(kit.has(name), name);
  const asked = new Set(lists.flat().flatMap((f) => { const p = partsOf(f); return [...p.must, ...p.extra].map((q) => q.part); }));
  assert.ok(asked.size > 20, `${asked.size} kinds in the made town`);
  for (const name of asked) assert.ok(kit.has(name), name);
});

test('partsOf is worked out once for a front', () => {
  const f = lists[0][0];
  assert.equal(partsOf(f), partsOf(f));
});

test('the choice keeps its budget, takes the nearest first and never shows half of what replaces the plain boxes', () => {
  const list = lists[0], eyes = [[-100, 1.7, -6]];
  const how = { ...NEAR.good, triangles };
  const distance = (f) => Math.hypot(Math.max(f.box[0] - eyes[0][0], 0, eyes[0][0] - f.box[2]), Math.max(f.box[1] - eyes[0][2], 0, eyes[0][2] - f.box[3]), Math.max(0, eyes[0][1] - f.top));
  for (const budget of [0, 500, 5000, 20000, NEAR.good.budget, 1e9]) {
    const got = chooseParts(list, eyes, { ...how, budget });
    assert.ok(got.triangles <= budget, `${got.triangles} of ${budget}`);
    assert.equal(got.triangles, got.shown.reduce((n, s) => n + triangles(s.place.part, s.size), 0));
    const shown = new Set(got.shown.map((s) => s.place));
    for (const [i, floors] of got.near) for (const p of partsOf(list[i]).must) if (p.floor <= floors) assert.ok(shown.has(p), `${list[i].id}: a ${p.part} is missing`);
    const near = new Set(got.near.map(([i]) => i)), last = Math.max(-1, ...got.near.map(([i]) => distance(list[i])));
    list.forEach((f, i) => { if (!near.has(i) && distance(f) <= how.far) assert.ok(distance(f) >= last - 1e-9, `${f.id} is nearer than one that is shown`); });
    for (const i of near) assert.ok(distance(list[i]) <= how.far);
    assert.deepEqual(got, chooseParts(list, eyes, { ...how, budget }), 'the same answer for the same eyes');
  }
  const full = chooseParts(list, eyes, how);
  assert.ok(full.near.length > 3 && full.shown.length > 30);
  assert.deepEqual(chooseParts(list, [[-100, 1.7, -600]], how), { near: [], shown: [], triangles: 0 }, 'nothing beyond far');
  assert.notDeepEqual(chooseParts(list, [[80, 1.7, -6]], how).near, full.near);
});

const toRing = (x, z, ring) => Math.min(...ring.map((a, i) => {
  const b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz, t = l ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}));

test('real parts stand on or just outside the walls, roof things on the roof, and nothing on a road', () => {
  let walls = 0, roofs = 0, street_ = 0;
  for (const list of lists) for (const f of list) {
    const { must, extra } = partsOf(f);
    for (const p of [...must, ...extra]) {
      const [x, , z] = p.at, d = toRing(x, z, f.ring), inside = d > 0.01 && pointInShape(x, z, f.ring);
      if (p.part.startsWith('roof-')) { roofs++; assert.ok(inside && d > 1.6, `${f.id} ${p.part} on the roof`); continue; }
      walls++;
      assert.ok(!inside, `${f.id} ${p.part} inside the building`);
      assert.ok(d <= 1.6, `${f.id} ${p.part} ${d} m from its wall`);
      if (/^(prop|street)-/.test(p.part)) street_++;
      for (const r of roads) assert.ok(Math.abs(z - r.pts[0][1]) > r.width / 2, `${f.id} ${p.part} on the road at ${z}`);
    }
  }
  assert.ok(walls > 500 && roofs > 20 && street_ > 20, `${walls} ${roofs} ${street_}`);
});
