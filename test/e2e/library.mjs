// e2e for the Library tab (headless Chrome, no network): add records, star them, filter, delete, survive a page reload,
// and list records the world itself keeps in its events layer.
import { main } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { makeEnvelope } from "../../src/storage.mjs";

const text = (page, sel) => page.locator(sel).innerText();
const ids = (page) => page.locator("#library-list li[data-id]").evaluateAll((n) => n.map((x) => x.dataset.id));
const steps = [
  { name: "add a take and a reference, star one, filter by stars", async run({ page, assert }) {
    await page.waitForSelector("#library-add", { state: "attached" });
    await page.click("#library-box summary");
    await page.waitForFunction(() => !/Loading/.test(document.getElementById("library-list").innerText));
    assert.match(await text(page, "#library-list"), /Nothing here yet/);
    await page.click("#library-add");
    assert.match(await text(page, "#library-status"), /title must be 1 to 120/);
    await page.fill("#library-title", "Harbour dawn take 1"); await page.fill("#library-note", "soft light");
    await page.click("#library-add");
    assert.match(await text(page, "#library-status"), /Added take-1/);
    await page.selectOption("#library-type", "reference"); await page.fill("#library-title", "Lighthouse photo");
    await page.click("#library-add");
    /* updated: the Library page has an Outputs / Uploads switch. Adding a reference shows Uploads; Outputs holds the take. */
    await page.waitForFunction(() => /Lighthouse photo/.test(document.getElementById("library-list").textContent));
    assert.deepEqual(await ids(page), ["reference-1"]);
    await page.click("#library-tab-outputs");
    assert.deepEqual(await ids(page), ["take-1"]);
    await page.click("#library-star-take-1-4");
    assert.equal(await page.getAttribute('#library-list li[data-id="take-1"]', "data-stars"), "4");
    await page.selectOption("#library-filter-stars", "3");
    assert.deepEqual(await ids(page), ["take-1"]);
    await page.selectOption("#library-filter-stars", "0");
    await page.click("#library-star-take-1-4"); // pressing the same star again clears it
    assert.equal(await page.getAttribute('#library-list li[data-id="take-1"]', "data-stars"), "0");
    await page.click("#library-star-take-1-2");
  } },
  { name: "records survive a reload; delete removes one", async run({ page, assert }) {
    await page.reload();
    await page.click("#library-box summary");
    await page.waitForFunction(() => !/Loading/.test(document.getElementById("library-list").innerText));
    assert.deepEqual(await ids(page), ["take-1"]);   /* updated: Outputs and Uploads are separate, both are checked */
    assert.equal(await page.getAttribute('#library-list li[data-id="take-1"]', "data-stars"), "2");
    await page.click("#library-tab-uploads");
    assert.deepEqual(await ids(page), ["reference-1"]);
    await page.fill("#library-search", "lighthouse");
    assert.deepEqual(await ids(page), ["reference-1"]);
    await page.fill("#library-search", "");
    await page.click("#library-delete-reference-1");
    assert.deepEqual(await ids(page), []);
    await page.click("#library-tab-outputs");
    assert.deepEqual(await ids(page), ["take-1"]);
  } },
  { name: "records kept in the world's events layer are listed, read only", async run({ page, assert }) {
    const w = createWorld("Lib");
    w.layers.events.items.push({ id: "lib~clip-1", kind: "library_whitebox", label: "hand_made", position: [0, 0, 0], title: "Harbour whitebox", stars: 4 });
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), ["syok-open-world:syok-open-world-project", makeEnvelope(w)]);
    await page.click("#load");
    await page.waitForFunction(() => /Loaded your saved project/.test(document.getElementById("status").textContent));
    assert.deepEqual(await ids(page), ["take-1", "lib~clip-1"]);
    assert.equal(await page.getAttribute('#library-list li[data-id="lib~clip-1"]', "data-from"), "world");
    assert.equal(await page.locator('[id="library-star-lib~clip-1-3"]').isDisabled(), true);
    assert.match(await text(page, '#library-list li[data-id="lib~clip-1"]'), /Whitebox clip: Harbour whitebox \(kept in this world\)/);
  } },
  { name: "save a version, change the world, restore asks first, Undo brings the changed world back", async run({ page, assert }) {
    const load = async (w) => {
      await page.evaluate(([k, v]) => localStorage.setItem(k, v), ["syok-open-world:syok-open-world-project", makeEnvelope(w)]);
      await page.click("#load");
      await page.waitForFunction(() => /Loaded your saved project/.test(document.getElementById("status").textContent));
    };
    const cast = (page) => page.getAttribute("#shoot-panel", "data-cast");
    await load(createWorld("Versioned"));
    await page.fill("#library-version-name", "Before the cast");
    await page.click("#library-save-version");
    assert.match(await text(page, "#library-status"), /Saved a version of your world as version-1/);
    const changed = createWorld("Changed");
    changed.layers.cast.items.push({ id: "person-1", kind: "person", label: "hand_made", name: "Ana", position: [0, 0, 0], heading: 0, scale: 1 });
    await load(changed);
    assert.equal(await cast(page), "1");
    await page.click("#library-restore-version-1");
    assert.equal(await page.isHidden("#library-restore-confirm"), false);
    assert.match(await text(page, "#library-restore-text"), /Replace the world you have open with "Before the cast"/);
    await page.click("#library-restore-no");
    assert.equal(await page.isHidden("#library-restore-confirm"), true);
    assert.match(await text(page, "#library-status"), /Nothing was changed/);
    assert.equal(await cast(page), "1");
    await page.click("#library-restore-version-1");
    await page.click("#library-restore-yes");
    assert.match(await text(page, "#library-status"), /Restored version-1/);
    assert.equal(await cast(page), "0");
    assert.equal(await page.isDisabled("#undo"), false);
    await page.click("#undo");
    assert.equal(await cast(page), "1");
  } },
];
await main(steps, { screenshot: "library.png", timeout: 60000 });
