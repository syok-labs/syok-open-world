// The layout of the building fronts (src/fronts.mjs) on small hand-written places: the region, the street wall, hidden walls, shops, covered walks,
// slopes, colours, what sticks out of the walls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { regionOf, frontsOf, planFronts, feetOf, layFront, outworks, onWall, weathered, choose, LIMITS, GROUND, SHOP_KINDS } from '../src/fronts.mjs';
import { SIGNS } from '../src/frontsigns.mjs';
import { KL, PARIS, SINGAPORE, house, street, row } from './helpers/fronts-places.mjs';

const inKL = (buildings, more = {}) => frontsOf({ buildings, roads: [street(-6)], ...KL, ...more }).list;
const facing = (f, nz) => f.walls.find((w) => w.edges[0].n[1] === nz && Math.abs(w.edges[0].n[0]) < 1e-9);
const sides = (f) => f.walls.filter((w) => Math.abs(w.edges[0].n[0]) > 0.9);

test('the region of a place', () => {
  assert.equal(regionOf(3.144, 101.698), 'my', 'Kuala Lumpur');
  assert.equal(regionOf(5.414, 100.329), 'my', 'George Town');
  assert.equal(regionOf(1.29, 103.85), 'sg');
  assert.equal(regionOf(13.756, 100.502), 'sea', 'Bangkok');
  assert.ok(['sea', 'asia'].includes(regionOf(22.302, 114.177)), 'Hong Kong is in Asia, and is neither Malaysia nor Singapore');
  assert.equal(regionOf(48.857, 2.352), 'other', 'Paris');
  assert.equal(regionOf(null, null), 'other');
  assert.equal(regionOf(), 'other');
});

test('a row of shop houses in Kuala Lumpur: style, side walls, street wall, covered walk', () => {
  const list = inKL(row({ shops: undefined }));
  assert.deepEqual(list.map((f) => f.style), ['shophouse', 'shophouse', 'shophouse']);
  const mid = list[1];
  assert.deepEqual(sides(mid).map((w) => w.hidden), [true, true], 'both side walls of the middle house touch a neighbour');
  assert.deepEqual(sides(list[0]).map((w) => w.hidden).sort(), [false, true]);
  for (const f of list) {
    const front = facing(f, -1);
    assert.equal(front.street, true); assert.equal(front.main, true); assert.equal(front.arcade, true);
    assert.equal(f.walls.filter((w) => w.main).length, 1);
    assert.ok(Math.abs(front.free - 2) < 0.01, `2 m from the wall to the road: ${front.free}`);
    assert.equal(f.arcade, true);
    assert.equal(front.bays.length, 2);
    const back = facing(f, 1);
    assert.equal(back.street, false); assert.equal(back.arcade, false);
  }
});

test('a shop from the map gets the sign of its type, over its owner\'s whole share', () => {
  // one shop at the middle house, just inside its street wall, in the west half
  const buildings = row({ use: 'shops' });
  buildings[1].shops = [[-1.5, -6.9, 'm']];
  const mid = inKL(buildings)[1], front = facing(mid, -1);
  assert.deepEqual(front.bays.map((b) => b.shop), ['m', 'm'], 'both bays belong to one owner');
  for (const b of front.bays) { assert.ok(SHOP_KINDS.includes(b.kind)); assert.equal(SIGNS[b.sign][0], 'm'); }
  assert.equal(front.bays[0].sign, front.bays[1].sign);
});

test('the same row in Paris has no covered walk', () => {
  const list = frontsOf({ buildings: row(), roads: [street(-6)], ...PARIS }).list;
  for (const f of list) { assert.equal(f.style, 'terrace'); assert.equal(f.arcade, false); assert.ok(f.walls.every((w) => !w.arcade)); }
});

test('a house with a garden: its door is in the middle of the front, and the ground to the road is not paved', () => {
  const [f] = frontsOf({ buildings: [house('a', -5, 0, 5, 9, { use: 'home', y1: 6 })], roads: [street(-12, 6)], ...KL, paving: true }).list;
  assert.equal(f.style, 'house');
  const front = facing(f, -1);
  assert.equal(front.main, true); assert.equal(front.court, false); assert.equal(front.arcade, false);
  assert.deepEqual(front.bays.map((b) => b.kind), front.bays.map((_, i) => (i === Math.floor(front.bays.length / 2) ? GROUND.door : GROUND.window)));
  assert.ok(front.bays.every((b) => b.shop === null && b.sign === -1));
});

