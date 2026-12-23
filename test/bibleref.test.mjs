import test from 'node:test';
import assert from 'node:assert/strict';
import { readReference, checkReferences, normalizeReferences, addReference, sniffImage, bytesToBase64, MAX_REFERENCES, MAX_REF_IMAGE_BYTES, MAX_REF_TEXT_BYTES, MAX_REF_TOTAL, MAX_REF_NAME } from '../src/bibleref.mjs';
import { checkBible, normalizeBible, emptyBible, mergeImport, bibleSize } from '../src/bible.mjs';
import { validateWorld, saveWorld, loadWorld, createWorld } from '../src/world.mjs';

const enc = (s) => new TextEncoder().encode(s);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]);
const GIF = enc('GIF89a\u0001\u0000\u0001\u0000\u0000\u0000');
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);
const pad = (b, n) => { const o = new Uint8Array(n); o.set(b); return o; };

test('text files: .txt, .md, .markdown, .fountain are read as plain text with control characters removed', () => {
  for (const name of ['notes.txt', 'a.md', 'B.MARKDOWN', 'scene.fountain']) {
    const r = readReference({ name, type: '', bytes: enc('Hello\r\nworld\u0000'.replace('\u0000', '\u200b') + '\n\n\n\nEnd\u202e') });
    assert.equal(r.ok, true, name);
    assert.deepEqual(r.ref, { name, kind: 'text', text: 'Hello\nworld\n\nEnd' });
  }
  assert.equal(readReference({ name: 'x', type: 'text/plain', bytes: enc('hi') }).ok, true, 'mime text/plain is enough');
});
test('refused with a plain message: binary text, bad UTF-8, empty, too big, wrong type, pdf, svg, an executable named .txt', () => {
  const no = (input, re) => { const r = readReference(input); assert.equal(r.ok, false); assert.match(r.message, re); };
  no({ name: 'a.txt', bytes: Uint8Array.from([104, 0, 105]) }, /binary/);
  no({ name: 'a.txt', bytes: Uint8Array.from([0xff, 0xfe, 0xfd]) }, /UTF-8/);
  no({ name: 'a.txt', bytes: new Uint8Array(0) }, /empty/);
  no({ name: 'a.txt', bytes: enc('   \n  ') }, /no readable text/);
  no({ name: 'a.txt', bytes: new Uint8Array(MAX_REF_TEXT_BYTES + 1).fill(97) }, /too big/);
  no({ name: 'a.pdf', type: 'application/pdf', bytes: enc('%PDF-1.4 text') }, /PDF and Word/);
  no({ name: 'a.docx', bytes: enc('PK') }, /only plain text/);
  no({ name: 'a.svg', type: 'image/svg+xml', bytes: enc('<svg onload="alert(1)"></svg>') }, /only plain text/);
  no({ name: 'a.exe', bytes: enc('MZ') }, /only plain text/);
  no({ name: 'x.png', bytes: pad(PNG, MAX_REF_IMAGE_BYTES + 1) }, /too big/);
  for (const bad of [null, undefined, {}, { name: 'a.txt' }, { name: 'a.txt', bytes: 'text' }]) assert.equal(readReference(bad).ok, false);
});
test('images: PNG, JPEG, GIF and WebP are recognised by their first bytes, not by their name; a text file renamed .png is not an image', () => {
  assert.deepEqual([PNG, JPG, GIF, WEBP].map(sniffImage), ['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
  for (const [b, mime] of [[PNG, 'image/png'], [JPG, 'image/jpeg'], [GIF, 'image/gif'], [WEBP, 'image/webp']]) {
    const r = readReference({ name: 'ref.bin', type: 'application/octet-stream', bytes: b });
    assert.equal(r.ok, true); assert.equal(r.ref.kind, 'image'); assert.equal(r.ref.mime, mime); assert.equal(r.ref.data, bytesToBase64(b));
  }
  const fake = readReference({ name: 'cat.png', type: 'image/png', bytes: enc('this is not an image at all') });
  assert.equal(fake.ok, false);
  assert.equal(readReference({ name: 'cat.png', type: 'image/png', bytes: PNG.buffer.slice(0) }).ok, true, 'an ArrayBuffer works too');
});
test('file names lose any path and control characters and are capped', () => {
  const r = readReference({ name: 'C:\\Users\\me\\..\\notes\u202e.txt', bytes: enc('hi') });
  assert.equal(r.ref.name, 'notes.txt');
  assert.equal(readReference({ name: 'a'.repeat(200) + '.txt', bytes: enc('hi') }).ref.name.length, MAX_REF_NAME);
  assert.equal(readReference({ name: '', type: 'text/plain', bytes: enc('hi') }).ref.name, 'reference');
});
test('checkReferences: accepts what readReference makes and rejects every hand-made violation', () => {
  const t = { id: 'r1', name: 'a.txt', kind: 'text', text: 'hi' }, i = { id: 'r2', name: 'a.png', kind: 'image', mime: 'image/png', data: bytesToBase64(PNG) };
  assert.equal(checkReferences([t, i]), null);
  const bad = [
    [{ ...t, extra: 1 }, /unknown field/], [{ ...t, id: 'a b' }, /id must be/], [{ ...t, name: '' }, /needs a name/], [{ ...t, name: 'a\u0001' }, /control/],
    [{ ...t, text: '' }, /text must be text/], [{ ...t, text: 'a\u0000b' }, /control/], [{ ...t, text: 'x'.repeat(MAX_REF_TEXT_BYTES + 1) }, /longer than/], [{ ...t, kind: 'script' }, /kind must be/],
    [{ ...i, mime: 'image/svg+xml' }, /image type/], [{ ...i, data: 'AAAA!' }, /base64/], [{ ...i, data: bytesToBase64(JPG) }, /not a real image\/png/], [{ ...i, data: 'A'.repeat(MAX_REF_IMAGE_BYTES) }, /base64|too big|not a real/],
    [{ ...i, text: 'x' }, /unknown field/], [{ ...t, mime: 'image/png' }, /unknown field/], ['str', /not an object/], [null, /not an object/],
  ];
  for (const [item, re] of bad) assert.match(checkReferences([item]) ?? 'accepted', re, JSON.stringify(item).slice(0, 60));
  assert.match(checkReferences([t, { ...i, id: 'r1' }]), /used twice/);
  assert.match(checkReferences('no'), /must be a list/);
  assert.match(checkReferences(Array.from({ length: MAX_REFERENCES + 1 }, (_, n) => ({ ...t, id: 'r' + n }))), /at most/);
  const big = Array.from({ length: 7 }, (_, n) => ({ id: 'b' + n, name: 'b.txt', kind: 'text', text: 'x'.repeat(MAX_REF_TEXT_BYTES) }));
  assert.ok(7 * MAX_REF_TEXT_BYTES > MAX_REF_TOTAL); assert.match(checkReferences(big), /too big together/);
});
test('addReference: ids are given, caps hold, the old list is never changed, an error read passes its message through', () => {
  const a = addReference([], readReference({ name: 'a.txt', bytes: enc('one') }));
  assert.equal(a.ok, true); assert.deepEqual(a.references, [{ id: 'r1', name: 'a.txt', kind: 'text', text: 'one' }]);
  const b = addReference(a.references, readReference({ name: 'b.png', bytes: PNG }));
  assert.deepEqual(b.references.map((r) => r.id), ['r1', 'r2']); assert.equal(a.references.length, 1);
  const bad = addReference(a.references, readReference({ name: 'a.exe', bytes: enc('x') }));
  assert.equal(bad.ok, false); assert.equal(bad.references, a.references); assert.match(bad.message, /only plain text/);
  let list = [];
  for (let n = 0; n < MAX_REFERENCES; n++) list = addReference(list, readReference({ name: `n${n}.txt`, bytes: enc('t' + n) })).references;
  assert.equal(list.length, MAX_REFERENCES);
  assert.match(addReference(list, readReference({ name: 'z.txt', bytes: enc('z') })).message, /at most 10/);
  const heavy = addReference([], readReference({ name: 'h.txt', bytes: new Uint8Array(MAX_REF_TEXT_BYTES).fill(97) })).references;
  let more = heavy; for (let n = 0; n < 5; n++) more = addReference(more, readReference({ name: `h${n}.txt`, bytes: new Uint8Array(MAX_REF_TEXT_BYTES).fill(98) })).references;
  assert.equal(more.length, Math.floor(MAX_REF_TOTAL / MAX_REF_TEXT_BYTES), 'the total cap stops the list');
});
test('the Bible: references are optional, an old Bible is unchanged, and they pass through normalize, check, merge and size', () => {
  assert.deepEqual(emptyBible(), { characters: [], locations: [], style: '' });
  assert.ok(!('references' in normalizeBible({ characters: [{ name: 'A' }] })));
  const r = addReference([], readReference({ name: 'a.md', bytes: enc('# Look\nwarm') })).references;
  const b = normalizeBible({ characters: [{ id: 'r1', name: 'Anna' }], references: r });
  assert.equal(b.references[0].id, 'r2', 'a reference never takes an id a character already has');
  assert.equal(checkBible(b), null);
  assert.deepEqual(normalizeBible(b), b, 'normalizing twice changes nothing');
  assert.equal(bibleSize(b), 2);
  assert.deepEqual(mergeImport(b, { characters: ['Bob'], locations: [] }).bible.references, b.references);
  assert.match(checkBible({ characters: [{ id: 'a', name: 'A' }], locations: [], style: '', references: [{ id: 'a', name: 'x', kind: 'text', text: 'y' }] }), /used twice/);
  assert.match(checkBible({ ...emptyBible(), references: 'x' }), /list/);
  assert.equal(normalizeBible({ references: [{ name: 'e.svg', kind: 'image', mime: 'image/svg+xml', data: 'AAAA' }, { name: 'ok', kind: 'text', text: 'a\u0000b' }, 5, null] }).references.map((x) => x.text).join('|'), 'ab');
});
test('a world file with references round trips; a hand-edited world with a fake image or an oversized reference is refused on load', () => {
  const w = createWorld('T');
  w.bible = normalizeBible({ references: [readReference({ name: 'a.txt', bytes: enc('hello') }).ref, readReference({ name: 'p.png', bytes: PNG }).ref] });
  assert.deepEqual(validateWorld(w), []);
  assert.deepEqual(loadWorld(saveWorld(w)).bible, w.bible);
  const fake = structuredClone(w); fake.bible.references[1].data = bytesToBase64(enc('<svg onload=alert(1)>....'));
  assert.ok(validateWorld(fake).some((e) => /not a real image/.test(e)));
  assert.throws(() => loadWorld(JSON.stringify(fake)));
  const huge = structuredClone(w); huge.bible.references[0].text = 'x'.repeat(MAX_REF_TEXT_BYTES + 1);
  assert.ok(validateWorld(huge).length > 0);
});
