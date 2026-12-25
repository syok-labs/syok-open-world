// e2e for the Templates page (route "templates") in headless Chrome with no network. Characters, animals and film layouts are served from small
// stand-in modules written here, so every type of landing is proved whatever the content modules hold; the last step loads the real ones.
import { main } from "./page.mjs";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const shots = process.env.SHOTS_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "out");
const outside = [];
const STAND_INS = {
  people: `export const ENTRIES = Object.freeze([{ id: 't_baker', name: 'Test baker', type: 'character', category: 'Characters', tags: ['baker'], about: 'A baker and a helper.',
    cast: () => [{ id: 'a', kind: 'person', label: 'hand_made', position: [0, 0, 0], heading: 0, scale: 1, name: 'Baker', look: { build: 'heavy', top: '#d62828', bottomColour: '#d62828' } },
      { id: 'b', kind: 'person', label: 'hand_made', position: [1.5, 0, 0], heading: 90, scale: 1 }] }]);`,
  animals: `export const ENTRIES = Object.freeze([{ id: 't_critter', name: 'Test critter', type: 'animal', category: 'Animals', tags: ['critter'], about: 'A stand-in animal.',
    cast: () => [{ id: 'dog', kind: 'animal_dog', label: 'hand_made', position: [0, 0, 0], heading: 0, scale: 1, name: 'Critter' }] }]);`,
  films: `import { createFilm, addItem } from '../timeline.mjs';
    export const ENTRIES = Object.freeze([{ id: 't_cut', name: 'Test film layout', type: 'film', category: 'Film layouts', tags: ['intro'], about: 'A title and an empty slot.',
    film: () => addItem(createFilm(), 'titles', { kind: 'title', text: 'Your opening words' }, 0).film }]);`,
};
const standIn = (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: STAND_INS[/(\w+)\.mjs$/.exec(route.request().url())[1]] });
const pattern = /\/editor\/src\/templates\/(people|animals|films)\.mjs$/;
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
  await page.route(pattern, standIn);
};
// every write to the browser store is noted, so a hand-over that the other page takes away at once can still be read
const initScript = () => {
  const set = Storage.prototype.setItem;
  window.__writes = [];
  Storage.prototype.setItem = function (k, v) { if (window.__blockVersions && k.endsWith("world-versions")) throw new DOMException("full", "QuotaExceededError"); window.__writes.push([k, String(v)]); return set.call(this, k, v); };
};

const P = "syok-open-world:";
const stored = (page, key) => page.evaluate((k) => localStorage.getItem(k), P + key);
const goRoute = async (page, route) => { await page.evaluate((r) => { location.hash = "#/" + r; }, route); await page.waitForSelector(`#route-${route}:not([hidden])`); };
const onRoute = (page, route) => page.waitForFunction((r) => document.documentElement.dataset.route === r, route);
const readWorld = async (page) => {
  await goRoute(page, "scene-builder");
  await page.evaluate((k) => localStorage.removeItem(k), P + "syok-open-world-project");
  await page.click("#save");
  await page.waitForFunction((k) => !!localStorage.getItem(k), P + "syok-open-world-project");
  return JSON.parse(JSON.parse(await stored(page, "syok-open-world-project")).world);
};
const visibleCards = (page) => page.locator("#tp-grid .tp-card:not([hidden])").evaluateAll((n) => n.map((x) => x.dataset.id));
const use = async (page, id, route) => {
  await goRoute(page, "templates");
  await page.locator(`.tp-card[data-id="${id}"] .tp-use`).click();
  await page.waitForSelector("#tp-dialog");
  if (route) await page.locator(`#tp-dialog .tp-tool[data-route="${route}"]`).click();
};
const tools = (page) => page.locator("#tp-dialog .tp-tool").evaluateAll((n) => n.map((b) => [b.dataset.route, !!b.querySelector("em")]));
const inDialog = (page) => page.evaluate(() => !!document.activeElement?.closest("#tp-dialog"));
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const untipped = (page) => page.locator("#route-templates :is(button,a[href],input,select,summary)").evaluateAll((n) => n.filter((x) => {
  const t = x.dataset.tip || ""; return !/\.$/.test(t) || t.split(/\s+/).length < 3 || t.split(/\s+/).length > 20 || x.hasAttribute("title");
}).map((x) => x.outerHTML.slice(0, 120)));
const allPictured = async (page) => {
  await page.waitForFunction(() => [...document.querySelectorAll("#tp-grid .tp-card")].every((c) => c.querySelector("canvas[data-drawn], img")));
  return page.locator("#tp-grid .tp-card").evaluateAll((cards) => cards.filter((c) => {
    const n = c.querySelector("canvas, img");
    if (n.tagName === "IMG") return false;   // a picture that fails would be a failed request, which fails the run
    const d = n.getContext("2d").getImageData(0, 0, n.width, n.height).data;
    let painted = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) painted++;
    return painted < 40 || !c.dataset.tip;
  }).map((c) => c.dataset.id));
};

