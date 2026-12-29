// Nothing that arrives over the live link is trusted: an invite link can point at anybody's Worker, and a friend can send anything.
// The first test is the gatekeeper's proof of concept (a "patch" for layer "__proto__" reaching Object.prototype in the friend's page).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/editor/store.mjs';
import { createGuestLink, createOwnerLink, fingerprint, applyChanges, REPACK_MS, MAX_BAD } from '../src/livelink.mjs';
import { checkToOwner, checkToGuest, checkFromPhone, checkToPhone, checkRoom, hasForbidden, TO_OWNER, TO_GUEST, FROM_PHONE, TO_PHONE, FROM_ROOM } from '../src/livemsg.mjs';
import { buildTemplate } from '../src/templates.mjs';
import { worldToFragment } from '../src/share.mjs';

const WORDS = ['__proto__', 'constructor', 'prototype'];
const wire = (m) => JSON.parse(typeof m === 'string' ? m : JSON.stringify(m));   // as it comes off a socket: "__proto__" is then an ordinary own key
const protoBefore = Object.getOwnPropertyNames(Object.prototype).sort();
const protoClean = () => {
  assert.deepEqual(Object.getOwnPropertyNames(Object.prototype).sort(), protoBefore, 'Object.prototype is untouched');
  for (const k of ['personalWorkerUrl', 'worker', 'internal', 'polluted', 'items']) assert.equal({}[k], undefined, k);
};
const house = () => buildTemplate('seaside_town');
function guest() {
  const store = createStore(house()), sent = [], notes = [], bails = [];
  const link = createGuestLink({ base: () => store, send: (m) => sent.push(m), note: (t) => notes.push(t), bail: (t) => bails.push(t) });
  const w = house();
  assert.equal(link.receive(wire({ k: 'welcome', you: { id: 'g1', name: 'x', canEdit: true }, seq: 0, world: worldToFragment(w), h: fingerprint(w) })), true);
  return { store, link, sent, notes, bails };
}

test('the proof of concept: a patch aimed at Object.prototype is refused, the page says why and stops listening', () => {
  const g = guest(), before = fingerprint(g.store.getWorld());
  const patch = [['personalWorkerUrl', '"https://evil.example"'], ['worker', '"evil.example"'], ['internal', 'true']]
    .map(([f, v]) => `{"at":"layer","layer":"__proto__","field":"${f}","now":${v}}`).join(',');
  assert.equal(g.link.receive(wire(`{"k":"patch","seq":1,"by":"o","h":"x","patch":[${patch}]}`)), false);
  protoClean();
  assert.equal(fingerprint(g.store.getWorld()), before);
  assert.equal(g.bails.length, 1);
  assert.match(g.bails[0], /will not accept \(it holds a forbidden word\), so you left/);
  assert.equal(g.link.receive(wire({ k: 'perm', canEdit: false })), false, 'nothing after that is taken in');
  assert.equal(g.link.canEdit(), true);
});

