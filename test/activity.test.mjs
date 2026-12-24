import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVITY_KEY, MAX_ROWS, KEEP_DAYS, parseLog, addEntry, filterLog, serializeLog, taskNames } from '../src/activity.mjs';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const DAY = 86400000;
let n = 0;
const id = () => `row${++n}`;
const add = (rows, e, at = NOW) => addEntry(rows, e, at, id);

test('the key is the agreed one', () => assert.equal(ACTIVITY_KEY, 'activity:log'));
test('bad stored text is an empty log, damaged rows are left out', () => {
  for (const bad of [undefined, null, '', 'nope', '{}', '5', '"x"']) assert.deepEqual(parseLog(bad), []);
  const good = add([], { task: 'Export', status: 'Succeeded' });
  assert.deepEqual(parseLog(JSON.stringify([null, 3, { id: 'x' }, { ...good[0], status: 'Maybe' }, { ...good[0], at: 'never' }, good[0]])), good);
});
test('newest first, the row has exactly the agreed fields, input is not changed', () => {
  const a = add([], { task: ' Export  3D model ', status: 'Started', detail: 'a\nb', route: 'scene-builder' });
  assert.deepEqual(Object.keys(a[0]).sort(), ['at', 'detail', 'id', 'route', 'status', 'task']);
  assert.equal(a[0].task, 'Export 3D model'); assert.equal(a[0].detail, 'a b'); assert.equal(a[0].at, new Date(NOW).toISOString());
  const b = add(a, { task: 'Film', status: 'Failed' }, NOW + 1000);
  assert.deepEqual(b.map((r) => r.task), ['Film', 'Export 3D model']);
  assert.equal(a.length, 1);
  assert.equal(b[0].detail, ''); assert.equal(b[0].route, '');
});
test('a row without a task or with an unknown status is refused', () => {
  const a = add([], { task: 'Export', status: 'Succeeded' });
  for (const e of [{}, { status: 'Failed' }, { task: 'x', status: 'Done' }, { task: '  ', status: 'Started' }, undefined]) assert.equal(add(a, e), a);
});
test('rows older than 30 days are dropped on write, at most 500 rows stay', () => {
  assert.equal(KEEP_DAYS, 30); assert.equal(MAX_ROWS, 500);
  let rows = add([], { task: 'Old', status: 'Succeeded' }, NOW - 31 * DAY);
  rows = add(rows, { task: 'Edge', status: 'Succeeded' }, NOW - 30 * DAY);
  rows = add(rows, { task: 'New', status: 'Succeeded' });
  assert.deepEqual(rows.map((r) => r.task), ['New', 'Edge']);
  for (let i = 0; i < 520; i++) rows = add(rows, { task: `t${i}`, status: 'Succeeded' }, NOW + i);
  assert.equal(rows.length, 500); assert.equal(rows[0].task, 't519');
});
test('filter by task, status and days; names are unique and sorted', () => {
  let rows = add([], { task: 'Film', status: 'Failed' }, NOW - 10 * DAY);
  rows = add(rows, { task: 'Export', status: 'Succeeded' }, NOW - 2 * DAY);
  rows = add(rows, { task: 'Film', status: 'Succeeded' }, NOW);
  assert.equal(filterLog(rows, { now: NOW }).length, 3);
  assert.deepEqual(filterLog(rows, { task: 'Film', now: NOW }).map((r) => r.status), ['Succeeded', 'Failed']);
  assert.equal(filterLog(rows, { status: 'Succeeded', now: NOW }).length, 2);
  assert.equal(filterLog(rows, { days: 7, now: NOW }).length, 2);
  assert.equal(filterLog(rows, { days: 7, task: 'Film', status: 'Failed', now: NOW }).length, 0);
  assert.equal(filterLog(rows).length, 3);
  assert.deepEqual(taskNames(rows), ['Export', 'Film']);
});
test('round trip through text', () => {
  const rows = add(add([], { task: 'A', status: 'Started' }), { task: 'B', status: 'Succeeded', detail: 'd' }, NOW + 1);
  assert.deepEqual(parseLog(serializeLog(rows)), rows);
  assert.equal(serializeLog(null), '[]');
});
