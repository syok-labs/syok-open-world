// Reads every clip listed in a JSON file (made by scripts/measure-thresholds.mjs part C, or any list of { n, f }) with the REAL site/editor/clip-reader.js in headless Google Chrome
// and prints the sound level it measured. Needs: npm ci in test/e2e (playwright-core) and a system Chrome (CHROME_PATH). Run: node scripts/measure-chrome-audio.mjs list.json
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../test/e2e/', import.meta.url));
const { chromium } = require('playwright-core');
const { startServer } = await import(new URL('../test/e2e/server.mjs', import.meta.url));
const list = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const srv = await startServer(), browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage(); await page.goto(srv.url, { waitUntil: 'load' });
  for (const c of list) {
    const bytes = Array.from(fs.readFileSync(c.f));
    const r = await page.evaluate(async (b) => { const { readClip } = await import('./editor/clip-reader.js'); const t0 = performance.now(); const d = await readClip(new Blob([new Uint8Array(b)], { type: 'video/mp4' })); return { hasAudio: d.hasAudio, level: d.audioLevel ?? null, ms: Math.round(performance.now() - t0) }; }, bytes);
    console.log(c.n.padEnd(22), 'chrome', r.level ? `peak ${r.level.peakDb.toFixed(1)} rms ${r.level.rmsDb.toFixed(1)}` : 'not measured', `| ffmpeg peak ${c.peak} rms ${c.rms} | hasAudio ${r.hasAudio} | ${r.ms} ms`);
  }
} finally { await browser.close(); await srv.close(); }
