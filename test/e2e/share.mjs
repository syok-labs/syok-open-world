// e2e for Share and remix links (headless Chrome, no network). A small local proxy sits in front of the page server and writes down
// every request the browser sends (address, headers, body), so the test can prove the world in the "#..." part never leaves the browser.
//   1. make a link from a saved world; 2. open it in a fresh tab (remix with the same cast and cameras); 3. open another link in an open tab (hashchange);
//   4. a damaged link and a too-big world give plain messages; 5. nothing the proxy saw contains the world or "world=".
import http from "node:http";
import { main, reveal } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { fragmentToWorld } from "../../src/share.mjs";
import { makeEnvelope } from "../../src/storage.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { starterShootOps } from "../../src/recorder-ui.mjs";

const KEY = "syok-open-world:syok-open-world-project";
const text = (page, sel) => page.locator(sel).innerText();
function smallWorld(name) {
  const w = applyOperations(createWorld(name), [{ op: "add_item", layer: "build", id: "house-1", kind: "house", position: [4, 0, 2] }, { op: "add_cast", id: "person-1", kind: "person", name: "Ana", position: [0, 0, 0], heading: 0, scale: 1 }]);
  return applyOperations(w, starterShootOps(w).ops);
}
function bigWorld(n) {
  const w = createWorld("Too big"); let s = 99;
  const r = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < n; i++) w.layers.build.items.push({ id: `house-${i}`, kind: "house", label: "hand_made", position: [Math.round(r() * 1e6) / 1e3, 0, Math.round(r() * 1e6) / 1e3], rotationY: Math.round(r() * 359) });
  return w;
}
const seen = []; let proxy, origin, upstream;
async function loadSaved(page, w) {
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, makeEnvelope(w)]);
  await page.click("#load");
  await page.waitForFunction(() => /Loaded your saved project/.test(document.getElementById("status").textContent));
}
const steps = [
  { name: "make a share link from a saved world", async run({ page, url, assert }) {
    upstream = new URL(url).origin;
    proxy = http.createServer(async (req, res) => {
      const chunks = []; for await (const c of req) chunks.push(c);
      seen.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString("latin1") });
      const r = await fetch(upstream + req.url);
      res.writeHead(r.status, { "content-type": r.headers.get("content-type") || "application/octet-stream" }); res.end(Buffer.from(await r.arrayBuffer()));
    });
    await new Promise((ok) => proxy.listen(0, "127.0.0.1", ok));
    origin = `http://127.0.0.1:${proxy.address().port}`;
    await page.goto(origin + new URL(url).pathname);
    await page.waitForSelector("#share-make");
    await loadSaved(page, smallWorld("Harbour"));
    await page.click("#share-make");
    assert.match(await text(page, "#share-status"), /Link ready \(\d+ KB\)/);
    const link = await page.inputValue("#share-link");
    assert.ok(link.startsWith(origin + "/syok-open-world/#world=1."), link.slice(0, 80));
    assert.ok(link.length < 100 * 1024 + 200);
    steps.link = link;
  } },
  { name: "opening the link in a fresh tab restores the world as a remix", async run({ page, assert }) {
    const ctx = await page.context().browser().newContext(), p2 = await ctx.newPage();
    const errors = []; p2.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); }); p2.on("pageerror", (e) => errors.push(e.message));
    await p2.goto(steps.link);
    await p2.waitForFunction(() => document.getElementById("share-panel").dataset.opened);
    assert.equal(await p2.getAttribute("#share-panel", "data-opened"), "Harbour (remix)");
    assert.match(await text(p2, "#share-status"), /Opened a shared world as a remix: "Harbour \(remix\)"/);
    assert.equal(await p2.getAttribute("#shoot-panel", "data-cameras"), "3");
    assert.equal(await p2.getAttribute("#shoot-panel", "data-cast"), "1");
    assert.match(await text(p2, "#shoot-list"), /Ana/);
    assert.equal(await p2.evaluate(() => location.hash), "", "the fragment is removed once it has been used");
    assert.deepEqual(errors, []);
    await ctx.close();
  } },
  { name: "a second link opened in an already open tab replaces the world (hashchange)", async run({ page, assert }) {
    await loadSaved(page, createWorld("Empty start"));
    assert.equal(await page.getAttribute("#shoot-panel", "data-cast"), "0");
    await page.evaluate((l) => { location.hash = l.slice(l.indexOf("#")); }, steps.link);
    await page.waitForFunction(() => document.getElementById("share-panel").dataset.opened);
    assert.equal(await page.getAttribute("#shoot-panel", "data-cast"), "1");
  } },
  { name: "a damaged link and a world that is too big give plain messages and change nothing", async run({ page, assert }) {
    await page.evaluate(() => { location.hash = "#world=1.AAAA!!"; });
    await page.waitForFunction(() => /damaged/.test(document.getElementById("share-status").textContent));
    assert.equal(await page.getAttribute("#shoot-panel", "data-cast"), "1");
    await loadSaved(page, bigWorld(5000));
    await page.click("#share-make");
    assert.match(await text(page, "#share-status"), /too big for a link: it packs to \d+ KB and the limit is 100 KB/);
    assert.equal(await page.inputValue("#share-link"), "");
    assert.equal(await page.isDisabled("#share-copy"), true);
  } },
  { name: "a world with map data shows the OpenStreetMap notice and carries it in the link; a plain world shows nothing", async run({ page, assert }) {
    const NOTICE = "(c) OpenStreetMap contributors, ODbL: the map layer in this link stays under the Open Database Licence";
    await loadSaved(page, smallWorld("Plain"));
    assert.equal(await page.isHidden("#share-notice"), true);
    const w = createWorld("Mapped");
    w.layers.build.credit = "\u00a9 OpenStreetMap contributors. Data under the Open Database Licence (ODbL 1.0): www.openstreetmap.org/copyright";
    w.layers.build.items.push({ id: "map-b-0", kind: "extrusion", label: "map_data", position: [0, 0, 0], ring: [[0, 0], [10, 0], [10, 10], [0, 10]], y0: 0, y1: 8 });
    await loadSaved(page, w);
    assert.equal(await page.isHidden("#share-notice"), false);
    assert.equal(await text(page, "#share-notice-text"), NOTICE);
    await page.click("#share-make");
    const link = await page.inputValue("#share-link");
    const back = fragmentToWorld(link.slice(link.indexOf("#")));
    assert.equal(back.shareNotice, NOTICE);
    // opening it keeps the decision: the fragment leaves the address bar
    const ctx = await page.context().browser().newContext(); const p2 = await ctx.newPage();
    await p2.goto(link); await p2.waitForFunction(() => document.getElementById("share-panel").dataset.opened);
    assert.equal(await p2.evaluate(() => location.hash), "");
    await reveal(p2, "#share-notice");   // updated: a visitor who arrives by a link skips the entry screen, so the editor shell is on and the notice sits in the Share menu, which has to be opened first
    assert.equal(await p2.isHidden("#share-notice"), false);
    await ctx.close();
  } },
  { name: "the world in the link was never sent to the server", async run({ assert }) {
    assert.ok(seen.length > 10, "proxy saw the page load: " + seen.length);
    const bad = seen.filter((r) => /world=|#/.test(r.url) || /world=/.test(r.body) || Object.values(r.headers).some((v) => /world=/.test(String(v))));
    assert.deepEqual(bad.map((r) => r.url), []);
    assert.ok(seen.some((r) => r.url === "/syok-open-world/"), "the page itself was requested, without any fragment");
    assert.ok(seen.every((r) => r.url.length < 300), "no request carries a long address: " + Math.max(...seen.map((r) => r.url.length)));
    proxy.close();
  } },
];
await main(steps, { screenshot: "share.png", timeout: 60000 });
