// Things from the Syok Community (docs/community.md), headless Chrome, software GL. No network: the router and Poly Haven are stand-ins made here.
// It proves: "add a wooden boat" places the good match with its maker's credit and one Undo step; the credit in the detail, the check, the saved
// world, the world file, the GLB and the share link; a second browser downloads the file again (and refuses a changed one); only a close match,
// closed, a wrong fingerprint, a too big file, the connection switch; and a signed-in person's use is counted.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { main, reveal } from "./page.mjs";
import { texturedGlb } from "../helpers/textured-glb.mjs";
import { parseGlb } from "../../src/glbimport.mjs";
import { fragmentToWorld } from "../../src/share.mjs";

const KEY = "syok-open-world:syok-open-world-project";
const ID = "boat0boat0boat0boat0boat";
const LINE = `Wooden Boat by CalmOtter42, CC BY 4.0, https://syok-ai.com/3d/${ID}`;
const GLB = Buffer.from(texturedGlb({ width: 1.2, height: 0.6, depth: 3 }));
const SHA = createHash("sha256").update(GLB).digest("hex");
const card = (over = {}) => ({ id: ID, name: "Wooden Boat", maker: { name: "CalmOtter42", id: "maker1" }, licence: "CC BY 4.0", credit: `"Wooden Boat" by CalmOtter42, CC BY 4.0. Made with Syok 3D Studio.`, size: GLB.length, tris: 12, sha256: SHA, match: "good", ...over });
const ADDED = /Added Wooden Boat by CalmOtter42 from the Syok Community\. Its credit goes with your world\. Undo takes it back\./;

