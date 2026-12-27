import test from 'node:test';
import assert from 'node:assert/strict';
import { STYLES, WALLS, LIMITS, checkRoom, layoutRoom, shellItems, roomItems, furnishRoomOp, defaultOpenings, openingsFor, FURNITURE_KINDS } from '../src/interiors.mjs';
import { KINDS, HIDDEN_KINDS, kindDef, buildKind, clampParams, BOUND } from '../src/kinds.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations, checkOperation, OP_NAMES } from '../src/ops.mjs';
import { buildPrompt } from '../src/words.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';

const room = (style, width, depth, extra = {}) => ({ width, depth, height: 2.6, style, ...defaultOpenings({ width }), ...extra });
const CASES = [];
for (const style of STYLES) for (const [w, d] of [[3, 3], [4, 3.5], [5, 4], [6, 6], [8, 5], [2.5, 2.5], [12, 9]]) {
  CASES.push([`${style} ${w}x${d} door south, window north`, room(style, w, d)]);
  CASES.push([`${style} ${w}x${d} door west + east, windows north + south`, room(style, w, d, { doors: [{ wall: 'west', offset: d / 2 }, { wall: 'east', offset: 0.9 }], windows: [{ wall: 'north', offset: w / 2 }, { wall: 'south', offset: w - 1 }] })]);
  for (const [dw, ww] of [['north', 'south'], ['east', 'west'], ['west', 'east'], ['south', 'north']]) CASES.push([`${style} ${w}x${d} door ${dw}, window ${ww} (chosen walls)`, room(style, w, d, openingsFor({ width: w, depth: d }, { doorWall: dw, windowWall: ww }))]);
  CASES.push([`${style} ${w}x${d} no openings`, room(style, w, d, { doors: [], windows: [] })]);
}
// Real footprint of a placed piece, taken from the parts of the kind itself (not from the layout code's own table).
function rectOf(it) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of buildKind(it.kind, it.params)) { x0 = Math.min(x0, p.offset[0] - p.size[0] / 2); x1 = Math.max(x1, p.offset[0] + p.size[0] / 2); z0 = Math.min(z0, p.offset[2] - p.size[2] / 2); z1 = Math.max(z1, p.offset[2] + p.size[2] / 2); }
  const a = it.rotationY * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), xs = [], zs = [];
  for (const [x, z] of [[x0, z0], [x0, z1], [x1, z0], [x1, z1]]) { xs.push(it.position[0] + x * c + z * s); zs.push(it.position[2] - x * s + z * c); }
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), top: Math.max(...buildKind(it.kind, it.params).map((p) => p.offset[1] + p.size[1] / 2)) };
}
const overlap = (a, b, m = 0) => a.x0 < b.x1 + m && a.x1 > b.x0 - m && a.z0 < b.z1 + m && a.z1 > b.z0 - m;
const wallPoint = (r, wall, along, inside) => (wall === 'north' ? [-r.width / 2 + along, -r.depth / 2 + inside] : wall === 'south' ? [-r.width / 2 + along, r.depth / 2 - inside]
  : wall === 'west' ? [-r.width / 2 + inside, -r.depth / 2 + along] : [r.width / 2 - inside, -r.depth / 2 + along]);
const strip = (r, wall, a, b, depth) => { const p = wallPoint(r, wall, a, 0), q = wallPoint(r, wall, b, depth); return { x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), z0: Math.min(p[1], q[1]), z1: Math.max(p[1], q[1]) }; };

