// Where people can sit (src/seats.mjs), checked against what is drawn (src/kinds.mjs), not against the table in seats.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seatOf, seatAt, standFor, freeSeats, seatsUsed, seatItem, seatWords } from '../src/seats.mjs';
import { buildKind, kindDef } from '../src/kinds.mjs';
import { seatNamed } from '../src/sit.mjs';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { SEAT_KINDS, turn, partsOver, drawnTop } from './sit-help.mjs';

const cm = (v) => `${(v * 100).toFixed(1)} cm`;
const PLACES = [[0, [0, 0, 0]], [90, [3, 0, -2]], [215, [-4, 1.2, 7]]];
const itemAt = (kind, rot = 0, position = [0, 0, 0], params) => ({ id: `${kind}-1`, kind, position, rotationY: rot, ...(params ? { params } : {}) });
// every spot of a kind, at three turns and places
const eachSpot = (kind, f) => { for (const [rot, pos] of PLACES) { const item = itemAt(kind, rot, pos), s = seatOf(item); assert.ok(s?.spots.length, `${kind} has places to sit`); s.spots.forEach((_, i) => f(item, seatAt(item, i), i, `${kind} spot ${i} turned ${rot} at ${pos}`)); } };

for (const kind of SEAT_KINDS) {
  test(`${kind}: the hips come over the drawn seat at any turn and place`, () => {
    eachSpot(kind, (item, seat, i, say) => {
      assert.equal(seat.hips.length, 2);
      assert.ok(partsOver(item, seat.hips).some(([, top]) => top > 0.25 && top < 1.2), `${say}: something to sit on under the hips`);
      assert.equal(seat.heading, (((item.rotationY + seatOf(item).spots[i].face) % 360) + 360) % 360);
    });
  });
  test(`${kind}: the seat's height is the top of what is drawn there (3 cm), and the floor is what is stood on in front`, () => {
    eachSpot(kind, (item, seat, i, say) => {
      const top = drawnTop(item, seat.hips);
      assert.ok(Math.abs(seat.y - top) <= 0.03, `${say}: seat.y ${(seat.y - item.position[1]).toFixed(3)} above its foot, drawn top ${(top - item.position[1]).toFixed(3)} (off by ${cm(seat.y - top)})`);
      const front = standFor(seat, 0.4), under = partsOver(item, front).map((p) => p[1]).filter((t) => t <= 0.35);   // a platform in front
      assert.ok(Math.abs(seat.floor - (item.position[1] + (kind === 'tram_stop' ? Math.max(...under) : 0))) < 1e-6, `${say}: floor ${seat.floor}`);
    });
  });
}

test('the person looks away from the backrest', () => {
  // the middle of the backrest of each kind, in the thing's own frame: the drawn part that stands behind the seat
  for (const kind of ['bench', 'chair', 'sofa', 'barber_chair', 'toilet', 'seat_row']) {
    eachSpot(kind, (item, seat, i, say) => {
      const back = buildKind(kind).filter((p) => p.offset[2] < -0.15 && p.offset[1] > 0.45).sort((a, b) => a.offset[2] - b.offset[2])[0];
      assert.ok(back, `${kind} has a backrest`);
      const [dx, dz] = turn([0, back.offset[2]], item.rotationY), to = [item.position[0] + dx - seat.hips[0], item.position[2] + dz - seat.hips[1]];
      const h = (seat.heading * Math.PI) / 180;
      assert.ok(Math.sin(h) * to[0] + Math.cos(h) * to[1] < 0, `${say}: faces away from the back`);
    });
  }
});

test('a raised thing raises the seat and the floor by as much, and standFor steps out in front', () => {
  for (const kind of SEAT_KINDS) {
    const a = seatAt(itemAt(kind), 0), b = seatAt(itemAt(kind, 0, [0, 2, 0]), 0);
    assert.ok(Math.abs(b.y - a.y - 2) < 1e-9 && Math.abs(b.floor - a.floor - 2) < 1e-9, kind);
  }
  for (const heading of [0, 90, 215]) {
    const s = { hips: [1, 2], heading }, [x, z] = standFor(s, 0.5), h = (heading * Math.PI) / 180;
    assert.ok(Math.abs(x - 1 - 0.5 * Math.sin(h)) < 1e-9 && Math.abs(z - 2 - 0.5 * Math.cos(h)) < 1e-9, String(heading));
  }
});

test('places on one thing are at least 0.5 m apart, at the smallest, the usual and the largest size', () => {
  const close = [];
  for (const kind of SEAT_KINDS) {
    for (const pick of ['min', 'default', 'max']) {
      const params = Object.fromEntries(kindDef(kind).params.map((p) => [p.name, p[pick]]));
      const item = itemAt(kind, 0, [0, 0, 0], params), n = seatOf(item).spots.length;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = seatAt(item, i).hips, b = seatAt(item, j).hips, d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (d < 0.49) close.push(`${kind} (${pick}) places ${i} and ${j}: ${d.toFixed(2)} m`);
      }
    }
  }
  assert.deepEqual(close, []);
});

