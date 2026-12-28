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
export async function runPage(steps = [], { path: pagePath = "", screenshot = "page.png", root, initScript, timeout, beforeGoto, expectedFailures = [], gate = false, revealQueries = true } = {}) {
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
    const ACT = ["click", "dblclick", "fill", "check", "uncheck", "selectOption", "setInputFiles", "focus", "hover", "press", "type", "scrollIntoViewIfNeeded"];
    /* updated: a question "is it visible / hidden" is also asked with the control's menu or panel open. Without this a "hidden" assertion would pass just because the panel
       is closed, which would say less than it did before. The tests of the layout itself pass revealQueries: false, since there a closed menu IS what they check. */
    if (revealQueries) ACT.push("isVisible", "isHidden");
    const QUERY = ["isVisible", "isHidden"];   // a question only opens what holds the control; it never presses Escape or closes the start card
    for (const m of ACT) { if (typeof page[m] !== "function") continue; const orig = page[m].bind(page); page[m] = async (sel, ...rest) => { if (typeof sel === "string") await reveal(page, sel, { query: QUERY.includes(m) }); return orig(sel, ...rest); }; }
    const loc0 = page.locator.bind(page);
    page.locator = (sel, ...rest) => { const l = loc0(sel, ...rest); if (typeof sel === "string") for (const m of ACT) if (typeof l[m] === "function") { const o = l[m].bind(l); l[m] = async (...a) => { await reveal(page, sel, { query: QUERY.includes(m) }); return o(...a); }; } return l; };
    // updated: in the new layout a panel starts closed, so a test that waits for one of its controls to show first opens it, as it would by clicking there. Nothing is loosened: the wait that follows is unchanged.
    const wait0 = page.waitForSelector.bind(page);
    page.waitForSelector = async (sel, o = {}) => { if (typeof sel === "string" && (!o.state || o.state === "visible")) { await wait0(sel, { ...o, state: "attached" }); if (!await page.isVisible(sel)) await reveal(page, sel); } return wait0(sel, o); };
    if (initScript) await page.addInitScript(initScript);
    const seen = new Set();
    const engine = process.env.BROWSER === "firefox" ? "firefox" : "chromium";
    const expectedRe = expectedFailures.map(e => e instanceof RegExp ? e : e.re), expectedHere = expectedFailures.map(e => e instanceof RegExp || !e.browser || e.browser === engine), expectedNeeded = expectedFailures.map((e, i) => expectedHere[i] && (e instanceof RegExp || e.optional !== true));
    const problem = (msg) => { const k = expectedRe.findIndex((re, i) => expectedHere[i] && re.test(msg)); if (k >= 0) seen.add(k); else failures.push(msg); };
    page.on("console", m => { if (m.type() === "error") problem(`console error: ${m.text()}`); });
    page.on("pageerror", e => failures.push(`page error: ${e.message}`));
    // a cut-off blob: load has been seen now and then on busy machines without its cause being found: say what it was, when, and during which step
    const began = Date.now(); let during = "opening the page";
    const about = (r) => (r.url().startsWith("blob:") ? ` [${r.resourceType()}, ${((Date.now() - began) / 1000).toFixed(1)} s in, during: ${during}]` : "");
    page.on("requestfailed", r => problem(`request failed: ${r.url()} (${r.failure()?.errorText})${about(r)}`));
    page.on("response", r => { responses.push({ url: r.url(), status: r.status() }); if (r.status() >= 400) problem(`HTTP ${r.status()}: ${r.url()}`); });
    // A picture or clip the page made itself (a blob: address, such as the thumbnail of a clip just recorded) can still be loading when a test
    // moves on. Leaving the page then cancels that load, and the line above reports it as a failed request although nothing is wrong: some runs
    // failed that way and others did not. So before the page is left (goto, reload, the end of the run) the harness waits for such loads to finish.
    // Nothing is ignored: a blob load that fails for any other reason, or is still cancelled, is reported as before.
    // updated: it waits until no such load is left AND none has started or ended for half a second (one often starts right after another), for up to 30 s
    // instead of 4 on a slow machine. The method is the one of physics.mjs.
    const loading = new Set(); let last = 0; const over = (r) => { if (loading.delete(r)) last = Date.now(); };
    // updated: the same holds for the page's own pictures from this site (the Templates cards load many small ones as they come into view)
    page.on("request", r => { if (r.url().startsWith("blob:") || (r.resourceType() === "image" && r.url().startsWith(srv.url))) { loading.add(r); last = Date.now(); } });
    page.on("requestfinished", over); page.on("requestfailed", over);
    /* updated: a load can also start AFTER half a quiet second, when the page is still storing a clip it recorded (it reads the file, then its
       thumbnail, one clip after another). Leaving then cancelled that load ("request failed: blob:... ERR_ABORTED"). The page says while it is
       storing (<html data-keeping>, site/editor/clip-keeper.js), and the half second is counted from when it is done. */
    const keeping = () => page.evaluate(() => !!document.documentElement?.dataset.keeping).catch(() => false);
    const settle = async () => {
      const end = Date.now() + 30000;
      while (Date.now() < end) {
        if (await keeping()) last = Date.now();
        else if (!loading.size && Date.now() - last >= 500) break;
        await new Promise(r => setTimeout(r, 25));
      }
    };
    for (const m of ["goto", "reload"]) { const leave = page[m].bind(page); page[m] = async (...a) => { await settle(); return leave(...a); }; }
    if (beforeGoto) await beforeGoto(page, srv);
    await page.goto(srv.url + pagePath, { waitUntil: "load" });
    for (const s of steps) {
      during = s.name;
      try { await s.run({ page, url: srv.url, assert, responses, root: srv.root }); console.log(`ok   ${s.name}`); }
      catch (e) { failures.push(`step "${s.name}": ${e.message}`); console.log(`FAIL ${s.name}`); }
    }
    expectedRe.forEach((re, k) => { if (expectedNeeded[k] && !seen.has(k)) failures.push(`expected problem never appeared: ${re}`); });
    during = "the last picture and closing";
    await page.screenshot({ path: path.join(OUT, screenshot), fullPage: true });
    await settle();
  } catch (e) { failures.push(`harness: ${e.message}`); }
  finally { if (browser) await browser.close(); await srv.close(); }
  for (const f of failures) console.error("FAIL:", f);
  return { ok: failures.length === 0, failures };
}

