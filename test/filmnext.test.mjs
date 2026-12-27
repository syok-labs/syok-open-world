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
test('the Film panel keeps its import list, and offers no enlarging control since nothing can run it', () => { // updated: the upscale plan box was removed (no upscale route exists)
  const js = read('site/editor/film-panel.js');
  assert.deepEqual([...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./src/film.mjs', './src/filmsend.mjs', './src/shotchecks.mjs', './src/clipcheck.mjs', './src/longshot.mjs', './clip-reader.js', './src/clipupload.mjs', './src/engines.mjs', './src/filmsend-depth.mjs', './src/filmjob.mjs', './film-depth.js', './film-sheets.js', './film-library.js', './src/filmsend-modal.mjs', './film-frames.js', './clip-keeper.js', './ai-mark.js', './spend-gate.js', './src/aimark.mjs', './src/filmsend-h3.mjs', './film-h3.js']); // updated: the Film panel also imports the engine registry, the Modal and depth-guided limits, the two picker boxes, the kept-job record and the Library's clip keeper; updated: and the MiniMax H3 routes and box; updated: and the reference sheet picker
  assert.ok(!/film-upscale|drawUpscale|data-upscale|dataset\.upscale|enlarged to/.test(js), 'no enlarging control and no promise of it'); // updated: replaces the checks on the removed upscale box
  assert.ok(!/Enlarging is a separate step/.test(js));
});
test('the Edit export reads no upscale plan and runs nothing', () => { // updated: the Film panel no longer offers a plan
  const js = code('site/editor/edit-export.js');
  assert.ok(!/upscale/i.test(js));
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
