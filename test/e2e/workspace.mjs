// e2e for the workspace pages (Library, Activity, Settings, Developer) with a FAKE bridge and no network. Proves: each opens from the frame, shows its start
// state, every working control does its job, the Activity rows come from real jobs, controls with nothing behind them are disabled, no outside request is
// made, and nothing scrolls sideways at 390x844.
import { runPage, openAdvanced } from "./page.mjs";

const outside = [];
const fakeBridge = () => {
  const api = async (path) => { window.__paths = [...(window.__paths || []), path]; return { user: { email: "you@example.com" } }; };
  const fake = { signedIn: () => true, isPaid: () => true, api, apiRaw: api, signInUrl: () => "/app/", ready: async () => {}, account: () => ({ initial: "Y" }) };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const beforeGoto = async (page, srv) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
const go = async (page, hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForSelector(`#route-${hash.split("/")[1]}:not([hidden])`); };
const tiles = (page) => page.locator("#library-list li[data-id]").evaluateAll((n) => n.map((x) => x.dataset.id));
const rows = (page, sel = "#activity-rows") => page.locator(`${sel} tr`).evaluateAll((n) => n.map((r) => [...r.cells].map((c) => c.textContent)));
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const add = async (page, type, title) => { await page.selectOption("#library-type", type); await page.fill("#library-title", title); await page.click("#library-add"); await page.waitForFunction((t) => document.getElementById("library-list").textContent.includes(t), title); };

const steps = [
  { name: "Library opens from the sidebar with its heading and an honest empty state", async run({ page, assert }) {
    await page.click('#sidebar a[data-route="library"]');
    await page.waitForSelector("#route-library:not([hidden])");
    assert.equal(await text(page, "#route-library h1"), "Library");
    assert.equal(await page.evaluate(() => { const s = document.querySelector("#crumb-tool span"); return s.scrollWidth <= s.clientWidth; }), true, "the page name in the top bar is not cut");
    assert.equal(await page.getAttribute("#library-tab-outputs", "aria-pressed"), "true");
    await page.waitForFunction(() => /Nothing here yet/.test(document.getElementById("library-list").textContent));
    assert.equal(await page.isVisible("#library-title"), false, "the Add form is closed at first");
  } },
  { name: "Add, Outputs/Uploads, media filter, sort and age all work", async run({ page, assert }) {
    await page.click("#library-box summary");
    await add(page, "sound", "Bell"); await add(page, "take", "Alpha shot");
    assert.deepEqual(await tiles(page), ["take-1", "sound-1"]);
    assert.match(await text(page, '#library-list li[data-id="take-1"] .lib-age'), /just now/);
    assert.equal(await page.locator('#library-list li[data-id="take-1"] .lib-thumb > span, #library-list li[data-id="take-1"] .lib-thumb > svg').count(), 1, "a type icon");
    await page.selectOption("#library-sort", "title"); assert.deepEqual(await tiles(page), ["take-1", "sound-1"]);
    await page.selectOption("#library-sort", "oldest"); assert.deepEqual(await tiles(page), ["sound-1", "take-1"]);
    await page.click("#library-star-sound-1-3"); await page.waitForFunction(() => document.querySelector('li[data-id="sound-1"]').dataset.stars === "3");
    await page.selectOption("#library-sort", "stars"); assert.deepEqual(await tiles(page), ["sound-1", "take-1"]);
    await page.selectOption("#library-filter-type", "sound"); assert.deepEqual(await tiles(page), ["sound-1"]);
    await page.selectOption("#library-filter-type", "reference"); assert.equal(await page.getAttribute("#library-tab-uploads", "aria-pressed"), "true", "choosing references shows Uploads");
    assert.deepEqual(await tiles(page), []);
    await page.click("#library-tab-outputs"); assert.equal(await page.inputValue("#library-filter-type"), "");
    await add(page, "reference", "Harbour photo"); assert.deepEqual(await tiles(page), ["reference-1"]);
    await page.press("#library-title", "Escape"); assert.equal(await page.isVisible("#library-title"), false);
  } },
  { name: "Library re-reads its records on syok:library (another page wrote one), and keeps it on the next change", async run({ page, assert }) {
    await page.evaluate(() => {
      const key = "syok-open-world:syok-open-world-library", lib = JSON.parse(localStorage.getItem(key)), one = lib.items.find((i) => i.id === "reference-1");
      lib.items.push({ ...one, id: "reference-9", title: "Sent from elsewhere" });
      localStorage.setItem(key, JSON.stringify(lib));
      document.dispatchEvent(new CustomEvent("syok:library"));
    });
    await page.waitForFunction(() => document.getElementById("library-list").textContent.includes("Sent from elsewhere"));
    await page.click("#library-star-reference-1-2"); await page.waitForFunction(() => document.querySelector('li[data-id="reference-1"]').dataset.stars === "2");
    assert.ok((await page.evaluate(() => localStorage.getItem("syok-open-world:syok-open-world-library"))).includes("Sent from elsewhere"));
  } },
  { name: "Activity: table of real jobs (version saved, restored, a failed save), filters and the Usage link", async run({ page, assert }) {
    await page.evaluate(() => localStorage.removeItem("syok-open-world:activity:log"));
    await page.click('#sidebar a[data-route="activity"]');
    await page.waitForSelector("#route-activity:not([hidden])");
    assert.equal(await text(page, "#route-activity h1"), "Activity");
    await page.waitForFunction(() => /Nothing yet/.test(document.getElementById("activity-empty").textContent));
    await page.click("#versions-box summary");
    await page.click("#versions-save");                                  // no name: a failed save
    await page.fill("#versions-name", "First"); await page.click("#versions-save");
    await page.waitForFunction(() => document.querySelectorAll("#activity-rows tr").length === 2);
    await page.click("#versions-restore-v-1");
    await page.waitForFunction(() => document.querySelectorAll("#activity-rows tr").length === 3);
    const r = await rows(page);
    assert.deepEqual(r.map((x) => [x[0], x[1]]), [["Version restored", "Succeeded"], ["Version saved", "Succeeded"], ["Version saved", "Failed"]]);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:activity:log")));
    assert.deepEqual(r.map((x) => x[2]), stored.map((x) => x.id), "Operation is the row id");
    assert.match(r[0][3], /^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}$/);
    await page.selectOption("#activity-state", "Failed"); assert.equal((await rows(page)).length, 1);
    await page.selectOption("#activity-state", ""); await page.selectOption("#activity-task", "Version restored"); assert.equal((await rows(page)).length, 1);
    await page.selectOption("#activity-task", ""); await page.selectOption("#activity-days", "7"); assert.equal((await rows(page)).length, 3);
    await page.click('#route-activity .ws-sub a');
    await page.waitForSelector("#pane-usage:not([hidden])");
  } },
  { name: "Usage lists film sends and picture or mesh jobs with the estimate shown; other jobs are left out", async run({ page, assert }) {
    assert.equal(await page.isVisible("#usage-empty"), true);
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("syok:log-row", { detail: { task: "Film: send to engine", status: "Started", detail: "US$0.40 for 5 s", route: "scene-builder" } })));
    await page.waitForFunction(() => document.querySelectorAll("#usage-rows tr").length === 1);
    assert.deepEqual((await rows(page, "#usage-rows"))[0].slice(0, 3), ["Film: send to engine", "Started", "US$0.40 for 5 s"]);
  } },
  { name: "Settings: every section is reachable from its own list; Profile shows the signed-in account", async run({ page, assert }) {
    await go(page, "#/settings");
    assert.equal(await page.isVisible("#pane-profile"), true);
    await page.waitForFunction(() => document.getElementById("profile-name").textContent === "you@example.com");
    for (const id of ["security", "general", "worlds", "billing", "keys", "advanced", "usage", "profile"]) {
      await page.click(`#route-settings .ws-nav a[data-section="${id}"]`);
      await page.waitForSelector(`#pane-${id}:not([hidden])`);
      assert.equal(await page.locator("#route-settings [data-settings-section]:visible").count(), 1);
      assert.equal(await page.getAttribute(`#route-settings a[data-section="${id}"]`, "aria-current"), "");
    }
    assert.equal(await page.locator("#pane-members, #route-settings .ws-nav a[data-section=\"members\"]").count(), 0);   // updated: the section with the switched-off Invite button is gone
    assert.equal(await page.locator("#adv-box").count(), 1);
    assert.equal(await page.locator("#route-settings select, #route-settings button").filter({ hasText: /theme|dark/i }).count(), 0, "no theme row");
  } },
  { name: "Reduce motion is the same setting as the account menu's switch and survives a reload", async run({ page, assert }) {
    await page.click("#motion-on");
    assert.equal(await page.getAttribute("html", "data-reduce-motion"), "true");
    assert.equal(await page.getAttribute("#motion-on", "aria-pressed"), "true");
    assert.equal(await page.getAttribute("#acct-motion", "aria-pressed"), "true");
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector('#motion-on[aria-pressed="true"]');
    await page.click("#motion-off");
    assert.equal(await page.getAttribute("html", "data-reduce-motion"), null);
  } },
  { name: "General: the chosen template is the one the page starts from after a reload", async run({ page, assert }) {
    await go(page, "#/settings/general");
    await page.selectOption("#settings-template", "farm");
    assert.match(await text(page, "#settings-template-status"), /Saved/);
    await page.reload({ waitUntil: "load" });
    assert.equal(await page.inputValue("#template"), "farm");
    await page.selectOption("#settings-template", "seaside_town");
  } },
  { name: "Worlds lists the saved world and the saved version; Open goes to Scene Builder with that world", async run({ page, assert }) {
    await go(page, "#/scene-builder");
    await page.click("#save");
    await go(page, "#/settings/worlds");
    await page.waitForFunction(() => document.querySelectorAll("#settings-worlds [data-world]").length === 2);
    assert.match(await text(page, "#settings-worlds"), /Saved in this browser with Save[\s\S]*First/);
    await page.click("#world-open-v-1");
    await page.waitForSelector("#route-scene-builder:not([hidden])");
  } },
  { name: "Developer: quickstart prompt copies, the switch shows the human steps, Docs and API keys are honest, links are only the repository", async run({ page, assert }) {
    await go(page, "#/developer");
    assert.equal(await text(page, "#developer-quickstart h1"), "Quickstart");
    const prompt = await text(page, "#dev-prompt");
    assert.match(prompt, /docs\/agent-api\.md/);
    await page.click("#dev-copy");
    await page.waitForFunction(() => document.getElementById("dev-copy-status").textContent === "Copied.");
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), prompt);
    await page.click("#dev-for-humans");
    assert.equal(await page.isVisible("#dev-humans"), true); assert.equal(await page.isVisible("#dev-agents"), false);
    await page.click("#dev-for-agents");
    await go(page, "#/developer/docs");
    assert.equal(await page.locator("#dev-docs li").count(), 25); // updated: docs/community.md joined the list (24 before); docs/file-sizes.md joined the list (23 before); docs/fab.md joined the list (22 before); docs/photo-picture.md before that
    await go(page, "#/developer/api-keys");
    assert.match(await text(page, "#developer-api-keys"), /no API keys/);
    const out = await page.locator("#route-developer a").evaluateAll((a) => a.map((x) => x.getAttribute("href")).filter((h) => !h.startsWith("#")));
    assert.ok(out.length > 0 && out.every((h) => h === "https://github.com/syok-labs/syok-open-world"));
  } },
  { name: "Playground is off with a reason until agent control is on; then it answers and a change shows under Operations", async run({ page, assert }) {
    await go(page, "#/developer/playground");
    assert.equal(await page.isDisabled("#dev-send"), true);
    assert.match(await text(page, "#dev-why"), /outside-agent control is off/);
    await go(page, "#/developer/operations");
    await page.waitForSelector("#dev-ops-empty:visible");
    await go(page, "#/settings/advanced");
    await openAdvanced(page);
    await page.fill("#agent-origin", "https://agent.example.com"); await page.click("#agent-add");
    await page.check("#agent-enabled"); await page.check("#agent-consent"); await page.click("#agent-apply");
    await go(page, "#/developer/playground");
    await page.click("#dev-send");
    assert.equal(JSON.parse(await text(page, "#dev-reply")).ok, true);
    await page.fill("#dev-request", "nonsense"); await page.click("#dev-send");
    assert.match(await text(page, "#dev-reply"), /not valid JSON/);
    await page.fill("#dev-request", '{"method":"apply","params":{"ops":[{"op":"add_item","layer":"build","id":"pg-box","kind":"box","position":[1,0,1]}]}}'); await page.click("#dev-send");
    assert.equal(JSON.parse(await text(page, "#dev-reply")).ok, true);
    await go(page, "#/developer/operations");
    await page.waitForFunction(() => document.querySelectorAll("#dev-ops tr").length === 1);
    assert.deepEqual((await rows(page, "#dev-ops"))[0].slice(0, 2), ["Agent: apply", "Succeeded"]);
  } },
  { name: "390x844: no sideways scroll on any page", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const h of ["#/library", "#/activity", "#/settings", "#/settings/security", "#/settings/general", "#/settings/worlds", "#/settings/billing", "#/settings/keys", "#/settings/advanced", "#/settings/usage",
      "#/developer/quickstart", "#/developer/docs", "#/developer/api-keys", "#/developer/operations", "#/developer/playground"]) {
      await go(page, h);
      assert.ok((await sideways(page)) <= 0, `${h} scrolls sideways`);
      const inner = await page.locator(`#route-${h.split("/")[1]}`).evaluate((n) => n.scrollWidth - n.clientWidth);
      assert.ok(inner <= 1, `${h} page card scrolls sideways by ${inner}`);
    }
  } },
  { name: "no outside host was asked; the only account call was /v1/me", async run({ page, assert }) {
    assert.deepEqual(outside, []);
    assert.ok((await page.evaluate(() => window.__paths || [])).every((p) => p === "/v1/me" || p.startsWith("/v1/me?")));
  } },
];

const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "workspace.png", timeout: 30000 });
process.exit(r.ok ? 0 : 1);
