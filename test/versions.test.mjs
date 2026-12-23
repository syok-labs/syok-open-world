import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld } from '../src/world.mjs';
import { createVersions, parseVersions, serializeVersions, saveVersion, deleteVersion, restoreVersion, listVersions, diffWorlds, MAX_VERSIONS, MAX_NAME, MAX_WORLD_CHARS, MAX_TOTAL_CHARS, VersionsError } from '../src/versions.mjs';
import { createCamera } from '../src/shoot.mjs';
import { shotsFromWorld, transition, setPrompt, setPick, takeRows, serializeShots, applyKept } from '../src/film.mjs';

const box = (id, position = [0, 0, 0]) => ({ id, kind: 'box', label: 'hand_made', position, size: [1, 1, 1] });
const cam = (id, position = [0, 5, 10]) => ({ ...createCamera({ id, keyframes: [{ t: 0, position, target: [0, 0, 0] }] }), kind: 'camera', label: 'hand_made', position });
const world = (build = [], cams = []) => { const w = createWorld('T'); w.layers.build.items.push(...build); w.layers.shoot.items.push(...cams); return w; };
const throwsCode = (f, code) => assert.throws(f, (e) => e instanceof VersionsError && e.code === code);

test('save, list (newest first) and restore gives back exactly the saved world', () => {
  const w = world([box('a', [1, 2, 3]), box('b')], [cam('c1')]);
  assert.deepEqual(validateWorld(w), []);
  let s = createVersions(); let r = saveVersion(s, w, ' First ', new Date('2026-12-23T10:00:00Z')); s = r.store; assert.equal(r.id, 'v-1');
  r = saveVersion(s, world([box('z')]), 'Second', new Date('2026-12-23T11:00:00Z')); s = r.store;
  assert.deepEqual(listVersions(s).map((v) => [v.id, v.name, v.items]), [['v-2', 'Second', 1], ['v-1', 'First', 3]]);
  w.layers.build.items[0].position[0] = 99;                       // later edits of the live world do not touch the saved copy
  const back = restoreVersion(s, 'v-1');
  assert.equal(back.layers.build.items[0].position[0], 1);
  assert.deepEqual(back, JSON.parse(JSON.stringify(back)));
  back.layers.build.items.length = 0;                            // and a restored copy is a copy
  assert.equal(restoreVersion(s, 'v-1').layers.build.items.length, 2);
  assert.deepEqual(diffWorlds(restoreVersion(s, 'v-1'), restoreVersion(parseVersions(serializeVersions(s)).store, 'v-1')).summary, 'No differences.');
});
test('ids never repeat after a delete; unknown ids fail plainly', () => {
  let s = createVersions();
  for (const n of ['a', 'b', 'c']) s = saveVersion(s, world(), n).store;
  s = deleteVersion(s, 'v-3'); s = saveVersion(s, world(), 'd').store;
  assert.deepEqual(s.versions.map((v) => v.id), ['v-1', 'v-2', 'v-3']);
  throwsCode(() => deleteVersion(s, 'v-9'), 'not_found'); throwsCode(() => restoreVersion(s, 'nope'), 'not_found');
});
test('limits: 20 versions, name length, world size, total size, invalid world', () => {
  let s = createVersions();
  for (let i = 0; i < MAX_VERSIONS; i++) s = saveVersion(s, world(), `v${i}`).store;
  throwsCode(() => saveVersion(s, world(), 'one more'), 'full');
  const one = createVersions();
  throwsCode(() => saveVersion(one, world(), ''), 'bad_name'); throwsCode(() => saveVersion(one, world(), '   '), 'bad_name');
  throwsCode(() => saveVersion(one, world(), 'x'.repeat(MAX_NAME + 1)), 'bad_name'); saveVersion(one, world(), 'x'.repeat(MAX_NAME));
  const big = world([{ ...box('big'), note: 'x'.repeat(MAX_WORLD_CHARS) }]);
  throwsCode(() => saveVersion(one, big, 'big'), 'too_big');
  throwsCode(() => saveVersion(one, { format: 'nope' }, 'bad'), 'bad_world');
  // many mid-size worlds hit the total cap before the count cap
  const mid = world([{ ...box('m'), note: 'x'.repeat(MAX_WORLD_CHARS - 2000) }]);
  let t = createVersions(), hit = null;
  for (let i = 0; i < MAX_VERSIONS && !hit; i++) { try { t = saveVersion(t, mid, `m${i}`).store; } catch (e) { hit = e.code; } }
  assert.equal(hit, 'too_big'); assert.ok(serializeVersions(t).length <= MAX_TOTAL_CHARS);
});
test('keys, tokens and expiring links are refused when saving', () => {
  for (const bad of ['oss://bucket/clip.mp4', 'https://x.example/a.mp4?Signature=abc', 'https://x.example/a?X-Amz-Signature=1', 'syk_abcdefghijkl', 'sk-abcdefghijklmnopqrstuv', 'Bearer abcdefghijklmnopqrstuvwxyz', 'https://x/?access_token=1'])
    throwsCode(() => saveVersion(createVersions(), world([{ ...box('a'), note: bad }]), 'n'), 'secret');
});
test('stored text: round trip, then corrupt or hostile data is ignored without throwing', () => {
  let s = createVersions(); s = saveVersion(s, world([box('a')]), 'one').store; s = saveVersion(s, world(), 'two').store;
  const text = serializeVersions(s), back = parseVersions(text);
  assert.deepEqual(back.store, s); assert.equal(back.ignored, 0); assert.equal(back.damaged, false);
  assert.equal(serializeVersions(createVersions()), null);
  for (const raw of [null, undefined, '']) assert.deepEqual(parseVersions(raw), { store: createVersions(), ignored: 0, damaged: false });
  for (const raw of ['{not json', '[]', 'null', '"x"', '{"format":"other"}', JSON.stringify({ format: 'syok-open-world-versions', version: 2, versions: [] }), JSON.stringify({ format: 'syok-open-world-versions', version: 1, versions: 'x' }), 'x'.repeat(MAX_TOTAL_CHARS + 1), 42]) {
    const r = parseVersions(raw); assert.equal(r.damaged, true, String(raw).slice(0, 30)); assert.deepEqual(r.store, createVersions());
  }
  const d = JSON.parse(text), good = d.versions[0];
  d.versions = [good, null, 5, 'x', [], { ...good, id: '__proto__' }, { ...good, id: 'v-1' }, { ...good, id: 'v-5', name: '' }, { ...good, id: 'v-6', savedAt: 'yesterday' }, { ...good, id: 'v-7', world: { format: 'x' } },
    { ...good, id: 'v-8', world: world([{ ...box('k'), note: 'oss://x' }]) }, { ...good, id: 'v-9', world: world([{ ...box('k'), note: 'x'.repeat(MAX_WORLD_CHARS) }]) }, d.versions[1]];
  const r = parseVersions(JSON.stringify(d));
  assert.deepEqual(r.store.versions.map((v) => v.id), ['v-1', 'v-2']); assert.equal(r.ignored, 11);
  d.versions = Array.from({ length: 30 }, (_, i) => ({ ...good, id: `v-${i + 1}` }));
  assert.equal(parseVersions(JSON.stringify(d)).store.versions.length, MAX_VERSIONS);
  assert.equal(({}).polluted, undefined);
});
test('diff counts objects added, removed, moved, edited and cameras changed', () => {
  const a = world([box('keep'), box('gone'), box('mv', [0, 0, 0]), box('ed')], [cam('c1'), cam('c2'), cam('c3')]);
  const b = world([box('keep'), box('mv', [5, 0, 0]), { ...box('ed'), colour: 'red' }, box('new1'), box('new2')], [cam('c1'), cam('c2', [9, 9, 9]), cam('c4')]);
  const d = diffWorlds(a, b);
  assert.deepEqual({ ...d, summary: undefined }, { added: 2, removed: 1, moved: 1, edited: 1, camerasAdded: 1, camerasRemoved: 1, camerasChanged: 1, nameChanged: false, summary: undefined });
  assert.equal(d.summary, '2 objects added; 1 object removed; 1 object moved; 1 object edited; cameras: 1 added, 1 removed, 1 changed');
  assert.equal(diffWorlds(a, a).summary, 'No differences.');
  assert.equal(diffWorlds(world(), { ...world(), name: 'Other' }).summary, 'world renamed');
  const rev = diffWorlds(b, a); assert.equal(rev.added, 1); assert.equal(rev.removed, 2);   // reversed: what was added is now removed
  assert.equal(diffWorlds(world([box('m', [1, 1, 1])]), world([box('m', [1, 1, 1 + 1e-9])])).summary, 'No differences.');
});

