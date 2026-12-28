// Free models from Sketchfab (site/editor/sketchfab-*.js), headless Chrome, software GL. No network: every Sketchfab host is a stand-in made
// here, and the client ID is filled in by serving a changed copy of the module. It proves: nothing of Sketchfab shows while the client ID is
// empty; search, a refused and then a right sign-in through a stand-in authorize page, a pick that places the model with one Undo step; the
// credit in the detail, the check, the saved world, the world file, the GLB, level and share link, and beside a recording, never with the
// token; a second browser gets the file again after connecting; Disconnect; and with the connection switched off there is no request at all.
import { readFileSync } from "node:fs";
import { main, reveal } from "./page.mjs";
import { texturedGlb, PNG } from "../helpers/textured-glb.mjs";
import { parseGlb } from "../../src/glbimport.mjs";
import { fragmentToWorld } from "../../src/share.mjs";

const KEY = "syok-open-world:syok-open-world-project", TOKEN_KEY = "syok-open-world:sketchfab-sign-in";
const TOKEN = "STANDINtoken1234567890";
const GOOD = "1".repeat(32), FREE = "2".repeat(32), BIG = "3".repeat(32), NOAI = "4".repeat(32), ADULT = "5".repeat(32);
const LINE = `Old Chair by Ann Maker, CC BY 4.0, https://sketchfab.com/3d-models/${GOOD}`;
const GLB = Buffer.from(texturedGlb({ width: 0.6, height: 0.9, depth: 0.6 }));
const MODULE = readFileSync(new URL("../../site/editor/src/sketchfab.mjs", import.meta.url), "utf8");
const FILLED = MODULE.replace("export const CLIENT_ID = '';", "export const CLIENT_ID = 'standin-client';");
const result = (uid, name, over = {}) => ({
  uid, name, viewerUrl: `https://sketchfab.com/3d-models/x-${uid}`, faceCount: 12, isAgeRestricted: false, license: { label: "CC Attribution" },
  user: { username: "ann", displayName: "Ann Maker" }, tags: [{ slug: "chair" }], thumbnails: { images: [{ url: "https://media.sketchfab.com/t.png", width: 256 }] },
  archives: { glb: { size: GLB.length, faceCount: 12 } }, ...over,
});
const BY = [result(GOOD, "Old Chair"), result(BIG, "Huge Chair", { archives: { glb: { size: 60 * 1024 * 1024, faceCount: 12 } } }),
  result(NOAI, "Kept From AI", { tags: [{ slug: "No-AI" }] }), result(ADULT, "Adult Only", { isAgeRestricted: true })];
const CC0 = [result(FREE, "Free Stool", { license: { label: "CC0 Public Domain" }, user: { username: "bo", displayName: "Bo Carver" } })];

