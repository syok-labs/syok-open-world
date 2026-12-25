// Building with friends: ordering, permissions and per-person Undo (src/livelink.mjs). Two real editor apps, messages passed by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditorApp } from '../src/editor/app.mjs';
import { createOwnerLink, createGuestLink, diffWorld, applyChanges, takeBack, invert, fingerprint, OWNER_ONLY, VIEW_ONLY } from '../src/livelink.mjs';
import { fragmentToWorld } from '../src/share.mjs';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';

const item = (id, x = 0) => ({ op: 'add_item', layer: 'build', id, kind: 'house', position: [x, 0, 0], size: [2, 2, 2] });
const ids = (app, layer = 'build') => app.nlStore().getWorld().layers[layer].items.map((i) => i.id);
const has = (app, id) => ids(app).includes(id);
const world = (app) => app.nlStore().getWorld();

// Owner and guests with a queue between them, so a test decides when a message arrives.
function room(guestCount = 1) {
  const owner = createEditorApp({});
  const toOwner = [], toGuest = new Map(), notes = [], guests = [];
  let time = 0;                     // the owner page's clock, moved by hand: an ask for the world that is waiting is answered once nothing else is queued
  const timers = [];
  const olink = createOwnerLink({ base: () => owner.liveBase(), send: (m, to) => { for (const g of guests) if (!to || to === g.id) toGuest.get(g.id).push(JSON.parse(JSON.stringify(m))); },
    now: () => time, later: (fn, ms) => timers.push({ fn, at: time + ms }) });
  owner.setLiveLink(olink);
  const flush = () => {
    for (let n = 0; n < 1000; n++) {
      const g = guests.find((x) => toGuest.get(x.id).length);
      if (toOwner.length) { const [id, m] = toOwner.shift(); olink.receive(id, m); } else if (g) g.link.receive(toGuest.get(g.id).shift()); else if (timers.length) { const t = timers.shift(); time = t.at; t.fn(); } else return;
    }
    throw new Error('messages never settle');
  };
  for (let i = 1; i <= guestCount; i++) {
    const id = 'g' + i, app = createEditorApp({});
    toGuest.set(id, []);
    const link = createGuestLink({ base: () => app.liveBase(), send: (m) => toOwner.push([id, JSON.parse(JSON.stringify(m))]), note: (t) => notes.push([id, t]), leave: () => { app.setLiveLink(null); notes.push([id, 'left']); } });
    guests.push({ id, app, link });
    olink.join(id, 'Friend ' + i);
    app.setLiveLink(link);
    link.hello();
  }
  flush();
  return { owner, olink, guests, flush, notes, toOwner, toGuest };
}
const matches = (r) => { for (const g of r.guests) assert.equal(fingerprint(world(g.app)), fingerprint(world(r.owner)), g.id + ' matches the owner'); };

test('a guest gets the world, and changes from both sides reach both in one order', () => {
  const r = room(2), [a, b] = r.guests;
  matches(r);
  assert.equal(a.app.nlStore().apply([item('from-a', 30)]) && has(a.app, 'from-a'), false, 'a guest waits for the owner before showing its change');
  r.owner.nlStore().apply([item('from-owner', 40)]);
  b.app.nlStore().apply([item('from-b', 50)]);
  r.flush();
  for (const x of ['from-a', 'from-owner', 'from-b']) assert.ok(has(r.owner, x) && has(a.app, x) && has(b.app, x), x);
  assert.deepEqual(ids(a.app), ids(r.owner));
  assert.deepEqual(ids(b.app), ids(r.owner));
  matches(r);
});

test('the owner checks every guest operation: owner-only, unknown and oversized proposals are refused and change nothing', () => {
  const r = room(), [a] = r.guests, before = fingerprint(world(r.owner));
  const raw = (ops) => { r.olink.receive('g1', { k: 'propose', rid: 1, ops }); r.flush(); };
  raw([{ op: 'set_bible', bible: { characters: [], locations: [], style: 'x' } }]);
  raw([{ op: 'set_take', id: 'cam-1', keyframes: [] }]);
  raw([{ op: 'no_such_op' }]);
  raw([item('ok'), { op: 'load_map' }]);
  raw(Array.from({ length: 51 }, (_, i) => item('n' + i)));
  raw('nope');
  assert.equal(fingerprint(world(r.owner)), before);
  const said = r.notes.filter((n) => n[0] === 'g1').map((n) => n[1]);
  assert.equal(said.length, 6);
  assert.equal(said[0], OWNER_ONLY);
  assert.equal(said[1], OWNER_ONLY);
  assert.match(said[2], /unknown operation/);
  assert.equal(said[3], OWNER_ONLY);
  assert.equal(a.app.setLook('x', 'top', '#000000').ok, false, 'an owner-only tool says so on the guest page');
});

test('view only is enforced by the owner page, not only by the guest page; a removed guest is ignored', () => {
  const r = room(), [a] = r.guests;
  r.olink.setEdit('g1', false); r.flush();
  assert.equal(a.app.removeSelected().ok, false);
  assert.throws(() => a.app.nlStore().apply([item('z')]), new RegExp(VIEW_ONLY.replace('.', '\\.')));
  r.olink.receive('g1', { k: 'propose', rid: 9, ops: [item('sneaky')] });
  r.olink.receive('g1', { k: 'undo', rid: 10 });
  r.flush();
  assert.equal(has(r.owner, 'sneaky'), false);
  assert.equal(r.notes.filter((n) => n[1] === VIEW_ONLY).length >= 2, true);
  r.olink.setEdit('g1', true); r.flush();
  a.app.nlStore().apply([item('again')]); r.flush();
  assert.ok(has(r.owner, 'again'));
  r.olink.leave('g1');
  r.olink.receive('g1', { k: 'propose', rid: 11, ops: [item('after-removal')] });
  assert.equal(has(r.owner, 'after-removal'), false);
  assert.equal(r.olink.people().length, 0);
});