test('a tower of flats in Singapore has an open ground floor, one in Kuala Lumpur does not', () => {
  const tower = () => [house('t', -10, 0, 10, 14, { use: 'home', y1: 30 })];
  const [sg] = frontsOf({ buildings: tower(), roads: [street(-12, 6)], ...SINGAPORE }).list;
  assert.equal(sg.style, 'flats'); assert.ok(sg.floors >= 7);
  assert.ok(sg.walls.flatMap((w) => w.bays).every((b) => b.kind === GROUND.open));
  const [kl] = frontsOf({ buildings: tower(), roads: [street(-12, 6)], ...KL }).list;
  assert.ok(kl.walls.flatMap((w) => w.bays).every((b) => b.kind !== GROUND.open));
});

test('on a slope the ground floor is set by the middle of the front, and a wall the slope covers too far is blank', () => {
  const groundAt = (x, z) => z * 0.25;   // rises to the back
  const [f] = frontsOf({ buildings: [house('a', -5, 0, 5, 14, { use: 'shops', y1: 9 })], roads: [street(-6)], ...KL, groundAt }).list;
  assert.ok(Math.abs(f.base - (-0.125 + 0.15)) < 0.01, `the ground 0.5 m before the front, and 0.15: ${f.base}`);
  const front = facing(f, -1), back = facing(f, 1);
  assert.ok(front.low < 0.01);
  assert.ok(back.low > f.ground * 0.45, `the ground at the back stands ${back.low} above the floor`);
  assert.ok(back.bays.length && back.bays.every((b) => b.kind === GROUND.blank));
  assert.ok(front.bays.every((b) => b.kind !== GROUND.blank));
  for (const w of f.walls) for (const e of w.edges) for (const [p, g] of [[e.a, e.ga], [e.b, e.gb]]) assert.ok(Math.abs(g - (groundAt(p[0] + e.n[0] * 0.3, p[1] + e.n[1] * 0.3) - f.base)) < 0.02);
});

test('the user\'s own colour is on every bay', () => {
  for (const f of inKL(row({ colour: '#123456' }))) {
    assert.equal(f.colour, '#123456');
    assert.ok(f.walls.flatMap((w) => w.bays).every((b) => b.colour === '#123456'));
  }
});

test('the same input gives the same fronts, and the steps agree with the whole', () => {
  const what = () => ({ buildings: [...row(), house('far', 200, 0, 212, 10, { y1: 24 })], roads: [street(-6)], ...KL, paving: true });
  const groundAt = (x, z) => x * 0.01 + z * 0.02;
  const a = frontsOf({ ...what(), groundAt }), b = frontsOf({ ...what(), groundAt });
  assert.deepEqual(a, b);
  const plan = planFronts(what());
  assert.deepEqual(plan.all.map((h) => layFront(plan, h, feetOf(h, groundAt))), a.list);
  assert.equal(a.region, 'my'); assert.equal(a.asia, true);
});

test('changing one building does not change buildings far from it', () => {
  const far = [house('f0', 200, 0, 206, 14), house('f1', 206, 0, 212, 14)], roads = [street(-6, 8, 'minor', -60, 260)];
  const a = frontsOf({ buildings: [...row(), ...far], roads, ...KL }).list.slice(-2);
  const changed = row(); changed[1] = house('h1', -3, 0, 3, 22, { y1: 18, use: 'office' });
  const b = frontsOf({ buildings: [...changed, house('new', 20, 0, 30, 10), ...far], roads, ...KL }).list.slice(-2);
  assert.deepEqual(a, b);
});

const district = (more = {}) => [
  house('a', -30, 0, -6, 16, { use: 'home', y1: 22, ...more }), house('b', -6, 0, 12, 16, { use: 'home', y1: 16, ...more }),
  house('c', 12, 0, 18, 14, { use: 'shops', ...more }), house('d', 18, 0, 24, 14, { use: 'shops', ...more }),
];

