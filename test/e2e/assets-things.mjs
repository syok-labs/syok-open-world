// Free things from Poly Haven (site/editor/assets-things.js), headless Chrome, software GL. No network: all three Poly Haven hosts are a
// stand-in that answers with tiny files made here. It proves: a sentence places the thing once, Undo takes it away, save and load keeps it,
// a second browser profile without the file downloads it again by its origin, an unreachable service leaves a box and one plain line,
// the shelf's action places the same way, and other sentences still go to the words box.
import { createHash } from "node:crypto";
import { main, reveal } from "./page.mjs";
import { texturedGlb, PNG } from "../helpers/textured-glb.mjs";
import { parseGlb } from "../../src/glbimport.mjs";

const KEY = "syok-open-world:syok-open-world-project";
const md5 = (b) => createHash("md5").update(b).digest("hex");
// the textured box of the other tests, as Poly Haven serves a model: a description plus its parts in separate files
const { json: gltf, bin } = parseGlb(texturedGlb({ width: 1.8, height: 0.8 }));
gltf.buffers[0].uri = "table.bin";
gltf.images = [{ uri: "textures/table.png", mimeType: "image/png" }];
const FILES = { "/file/table.gltf": Buffer.from(JSON.stringify(gltf)), "/file/table.bin": Buffer.from(bin), "/file/table.png": Buffer.from(PNG) };
const file = (p) => ({ url: `https://dl.polyhaven.org${p}`, size: FILES[p].length, md5: md5(FILES[p]) });
const LIST = {
  painted_bench: { name: "Painted Bench", type: 2, category: "Furniture/Seating", tags: ["bench", "metal"], polycount: 12 },
  wooden_picnic_table: { name: "Wooden Picnic Table", type: 2, category: "Furniture/Tables", tags: ["wood", "outdoor"], polycount: 12 },
};
const INCLUDE = { gltf: { "1k": { gltf: { ...file("/file/table.gltf"), include: { "table.bin": file("/file/table.bin"), "textures/table.png": file("/file/table.png") } } } } };

const asked = [];
const community = [];   // updated: "add a wooden …" asks the Syok Community first (docs/community.md); a stand-in with no match answers, then Poly Haven as before
let down = false;
async function standIn(context) {
  await context.route(/^https:\/\/syok-ai-router\.hosehmanagement\.workers\.dev\/v1\/community3d\//, (route) => {
    community.push(new URL(route.request().url()).searchParams.get("q"));
    return route.fulfill({ status: 200, body: JSON.stringify({ ok: true, open: true, items: [] }), contentType: "application/json", headers: { "access-control-allow-origin": "*" } });
  });
  const send = (route, body, contentType) => route.fulfill({ status: 200, body, contentType, headers: { "access-control-allow-origin": "*" } });
  await context.route(/^https:\/\/(api\.polyhaven\.com|dl\.polyhaven\.org|cdn\.polyhaven\.com)\//, (route) => {
    const u = new URL(route.request().url());
    asked.push(u.pathname);
    if (down) return route.abort("connectionfailed");
    if (u.pathname === "/assets") return send(route, JSON.stringify(LIST), "application/json");
    if (u.pathname === "/search") return send(route, JSON.stringify({ results: Object.keys(LIST).map((slug) => ({ slug, score: 1 })) }), "application/json");
    if (u.pathname === "/files/wooden_picnic_table") return send(route, JSON.stringify(INCLUDE), "application/json");
    if (FILES[u.pathname]) return send(route, FILES[u.pathname], "application/octet-stream");
    return send(route, "{}", "application/json");
  });
}

const statusOf = (page, id) => page.evaluate((i) => document.getElementById(i).textContent, id);
const waitText = (page, id, re) => page.waitForFunction(([i, s]) => new RegExp(s).test(document.getElementById(i).textContent), [id, re.source], { timeout: 90000 });
const states = (page) => page.evaluate(() => JSON.parse(document.getElementById("glbimport-panel").dataset.models ?? "[]").map((m) => m.state));
const waitStates = (page, want) => page.waitForFunction((w) => JSON.stringify(JSON.parse(document.getElementById("glbimport-panel").dataset.models ?? "[]").map((m) => m.state)) === w, JSON.stringify(want), { timeout: 90000 });
async function saved(page) {
  await reveal(page, "#save"); await page.click("#save");
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  return page.evaluate((k) => localStorage.getItem(k), KEY);
}
const itemsOf = (envelope) => JSON.parse(JSON.parse(envelope).world).layers.build.items.filter((i) => i.kind === "model");
const models = async (page) => itemsOf(await saved(page));
async function load(page) {
  await reveal(page, "#load"); await page.click("#load");
  await page.waitForFunction(() => /Loaded your saved project/.test(document.getElementById("status").textContent));
}
// In a browser without the file the download line takes the status over at once, so the models themselves are waited for.
const open = async (page) => { await reveal(page, "#load"); await page.click("#load"); };
async function say(page, text) {
  await reveal(page, "#nl-input"); await page.fill("#nl-input", text); await page.click("#nl-build");
}
// A new browser profile (nothing kept) that already has the saved world. It records its own problems.
async function profile(page, url, envelope, problems, settings) {
  const context = await page.context().browser().newContext({ viewport: { width: 1280, height: 640 } });
  await standIn(context);
  await context.addInitScript(([k, v]) => { localStorage.setItem("syok-open-world:entered", "1"); if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, envelope]);
  if (settings) await context.addInitScript((v) => localStorage.setItem("syok_open_world_advanced", v), JSON.stringify(settings));
  const other = await context.newPage();
  other.on("pageerror", (e) => problems.push(e.message));
  other.on("console", (m) => { if (m.type() === "error" && !/ERR_CONNECTION_FAILED/.test(m.text())) problems.push(m.text()); });
  await other.goto(url, { waitUntil: "load" });
  await other.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
  return { context, other };
}

