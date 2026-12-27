// e2e for keep and share (headless Chrome, software GL, NO network). The person's own Worker and storage are a stand-in that keeps files in
// this test's memory and answers the same /v1/store routes as the Storage screen; the live room is fakeroom.mjs. It proves the page's side:
// the world file that carries a model and a scan and opens complete in an empty browser; a copy in own storage; a link that carries
// everything and asks before it downloads; a friend receiving the files; text chat. NOT the real Worker, R2 or room.
import fs from "node:fs"; import path from "node:path";
import { main, OUT, openMenu, reveal } from "./page.mjs";
import { fakeRoom, WORKER } from "./fakeroom.mjs";
import { texturedGlb } from "../helpers/textured-glb.mjs";
import { ply } from "../helpers/synthetic-splat.mjs";
import { readBundle, buildBundle } from "../../src/worldbundle.mjs";

const SHOTS = process.env.SHOTS_DIR || OUT;
const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name) });
const room = fakeRoom();
const CRATE = { name: "crate.glb", mimeType: "application/octet-stream", buffer: Buffer.from(texturedGlb()) };
const SCAN = { name: "yard.ply", mimeType: "application/octet-stream", buffer: Buffer.from(ply(2000, 8)) };
const kept = [];            // the stand-in storage: { id, name, folder, size, createdAt, bytes }
const asked = [];           // every storage or file request, as "METHOD path"
let counter = 0, outside = [], worldZip, link, guest, problems = [];
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS" };
const json = (route, body, status = 200) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
async function storage(p) {
  await p.route(WORKER + "/v1/store/**", (route) => {
    const req = route.request(), url = new URL(req.url()), m = req.method();
    if (m === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    asked.push(`${m} ${url.pathname}`);
    if (url.pathname === "/v1/store/usage") return json(route, { tier: "own", usedBytes: kept.reduce((n, f) => n + f.size, 0), quotaBytes: 10 * 1024 ** 3, maxFileBytes: 90 * 1024 ** 2 });
    if (url.pathname === "/v1/store/files" && m === "GET") return json(route, { files: kept.map(({ bytes, ...f }) => ({ ...f, kind: "file", url: `${WORKER}/m/${f.id}.zip` })) });
    if (url.pathname === "/v1/store/files" && m === "PUT") {
      const bytes = req.postDataBuffer(), id = "r" + String(++counter).padStart(32, "0");
      const file = { id, name: url.searchParams.get("name"), folder: url.searchParams.get("folder"), size: bytes.length, createdAt: Date.now() + counter, bytes };
      kept.push(file);
      return json(route, { file: { id, name: file.name } }, 201);
    }
    const at = kept.findIndex((f) => url.pathname.endsWith("/" + f.id));
    if (m === "DELETE" && at >= 0) { kept.splice(at, 1); return json(route, { ok: true }); }
    return json(route, { error: "not_found" }, 404);
  });
  await p.route(WORKER + "/m/**", (route) => {
    const url = new URL(route.request().url()), f = kept.find((x) => url.pathname === `/m/${x.id}.zip`);
    asked.push(`${route.request().method()} ${url.pathname} ${route.request().headers().authorization ? "WITH-SIGN-IN" : "plain"}`);
    return f ? route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/zip" }, body: f.bytes }) : json(route, { error: "not_found" }, 404);
  });
}
const watch = (p, who) => { p.on("console", (m) => { if (m.type() === "error") problems.push(`${who}: ${m.text()}`); }); p.on("pageerror", (e) => problems.push(`${who}: ${e.message}`)); };
const fresh = async (page, who, { signedIn = false } = {}) => {
  const context = await page.context().browser().newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  const p = await context.newPage(); watch(p, who);
  await p.addInitScript(() => { try { localStorage.setItem("syok-open-world:entered", "1"); } catch (e) { /* no storage */ } });
  await room.wire(p, { signedIn }); await storage(p);
  return p;
};
const skipStart = async (p) => { if (await p.locator("#door-skip").isVisible()) await p.click("#door-skip"); };
// the model is drawn from a kept file and the scan is drawn
const complete = (p) => p.waitForFunction(() => {
  const models = JSON.parse(document.getElementById("glbimport-panel").dataset.models ?? "[]");
  return models.length === 1 && models[0].state === "ready" && document.getElementById("captured-panel").dataset.drawn === "true";
}, null, { timeout: 90000 });
const press = (p, id) => p.evaluate((i) => document.getElementById(i).click(), id);
const downloaded = async (p, how) => { const [d] = await Promise.all([p.waitForEvent("download"), how()]); return { name: d.suggestedFilename(), bytes: new Uint8Array(fs.readFileSync(await d.path())) }; };

await main([
  { name: "a world with an imported model and a scan downloads as one file that holds both", async run({ page, assert }) {
    watch(page, "owner");
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
    await reveal(page, "#glbimport-add"); await skipStart(page);
    await page.setInputFiles("#glbimport-file", CRATE);
    await page.waitForFunction(() => /Placed crate\.glb/.test(document.getElementById("glbimport-status").textContent), null, { timeout: 60000 });
    await page.setInputFiles("#captured-file", SCAN);
    await complete(page);
    const got = await downloaded(page, () => press(page, "save-file"));
    assert.match(got.name, /\.world\.zip$/);
    const back = await readBundle(got.bytes);
    assert.deepEqual(back.missing, []);
    assert.deepEqual([back.models.length, back.models[0].name, back.scan.name, back.scan.bytes.length], [1, "crate.glb", "yard.ply", SCAN.buffer.length]);
    worldZip = { name: got.name, mimeType: "application/zip", buffer: Buffer.from(got.bytes) };
    assert.equal(kept.length, 0, "downloading sends nothing to storage");
  } },
  { name: "the same file opens complete in an empty browser", async run({ page, url, assert }) {
    const p = await fresh(page, "empty");
    await p.goto(url);
    await p.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
    await skipStart(p);
    await p.setInputFiles("#open-file-input", worldZip);
    await complete(p);
    await p.waitForFunction(() => /It came with 1 imported model and the captured scan/.test(document.getElementById("status").textContent));
    await shot(p, "keepshare-opened-1366.png");
    await p.setInputFiles("#open-file-input", { name: "bad.world.zip", mimeType: "application/zip", buffer: worldZip.buffer.subarray(0, 400) });
    await p.waitForFunction(() => /Nothing was changed/.test(document.getElementById("status").textContent));
    await p.context().close();
  } },
  { name: "Save a copy to my storage keeps the whole world there; the tick makes Save world do it too; delete asks twice", async run({ page, assert }) {
    await openMenu(page, "menu-share");
    assert.equal(asked.length, 0, "opening the menu asks the storage nothing");
    await page.click("#cloud-save");
    await page.waitForFunction(() => /Kept in your storage/.test(document.getElementById("cloud-status").textContent), null, { timeout: 30000 });
    assert.equal(kept.length, 1);
    assert.equal(kept[0].folder, "Open World/worlds");
    assert.equal((await readBundle(new Uint8Array(kept[0].bytes))).models.length, 1);
    assert.match(await page.locator("#cloud-room").textContent(), /Room left in your storage: .* of 10\.0 GB/);
    await page.check("#cloud-auto");
    await page.keyboard.press("Escape");
    await press(page, "save");
    await page.waitForFunction(() => /A copy is in your Syok storage too/.test(document.getElementById("status").textContent), null, { timeout: 30000 });
    assert.equal(kept.length, 2);
    await openMenu(page, "menu-share");
    await page.click("#cloud-list-show");
    await page.waitForFunction(() => document.querySelectorAll("#cloud-list li[data-id]").length === 2);
    await page.locator("#storage-panel").scrollIntoViewIfNeeded();
    await shot(page, "keepshare-storage-1366.png");
    const open = page.locator("#cloud-list .cloud-open").first(), before = asked.length;
    await open.click();
    assert.match(await open.textContent(), /Press again to replace the world on screen/);
    assert.equal(asked.length, before, "one press replaces nothing");
    const del = page.locator("#cloud-list .cloud-delete").first();
    await del.click();
    assert.equal(kept.length, 2, "one press deletes nothing");
    await del.click();
    await page.waitForFunction(() => document.querySelectorAll("#cloud-list li[data-id]").length === 1);
    assert.equal(kept.length, 1);
    await page.uncheck("#cloud-auto");
    await page.keyboard.press("Escape");
  } },
  { name: "Share offers a link that carries everything; the person who opens it is asked before anything downloads", async run({ page, url, assert }) {
    await openMenu(page, "menu-share");
    assert.ok(await page.evaluate(() => document.getElementById("share-carry").hidden), "not offered before it is needed");
    await page.click("#share-make");
    await page.waitForSelector("#share-carry:not([hidden])");
    assert.match(await page.locator("#share-status").textContent(), /It does not carry 1 imported model and the captured scan/);
    await page.click("#share-carry");
    await page.waitForFunction(() => /#from=/.test(document.getElementById("share-link").value), null, { timeout: 30000 });
    link = await page.inputValue("#share-link");
    assert.match(link, /#from=fake\.owner\/r\d{32}$/);
    assert.ok(await page.evaluate(() => document.getElementById("share-notice").hidden), "no leftover warning that the files are left out");
    await shot(page, "keepshare-link-1366.png");
    await page.keyboard.press("Escape");
    const p = await fresh(page, "opener");
    await p.goto(url + link.slice(link.indexOf("#")));
    await p.waitForSelector("#from-card");
    const before = asked.filter((a) => / \/m\//.test(a)).length;
    assert.equal(before, 0, "nothing is downloaded before the press");
    await shot(p, "keepshare-card-1366.png");
    await p.click("#from-open");
    await complete(p);
    assert.match(await p.locator("#world-name").textContent(), /\(remix\)/);
    assert.deepEqual(asked.filter((a) => / \/m\//.test(a)).map((a) => a.split(" ")[2]), ["plain"], "one download, with no sign-in on it");
    await p.context().close();
  } },
  { name: "a saved version downloads as a world file with its model and scan", async run({ page, assert }) {
    await reveal(page, "#versions-box > summary");
    await page.click("#versions-box > summary");
    await page.fill("#versions-name", "With the yard");
    await page.click("#versions-save");
    await page.waitForSelector("button[data-act=file]");
    const got = await downloaded(page, () => page.click("button[data-act=file]"));
    const back = await readBundle(got.bytes);
    assert.deepEqual([back.models.length, !!back.scan, back.missing.length], [1, true, 0]);
  } },
  { name: "a world that names another scan with the same file name never carries this one", async run({ page, url, assert }) {
    const p = await fresh(page, "mixup");
    await p.goto(url);
    await p.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
    await skipStart(p);
    await p.setInputFiles("#open-file-input", worldZip);
    await complete(p);
    // somebody else's world: the same file name, a different scan (another point count) whose file this browser never had
    const other = structuredClone((await readBundle(new Uint8Array(worldZip.buffer))).world);
    other.name = "Other";
    other.layers.ground.items.find((i) => i.fileName === "yard.ply").count = 3000;
    await p.setInputFiles("#open-file-input", { name: "other.world.zip", mimeType: "application/zip", buffer: Buffer.from(await buildBundle(other, {})) });
    await p.waitForFunction(() => /Other/.test(document.getElementById("world-name").textContent));
    await p.waitForTimeout(1500);
    const out = await readBundle((await downloaded(p, () => press(p, "save-file"))).bytes);
    assert.equal(out.scan, null, "the first world's scan was packed into the other world");
    assert.ok(out.missing.includes("yard.ply"));
    await p.context().close();
  } },
  { name: "a friend receives the model and the scan, and both can talk", async run({ page, url, assert }) {
    await page.evaluate(() => { location.hash = "#/scene-builder"; });
    await openMenu(page, "menu-share");
    await page.click("#live-invite");
    await page.waitForFunction(() => document.querySelector("#live-panel").dataset.state === "owner" && document.querySelector("#live-link").value);
    const invite = await page.inputValue("#live-link");
    await page.keyboard.press("Escape");
    guest = await fresh(page, "guest");
    await guest.goto(url + invite.slice(invite.indexOf("#")));
    await guest.waitForSelector("#live-card");
    await guest.click("#live-join");
    await guest.waitForSelector("#live-chip:not([hidden])");
    await skipStart(guest);
    await guest.waitForFunction(() => document.documentElement.dataset.liveFiles === "2", null, { timeout: 90000 });
    await complete(guest);
    await page.click("#live-chat-open");
    await page.fill("#live-chat-input", "welcome in");
    await page.click("#live-chat-send");
    await guest.waitForFunction(() => /Chat \(1 new\)/.test(document.getElementById("live-chat-open").textContent));
    await guest.click("#live-chat-open");
    await guest.fill("#live-chat-input", "<b>hi</b>");
    await guest.press("#live-chat-input", "Enter");
    await page.waitForFunction(() => /<b>hi<\/b>/.test(document.getElementById("live-chat-list").textContent));
    assert.equal(await page.locator("#live-chat-list li b").count(), 2, "what a friend types stays text: only the two names are bold");
    assert.match(await guest.locator("#live-chat-list").textContent(), /Owner: welcome inYou: <b>hi<\/b>/);
    await shot(guest, "keepshare-guest-1366.png");
    await guest.setViewportSize({ width: 390, height: 780 });
    await shot(guest, "keepshare-chat-390.png");
    // on a phone nothing lies over the chat's own controls, or over the line that holds Leave
    for (const id of ["live-chat-send", "live-chat-close", "live-chat-open"]) {
      assert.equal(await guest.evaluate((i) => { const n = document.getElementById(i), r = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }, id), true, `${id} can be pressed at 390 px`);
    }
    assert.deepEqual(problems, []);
    await guest.context().close();
  } }
], {
  screenshot: "keepshare-page.png",
  beforeGoto: async (page, srv) => {
    await page.route("**/*", (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
    await room.wire(page, { signedIn: true });
    await storage(page);
  }
});