for (const [name, r] of CASES) {
  test(`layout ${name}: inside the room, no two pieces overlap (0.04 m gap), doors clear, windows not blocked`, () => {
    assert.equal(checkRoom(r), null);
    const { items, skipped } = layoutRoom(r);
    assert.ok(Array.isArray(skipped));
    const rects = items.map((it) => ({ it, rc: rectOf(it) }));
    for (const { it, rc } of rects) {
      assert.ok(FURNITURE_KINDS.includes(it.kind), `${it.kind} is a furniture kind`);
      assert.ok(rc.x0 >= -r.width / 2 + 0.1 && rc.x1 <= r.width / 2 - 0.1 && rc.z0 >= -r.depth / 2 + 0.1 && rc.z1 <= r.depth / 2 - 0.1, `${it.role} inside walls`);
      for (const d of r.doors) assert.ok(!overlap(rc, strip(r, d.wall, d.offset - (d.width ?? 1) / 2 - 0.2, d.offset + (d.width ?? 1) / 2 + 0.2, 1.1)), `${it.role} blocks the ${d.wall} door`);
      for (const w of r.windows) if (rc.top > 0.9) assert.ok(!overlap(rc, strip(r, w.wall, w.offset - (w.width ?? 1.2) / 2, w.offset + (w.width ?? 1.2) / 2, 0.45)), `${it.role} stands in front of the ${w.wall} window`);
    }
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) assert.ok(!overlap(rects[i].rc, rects[j].rc, 0.04), `${rects[i].it.role} touches ${rects[j].it.role}`);
  });
}
test('every style places at least a few pieces in a normal room, and says why when it skips one', () => {
  for (const style of STYLES) { const { items, skipped } = layoutRoom(room(style, 5, 4)); assert.ok(items.length >= 3, `${style}: ${items.length}`); assert.equal(skipped.length, 0, JSON.stringify(skipped)); }
  const tiny = layoutRoom(room('living', 2.5, 2.5));
  assert.ok(tiny.skipped.length > 0 && tiny.skipped.every((s) => s.role && s.kind && s.reason));
});
test('the furniture table matches the real size of every furniture kind (so the no-overlap check means something)', () => {
  for (const k of FURNITURE_KINDS) assert.ok(HIDDEN_KINDS[k] && !KINDS[k], k);
  for (const style of STYLES) for (const it of layoutRoom(room(style, 6, 5)).items) {
    const rc = rectOf({ ...it, rotationY: 0, position: [0, 0, 0] });
    const [w, d] = { bed: (p) => [p.width, p.length], sofa: (p) => [p.width, p.depth], table: (p) => [p.width, p.depth], chair: (p) => [p.size, p.size], desk: (p) => [p.width, p.depth], shelf: (p) => [p.width, p.depth], counter: (p) => [p.length, p.depth] }[it.kind](it.params);
    assert.ok(Math.abs((rc.x1 - rc.x0) - w) < 1e-9 && Math.abs((rc.z1 - rc.z0) - d) < 1e-9, `${it.kind} footprint`);
  }
});
test('deterministic: the same room gives byte-identical layouts and ops, and a copy of the input changes nothing', () => {
  for (const [, r] of CASES.slice(0, 40)) {
    const copy = structuredClone(r), a = JSON.stringify(layoutRoom(r)), b = JSON.stringify(layoutRoom(copy));
    assert.equal(a, b);
    assert.deepEqual(r, copy);
    assert.equal(JSON.stringify(roomItems(r, 'room-1', [3, 0, 4])), JSON.stringify(roomItems(copy, 'room-1', [3, 0, 4])));
  }
});
test('walls leave a gap at each door; doors and windows sit on their walls; only existing kinds are used', () => {
  const r = room('living', 5, 4);
  const shell = shellItems(r);
  assert.deepEqual([...new Set(shell.map((s) => s.kind))].sort(), ['door', 'wall', 'window_frame']);
  const south = shell.filter((s) => s.kind === 'wall' && s.position[2] === 2);
  assert.equal(south.length, 2);
  const covered = south.reduce((n, s) => n + s.params.length, 0);
  assert.ok(Math.abs(covered - (5 - 1)) < 1e-6, `south wall covers ${covered}`);
  const door = shell.find((s) => s.kind === 'door');
  assert.deepEqual(door.position, [0, 0, 2]);
  assert.equal(shell.filter((s) => s.kind === 'wall').length, 5);
  for (const it of roomItems(r, 'a').items) assert.ok(kindDef(it.kind), it.kind);
});
test('bad input is refused with a plain reason', () => {
  const bad = [
    [null, /object/], [[], /object/], [{ ...room('living', 5, 4), style: 'garage' }, /style/], [{ ...room('living', 5, 4), width: 1 }, /width must be between/],
    [{ ...room('living', 5, 4), depth: 'x' }, /depth must be a finite/], [{ ...room('living', 5, 4), height: NaN }, /height/], [{ ...room('living', 5, 4), width: 999 }, /between/],
    [{ ...room('living', 5, 4), extra: 1 }, /no field "extra"/], [{ ...room('living', 5, 4), doors: 'x' }, /lists/],
    [room('living', 5, 4, { doors: [{ wall: 'up', offset: 1 }] }), /wall must be one of/], [room('living', 5, 4, { doors: [{ wall: 'south', offset: 'a' }] }), /offset/],
    [room('living', 5, 4, { doors: [{ wall: 'south', offset: 0.2 }] }), /does not fit/], [room('living', 5, 4, { doors: [{ wall: 'south', offset: 4.9 }] }), /does not fit/],
    [room('living', 5, 4, { doors: [{ wall: 'east', offset: 3.9 }] }), /does not fit/],
    [room('living', 5, 4, { doors: [{ wall: 'south', offset: 2, width: 5 }] }), /width must be between/],
    [room('living', 5, 4, { doors: [{ wall: 'south', offset: 2 }, { wall: 'south', offset: 2.5 }] }), /touches/],
    [room('living', 5, 4, { doors: [{ wall: 'north', offset: 2 }], windows: [{ wall: 'north', offset: 2 }] }), /touches/],
    [room('living', 5, 4, { doors: [{ wall: 'south', offset: 2, hinge: 'left' }] }), /no field "hinge"/],
    [room('living', 5, 4, { doors: Array.from({ length: 5 }, (_, i) => ({ wall: 'west', offset: 1 + i * 0.5 })) }), /at most/],
    [room('living', 5, 4, { windows: Array.from({ length: 7 }, () => ({ wall: 'north', offset: 2 })) }), /at most/],
  ];
  for (const [r, re] of bad) { assert.match(checkRoom(r) ?? '', re); assert.throws(() => layoutRoom(r), re); }
  assert.throws(() => furnishRoomOp(room('living', 5, 4), 'Bad Prefix'), /prefix/);
  assert.equal(LIMITS.doors, 4); assert.equal(WALLS.length, 4);
});
test('furnish_room is an internal operation: refused without internal, not in OP_NAMES, so the words feature never offers it; the prompt stays under its cap', () => {
  const op = furnishRoomOp(room('bedroom', 4, 3.5), 'room-1');
  assert.match(checkOperation(op), /unknown operation "furnish_room"/);
  assert.equal(checkOperation(op, { internal: true }), null);
  assert.ok(!OP_NAMES.includes('furnish_room'));
  const sys = buildPrompt('x', createWorld('w'))[0].content;
  assert.ok(!sys.includes('furnish_room') && !sys.includes('sofa') && !sys.includes('counter'));
  assert.ok(sys.length < 4200, `system prompt ${sys.length}`);
});
test('furnish_room: checked fields, result passes the world validator, ids unique, nothing changed in the input world', () => {
  const w = createWorld('t'), before = JSON.stringify(w);
  for (const bad of [{ ...furnishRoomOp(room('living', 5, 4), 'r'), extra: 1 }, { ...furnishRoomOp(room('living', 5, 4), 'r'), origin: [1, 2] }, { ...furnishRoomOp(room('living', 5, 4), 'r'), prefix: 'R R' }, { ...furnishRoomOp(room('living', 5, 4), 'r'), room: { ...room('living', 5, 4), style: 'x' } }])
    assert.throws(() => applyOperations(w, [bad], { internal: true }), /operation 0: bad fields for "furnish_room"/);
  const out = applyOperations(w, [furnishRoomOp(room('kitchen', 5, 5), 'k1', [10, 0, -4]), furnishRoomOp(room('office', 4, 3), 'o1', [30, 0, 0])], { internal: true });
  assert.deepEqual(validateWorld(out), []);
  const ids = out.layers.build.items.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(out.layers.build.items.every((i) => kindDef(i.kind) && i.label === 'hand_made'));
  assert.ok(out.layers.build.items.some((i) => i.kind === 'counter' && i.position[0] > 5));
  assert.equal(JSON.stringify(w), before);
  assert.throws(() => applyOperations(out, [furnishRoomOp(room('kitchen', 5, 5), 'k1')], { internal: true }), /id "k1-1" exists/);
});
test('the editor app applies it as ONE undo step and undo restores the world exactly', () => {
  const app = createEditorApp({ adapter: memoryAdapter() }); app.newFromTemplate('village');
  const was = JSON.stringify(app.nlStore().getWorld());
  const r = app.furnishRoom(furnishRoomOp(room('living', 5, 4), 'room-1', [40, 0, 0]));
  assert.equal(r.ok, true, r.message);
  assert.match(r.message, /living room/);
  assert.notEqual(JSON.stringify(app.nlStore().getWorld()), was);
  assert.ok(app.getScene().meshes.some((m) => m.id === 'room-1-1'));
  assert.ok(app.undo());
  assert.equal(JSON.stringify(app.nlStore().getWorld()), was);
  assert.equal(app.furnishRoom({ op: 'set_sky' }).ok, false);
  assert.equal(app.furnishRoom(null).ok, false);
});

