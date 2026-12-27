// Guards .github/workflows/e2e.yml: every browser test file is run by exactly one job, and every job keeps its 20 minute limit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// Files in test/e2e that are not tests: other e2e files import them and they do nothing when run alone.
const HELPERS = {
  'everybutton-lib.mjs': 'the crawler used by the everybutton*.mjs files',
  'fakeroom.mjs': 'a stand-in live room used by livelink.mjs',
  'mp4.mjs': 'a small MP4 reader used by the recording tests',
  'page.mjs': 'the shared page harness (server, Chrome, error recording)',
  'server.mjs': 'the static server for site/',
  'skypage.mjs': 'shared setup for assets-sky.mjs and assets-sky-record.mjs',
  'splatpage.mjs': 'shared setup for splatviewer.mjs and meshmaker.mjs',
};

// The jobs of the workflow as { name: text }. The layout is plain: a job is a key indented by two spaces under "jobs:".
function jobs(yml) {
  const parts = yml.split(/^jobs:\n/m)[1].split(/^ {2}([A-Za-z0-9_-]+):\n/m);
  const out = {};
  for (let i = 1; i < parts.length; i += 2) out[parts[i]] = parts[i + 1];
  return out;
}

const all = jobs(read('.github/workflows/e2e.yml'));
const files = readdirSync(new URL('./e2e/', import.meta.url)).filter((f) => f.endsWith('.mjs')).sort();
const runBy = (file) => Object.keys(all).filter((j) => [...all[j].matchAll(/^ +run: node (\S+\.mjs)\b/gm)].some((m) => m[1] === file));

test('the two job names the site checks know are still there', () => {
  for (const name of ['e2e-editor', 'e2e-pages']) assert.ok(all[name], name);
});

test('every e2e job has a 20 minute limit', () => {
  assert.ok(Object.keys(all).length >= 2);
  for (const [name, text] of Object.entries(all)) assert.match(text, /^ {4}timeout-minutes: 20$/m, name);
});

test('every e2e test file is run by exactly one job', () => {
  for (const f of files) {
    if (Object.hasOwn(HELPERS, f)) continue;
    assert.equal(runBy(f).length, 1, `${f} is run by ${runBy(f).join(', ') || 'no job'}`);
  }
});

test('every file the workflow runs exists', () => {
  for (const m of read('.github/workflows/e2e.yml').matchAll(/^ +run: node (\S+\.mjs)\b/gm)) assert.ok(files.includes(m[1]), m[1]);
});

test('every helper left out of the jobs still exists, is imported by another e2e file and is not run', () => {
  for (const f of Object.keys(HELPERS)) {
    assert.ok(files.includes(f), f);
    assert.ok(files.some((o) => o !== f && read(`test/e2e/${o}`).includes(`"./${f}"`)), `${f} is imported by no e2e file`);
    assert.deepEqual(runBy(f), [], f);
  }
});
