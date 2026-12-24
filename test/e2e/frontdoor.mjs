// e2e for the front door (first-view entry screen): no account, no network beyond this site. Headless Chrome, software GL.
// Screenshots of the first view at 1280x720 and 390x844 (and the light theme) go to test/e2e/out/ and are looked at by a person.
import path from "node:path";
import { main, OUT } from "./page.mjs";
import { FACTS, PRIVACY, WAYS, PRODUCT, LINKS, MAP_HOSTS } from "../../src/frontdoor.mjs";

const KEY = "syok-open-world:door";
const fresh = async (page, size) => { // a first-time visitor: empty storage, address without a fragment
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); history.replaceState(null, "", location.pathname); });
  if (size) await page.setViewportSize(size);
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector("html[data-door-ready=true]");
  await page.evaluate(() => window.scrollTo(0, 0));   // a reload keeps the old scroll position; a first visit starts at the top
};
const doorShown = (page) => page.locator("#front-door").isVisible();
const storedDoor = (page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const focusedId = (page) => page.evaluate(() => document.activeElement && document.activeElement.id);
const shot = (page, name, full = false) => page.screenshot({ path: path.join(OUT, name), fullPage: full });
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const offSite = [];

const steps = [
  { name: "first visit at 1280x720: the door is open, built from the data file, and the editor below is not blocked", async run({ page, assert, url }) {
    page.on("request", (r) => { if (!r.url().startsWith(new URL(url).origin) && !r.url().startsWith("data:")) offSite.push(r.url()); });
    await fresh(page, { width: 1280, height: 720 });
    assert.equal(await doorShown(page), true);
    assert.equal(await page.locator("#door-title").innerText(), PRODUCT.name);
    assert.equal(await page.locator("#door-line").innerText(), PRODUCT.line);
    assert.deepEqual(await page.$$eval("#door-ways > li > h3", (n) => n.map((x) => x.textContent)), WAYS.map((w) => w.title));
    assert.deepEqual(await page.$$eval("#door-works li", (n) => n.map((x) => x.textContent)), FACTS.works.map((f) => f.text));
    assert.deepEqual(await page.$$eval("#door-notyet li", (n) => n.map((x) => x.textContent)), FACTS.notYet.map((f) => f.text));
    assert.deepEqual(await page.$$eval("#door-privacy li", (n) => n.map((x) => x.textContent)), PRIVACY.map((f) => f.text));
    assert.deepEqual(await page.$$eval("#door-links a", (n) => n.map((x) => x.href)), LINKS.map((l) => l.href));
    assert.match(await page.locator("#door-fact-captured").innerText(), /Captured places need your own splat file/);
    assert.match(await page.locator("#door-fact-film").innerText(), /Film needs your own keys/);
    assert.match(await page.locator("#door-fact-game").innerText(), /Godot import was verified on 4\.3 only/);
    assert.equal(await page.locator("#door-privacy").evaluate((d) => d.open), false, "privacy list starts closed");
    assert.equal(await page.locator("#tour-box").isVisible(), false, "the guided tour is not opened by the door");
    assert.equal(await page.locator("#tour-spot").isVisible(), false);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.tourOpen), undefined);
    assert.equal(await page.locator("#editor").isVisible(), true, "the editor is on the page under the door");
    assert.equal(await page.locator("#door-skip").isVisible(), true);
    const skipBox = await page.locator("#door-skip").boundingBox();
    assert.ok(skipBox.y >= 0 && skipBox.y + skipBox.height <= 720, "Skip is inside the first screen");
    for (const id of ["door-way-sentence", "door-way-template", "door-way-template-2", "door-share", "door-share-open"]) { const b = await page.locator("#" + id).boundingBox(); assert.ok(b && b.y + b.height <= 720, id + " is in the first 720 px"); }
    assert.equal(await page.locator("#door-way-saved").isDisabled(), true, "no saved project yet");
    assert.match(await page.locator("#door-saved-note").innerText(), /No saved project/);
    await shot(page, "frontdoor-1280x720.png"); await shot(page, "frontdoor-1280-full.png", true);
    // not blocking: an editor button works while the door is open
    await page.click("#start-template");
    await page.waitForFunction(() => /./.test(document.getElementById("status").textContent));
    assert.equal(await doorShown(page), true, "using the editor does not close the door by itself");
  } },
  { name: "keyboard: Tab walks the door in reading order; every control has a name; Enter opens a way", async run({ page, assert }) {
    await fresh(page);
    await page.focus("#door-skip");
    const order = [];
    for (let i = 0; i < 6; i++) { await page.keyboard.press("Tab"); order.push(await focusedId(page)); }
    assert.deepEqual(order.slice(0, 5), ["door-way-sentence", "door-way-template", "door-way-template-2", "door-share", "door-share-open"]);
    assert.equal(await page.evaluate(() => document.activeElement.tagName), "SUMMARY", "then the privacy summary, which opens with Enter");
    const unnamed = await page.$$eval("#front-door button, #front-door input, #front-door summary, #front-door a", (n) => n.filter((x) => !(x.innerText || x.getAttribute("aria-label") || (x.labels && x.labels.length) || "").toString().trim()).map((x) => x.id || x.tagName));
    assert.deepEqual(unnamed, [], "every control has an accessible name");
    assert.equal(await page.locator("#door-share").evaluate((i) => i.labels[0].textContent), "Paste a share link");
    const heads = await page.$$eval("#front-door h2, #front-door h3, #front-door h4", (n) => n.map((x) => x.tagName));
    assert.equal(heads[0], "H2"); assert.ok(heads.every((h, i) => i === 0 || +h[1] - +heads[i - 1][1] <= 1), "heading levels do not skip: " + heads.join(" "));
    assert.equal(await page.locator("#door-ways").getAttribute("aria-label"), "Three ways in");
    const snap = await page.locator("#front-door").ariaSnapshot();
    console.log("aria snapshot (first lines):\n" + snap.split("\n").slice(0, 14).join("\n"));
    await page.focus("#door-way-sentence"); await page.keyboard.press("Enter");
    assert.equal(await focusedId(page), "nl-input", "focus lands in the words box");
    assert.equal(await doorShown(page), false);
    assert.equal(await page.locator("#door-again").isVisible(), true);
  } },
  { name: "closing is remembered through the existing storage pattern only; a returning visitor goes straight to the editor", async run({ page, assert }) {
    await fresh(page);
    await page.click("#door-skip");
    assert.equal(await doorShown(page), false);
    assert.equal(await focusedId(page), "door-again");
    assert.deepEqual(JSON.parse(await storedDoor(page)), { v: 1, dismissed: true });
    const keys = await page.evaluate(() => Object.keys(localStorage).sort());
    assert.ok(keys.includes(KEY));
    assert.ok(keys.every((k) => /^(syok-open-world:|syok-ow-theme$|myok_|syok_)/.test(k)), "no new kind of key: " + keys.join(", "));
    assert.equal(await page.evaluate(() => document.cookie), "", "no cookie");
    await page.reload({ waitUntil: "load" }); await page.waitForSelector("html[data-door-ready=true]");
    assert.equal(await doorShown(page), false, "stays closed after reload");
    assert.equal(await page.locator("#door-again").isVisible(), true);
    await page.click('.shell-actions button[aria-label="Project"]');   // updated: with the entry screen closed the editor shell is on and the template button lives in the Project menu, which has to be opened first
    await page.click("#start-template");   // the editor is usable at once
    await page.waitForFunction(() => /./.test(document.getElementById("status").textContent));
    await page.click("#door-again");
    assert.equal(await doorShown(page), true, "About this page brings it back");
    assert.equal(await focusedId(page), "door-skip");
    await page.reload({ waitUntil: "load" }); await page.waitForSelector("html[data-door-ready=true]");
    assert.equal(await doorShown(page), false, "reopening for a look does not undo the saved choice");
  } },
  { name: "ways in: template and city focus the existing controls", async run({ page, assert }) {
    await fresh(page);
    await page.click("#door-way-template");
    assert.equal(await focusedId(page), "template"); assert.equal(await doorShown(page), false);
    await fresh(page);
    const cityList = page.waitForResponse((r) => r.url().endsWith("/data/cities15000.js"));   // set up before the click so the answer cannot be missed
    await page.click("#door-way-template-2");
    assert.equal(await focusedId(page), "city-input");
    await cityList; await page.waitForLoadState("networkidle");   // the city list loads on focus; wait for it by name (networkidle alone can return before the request starts on a busy machine), then let it finish before the next reload
    await page.evaluate(() => localStorage.clear());
  } },
  { name: "saved world: a returning visitor with a save never sees the door; About this page offers Load and it uses the editor's own Load", async run({ page, assert }) {
    await fresh(page);
    await page.click("#save");
    await page.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent));
    await page.evaluate(() => localStorage.removeItem("syok-open-world:door"));
    await page.reload({ waitUntil: "load" }); await page.waitForSelector("html[data-door-ready=true]");
    assert.equal(await doorShown(page), false, "a saved project means no door");
    await page.click("#door-again");
    assert.equal(await page.locator("#door-way-saved").isDisabled(), false);
    assert.match(await page.locator("#door-saved-note").innerText(), /saved project was found/);
    await page.click("#door-way-saved");
    await page.waitForFunction(() => /^Loaded|^Opened|loaded/i.test(document.getElementById("status").textContent), null, { timeout: 5000 });
    assert.equal(await focusedId(page), "load"); assert.equal(await doorShown(page), false);
  } },
  { name: "share link: pasted into the door it opens as a remix; a bad paste says so and keeps the door; arriving by link skips the door", async run({ page, assert, url }) {
    await fresh(page);
    await page.click("#share-make");
    await page.waitForFunction(() => document.getElementById("share-link").value.includes("#world="));
    const link = await page.inputValue("#share-link");
    await fresh(page);
    await page.fill("#door-share", "hello"); await page.click("#door-share-open");
    assert.match(await page.locator("#door-share-status").innerText(), /does not look like a share link/);
    assert.equal(await doorShown(page), true);
    await page.fill("#door-share", link); await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("share-panel").dataset.opened, null, { timeout: 5000 });
    assert.match(await page.locator("#status").innerText(), /Opened a shared world as a remix/);
    assert.equal(await doorShown(page), false);
    assert.equal(await page.evaluate(() => location.hash), "", "the share code cleared the address as it always does");
    await page.evaluate(() => { localStorage.clear(); });
    await page.goto(link, { waitUntil: "load" }); await page.waitForSelector("html[data-door-ready=true]");
    await page.waitForFunction(() => document.getElementById("share-panel").dataset.opened, null, { timeout: 5000 });
    assert.equal(await doorShown(page), false, "someone who arrives by a share link goes straight to the world");
    assert.equal(await page.locator("#door-again").isVisible(), true);
  } },
  { name: "phone 390x844: the door fits the width, the three ways and Skip are reachable, nothing overlaps the editor", async run({ page, assert }) {
    await fresh(page, { width: 390, height: 844 });
    assert.equal(await doorShown(page), true);
    assert.equal(await noSideScroll(page), true, "no sideways scroll");
    const over = await page.$$eval("#front-door *", (n) => n.filter((x) => x.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((x) => x.id || x.tagName));
    assert.deepEqual(over, [], "nothing wider than the screen");
    const sk = await page.locator("#door-skip").boundingBox(); assert.ok(sk.y + sk.height <= 844 && sk.x >= 0 && sk.x + sk.width <= 390);
    const first = await page.locator("#door-way-sentence").boundingBox(); assert.ok(first.y + first.height <= 844, "first way in is on the first screen");
    const cols = await page.$eval("#door-ways", (n) => getComputedStyle(n).gridTemplateColumns.split(" ").length); assert.equal(cols, 1, "one column on a phone");
    const door = await page.locator("#front-door").boundingBox(), ed = await page.locator("#editor").boundingBox();
    assert.ok(ed.y >= door.y + door.height - 1, "the editor starts below the door");
    const targets = await page.$$eval("#front-door button", (n) => n.map((x) => { const r = x.getBoundingClientRect(); return [x.id, Math.round(r.height)]; }));
    for (const [id, h] of targets) assert.ok(h >= 36, `${id} is ${h}px tall`);
    await shot(page, "frontdoor-390x844.png"); await shot(page, "frontdoor-390-full.png", true);
    await page.click("#door-privacy summary");
    assert.equal(await page.locator("#door-privacy").evaluate((d) => d.open), true);
    for (const h of MAP_HOSTS) assert.ok((await page.locator("#door-privacy").innerText()).includes(h), h);
    assert.equal(await noSideScroll(page), true, "no sideways scroll with the privacy list open");
    await shot(page, "frontdoor-390-privacy.png", true);
  } },
  { name: "light theme at 1280x720 still reads", async run({ page, assert }) {
    await fresh(page, { width: 1280, height: 720 });
    await page.click("#theme-toggle");
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
    await shot(page, "frontdoor-1280x720-light.png");
    await page.click("#theme-toggle");
  } },
  { name: "no request left this site and none went to a map host while the door was used", async run({ assert, responses }) {
    assert.deepEqual(offSite, [], "off-site requests: " + offSite.join(", "));
    for (const r of responses) for (const h of MAP_HOSTS) assert.ok(!r.url.includes(h), r.url);
  } },
];
await main(steps, { screenshot: "frontdoor.png" });