for (const name of FURNITURE_KINDS) {
  test(`furniture kind ${name}: defaults, min, max and junk params are finite, above the floor and in the kinds bound`, () => {
    const k = kindDef(name);
    for (const [label, v] of [['defaults', null], ['min', (s) => s.min], ['max', (s) => s.max], ['huge', () => 1e9], ['negative', () => -1e9], ['NaN', () => NaN], ['string', () => 'abc']]) {
      const params = v ? Object.fromEntries(k.params.map((s) => [s.name, v(s)])) : undefined;
      const parts = buildKind(name, params);
      assert.ok(parts.length > 0);
      for (const p of parts) {
        assert.ok(p.size.every((n) => Number.isFinite(n) && n >= 0) && p.offset.every(Number.isFinite) && /^#[0-9a-f]{6}$/i.test(p.colour), `${name} ${label}`);
        assert.ok(Math.abs(p.offset[0]) + p.size[0] / 2 <= BOUND.x && Math.abs(p.offset[2]) + p.size[2] / 2 <= BOUND.z && p.offset[1] - p.size[1] / 2 >= -1e-9 && p.offset[1] + p.size[1] / 2 <= BOUND.yMax, `${name} ${label} bound`);
      }
    }
    assert.deepEqual(buildKind(name), buildKind(name));
    assert.equal(clampParams(name, { [k.params[0].name]: 1e9 })[k.params[0].name], k.params[0].max);
  });
}

// ---- the door and the window can go on any of the four walls ----
test('openingsFor: the default is door south, window north, the same as defaultOpenings', () => {
  assert.deepEqual(openingsFor({ width: 5, depth: 4 }), defaultOpenings({ width: 5 }));
});
test('openingsFor: every wall for the door and for the window gives a valid room with the opening on the chosen wall and in the middle of it', () => {
  for (const dw of WALLS) for (const ww of WALLS) for (const style of STYLES) {
    const base = { width: 6, depth: 5, height: 2.6, style }, o = openingsFor(base, { doorWall: dw, windowWall: ww }), r = { ...base, ...o };
    assert.equal(checkRoom(r), null, `${style} door ${dw} window ${ww}`);
    assert.equal(o.doors[0].wall, dw); assert.equal(o.windows[0].wall, ww);
    const len = (w) => (w === 'north' || w === 'south' ? 6 : 5);
    assert.equal(o.doors[0].offset, dw === ww ? Math.round(len(dw) * 300) / 1000 : len(dw) / 2);
    assert.equal(o.windows[0].offset, dw === ww ? Math.round(len(ww) * 700) / 1000 : len(ww) / 2);
    const { items } = layoutRoom(r), shell = shellItems(r);
    assert.ok(shell.some((it) => it.role === `door ${dw}` && it.kind === 'door'), 'door item on its wall');
    assert.ok(shell.some((it) => it.role === `window ${ww}` && it.kind === 'window_frame'), 'window item on its wall');
    assert.deepEqual(layoutRoom(r), layoutRoom(structuredClone(r)), 'same input, same layout');
    assert.ok(items.length > 0);
  }
});
test('openingsFor: the door and window sit where the wall is: door west puts the door item on the west edge (x = -width/2), window east on x = +width/2', () => {
  const base = { width: 6, depth: 5, height: 2.6, style: 'living' }, r = { ...base, ...openingsFor(base, { doorWall: 'west', windowWall: 'east' }) };
  const shell = shellItems(r);
  assert.equal(shell.find((it) => it.role === 'door west').position[0], -3);
  // updated: why: a window is now a pane on each face of the 0.2 m wall (0.11 m from its line), or the wall hid the glass
  assert.equal(shell.find((it) => it.role === 'window east').position[0], 2.89);
  assert.equal(shell.find((it) => it.role === 'window east outside').position[0], 3.11);
});
test('openingsFor: a wall that is not one of the four is refused in plain words, for the door and for the window', () => {
  for (const bad of ['up', 'South', '', null, 3, ['north']]) {
    assert.throws(() => openingsFor({ width: 5, depth: 4 }, { doorWall: bad }), /door wall must be one of north, east, south, west/, String(bad));
    assert.throws(() => openingsFor({ width: 5, depth: 4 }, { windowWall: bad }), /window wall must be one of north, east, south, west/, String(bad));
  }
  assert.throws(() => openingsFor({ width: 5 }), /width and a depth/);
});
test('furnish_room refuses an opening on a wall that does not exist, and an opening that does not fit the chosen wall', () => {
  const base = { width: 5, depth: 4, height: 2.6, style: 'living' };
  const op = (extra) => ({ ...furnishRoomOp({ ...base, ...openingsFor(base) }, 'r'), room: { ...base, ...extra } });
  assert.throws(() => applyOperations(createWorld('t'), [op({ doors: [{ wall: 'up', offset: 2 }] })], { internal: true }), /operation 0: bad fields for "furnish_room"[^]*wall must be one of north, east, south, west/);
  assert.throws(() => applyOperations(createWorld('t'), [op({ windows: [{ wall: 'west', offset: 3.9 }] })], { internal: true }), /does not fit on the west wall \(4 m long\)/);
  // the same wall for both: door at 30%, window at 70% fits a 5 m wall, and fails on the smallest room with a plain reason
  assert.equal(checkRoom({ ...base, ...openingsFor(base, { doorWall: 'north', windowWall: 'north' }) }), null);
  const tiny = { width: 2.5, depth: 2.5, height: 2.6, style: 'office' };
  assert.match(checkRoom({ ...tiny, ...openingsFor(tiny, { doorWall: 'north', windowWall: 'north' }) }), /touches door 0 on the north wall/);
  const out = applyOperations(createWorld('t'), [{ ...furnishRoomOp({ ...base, ...openingsFor(base, { doorWall: 'east', windowWall: 'west' }) }, 'rw') }], { internal: true });
  assert.deepEqual(validateWorld(out), []);
  const ri = roomItems({ ...base, ...openingsFor(base, { doorWall: 'east', windowWall: 'west' }) }, 'rw').items;
  assert.ok(ri.some((i) => i.role === 'door east' && i.position[0] === 2.5) && ri.some((i) => i.role === 'window west' && i.position[0] === -2.39));   // updated: why: the pane stands proud of the wall
  assert.ok(out.layers.build.items.some((i) => i.id === 'rw-1'));
});
