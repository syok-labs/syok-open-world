import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STEPS, GROUPS, MENUS, RAIL, MORE, ICONS, UNTITLED, groupIds, stepOf, groupOfTarget, worldTitle, shellMode, closedPanel, openPanel, closePanel, togglePanel, railExpanded, stepExpanded, escapeAction } from '../src/editor/shell.mjs';

const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../site/site.css', import.meta.url), 'utf8');
const hasId = (id) => new RegExp(`id="${id}"`).test(html);
// the markup between one container's opening tag and the next one's: enough to say which container holds an id
const slice = (from, to) => html.slice(html.indexOf(`id="${from}"`), to ? html.indexOf(`id="${to}"`) : html.length);

test('four steps in the agreed order with the agreed names', () => {
  assert.deepEqual(STEPS.map((s) => [s.number, s.label]), [[1, 'Build'], [2, 'Edit details'], [3, 'Shoot'], [4, 'Film']]);
  assert.deepEqual(groupIds(), ['build', 'edit', 'shoot', 'film']);
  assert.equal(stepOf('film').label, 'Film'); assert.equal(stepOf('nope'), null);
});
test('the rail has three labelled groups, every button has a name, a title text, an icon and a target that sits in its own group', () => {
  assert.deepEqual(RAIL.map((g) => g.label), ['Build', 'Shoot', 'Film']);
  const ids = new Set();
  for (const g of RAIL) for (const it of g.items) {
    assert.ok(it.label && it.name && ICONS[it.icon], it.id);
    assert.ok(!ids.has(it.id), 'unique ' + it.id); ids.add(it.id);
    assert.equal(it.group, g.id, `${it.id} is in the ${g.id} rail group and opens the ${g.id} panels`);
    assert.equal(groupOfTarget(it.target), it.group, `${it.target} is in the ${it.group} group`);
  }
  for (const m of MORE) assert.equal(groupOfTarget(m.target), m.group, m.id);
  for (const d of Object.values(ICONS)) { assert.ok(!/\/\/|https?:/.test(d)); assert.ok(!/\b\d+\.\d+\.\d+\b/.test(d)); }
});
test('every existing panel and control has one place, and the page markup puts it there', () => {
  const owners = new Map();
  for (const [g, list] of Object.entries(GROUPS)) for (const id of list) { assert.ok(hasId(id), 'missing #' + id); assert.ok(!owners.has(id), 'twice: ' + id); owners.set(id, g); }
  for (const [m, list] of Object.entries(MENUS)) for (const id of list) { assert.ok(hasId(id), 'missing #' + id); assert.ok(!owners.has(id), 'twice: ' + id); owners.set(id, 'menu-' + m); }
  const order = ['group-build', 'group-edit', 'group-shoot', 'group-film', 'prompt-dock'];
  for (let i = 0; i < 4; i++) {
    const block = slice(order[i], order[i + 1]);
    for (const id of GROUPS[groupIds()[i]]) assert.ok(new RegExp(`id="${id}"`).test(block), `#${id} sits inside ${order[i]}`);
  }
  // updated: the four top-right menus became the world menu, Export, Share and Help of the new frame.
  const menuOrder = ['menu-world', 'menu-export', 'menu-share', 'menu-help', 'menu-account'];
  for (let i = 0; i < 4; i++) {
    const block = slice(menuOrder[i], menuOrder[i + 1]);
    for (const id of MENUS[['world', 'export', 'share', 'help'][i]]) assert.ok(new RegExp(`id="${id}"`).test(block), `#${id} sits inside ${menuOrder[i]}`);
  }
  // updated: the Versions panel is on the Activity page and the Library on its own page
  assert.ok(new RegExp('id="library-panel"').test(slice('route-library', 'route-activity')));
  assert.ok(new RegExp('id="versions-panel"').test(slice('route-activity', 'route-settings')));
  const dock = slice('prompt-dock');
  for (const id of ['nl-form', 'nl-input', 'nl-build', 'nl-mic', 'nl-status', 'nl-clarify', 'status']) assert.ok(new RegExp(`id="${id}"`).test(dock), `#${id} sits in the prompt dock`);
  assert.ok(html.indexOf('id="status-card"') < html.indexOf('id="nl-form"'), 'status card comes before the form (it is drawn above it)');
});
// updated: new frame. Share and Help are labelled buttons in the top bar (Project is the world menu, History is the undo and redo pair,
// Settings is a route), and there is no theme switch.
test('the page keeps the entry screen markup exactly and holds the shell pieces: four step buttons, the top bar menus, a help button, the 3D view first', () => {
  assert.match(html, /<section id="front-door" class="front-door" aria-labelledby="door-title" hidden><\/section>/);
  assert.match(html, /<button id="door-again" class="linklike" type="button" hidden data-tip="Shows what this page can and cannot do yet\.">About this page<\/button>/);
  assert.equal((html.match(/class="step"/g) || []).length, 4);
  for (const s of STEPS) assert.match(html, new RegExp(`data-step="${s.id}"[^>]*aria-controls="side-panel"[^>]*aria-expanded="false"><span class="step-n" aria-hidden="true">${s.number}</span> ${s.label}</button>`));
  for (const [id, menu] of [['crumb-session', 'menu-world'], ['act-share', 'menu-share'], ['act-help', 'menu-help'], ['act-export', 'menu-export']]) assert.match(html, new RegExp(`<button id="${id}"[^>]*data-menu="${menu}"[^>]*aria-haspopup="true"[^>]*aria-expanded="false"`));
  assert.match(html, /id="tour-help"[^>]*>Help: guided tour<\/button>/);
  assert.match(html, /id="top-tutorial"/); assert.ok(!/theme-toggle|data-theme/.test(html));
  assert.ok(html.indexOf('id="viewport"') < html.indexOf('id="rail"'));
  assert.match(html, /<html lang="en" data-shell="on">/);
});
test('world name: the template or project name, else Untitled world', () => {
  assert.equal(worldTitle('Seaside town'), 'Seaside town');
  assert.equal(worldTitle('  Two   words \n'), 'Two words');
  for (const bad of ['', '   ', null, undefined, 5, {}]) assert.equal(worldTitle(bad), UNTITLED);
  assert.equal(UNTITLED, 'Untitled world');
  assert.equal(worldTitle('x'.repeat(200)).length, 60);
});
test('the shell applies only when the page is ready and the entry screen is not open', () => {
  assert.equal(shellMode({ doorReady: true, doorOpen: false }), true);
  assert.equal(shellMode({ doorReady: true, doorOpen: true }), false);
  assert.equal(shellMode({ doorReady: false, doorOpen: false }), false);
  assert.equal(shellMode(), false);
});
test('panel column: one group at a time, same button again closes, unknown group changes nothing', () => {
  let s = closedPanel();
  assert.equal(s.open, false);
  s = togglePanel(s, 'film');
  assert.deepEqual(s, { open: true, group: 'film', target: null });
  assert.equal(stepExpanded(s, stepOf('film')), true); assert.equal(stepExpanded(s, stepOf('build')), false);
  s = togglePanel(s, 'build');
  assert.equal(s.group, 'build'); assert.equal(s.open, true);
  s = openPanel(s, 'shoot', 'record-bar');
  const rec = RAIL[1].items[1];
  assert.equal(railExpanded(s, rec), true); assert.equal(railExpanded(s, RAIL[1].items[0]), false);
  assert.equal(togglePanel(s, 'shoot', 'record-bar').open, false);
  assert.equal(openPanel(s, 'nowhere'), s);
  const closed = closePanel(s); assert.equal(closed.open, false); assert.equal(closed.group, 'shoot');
  assert.equal(closePanel(closed), closed);
});
test('Escape: a menu first, then the column, nothing while the tour or an open list owns the key', () => {
  assert.equal(escapeAction({ menuOpen: true, panelOpen: true }), 'menu');
  assert.equal(escapeAction({ panelOpen: true }), 'panel');
  assert.equal(escapeAction({}), 'none');
  assert.equal(escapeAction({ panelOpen: true, busy: true }), 'none');
});
// updated: the view fills the rounded canvas beside the sidebar, the column is 320 px as in the approved pictures, light only.
test('layout rules the page promises: the view fills the canvas, 320 px column, phone bottom sheet at most 70 dvh, light only', () => {
  assert.match(css, /\.viewport\{position:absolute;inset:0;/);
  assert.match(css, /\.side-panel\{[^}]*width:320px/);
  assert.match(css, /\.sidebar\{width:260px/);
  assert.match(css, /max-height:min\(70dvh,/);
  assert.ok(!/data-theme/.test(css));
  assert.match(css, /:focus-visible\{outline:2px solid var\(--accent\)/);
});
