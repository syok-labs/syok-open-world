// Reusable page harness. runPage(steps) loads the page from the local server in headless Chrome, records
// console errors / failed requests / non-2xx responses, runs each step, writes a full-page screenshot,
// and returns {ok, failures}. Any recorded problem or failed step => ok=false. Never loosen assertions.
import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict"; import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { startServer } from "./server.mjs";
const here = path.dirname(fileURLToPath(import.meta.url));
export const OUT = path.join(here, "out");

// steps: [{name, run: async ({page, url, assert, responses}) => void}]
export async function runPage(steps = [], { path: pagePath = "", screenshot = "page.png", root, initScript, timeout } = {}) {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await startServer(root);
  const failures = [], responses = [];
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, args: ["--no-sandbox"] });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    if (timeout) page.setDefaultTimeout(timeout);
    if (initScript) await page.addInitScript(initScript);
    page.on("console", m => { if (m.type() === "error") failures.push(`console error: ${m.text()}`); });
    page.on("pageerror", e => failures.push(`page error: ${e.message}`));
    page.on("requestfailed", r => failures.push(`request failed: ${r.url()} (${r.failure()?.errorText})`));
    page.on("response", r => { responses.push({ url: r.url(), status: r.status() }); if (r.status() >= 400) failures.push(`HTTP ${r.status()}: ${r.url()}`); });
    await page.goto(srv.url + pagePath, { waitUntil: "load" });
    for (const s of steps) {
      try { await s.run({ page, url: srv.url, assert, responses, root: srv.root }); console.log(`ok   ${s.name}`); }
      catch (e) { failures.push(`step "${s.name}": ${e.message}`); console.log(`FAIL ${s.name}`); }
    }
    await page.screenshot({ path: path.join(OUT, screenshot), fullPage: true });
  } catch (e) { failures.push(`harness: ${e.message}`); }
  finally { if (browser) await browser.close(); await srv.close(); }
  for (const f of failures) console.error("FAIL:", f);
  return { ok: failures.length === 0, failures };
}

export async function main(steps, opts) { const r = await runPage(steps, opts); process.exit(r.ok ? 0 : 1); }