const asked = [];   // every request to a Sketchfab host
let answerState = (s) => s;   // the stand-in authorize page sends back this state
async function standIn(context, base, { filled = true } = {}) {
  const send = (route, body, contentType) => route.fulfill({ status: 200, body, contentType, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization" } });
  if (filled) await context.route(/\/editor\/src\/sketchfab\.mjs$/, (route) => route.fulfill({ status: 200, body: FILLED, contentType: "text/javascript" }));
  await context.route(/^https:\/\/([a-z0-9-]+\.)*(sketchfab\.com|sketchfab-prod-media\.s3\.amazonaws\.com)\//, (route) => {
    const request = route.request(), u = new URL(request.url());
    asked.push({ host: u.host, path: u.pathname, search: u.search, auth: request.headers().authorization ?? null });
    if (u.pathname === "/oauth2/authorize/") {
      const back = `${base}sketchfab-signin.html#access_token=${TOKEN}&expires_in=2592000&token_type=Bearer&state=${answerState(u.searchParams.get("state"))}`;
      return send(route, `<!doctype html><script>location.replace(${JSON.stringify(back)})</script>`, "text/html");
    }
    if (u.pathname === "/v3/search") return send(route, JSON.stringify({ results: u.searchParams.get("license") === "cc0" ? CC0 : BY, cursors: { next: null } }), "application/json");
    if (u.pathname === `/v3/models/${GOOD}/download`) return send(route, JSON.stringify({ glb: { url: "https://sketchfab-prod-media.s3.amazonaws.com/chair.glb?sig=1", size: GLB.length, expires: 300 } }), "application/json");
    if (u.pathname === "/chair.glb") return send(route, GLB, "model/gltf-binary");
    return send(route, Buffer.from(PNG), "image/png");
  });
}
const api = () => asked.filter((a) => a.host === "api.sketchfab.com" && a.path.endsWith("/download"));
const text = (page, id) => page.evaluate((i) => document.getElementById(i).textContent, id);
const waitText = (page, id, re) => page.waitForFunction(([i, s]) => new RegExp(s).test(document.getElementById(i).textContent), [id, re.source], { timeout: 90000 });
const waitStates = (page, want) => page.waitForFunction((w) => JSON.stringify(JSON.parse(document.getElementById("glbimport-panel").dataset.models ?? "[]").map((m) => m.state)) === w, JSON.stringify(want), { timeout: 90000 });
const mounted = (page) => page.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
async function saved(page) {
  await reveal(page, "#save"); await page.click("#save");
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  return page.evaluate((k) => localStorage.getItem(k), KEY);
}
const itemsOf = (envelope) => JSON.parse(JSON.parse(envelope).world).layers.build.items.filter((i) => i.kind === "model");
async function shelf(page) {
  await reveal(page, "#assets-box > summary");
  if (!(await page.evaluate(() => document.getElementById("assets-box").open))) await page.click("#assets-box > summary");
}
async function search(page, words) {
  await shelf(page);
  await page.click("#assets-tab-sketchfab");
  await page.fill("#assets-search", words);
  await page.press("#assets-search", "Enter");
}
const card = (id) => `#assets-grid .assets-card[data-id="${id}"]`;
async function connect(page) {
  const popup = page.context().waitForEvent("page");
  await page.click("#sketchfab-connect");
  return popup;
}
async function downloaded(page, selector) {
  await reveal(page, selector);
  const wait = page.waitForEvent("download", { timeout: 120000 });
  await page.click(selector);
  const d = await wait;
  return { name: d.suggestedFilename(), bytes: readFileSync(await d.path()) };
}
// Every control in the Sketchfab part has its own one-sentence description of 3 to 20 words.
const badTips = (page) => page.evaluate(() => [...document.querySelectorAll("#assets-box button, #assets-box a, #assets-box input, #glbimport-credit a")].filter((n) => {
  const tip = (n.dataset.tip ?? "").trim(), count = tip.split(/\s+/).filter(Boolean).length;
  return count < 3 || count > 20 || !tip.endsWith(".") || tip.toLowerCase().replace(/\.$/, "") === (n.textContent ?? "").trim().toLowerCase();
}).map((n) => `${n.id || n.className} ${n.textContent}`));
// A new browser profile (nothing kept, not signed in) that already has the saved world.
async function profile(page, url, envelope, problems, settings) {
  const context = await page.context().browser().newContext({ viewport: { width: 1280, height: 640 } });
  await standIn(context, url);
  await context.addInitScript(([k, v]) => { localStorage.setItem("syok-open-world:entered", "1"); if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, envelope]);
  if (settings) await context.addInitScript((v) => localStorage.setItem("syok_open_world_advanced", v), JSON.stringify(settings));
  const other = await context.newPage();
  other.on("pageerror", (e) => problems.push(e.message));
  other.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await other.goto(url, { waitUntil: "load" });
  await mounted(other);
  await reveal(other, "#load"); await other.click("#load");
  return { context, other };
}

let envelope = "", placed = null;
const steps = [
  { name: "while the client ID is empty there is nothing about Sketchfab on the page, and nothing is asked", async run({ page, url, assert }) {
    assert.match(MODULE, /export const CLIENT_ID = '';/);
    const context = await page.context().browser().newContext({ viewport: { width: 1280, height: 640 } });
    await standIn(context, url, { filled: false });
    await context.addInitScript(() => localStorage.setItem("syok-open-world:entered", "1"));
    const plain = await context.newPage();
    await plain.goto(url, { waitUntil: "load" });
    await mounted(plain);
    await shelf(plain);
    await plain.waitForSelector("#assets-tab-sky", { state: "attached" });
    assert.equal(await plain.locator("#assets-box [role=tab]").count(), 4);   // updated: Skies, Materials, Things and Fab
    assert.equal(await plain.locator("#assets-tab-sketchfab, #sketchfab-bar, #sketchfab-connect").count(), 0);
    const seen = await plain.evaluate(() => {
      const body = document.body.cloneNode(true);
      for (const n of body.querySelectorAll("script, style")) n.remove();
      return [body.textContent, ...[...document.querySelectorAll("[data-tip], [title], [aria-label], [placeholder]")].map((n) => [n.dataset.tip, n.title, n.getAttribute("aria-label"), n.placeholder].join(" "))].join(" ");
    });
    assert.doesNotMatch(seen, /sketchfab/i);
    assert.deepEqual(asked, []);
    await context.close();
  } },
  { name: "with a client ID the Sketchfab tab searches both licences and shows name, author and licence", async run({ page, assert }) {
    await mounted(page);
    assert.deepEqual(asked, [], "nothing before the tab is used");
    await search(page, "chair");
    await page.waitForSelector(card(GOOD));
    assert.equal((await page.textContent("#assets-box > summary")).trim(), "Free assets");
    assert.deepEqual(await page.locator("#assets-grid .assets-card").evaluateAll((n) => n.map((b) => b.dataset.id)), [GOOD, FREE, BIG]);
    assert.match(await page.locator(card(GOOD)).textContent(), /Old Chair.*by Ann Maker.*CC BY 4\.0/);
    assert.match(await page.locator(card(FREE)).textContent(), /Free Stool.*by Bo Carver.*CC0 1\.0/);
    assert.equal(await page.locator(card(BIG)).getAttribute("aria-disabled"), "true");
    assert.match(await text(page, "sketchfab-note"), /Models are provided by Sketchfab/);
    assert.equal(await page.locator("#assets-grid .sketchfab-link").first().getAttribute("href"), `https://sketchfab.com/3d-models/x-${GOOD}`);
    assert.deepEqual(asked.filter((a) => a.path === "/v3/search").map((a) => new URLSearchParams(a.search).get("license")).sort(), ["by", "cc0"]);
    assert.ok(asked.every((a) => a.auth === null));
    assert.deepEqual(await badTips(page), []);
    await page.screenshot({ path: new URL("./out/sketchfab-shelf.png", import.meta.url).pathname });
  } },
  { name: "a pick before connecting says so and downloads nothing", async run({ page, assert }) {
    await page.click(card(GOOD));
    await waitText(page, "assets-status", /Connect Sketchfab first/);
    assert.equal(api().length, 0);
  } },
  { name: "an answer with the wrong state is refused and nothing is kept", async run({ page, assert }) {
    answerState = () => "f".repeat(32);
    try {
      const popup = await connect(page);
      await waitText(page, "assets-status", /Sketchfab did not connect\. Press Connect Sketchfab to try again\./);
      await popup.waitForFunction(() => /did not connect.*close this window/.test(document.getElementById("signin-status")?.textContent ?? ""));
      assert.equal(popup.url().includes("#"), false, "the address is wiped");
      assert.equal(await page.evaluate((k) => localStorage.getItem(k), TOKEN_KEY), null);
      await popup.close();
    } finally { answerState = (s) => s; }
  } },
  { name: "Connect Sketchfab signs in through the small window, which closes", async run({ page, assert }) {
    const popup = await connect(page);
    const closed = popup.isClosed() ? Promise.resolve() : popup.waitForEvent("close");
    await waitText(page, "assets-status", /Sketchfab is connected/);
    await closed;
    const query = new URLSearchParams(asked.filter((a) => a.path === "/oauth2/authorize/").at(-1).search);
    assert.equal(query.get("response_type"), "token");
    assert.equal(query.get("client_id"), "standin-client");
    assert.equal(query.get("approval_prompt"), "auto");
    assert.match(query.get("state"), /^[0-9a-f]{32}$/);
    assert.equal(JSON.parse(await page.evaluate((k) => localStorage.getItem(k), TOKEN_KEY)).token, TOKEN);
    await page.locator("#sketchfab-disconnect").waitFor({ state: "visible" });
  } },
  { name: "the sign-in page opened on its own wipes the address and says it reached nothing", async run({ page, url, assert }) {
    const lone = await page.context().browser().newPage();
    await lone.goto(`${url}sketchfab-signin.html#access_token=abcdefgh123&state=x`);
    assert.equal(new URL(lone.url()).hash, "");
    await lone.waitForFunction(() => /did not reach.*close this window/.test(document.getElementById("signin-status").textContent), null, { timeout: 30000 });
    await lone.close();
  } },
  { name: "a pick places the model with its credit, and one Undo takes it away", async run({ page, assert }) {
    await page.click(card(GOOD));
    await waitText(page, "assets-status", /Added Old Chair by Ann Maker from Sketchfab/);
    await waitStates(page, ["ready"]);
    const items = itemsOf(await saved(page));
    assert.equal(items.length, 1);
    [placed] = items;
    assert.deepEqual(placed.origin, { from: "sketchfab", id: GOOD, author: "Ann Maker", licence: "by", name: "Old Chair" });
    assert.deepEqual(api().map((a) => a.auth), [`Bearer ${TOKEN}`]);
    assert.ok(asked.filter((a) => a.auth).every((a) => a.host === "api.sketchfab.com"), "the token goes to one host only");
    await reveal(page, "#glbimport-credit");
    assert.ok((await text(page, "glbimport-credit")).includes(LINE));
    assert.match(await text(page, "glbimport-credit"), /Models are provided by Sketchfab/);
    assert.deepEqual(await badTips(page), []);
    await page.screenshot({ path: new URL("./out/sketchfab-placed.png", import.meta.url).pathname });
    await reveal(page, "#undo"); await page.click("#undo");
    await waitStates(page, []);
    await reveal(page, "#redo"); await page.click("#redo");
    await waitStates(page, ["ready"]);
  } },
  { name: "Check my world shows the credit", async run({ page, assert }) {
    await reveal(page, "#world-check-box > summary"); await page.click("#world-check-box > summary");
    await page.click("#world-check-run");
    await page.waitForSelector("#world-check-list li[data-id=sketchfab]", { state: "attached" });
    assert.ok((await text(page, "world-check-list")).includes(LINE));
  } },
  { name: "the saved world, world file, GLB, Godot, level and share link carry the credit and never the token", async run({ page, assert }) {
    envelope = await saved(page);
    assert.ok(envelope.includes(GOOD) && envelope.includes("Ann Maker"));
    assert.ok(!envelope.includes(TOKEN));
    const file = await downloaded(page, "#save-file");
    assert.match(file.name, /\.world\.zip$/);
    const zip = file.bytes.toString("latin1");
    assert.ok(zip.includes("credits.txt") && zip.includes(LINE) && !zip.includes(TOKEN));
    for (const button of ["#export", "#export-godot"]) {
      const glb = await downloaded(page, button);
      const { asset } = parseGlb(new Uint8Array(glb.bytes)).json;
      assert.ok(asset.extras.credits.includes(LINE), button);
      assert.ok(asset.copyright.includes(LINE), button);
      assert.ok(!glb.bytes.includes(TOKEN), button);
    }
    const level = (await downloaded(page, "#export-level")).bytes.toString("utf8");
    assert.ok(JSON.parse(level).credits.includes(LINE) && !level.includes(TOKEN));
    await reveal(page, "#share-make"); await page.click("#share-make");
    const link = await page.inputValue("#share-link");
    const shared = fragmentToWorld(link);
    assert.ok(shared.shareNotice.includes(LINE));
    assert.ok(!link.includes(TOKEN) && !JSON.stringify(shared).includes(TOKEN));
    const elsewhere = await page.evaluate(([t, k]) => Object.entries(localStorage).filter(([key, v]) => key !== k && v.includes(t)).map(([key]) => key), [TOKEN, TOKEN_KEY]);
    assert.deepEqual(elsewhere, [], "the token is kept in one place");
    assert.ok(!(await page.evaluate(() => document.body.innerHTML)).includes(TOKEN));
  } },
  { name: "a recording comes with Credits.txt and says so", async run({ page, assert }) {
    const files = [];
    const keep = (d) => files.push(d);
    page.on("download", keep);
    await reveal(page, "#starter-shoot"); await page.click("#starter-shoot");
    await reveal(page, "#record"); await page.click("#record");
    await page.waitForFunction(() => /Credits\.txt was saved too/.test(document.getElementById("record-status").textContent), null, { timeout: 400000 });
    // the page says "saved" as soon as it has asked for the download; the browser reports the download to the test a moment later
    for (let i = 0; i < 100 && !files.some((d) => d.suggestedFilename() === "Credits.txt"); i++) await page.waitForTimeout(100);
    page.off("download", keep);
    assert.ok((await text(page, "record-status")).includes(LINE));
    const credits = files.find((d) => d.suggestedFilename() === "Credits.txt");
    assert.ok(credits, files.map((d) => d.suggestedFilename()).join());
    assert.equal(readFileSync(await credits.path(), "utf8"), `Models are provided by Sketchfab.\n${LINE}\n`);
  } },
  { name: "a browser without the file shows a box and a sentence, and downloads it once connected", async run({ page, url, assert }) {
    const problems = [], before = api().length;
    const { context, other } = await profile(page, url, envelope, problems);
    await waitStates(other, ["missing"]);
    assert.match(await text(other, "glbimport-status"), /Old Chair could not be downloaded, so a plain box stands in its place\. Connect Sketchfab first/);
    assert.equal(api().length, before, "no download without a sign-in");
    await shelf(other);
    await other.click("#assets-tab-sketchfab");
    await connect(other);
    await waitStates(other, ["ready"]);
    assert.equal(api().length, before + 1);
    assert.deepEqual(itemsOf(await saved(other))[0], placed, "the world is not changed by it");
    assert.deepEqual(problems, []);
    await context.close();
  } },
  { name: "Disconnect forgets the sign-in here", async run({ page, assert }) {
    await search(page, "chair");
    await page.click("#sketchfab-disconnect");
    await waitText(page, "assets-status", /disconnected here/);
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), TOKEN_KEY), null);
    await page.locator("#sketchfab-connect").waitFor({ state: "visible" });
  } },
  { name: "with the connection switched off there is no request at all", async run({ page, url, assert }) {
    const problems = [], before = asked.length;
    const { context, other } = await profile(page, url, envelope, problems, { connectionsOff: true, endpoints: [] });
    await waitStates(other, ["missing"]);
    await search(other, "chair");
    await waitText(other, "assets-status", /turned off because the connection switch/);
    let popups = 0;
    context.on("page", () => popups++);
    await other.click("#sketchfab-connect");
    await waitText(other, "assets-status", /turned off because the connection switch/);
    await other.waitForTimeout(1500);
    assert.equal(popups, 0);
    assert.equal(await other.locator("#assets-grid img").count(), 0);
    assert.equal(asked.length, before);
    assert.deepEqual(problems, []);
    await context.close();
  } },
];

await main(steps, { beforeGoto: (page, srv) => standIn(page.context(), srv.url), screenshot: "sketchfab.png" });
