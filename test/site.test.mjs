import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { closure, ENTRY, TARGET } from '../scripts/build-site.mjs';
const dir = new URL('../site/', import.meta.url);
const repo = new URL('../', import.meta.url);
const files = ['bridge.js', 'index.html', 'site.css', 'site.js'];
const read = (f) => readFileSync(new URL(f, dir), 'utf8');
const walk = (rel) => readdirSync(new URL(rel, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(rel + e.name + '/') : [rel + e.name])).sort();
const everything = walk('');
const vendorFiles = everything.filter((f) => f.startsWith('vendor/'));
const ours = everything.filter((f) => !f.startsWith('vendor/'));   // every shipped file except pinned third-party code
const copies = everything.filter((f) => f.startsWith('editor/src/'));
const all = () => files.map(read).join('\n');
const URL_RE = /(?:https?:)?\/\/[^\s"')<>]+/g;

test('site files exist and nothing unexpected ships', () => {
  for (const f of files) assert.ok(existsSync(new URL(f, dir)), f);
  assert.deepEqual(readdirSync(dir).sort(), [...files, 'editor', 'vendor'].sort());
  assert.deepEqual(readdirSync(new URL('editor/', dir)).sort(), ['editor.js', 'guide.js', 'panels.js', 'src']);
  assert.deepEqual(vendorFiles, ['vendor/three/LICENSE', 'vendor/three/addons/controls/OrbitControls.js', 'vendor/three/three.core.js', 'vendor/three/three.module.js']);
});
test('no external urls in any shipped file we wrote (strict); vendored files are pinned instead', () => {
  const router = 'https://syok-ai-router.hosehmanagement.workers.dev';
  const repoLink = 'https://github.com/syok-labs/syok-open-world';
  for (const f of ours) {
    for (const u of read(f).match(URL_RE) || []) {
      const ok = f === 'bridge.js' ? u.replace(/[";,]+$/, '') === router : u === repoLink;
      assert.ok(ok, f + ': ' + u);
    }
  }
  assert.ok(read('index.html').includes('href="https://github.com/syok-labs/syok-open-world"'));
});
test('the editor code makes no network calls of its own', () => {
  for (const f of ours.filter((x) => x === 'editor/editor.js' || x === 'editor/panels.js' || x.startsWith('editor/src/') || x === 'site.js')) {
    assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b|import\s*\(/.test(read(f)), f);
  }
});
test('no external script, link or font; three.js comes from the import map pointing at site/vendor', () => {
  const h = read('index.html');
  for (const m of h.matchAll(/<(script|link)\b[^>]*>/gi)) assert.ok(!/(?:src|href)="(?:https?:)?\/\//i.test(m[0]), m[0]);
  assert.ok(!/@import|@font-face|fonts\.g/i.test(read('site.css')));
  const map = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(h)[1]);
  assert.deepEqual(map.imports, { three: './vendor/three/three.module.js', 'three/addons/': './vendor/three/addons/' });
  for (const target of Object.values(map.imports)) assert.ok(target.startsWith('./vendor/'), target);
  assert.ok(h.indexOf('type="importmap"') < h.indexOf('type="module"'), 'import map must come before the module script');
  assert.ok(existsSync(new URL('vendor/three/three.module.js', dir)) && existsSync(new URL('vendor/three/addons/controls/OrbitControls.js', dir)));
  assert.match(read('editor/editor.js'), /from 'three'/);
});
test('vendored three.js is exactly the pinned files, with its MIT licence text', () => {
  const { entries } = JSON.parse(readFileSync(new URL('policy/vendor.json', repo)));
  assert.deepEqual(entries.map((e) => e.path).sort(), vendorFiles.map((f) => 'site/' + f).sort());
  for (const e of entries) assert.equal(createHash('sha256').update(readFileSync(new URL(e.path, repo))).digest('hex'), e.sha256, e.path);
  assert.match(read('vendor/three/LICENSE'), /MIT License/);
  assert.match(read('vendor/three/LICENSE'), /three\.js authors/);
});
test('copies of src/ modules in site/editor/src are byte-identical to src/ (one source of truth)', () => {
  const need = closure();
  assert.deepEqual(copies.map((f) => f.slice('editor/src/'.length)), need, 'stale or missing copy: run npm run build:site');
  for (const rel of need) {
    assert.ok(Buffer.compare(readFileSync(new URL('src/' + rel, repo)), readFileSync(new URL(TARGET + rel, repo))) === 0, `site/${TARGET.slice(5)}${rel} differs from src/${rel}: run npm run build:site`);
  }
  assert.ok(ENTRY.includes('editor/app.mjs'));
});
test('browser code imports pure modules from site files only', () => {
  const src = read('editor/editor.js');
  const specs = [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
  assert.ok(specs.length >= 3);
  for (const s of specs) assert.ok(s === 'three' || s === './panels.js' || s === './guide.js' || s.startsWith('three/addons/') || s.startsWith('./src/'), s);
  for (const f of copies) for (const m of read(f).matchAll(/from\s+'(\.[^']+)'/g)) {
    const target = new URL(m[1], new URL(f, dir)).pathname;
    assert.ok(target.includes('/site/editor/src/') && existsSync(target), `${f} imports ${m[1]}`);
  }
});
test('every element id the editor uses exists in the page', () => {
  const h = read('index.html'), js = read('editor/editor.js');
  const ids = new Set([...js.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]));
  assert.ok(ids.size >= 10);
  for (const id of ids) assert.ok(new RegExp(`id="${id}"`).test(h), 'missing #' + id);
  assert.ok(/data-move="-1,0"/.test(h) && /data-move="0,1"/.test(h));
  for (const label of ['Undo', 'Redo', 'Save', 'Load', 'Export GLB']) assert.ok(h.includes('>' + label + '</button>'), label);
});
test('the Terrain and Sky panels mount into the page and import only site files', () => {
  assert.match(read('index.html'), /id="panels"/);
  assert.match(read('editor/editor.js'), /from '\.\/panels\.js'/);
  const src = read('editor/panels.js');
  assert.match(src, /getElementById\('panels'\)/);
  for (const s of [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1])) assert.ok(s === 'three' || s.startsWith('./src/'), s);
  assert.ok(existsSync(new URL('editor/src/editor/panels.mjs', dir)));
});
test('page text is honest: no build-from-words claim, no old Phase 1 note, no disabled build button', () => {
  const h = read('index.html');
  assert.ok(!/Editor arrives in Phase 1/.test(h));
  assert.ok(!/id="build"/.test(h));
  assert.ok(!/\bAI\b/.test(h));
  assert.ok(!/Describe a place/i.test(h));
  assert.match(h, /needs a signed-in Syok account/);
  assert.ok(!/not available yet/.test(h));
  assert.match(h, /ten templates/);
});
test('dark default and light toggle', () => {
  const h = read('index.html');
  assert.match(h, /data-theme="dark"/);
  assert.match(h, /id="theme-toggle"/);
  assert.match(read('site.css'), /\[data-theme="light"\]/);
  assert.match(read('site.js'), /'light'/);
});
test('licence mention', () => assert.match(read('index.html'), /Apache-2\.0/));
test('forbidden words absent', () => {
  const t = all();
  assert.ok(!/testimonial/i.test(t));
  assert.ok(!/new in/i.test(t));
  assert.ok(!/\bv?\d+\.\d+\.\d+\b/.test(t), 'version number');
});
test('first-run tour mounts in the page with a live region, a skip button and a show-again link; site files import only site files', () => {
  const h = read('index.html');
  for (const id of ['guide', 'guide-steps', 'guide-summary', 'guide-live', 'guide-skip', 'guide-again']) assert.ok(new RegExp(`id="${id}"`).test(h), id);
  assert.match(h, /id="guide-live"[^>]*aria-live="polite"/);
  assert.match(h, />Skip tour<\/button>/);
  assert.match(h, />Show tour again<\/button>/);
  assert.match(read('editor/editor.js'), /from '\.\/guide\.js'/);
  for (const s of [...read('editor/guide.js').matchAll(/from\s+'([^']+)'/g)].map((m) => m[1])) assert.ok(s.startsWith('./src/'), s);
  assert.ok(existsSync(new URL('editor/src/editor/guide.mjs', dir)) && existsSync(new URL('editor/src/editor/keys.mjs', dir)));
  assert.ok(!/\bAI\b/.test(read('editor/guide.js')) && !/\bAI\b/.test(read('editor/src/editor/guide.mjs')));
});