test('outworks: nothing on a hidden wall or below what hides it, one air conditioner a pier, no awnings under a covered walk', () => {
  let coolers = 0, balconies = 0;
  for (const where of [KL, PARIS]) for (let shift = 0; shift < 6; shift++) {
    const list = frontsOf({ buildings: district().map((h) => ({ ...h, ring: h.ring.map(([x, z]) => [x, z * (1 + shift * 0.01)]) })), roads: [street(-6)], ...where }).list;
    for (const f of list) {
      const out = outworks(f), piers = new Set();
      for (const o of out) {
        const wall = f.walls[o.wall];
        assert.equal(wall.hidden, false, `${f.id} ${o.kind}`);
        if (o.floor) assert.ok(o.floor >= wall.bays[o.bay].blind, `${f.id} ${o.kind} behind a neighbour`);
        if (o.kind === 'balcony') { balconies++; assert.equal(wall.bays[o.bay].balcony, true); }
        if (o.kind === 'cooler') {
          coolers++;
          const key = `${o.wall} ${o.floor} ${Math.round(o.u * 100)}`;
          assert.ok(!piers.has(key), `${f.id}: two on one pier ${key}`); piers.add(key);
          assert.equal(wall.bays[o.bay].balcony, false);
          const side = o.u > wall.margin + (o.bay + 0.5) * wall.bay ? 1 : -1;
          assert.equal(wall.bays[o.bay + side].balcony, false, `${f.id}: no air conditioner beside a balcony`);
        }
        if (o.kind === 'awning') assert.equal(wall.arcade, false);
      }
    }
  }
  assert.ok(coolers > 0 && balconies > 0, `the test has something to look at: ${coolers} ${balconies}`);
  const awnings = (where) => { let n = 0; for (let k = 0; k < 8; k++) n += frontsOf({ buildings: row().map((h) => ({ ...h, ring: h.ring.map(([x, z]) => [x, z * (1 + k * 0.01)]) })), roads: [street(-6)], ...where }).list.flatMap((f) => outworks(f).filter((o) => o.kind === 'awning' && f.walls[o.wall].main)).length; return n; };
  assert.equal(awnings(KL), 0, 'under a covered walk there are no awnings');
  assert.ok(awnings(PARIS) > 0);
});

test('a roof over a street has no bays and nothing on its walls', () => {
  const [f] = frontsOf({ buildings: [house('r', -8, -20, 8, -4, { y0: 6.4, y1: 6.75, bottom: true })], roads: [street(-12)], ...KL }).list;
  assert.equal(f.style, 'canopy'); assert.equal(f.lifted, true);
  assert.ok(f.walls.every((w) => w.bays.length === 0 && !w.arcade));
  assert.deepEqual(outworks(f), []);
});

test('onWall walks a wall from its left end', () => {
  const [f] = inKL([house('a', -5, 0, 5, 14)]), w = facing(f, -1);
  assert.deepEqual([onWall(w, 0).x, onWall(w, 0).z], [5, 0], 'seen from the north, the east end is on the left');
  assert.deepEqual([onWall(w, w.len).x, onWall(w, w.len).z], [-5, 0]);
});

test('a building keeps its look when it is moved: what it looks like follows from its outline', () => {
  const look = (f) => [f.style, f.variant, f.colour, f.trim, f.wood, f.roof, f.balconies, f.walls.map((w) => w.bays.map((b) => [b.colour, b.win, b.balcony]))];
  const one = (x, z) => frontsOf({ buildings: [{ ...district()[0], position: [x, 0, z] }], roads: [], ...KL }).list[0];
  assert.deepEqual(look(one(0, 0)), look(one(37.25, -12.5)));
  const other = frontsOf({ buildings: [{ ...district()[0], ring: district()[0].ring.map(([x, z]) => [x * 1.07, z]) }], roads: [], ...KL }).list[0];
  assert.notEqual(other.seed, one(0, 0).seed);
});