// ---- takes (src/film.mjs extension) ----
const fw = () => ({ layers: { shoot: { duration: 10, items: [{ id: 'cam-a', kind: 'camera', name: 'A' }, { id: 'cam-b', kind: 'camera', name: 'B' }], cuts: [] } } });
const twoTakes = () => { const [a, b] = shotsFromWorld(fw()); const s = transition(setPrompt(transition(setPrompt(a, 'Rain on a street'), 'make_draft'), 'Rain, wider'.length ? 'Rain on a street' : ''), 'retake'); return [transition(setPrompt(s, 'Rain, wider'), 'make_draft'), b]; };
test('takes keep draft number, engine, prompt and status; the pick is one of them', () => {
  const [a] = twoTakes();
  assert.deepEqual(takeRows(a).map((t) => [t.n, t.engine, t.prompt, t.status, t.picked]), [[1, 'wan21-vace-modal', 'Rain on a street', 'retaken', false], [2, 'wan21-vace-modal', 'Rain, wider', 'draft', false]]);
  const p = setPick(a, 1); assert.equal(takeRows(p)[0].picked, true); assert.equal(takeRows(p)[1].picked, false);
  assert.equal(setPick(p, null).pick, undefined);
  for (const bad of [0, 3, 1.5, '1', NaN]) assert.throws(() => setPick(a, bad), /no take/);
});
test('takes and the pick come back after a reload; links, keys and tokens are not in the text', () => {
  const w = fw(); const [a, b] = twoTakes(); const picked = setPick(a, 2); picked.takes[0].url = 'https://x/y.mp4?Signature=abc'; picked.takeLog[0].token = 'secret';
  const text = serializeShots(w, [picked, b]);
  assert.ok(!/oss:|https|Signature|secret|token|url/i.test(text));
  const r = applyKept(text, w, shotsFromWorld(w));
  assert.deepEqual(takeRows(r.shots[0]), takeRows(picked)); assert.equal(r.shots[0].pick, 2);
  assert.equal(r.shots[1].takeLog, undefined);
});
test('bad take history or pick in stored text is ignored; the rest of the shot still comes back', () => {
  const w = fw(), [a, b] = twoTakes(), good = JSON.parse(serializeShots(w, [setPick(a, 1), b]));
  const load = (mut) => { const d = structuredClone(good); mut(d); return applyKept(JSON.stringify(d), w, shotsFromWorld(w)).shots[0]; };
  for (const [name, mut] of [['pick 0', (d) => { d.picks['cam-a'] = 0; }], ['pick past takes', (d) => { d.picks['cam-a'] = 3; }], ['pick text', (d) => { d.picks['cam-a'] = '1'; }], ['picks array', (d) => { d.picks = [1]; }]]) {
    const s = load(mut); assert.equal(s.pick, undefined, name); assert.equal(s.takes.length, 2, name);
  }
  for (const [name, mut] of [['short log', (d) => { d.log['cam-a'].length = 1; }], ['bad engine', (d) => { d.log['cam-a'][0].engine = 'x'; }], ['bad n', (d) => { d.log['cam-a'][1].n = 5; }], ['long prompt', (d) => { d.log['cam-a'][0].prompt = 'x'.repeat(501); }], ['not array', (d) => { d.log['cam-a'] = {}; }], ['proto key', (d) => { d.log = JSON.parse('{"__proto__":[]}'); }]]) {
    const s = load(mut); assert.equal(s.takeLog, undefined, name); assert.equal(s.takes.length, 2, name); assert.deepEqual(takeRows(s).map((t) => t.prompt), ['', ''], name);
  }
});
