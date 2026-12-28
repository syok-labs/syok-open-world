// The Fab tab (site/editor/fab-panel.js, docs/fab.md), headless Chrome, software GL, NO network. fab.com is a stand-in that only records who
// asked: the page itself must ask it nothing. It proves: the tab, its steps and its link (a new tab, the person's words); a .glb picked and
// dropped there, a .zip holding a .gltf with its .bin and picture, and a .glb over 50 MB that is shrunk; a reload keeps them; the world file,
// GLB and Godot carry the model and say the sentence; a friend gets no Fab file unless the box is ticked; a link leaves it out unless ticked;
// a browser without the file says so and takes it back from the same download. NOT proved: the real fab.com, its real files, the real room.
import fs from "node:fs"; import path from "node:path"; import { deflateSync, crc32 } from "node:zlib"; import { randomFillSync } from "node:crypto";
import { main, OUT, openMenu, reveal } from "./page.mjs";
import { fakeRoom, WORKER } from "./fakeroom.mjs";
import { texturedGlb, PNG } from "../helpers/textured-glb.mjs";
import { parseGlb, writeGlb, MAX_MODEL_BYTES } from "../../src/glbimport.mjs";
import { zipStore } from "../../src/zip.mjs";
import { readBundle } from "../../src/worldbundle.mjs";
import { FAB_SENTENCE } from "../../src/fab-refs.mjs";

fs.mkdirSync(OUT, { recursive: true });
const KEY = "syok-open-world:syok-open-world-project";
const room = fakeRoom();
const asked = [];            // every request to fab.com, and whether a page of ours made it itself
const kept = [];             // the stand-in storage
let guest, envelope = "", worldZip = null;
const CRATE_NAME = "Industrial Miscellaneous Military Crate Wood Old 03";
const CRATE = Buffer.from(texturedGlb({ width: 0.8, height: 0.8, depth: 0.8 }));
const file = (name, buffer) => ({ name, mimeType: "application/octet-stream", buffer });

// the box as a .gltf beside its .bin and its picture, in folders, as a downloaded zip holds them
function gltfZip() {
  const { json, bin } = parseGlb(new Uint8Array(texturedGlb({ width: 1.2, height: 0.5, depth: 0.7 })));
  json.buffers[0] = { uri: "data/stone.bin", byteLength: bin.length };
  json.images[0] = { uri: "textures/checks.png" };
  return Buffer.from(zipStore([
    { name: "Rock_Pile_mid/model.gltf", data: new TextEncoder().encode(JSON.stringify(json)) },
    { name: "Rock_Pile_mid/data/stone.bin", data: new Uint8Array(bin) },
    { name: "Rock_Pile_mid/textures/checks.png", data: PNG },
  ]));
}
// a picture of pure noise, so that its file is as big as its pixels: what makes a model too large
function noisePng(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  randomFillSync(raw);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body)); return Buffer.concat([len, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw, { level: 0 })), chunk("IEND", Buffer.alloc(0))]);
}
function bigGlb() {
  const { json, bin } = parseGlb(new Uint8Array(texturedGlb({ width: 0.5, height: 1.1, depth: 0.5 })));
  const picture = noisePng(4096), view = json.bufferViews[json.images[0].bufferView];
  const out = new Uint8Array(view.byteOffset + picture.length);
  out.set(bin.subarray(0, view.byteOffset)); out.set(picture, view.byteOffset);
  view.byteLength = picture.length; json.buffers[0].byteLength = out.length;
  return Buffer.from(writeGlb(json, out));
}

