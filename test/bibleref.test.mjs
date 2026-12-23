import test from 'node:test';
import assert from 'node:assert/strict';
import { readReference, readDocumentReference, acceptExtracted, documentKind, checkDocx, refFileLimit, REF_ACCEPT, MAX_REF_DOC_BYTES, MAX_DOC_PAGES, MAX_DOCX_ENTRIES, MAX_REF_FILE, checkReferences, normalizeReferences, addReference, sniffImage, bytesToBase64, MAX_REFERENCES, MAX_REF_IMAGE_BYTES, MAX_REF_TEXT_BYTES, MAX_REF_TOTAL, MAX_REF_NAME } from '../src/bibleref.mjs';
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
  no({ name: 'a.pdf', type: 'application/pdf', bytes: enc('%PDF-1.4 text') }, /readDocumentReference/);   // PDF and .docx go through readDocumentReference, never through readReference
  no({ name: 'a.doc', bytes: enc('\xd0\xcf\x11\xe0 old word') }, /\.doc\) files are not supported/);
  no({ name: 'a.docx', bytes: enc('PK') }, /not a real Word/);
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

// ---- PDF and Word (.docx): the text is extracted in the page by pdf.js / mammoth; this module checks what comes back ----
const PDF = enc('%PDF-1.7\n1 0 obj\n');
// a minimal zip directory with the given parts (stored, no data): enough for checkDocx, which never unzips
function zipOf(parts, { flags = 0, count, eocdAt } = {}) {
  const chunks = []; let off = 0;
  const push = (u8) => { chunks.push(u8); off += u8.length; };
  const cd = [];
  for (const [name, size] of parts) {
    const nb = enc(name), lh = new Uint8Array(30 + nb.length); const dv = new DataView(lh.buffer);
    dv.setUint32(0, 0x04034b50, true); dv.setUint16(26, nb.length, true); lh.set(nb, 30);
    const c = new Uint8Array(46 + nb.length); const cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(8, flags, true); cv.setUint32(24, size, true); cv.setUint16(28, nb.length, true); cv.setUint32(42, off, true); c.set(nb, 46);
    cd.push(c); push(lh);
  }
  const cdOffset = off; let cdSize = 0; for (const c of cd) { push(c); cdSize += c.length; }
  const e = new Uint8Array(22); const ev = new DataView(e.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, count ?? parts.length, true); ev.setUint16(10, count ?? parts.length, true); ev.setUint32(12, cdSize, true); ev.setUint32(16, cdOffset, true);
  push(e);
  const out = new Uint8Array(off); let p = 0; for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}
const DOCX = zipOf([['[Content_Types].xml', 100], ['word/document.xml', 2000]]);
const fakeExtract = (result) => async () => result;

