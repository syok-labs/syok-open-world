// The logbook of what the AI changed (src/logbook.mjs): kept like the Activity log, in this browser only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addRow, parseLogbook, serializeLogbook, toolNames, filterByTool, MAX_ROWS, KEEP_DAYS, MAX_TEXT } from '../src/logbook.mjs';

const NOW = Date.parse('2026-12-27T10:00:00Z'), DAY = 86400000;
const row = (sentence = 'add a tree') => ({ tool: 'words-box', name: 'Words box', sentence, line: 'Added 1 tree.' });

test('a row holds the time, the tool, the words and the change, newest first', () => {
  const rows = addRow(addRow([], row('one'), NOW - DAY), row('two'), NOW);
  assert.deepEqual(rows.map((r) => r.sentence), ['two', 'one']);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['at', 'id', 'line', 'name', 'sentence', 'tool']);
  assert.equal(rows[0].at, '2026-12-27T10:00:00.000Z');
  assert.deepEqual(parseLogbook(serializeLogbook(rows), NOW), rows);
  assert.deepEqual(addRow(rows, { tool: 'words-box', name: 'Words box', sentence: 'x', line: '' }, NOW), rows, 'no change line, no row');
});
test('the words are cut to 200 characters, and never a picture or a key', () => {
  assert.equal(addRow([], row('a '.repeat(400)), NOW)[0].sentence.length, MAX_TEXT);
  const said = addRow([], row('use data:image/png;base64,iVBORw0KGgoAAAANSUhEUg and sk-proj-abcdef1234567890abcd and AIzaSyA1234567890abcdefghij and hf_abcdefghijklmnop1234 and 0123456789abcdef0123456789abcdef0123'), NOW)[0].sentence;
  assert.ok(!/data:|iVBOR|sk-proj|AIzaSy|hf_abc|0123456789abcdef/.test(said), said);
  assert.match(said, /^use \[hidden\] and \[hidden\]/);
  const ordinary = 'put a lighthouse on the left of the harbour, next to the 2 boats';
  assert.equal(addRow([], row(ordinary), NOW)[0].sentence, ordinary);
});
test('at most MAX_ROWS rows, and rows older than KEEP_DAYS are dropped', () => {
  let rows = [];
  for (let i = 0; i < MAX_ROWS + 20; i++) rows = addRow(rows, row(`s${i}`), NOW + i);
  assert.equal(rows.length, MAX_ROWS); assert.equal(rows[0].sentence, `s${MAX_ROWS + 19}`);
  const old = addRow([], row('old'), NOW - (KEEP_DAYS + 1) * DAY), edge = addRow([], row('edge'), NOW - KEEP_DAYS * DAY);
  assert.deepEqual(addRow([...edge, ...old], row('new'), NOW).map((r) => r.sentence), ['new', 'edge']);
  assert.deepEqual(parseLogbook(serializeLogbook([...edge, ...old]), NOW).map((r) => r.sentence), ['edge']);
});
test('bad stored data is an empty list or left out, never an error', () => {
  for (const bad of [null, undefined, '', 'nonsense', '{}', '42', '"x"', '{"rows":[]}']) assert.deepEqual(parseLogbook(bad, NOW), [], String(bad));
  const good = addRow([], row(), NOW)[0];
  const mixed = JSON.stringify([null, 5, {}, { ...good, at: 'never' }, { ...good, line: 7 }, { ...good, extra: 'x'.repeat(9000), sentence: 'y'.repeat(9000) }]);
  const read = parseLogbook(mixed, NOW);
  assert.equal(read.length, 1); assert.equal(read[0].sentence.length, MAX_TEXT); assert.ok(!('extra' in read[0]));
});
test('the filter by tool', () => {
  const rows = addRow(addRow([], row(), NOW), { tool: 'director', name: 'AI director', sentence: 'x', line: 'Added 1 camera.' }, NOW);
  assert.deepEqual(toolNames(rows), ['AI director', 'Words box']);
  assert.equal(filterByTool(rows, 'AI director').length, 1); assert.equal(filterByTool(rows, '').length, 2);
});
