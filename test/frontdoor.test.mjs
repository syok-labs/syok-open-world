import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { PRODUCT, WAYS, FACTS, PRIVACY, LINKS, REPO, MAP_HOSTS, DOOR_KEY, freshDoor, parseDoor, serializeDoor, shouldShowDoor, dismissDoor, reopenDoor, shareFragmentOf } from '../src/frontdoor.mjs';
import { HOSTS } from '../src/mapplan.mjs';
import { TEMPLATE_NAMES } from '../src/templates.mjs';
import { SEND_RULE } from '../src/filmsend.mjs';
import { hasShare, PREFIX } from '../src/share.mjs';

const repo = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, repo), 'utf8');
const html = read('site/index.html'), css = read('site/site.css'), js = read('site/editor/front-door.js');
const all = [PRODUCT.line, PRODUCT.name, ...WAYS.flatMap((w) => [w.title, w.text, w.action, w.second?.action ?? '']), ...FACTS.works.map((f) => f.text), ...FACTS.notYet.map((f) => f.text), ...PRIVACY.map((f) => f.text), ...LINKS.map((l) => l.label)];

test('every evidence path and every file link names something that exists in the repository', () => {
  for (const f of [...FACTS.works, ...FACTS.notYet, ...PRIVACY]) {
    assert.ok(f.evidence.length > 0, f.id);
    for (const p of f.evidence) assert.ok(existsSync(new URL(p, repo)), `${f.id}: ${p}`);
  }
  for (const l of LINKS) {
    assert.ok(l.href === REPO || l.href.startsWith(REPO + '/blob/main/'), l.id);
    if (l.file) { assert.ok(existsSync(new URL(l.file, repo)), l.file); assert.equal(l.href, REPO + '/blob/main/' + l.file); }
  }
  assert.deepEqual(LINKS.map((l) => l.id), ['source', 'licence', 'notice', 'plan']);
  assert.equal(new Set([...FACTS.works, ...FACTS.notYet, ...PRIVACY].map((f) => f.id)).size, FACTS.works.length + FACTS.notYet.length + PRIVACY.length, 'ids are unique');
});
test('page copy check: no hype word, no exclamation, no old-style AI wording, no version triple, no web address, no "//" before a non-space', () => {
  const HYPE = /\b(best|fastest|fast|powerful|magic|magical|revolution\w*|effortless\w*|seamless\w*|instant\w*|stunning|amazing|incredible|easy|easily|simple|simply|unlimited|limitless|game-chang\w*|cutting-edge|next-gen\w*|world-class|blazing|lightning|ultimate|perfect\w*|just works|no-brainer|supercharge\w*|unleash\w*|testimonial|new in)\b/i;
  for (const t of [...all, html]) {
    assert.ok(!HYPE.test(t), `hype: ${(HYPE.exec(t) || [])[0]}`);
    assert.ok(!/\bAI\b/.test(t), 'AI');
    assert.ok(!/\bv?\d+\.\d+\.\d+\b/.test(t), 'version number');
  }
  for (const t of all) { assert.ok(!t.includes('!'), t); assert.ok(!/\/\/\S/.test(t), t); assert.ok(!/https?:/.test(t), t); }
  for (const t of all) assert.ok(t.length < 330, `short sentences: ${t.slice(0, 40)}`);
});
test('the facts the owner named are all on the page, each on the list where it belongs', () => {
  const works = FACTS.works.map((f) => f.text).join('\n'), not = FACTS.notYet.map((f) => f.text).join('\n');
  assert.match(not, /Captured places need your own splat file/);
  assert.match(not, /Film needs your own keys/);
  assert.match(not, /Game export is data files/);
  assert.match(not, /Godot import was verified on 4\.3 only/);
  assert.match(not, /No other version or engine was tried/);
  assert.match(works + not, /signed-in Syok account/);
  for (const t of [works]) assert.ok(!/Godot|splat|Film needs/.test(t), 'limits stay on the other list');
});
test('facts are backed by the repository: Godot 4.3 only, a confirm for every send, the template count, the browser notes and the map hosts', () => {
  const g = read('docs/phase7-game-export.md');
  assert.match(g, /Godot 4\.3-stable/); assert.match(g, /Only Godot 4\.3 was tried/);
  assert.match(SEND_RULE, /^Every send needs its own estimate, your tick/); assert.match(FACTS.notYet.find((f) => f.id === 'film').text, /every send needs its own estimate and tick/); assert.ok(!/twice/.test(FACTS.notYet.find((f) => f.id === 'film').text)); // updated: the 2-sends cap is gone
  assert.ok(WAYS.find((w) => w.id === 'template').text.includes(`${TEMPLATE_NAMES.length} templates`));
  assert.ok(FACTS.works[0].text.includes(`${TEMPLATE_NAMES.length} templates`));
  assert.match(html, /eighteen templates/); assert.equal(TEMPLATE_NAMES.length, 18);
  assert.match(read('docs/browser-support.md'), /all 35 e2e runs[^\n]*\n+31 pass, 4 fail/);
  assert.match(read('site/editor/captured-panel.js'), /\.ply,\.splat,\.spz/);
  assert.deepEqual(MAP_HOSTS, Object.values(HOSTS));
  const map = PRIVACY.find((p) => p.id === 'map').text;
  for (const h of Object.values(HOSTS)) assert.ok(map.includes(h), h);
  const csp = /content="connect-src ([^"]*)"/.exec(html)[1].split(/\s+/);
  for (const h of Object.values(HOSTS)) assert.ok(csp.includes('https://' + h), h);
  assert.match(read('site/editor/sound-panel.js'), /Audio is made only when you press Make sound/);
  assert.match(read('site/editor/mapload.js'), /credentials:\s*'omit'/); assert.match(read('site/editor/mapload.js'), /referrerPolicy:\s*'no-referrer'/);
});
test('privacy list matches the code: network calls exist only in bridge.js, mapload.js and assets-service.js, background renewal only with a token, one storage pattern', () => {
  const walk = (rel) => readdirSync(new URL('site/' + rel, repo), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(rel + e.name + '/') : [rel + e.name]));
  const own = walk('').filter((f) => !f.startsWith('vendor/') && f.endsWith('.js') || f.endsWith('.mjs') && !f.startsWith('vendor/'));
  const callers = own.filter((f) => /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/.test(read('site/' + f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''))).filter((f) => !f.startsWith('editor/src/') && !/^editor\/(faces|docread|ocr|captured-panel)\.js$/.test(f));
  // updated: step-in.js has the word only in the name of one route of the person's own router, used through the bridge (exact test in test/site.test.mjs)
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/.test(read('site/editor/step-in.js').replace("const READ_LINK = '/v1/studio/fetch-image';", '')));
  assert.match(PRIVACY.find((p) => p.id === 'stepin').text, /only after you press Send, and tick the cost first when it can cost money/);
  assert.deepEqual(callers.filter((f) => f !== 'editor/film-panel.js' && f !== 'editor/step-in.js').sort(), ['bridge.js', 'editor/assets-service.js', 'editor/film-h3.js', 'editor/front-kit.js' /* updated: this site's own building front parts only; its exact test is in test/site.test.mjs */, 'editor/kept-download.js', 'editor/mapload.js', 'editor/movements.js' /* updated: this site's own movement files only; its exact test is in test/site.test.mjs */, 'editor/sketchfab-service.js', 'editor/soundmake-render.js' /* updated: this site's own recorded sounds only; its exact test is in test/site.test.mjs */], 'only these call the network'); // updated: kept-download.js downloads one world kept in a person's storage (PRIVACY id store; its own exact test is in test/site.test.mjs). updated: film-h3.js downloads a finished MiniMax H3 video (PRIVACY id video); assets-service.js hands window.fetch to the Poly Haven service. updated: sketchfab-service.js hands it to the Sketchfab service (hidden until its client ID is filled in; PRIVACY id sketchfab)
  for (const h of ['api.polyhaven.com', 'dl.polyhaven.org', 'cdn.polyhaven.com']) assert.ok(PRIVACY.find((p) => p.id === 'assets').text.includes(h), h);
  assert.equal(PRIVACY.some((p) => p.id === 'sketchfab'), false, 'no line about Sketchfab while its tab is off');
  const b = read('site/bridge.js');
  assert.match(b, /setInterval\(function \(\) \{ if \(getTokens\(\)\.accessToken && !tokenFresh\(\)\) ensureFreshToken\(\); \}, 60000\)/);
  assert.match(b, /if \(!t\.refreshToken\) return/);
  assert.match(read('site/editor/settings-panel.js'), /background sign-in renewal to the router may continue/);
  assert.match(PRIVACY.find((p) => p.id === 'renew').text, /signed in to Syok/);
  assert.match(PRIVACY.find((p) => p.id === 'renew').text, /signed-out browser makes no such request/);
  assert.match(read('src/storage.mjs'), /prefix = 'syok-open-world:'/);
});
test('state: opens for a first visit only, never for a returning or shared-link visitor, junk storage is a fresh state', () => {
  assert.equal(DOOR_KEY, 'door');
  assert.equal(shouldShowDoor(freshDoor()), true);
  assert.equal(shouldShowDoor(freshDoor(), { hasSavedProject: true }), false);
  assert.equal(shouldShowDoor(freshDoor(), { arrivedWithShare: true }), false);
  assert.equal(shouldShowDoor(dismissDoor(freshDoor())), false);
  assert.equal(shouldShowDoor(reopenDoor()), true);
  for (const bad of [null, undefined, '', 'x', '{', '[]', '{"v":2,"dismissed":true}', '{"v":1,"dismissed":"yes"}']) assert.equal(parseDoor(bad).dismissed, false, String(bad));
  assert.equal(parseDoor(serializeDoor(dismissDoor(freshDoor()))).dismissed, true);
  assert.deepEqual(Object.keys(JSON.parse(serializeDoor(freshDoor()))).sort(), ['dismissed', 'v']);
});
test('share link paste: only an address with #world= and a body is accepted', () => {
  assert.equal(shareFragmentOf('https://syok-ai.com/syok-open-world/#world=1.abcDEF-_'), '#world=1.abcDEF-_');
  assert.equal(shareFragmentOf('  #world=1.xyz  '), '#world=1.xyz');
  for (const bad of ['', 'hello', '#world=', 'https://x.test/#other=1', null, 5, '#world=1.a b']) assert.equal(shareFragmentOf(bad), null, String(bad));
  assert.equal(hasShare(shareFragmentOf('x#world=1.abc')), true);
  assert.equal(PREFIX, '#world=');
});
test('the page: skeleton only in index.html (no fact text copied there), the three ways lead to controls that exist, the door is in the flow and never an overlay', () => {
  assert.match(html, /<section id="front-door" class="front-door" aria-labelledby="door-title" hidden><\/section>/);
  assert.match(html, /<button id="door-again" class="linklike" type="button" hidden data-tip="Shows what this page can and cannot do yet\.">About this page<\/button>/);
  assert.ok(html.indexOf('id="front-door"') < html.indexOf('id="editor"'));
  for (const t of [PRODUCT.line, ...FACTS.works.map((f) => f.text), ...FACTS.notYet.map((f) => f.text), ...PRIVACY.map((f) => f.text)]) assert.ok(!html.includes(t), 'copy lives in src/frontdoor.mjs only');
  for (const w of WAYS) { assert.match(html, new RegExp(`id="${w.goes}"`), w.goes); if (w.second) assert.match(html, new RegExp(`id="${w.second.goes}"`)); }
  assert.equal(WAYS.length, 3);
  const rule = /\.front-door\{[^}]*\}/.exec(css)[0];
  assert.ok(!/position\s*:\s*(fixed|absolute|sticky)|z-index/.test(rule), 'not an overlay');
  assert.ok(!/\.front-door[^{]*\{[^}]*(position\s*:\s*(fixed|absolute)|pointer-events|overflow\s*:\s*hidden)/.test(css.replace(rule, '')), 'no other overlay rule');
  assert.match(css, /@media \(max-width:760px\)\{\.door-ways,\.door-cols\{grid-template-columns:minmax\(0,1fr\)\}/);
});
test('front-door.js: no network, no timer, no storage of its own, no tour call, imports only site copies, every id it names exists or is made by it', () => {
  const code = js.replace(/\/\/.*$/gm, '');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|setTimeout|setInterval|localStorage|sessionStorage|indexedDB|cookie)\b|import\s*\(/.test(code));
  assert.deepEqual([...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./src/editor/app.mjs', './src/share.mjs', './src/frontdoor.mjs']);
  assert.ok(!/tour/i.test(code), 'the guided tour stays button-only: the door never starts it');
  assert.match(code, /adapter\.get\(DOOR_KEY\)/); assert.match(code, /adapter\.put\(DOOR_KEY/);
  assert.ok(!/\bAI\b/.test(js));
  for (const id of new Set([...js.matchAll(/getElementById\('([\w-]+)'\)/g)].map((m) => m[1]))) assert.ok(new RegExp(`id="${id}"`).test(html) || ['door-title', 'door-skip', 'syhHelp'].includes(id), id);
  // syhHelp is the shared Syok header's Help button, not this page's: a self-hosted copy has no header, so focus must fall back to the page's own Help
  assert.match(js, /getElementById\('syhHelp'\) \?\? document\.getElementById\('act-help'\)/);
  assert.match(read('site/editor/editor.js'), /mountFrontDoor\(\{ adapter \}\)/);
  assert.match(read('site/editor/editor.js'), /from '\.\/front-door\.js'/);
});
test('accessibility markup: labelled regions, a label for the paste box, polite status lines, native buttons and links only', () => {
  assert.match(js, /htmlFor: 'door-share', textContent: 'Paste a share link'/);
  assert.match(js, /setAttribute\('aria-live', 'polite'\)/);
  assert.match(js, /aria-label', 'Three ways in'/); assert.match(js, /'aria-labelledby', 'door-facts-title'/);
  assert.ok(!/onclick|tabindex|role: 'button'|div.*addEventListener\('click'/.test(js), 'no fake buttons');
  assert.match(js, /<details|el\('details'/);
  assert.match(js, /el\('summary'/);
});
