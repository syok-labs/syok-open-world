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

test('a state left out of one every-button job is pressed by another one, in the same world and sign-in', () => {
  const jobs = readdirSync(new URL('./e2e/', import.meta.url)).filter((f) => /^everybutton(-\d+)?\.mjs$/.test(f)).map((f) => {
    const s = readFileSync(new URL(`./e2e/${f}`, import.meta.url), 'utf8'), get = (re) => s.match(re)?.[1] ?? null;
    return { f, groups: get(/groups: (\[[^\]]*\])/), except: get(/except: "([^"]+)"/), only: get(/only: "([^"]+)"/), combos: get(/combos: (\[.*?\])/) };
  });
  const left = jobs.filter((j) => j.except);
  assert.equal(left.length, 2);
  for (const j of left) assert.ok(jobs.some((o) => o.only === j.except && o.groups === j.groups && o.combos === j.combos), `${j.f} leaves out "${j.except}" and no other job presses it`);
  // the movements box left out there is in the card the two own jobs press
  for (const j of left) assert.ok(readFileSync(new URL(`./e2e/${j.f}`, import.meta.url), 'utf8').includes('without: "#act-box"'));
  for (const j of jobs.filter((x) => x.only)) assert.ok(readFileSync(new URL(`./e2e/${j.f}`, import.meta.url), 'utf8').includes('within: "#shoot-panel"'), `${j.f} must press the whole card`);
  const lib = readFileSync(new URL('./e2e/everybutton-lib.mjs', import.meta.url), 'utf8');
  for (const j of jobs) if (j.only) assert.ok(lib.includes(`at("${j.only}"`), `${j.f}: there is no state called "${j.only}"`);
});