async function watchFab(context) {
  await context.route(/^https:\/\/([a-z0-9-]+\.)*(fab\.com|epicgames\.com|quixel\.com)\//, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>stand-in</title>" }));
  context.on("request", (r) => { if (/^https:\/\/([a-z0-9-]+\.)*(fab\.com|epicgames\.com|quixel\.com)\//.test(r.url())) asked.push({ url: r.url(), navigation: r.isNavigationRequest() }); });
}
async function storage(p) {
  const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS" };
  await p.route(WORKER + "/v1/store/**", (route) => {
    const req = route.request(), url = new URL(req.url()), m = req.method(), json = (body, status = 200) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (m === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (url.pathname === "/v1/store/usage") return json({ tier: "own", usedBytes: 0, quotaBytes: 10 * 1024 ** 3, maxFileBytes: 90 * 1024 ** 2 });
    if (url.pathname === "/v1/store/files" && m === "GET") return json({ files: [] });
    if (url.pathname === "/v1/store/files" && m === "PUT") { const id = "r" + String(kept.length + 1).padStart(32, "0"); kept.push({ id, bytes: req.postDataBuffer() }); return json({ file: { id, name: url.searchParams.get("name") } }, 201); }
    return json({ error: "not_found" }, 404);
  });
}

const textOf = (p, id) => p.evaluate((i) => document.getElementById(i)?.textContent ?? "", id);
const waitText = (p, id, re) => p.waitForFunction(([i, s]) => new RegExp(s).test(document.getElementById(i)?.textContent ?? ""), [id, re.source], { timeout: 90000 })
  .catch(async (e) => { throw new Error(`#${id} never said ${re}; it says "${await textOf(p, id)}" (${e.message.split("\n")[0]})`); });
const waitStates = (p, want) => p.waitForFunction((w) => JSON.stringify(JSON.parse(document.getElementById("glbimport-panel").dataset.models ?? "[]").map((m) => m.state)) === w, JSON.stringify(want), { timeout: 120000 });
const mounted = (p) => p.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
const skipStart = async (p) => { if (await p.locator("#door-skip").isVisible()) await p.click("#door-skip"); };
async function saved(p) {
  await reveal(p, "#save"); await p.click("#save");
  await p.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  return p.evaluate((k) => localStorage.getItem(k), KEY);
}
const itemsOf = (env) => JSON.parse(JSON.parse(env).world).layers.build.items.filter((i) => i.kind === "model");
async function shelf(p) {
  await reveal(p, "#assets-box > summary");
  if (!(await p.evaluate(() => document.getElementById("assets-box").open))) await p.click("#assets-box > summary");
}
async function fabTab(p) { await shelf(p); await p.click("#assets-tab-fab"); await p.waitForSelector("#fab-bar", { state: "visible" }); }
async function downloaded(p, selector) {
  await reveal(p, selector);
  const wait = p.waitForEvent("download", { timeout: 120000 });
  await p.click(selector);
  const d = await wait;
  return { name: d.suggestedFilename(), bytes: readFileSync(await d.path()) };
}
const readFileSync = (f) => fs.readFileSync(f);
const badTips = (p) => p.evaluate(() => [...document.querySelectorAll("#fab-bar button, #fab-bar a, #fab-bar input, #assets-tab-fab, #live-team, #share-team")].filter((n) => {
  const tip = (n.dataset.tip ?? "").trim(), count = tip.split(/\s+/).filter(Boolean).length;
  return count < 3 || count > 20 || !tip.endsWith(".") || tip.toLowerCase().replace(/\.$/, "") === (n.textContent ?? "").trim().toLowerCase();
}).map((n) => n.id));
const filePieces = () => room.traffic.filter((t) => /"k":"file/.test(t.data)).length;

await main([
  { name: "the Fab tab is there with its steps, and its link searches the free scans for the typed words in a new tab", async run({ page, assert }) {
    await mounted(page); await skipStart(page);
    await fabTab(page);
    assert.equal(await page.evaluate(() => document.getElementById("assets-grid").offsetParent), null, "no empty grid beside the steps");
    assert.equal((await page.textContent("#assets-box > summary")).trim(), "Free assets", "the heading does not call these Poly Haven's");
    assert.equal(await page.locator("#fab-steps li").count(), 4);
    assert.match(await textOf(page, "fab-steps"), /free Epic account.*Download.*Converted files.*\.glb marked "high"/);
    assert.equal(await page.getAttribute("#fab-search", "target"), "_blank");
    assert.equal(await page.getAttribute("#fab-search", "rel"), "noopener noreferrer");
    await page.fill("#fab-words", "old chair");
    assert.equal(await page.getAttribute("#fab-search", "href"), "https://www.fab.com/search?q=old%20chair&seller=Quixel%20Megascans&is_free=1&listing_types=3d-model");
    assert.deepEqual(asked, [], "typing asks Fab nothing");
    assert.deepEqual(await badTips(page), []);
    await page.screenshot({ path: path.join(OUT, "fab-tab.png") });
    const popup = page.context().waitForEvent("page");
    await page.click("#fab-search");
    const tab = await popup; await tab.waitForLoadState();
    assert.equal(new URL(tab.url()).searchParams.get("q"), "old chair");
    assert.equal(await tab.evaluate(() => window.opener), null);
    await tab.close();
    assert.equal(asked.length, 1, "one request, the person's own press");
    assert.equal(asked[0].navigation, true);
    asked.length = 0;
  } },
  { name: "a typed wish for something from Fab opens the tab with the words filled in", async run({ page }) {
    await page.click("#assets-tab-sky");
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("syok:assets-search", { detail: { kind: "fab", words: "rock" } })));
    await page.waitForFunction(() => document.getElementById("fab-words").value === "rock" && !document.getElementById("fab-bar").hidden && /q=rock&/.test(document.getElementById("fab-search").href));
  } },
  { name: "the downloaded .glb is picked: placed with its tidied name and marked as from Fab, one Undo step", async run({ page, assert }) {
    await fabTab(page);
    const chooser = page.waitForEvent("filechooser");
    await page.click("#fab-open");
    await (await chooser).setFiles(file("Industrial_Miscellaneous_Military_Crate_Wood_Old_03_high.glb", CRATE));
    await waitText(page, "assets-status", new RegExp(`Placed ${CRATE_NAME}: 12 triangles`));
    await waitStates(page, ["ready"]);
    const [m] = itemsOf(await saved(page));
    assert.equal(m.model.name, CRATE_NAME);
    assert.deepEqual(m.origin, { from: "fab", name: CRATE_NAME });
    await reveal(page, `#glbimport-select-${m.id}`); await page.click(`#glbimport-select-${m.id}`);
    assert.equal(await textOf(page, "glbimport-fab"), `From Fab. ${FAB_SENTENCE}`);
    await reveal(page, "#undo"); await page.click("#undo"); await waitStates(page, []);
    await reveal(page, "#redo"); await page.click("#redo"); await waitStates(page, ["ready"]);
  } },
  { name: "a .zip with a .gltf, its .bin and its picture, dropped on the tab, is opened in the page", async run({ page, assert }) {
    await fabTab(page);
    await page.evaluate((b64) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "Rock_Pile_mid.zip"));
      for (const type of ["dragover", "drop"]) document.getElementById("fab-bar").dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
    }, gltfZip().toString("base64"));
    await waitText(page, "assets-status", /Placed Rock Pile: 12 triangles/);
    await waitStates(page, ["ready", "ready"]);
    assert.deepEqual(itemsOf(await saved(page)).map((i) => i.origin?.from), ["fab", "fab"]);
  } },
  { name: "a .glb over 50 MB has its pictures made smaller, and the page says so", async run({ page, assert }) {
    const big = bigGlb();
    assert.ok(big.length > MAX_MODEL_BYTES, "the made file is over the size kept");
    const f = path.join(OUT, "Tall_Post_high.glb"); fs.writeFileSync(f, big);
    await fabTab(page);
    await page.setInputFiles("#fab-file", f);
    await waitText(page, "assets-status", /Placed Tall Post: 12 triangles.*pictures were made smaller \(at most \d+ pixels wide\)/);
    fs.rmSync(f);
    await waitStates(page, ["ready", "ready", "ready"]);
    const post = itemsOf(await saved(page)).find((i) => i.model.name === "Tall Post");
    assert.ok(post.model.size <= MAX_MODEL_BYTES, String(post.model.size));
    assert.deepEqual(post.origin, { from: "fab", name: "Tall Post" });
  } },
  { name: "a Fab download brought in as an own model is known by its name, and one Undo takes it away", async run({ page, assert }) {
    await reveal(page, "#glbimport-panel");
    await page.setInputFiles("#glbimport-file", file("old_garden_stone_wlkice0_high.glb", Buffer.from(texturedGlb({ width: 0.6, height: 0.4, depth: 0.6 }))));
    await waitText(page, "glbimport-status", /name is that of a Fab download/);
    const made = itemsOf(await saved(page)).at(-1);
    assert.deepEqual(made.origin, { from: "fab", name: "Old Garden Stone" });
    await reveal(page, "#undo"); await page.click("#undo");
    await waitStates(page, ["ready", "ready", "ready"]);
  } },
  { name: "a reload keeps all three", async run({ page, assert }) {
    envelope = await saved(page);
    await page.reload();
    await mounted(page);
    await reveal(page, "#load"); await page.click("#load");
    await waitStates(page, ["ready", "ready", "ready"]);
    assert.equal(itemsOf(await saved(page)).length, 3);
  } },
  { name: "the world file, GLB and Godot files on this computer carry the models and say the sentence", async run({ page, assert }) {
    await skipStart(page);
    const world = await downloaded(page, "#save-file");
    assert.equal((await readBundle(new Uint8Array(world.bytes))).models.length, 3);
    await waitText(page, "status", /not the 3D file itself/);
    worldZip = world.bytes;
    for (const button of ["#export", "#export-godot"]) {
      await page.evaluate(() => { document.getElementById("status").textContent = ""; });
      const glb = await downloaded(page, button);
      assert.ok(parseGlb(new Uint8Array(glb.bytes)).json.images.length >= 1, button);
      await waitText(page, "status", /not the 3D file itself/);
    }
  } },
  { name: "a link leaves the Fab models out unless the box is ticked", async run({ page, assert }) {
    await openMenu(page, "menu-share");
    await page.click("#share-make");
    await page.waitForSelector("#share-carry:not([hidden])");
    assert.equal(await page.isChecked("#share-team"), false);
    assert.deepEqual(await badTips(page), []);
    await page.click("#share-carry");
    await waitText(page, "share-status", /Link ready.*Left out, so they see a plain box/);
    assert.equal((await readBundle(new Uint8Array(kept.at(-1).bytes))).models.length, 0);
    await page.click("#share-make");
    await page.waitForSelector("#share-carry:not([hidden])");
    await page.check("#share-team");
    await page.click("#share-carry");
    // a send of this size asks first: the second press sends
    await waitText(page, "share-status", /Press the same button again|Link ready: .*you ticked/);
    if (/Press the same button again/.test(await textOf(page, "share-status"))) { assert.equal(await page.isChecked("#share-team"), true, "the tick is still there for the second press"); await page.click("#share-carry"); }
    await waitText(page, "share-status", /Fab models included, because you ticked/);
    assert.equal((await readBundle(new Uint8Array(kept.at(-1).bytes))).models.length, 3);
    await page.keyboard.press("Escape");
  } },
  { name: "a friend gets no Fab file until the owner ticks that they work on the project", async run({ page, url, assert }) {
    // the large one is taken out first: sending it piece by piece would only make this test slow
    const big = itemsOf(await saved(page)).find((i) => i.model.name === "Tall Post");
    await reveal(page, `#glbimport-select-${big.id}`); await page.click(`#glbimport-select-${big.id}`);
    await reveal(page, "#delete"); await page.click("#delete");
    await waitStates(page, ["ready", "ready"]);
    await openMenu(page, "menu-share");
    await page.waitForSelector("#live-team-box:not([hidden])");
    assert.equal(await page.isChecked("#live-team"), false);
    await page.click("#live-invite");
    await page.waitForFunction(() => document.querySelector("#live-panel").dataset.state === "owner" && document.querySelector("#live-link").value);
    const invite = await page.inputValue("#live-link");
    await page.keyboard.press("Escape");
    const context = await page.context().browser().newContext({ viewport: { width: 1366, height: 768 } });
    await watchFab(context);
    guest = await context.newPage();
    await guest.addInitScript(() => localStorage.setItem("syok-open-world:entered", "1"));
    await room.wire(guest);
    await guest.goto(url + invite.slice(invite.indexOf("#")));
    await guest.waitForSelector("#live-card");
    await guest.fill("#live-name", "Sam"); await guest.click("#live-join");
    await guest.waitForSelector("#live-chip:not([hidden])");
    await skipStart(guest);
    await waitStates(guest, ["missing", "missing"]);
    await page.waitForTimeout(1500);
    assert.equal(filePieces(), 0, "no list of files and no piece of one is sent");
    await waitStates(guest, ["missing", "missing"]);
    await openMenu(page, "menu-share");
    await page.check("#live-team");
    await page.keyboard.press("Escape");
    await waitStates(guest, ["ready", "ready"]);
    assert.ok(filePieces() > 0);
    await guest.context().close();
  } },
  { name: "a browser without the file says so, and takes it back from the same download without a second copy", async run({ page, url, assert }) {
    const context = await page.context().browser().newContext({ viewport: { width: 1280, height: 640 } });
    await watchFab(context);
    const problems = [], other = await context.newPage();
    other.on("pageerror", (e) => problems.push(e.message));
    other.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
    await context.addInitScript(([k, v]) => { localStorage.setItem("syok-open-world:entered", "1"); if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, envelope]);
    await other.goto(url, { waitUntil: "load" });
    await mounted(other);
    await reveal(other, "#load"); await other.click("#load");
    await waitStates(other, ["missing", "missing", "missing"]);
    const crate = itemsOf(envelope).find((i) => i.model.name === CRATE_NAME);
    await reveal(other, `#glbimport-select-${crate.id}`); await other.click(`#glbimport-select-${crate.id}`);
    assert.match(await textOf(other, "glbimport-missing"), /is a Fab model and its file is not in this browser.*open the downloaded file again/);
    await fabTab(other);
    await other.setInputFiles("#fab-file", file("Industrial_Miscellaneous_Military_Crate_Wood_Old_03_high.glb", CRATE));
    await waitText(other, "assets-status", /again|is back/);
    await waitStates(other, ["ready", "missing", "missing"]);
    assert.equal(itemsOf(await saved(other)).length, 3);
    assert.deepEqual(problems, []);
    await context.close();
  } },
  { name: "the page itself never asked Fab, Epic or Quixel for anything", async run({ assert }) {
    assert.ok(worldZip);
    assert.deepEqual(asked, []);
  } },
], { screenshot: "fab.png", beforeGoto: async (page) => { await watchFab(page.context()); await room.wire(page, { signedIn: true }); await storage(page); } });
