// e2e for "no control that does nothing": each control that used to be switched off now works, or is gone. Headless Chrome, software GL, a FAKE
// bridge (no network, no account). Screenshots are written to out/dead-*.png.
import path from "node:path";
import { main, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const world = applyOperations(createWorld("Yard"), [
  { op: "add_item", layer: "build", id: "bench-1", kind: "bench", position: [0, 0, 0] },
  { op: "add_item", layer: "build", id: "tree-1", kind: "tree", position: [5, 0, 2] },
  { op: "add_cast", id: "person-1", kind: "person", name: "Mei", position: [-4, 0, 3] },
]);

const fakeInit = () => {
  window.__calls = [];
  const fake = { signedIn: () => true, isPaid: () => true, signInUrl: () => "/app/", ready: async () => {}, account: () => null,
    api: async (p) => { window.__calls.push(p); if (p === "/v1/me") return { plan: "free" }; if (p === "/v1/keys") return { providers: [{ provider: "openai", status: "active" }] };
      if (p === "/v1/fal/status") return { connected: false }; if (p === "/v1/effects/keys") return { services: [{ provider: "modalh3", connected: true }] }; return {}; } };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};

async function saved(page) {
  await page.evaluate(() => { document.getElementById("status").textContent = ""; document.getElementById("save").click(); });
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  const w = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
  await page.evaluate(() => { document.getElementById("status").textContent = ""; });
  return w;
}
const ids = (w) => Object.values(w.layers).flatMap((l) => l.items.map((i) => i.id)).sort();
const undo = (page) => page.evaluate(() => document.getElementById("undo").click());
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `dead-${name}.png`) });
const showPanels = (page) => page.evaluate(() => { for (const p of ["outline", "inspector"]) if (document.getElementById(p).hidden) document.getElementById(`toggle-${p}`).click(); });
let start;

