// Every control says what it does. This opens every page, panel, menu and section a person can reach without spending or signing in, and fails on any
// control whose description is missing, shorter than three words, without a full stop, or only its own label. No exceptions are allowed: fix the control.
// It also checks that one description really shows on hover, keyboard focus and long press, and that Escape hides it, on a wide screen and a phone.
import path from "node:path";
import { main, OUT, goRoute, openMenu } from "./page.mjs";
import { ROUTES } from "../../src/editor/frame.mjs";
import { SETTINGS_SECTIONS } from "../../src/workspace.mjs";

const SECTIONS = SETTINGS_SECTIONS;
const found = new Map();
let seen = 0;

async function sweep(page, where) {
  const r = await page.evaluate(() => {
    const norm = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const list = [...document.querySelectorAll('button, a[href], select, input:not([type="hidden"]), textarea, summary, [role="tab"], [role="button"], [tabindex="0"]')];
    const bad = [];
    for (const n of list) {
      const tip = (n.dataset.tip ?? "").trim(), count = tip.split(/\s+/).filter(Boolean).length;
      let why = "";
      if (!tip) why = "no description";
      else if (count < 3) why = "shorter than 3 words";
      else if (count > 20) why = "longer than 20 words";
      else if (!tip.endsWith(".")) why = "no full stop";
      else if (norm(tip) === norm(n.textContent) || norm(tip) === norm(n.getAttribute("aria-label"))) why = "only repeats the label";
      if (why) bad.push(`${n.tagName.toLowerCase()}${n.id ? "#" + n.id : ""}${n.className && typeof n.className === "string" ? "." + n.className.trim().split(/\s+/).join(".") : ""} "${(n.getAttribute("aria-label") || n.textContent || n.value || "").trim().slice(0, 40)}": ${why}${tip ? " (" + tip + ")" : ""}`);
    }
    return { n: list.length, bad };
  });
  seen = Math.max(seen, r.n);
  for (const b of r.bad) if (!found.has(b)) found.set(b, where);
}
const press = (page, sel) => page.evaluate((s) => { const n = document.querySelector(s); if (n && !n.disabled) n.click(); }, sel);
const unfold = (page) => page.evaluate(() => { for (const d of document.querySelectorAll("details")) d.open = true; });
const frames = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpUuQAAAABJRU5ErkJggg==", "base64");

