import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
const dir = new URL('../site/', import.meta.url);
const files = ['bridge.js', 'index.html', 'site.css', 'site.js'];
const read = (f) => readFileSync(new URL(f, dir), 'utf8');
const all = () => files.map(read).join('\n');

test('site files exist', () => {
  for (const f of files) assert.ok(existsSync(new URL(f, dir)), f);
  // 'editor' is the Phase 1 editor folder (not linked from the page yet); anything else is still refused.
  assert.deepEqual(readdirSync(dir).sort(), [...files, 'editor'].sort());
  assert.deepEqual(readdirSync(new URL('editor/', dir)).sort(), ['editor.js']);
});
test('no external urls except the github repo link', () => {
  const urls = all().match(/(?:https?:)?\/\/[^\s"')<>]+/g) || [];
  // bridge.js may name only the app's public router address (no secret); every other file only the repo link
  const router = 'https://syok-ai-router.hosehmanagement.workers.dev';
  for (const f of files) for (const u of read(f).match(/(?:https?:)?\/\/[^\s"')<>]+/g) || []) {
    const ok = f === 'bridge.js' ? [router].includes(u.replace(/[";,]+$/, '')) : u === 'https://github.com/syok-labs/syok-open-world';
    assert.ok(ok, f + ': ' + u);
  }
  assert.ok(read('index.html').includes('href="https://github.com/syok-labs/syok-open-world"'));
});
test('no external script, link or font', () => {
  const h = read('index.html');
  for (const m of h.matchAll(/<(script|link)\b[^>]*>/gi)) assert.ok(!/(?:src|href)="(?:https?:)?\/\//i.test(m[0]), m[0]);
  assert.ok(!/@import|@font-face|fonts\.g/i.test(read('site.css')));
});
test('disabled build button with Phase 1 note', () => {
  const h = read('index.html');
  assert.match(h, /<button id="build"[^>]*\bdisabled\b/);
  assert.match(h, /Editor arrives in Phase 1/);
  assert.match(h, /<label for="place">Describe a place<\/label>/);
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