const steps = [
  { name: "Duplicate in the Inspector copies the selected thing beside it, selects the copy, and one Undo takes it back", async run({ page, assert }) {
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    start = await saved(page);
    await showPanels(page);
    await page.click('#outline button[data-id="bench-1"]');
    assert.equal(await page.locator("#insp-duplicate").isDisabled(), false);
    await page.click("#insp-duplicate");
    await page.waitForFunction(() => document.getElementById("inspector-title").textContent.includes("bench-2") || document.querySelector('#outline button[data-id="bench-2"][aria-current="true"]'));
    await shot(page, "duplicate");
    const w = await saved(page);
    assert.deepEqual(ids(w), [...ids(start), "bench-2"].sort());
    assert.notDeepEqual(w.layers.build.items.find((i) => i.id === "bench-2").position, [0, 0, 0]);
    await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "Ctrl+D and Cmd+D copy the selected cast member with a new name", async run({ page, assert }) {
    await page.click('#outline button[data-id="person-1"]');
    for (const key of ["Control+d", "Meta+d"]) {
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press(key);
      const w = await saved(page);
      assert.deepEqual(w.layers.cast.items.map((i) => i.name), ["Mei", "Mei 2"], key);
      await undo(page);
      assert.deepEqual(await saved(page), start);
      await page.click('#outline button[data-id="person-1"]');
    }
  } },
  { name: "'duplicate the tree' typed in the words box copies it with no model call", async run({ page, assert }) {
    await page.fill("#nl-input", "duplicate the tree"); await page.press("#nl-input", "Enter");
    await page.waitForFunction(() => /Made a copy of Tree 1: Tree 2/.test(document.getElementById("nl-status").textContent));
    assert.ok(ids(await saved(page)).includes("tree-2"));
    assert.ok(!(await page.evaluate(() => window.__calls)).some((p) => /generate|chat/.test(p)));
    await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "the Engine list offers only engines that can send: nothing switched off, nothing marked not built", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => Number(document.getElementById("film-panel").dataset.shots) > 0);
    const opts = await page.$$eval("#film-engine option", (o) => o.map((x) => ({ value: x.value, text: x.textContent, off: x.disabled })));
    assert.ok(opts.length > 3);
    assert.deepEqual(opts.filter((o) => o.off || /not built/i.test(o.text) || ["modal-ltx-depth", "wan21-vace-modal", "hosted-own-key"].includes(o.value)), []);
  } },
  { name: "shots saved with an engine that is gone open on the default engine, with one plain line", async run({ page, assert }) {
    await page.click("#film-make-draft");   // a draft makes the shot worth keeping in this browser
    const KEY = "syok-open-world:film-shots";
    await page.waitForFunction((k) => !!localStorage.getItem(k), KEY);
    // the take history is rewritten too, as an old saved shot would hold it
    await page.evaluate((k) => { const v = JSON.parse(localStorage.getItem(k)); for (const r of v.shots) r.engine = "wan21-vace-modal"; for (const rows of Object.values(v.log ?? {})) for (const t of rows) t.engine = "wan21-vace-modal"; localStorage.setItem(k, JSON.stringify(v)); }, KEY);
    await page.reload();
    await page.click("#starter-shoot");
    await page.waitForFunction(() => /named a video engine that cannot send, so it now uses /.test(document.getElementById("film-status").textContent));
    assert.equal(await page.inputValue("#film-engine"), "h3-modal");
    // the old take still names its engine, and says what to pick instead
    const takes = await page.textContent("#film-takes");
    assert.match(takes, /Take 1: Wan 2\.1 VACE on Modal \(cannot send: pick MiniMax H3 or Wan 2\.2\)/);
    assert.doesNotMatch(takes, /not built/i);
    await shot(page, "engines");
  } },
  { name: "Film sound offers the temp music and no music engine that cannot be used", async run({ page, assert }) {
    await page.evaluate(() => { location.hash = "#/film-editor"; });
    await page.waitForSelector("#route-film-editor[data-ready]");
    await page.click("#fe-sound");
    await page.waitForSelector("#sf-music-make");
    assert.equal(await page.locator("#sf-music button:disabled, #sf-engines").count(), 0);
    assert.doesNotMatch(await page.locator("#sf-music").innerText(), /cannot be used|Not wired|none can be used/i);
    await page.locator("#sf-music").scrollIntoViewIfNeeded();
    await shot(page, "music");
  } },
  { name: "Connectors says plainly what a plugin can be, with no 'not available yet' line", async run({ page, assert }) {
    await page.evaluate(() => { location.hash = "#/connectors"; });
    await page.click("#cx-tab-plugins");
    const text = await page.locator("#cx-panel-plugins").innerText();
    assert.match(text, /Here a plugin means its online tool servers only/);
    assert.doesNotMatch(text, /not available yet/i);
    await shot(page, "plugins");
  } },
  { name: "Settings has no Members section with a switched-off Invite; General opens the working Build with friends", async run({ page, assert }) {
    await page.evaluate(() => { location.hash = "#/settings/general"; });
    await page.waitForSelector("#settings-friends");
    assert.equal(await page.locator('#route-settings a[data-section="members"], #pane-members').count(), 0);
    assert.equal(await page.locator("#route-settings button:disabled:visible").count(), 0);
    await shot(page, "settings");
    await page.click("#settings-friends");
    await page.waitForSelector('#menu-share[data-open="true"] #live-panel fieldset');
    await page.locator("#live-panel").scrollIntoViewIfNeeded();
    await shot(page, "friends");
  } },
  { name: "System status in the account menu checks each thing now, and never calls an unchecked thing working", async run({ page, assert }) {
    await page.evaluate(() => { location.hash = "#/scene-builder"; document.getElementById("acct-status").click(); });
    await page.waitForFunction(() => document.querySelectorAll("#status-rows li").length === 7);
    const state = (id) => page.getAttribute(`#status-rows li[data-row="${id}"]`, "data-state");
    for (const id of ["signin", "syok", "switch", "engines", "webgl"]) assert.equal(await state(id), "ok", id);
    assert.match(await page.locator('#status-rows li[data-row="engines"]').innerText(), /OpenAI.*MiniMax H3 on your Modal/i);
    assert.match(await page.locator("#status-summary").innerText(), /\d+ working, \d+ needs? attention, \d+ not checked\./);
    const calls = await page.evaluate(() => window.__calls);
    for (const p of ["/v1/me", "/v1/keys", "/v1/effects/keys", "/v1/fal/status"]) assert.ok(calls.includes(p), p);
    await shot(page, "status");
    await page.click("#status-close");
    assert.equal(await page.locator("#status-dialog").isVisible(), false);
  } },
  { name: "'is everything working' typed in the words box opens System status", async run({ page }) {
    await page.fill("#nl-input", "is everything working"); await page.press("#nl-input", "Enter");
    await page.waitForSelector("#status-dialog[open] #status-rows li");
    await page.click("#status-close");
  } },
  { name: "View replay plays back this visit's changes in Layout Builder, with pause, step and speed, and changes nothing", async run({ page, assert }) {
    await page.reload();
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    // two copies of whatever thing on the ground this world holds (earlier steps have replaced the first world with a starter)
    const start2 = await saved(page), first = start2.layers.build.items[0].id;
    await showPanels(page);
    await page.click(`#outline button[data-id="${first}"]`);
    for (let n = 1; n <= 2; n++) {
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press("Control+d");
      assert.equal((await saved(page)).layers.build.items.length, start2.layers.build.items.length + n);
    }
    const before = await saved(page);
    await page.evaluate(() => { location.hash = "#/layout-builder"; });
    await page.waitForSelector('#lb-canvas[data-ready="true"]');
    await page.click("#lb-menu"); await page.click("#lb-m-replay");
    await page.click("#lb-rp-play");   // pause
    const at = () => page.getAttribute("#lb-canvas", "data-replay");
    const items = async () => Number(await page.getAttribute("#lb-canvas", "data-items"));
    await page.click("#lb-rp-next"); await page.click("#lb-rp-next");
    assert.equal(await at(), "2");
    const last = await items();
    assert.match(await page.locator("#lb-replay-step").innerText(), /Step 2 of 2: Added 1 /i);
    await page.click("#lb-rp-prev");
    assert.equal(await items(), last - 1);
    await page.click("#lb-rp-prev");
    assert.equal(await items(), last - 2);
    await page.selectOption("#lb-rp-speed", "4");
    await page.click("#lb-rp-play");
    await page.waitForFunction(() => document.getElementById("lb-canvas").dataset.replay === "2" && document.getElementById("lb-rp-play").textContent === "Play");
    await page.click("#lb-rp-prev");
    await shot(page, "replay");
    await page.keyboard.press("Delete");
    await page.click("#lb-rp-close");
    assert.equal(await page.locator("#lb-replay").isVisible(), false);
    assert.equal(await items(), last);
    assert.deepEqual(await saved(page), before);
  } },
  { name: "'replay how i built it' typed in the words box opens the replay; a world with no changes says why there is none", async run({ page, assert }) {
    await page.evaluate(() => { location.hash = "#/scene-builder"; });
    await page.fill("#nl-input", "replay how i built it"); await page.press("#nl-input", "Enter");
    await page.waitForSelector("#lb-replay:not([hidden])");
    await page.click("#lb-rp-close");
    await page.reload();
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    await page.evaluate(() => { location.hash = "#/layout-builder"; });
    await page.waitForSelector('#lb-canvas[data-ready="true"]');
    await page.click("#lb-menu"); await page.click("#lb-m-replay");
    assert.equal(await page.locator("#lb-replay").isVisible(), false);
    await page.waitForFunction(() => /Nothing to replay yet/.test(document.getElementById("route-layout-builder").textContent));
  } },
];
await main(steps, { path: worldToFragment(world), initScript: fakeInit, screenshot: "deadcontrols.png", timeout: 30000 });