const steps = [
  { name: "Templates opens from the sidebar, between Library and Activity, and every card has a picture and a tip", async run({ page, assert }) {
    await page.setViewportSize({ width: 1536, height: 864 });
    assert.deepEqual(await page.locator('#side-studio nav[aria-label="Workspace"] a').allInnerTexts(), ["Library", "Templates", "Activity", "Connectors"]);
    await page.click('#sidebar a[data-route="templates"]');
    await onRoute(page, "templates");
    assert.equal(await page.innerText("#route-templates h1"), "Templates");
    assert.equal(await page.innerText("#crumb-tool"), "Templates");
    const ids = await visibleCards(page);
    for (const id of ["seaside_town", "farm", "t_baker", "t_critter", "t_cut"]) assert.ok(ids.includes(id), id);
    assert.deepEqual(await allPictured(page), []);
    assert.deepEqual(await untipped(page), []);
    await page.screenshot({ path: path.join(shots, "templates-catalogue-1536.png") });
  } },
  { name: "search, the type switch and the category chips filter the cards and keep true counts", async run({ page, assert }) {
    const all = (await visibleCards(page)).length;
    const every = () => page.locator('#tp-chips button[data-category=""] b').innerText().then(Number);
    assert.equal(await every(), all);
    await page.fill("#tp-search", "LIGHTHOUSES");
    assert.ok((await visibleCards(page)).includes("seaside_town"));
    assert.ok((await visibleCards(page)).length < all);
    await page.fill("#tp-search", "zzzz");
    assert.deepEqual(await visibleCards(page), []);
    assert.equal(await page.isVisible("#tp-empty"), true);
    await page.fill("#tp-search", "");
    for (const [type, id] of [["character", "t_baker"], ["animal", "t_critter"], ["film", "t_cut"]]) {
      await page.click(`.tp-seg button[data-type="${type}"]`);
      assert.deepEqual(await visibleCards(page), [id]);
      assert.equal(await page.getAttribute(`.tp-seg button[data-type="${type}"]`, "aria-pressed"), "true");
      assert.equal(await every(), 1);
    }
    await page.click('.tp-seg button[data-type="place"]');
    assert.ok(!(await visibleCards(page)).includes("t_baker"));
    await page.click('#tp-chips button[data-category="Farm"]');
    const farm = await visibleCards(page);
    assert.equal(farm.length, Number(await page.locator('#tp-chips button[data-category="Farm"] b').innerText()));
    assert.ok(farm.includes("farm"));
    assert.equal(await page.evaluate(() => document.activeElement.dataset.category), "Farm", "the chip keeps the focus");
    await page.click('.tp-seg button[data-type=""]');
    assert.equal((await visibleCards(page)).length, all);
  } },
  { name: "Use opens a dialog with the right tools for each type; Escape, Cancel and Tab behave and nothing changes", async run({ page, assert }) {
    const before = await readWorld(page);
    await goRoute(page, "templates");
    await page.evaluate(() => { window.__writes.length = 0; });
    for (const [id, expected, shot] of [["farm", ["scene-builder", "layout-builder", "view-maker"], "place"], ["t_baker", ["scene-builder", "view-maker", "layout-builder"], "character"],
      ["t_critter", ["scene-builder", "view-maker", "layout-builder"], null], ["t_cut", ["film-editor"], "film"]]) {
      await use(page, id);
      const got = await tools(page);
      assert.deepEqual(got.map((t) => t[0]), expected, id);
      assert.deepEqual(got.map((t) => t[1]), expected.map((_, i) => i === 0), `${id}: only the first is recommended`);
      assert.equal(await page.getAttribute("#tp-dialog", "role"), "dialog");
      assert.equal(await page.getAttribute("#tp-dialog", "aria-modal"), "true");
      assert.equal(await page.isVisible("#tp-film-only"), id === "t_cut");
      assert.deepEqual(await untipped(page), []);
      assert.equal(await inDialog(page), true);
      for (let i = 0; i < 7; i++) { await page.keyboard.press("Tab"); assert.equal(await inDialog(page), true, `${id}: Tab stays inside`); }
      for (let i = 0; i < 6; i++) { await page.keyboard.press("Shift+Tab"); assert.equal(await inDialog(page), true, `${id}: Shift+Tab stays inside`); }
      if (shot) await page.screenshot({ path: path.join(shots, `templates-chooser-${shot}.png`) });
      await page.keyboard.press("Escape");
      assert.equal(await page.locator("#tp-dialog").count(), 0);
      assert.equal(await page.evaluate(() => document.activeElement?.closest(".tp-card")?.dataset.id), id, "focus is back on the Use button");
    }
    await use(page, "farm"); await page.click("#tp-cancel");
    assert.equal(await page.locator("#tp-dialog").count(), 0);
    assert.equal(await page.evaluate(() => document.querySelectorAll("[inert]").length), 0, "nothing is left shut out");
    assert.deepEqual(await page.evaluate(() => window.__writes.map((w) => w[0]).filter((k) => /view-maker|film-editor|project/.test(k))), []);
    assert.deepEqual(await readWorld(page), before);
  } },
  { name: "the untouched starting world is replaced without a question and without a version; Undo brings it back", async run({ page, assert }) {
    const before = await readWorld(page);
    await use(page, "farm", "scene-builder");
    await onRoute(page, "scene-builder");
    assert.equal(await page.locator("#tp-dialog").count(), 0, "nothing to lose, so nothing is asked");
    assert.match(await page.innerText("#status"), /Opened .Farm. in Scene Builder/);
    assert.equal((await readWorld(page)).name, "Farm");
    assert.equal(await stored(page, "world-versions"), null);
    await page.click("#undo");
    assert.deepEqual(await readWorld(page), before);
  } },
  { name: "a changed world is saved as a version before it is replaced, and Activity restores it after a reload", async run({ page, assert }) {
    await use(page, "t_baker", "scene-builder");   // the change
    await onRoute(page, "scene-builder");
    const mine = await readWorld(page);
    await use(page, "farm", "scene-builder");
    await page.waitForSelector("#tp-question");
    const question = await page.innerText("#tp-question");
    for (const words of [/Before template: Farm/, /Activity/, /Versions of this world/, /Undo while this page stays open/]) assert.match(question, words);
    assert.deepEqual(await untipped(page), []);
    await page.click("#tp-cancel");
    assert.deepEqual(await readWorld(page), mine, "Keep my world changes nothing");
    assert.equal(await stored(page, "world-versions"), null, "and saves no version");
    await use(page, "farm", "scene-builder");
    await page.click("#tp-confirm");
    await onRoute(page, "scene-builder");
    assert.match(await page.innerText("#status"), /saved in Activity as .Before template: Farm./);
    assert.equal((await readWorld(page)).name, "Farm");
    await page.reload({ waitUntil: "load" });
    await goRoute(page, "activity");
    await page.click("#versions-box summary");
    assert.match(await page.innerText("#versions-list li[data-id]"), /Before template: Farm/);
    assert.equal(await page.locator("#versions-list li[data-id]").count(), 1);
    await page.click('#versions-list button[data-act="restore"]');
    await page.waitForFunction(() => /Restored v-1/.test(document.getElementById("versions-status").textContent));
    assert.deepEqual(await readWorld(page), mine);
  } },
  { name: "when the version cannot be saved, nothing is replaced until the person says a second time that the world may be lost", async run({ page, assert }) {
    const mine = await readWorld(page);   // the restored world: not the one this page started with
    const versions = await stored(page, "world-versions");
    await page.evaluate(() => { window.__blockVersions = true; });
    await use(page, "village", "layout-builder");
    await page.click("#tp-confirm");
    await page.waitForFunction(() => document.getElementById("tp-dialog-title")?.textContent === "Your world could not be saved");
    const warning = await page.innerText("#tp-question");
    assert.match(warning, /would not keep the versions/);
    assert.match(warning, /Nothing has been changed/);
    assert.match(warning, /lost when you close or reload this page/);
    assert.deepEqual(await untipped(page), []);
    await page.click("#tp-cancel");
    assert.deepEqual(await readWorld(page), mine, "a failed save replaces nothing");
    await use(page, "village", "layout-builder");
    await page.click("#tp-confirm");
    await page.waitForFunction(() => document.getElementById("tp-dialog-title")?.textContent === "Your world could not be saved");
    await page.click("#tp-confirm");
    await onRoute(page, "layout-builder");
    await page.waitForFunction(() => /Opened .Village. in Layout Builder.*until you close or reload/.test(document.getElementById("lb-status")?.textContent ?? ""));
    assert.equal((await readWorld(page)).name, "Village");
    assert.equal(await stored(page, "world-versions"), versions);
    await page.click("#undo");
    assert.deepEqual(await readWorld(page), mine);
    await page.evaluate(() => { window.__blockVersions = false; });
    const log = JSON.parse(await stored(page, "activity:log"));
    assert.ok(log.some((r) => r.task === "Template opened" && r.status === "Succeeded" && r.detail === "Village in Layout Builder"));
    assert.ok(log.some((r) => r.task === "Version saved" && r.status === "Failed"));
  } },
  { name: "a character or animal is added as one undo step and never replaces the world", async run({ page, assert }) {
    const before = await readWorld(page);
    await use(page, "t_baker", "scene-builder");
    await onRoute(page, "scene-builder");
    assert.equal(await page.locator("#tp-question").count(), 0);
    assert.match(await page.innerText("#status"), /Added .Test baker./);
    let now = await readWorld(page);
    assert.equal(now.name, before.name);
    assert.deepEqual(now.layers.build, before.layers.build);
    const added = now.layers.cast.items.slice(before.layers.cast.items.length);
    assert.deepEqual(added.map((i) => [i.kind, i.name ?? "", i.look?.build ?? ""]), [["person", "Baker", "heavy"], ["person", "", ""]]);
    await page.click("#undo");
    assert.deepEqual(await readWorld(page), before);
    await use(page, "t_critter", "layout-builder");
    await onRoute(page, "layout-builder");
    now = await readWorld(page);
    assert.equal(now.layers.cast.items.length, before.layers.cast.items.length + 1);
    assert.deepEqual([now.layers.cast.items.at(-1).kind, now.layers.cast.items.at(-1).name], ["animal_dog", "Critter"]);
    await page.click("#undo");
    assert.deepEqual(await readWorld(page), before);
  } },
  { name: "View Maker opens the template and really draws it, a place and a character, and the open world stays", async run({ page, assert }) {
    const before = await readWorld(page);
    const seen = [];
    for (const [id, name, cast] of [["farm", "Farm", 0], ["t_baker", "Test baker", 2]]) {
      await page.evaluate(() => { window.__writes.length = 0; });
      await use(page, id, "view-maker");
      await onRoute(page, "view-maker");
      const value = JSON.parse(await page.evaluate((k) => window.__writes.findLast((w) => w[0] === k)[1], P + "view-maker:prefill"));
      assert.equal(value.v, 1); assert.equal(value.name, name);
      const world = JSON.parse(value.world);
      assert.equal(world.name, name); assert.equal(world.layers.cast.items.length, cast);
      await page.waitForFunction((n) => document.getElementById("vm-canvas").dataset.screen === "world" && document.getElementById("vm-name").textContent === n
        && document.getElementById("vm-canvas").dataset.state === "ready" && !!document.getElementById("vm-view").dataset.eye, name, { timeout: 60000 });
      assert.equal(await stored(page, "view-maker:prefill"), null, "View Maker took it");
      await page.click("#vm-add");
      const [file] = await Promise.all([page.waitForEvent("download", { timeout: 90000 }), page.click("#vm-png-1")]);
      const png = fs.readFileSync(await file.path());
      fs.writeFileSync(path.join(shots, `templates-viewmaker-${id}.png`), png);
      // the saved picture itself, read back: how many different colours it has, and how much of it is the red the stand-in baker wears
      seen.push(await page.evaluate(async (data) => {
        const img = new Image(); img.src = "data:image/png;base64," + data; await img.decode();
        const c = document.createElement("canvas"); c.width = 480; c.height = 270; const g = c.getContext("2d"); g.drawImage(img, 0, 0, 480, 270);
        const d = g.getImageData(0, 0, 480, 270).data, set = new Set(); let red = 0;
        for (let i = 0; i < d.length; i += 4) { set.add((d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | (d[i + 2] >> 3)); if (d[i] > 80 && d[i] > 2 * d[i + 1] && d[i] > 2 * d[i + 2]) red++; }
        return { colours: set.size, red };
      }, png.toString("base64")));
      await page.click("#vm-close");
    }
    const [farm, baker] = seen;
    assert.ok(farm.colours > 40, `the farm is drawn: ${JSON.stringify(farm)}`);
    assert.ok(baker.red > 600, `the baker's red clothes are in the picture: ${JSON.stringify(baker)}`);
    console.log(`     View Maker pictures: ${JSON.stringify(seen)}`);
    assert.deepEqual(await readWorld(page), before);
  } },
  { name: "a film layout opens as the film; a film with work in it is asked about, kept and can be brought back", async run({ page, assert }) {
    const texts = async () => JSON.parse(await stored(page, "film-editor:film")).items.map((i) => i.text);
    await use(page, "t_cut", "film-editor");
    await onRoute(page, "film-editor");
    assert.equal(await page.locator("#tp-question").count(), 0, "an empty film is not asked about");
    await page.waitForSelector('#route-film-editor[data-ready="true"]');
    await page.waitForFunction(() => /Test film layout/.test(document.getElementById("fe-status").textContent));
    assert.deepEqual(await texts(), ["Your opening words"]);
    assert.equal(await page.isVisible("#fe-earlier"), false);
    await page.click("#fe-title");   // the person's own work: now two titles
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).items.length === 2, P + "film-editor:film");
    const mine = await stored(page, "film-editor:film");
    await use(page, "t_cut", "film-editor");
    await page.waitForSelector("#tp-question");
    assert.match(await page.innerText("#tp-question"), /Bring back my earlier film/);
    await page.click("#tp-cancel");
    assert.equal(await stored(page, "film-editor:film"), mine, "Keep my film changes nothing");
    await use(page, "t_cut", "film-editor");
    await page.click("#tp-confirm");
    await onRoute(page, "film-editor");
    await page.waitForSelector("#fe-earlier", { state: "visible" });
    assert.deepEqual(await texts(), ["Your opening words"]);
    assert.equal(await stored(page, "film-editor:before-template"), mine);
    assert.ok(await page.getAttribute("#fe-earlier", "data-tip"));
    await page.click("#fe-earlier");
    await page.waitForFunction(([k, v]) => localStorage.getItem(k) === v, [P + "film-editor:film", mine]);
  } },
  { name: "at 390x844 nothing scrolls sideways, on the page or in the dialog, and nothing left the site", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await goRoute(page, "templates");
    assert.ok(await sideways(page) <= 0);
    assert.ok(await page.evaluate(() => { const r = document.getElementById("route-templates"); return r.scrollWidth <= r.clientWidth; }));
    await page.evaluate(() => { document.getElementById("route-templates").scrollTop = 0; });
    await page.screenshot({ path: path.join(shots, "templates-catalogue-390.png") });
    await use(page, "farm");
    assert.ok(await sideways(page) <= 0);
    const box = await page.locator("#tp-dialog").boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
    await page.screenshot({ path: path.join(shots, "templates-chooser-390.png") });
    await page.keyboard.press("Escape");
    assert.deepEqual(outside, []);
  } },
  { name: "with the real content modules every card has a picture and a tip, the counts are true, and a character and a group can be used twice", async run({ page, assert }) {
    await page.unroute(pattern);
    await page.setViewportSize({ width: 1280, height: 640 });
    await page.reload({ waitUntil: "load" });
    await goRoute(page, "templates");
    assert.deepEqual(await allPictured(page), []);
    await page.locator('.tp-card[data-id="farm"]').scrollIntoViewIfNeeded();   // the made pictures load when they come into view
    await page.waitForFunction(() => { const i = document.querySelector('.tp-card[data-id="farm"] img'); return !!i && i.complete && i.naturalWidth === 480; });
    await page.screenshot({ path: path.join(shots, "templates-catalogue-pictures.png") });
    assert.deepEqual(await untipped(page), []);
    const counts = {};
    for (const type of ["place", "character", "animal", "film"]) {
      await page.click(`.tp-seg button[data-type="${type}"]`);
      const chips = await page.locator("#tp-chips button").evaluateAll((n) => n.map((b) => [b.dataset.category || "all", Number(b.querySelector("b").textContent)]));
      assert.equal((await visibleCards(page)).length, chips[0][1], type);
      assert.equal(chips.slice(1).reduce((sum, c) => sum + c[1], 0), chips[0][1], `${type}: the categories add up`);
      counts[type] = Object.fromEntries(chips);
      if (type !== "place") await page.screenshot({ path: path.join(shots, `templates-real-${type}.png`) });
    }
    console.log(`     real cards: ${JSON.stringify(counts)}`);
    assert.ok(counts.character.all >= 20 && counts.animal.all >= 23 && counts.film.all >= 12, JSON.stringify(counts));
    await page.click('.tp-seg button[data-type=""]');
    const before = await readWorld(page);
    for (const id of ["person_chef", "person_chef", "animal_flock_of_sheep", "animal_flock_of_sheep"]) {
      await use(page, id, "scene-builder");
      await onRoute(page, "scene-builder");
      assert.match(await page.innerText("#status"), /Added /);
    }
    const added = (await readWorld(page)).layers.cast.items.slice(before.layers.cast.items.length);
    assert.equal(added.length, 14);
    assert.equal(new Set(added.map((i) => i.id)).size, 14, "every one has its own id");
    const sheep = ["Sheep 1", "Sheep 2", "Sheep 3", "Sheep 4", "Sheep 5", "Sheep 6"];
    assert.deepEqual(added.map((i) => i.name), ["Chef", "Chef", ...sheep, ...sheep]);
    assert.deepEqual(added.slice(0, 2).map((i) => i.look?.head), ["round_cap", "round_cap"]);
    await page.click("#undo");
    assert.equal((await readWorld(page)).layers.cast.items.length, before.layers.cast.items.length + 8, "one Use is one undo step");
    assert.deepEqual(outside, []);
  } },
];

await main(steps, { screenshot: "templates.png", beforeGoto, initScript, revealQueries: false });
