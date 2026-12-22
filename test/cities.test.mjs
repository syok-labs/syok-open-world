import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseGeonames, searchCities, normalise, GEONAMES_CREDIT, COLUMNS, MAX_LIMIT } from '../src/cities.mjs';

const text = readFileSync(new URL('./fixtures/geonames-cities-sample.txt', import.meta.url), 'utf8');
const { cities, errors } = parseGeonames(text);
const names = (r) => r.map((c) => `${c.name}/${c.country}`);

test('credit string names GeoNames and CC BY 4.0; columns follow the readme', () => {
  assert.match(GEONAMES_CREDIT, /GeoNames/); assert.match(GEONAMES_CREDIT, /CC BY 4\.0/);
  assert.equal(COLUMNS.length, 19); assert.equal(COLUMNS[0], 'geonameid'); assert.equal(COLUMNS[14], 'population'); assert.equal(COLUMNS[17], 'timezone');
});
test('fixture parses: 20 cities, no errors, fields in the right columns', () => {
  assert.equal(cities.length, 20); assert.deepEqual(errors, []);
  const kl = cities.find((c) => c.id === 1735161);
  assert.equal(kl.name, 'Kuala Lumpur'); assert.equal(kl.asciiName, 'Kuala Lumpur'); assert.equal(kl.country, 'MY');
  assert.equal(kl.lat, 3.1412); assert.equal(kl.lon, 101.68653); assert.equal(kl.population, 1453975);
  assert.equal(kl.timezone, 'Asia/Kuala_Lumpur'); assert.equal(kl.admin1, '14'); assert.equal(kl.featureCode, 'PPLC');
  const sp = cities.find((c) => c.id === 3448439); assert.equal(sp.lat, -23.5475); assert.equal(sp.lon, -46.63611);
});
test('parser: CRLF, blank lines, bad lines reported with line numbers, good lines kept', () => {
  const good = text.split('\n')[0];
  const bad = [
    'x\ty', // too few columns
    good.replace(/^\d+/, 'abc'), // id
    good.split('\t').map((v, i) => (i === 4 ? '95' : v)).join('\t'), // lat
    good.split('\t').map((v, i) => (i === 5 ? '' : v)).join('\t'), // lon empty
    good.split('\t').map((v, i) => (i === 14 ? '-3' : v)).join('\t'), // population
    good.split('\t').map((v, i) => (i === 1 ? ' ' : v)).join('\t'), // name
  ];
  const r = parseGeonames([good, '', ...bad, good].join('\r\n'));
  assert.equal(r.cities.length, 1); // the second copy is a duplicate id
  assert.deepEqual(r.errors.map((e) => e.line), [3, 4, 5, 6, 7, 8, 9]);
  assert.match(r.errors[0].reason, /columns/); assert.match(r.errors[6].reason, /duplicate/);
  assert.deepEqual(parseGeonames(''), { cities: [], errors: [] });
  assert.throws(() => parseGeonames(null), /string/);
  assert.equal(parseGeonames(good.split('\t').map((v, i) => (i === 14 ? '' : v)).join('\t')).cities[0].population, 0);
});
test('normalise: case, accents, punctuation', () => {
  assert.equal(normalise('São  Paulo'), 'sao paulo');
  assert.equal(normalise('ZÜRICH'), 'zurich'); assert.equal(normalise('Malmö'), 'malmo'); assert.equal(normalise('Québec'), 'quebec');
  assert.equal(normalise("  St.-John's "), 'st john s'); assert.equal(normalise('Straße'), 'strasse'); assert.equal(normalise('Łódź'), 'lodz');
  assert.equal(normalise(undefined), '');
});
test('search: case and accent insensitive prefix', () => {
  assert.deepEqual(names(searchCities(cities, 'kuala')), ['Kuala Lumpur/MY']);
  assert.deepEqual(names(searchCities(cities, 'KUALA LUM')), ['Kuala Lumpur/MY']);
  assert.deepEqual(names(searchCities(cities, 'sao')), ['São Paulo/BR']);
  assert.deepEqual(names(searchCities(cities, 'são p')), ['São Paulo/BR']);
  assert.deepEqual(names(searchCities(cities, 'zur')), ['Zürich/CH']);
  assert.deepEqual(names(searchCities(cities, 'zürich')), ['Zürich/CH']);
  assert.deepEqual(names(searchCities(cities, 'malmo')), ['Malmö/SE']);
  assert.deepEqual(names(searchCities(cities, 'québ')), ['Québec/CA']);
});
test('search: prefix only, not substring', () => {
  assert.deepEqual(searchCities(cities, 'lumpur'), []);
  assert.deepEqual(searchCities(cities, 'aris'), []);
  assert.deepEqual(searchCities(cities, 'zzz'), []);
});
test('search: alternate names match, and non-Latin names too', () => {
  assert.deepEqual(names(searchCities(cities, 'tokio')), ['Tokyo/JP']);
  assert.deepEqual(names(searchCities(cities, 'kelang')), ['Klang/MY']);
  assert.deepEqual(names(searchCities(cities, 'sampa')), ['São Paulo/BR']);
  assert.deepEqual(names(searchCities(cities, '東京')), ['Tokyo/JP']);
  assert.deepEqual(names(searchCities(cities, '吉隆')), ['Kuala Lumpur/MY']);
  assert.deepEqual(names(searchCities(cities, 'penang')), ['George Town/MY']);
});
test('search: ranked by population, then name, then id; duplicates of one name are all returned', () => {
  assert.deepEqual(names(searchCities(cities, 'springfield')), ['Springfield/US', 'Springfield/US', 'Springfield/US']);
  assert.deepEqual(searchCities(cities, 'springfield').map((c) => c.admin1), ['MO', 'MA', 'IL']);
  assert.deepEqual(searchCities(cities, 'london').map((c) => c.country), ['GB', 'CA']);
  assert.deepEqual(searchCities(cities, 'brest').map((c) => c.country), ['BY', 'FR']);
  // k: Kuala Lumpur 1.45M, Klang 0.88M, Kuching 0.33M
  assert.deepEqual(names(searchCities(cities, 'k')), ['Kuala Lumpur/MY', 'Klang/MY', 'Kuching/MY']);
  // m: Montevideo 1.3M ahead of Malmö 0.26M
  assert.deepEqual(names(searchCities(cities, 'm')), ['Montevideo/UY', 'Malmö/SE']);
  // equal populations break on name then id
  const tie = [{ id: 3, name: 'Bb', population: 5, keys: ['bb'] }, { id: 2, name: 'Ba', population: 5, keys: ['ba'] }, { id: 1, name: 'Ba', population: 5, keys: ['ba'] }];
  assert.deepEqual(searchCities(tie, 'b').map((c) => c.id), [1, 2, 3]);
});
test('search: limit is respected and clamped', () => {
  assert.equal(searchCities(cities, 's', { limit: 2 }).length, 2);
  assert.deepEqual(names(searchCities(cities, 's', { limit: 2 })), ['São Paulo/BR', 'Sydney/AU']);
  assert.equal(searchCities(cities, 's', { limit: 0 }).length, 1);
  assert.equal(searchCities(cities, 's', { limit: -5 }).length, 1);
  assert.equal(searchCities(cities, 's', { limit: 2.9 }).length, 2);
  const many = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: 'A' + i, population: i, keys: ['a' + i] }));
  assert.equal(searchCities(many, 'a', { limit: 1000 }).length, MAX_LIMIT);
  assert.equal(searchCities(many, 'a').length, 10);
  assert.throws(() => searchCities(cities, 's', { limit: NaN }), /limit/);
});
test('search: empty or punctuation-only query returns nothing; bad types throw; results hide keys and do not mutate', () => {
  assert.deepEqual(searchCities(cities, ''), []); assert.deepEqual(searchCities(cities, '   '), []); assert.deepEqual(searchCities(cities, '-.'), []);
  assert.throws(() => searchCities(cities, 5), /query/); assert.throws(() => searchCities(null, 'a'), /cities/);
  const before = structuredClone(cities);
  const r = searchCities(cities, 'paris');
  assert.equal(r[0].keys, undefined); assert.equal(r[0].name, 'Paris');
  assert.deepEqual(cities, before);
});