// What the stand-in server answers; a step changes it and puts it back.
const fresh = () => ({ open: true, items: [card()], card: card(), file: GLB });
let now = fresh();
const asked = [];   // every request to the community
async function standIn(context) {
  const send = (route, body, contentType = "application/json") => route.fulfill({ status: 200, body, contentType, headers: { "access-control-allow-origin": "*" } });
  await context.route(/^https:\/\/syok-ai-router\.hosehmanagement\.workers\.dev\//, (route) => {
    const request = route.request(), u = new URL(request.url());
    if (!u.pathname.startsWith("/v1/community3d/")) return send(route, JSON.stringify({ ok: true }));
    asked.push({ method: request.method(), path: u.pathname.slice("/v1/community3d".length), q: u.searchParams.get("q"), auth: request.headers().authorization ?? null });
    if (u.pathname.endsWith("/find")) return send(route, JSON.stringify({ ok: true, open: now.open, items: now.open ? now.items : [] }));
    if (u.pathname.endsWith("/file")) return send(route, now.file, "model/gltf-binary");
    if (u.pathname.endsWith("/use")) return send(route, JSON.stringify({ ok: true }));
    return send(route, JSON.stringify({ ok: true, model: now.card }));
  });
  await context.route(/^https:\/\/(api|dl|cdn)\.polyhaven\.(org|com)\//, (route) => send(route, "{}"));
}
const count = (what) => asked.filter((a) => (what === "find" ? a.path === "/find" : what === "file" ? a.path.endsWith("/file") : a.path.endsWith("/use"))).length;
const text = (page, id) => page.evaluate((i) => document.getElementById(i).textContent, id);
const waitText = (page, id, re) => page.waitForFunction(([i, s]) => new RegExp(s).test(document.getElementById(i).textContent), [id, re.source], { timeout: 90000 });
const waitStates = (page, want) => page.waitForFunction((w) => JSON.stringify(JSON.parse(document.getElementById("glbimport-panel").dataset.models ?? "[]").map((m) => m.state)) === w, JSON.stringify(want), { timeout: 90000 });
const mounted = (page) => page.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
async function say(page, words) { await reveal(page, "#nl-input"); await page.fill("#nl-input", words); await page.click("#nl-build"); }
async function saved(page) {
  await reveal(page, "#save"); await page.click("#save");
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  return page.evaluate((k) => localStorage.getItem(k), KEY);
}
const itemsOf = (envelope) => JSON.parse(JSON.parse(envelope).world).layers.build.items.filter((i) => i.kind === "model");
async function downloaded(page, selector) {
  await reveal(page, selector);
  const wait = page.waitForEvent("download", { timeout: 120000 });
  await page.click(selector);
  const d = await wait;
  return { name: d.suggestedFilename(), bytes: readFileSync(await d.path()) };
}
// A new browser profile (nothing kept). It records its own problems.
async function profile(page, url, problems, store = {}) {
  const context = await page.context().browser().newContext({ viewport: { width: 1280, height: 640 } });
  await standIn(context);
  await context.addInitScript((all) => { localStorage.setItem("syok-open-world:entered", "1"); for (const [k, v] of Object.entries(all)) if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, store);
  const other = await context.newPage();
  other.on("pageerror", (e) => problems.push(e.message));
  other.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await other.goto(url, { waitUntil: "load" });
  await mounted(other);
  return { context, other };
}
const open = async (other) => { await reveal(other, "#load"); await other.click("#load"); };

let envelope = "";
const steps = [
  { name: "“add a wooden boat” places the good match on the ground, with its maker named and kept", async run({ page, assert }) {
    await mounted(page);
    assert.deepEqual(asked, [], "nothing is asked before a sentence");
    await say(page, "add a wooden boat");
    await waitText(page, "nl-status", ADDED);
    await waitStates(page, ["ready"]);
    envelope = await saved(page);
    const items = itemsOf(envelope);
    assert.equal(items.length, 1);
    assert.deepEqual(items[0].origin, { from: "syok", id: ID, author: "CalmOtter42", licence: "by", name: "Wooden Boat" });
    assert.equal(items[0].position[1], 0, "it stands on the ground");
    assert.equal(items[0].scale ?? 1, 1);
    assert.deepEqual(asked.map((a) => [a.method, a.path, a.q, a.auth]), [["GET", "/find", "wooden boat", null], ["GET", `/m/${ID}/file`, null, null]], "signed out: no use is counted");
  } },
  { name: "the credit is in the detail and in Check my world, and Sketchfab is not named", async run({ page, assert }) {
    await reveal(page, "#glbimport-credit");
    const credit = await text(page, "glbimport-credit");
    assert.ok(credit.includes(LINE), credit);
    assert.doesNotMatch(credit, /Sketchfab/);
    assert.equal(await page.locator("#glbimport-credit a").getAttribute("href"), `https://syok-ai.com/3d/${ID}`);
    await reveal(page, "#world-check-box > summary"); await page.click("#world-check-box > summary");
    await page.click("#world-check-run");
    await page.waitForSelector("#world-check-list li[data-id=community]", { state: "attached" });
    assert.ok((await text(page, "world-check-list")).includes(LINE));
    assert.equal(await page.locator("#world-check-list li[data-id=sketchfab]").count(), 0);
  } },
  { name: "one Undo takes it away and Redo brings it back", async run({ page }) {
    await reveal(page, "#undo"); await page.click("#undo");
    await waitStates(page, []);
    await reveal(page, "#redo"); await page.click("#redo");
    await waitStates(page, ["ready"]);
  } },
  { name: "the credit goes into the GLB, the share link and the world file", async run({ page, assert }) {
    const { asset } = parseGlb(new Uint8Array((await downloaded(page, "#export")).bytes)).json;
    assert.ok(asset.extras.credits.includes(LINE) && asset.copyright.includes(LINE));
    await reveal(page, "#share-make"); await page.click("#share-make");
    const notice = fragmentToWorld(await page.inputValue("#share-link")).shareNotice;
    assert.ok(notice.includes(`Models from the Syok Community: ${LINE}`), notice);
    assert.doesNotMatch(notice, /Sketchfab/);
    const zip = (await downloaded(page, "#save-file")).bytes.toString("latin1");
    assert.ok(zip.includes("credits.txt") && zip.includes(LINE) && !zip.includes("Models are provided by Sketchfab"));
  } },
  { name: "a world opened in a browser without the file downloads it again from the community", async run({ page, url, assert }) {
    const problems = [], before = asked.length;
    const { context, other } = await profile(page, url, problems, { [KEY]: envelope });
    await open(other);
    await waitStates(other, ["ready"]);
    assert.deepEqual(asked.slice(before).map((a) => a.path), [`/m/${ID}`, `/m/${ID}/file`]);
    assert.deepEqual(problems, []);
    await context.close();
  } },
  { name: "a file that changed since is not used: a plain box and a sentence", async run({ page, url, assert }) {
    const other_ = Buffer.from(texturedGlb({ width: 1, height: 1, depth: 1 }));
    now = { ...fresh(), file: other_, card: card({ size: other_.length, sha256: createHash("sha256").update(other_).digest("hex") }) };
    try {
      const problems = [];
      const { context, other } = await profile(page, url, problems, { [KEY]: envelope });
      await open(other);
      await waitStates(other, ["missing"]);
      await waitText(other, "glbimport-status", /could not be downloaded, so a plain box stands in its place\. The work in the Syok Community has changed/);
      assert.deepEqual(problems, []);
      await context.close();
    } finally { now = fresh(); }
  } },
  { name: "only a close match: asked for by name it is named, a plain sentence places nothing", async run({ page, url, assert }) {
    now = { ...fresh(), items: [card({ name: "Rowing Boat", match: "close" })] };
    try {
      const problems = [], files = count("file");
      const { context, other } = await profile(page, url, problems);
      await say(other, "add a boat from the community");
      await waitText(other, "nl-status", /no good match for “boat”\. The closest is “Rowing Boat” by CalmOtter42\./);
      const finds = count("find");
      await say(other, "add a wooden boat");
      await other.waitForFunction(() => !/Looking/.test(document.getElementById("nl-status").textContent));
      await other.waitForTimeout(1500);
      assert.equal(count("find"), finds + 1);
      assert.equal(count("file"), files);
      assert.equal(itemsOf(await saved(other)).length, 0);
      assert.doesNotMatch(await text(other, "nl-status"), /Rowing Boat/);
      assert.deepEqual(problems, []);
      await context.close();
    } finally { now = fresh(); }
  } },
  { name: "a wrong fingerprint and a too big file place nothing and say why", async run({ page, url, assert }) {
    const problems = [];
    const { context, other } = await profile(page, url, problems);
    try {
      now = { ...fresh(), items: [card({ sha256: "0".repeat(64) })] };
      await say(other, "add a wooden boat");
      await waitText(other, "nl-status", /not the one the Syok Community listed, so it was not added/);
      const files = count("file");
      now = { ...fresh(), items: [card({ size: 31 * 1024 * 1024 })] };
      await say(other, "add a shared boat");
      await waitText(other, "nl-status", /over 30 MB, so it was not added/);
      assert.equal(count("file"), files, "not even downloaded");
      assert.equal(itemsOf(await saved(other)).length, 0);
      assert.deepEqual(problems, []);
    } finally { now = fresh(); await context.close(); }
  } },
  { name: "a tiny file and a huge one are sized to 1 m on the longest side, and it says so", async run({ page, url, assert }) {
    for (const [side, word] of [[0.02, "tiny"], [80, "huge"]]) {
      const file = Buffer.from(texturedGlb({ width: side / 2, height: side / 2, depth: side }));
      const over = { size: file.length, sha256: createHash("sha256").update(file).digest("hex") };
      now = { ...fresh(), file, items: [card(over)], card: card(over) };
      const problems = [];
      const { context, other } = await profile(page, url, problems);
      try {
        await say(other, "add a wooden boat");
        await waitText(other, "nl-status", new RegExp(`Its file was ${word}, so it was sized to 1 m on its longest side`));
        const [item] = itemsOf(await saved(other));
        assert.ok(Math.abs(Math.max(...item.model.bounds) * item.scale - 1) < 0.001, `${side}: ${item.scale}`);
        assert.deepEqual(problems, []);
      } finally { now = fresh(); await context.close(); }
    }
  } },
  { name: "closed: it says so when asked by name, and plain sentences stop asking", async run({ page, url, assert }) {
    now = { ...fresh(), open: false };
    try {
      const problems = [], finds = count("find");
      const { context, other } = await profile(page, url, problems);
      await say(other, "add a wooden boat");
      await other.waitForFunction(() => !/Looking/.test(document.getElementById("nl-status").textContent));
      await other.waitForTimeout(1500);
      assert.equal(count("find"), finds + 1);
      await say(other, "add a wooden windmill");
      await other.waitForTimeout(1500);
      assert.equal(count("find"), finds + 1, "not asked again for a plain sentence");
      await say(other, "add a shared boat");
      await waitText(other, "nl-status", /The Syok Community is not open yet\./);
      assert.equal(itemsOf(await saved(other)).length, 0);
      assert.deepEqual(problems, []);
      await context.close();
    } finally { now = fresh(); }
  } },
  { name: "with the connection switched off nothing is asked, and it says why", async run({ page, url, assert }) {
    const problems = [], before = asked.length;
    const { context, other } = await profile(page, url, problems, { [KEY]: envelope, syok_open_world_advanced: JSON.stringify({ connectionsOff: true, endpoints: [] }) });
    await open(other);
    await waitStates(other, ["missing"]);
    await say(other, "add a boat from the community");
    await waitText(other, "nl-status", /The Syok Community is turned off because the connection switch/);
    assert.equal(asked.length, before);
    assert.deepEqual(problems, []);
    await context.close();
  } },
  { name: "signed in: the sign-in goes with the request and the use is counted", async run({ page, url, assert }) {
    const problems = [], uses = count("use");
    const { context, other } = await profile(page, url, problems, { syok_access_token: "standin-token", syok_token_expiry: String(Date.now() + 3600000) });
    await say(other, "add a wooden boat");
    await waitText(other, "nl-status", ADDED);
    await other.waitForTimeout(500);
    assert.equal(count("use"), uses + 1);
    assert.deepEqual(asked.filter((a) => a.path.endsWith("/use")).at(-1), { method: "POST", path: `/m/${ID}/use`, q: null, auth: "Bearer standin-token" });
    assert.deepEqual(problems, []);
    await context.close();
  } },
];

await main(steps, { beforeGoto: (page) => standIn(page.context()), screenshot: "community.png" });