let envelope = "", placed = null;
const steps = [
  { name: "opening the page asks Poly Haven for nothing", async run({ page, assert }) {
    await page.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
    assert.deepEqual(asked, []);
  } },
  { name: "“add a wooden picnic table” places the real one once, on the ground, with where it came from", async run({ page, assert }) {
    await say(page, "add a wooden picnic table");
    await waitText(page, "nl-status", /Added Wooden Picnic Table from Poly Haven/);
    await waitStates(page, ["ready"]);
    const items = await models(page);
    assert.equal(items.length, 1);
    [placed] = items;
    assert.deepEqual(placed.origin, { from: "polyhaven", id: "wooden_picnic_table", size: "1k" });
    assert.deepEqual(community, ["wooden picnic table"]);   // updated: asked once, before Poly Haven
    assert.equal(placed.model.name, "Wooden Picnic Table");
    assert.deepEqual(placed.model.bounds, [1.8, 0.8, 1]);
    assert.equal(placed.scale, undefined, "real size");
    assert.equal(placed.position[1], 0);
    assert.equal(asked.filter((p) => p.startsWith("/file/")).length, 3);
    await page.screenshot({ path: new URL("./out/assets-thing.png", import.meta.url).pathname });
  } },
  { name: "one Undo takes it away and Redo brings it back", async run({ page, assert }) {
    await reveal(page, "#undo"); await page.click("#undo");
    await waitStates(page, []);
    assert.equal((await models(page)).length, 0);
    await reveal(page, "#redo"); await page.click("#redo");
    await waitStates(page, ["ready"]);
    envelope = await saved(page);
    assert.equal(itemsOf(envelope).length, 1);
  } },
  { name: "save and load in the same browser keeps it and downloads nothing", async run({ page, assert }) {
    const before = asked.length;
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
    await load(page);
    await waitStates(page, ["ready"]);
    assert.deepEqual((await models(page))[0], placed);
    assert.equal(asked.length, before);
  } },
  { name: "a browser without the file downloads it again by itself and says so", async run({ page, url, assert }) {
    const problems = [], before = asked.length;
    const { context, other } = await profile(page, url, envelope, problems);
    await other.evaluate(() => { window.__said = []; new MutationObserver(() => window.__said.push(document.getElementById("glbimport-status").textContent)).observe(document.getElementById("glbimport-status"), { childList: true }); });
    await open(other);
    await waitStates(other, ["ready"]);
    const said = await other.evaluate(() => window.__said);
    assert.ok(said.some((s) => /Downloading Wooden Picnic Table again from Poly Haven/.test(s)), said.join(" | "));
    assert.equal(asked.slice(before).filter((p) => p.startsWith("/file/")).length, 3);
    assert.deepEqual(itemsOf(await saved(other))[0], placed, "the world is not changed by it");
    assert.deepEqual(problems, []);
    await context.close();
  } },
  { name: "with Poly Haven unreachable the world opens with a box and one plain line, and Try again works", async run({ page, url, assert }) {
    const problems = [];
    down = true;
    try {
    const { context, other } = await profile(page, url, envelope, problems);
    await open(other);
    await waitStates(other, ["missing"]);
    assert.match(await statusOf(other, "glbimport-status"), /Wooden Picnic Table could not be downloaded, so a plain box stands in its place/);
    await other.evaluate(() => { const b = document.querySelector("#glbimport-list button"); b.click(); });
    await reveal(other, "#glbimport-retry");
    assert.equal(await other.locator("#glbimport-again").count(), 0, "no file is asked for");
    down = false;
    await other.click("#glbimport-retry");
    await waitStates(other, ["ready"]);
    assert.deepEqual(problems, []);
    await context.close();
    } finally { down = false; }
  } },
  { name: "with the connection switched off the world opens with a box and one plain line, and nothing is asked of Poly Haven", async run({ page, url, assert }) {
    const problems = [], before = asked.length;
    const { context, other } = await profile(page, url, envelope, problems, { connectionsOff: true, endpoints: [] });
    await open(other);
    await waitStates(other, ["missing"]);
    assert.match(await statusOf(other, "glbimport-status"), /so a plain box stands in its place\. Free assets are turned off .* press Apply to use them\./);
    assert.equal(asked.length, before);
    assert.deepEqual(problems, []);
    await context.close();
  } },
  { name: "the shelf's action places a thing the same way", async run({ page, assert }) {
    const r = await page.evaluate(async () => {
      const { assetAction } = await import(new URL("editor/assets-actions.js", document.baseURI).href);
      return assetAction("thing")({ id: "wooden_picnic_table", name: "Wooden Picnic Table", kind: "thing" }, { say: () => {} });
    });
    assert.equal(r.ok, true, r.message);
    await waitStates(page, ["ready", "ready"]);
    assert.equal((await models(page)).length, 2);
  } },
  { name: "other sentences go on as before; a real thing that does not exist is said plainly", async run({ page, assert }) {
    await say(page, "add a real canoe");
    await waitText(page, "nl-status", /Poly Haven has no free canoe/);
    await say(page, "add a wooden canoe");   // no "real": the words box has it (signed out here, so it says so)
    await page.waitForFunction(() => { const n = document.getElementById("nl-status"); return n.dataset.state !== "working" && !/Poly Haven/.test(n.textContent); }, null, { timeout: 90000 });
    assert.equal((await models(page)).length, 2);
  } },
];

await main(steps, { beforeGoto: (page) => standIn(page.context()), screenshot: "assets-things.png" });