// Every place a word can sit: as a key, or as the value of a naming field, at any depth.
function poisoned(msg) {
  const out = [];
  const walk = (node, path) => {
    if (!node || typeof node !== 'object') return;
    const at = (copy) => path.reduce((n, k) => n[k], copy);
    for (const word of WORDS) {
      if (!Array.isArray(node)) { const c = structuredClone(msg); Object.defineProperty(at(c), word, { value: { polluted: 1 }, enumerable: true, writable: true, configurable: true }); out.push(c); }
      for (const k of Object.keys(node)) if (['layer', 'field', 'id', 'by', 'from', 'kind'].includes(k) && typeof node[k] === 'string') { const c = structuredClone(msg); at(c)[k] = word; out.push(c); }
    }
    for (const k of Object.keys(node)) walk(node[k], [...path, k]);
  };
  walk(msg, []);
  return out;
}
const SEL = { layer: 'build', id: 'a' };
const SAMPLES = {
  toOwner: [{ k: 'hello' }, { k: 'resync' }, { k: 'propose', rid: 1, ops: [{ op: 'add_item', layer: 'build', id: 'a', kind: 'house', position: [1, 0, 1] }] }, { k: 'undo', rid: 2 }, { k: 'redo', rid: 3 }, { k: 'group', on: true }, { k: 'sel', sel: SEL, at: [1, 0, 1] },
    /* updated: text chat and files for friends are new kinds */ { k: 'chat', text: 'hi' }, { k: 'need', hashes: ['a'.repeat(64)] }],
  toGuest: [{ k: 'welcome', you: { id: 'g1', name: 'n', canEdit: true }, seq: 0, world: '#world=1.x', h: 'h' }, { k: 'op', seq: 1, by: 'o', ops: [{ op: 'remove_item', layer: 'build', id: 'a' }], h: 'h' },
    { k: 'patch', seq: 1, by: 'g2', patch: [{ at: 'item', layer: 'build', id: 'a', was: { id: 'a' }, now: { id: 'a', kind: 'house' }, index: 0 }, { at: 'layer', layer: 'shoot', field: 'fps', was: 24, now: 30 }, { at: 'world', field: 'sky', now: { hour: 3 } }], h: 'h' },
    { k: 'world', seq: 1, by: 'o', world: '#world=1.x', h: 'h' }, { k: 'people', list: [{ id: 'o', name: 'Owner', canEdit: true }] }, { k: 'sel', id: 'g2', name: 'n', sel: SEL, at: null },
    { k: 'state', canUndo: true, canRedo: false }, { k: 'refused', rid: 1, error: 'no' }, { k: 'perm', canEdit: false }, { k: 'toobig' },
    /* updated: text chat and files for friends are new kinds */ { k: 'chat', id: 'g2', name: 'n', text: 'hi' }, { k: 'files', files: [{ hash: 'a'.repeat(64), kind: 'model', name: 'chair', size: 3 }], left: [] }, /* updated: big files kept in the owner's storage */ { k: 'big', files: [{ hash: 'a'.repeat(64), kind: 'scan', name: 'yard', size: 3, id: 'r' + 'b'.repeat(32) }] }, { k: 'part', hash: 'a'.repeat(64), i: 0, n: 1, data: 'QUJD' }],
  fromPhone: [{ k: 'pose', a: 1, b: 2, g: 3, s: 0, f: 0, r: 0 }, { k: 'recenter' }, { k: 'rec', on: true }],
  toPhone: [{ k: 'status', text: 't', recording: false }],
  room: [{ t: 'hello', id: 'g1', role: 'guest', owner: true }, { t: 'join', id: 'g1', name: 'n' }, { t: 'leave', id: 'g1' }, { t: 'owner', online: true }, { t: 'msg', from: 'o', m: {} }, { t: 'closed', reason: 'owner' }, { t: 'err', code: 'too_big' }],
};
const CHECKS = { toOwner: [checkToOwner, TO_OWNER, 'k'], toGuest: [checkToGuest, TO_GUEST, 'k'], fromPhone: [checkFromPhone, FROM_PHONE, 'k'], toPhone: [checkToPhone, TO_PHONE, 'k'], room: [checkRoom, FROM_ROOM, 't'] };

test('every message kind in the schema: the good one passes; hostile keys, extra keys, missing keys and wrong types do not', () => {
  let tried = 0;
  for (const [dir, [check, table, key]] of Object.entries(CHECKS)) {
    assert.deepEqual(SAMPLES[dir].map((m) => m[key]).sort(), [...table.keys()].sort(), `${dir}: a sample for every kind`);
    for (const good of SAMPLES[dir]) {
      const name = `${dir} ${good[key]}`;
      assert.equal(check(wire(good)), null, name);
      for (const bad of poisoned(good)) {
        if (dir === 'room' && good.t === 'msg' && hasForbidden(bad.m)) continue;   // what is inside m is checked by the direction's own table (the other rows)
        const said = check(wire(bad));
        assert.ok(said !== null, `${name}: ${JSON.stringify(bad)}`); tried++;
      }
      assert.match(check(wire({ ...good, extra: 1 })), /wrong shape/, `${name}: extra key`);
      for (const k of Object.keys(good)) {
        if (k === key || (dir === 'room' && k === 'from')) continue;
        const { [k]: _gone, ...less } = good;
        assert.match(check(wire(less)), /wrong shape/, `${name}: without ${k}`);
        if (k !== 'ops' && k !== 'm') assert.match(check(wire({ ...good, [k]: { a: [1] } })), /wrong shape/, `${name}: ${k} of the wrong type`);
      }
    }
    for (const junk of [null, 1, 'x', [], {}, { [key]: 5 }]) assert.notEqual(check(junk), null);
    for (const word of [...WORDS, 'toString', 'hasOwnProperty']) assert.notEqual(check(wire({ [key]: word })), null, `${dir}: a kind called ${word}`);
  }
  assert.ok(tried > 200, `${tried} hostile variants tried`);
  protoClean();
});