const picturesIn = (page) => page.evaluate(() => Promise.all([...document.querySelectorAll('img[src*="template-thumbs"]')].map((i) => { i.loading = "eager"; return i.complete ? null : new Promise((done) => { i.onload = i.onerror = done; }); })));
const steps = [
  { name: "every control on every page, panel and section has its own description", async run({ page, assert }) {
    await page.waitForSelector("#viewport canvas", { state: "attached" });
    await sweep(page, "first load");
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("syok:show-start")));
    await sweep(page, "start card");
    await press(page, "#door-skip");
    for (const route of ROUTES) {
      await goRoute(page, route);
      await frames(page); await unfold(page); await frames(page);
      await sweep(page, route);
    }
    for (const id of SECTIONS) { await page.evaluate((s) => { location.hash = "#/settings/" + s; }, id); await unfold(page); await frames(page); await sweep(page, "settings " + id); }
    for (const sub of ["quickstart", "docs", "api-keys", "operations", "playground"]) {
      await page.evaluate((s) => { location.hash = "#/developer/" + s; }, sub); await frames(page);
      await press(page, "#dev-for-humans"); await sweep(page, "developer " + sub); await press(page, "#dev-for-agents");
    }
    await goRoute(page, "scene-builder");
    for (const step of ["build", "edit", "shoot", "film"]) {
      await press(page, `#steps .step[data-step="${step}"]`); await unfold(page); await frames(page);
      await sweep(page, "step " + step);
    }
    for (const id of ["shoot-add-person", "shoot-add-vehicle", "shoot-add-crowd", "shoot-add-camera", "shoot-keyframe", "bible-add-character", "bible-add-location", "room-furnish", "terrain-make", "versions-save"]) await press(page, "#" + id);
    await frames(page); await sweep(page, "after adding people and a camera");
    for (const sel of ['[id^="shoot-select-cast"]', '[id^="shoot-select-crowd"]', '[id^="shoot-select-camera"]', '[id^="shoot-select-"]', '[id^="act-add-"]', "#sound-add-dialogue", "#sound-add-ambience", "#sound-add-music", '[id^="film-select-"]', "#film-make-draft", "#multicam-open", '#outline-list button', "#lb-add"]) {
      await press(page, sel); await frames(page); await sweep(page, "after " + sel);
    }
    await press(page, "#multicam-close");
    for (const sel of ["#shoot-select-person-1", '[data-type="cast"][data-act="select"]']) { await press(page, sel); await sweep(page, "a person selected"); }
    for (const menu of ["menu-world", "menu-share", "menu-help", "menu-export"]) { await openMenu(page, menu); await unfold(page); await sweep(page, menu); await page.keyboard.press("Escape"); }
    await press(page, "#tour-help"); await frames(page); await sweep(page, "guided tour"); await press(page, "#tour-skip");

    await goRoute(page, "layout-builder"); await frames(page);
    for (const id of ["lb-coach-ok", "lb-add", "lb-menu", "lb-m-send", "lb-m-manage", "lb-outline-btn", "lb-search", "lb-inspector-btn", "lb-layers-btn", "lb-blueprint-more"]) { await press(page, "#" + id); await frames(page); await sweep(page, "layout " + id); }
    await press(page, "#lb-outline-btn"); await press(page, ".lb-ol"); await press(page, "#lb-inspector-btn"); await frames(page); await sweep(page, "layout inspector");

    await goRoute(page, "film-editor"); await page.waitForSelector("#fe-title");
    await press(page, "#fe-title"); await press(page, "#fe-add-picture-layer"); await press(page, "#fe-add-sound-layer");
    await page.locator("#fe-file").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: PNG });
    await page.waitForSelector(".fe-clip"); await frames(page); await sweep(page, "film editor with a title and a picture");
    await press(page, "#fe-sound"); await frames(page); await sweep(page, "film sound");

    await goRoute(page, "library"); await unfold(page); await frames(page);
    await page.waitForSelector("#route-library button");
    await sweep(page, "library with a file");
    await goRoute(page, "activity"); await frames(page); await sweep(page, "activity with a saved version");

    await goRoute(page, "view-maker"); await press(page, "#vm-world-scene");
    await page.waitForSelector("#vm-panel", { state: "visible" });
    await press(page, "#vm-add"); await page.waitForSelector("#vm-cameras li"); await frames(page); await sweep(page, "view maker with a world and a camera");
    await press(page, "#vm-close");

    await goRoute(page, "templates"); await frames(page);
    for (const type of ["place", "character", "animal", "film"]) {
      await press(page, `#route-templates .tp-card[data-type="${type}"] .tp-use`); await page.waitForSelector("#tp-dialog");
      await sweep(page, "templates chooser for a " + type); await press(page, "#tp-cancel");
    }
    await press(page, '#route-templates .tp-card[data-type="place"] .tp-use'); await press(page, '.tp-tool[data-route="scene-builder"]');
    await page.waitForSelector("#tp-confirm"); await sweep(page, "templates question before replacing a world"); await press(page, "#tp-cancel");

    assert.ok(seen > 200, "the sweep looked at " + seen + " controls");
    assert.deepEqual([...found].map(([what, where]) => `[${where}] ${what}`), [], found.size + " controls without a proper description");
  } },
  ...[[1536, 864], [390, 844]].map(([width, height]) => ({ name: `a description shows on hover, focus and long press, and Escape hides it, at ${width}x${height}`, async run({ page, assert }) {
    await page.setViewportSize({ width, height });
    await picturesIn(page);   // the sweep opens Templates, whose pictures load lazily; reloading while they load aborts them
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("#viewport canvas", { state: "attached" });
    await press(page, "#door-skip");
    const id = "act-help", sel = "#" + id;
    const want = await page.getAttribute(sel, "data-tip");
    assert.ok(want, "the control has a description");
    const state = () => page.evaluate((i) => {
      const b = document.getElementById("tip-bubble"), c = document.getElementById(i), r = b.getBoundingClientRect(), q = c.getBoundingClientRect();
      return { shown: !b.hidden, text: b.textContent, described: (c.getAttribute("aria-describedby") || "").split(" ").includes("tip-bubble"), live: b.getAttribute("aria-live"),
        inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, covers: r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top };
    }, id);
    const shows = async (how) => {
      await page.waitForFunction(() => !document.getElementById("tip-bubble").hidden);
      const s = await state();
      assert.deepEqual(s, { shown: true, text: want, described: true, live: "polite", inside: true, covers: false }, how);
    };
    const hidden = async (how) => { const s = await state(); assert.equal(s.shown, false, how); assert.equal(s.described, false, how); };

    const box = await page.locator(sel).boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await shows("hover");
    await page.screenshot({ path: path.join(OUT, `tips-${width}.png`) });
    await page.keyboard.press("Escape"); await hidden("Escape after hover");
    await page.mouse.move(1, height - 1);

    await page.keyboard.press("Shift");   // the keyboard is in use, so the next focus is a keyboard focus
    await page.evaluate((i) => document.getElementById(i).focus(), id);
    await shows("keyboard focus");
    await page.keyboard.press("Escape"); await hidden("Escape after focus");
    await page.evaluate(() => document.activeElement.blur());

    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await shows("long press");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await frames(page);
    assert.equal((await state()).shown, true, "it stays after the finger lifts");
    assert.equal(await page.evaluate(() => document.getElementById("menu-help").dataset.open === "true"), false, "a long press does not also press the control");
    await page.keyboard.press("Escape"); await hidden("Escape after a long press");
    await cdp.detach();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll");
  } })),
];

await main(steps, { screenshot: "tips.png" });
