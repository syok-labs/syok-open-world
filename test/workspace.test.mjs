import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { ageText, dateText, libraryTab, inTab, SORT_LABELS, SETTINGS_SECTIONS, sectionLabel, subRoute, startTemplate, usageRows, DEVELOPER_PAGES, DOCS, AGENT_PROMPT, REPO_URL, agentRows, parseRequest, replyText } from '../src/workspace.mjs';
import { SORTS, ITEM_TYPES } from '../src/library.mjs';

const NOW = Date.parse('2026-12-25T12:00:00.000Z');
const back = (ms) => new Date(NOW - ms).toISOString();

test('ages read as words; a record with no real date shows nothing', () => {
  assert.equal(ageText(back(5000), NOW), 'just now');
  assert.equal(ageText(back(60000), NOW), '1 minute ago');
  assert.equal(ageText(back(3 * 3600000), NOW), '3 hours ago');
  assert.equal(ageText(back(2 * 86400000), NOW), '2 days ago');
  assert.equal(ageText(back(90 * 86400000), NOW), '3 months ago');
  assert.equal(ageText(back(800 * 86400000), NOW), '2 years ago');
  assert.equal(ageText(back(-60000), NOW), 'just now');
  assert.equal(ageText('1970-01-01T00:00:00.000Z', NOW), '');
  assert.equal(ageText('not a date', NOW), '');
  assert.match(dateText('2026-12-24T16:40:00'), /^24 Dec 2026, 16:40$/);
  assert.equal(dateText('x'), '');
});
test('library: references are uploads, every other kind is an output; every sort has a label', () => {
  assert.deepEqual(ITEM_TYPES.filter((t) => libraryTab(t) === 'uploads'), ['reference']);
  const rows = ITEM_TYPES.map((type) => ({ type }));
  assert.equal(inTab(rows, 'uploads').length + inTab(rows, 'outputs').length, rows.length);
  assert.deepEqual(Object.keys(SORT_LABELS).sort(), [...SORTS].sort());
});
test('settings and developer addresses', () => {
  assert.equal(SETTINGS_SECTIONS[0], 'profile');
  assert.equal(SETTINGS_SECTIONS.length, 9);   // updated: Settings now has the Logbook section; updated: the empty Members section is gone
  assert.equal(sectionLabel('members'), '');   // updated: there are no member accounts, so no section
  assert.equal(subRoute('#/settings/members', 'settings', SETTINGS_SECTIONS), 'profile');
  assert.equal(subRoute('#/settings', 'settings', SETTINGS_SECTIONS), 'profile');
  assert.equal(subRoute('#/settings/usage', 'settings', SETTINGS_SECTIONS), 'usage');
  assert.equal(subRoute('#/settings/nope', 'settings', SETTINGS_SECTIONS), 'profile');
  assert.equal(subRoute('#/library', 'settings', SETTINGS_SECTIONS), null);
  assert.equal(subRoute('#world=abc', 'settings', SETTINGS_SECTIONS), null);
  assert.equal(subRoute('#/developer/api-keys', 'developer', DEVELOPER_PAGES), 'api-keys');
});
test('the start template is used only when it is a real one', () => {
  assert.equal(startTemplate('farm', ['farm', 'village'], 'village'), 'farm');
  assert.equal(startTemplate('<x>', ['farm', 'village'], 'village'), 'village');
  assert.equal(startTemplate(null, ['farm', 'village'], 'village'), 'village');
});
test('usage and agent rows', () => {
  const rows = ['Film: send to engine', 'Picture made', 'Mesh made', 'Export 3D model', 'Export mesh', 'Version saved'].map((task) => ({ task, route: '' }));
  assert.deepEqual(usageRows(rows).map((r) => r.task), ['Film: send to engine', 'Picture made', 'Mesh made']);
  assert.deepEqual(usageRows([{ task: 'Picture' }, { task: 'Send to Library' }]).map((r) => r.task), ['Picture'], 'keeping a picture in this browser is not a send');
  assert.deepEqual(agentRows([{ task: 'Agent: apply', route: 'developer' }, { task: 'Version saved', route: 'activity' }]).map((r) => r.task), ['Agent: apply']);
});
test('playground requests and replies', () => {
  assert.deepEqual(parseRequest('{"method":"summary"}'), { ok: true, method: 'summary', params: undefined });
  assert.equal(parseRequest('nope').ok, false);
  assert.equal(parseRequest('[1]').ok, false);
  assert.equal(parseRequest('{"params":{}}').ok, false);
  assert.match(replyText({ bytes: new Uint8Array(5) }), /\(5 bytes\)/);
});
import { isReady } from '../src/sketchfab.mjs';
test('the docs list is exactly the docs folder, and the prompt holds only the allowed link', () => {
  assert.deepEqual(DOCS.map((d) => d[0]).sort(), readdirSync(new URL('../docs/', import.meta.url)).filter((f) => f.endsWith('.md') && (isReady() || f !== 'sketchfab.md')).sort());   // that page is listed once its tab exists
  assert.deepEqual(AGENT_PROMPT.match(/https?:\/\/[^\s"')<>]+/g), [REPO_URL]);
  assert.ok(readFileSync(new URL('../docs/agent-api.md', import.meta.url), 'utf8').includes('SyokOpenWorldAgent'));
});
test('a picture from Picture Maker is an output although it is stored as a reference', () => {
  const rows = [{ id: 'reference-1', type: 'reference', tags: ['picture'] }, { id: 'reference-2', type: 'reference' }];
  assert.deepEqual(inTab(rows, 'outputs').map((r) => r.id), ['reference-1']);
  assert.deepEqual(inTab(rows, 'uploads').map((r) => r.id), ['reference-2']);
});