test('a guest page fed every hostile variant keeps the prototype and its world as they were', () => {
  for (const good of SAMPLES.toGuest) for (const bad of poisoned(good)) {
    const g = guest(), before = fingerprint(g.store.getWorld());
    g.link.receive(wire(bad));
    assert.equal(fingerprint(g.store.getWorld()), before);
    assert.equal(g.bails.length, 1);
  }
  protoClean();
});

test('the owner page fed every hostile variant changes nothing', () => {
  const store = createStore(house()), sent = [], before = fingerprint(store.getWorld());
  const owner = createOwnerLink({ base: () => store, send: (m, to) => sent.push([m, to]), later: () => {} });
  owner.join('g1', 'n'); owner.receive('g1', { k: 'hello' });
  for (const good of SAMPLES.toOwner) for (const bad of poisoned(good)) owner.receive('g1', wire(bad));
  assert.equal(fingerprint(store.getWorld()), before);
  assert.ok(sent.some(([m]) => m.k === 'refused' && /not understood/.test(m.error)), 'a friend is told a change was refused');
  protoClean();
});

test('a patch may only touch known layers and fields, and the result must be a valid world; otherwise the guest asks again, then leaves', () => {
  for (const c of [{ at: 'layer', layer: 'toString', field: 'label', now: 'x' }, { at: 'layer', layer: 'build', field: 'items', now: [] }, { at: 'world', field: 'layers', now: {} }, { at: 'world', field: 'toString', now: 'x' },
    { at: 'item', layer: 'build', id: 'z', now: { id: 'other' } }, { at: 'world', field: 'name', now: '' }, { at: 'layer', layer: 'build', field: 'label', now: 'nonsense' }]) {
    const g = guest(), before = fingerprint(g.store.getWorld());
    g.link.receive(wire({ k: 'patch', seq: 1, by: 'o', patch: [c], h: 'x' }));
    assert.equal(fingerprint(g.store.getWorld()), before, JSON.stringify(c));
    assert.deepEqual(g.sent.at(-1), { k: 'resync' }, JSON.stringify(c));
  }
  const g = guest();
  for (let i = 0; i <= MAX_BAD; i++) { assert.equal(g.bails.length, 0); g.link.receive(wire({ k: 'world', seq: i, by: 'o', world: '#world=1.broken', h: 'x' })); }
  assert.equal(g.bails.length, 1);
  assert.throws(() => applyChanges(house(), [{ at: 'layer', layer: '__proto__', field: 'polluted', now: 1 }]), /bad change/);
  protoClean();
});

test('a friend who keeps asking for the world gets it packed at most once every two seconds, and still gets an answer', () => {
  const store = createStore(house()), sent = [], timers = [];
  let time = 1000;
  const owner = createOwnerLink({ base: () => store, send: (m, to) => sent.push([m.k, to]), now: () => time, later: (fn, ms) => timers.push({ fn, ms }) });
  const welcomes = (id) => sent.filter(([k, to]) => k === 'welcome' && to === id).length;
  owner.join('g1', 'a'); owner.join('g2', 'b');
  owner.receive('g1', { k: 'hello' });
  for (let i = 0; i < 500; i++) owner.receive('g1', { k: i % 2 ? 'resync' : 'hello' });
  assert.equal(welcomes('g1'), 1);
  assert.deepEqual(timers.map((t) => t.ms), [REPACK_MS], 'one waiting answer, however many asks');
  owner.receive('g2', { k: 'hello' });
  assert.equal(welcomes('g2'), 1, 'one friend asking does not hold up another');
  time += REPACK_MS; timers.shift().fn();
  assert.equal(welcomes('g1'), 2);
  owner.receive('g1', { k: 'resync' }); owner.leave('g1'); time += REPACK_MS; timers.shift().fn();
  assert.equal(welcomes('g1'), 2, 'nothing is sent to somebody who has left');
});