test('PDF and Word are accepted only when the name AND the first bytes agree', () => {
  assert.equal(documentKind({ name: 'a.pdf', bytes: PDF }), 'pdf');
  assert.equal(documentKind({ name: 'A.PDF', bytes: PDF.buffer.slice(0) }), 'pdf');
  assert.equal(documentKind({ name: 'a.docx', bytes: DOCX }), 'docx');
  assert.equal(documentKind({ name: 'a.txt', bytes: PDF }), '', 'a PDF named .txt is not routed to the extractor');
  assert.equal(documentKind({ name: 'a.pdf', bytes: DOCX }), '');
  assert.equal(documentKind({ name: 'a.docx', bytes: PDF }), '');
  assert.equal(documentKind({ name: 'a.zip', bytes: DOCX }), '');
  assert.equal(documentKind({ name: 'a.pdf', bytes: enc('hello world') }), '');
  assert.equal(documentKind({ name: 'a.pdf', bytes: enc('%PDF') }), '', 'too short');
  for (const bad of [null, {}, { name: 'a.pdf' }, { name: 'a.pdf', bytes: 'x' }]) assert.equal(documentKind(bad), '');
  assert.match(REF_ACCEPT, /\.pdf/); assert.match(REF_ACCEPT, /\.docx/); assert.ok(!/svg|\.doc,|\.doc$/.test(REF_ACCEPT));
  assert.equal(refFileLimit('x.pdf'), MAX_REF_DOC_BYTES); assert.equal(refFileLimit('x.DOCX'), MAX_REF_DOC_BYTES);
  assert.equal(refFileLimit('x.txt'), MAX_REF_FILE); assert.equal(refFileLimit('x.png'), MAX_REF_FILE);
});
test('a good extraction becomes an ordinary text reference: cleaned like a text file, same shape, passes checkReferences', async () => {
  const r = await readDocumentReference({ name: 'C:\\docs\\Treatment.pdf', type: 'application/pdf', bytes: PDF }, fakeExtract({ text: 'Title\r\n\u200bA scene\u202e\n\n\n\n\tEnd  ', pages: 3 }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.ref, { name: 'Treatment.pdf', kind: 'text', text: 'Title\nA scene\n\n    End' });
  const add = addReference([], r);
  assert.equal(add.ok, true); assert.equal(checkReferences(add.references), null);
  assert.deepEqual(Object.keys(add.references[0]).sort(), ['id', 'kind', 'name', 'text']);
  const w = await readDocumentReference({ name: 'brief.docx', bytes: DOCX }, async (format, bytes) => { assert.equal(format, 'docx'); assert.ok(bytes instanceof Uint8Array); return { text: 'Hello Word' }; });
  assert.deepEqual(w.ref, { name: 'brief.docx', kind: 'text', text: 'Hello Word' });
  const pdfFormat = []; await readDocumentReference({ name: 'a.pdf', bytes: PDF }, async (f) => { pdfFormat.push(f); return { text: 'x' }; });
  assert.deepEqual(pdfFormat, ['pdf']);
});
test('extraction results are validated: same 100 KB text cap (refused, never cut), no empty text, page cap, wrong shapes, control characters removed', async () => {
  const ok = (text, extra = {}) => acceptExtracted({ name: 'a.pdf', format: 'pdf', text, ...extra });
  assert.equal(ok('x'.repeat(MAX_REF_TEXT_BYTES)).ok, true);
  const big = ok('x'.repeat(MAX_REF_TEXT_BYTES + 1)); assert.equal(big.ok, false); assert.match(big.message, /too much text/);
  assert.equal(ok('x'.repeat(MAX_REF_TEXT_BYTES * 4 + 1)).ok, false);
  assert.equal(ok('', { overLimit: true }).ok, false); assert.match(ok('hi', { overLimit: true }).message, /too much text/);
  assert.match(ok('  \n \u200b ').message, /no selectable text/); assert.match(acceptExtracted({ name: 'a.docx', format: 'docx', text: ' ' }).message, /no readable text/);
  for (const text of [undefined, null, 5, {}, ['a']]) assert.equal(ok(text).ok, false, String(text));
  for (const pages of [0, -1, 1.5, MAX_DOC_PAGES + 1, '3', NaN]) assert.equal(ok('hi', { pages }).ok, false, String(pages));
  assert.equal(ok('hi', { pages: MAX_DOC_PAGES }).ok, true);
  assert.equal(acceptExtracted({ name: 'a.exe', format: 'exe', text: 'hi' }).ok, false);
  assert.equal(acceptExtracted(null).ok, false); assert.equal(acceptExtracted({}).ok, false);
  const ctl = ok('a\u0000b\u0007c\u202ed\u2028e\ufeff'); assert.equal(ctl.ref.text, 'abcde');
  assert.equal(checkReferences([{ id: 'r1', ...ctl.ref }]), null);
});
test('a document that does not fit is refused with a plain message and adds nothing; the total cap still applies', async () => {
  const no = async (input, extract, re) => { const r = await readDocumentReference(input, extract); assert.equal(r.ok, false); assert.match(r.message, re); assert.ok(!/\bError\b|\bstack\b/.test(r.message)); return r; };
  await no({ name: 'a.pdf', bytes: PDF }, fakeExtract({ text: 'x'.repeat(MAX_REF_TEXT_BYTES + 1) }), /too much text/);
  await no({ name: 'a.pdf', bytes: PDF }, fakeExtract({ text: '', pages: 2 }), /no selectable text/);
  await no({ name: 'a.pdf', bytes: PDF }, fakeExtract({ text: 'x', pages: MAX_DOC_PAGES + 1 }), /more than 300 pages/);
  await no({ name: 'a.pdf', bytes: new Uint8Array(0) }, fakeExtract({ text: 'x' }), /empty/);
  await no({ name: 'a.pdf', bytes: pad(PDF, MAX_REF_DOC_BYTES + 1) }, async () => assert.fail('extractor must not run'), /too big/);
  await no({ name: 'a.pdf', bytes: enc('hello, not a pdf') }, async () => assert.fail('extractor must not run'), /not a real PDF/);
  await no({ name: 'a.txt', bytes: PDF }, async () => assert.fail('extractor must not run'), /not a real PDF/);
  await no({ name: 'a.pdf', bytes: PDF }, undefined, /Could not read/);
  await no({ name: 'a.pdf', bytes: null }, fakeExtract({ text: 'x' }), /Could not read/);
  // extractor failures: fixed plain messages, the library's own error text is never shown
  const throws = (e) => async () => { throw e; };
  await no({ name: 'a.pdf', bytes: PDF }, throws(Object.assign(new Error('secret internal detail'), { code: 'password' })), /password-protected/);
  await no({ name: 'a.pdf', bytes: PDF }, throws(Object.assign(new Error('x'), { code: 'too_many_pages' })), /more than 300 pages/);
  await no({ name: 'a.pdf', bytes: PDF }, throws(Object.assign(new Error('x'), { code: 'timeout' })), /took too long/);
  const bad = await no({ name: 'a.pdf', bytes: PDF }, throws(new Error('Invalid PDF structure at /etc/passwd')), /could not be read as a PDF/);
  assert.ok(!/passwd|Invalid/.test(bad.message));
  await no({ name: 'a.docx', bytes: DOCX }, throws('a string'), /could not be read as a Word \(\.docx\) file/);
  // the references cap and the 600,000 character total are the ones of every other reference
  const one = await readDocumentReference({ name: 'a.pdf', bytes: PDF }, fakeExtract({ text: 'y'.repeat(MAX_REF_TEXT_BYTES) }));
  let list = [];
  for (let i = 0; i < 6; i++) { const a = addReference(list, one); assert.equal(a.ok, true, 'attach ' + i); list = a.references; }
  assert.equal(addReference(list, one).ok, false, 'the 7th would pass 600,000 characters');
  assert.equal(checkReferences(list), null);
});
test('checkDocx looks at the zip directory only: refuses a non-zip, no word/document.xml, encrypted parts, zip64, absurd sizes and counts, odd names', () => {
  assert.equal(checkDocx(DOCX), null);
  const bad = (b, re) => { const m = checkDocx(b); assert.ok(m, 'should refuse'); assert.match(m, re); };
  bad(Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8]), /not a valid Word/);
  bad(zipOf([['[Content_Types].xml', 10], ['word/other.xml', 10]]), /not a valid Word/);
  bad(zipOf([['word/document.xml', 10]], { flags: 1 }), /password-protected/);
  bad(zipOf([['word/document.xml', 10]], { count: 0xffff }), /unsupported zip format/);
  bad(zipOf([['word/document.xml', 31000000]]), /too big once unpacked/);
  bad(zipOf([['word/document.xml', 10], ['a.bin', 60000000], ['b.bin', 60000000]]), /too big once unpacked/);
  bad(zipOf([['word/document.xml', 10], ['../evil.xml', 1]]), /not a valid Word/);
  bad(zipOf([['word/document.xml', 10], ['/abs.xml', 1]]), /not a valid Word/);
  bad(zipOf([['word/document.xml', 10], ['a\\b.xml', 1]]), /not a valid Word/);
  bad(zipOf(Array.from({ length: MAX_DOCX_ENTRIES + 1 }, (_, i) => [i === 0 ? 'word/document.xml' : 'p' + i, 1])), /not a valid Word/);
  bad(DOCX.subarray(0, DOCX.length - 5), /not a valid Word/);
  const lying = DOCX.slice(); new DataView(lying.buffer).setUint32(lying.length - 6, 0xfffffff0, true); bad(lying, /not a valid Word/);
  bad(zipOf([['word/document.xml', 10]], { count: 5 }), /not a valid Word/);
  assert.ok(!/word\/document/.test(checkDocx(zipOf([['x', 1]]))), 'message names no part');
});
test('readDocumentReference refuses a .docx whose zip directory is bad before the extractor runs', async () => {
  const r = await readDocumentReference({ name: 'a.docx', bytes: zipOf([['word/document.xml', 100000000]]) }, async () => assert.fail('extractor must not run'));
  assert.equal(r.ok, false); assert.match(r.message, /too big once unpacked/);
  const e = await readDocumentReference({ name: 'a.docx', bytes: Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0, 0]) }, async () => assert.fail('extractor must not run'));
  assert.equal(e.ok, false); assert.match(e.message, /not a valid Word/);
});
test('a world file with a hand-edited reference is still checked on load exactly as before (extracted text is just text)', () => {
  const w = createWorld ? createWorld() : null;
  assert.ok(w);
  const mk = (text) => ({ ...emptyBible(), references: [{ id: 'r1', name: 'a.pdf', kind: 'text', text }] });
  assert.equal(checkBible(mk('fine')), null);
  assert.ok(checkBible(mk('x'.repeat(MAX_REF_TEXT_BYTES + 1))));
  assert.ok(checkBible(mk('bad\u0007control')));
  assert.ok(checkBible({ ...emptyBible(), references: [{ id: 'r1', name: 'a.pdf', kind: 'pdf', text: 'x' }] }), 'there is no stored kind "pdf": extracted files are plain text');
});
