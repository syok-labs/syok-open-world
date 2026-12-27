import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { ENTRY, closure } from '../scripts/build-site.mjs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const code = (f) => read(f).replace(/\/\/.*$/gm, '');

test('the new pure modules are copied into the site byte for byte, through film.mjs and editexport.mjs', () => {
  const c = closure();
  for (const f of ['successor.mjs', 'upscale.mjs']) { assert.ok(c.includes(f), f); assert.equal(read('site/editor/src/' + f), read('src/' + f), f); }
  assert.ok(ENTRY.includes('film.mjs') && ENTRY.includes('editexport.mjs'));
});
test('the Film panel keeps its import list; the upscale option and the engine note touch no network, no file and no run', () => {
  const js = read('site/editor/film-panel.js');
  assert.deepEqual([...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./src/film.mjs', './src/filmsend.mjs', './src/shotchecks.mjs', './src/clipcheck.mjs', './src/longshot.mjs', './clip-reader.js', './src/clipupload.mjs', './src/engines.mjs', './src/filmsend-depth.mjs', './src/filmjob.mjs', './film-depth.js', './film-library.js', './src/filmsend-modal.mjs', './film-frames.js', './clip-keeper.js', './ai-mark.js', './spend-gate.js', './src/aimark.mjs', './src/filmsend-h3.mjs', './film-h3.js']); // updated: the Film panel also imports the engine registry, the Modal and depth-guided limits, the two picker boxes, the kept-job record and the Library's clip keeper; updated: and the MiniMax H3 routes and box; updated: and the long-shot cut, the "made with AI" mark and the monthly limit
  const a = js.indexOf('function drawUpscale'), b = js.indexOf('// ---- earlier takes');
  assert.ok(a > 0 && b > a);
  const body = js.slice(a, b).replace(/\/\/.*$/gm, '');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|SyokOpenWorldBridge|Blob|FileReader|createObjectURL|localStorage|sessionStorage|keepPut|eval|Function)\b/.test(body), 'drawUpscale only plans and sets a data attribute');
  assert.match(js, /id: 'film-upscale-on', type: 'checkbox'/); assert.ok(!/upOn\.checked = true|checked: true/.test(js), 'the upscale box starts off');
});
test('the Edit export only reads the plan from the Film panel and passes it on; it never builds or runs anything else', () => {
  const js = code('site/editor/edit-export.js');
  assert.match(js, /upscaleFromData\(document\.getElementById\('film-panel'\)\?\.dataset\.upscale/);
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|SyokOpenWorldBridge)\b/.test(js));
});
test('Settings: both optional switches are off in a fresh panel and the successor one is a plain checkbox next to its note', () => {
  const js = read('site/editor/settings-panel.js');
  assert.match(js, /id: 'adv-successor-on', type: 'checkbox'/); assert.ok(!/successorOn\.checked = true/.test(js));
  assert.match(js, /setSuccessorRuntime\(successorStatus\(config\)\)/);
});
test('the e2e workflow runs the new test and no step name has a colon', () => {
  const y = read('.github/workflows/e2e.yml');
  assert.match(y, /run: node filmnext\.mjs/); assert.ok(existsSync(new URL('../test/e2e/filmnext.mjs', import.meta.url)));
  for (const m of y.matchAll(/^\s+- name: (.*)$/gm)) assert.ok(!m[1].includes(':'), m[1]);
});
test('the licence notes for the upscale tools are in the code, with the date they were read', () => {
  const t = read('src/upscale.mjs');
  assert.match(t, /BSD 3-Clause/); assert.match(t, /Real-ESRGAN-ncnn-vulkan.*MIT/); assert.match(t, /Video2X.*GNU Affero/); assert.match(t, /24 Dec 2026/);
});