test('things nobody sits on, and places that are not there', () => {
  for (const item of [null, {}, itemAt('tree'), itemAt('table'), itemAt('house'), { kind: 'bench' }, { id: 'x', kind: 'constructor', position: [0, 0, 0] }]) assert.equal(seatOf(item), null, JSON.stringify(item));
  assert.equal(seatAt(itemAt('chair'), 1), null); assert.equal(seatAt(null, 0), null); assert.equal(seatAt(itemAt('bench'), 7), null);
});

const model = (name, bounds, extra = {}, file = 'thing.glb') => ({ id: 'm', kind: 'model', position: [0, 0, 0], name, model: { hash: 'a'.repeat(64), name: file, size: 9, bounds, base: [0, 0, 0] }, ...extra });
test('brought-in models are seats by their name, at a believable height, with the hips inside them', () => {
  for (const [name, bounds, kind, file] of [['Wooden Chair 02', [0.5, 0.95, 0.5], 'chair'], ['', [1.6, 0.9, 0.6], 'bench', 'park_bench.glb'], ['Old couch', [2, 0.9, 0.9], 'sofa'], ['Bar stool', [0.4, 0.75, 0.4], 'stool'], [undefined, [0.6, 0.45, 0.6], 'stool', 'ottoman_01.glb']]) {
    const item = model(name, bounds, {}, file), s = seatOf(item);
    assert.equal(s?.kind, kind, `${name} ${file}`);
    s.spots.forEach((p, i) => { assert.ok(p.y > 0.3 && p.y <= bounds[1] + 1e-9, `${kind} seat height ${p.y}`); const at = seatAt(item, i); assert.ok(Math.abs(at.hips[0]) <= bounds[0] / 2 && Math.abs(at.hips[1]) <= bounds[2] / 2, `${kind} hips ${at.hips}`); });
  }
  const long = seatOf(model('bench', [2.4, 0.9, 0.6])).spots;
  assert.ok(long.length >= 3 && long.every((p, i) => !i || p.x - long[i - 1].x >= 0.5), 'room for several on a long bench');
  assert.ok(Math.abs(seatOf(model('chair', [0.5, 0.95, 0.5], { scale: 2 }))?.spots[0].y - 0.47) < 0.01, 'a doubled chair still has a chair-high seat');
});

test('a model that is a toy, too big, stands in for a person, or is not named as a seat is not one', () => {
  for (const [say, item] of [['toy', model('chair', [0.1, 0.2, 0.1])], ['shrunk', model('chair', [0.5, 0.9, 0.5], { scale: 0.2 })], ['tall', model('chair', [1, 4, 1])], ['chair lift', model('chair lift', [10, 3, 4])],
    ['with a stand', model('chair', [0.5, 0.9, 0.5], { stand: 'p' })], ['a lamp', model('Lamp', [0.5, 0.9, 0.5])], ['no bounds', { id: 'm', kind: 'model', position: [0, 0, 0], name: 'chair', model: {} }]]) assert.equal(seatOf(item), null, say);
});

test('a name that only contains the letters of a seat is not a seat', () => {
  for (const name of ['Workbench', 'Benchmark crate', 'Seattle tower']) assert.equal(seatOf(model(name, [1, 1.5, 0.7])), null, name);
});

test('free places: taken by others, not by oneself; the seats a person uses', () => {
  let w = applyOperations(createWorld('w'), [{ op: 'add_cast', id: 'a', kind: 'person', position: [0, 0, 3] }, { op: 'add_cast', id: 'b', kind: 'person', position: [1, 0, 3] }, { op: 'add_item', layer: 'build', id: 'bench-1', kind: 'bench', position: [0, 0, 0] }, { op: 'add_item', layer: 'build', id: 'tree-1', kind: 'tree', position: [4, 0, 0] }]);
  assert.equal(freeSeats(w, 'a').length, 2);
  w = applyOperations(w, [{ op: 'act_person', id: 'a', acts: [{ do: 'sit', at: 0, on: 'bench-1', spot: 1 }] }], { internal: true });
  assert.deepEqual(freeSeats(w, 'b').map((s) => [s.id, s.spot]), [['bench-1', 0]]);
  assert.equal(freeSeats(w, 'a').length, 2);
  assert.deepEqual(Object.keys(seatsUsed(w, w.layers.cast.items[0].acts)), ['bench-1 1']);
  assert.equal(seatsUsed(w, [{ do: 'sit', at: 0, on: 'gone' }]), null); assert.equal(seatsUsed(w, []), null); assert.equal(seatItem(w, 'nope'), null);
  assert.equal(seatWords('barber_chair')[0], 'barber chair');
});

test('what is named to sit on', () => {
  for (const [words, want] of [['sits down on the old bench', 'old bench'], ['sits on a chair', 'chair'], ['takes a seat at the table', 'table'], ['sits in the armchair quietly', 'armchair'], ['sits on the nearest bench', 'bench'],
    ['sits', null], ['sits down', null], ['sits on the floor', null], ['sits on the ground', null]]) assert.equal(seatNamed(words), want, words);
});
