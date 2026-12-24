// Reusable page harness. runPage(steps) loads the page from the local server in headless Chrome, records
// console errors / failed requests / non-2xx responses, runs each step, writes a full-page screenshot,
// and returns {ok, failures}. Any recorded problem or failed step => ok=false. Never loosen assertions.
import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict"; import { fileURLToPath } from "node:url";
import { chromium, firefox } from "playwright-core";
import { startServer } from "./server.mjs";
const here = path.dirname(fileURLToPath(import.meta.url));
export const OUT = path.join(here, "out");

// steps: [{name, run: async ({page, url, assert, responses}) => void}]
// beforeGoto(page, srv): runs before the page is opened (to set up request interception).
// expectedFailures: [regex] for problems a test provokes on purpose (a console error, a failed or non-2xx request). Each must appear at least
// once, only matching messages are let through, and every other problem is still a failure. An entry may also be { re, browser: "chromium" | "firefox", optional: true }: the
// wording of a console message belongs to one engine, so an entry for the other engine is not expected to appear (nothing else about it changes, and Chrome, the CI
// browser, still needs every one of its own entries to appear). optional: true lets the message pass but does not require it (Firefox does not always deliver one message of this kind; the step that provokes it still checks the behaviour itself).
export async function runPage(steps = [], { path: pagePath = "", screenshot = "page.png", root, initScript, timeout, beforeGoto, expectedFailures = [], gate = false } = {}) {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await startServer(root);
  const failures = [], responses = [];
  let browser;
  try {
    // Default: headless Chrome (what CI runs). BROWSER=firefox runs the same tests in Firefox (FIREFOX_PATH = firefox binary; FIREFOX_HEADED=1 runs it
    // headed, e.g. under xvfb-run, because headless Firefox has no WebGL here). Same assertions either way - see docs/browser-support.md.
    browser = process.env.BROWSER === "firefox"
      ? await firefox.launch({ executablePath: process.env.FIREFOX_PATH || undefined, headless: process.env.FIREFOX_HEADED !== "1",
          firefoxUserPrefs: { "webgl.force-enabled": true, "webgl.forbid-software": false } })
      : await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, args: ["--no-sandbox"] });
    /* updated: the default window is 1280x640 (was 1280x800; the width stays because the Captured test clicks the 3D view at 70 percent of its width, which must stay left of the 360 px panel column). With the editor shell the 3D view fills the whole window, and software GL (no GPU, as on CI) draws every frame
       in proportion to the window area, so the heavy 3D e2e files ran about three times slower at 1280x800 and the job hit its 20 minute limit. Tests that need another size set it themselves. */
    const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
    if (timeout) page.setDefaultTimeout(timeout);
    /* updated: the entry gate (site/editor/entrygate.js) shows once to a first visitor and is remembered under this key. Every older test
       starts as a returning visitor (the key is set before the page runs), so none of their assertions changed. test/e2e/gate.mjs passes gate: true. */
    if (!gate) await page.addInitScript(() => { try { localStorage.setItem("syok-open-world:entered", "1"); } catch (e) { /* no storage */ } });
    // updated: every test that acts on a control by selector (click, fill, check ...) first opens the shell menu or panel group that holds it when the page shows the editor shell (see reveal below). Nothing a test asserts is changed.
    const ACT = ["click", "dblclick", "fill", "check", "uncheck", "selectOption", "setInputFiles", "focus", "hover", "press", "type"];
    for (const m of ACT) { const orig = page[m].bind(page); page[m] = async (sel, ...rest) => { if (typeof sel === "string") await reveal(page, sel); return orig(sel, ...rest); }; }
    const loc0 = page.locator.bind(page);
    page.locator = (sel, ...rest) => { const l = loc0(sel, ...rest); if (typeof sel === "string") for (const m of ACT) if (typeof l[m] === "function") { const o = l[m].bind(l); l[m] = async (...a) => { await reveal(page, sel); return o(...a); }; } return l; };
    if (initScript) await page.addInitScript(initScript);
    const seen = new Set();
    const engine = process.env.BROWSER === "firefox" ? "firefox" : "chromium";
    const expectedRe = expectedFailures.map(e => e instanceof RegExp ? e : e.re), expectedHere = expectedFailures.map(e => e instanceof RegExp || !e.browser || e.browser === engine), expectedNeeded = expectedFailures.map((e, i) => expectedHere[i] && (e instanceof RegExp || e.optional !== true));
    const problem = (msg) => { const k = expectedRe.findIndex((re, i) => expectedHere[i] && re.test(msg)); if (k >= 0) seen.add(k); else failures.push(msg); };
    page.on("console", m => { if (m.type() === "error") problem(`console error: ${m.text()}`); });
    page.on("pageerror", e => failures.push(`page error: ${e.message}`));
    page.on("requestfailed", r => problem(`request failed: ${r.url()} (${r.failure()?.errorText})`));
    page.on("response", r => { responses.push({ url: r.url(), status: r.status() }); if (r.status() >= 400) problem(`HTTP ${r.status()}: ${r.url()}`); });
    if (beforeGoto) await beforeGoto(page, srv);
    await page.goto(srv.url + pagePath, { waitUntil: "load" });
    for (const s of steps) {
      try { await s.run({ page, url: srv.url, assert, responses, root: srv.root }); console.log(`ok   ${s.name}`); }
      catch (e) { failures.push(`step "${s.name}": ${e.message}`); console.log(`FAIL ${s.name}`); }
    }
    expectedRe.forEach((re, k) => { if (expectedNeeded[k] && !seen.has(k)) failures.push(`expected problem never appeared: ${re}`); });
    await page.screenshot({ path: path.join(OUT, screenshot), fullPage: true });
  } catch (e) { failures.push(`harness: ${e.message}`); }
  finally { if (browser) await browser.close(); await srv.close(); }
  for (const f of failures) console.error("FAIL:", f);
  return { ok: failures.length === 0, failures };
}

export async function main(steps, opts) { const r = await runPage(steps, opts); process.exit(r.ok ? 0 : 1); }

// Editor shell helper (updated): once the entry screen is closed (a returning visitor, or after a save and reload) the page shows the editor shell, where Project, History,
// Share and Settings are menus and the panels sit in a column that shows one group at a time. reveal() does the one click that opens whatever holds `selector`; it
// does nothing when the page still shows the single-column layout or the control is already showing. It never changes what a test asserts.
export async function reveal(page, selector) {
  const where = await page.evaluate((s) => {
    if (document.documentElement.dataset.shell !== "on") return null;
    let n; try { n = document.querySelector(s); } catch { return null; }
    if (!n) return null;
    const m = n.closest(".shell-menu"), open = document.querySelector('.shell-menu[data-open="true"]');
    if (m) return getComputedStyle(m).display === "none" ? { menu: m.id } : null;
    const g = n.closest(".group"), out = { close: !!open };   // a menu left open would sit over the panel: close it first, as a click elsewhere does
    if (g && (getComputedStyle(g).display === "none" || document.getElementById("side-panel").dataset.open !== "true")) out.group = g.dataset.group;
    return out.close || out.group ? out : null;
  }, selector);
  if (!where) return;
  if (where.close) await page.keyboard.press("Escape");
  if (where.menu) await page.locator(where.menu === "menu-more" ? "#rail-more" : `[data-menu="${where.menu}"]`).click();
  else if (where.group) await page.locator(`#steps .step[data-step="${where.group}"]`).click();
}
