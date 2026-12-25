import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GATE_KEY, GATE_VALUE, wasEntered, gateFlaggedOff, shouldShowGate } from '../src/entrygate.mjs';
import { PREFIX } from '../src/share.mjs';

const repo = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, repo), 'utf8');

test('the gate shows to a first visitor and with no storage at all', () => {
  assert.equal(shouldShowGate({}), true);
  assert.equal(shouldShowGate({ stored: null, search: '', hash: '' }), true);
  assert.equal(shouldShowGate(), true);
});
test('after Enter was stored the gate does not show; any other stored text does not count as entered', () => {
  assert.equal(shouldShowGate({ stored: GATE_VALUE }), false);
  assert.equal(wasEntered(GATE_VALUE), true);
  for (const v of ['', '0', 'true', 'yes', undefined, null, 1]) assert.equal(wasEntered(v), false, String(v));
  assert.equal(shouldShowGate({ stored: '0' }), true);
});
test('?gate=off skips it, but only as a whole query parameter', () => {
  assert.equal(gateFlaggedOff('?gate=off'), true);
  assert.equal(gateFlaggedOff('?a=1&gate=off&b=2'), true);
  assert.equal(gateFlaggedOff('gate=off'), true);
  for (const s of ['', '?', '?gate=on', '?gate=offer', '?xgate=off', '?gate=OFF', null, undefined, 5]) assert.equal(gateFlaggedOff(s), false, String(s));
  assert.equal(shouldShowGate({ search: '?gate=off' }), false);
  assert.equal(shouldShowGate({ search: '?gate=on' }), true);
});
test('a share link goes straight to the world', () => {
  assert.equal(shouldShowGate({ hash: PREFIX + 'abc123' }), false);
  assert.equal(shouldShowGate({ hash: '#other' }), true);
});
test('the stored key uses the same prefix as every other key of the page', () => {
  assert.match(GATE_KEY, /^syok-open-world:/);
});

const html = read('site/index.html'), css = read('site/site.css'), js = read('site/editor/entrygate.js');
test('gate markup: a labelled dialog with one ring button named "Enter the world", placed before the header, with no editor markup inside', () => {
  const g = /<div id="gate"[\s\S]*?<\/div>/.exec(html)[0];
  assert.match(g, /role="dialog"/); assert.match(g, /aria-modal="true"/);
  assert.match(g, /<button id="gate-enter" class="gate-ring" type="button" aria-label="Enter the world" data-tip="Opens the page after you have read the notice\.">/);
  assert.equal((g.match(/<button/g) || []).length, 1, 'exactly one button');
  assert.match(g, /Syok Open World/);
  assert.ok(html.indexOf('id="gate"') < html.indexOf('<header class="top">'));
  assert.ok(!/<svg[^>]*xmlns/i.test(g), 'inline SVG needs no namespace address');
});
test('gate css: full viewport, light, ring animation only when motion is allowed, solid start card', () => {
  const block = css.slice(css.indexOf('Entry gate'));
  assert.match(block, /\.gate\{[^}]*position:fixed[^}]*100dvh/);
  // updated: the owner decided on a light theme only, so the gate is cream with dark text (it was near black).
  assert.match(block, /\.gate\{[^}]*background:var\(--bg\);color:var\(--fg\)/);
  assert.match(block, /\.gate-ring\{[^}]*border:2px solid var\(--fg\)[^}]*color:var\(--fg\)/);
  assert.match(block, /\.gate-ring:focus-visible\{outline:3px solid var\(--accent\)/);
  assert.match(block, /\.gate-ring::after\{[^}]*border:2px solid var\(--accent\)/);
  assert.match(css, /--bg:#FAF9F5;/);
  assert.match(css, /--fg:#141413;/);
  assert.ok(!/#05070a|#e8ebf0|#6ea8ff|#98a2b3|rgba\(232,235,240|rgba\(110,168,255/.test(block), 'none of the old dark colours');
  assert.match(block, /prefers-reduced-motion:no-preference/);
  assert.ok(!/@keyframes[^{]*\{[^]*prefers-reduced-motion:reduce/.test(block));
  // updated: the owner's new layout shows the start card as a solid white card on the canvas, not frosted glass over a backdrop.
  assert.match(css, /\.front-door\{[^}]*background:var\(--surface\)/);
  assert.ok(!/backdrop-filter/.test(css));
  assert.ok(!/url\(/.test(block), 'no images or external files');
});
test('entrygate.js: no network, no timer-driven logic beyond one fade fallback, storage only in try/catch, imports its own site copy only', () => {
  const code = js.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|setInterval|indexedDB|cookie)\b|import\s*\(/.test(code));
  assert.deepEqual([...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./src/entrygate.mjs']);
  assert.equal((code.match(/localStorage/g) || []).length, 2, 'one read, one write');
  assert.ok(!/\bAI\b/.test(js));
});
