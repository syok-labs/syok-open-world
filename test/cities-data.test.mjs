import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildCities, compactRow, skipReason, toModule, MAX_ALTERNATES } from '../scripts/build-cities.mjs';
import { parseGeonames, parseCompactCities, searchCities, normalise } from '../src/cities.mjs';

const rd = (u) => readFileSync(new URL(u, import.meta.url), 'utf8');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const sample = rd('./fixtures/cities15000-sample.txt');                 // 449 verbatim rows of the real source file
const sampleLines = sample.split('\n').filter(Boolean);
const tsv = rd('../site/data/cities15000.tsv'), js = rd('../site/data/cities15000.js'), doc = rd('../docs/cities-data.md');
const docNum = (re) => Number(re.exec(doc)[1]);
const shippedById = new Map(tsv.split('\n').filter(Boolean).map((l) => [l.split('\t')[0], l]));

test('sample fixture: the source rows are real, all pass the parser, and exactly one is a duplicate marker that is skipped', () => {
  assert.equal(sampleLines.length, 449);
  assert.ok(sampleLines.every((l) => l.split('\t').length === 19));
  const { cities, errors } = parseGeonames(sample);
  assert.equal(errors.length, 0); assert.equal(cities.length, 449);
  const { tsv: t, stats } = buildCities(sample);
  assert.deepEqual({ ...stats, skipped: stats.skipped.map((s) => s.id) }, { sourceRows: 449, parsedOk: 449, written: 448, skipped: ['7259466'] });
  assert.equal(t.split('\n').filter(Boolean).length, 448);
  assert.ok(t.endsWith('\n') && !t.includes('\r'));
});
test('every sample row is filtered exactly: same id, name, ascii name, lat, lon, country, population; alternates are an ordered subset of the source', () => {
  for (const line of sampleLines) {
    const f = line.split('\t');
    if (skipReason(f)) continue;
    const c = compactRow(line).split('\t');
    assert.equal(c.length, 8, f[0]);
    assert.deepEqual([c[0], c[1], c[2], c[4], c[5], c[6], c[7]], [f[0], f[1], f[2], f[4], f[5], f[8], f[14]], f[0]);
    const alts = c[3] === '' ? [] : c[3].split(','), src = f[3].split(',');
    assert.ok(alts.length <= MAX_ALTERNATES, f[0]);
    let at = -1;
    for (const a of alts) { const i = src.indexOf(a, at + 1); assert.ok(i > at, `${f[0]}: ${a} is not in source order`); at = i; }
    assert.equal(new Set([normalise(f[1]), normalise(f[2]), ...alts.map(normalise)]).size, 2 + alts.length - (normalise(f[1]) === normalise(f[2]) ? 1 : 0), `${f[0]}: repeated name kept`);
    assert.ok(!/[\/\t]|https?:/i.test(c[3]), f[0] + ': slash or address in alternates');
  }
});
test('alternate-name rules on made-up rows: repeats, empty items, slashes and addresses dropped, at most six kept, order kept', () => {
  const row = (alt) => ['1', 'Zürich', 'Zurich', alt, '47.3', '8.5', '', '', 'CH', '', '', '', '', '', '400000'].join('\t');
  assert.equal(compactRow(row('Zurich,ZÜRICH,,Zuerich,a/b,http://x.example,Turicum,Tigurum,Zurigo,Curych,Cirih,Zyrich')).split('\t')[3], 'Zuerich,Turicum,Tigurum,Zurigo,Curych,Cirih');
  assert.equal(compactRow(row('')).split('\t')[3], '');
  assert.ok(skipReason(['7', 'Redford DUPLICATE OF https://x.example/1', 'Redford DUPLICATE OF https://x.example/1']));
  assert.equal(skipReason(['7', 'Redford', 'Redford']), null);
});
test('build refuses a source with a row the parser rejects, rather than shipping it', () => {
  assert.throws(() => buildCities('1\tA\tA\t\t95\t10\t\t\tXX\t\t\t\t\t\t5\n'), /rejects/);
});
test('shipped tsv: rows for every sample id equal the filter of the source row; skipped id is absent; no header, 8 columns, sorted as the source', () => {
  for (const line of sampleLines) {
    const f = line.split('\t');
    if (skipReason(f)) assert.ok(!shippedById.has(f[0]), 'skipped row shipped: ' + f[0]);
    else assert.equal(shippedById.get(f[0]), compactRow(line), f[0]);
  }
  const rows = [...shippedById.values()];
  assert.ok(rows.every((r) => r.split('\t').length === 8));
  assert.ok(!/^geonameid/.test(tsv));
  assert.equal(shippedById.size, tsv.split('\n').filter(Boolean).length, 'duplicate ids');
});
test('shipped tsv: exact row count from the doc, every row parses with the page parser, size under 4 MB, no web address anywhere', () => {
  const written = docNum(/Rows written: (\d+)/), sourceRows = docNum(/Source rows: (\d+)/);
  assert.equal(sourceRows, 34304); assert.equal(written, 34303); assert.match(doc, /Rows skipped: 1 \(id 7259466/);
  const { cities, errors } = parseCompactCities(tsv);
  assert.deepEqual(errors, []);
  assert.equal(cities.length, written);
  assert.ok(statSync(new URL('../site/data/cities15000.tsv', import.meta.url)).size < 4_000_000);
  assert.ok(statSync(new URL('../site/data/cities15000.js', import.meta.url)).size < 4_000_000);
  assert.ok(!/https?:|\/\//.test(tsv) && !/https?:|\/\//.test(js));
});
test('the docs record the SHA-256 of both shipped files and of the source, and the download date and credit', () => {
  assert.ok(doc.includes('`' + sha(tsv) + '`'), 'tsv sha');
  assert.ok(doc.includes('`' + sha(js) + '`'), 'js sha');
  assert.match(doc, /\b[0-9a-f]{64}\b/);
  assert.match(doc, /downloaded 2026-12-22/);
  assert.match(doc, /Creative Commons Attribution 4\.0/);
  assert.ok(doc.includes('GeoNames, CC BY 4.0'));
  assert.equal(docNum(/Source text `cities15000\.txt`: (\d+) bytes/), 8565522);
  assert.ok(doc.includes('3da66a4ca4b349c5cf5c9921001e3d8b14273916f95fcb64f02ccc048e41e5d2') && doc.includes('82ba11b41fefdc7e77f79fe1704388fdacf63138779d0f42acda5fddcae1eb5b'));
});
test('the .js module is exactly the tsv text, dispatched as one event, with no export, fetch or import()', async () => {
  assert.equal(js, toModule(tsv));
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b|import\s*\(|\bexport\b/.test(js.replace(/"syok:cities-loaded".*$/s, '')));
  const got = [];
  const prev = globalThis.dispatchEvent;
  globalThis.dispatchEvent = (e) => { got.push(e); return true; };
  try { await import('../site/data/cities15000.js?once'); } finally { globalThis.dispatchEvent = prev; }
  assert.equal(got.length, 1); assert.equal(got[0].type, 'syok:cities-loaded'); assert.equal(got[0].detail.tsv, tsv);
});
test('compact parser: widens rows the same way, reports a wrong column count with its line number', () => {
  const { cities, errors } = parseCompactCities('1735161\tKuala Lumpur\tKuala Lumpur\tKL,KUL\t3.1412\t101.68653\tMY\t1453975\nbad\trow\n2\tX\tX\t\t99\t1\tXX\t5\n');
  assert.equal(cities.length, 1); assert.equal(cities[0].country, 'MY'); assert.equal(cities[0].population, 1453975); assert.deepEqual(cities[0].keys, ['kuala lumpur', 'kl', 'kul']);
  assert.deepEqual(errors.map((e) => e.line), [2, 3]);
  assert.match(errors[0].reason, /expected 8 tab-separated columns, got 2/); assert.match(errors[1].reason, /latitude/);
  assert.throws(() => parseCompactCities(5), /string/);
});
test('search over the shipped list: Kuala finds Kuala Lumpur first, an alternate name works, accents are ignored', () => {
  const { cities } = parseCompactCities(tsv);
  const r = searchCities(cities, 'Kuala');
  assert.equal(r[0].name, 'Kuala Lumpur'); assert.equal(r[0].country, 'MY'); assert.ok(r.length === 10);
  assert.deepEqual(r.slice(0, 3).map((c) => c.name), ['Kuala Lumpur', 'Kuantan', 'Kuala Terengganu']);   // Kuantan matches through an alternate name
  assert.equal(searchCities(cities, 'zurich')[0].country, 'CH');
  assert.equal(searchCities(cities, 'ZÜRICH')[0].id, searchCities(cities, 'zurich')[0].id);
});
test('FULL SOURCE: rebuilding from the real cities15000.txt gives byte-identical shipped files (runs only when CITIES_SOURCE points at the file)', (t) => {
  const p = process.env.CITIES_SOURCE;
  if (!p || !existsSync(p)) return t.skip('set CITIES_SOURCE=/path/to/cities15000.txt to run');
  const buf = readFileSync(p);
  assert.equal(sha(buf), '3da66a4ca4b349c5cf5c9921001e3d8b14273916f95fcb64f02ccc048e41e5d2', 'not the file the docs describe');
  const { tsv: built, stats } = buildCities(buf.toString('utf8'));
  assert.deepEqual({ r: stats.sourceRows, w: stats.written, s: stats.skipped.length }, { r: 34304, w: 34303, s: 1 });
  assert.equal(built, tsv); assert.equal(toModule(built), js);
});