test('Undo is per person and never undoes another person\'s change', () => {
  const r = room(2), [a, b] = r.guests;
  a.app.nlStore().apply([item('a-house', 30)]); r.flush();
  r.owner.nlStore().apply([item('o-house', 40)]); r.flush();
  b.app.nlStore().apply([item('b-house', 50)]); r.flush();
  assert.equal(a.app.canUndo(), true);
  assert.equal(a.app.undo(), true); r.flush();
  assert.deepEqual([has(r.owner, 'a-house'), has(r.owner, 'o-house'), has(r.owner, 'b-house')], [false, true, true]);
  matches(r);
  assert.equal(a.app.canUndo(), false);
  assert.equal(a.app.canRedo(), true);
  assert.equal(r.owner.undo(), true); r.flush();
  assert.deepEqual([has(r.owner, 'o-house'), has(r.owner, 'b-house')], [false, true]);
  assert.equal(r.owner.canUndo(), false, 'the owner has nothing left of their own, even though a guest does');
  assert.equal(a.app.redo(), true); r.flush();
  assert.ok(has(r.owner, 'a-house'));
  matches(r);
});

test('Undo leaves alone what somebody else has since changed or built on', () => {
  const r = room(), [a] = r.guests;
  r.owner.nlStore().apply([item('shared', 30)]); r.flush();
  a.app.nlStore().apply([{ op: 'move_item', layer: 'build', id: 'shared', position: [31, 0, 0] }]); r.flush();
  r.owner.undo(); r.flush();                                    // the owner's add was changed by the guest: nothing to take back
  assert.ok(has(r.owner, 'shared'));
  a.app.nlStore().apply([{ op: 'add_cast', id: 'p-new', kind: 'person', position: [0, 0, 0] }]); r.flush();
  r.owner.nlStore().apply([{ op: 'add_camera', id: 'cam-follow', keyframes: [{ t: 0, position: [0, 2, 5], target: [0, 1, 0], focalLength: 35 }] }]); r.flush();
  r.owner.nlStore().apply([{ op: 'set_cut_list', cuts: [{ camera: 'cam-follow', start: 0, end: 5 }], duration: 5 }]); r.flush();
  assert.ok(world(r.owner).layers.cast.items.some((i) => i.id === 'p-new'));
  matches(r);
});

test('takeBack refuses to remove something that is now referred to', () => {
  const w0 = createWorld('t');
  const add = applyOperations(w0, [{ op: 'add_camera', id: 'cam-1', keyframes: [{ t: 0, position: [0, 2, 5], target: [0, 1, 0], focalLength: 35 }] }]);
  const cut = applyOperations(add, [{ op: 'set_cut_list', cuts: [{ camera: 'cam-1', start: 0, end: 5 }], duration: 5 }]);
  const r = takeBack(cut, invert(diffWorld(w0, add)));
  assert.equal(r.ok, false);
  assert.match(r.error, /now uses "cam-1"/);
  assert.deepEqual(applyChanges(w0, diffWorld(w0, cut)), cut, 'a difference applied gives the other world');
});

test('a brush stroke or slider drag is one Undo step for the person who made it', () => {
  const r = room(), [a] = r.guests;
  a.app.beginGroup();
  a.app.nlStore().apply([item('s1', 30)]);
  a.app.nlStore().apply([item('s2', 33)]);
  a.app.endGroup();
  r.flush();
  a.app.undo(); r.flush();
  assert.deepEqual([has(r.owner, 's1'), has(r.owner, 's2')], [false, false]);
});

test('a lost message is noticed and the guest asks for the world again', () => {
  const r = room(), [a] = r.guests;
  r.owner.nlStore().apply([item('lost', 30)]);
  r.toGuest.get('g1').length = 0;                               // the message never arrives
  r.owner.nlStore().apply([item('next', 40)]);
  r.flush();
  assert.ok(has(a.app, 'lost') && has(a.app, 'next'));
  matches(r);
});

test('opening another world: the owner\'s goes to the guests, a guest\'s leaves the room', () => {
  const r = room(2), [a, b] = r.guests;
  r.owner.newFromTemplate(r.owner.template()); r.owner.nlStore().apply([item('fresh', 30)]); r.flush();
  assert.ok(has(a.app, 'fresh'));
  matches(r);
  b.app.newFromTemplate(b.app.template());
  assert.ok(r.notes.some((n) => n[0] === 'g2' && n[1] === 'left'));
});

test('what crosses the wire is the world, operations and names: no key, token or account field', () => {
  const r = room();
  const seen = [];
  const o = createOwnerLink({ base: () => r.owner.liveBase(), send: (m) => seen.push(m) });
  o.join('g1', 'x'.repeat(80)); o.receive('g1', { k: 'hello' });
  const welcome = seen.find((m) => m.k === 'welcome');
  assert.deepEqual(Object.keys(welcome).sort(), ['h', 'k', 'seq', 'world', 'you']);
  assert.equal(welcome.you.name.length, 24);
  assert.equal(fragmentToWorld(welcome.world, { remix: false }).format, 'syok-open-world');
  assert.doesNotMatch(JSON.stringify(seen), /token|bearer|apikey|api_key|workers\.dev|@/i);
});
