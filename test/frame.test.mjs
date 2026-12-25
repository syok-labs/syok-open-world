import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTES, DEFAULT_ROUTE, DEV_PAGES, TOOLS, WORKSPACE, DEV_MAIN, DEV_RESOURCES, ICONS, parseRoute, routeHash, modeOf, crumbsFor, sidebarCollapsed, sidebarText, motionPaused, motionText, SIDEBAR_NAME } from '../src/editor/frame.mjs';
import { outlineItems, itemName, kindName, typedNumber, shortNumber, flyStep, lookStep } from '../src/editor/viewtools.mjs';

test('routes: the agreed names, each parses back to itself', () => {
  assert.deepEqual(ROUTES, ['scene-builder', 'view-maker', 'layout-builder', 'picture-maker', 'lighting', 'mesh-maker', 'splat-viewer', 'film-editor', 'library', 'templates', 'activity', 'connectors', 'settings', 'developer']); // updated: the Connectors page, then the Templates page
  for (const r of ROUTES) assert.equal(parseRoute(routeHash(r)).route, r);
  assert.equal(routeHash('settings', 'usage'), '#/settings/usage'); assert.deepEqual(parseRoute('#/settings/usage'), { route: 'settings', sub: 'usage' });
  assert.equal(routeHash('nope'), '#/scene-builder');
});
test('default route, unknown names, share links and other fragments', () => {
  assert.equal(DEFAULT_ROUTE, 'scene-builder');
  for (const h of ['', '#', undefined, '#/nothing', '#world=abc123']) assert.equal(parseRoute(h).route, 'scene-builder', String(h));
  for (const h of ['#editor', '#section-2', '#/?']) if (!h.startsWith('#/')) assert.equal(parseRoute(h), null, h);
});
test('developer pages: quickstart is the default, the mode follows the route', () => {
  assert.deepEqual(DEV_PAGES, ['quickstart', 'docs', 'api-keys', 'operations', 'playground']);
  assert.equal(parseRoute('#/developer').sub, 'quickstart'); assert.equal(parseRoute('#/developer/api-keys').sub, 'api-keys'); assert.equal(parseRoute('#/developer/x').sub, 'quickstart');
  assert.equal(modeOf('developer'), 'developer'); assert.equal(modeOf('library'), 'studio');
  assert.deepEqual([...DEV_MAIN, ...DEV_RESOURCES].map((d) => d.sub), DEV_PAGES);
});
test('sidebar lists in the agreed order, every one with an own icon', () => {
  assert.deepEqual(TOOLS.map((t) => t.label), ['View Maker', 'Layout Builder', 'Picture Maker', 'Lighting', 'Scene Builder', 'Mesh Maker', 'Splat Viewer', 'Film Editor']);
  assert.deepEqual(WORKSPACE.map((t) => t.label), ['Library', 'Templates', 'Activity', 'Connectors']); // updated: the Connectors page, then the Templates page
  for (const t of [...TOOLS, ...WORKSPACE, ...DEV_MAIN, ...DEV_RESOURCES]) assert.ok(ICONS[t.icon], t.label);
  for (const d of Object.values(ICONS)) assert.ok(!/\/\/|https?:/.test(d));
});
test('breadcrumb per route: tools have a session crumb, workspace pages only their name', () => {
  assert.equal(crumbsFor('view-maker').session, 'Untitled session'); assert.equal(crumbsFor('layout-builder').session, 'Unsaved scene');
  assert.equal(crumbsFor('scene-builder').kind, 'tool');
  for (const r of ['library', 'activity']) { const c = crumbsFor(r); assert.equal(c.kind, 'page'); assert.equal(c.session, undefined); assert.equal(c.menu, false); }
  assert.equal(crumbsFor('settings').parent.label, 'Personal workspace');
  assert.equal(crumbsFor('developer', 'docs').label, 'Docs');
});
test('sidebar and motion state: only the exact stored word counts', () => {
  assert.equal(SIDEBAR_NAME, 'frame:sidebar');
  assert.equal(sidebarCollapsed(sidebarText(true)), true); assert.equal(sidebarCollapsed(sidebarText(false)), false);
  for (const bad of [null, undefined, '', 'yes']) { assert.equal(sidebarCollapsed(bad), false); assert.equal(motionPaused(bad), false); }
  assert.equal(motionPaused(motionText(true)), true);
});
test('outline: every item in layer order, names from the name or the id, long worlds are cut with a count', () => {
  const w = { layers: { ground: { items: [{ id: 'pond-1', kind: 'pond' }] }, build: { items: [{ id: 'house-1', kind: 'house' }] }, cast: { items: [{ id: 'person-1', kind: 'person', name: 'Ana' }] }, shoot: { items: [] }, events: { items: [] } } };
  const o = outlineItems(w);
  assert.deepEqual(o.rows.map((r) => [r.layer, r.name, r.icon]), [['ground', 'Pond 1', 'scene'], ['build', 'House 1', 'home'], ['cast', 'Ana', 'cast']]);
  assert.equal(o.total, 3); assert.equal(o.more, 0);
  assert.equal(outlineItems(w, 2).more, 1);
  assert.equal(itemName({}), 'Item'); assert.equal(kindName('window_frame'), 'Window frame');
});
test('typed numbers', () => {
  assert.equal(typedNumber(' -3.5 '), -3.5); for (const bad of ['', 'x', '1e999', null]) assert.equal(typedNumber(bad), null);
  assert.equal(shortNumber(1.23456), '1.23');
});
test('fly: W goes forward, D right, E up, keys cancel, look turns without moving', () => {
  const p = [0, 0, 10], t = [0, 0, 0];
  const w = flyStep(p, t, new Set(['w']), 0.5, 10);
  assert.deepEqual(w.position.map((v) => Math.round(v * 1000) / 1000), [0, 0, 5]); assert.equal(Math.round(w.target[2]), -5);
  assert.ok(flyStep(p, t, new Set(['d']), 1, 2).position[0] > 1.9);
  assert.ok(flyStep(p, t, new Set(['a']), 1, 2).position[0] < -1.9);
  assert.ok(flyStep(p, t, new Set(['e']), 1, 2).position[1] > 1.9);
  assert.ok(flyStep(p, t, new Set(['q']), 1, 2).position[1] < -1.9);
  assert.deepEqual(flyStep(p, t, new Set(['w', 's']), 1).position, p);
  const l = lookStep(p, t, 100, 0);
  assert.deepEqual(l.position, p); assert.ok(l.target[0] > 0, 'dragging right looks right');
  assert.ok(lookStep(p, t, 0, -100).target[1] > 0, 'dragging up looks up');
  assert.ok(Math.abs(Math.hypot(...l.target.map((v, i) => v - p[i])) - 10) < 1e-9);
});