test('weathered: the colours the map gives are toned down, greys and soft paints stay', () => {
  assert.equal(weathered('#008000'), '#267326');   // "green" in the map
  assert.equal(weathered('#0000ff'), '#5959a6');
  assert.equal(weathered('#d2b48c'), '#d2b48c');
  assert.equal(weathered('#808080'), '#808080');
  assert.equal(weathered('#ffffff'), '#dbdbdb');
  assert.equal(weathered('#000000'), '#4d4d4d');
});

// A world file or a link may hold buildings and roads of any size up to 40 km: what no town holds keeps its plain block, and the work has an end.
const star = (r, n = 200) => Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n, q = i % 2 ? r : r * 0.2; return [q * Math.cos(a), q * Math.sin(a)]; });
const block = (id, ring, high, at = [0, 0]) => ({ id, kind: 'extrusion', label: 'map_data', position: [at[0], 0, at[1]], ring, y0: 0, y1: high });
const square = (w) => [[0, 0], [w, 0], [w, w], [0, w]];

test('buildings no town holds get no front; the largest real ones do', () => {
  const fits = (b) => choose([b]).fits.length === 1;
  assert.equal(fits(block('a', square(20000), 30)), false, 'too wide');
  assert.equal(fits(block('b', square(30), 9000)), false, 'too high');
  assert.equal(fits(block('c', star(1400), 30)), false, 'too much wall');
  assert.equal(fits(block('d', square(1000), 1400)), false, 'too many windows');
  assert.equal(fits(block('e', [[0, 0], [1060, 0], [1060, 480], [0, 480]], 35)), true, 'an aircraft factory');
  assert.equal(fits(block('f', square(70), 830)), true, 'the highest tower');
  const { list } = frontsOf({ buildings: [block('a', square(20000), 30), block('g', square(20), 12)], roads: [street(-6)], ...KL });
  assert.deepEqual(list.map((f) => f.id), ['g']);
});

test('a crowd of buildings in one spot, or a knot of roads, ends after the fixed number of steps', () => {
  const crowd = Array.from({ length: 900 }, (_, i) => block(`c${i}`, star(20), 30, [i % 3, 0])), plan = planFronts({ buildings: crowd, roads: [street(-6)], ...KL });
  assert.ok(plan.all.length <= LIMITS.townCorners / 200, `${plan.all.length} of 900`);
  assert.ok(plan.meter.left <= 0 && plan.meter.left > -1000, `${plan.meter.left}: it stops as soon as the steps are used up`);
  assert.ok(plan.all.every((b) => b.walls.length > 0), 'every building that was taken has its walls');
  const knot = Array.from({ length: 300 }, (_, i) => ({ pts: Array.from({ length: 400 }, (_, k) => [(k % 2) * 30 + i * 0.01, -6 + (k % 3)]), width: 6, roadClass: 'minor' }));
  const lanes = planFronts({ buildings: row(), roads: knot, ...KL });
  assert.equal(lanes.all.length, row().length);
  assert.ok(lanes.meter.left > -LIMITS.streetSquares, `${lanes.meter.left}`);
});

test('no stretch of a real street is longer than 1.5 km: a longer one is not looked at', () => {
  const long = { pts: [[-19000, -6], [19000, -6]], width: 7, roadClass: 'minor' }, one = (roads) => frontsOf({ buildings: row(), roads, ...KL }).list[0];
  assert.equal(one([long]).walls.some((w) => w.street), false);
  assert.equal(one([street(-6)]).walls.some((w) => w.street), true);
});

test('bare: after very many windows the next buildings keep their windows, but nothing sticks out of their walls', () => {
  const towers = Array.from({ length: 60 }, (_, i) => block(`t${i}`, square(50), 300, [(i % 10) * 80, 60 + Math.floor(i / 10) * 80])).map((b) => ({ ...b, use: 'home' }));
  const { bare } = choose(towers), { list } = frontsOf({ buildings: towers, roads: [street(-6)], ...KL });
  assert.ok(bare.size > 0 && bare.size < 60, `${bare.size}`);
  list.forEach((f, i) => {
    assert.equal(!!f.bare, bare.has(towers[i]), f.id);
    assert.equal(outworks(f).length > 0, !f.bare, f.id);
    if (f.bare) assert.ok(f.walls.some((w) => w.bays.length) && f.walls.every((w) => w.bays.every((b) => !b.balcony)), f.id);
  });
});