export async function main(steps, opts) { const r = await runPage(steps, opts); process.exit(r.ok ? 0 : 1); }

// Editor shell helper (updated: the Atlas-style frame). The page has routes, popover menus (world, Export, Share, Help, More) and one panel column that shows one
// group at a time. reveal() does the clicks that show whatever holds `selector`: open its page, then its menu or its group. It does nothing when the control is
// already showing. It never changes what a test asserts.
export async function reveal(page, selector, { query = false } = {}) {
  const look = () => page.evaluate((s) => {
    if (document.documentElement.dataset.shell !== "on") return null;
    let n; try { n = document.querySelector(s); } catch { return null; }
    if (!n) return null;
    const route = n.closest(".route");
    // a control of one Settings section is opened by that section's own address, so the default section (Profile) is not visited on the way
    if (route && route.hidden) return { route: route.dataset.route, direct: route.dataset.route === "settings" ? n.closest("[data-settings-section]")?.dataset.settingsSection ?? (n.closest("#settings-wrap") ? "advanced" : "") : "" };
    const pane = n.closest("[data-settings-section]");   // Settings shows one section at a time (#/settings/<section>)
    if (pane && pane.hidden) return { section: pane.dataset.settingsSection };
    const m = n.closest(".shell-menu"), open = document.querySelector('.shell-menu[data-open="true"]');
    if (m) {
      const sub = n.closest("[data-sub]");
      return getComputedStyle(m).display === "none" || (sub && sub.hidden) ? { menu: m.id, sub: !!sub } : null;
    }
    if (n.closest("#tour-box") || n.matches("[data-menu]")) return null;
    const g = n.closest(".group"), out = { close: !!open && document.documentElement.dataset.tourOpen !== "true" };   // a menu left open would sit over the page: close it first, as a click elsewhere does
    if (g && (getComputedStyle(g).display === "none" || document.getElementById("side-panel").dataset.open !== "true")) out.group = g.dataset.group;
    return out.close || out.group ? out : null;
  }, selector);
  // the start card covers the middle of an empty view and the prompt box waits behind it: close it with its own button, as a person would
  if (!query && await page.evaluate((s) => { try { return document.documentElement.dataset.doorOpen === "true" && !!document.querySelector(s)?.closest("#prompt-dock, #viewport"); } catch { return false; } }, selector)) await page.locator("#door-skip").click();
  let where = await look();
  // going to Advanced settings unfolds its panels; a test that opens them by clicking expects them folded as they were, so put them back after the harness's own navigation
  const folds = () => page.evaluate(() => ["settings-wrap", "adv-box"].map((id) => !!document.getElementById(id)?.open));
  const before = where?.direct === "advanced" || where?.section === "advanced" ? await folds() : null;
  if (where?.direct) { await page.evaluate((s) => { location.hash = "#/settings/" + s; }, where.direct); await page.waitForSelector("#route-settings:not([hidden])"); where = await look(); }
  else if (where?.route) { await goRoute(page, where.route); where = await look(); }
  if (where?.section) { await page.evaluate((s) => { location.hash = "#/settings/" + s; }, where.section); await page.waitForSelector(`[data-settings-section="${where.section}"]:not([hidden])`); where = await look(); }
  if (before) { await page.evaluate((was) => ["settings-wrap", "adv-box"].forEach((id, i) => { const n = document.getElementById(id); if (n) n.open = was[i]; }), before); where = await look(); }
  if (!where) return;
  if (where.close && !query) await page.keyboard.press("Escape");
  if (where.menu) await openMenu(page, where.menu, where.sub);
  else if (where.group) {
    if (await page.locator('html[data-route="scene-builder"]').count() === 0) await goRoute(page, "scene-builder");
    await page.locator(`#steps .step[data-step="${where.group}"]`).click();
  }
}
// Opens the folded Settings and Advanced panels, whether or not the page unfolded them itself (the frame does that on #/settings/advanced); a click on an open one would close it.
export async function openAdvanced(page) {
  await reveal(page, "#adv-box > summary");
  for (const id of ["settings-wrap", "adv-box"]) if (!(await page.evaluate((i) => document.getElementById(i).open, id))) await page.click(`#${id} > summary`);
}
export async function goRoute(page, route) {
  await page.evaluate((r) => { location.hash = "#/" + r; }, route);
  await page.waitForSelector(`#route-${route}:not([hidden])`);
}
export async function openMenu(page, id, sub = false) {
  const trigger = page.locator(`[data-menu="${id}"]:visible`).first();
  if (await page.locator(`#${id}[data-open="true"]`).count() === 0) {
    if (await trigger.count() === 0) await goRoute(page, "scene-builder");
    await page.locator(`[data-menu="${id}"]:visible`).first().click();
  }
  // asked in the page itself: page.isHidden would come back through reveal() and never end
  if (sub && await page.evaluate((i) => !!document.querySelector(`#${i} [data-sub]`)?.hidden, id)) await page.locator("#world-template-toggle").click();
}
