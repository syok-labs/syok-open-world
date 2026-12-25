// The "later list" fixes, in headless Chrome: light sliders on every page; no scrollbar on the sidebar or tool rail in a low window; a Sound
// draft does not overwrite a line edited in a person's card.
import { main } from "./page.mjs";

const RANGE_PAGES = { "scene-builder": "#camrig-shake", lighting: "#route-lighting input[type=range]", "mesh-maker": "#mm-box-x0", "splat-viewer": "#sv-crop-x0", "layout-builder": "#lb-bp-gridOpacity" };
const ds = (page, sel, key) => page.getAttribute(sel, `data-${key}`);
const world = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")));
const saved = async (page) => { await page.click("#save"); await page.waitForTimeout(150); return (await world(page)); };
const layersOf = (envelope) => JSON.parse(envelope.world).layers;

const steps = [
  { name: "every slider on every page has the light shared look, not the browser's own track", async run({ page, url, assert }) {
    for (const [route, one] of Object.entries(RANGE_PAGES)) {
      await page.evaluate((r) => { location.hash = `#/${r}`; }, route);
      await page.waitForSelector(one, { state: "attached" });
      const bad = await page.evaluate((r) => [...document.querySelectorAll(`#route-${r} input[type=range]`)].filter((n) => getComputedStyle(n).appearance !== "none").map((n) => n.id || n.outerHTML), route);
      assert.deepEqual(bad, [], route);
    }
    const all = await page.evaluate(() => [...document.querySelectorAll("input[type=range]")].map((n) => ({ id: n.id, appearance: getComputedStyle(n).appearance })));
    assert.ok(all.length >= 15, `${all.length} sliders`);
    assert.deepEqual(all.filter((n) => n.appearance !== "none"), []);
    await page.evaluate(() => { location.hash = "#/scene-builder"; });
  } },
  { name: "at 857x546, 800x500, 1024x600 and 1280x640 neither the sidebar nor the tool rail scrolls, and every sidebar entry is on screen", async run({ page, assert }) {
    for (const [width, height] of [[857, 546], [800, 500], [1024, 600], [1280, 640]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(250);
      const m = await page.evaluate(() => {
        const box = (s) => { const n = document.querySelector(s); return { over: n.scrollHeight - n.clientHeight, wide: n.scrollWidth - n.clientWidth }; };
        const side = document.querySelector("#sidebar").getBoundingClientRect(), rail = document.querySelector("#rail").getBoundingClientRect();
        const inside = (list, r) => [...document.querySelectorAll(list)].filter((n) => n.getClientRects().length).filter((n) => { const b = n.getBoundingClientRect(); return b.bottom > r.bottom + 0.5 || b.top < r.top - 0.5; }).map((n) => n.textContent);
        return { side: box("#sidebar"), rail: box("#rail"), sideOut: inside("#sidebar .nav-it, #sidebar .side-account", side), railOut: inside("#rail .rail-btn", rail), entries: [...document.querySelectorAll("#sidebar .nav-it")].filter((n) => n.getClientRects().length).length };
      });
      assert.ok(m.side.over <= 0 && m.side.wide <= 0, `${width}x${height} sidebar ${JSON.stringify(m.side)}`);
      assert.ok(m.rail.over <= 0 && m.rail.wide <= 0, `${width}x${height} rail ${JSON.stringify(m.rail)}`);
      assert.deepEqual([m.sideOut, m.railOut], [[], []], `${width}x${height}`);
      assert.equal(m.entries, 11, "My worlds, eight tools and two workspace pages");
      assert.equal(await page.isVisible("#key-status"), false, "the key card folds into the account row");
      await page.click("#side-account");
      assert.equal(await page.isVisible("#acct-key"), true);
      await page.keyboard.press("Escape");
      await page.screenshot({ path: `out/later-${width}x${height}.png` });
    }
    await page.setViewportSize({ width: 1536, height: 864 });
    await page.waitForTimeout(250);
    assert.equal(await page.isVisible("#key-status"), true, "a tall window keeps the card");
    await page.setViewportSize({ width: 1280, height: 640 });
  } },
  { name: "a line edited in a person's card survives saving an older Sound draft", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("sound-panel").dataset.shots === "3");
    await page.click("#shoot-add-person");
    await page.waitForFunction(() => !document.getElementById("sound-add-dialogue").disabled);
    await page.click("#sound-add-dialogue");
    await page.fill("#sound-snd-1-text", "Old words");
    await page.click("#sound-save");
    await page.fill("#sound-snd-1-t", "0.7");                       // an unsaved change in the Sound panel
    assert.equal(await ds(page, "#sound-panel", "dirty"), "true");
    await page.fill("#act-line-snd-1", "New words from the card");   // the person's card changes the same line's words
    await page.locator("#act-line-snd-1").press("Tab");
    await page.waitForFunction(() => document.querySelector("#sound-snd-1-text")?.value === "New words from the card");
    assert.equal(await page.inputValue("#sound-snd-1-t"), "0.7", "the unsaved change is still there");
    assert.match(await page.locator("#sound-status").innerText(), /changed somewhere else/);
    await page.click("#sound-save");
    const line = layersOf(await saved(page)).events.items.find((i) => i.kind === "sound_dialogue");
    assert.deepEqual([line.text, line.t], ["New words from the card", 0.7]);
  } },
];

await main(steps, { screenshot: "later.png", revealQueries: false });
