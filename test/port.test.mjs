// Port proof: Blockout's pure engine (src/engine) bundled for the BROWSER with no Node polyfills,
// evaluated in headless Chrome, compared number-for-number with the same engine run in Node.
// Blockout source is read from $BLOCKOUT_DIR and never copied into this repo. Skips if unset.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const BO = process.env.BLOCKOUT_DIR;
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';

function skipReason() {
  if (!BO) return 'BLOCKOUT_DIR not set - skipping Blockout browser-port proof (set it to a Blockout checkout with node_modules installed)';
  const esb = path.join(BO, 'node_modules/esbuild/lib/main.js');
  if (!fs.existsSync(path.join(BO, 'src/engine/evaluate.ts'))) return `BLOCKOUT_DIR=${BO} has no src/engine/evaluate.ts - skipping`;
  if (!fs.existsSync(esb)) return `no esbuild in ${BO}/node_modules (run npm ci there) - skipping`;
  if (!fs.existsSync(path.join(here, 'port/node_modules/playwright-core'))) return 'run `npm ci` in test/port first (playwright-core) - skipping';
  if (!fs.existsSync(CHROME)) return `no Chrome at ${CHROME} (set CHROME_PATH) - skipping`;
  return null;
}
const skip = skipReason();
if (skip) console.log('# ' + skip);

test('Blockout engine: browser (headless Chrome) == Node for a camera mark path at t=0 and t=1', { skip: skip || false }, async () => {
  const require = createRequire(path.join(BO, 'package.json'));
  const esbuild = require('esbuild');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-port-'));
  const E = BO.replace(/\\/g, '/') + '/src/engine';
  const entry = path.join(tmp, 'entry.ts');
  fs.writeFileSync(entry, `
export { createProject, createCameraMark, serializeProject, parseProject, validateProject } from '${E}/schema';
export { ShotEvaluator } from '${E}/evaluate';
`);
  // Browser bundle: platform=browser, NO polyfill plugins, NO externals - any Node import would fail the build.
  const br = await esbuild.build({ entryPoints: [entry], bundle: true, format: 'iife', globalName: 'Engine', platform: 'browser', write: false, logLevel: 'silent' });
  const brJs = br.outputFiles[0].text;
  assert.ok(!/require\(["'](node:)?(fs|path|os|child_process|electron)/.test(brJs), 'browser bundle must not require node modules');
  // Node bundle of the same sources
  const nd = path.join(tmp, 'engine.node.mjs');
  await esbuild.build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: nd, logLevel: 'silent' });
  const N = await import(pathToFileURL(nd).href);

  // ProjectDoc built only with the repo's own factory functions / types.
  const doc = N.createProject('port-proof');
  const shot = doc.scenes[0].shots[0];
  shot.camera.marks.push(
    N.createCameraMark({ x: 0, y: 1.6, z: 10 }, 0, 0, 0, 35),
    N.createCameraMark({ x: 4, y: 2.2, z: 6 }, 1, 0.5, -0.1, 50)
  );
  assert.deepEqual(N.validateProject(doc), [], 'doc validates');
  const json = N.serializeProject(doc);
  const nodeAt = (t) => { const p = N.parseProject(json).doc; return new N.ShotEvaluator(p.scenes[0], p.scenes[0].shots[0]).evaluate(t).camera; };
  const nodeOut = [nodeAt(0), nodeAt(1)];
  assert.equal(nodeOut[0].position.z, 10, 't=0 sits on mark 1');
  assert.equal(nodeOut[1].position.z, 6, 't=1 sits on mark 2');
  assert.equal(nodeOut[1].focalLength, 50);

  const { chromium } = createRequire(path.join(here, 'port/package.json'))('playwright-core');
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.setContent('<!doctype html><title>port</title><body></body>');
    await page.addScriptTag({ content: brJs });
    const res = await page.evaluate((j) => {
      const at = (t) => { const p = Engine.parseProject(j).doc; return new Engine.ShotEvaluator(p.scenes[0], p.scenes[0].shots[0]).evaluate(t).camera; };
      return { out: [at(0), at(1)], nodeGlobals: [typeof process, typeof require, typeof Buffer] };
    }, json);
    assert.deepEqual(errs, []);
    assert.deepEqual(res.nodeGlobals, ['undefined', 'undefined', 'undefined'], 'no Node globals in the page');
    assert.equal(JSON.stringify(res.out), JSON.stringify(nodeOut), 'browser numbers identical to Node numbers');
    console.log('# t=0', JSON.stringify(res.out[0])); console.log('# t=1', JSON.stringify(res.out[1]));
  } finally { await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
});
