// e2e for package P10 (looks and sheets), headless Chrome with software GL, a FAKE bridge and no request that leaves this machine.
// Reference sheets: a cast card and a thing can get one; the free maker is sent at once, a paid engine waits for the estimate and the tick; the
// picture is kept with the character, survives a reload, and can be chosen in the Film step for an engine that takes a picture.
// The level: the model with far copies names lighter copies for game engines.
// The view: the Multicam tiles are drawn with the Look, the picture stays sharp after a browser zoom, and the editor box cannot be scrolled.
import fs from "node:fs";
import zlib from "node:zlib";
import { main, goRoute } from "./page.mjs";

// A tiny PNG made here (no downloads).
function png(w, h, rgb) {
  const crc = (b) => { let c, n = ~0; for (const x of b) { c = (n ^ x) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; n = c ^ (n >>> 8); } return (~n) >>> 0; };
  const chunk = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); o.write(t, 4); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const line = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(h).fill(line)))), chunk("IEND", Buffer.alloc(0))]);
}
const SHEET = `data:image/png;base64,${png(64, 36, [217, 119, 87]).toString("base64")}`;

// The stand-in bridge lives in the page: every call is written down and answered here.
const fakeBridge = (sheet) => {
  window.__calls = [];
  const api = async (path, opts = {}) => {
    window.__calls.push({ path, body: opts.body ? JSON.parse(opts.body) : null });
    if (path === "/v1/keys/free-only") return { pictures: true };
    if (path === "/v1/keys") return { providers: [{ provider: "gemini" }] };
    if (path === "/v1/media") return { url: sheet, provider: "builtin", model: "-" };
    throw Object.assign(new Error("not found"), { status: 404 });
  };
  const fake = { signedIn: () => true, isPaid: () => true, api, apiRaw: api, signInUrl: () => "/app/", ready: async () => {}, account: () => null, workerUrl: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const outside = [];
const beforeGoto = async (page, srv) => {
  await page.addInitScript(fakeBridge, SHEET);
  await page.context().route("**/*", (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    outside.push(u); return route.abort();
  });
};
const made = (page) => page.evaluate(() => window.__calls.filter((c) => c.path === "/v1/media"));
const pictures = (page) => page.locator("#sheet-pictures li img").count();

const sheets = [
  { name: "a person's card opens a reference sheet with words from their own look; the free maker is sent at once and the picture is kept", async run({ page, assert }) {
    await page.waitForSelector("#shoot-add-person", { state: "attached" });
    await page.click("#shoot-add-person");
    const id = await page.evaluate(() => document.querySelector("#actions-cast .act-card").dataset.cast);
    await page.click(`#act-sheet-${id}`);
    await page.waitForSelector("#sheet-dialog[open]");
    assert.equal(await page.inputValue("#sheet-who"), `cast:${id}`);
    assert.match(await page.inputValue("#sheet-look"), /build.*top/);
    await page.waitForFunction(() => !document.getElementById("sheet-make").disabled);
    await page.click("#sheet-make");
    await page.waitForSelector("#sheet-pictures li img");
    const calls = await made(page);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.freeOnly, true);
    assert.match(calls[0].body.prompt, /^Reference sheet of one character: .*front view, side profile view, back view/s);
    assert.equal(await page.locator("#sheet-confirm").isHidden(), true);
    await page.screenshot({ path: "test/e2e/out/p10-sheet.png".replace("test/e2e/", new URL(".", import.meta.url).pathname) });
  } },
  { name: "a paid engine shows the estimate and sends nothing before the tick; then one call", async run({ page, assert }) {
    await page.selectOption("#sheet-engine", "providers");
    await page.click("#sheet-make");
    await page.waitForSelector("#sheet-confirm:not([hidden])");
    assert.match(await page.locator("#sheet-estimate").innerText(), /price not known/);
    assert.equal(await page.locator("#sheet-send").isDisabled(), true);
    assert.equal((await made(page)).length, 1);
    await page.check("#sheet-tick");
    await page.click("#sheet-send");
    await page.waitForFunction(() => /is ready/.test(document.getElementById("sheet-status").textContent));
    const calls = await made(page);
    assert.equal(calls.length, 2);
    assert.equal("freeOnly" in calls[1].body, false);
  } },
  { name: "with the monthly limit used up, a paid sheet is not sent and says why; under the limit the estimate is added up", async run({ page, assert }) {
    const cap = (value) => page.evaluate((v) => { const d = new Date(); localStorage.setItem("syok-open-world:spend-cap", JSON.stringify({ v: 1, cap: v, month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, spent: 0 })); }, value);
    const sent = () => page.evaluate(() => window.__calls.filter((c) => c.body && c.body.prompt).length);
    const before = await sent();
    const press = async (engine) => {
      await page.selectOption("#sheet-engine", engine);
      await page.waitForFunction(() => !document.getElementById("sheet-make").disabled);
      await page.click("#sheet-make");
      await page.waitForSelector("#sheet-confirm:not([hidden])");
      const words = await page.locator("#sheet-estimate").innerText();
      await page.check("#sheet-tick");
      await page.click("#sheet-send");
      return words;
    };
    await cap(0);
    for (const engine of ["alibaba", "providers"]) {
      assert.match(await press(engine), /will not be sent/);
      await page.waitForFunction(() => /^Not sent: .*monthly limit/.test(document.getElementById("sheet-status").textContent));
    }
    assert.equal(await sent(), before, "sent past the monthly limit");
    await cap(5);
    assert.match(await press("alibaba"), /Monthly limit: US\$0\.00 of US\$5\.00 used; this send adds/);
    await page.waitForFunction((n) => window.__calls.filter((c) => c.body && c.body.prompt).length === n + 1, before);
    // the stand-in answers "not found", a clear no: nothing was made, so the amount is taken off again
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("syok-open-world:spend-cap")).spent === 0);
    await page.evaluate(() => localStorage.removeItem("syok-open-world:spend-cap"));
    await page.waitForFunction(() => !document.getElementById("sheet-make").disabled);
  } },
  { name: "a thing gets its own sheet from your own picture, without sending anything", async run({ page, assert }) {
    await page.selectOption("#sheet-who", "new");
    await page.fill("#sheet-name", "Brass lantern");
    await page.fill("#sheet-look", "Old brass, round glass, a ring handle");
    // leaving both boxes in the same moment made the thing twice
    await page.evaluate(() => { for (const id of ["sheet-name", "sheet-look"]) document.getElementById(id).dispatchEvent(new Event("change")); });
    await page.setInputFiles("#sheet-file", { name: "lantern.png", mimeType: "image/png", buffer: png(32, 32, [46, 158, 68]) });
    await page.waitForFunction(() => /on the sheet/.test(document.getElementById("sheet-status").textContent));
    assert.equal(await pictures(page), 1);
    assert.equal(await page.locator("#sheet-who option", { hasText: "Brass lantern" }).count(), 1, "one thing, made once");
    assert.equal((await made(page)).length, 2);
    await page.click("#sheet-close");
  } },
  { name: "the Film step offers both sheets to an engine that takes a picture, and hides the choice for one that does not", async run({ page, assert }) {
    await page.click("#add-camera, #shoot-add-camera");
    await page.waitForSelector("#film-engine", { state: "attached" });
    const depth = await page.evaluate(() => [...document.querySelectorAll("#film-engine option")].map((o) => o.value).find((v) => /depth|ltx-control|vace-fal|control/i.test(v) && !/alibaba/.test(v)));
    await page.selectOption("#film-engine", depth);
    await page.waitForSelector("#film-sheet-box:not([hidden])", { state: "attached" });
    await page.waitForFunction(() => document.querySelectorAll("#film-sheet option").length === 3);
    await page.selectOption("#film-sheet", { label: "Brass lantern" });
    assert.match(await page.locator("#film-sheet-note").textContent(), /now the sheet of Brass lantern/);
    assert.equal(await page.evaluate(() => document.getElementById("film-depth-look").selectedOptions[0].textContent), "Reference sheet: Brass lantern");
  } },
  { name: "both sheets are still there after a reload of the saved world", async run({ page, assert }) {
    await page.click("#save");
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("#load", { state: "attached" });
    await page.click("#load");
    await page.waitForFunction(() => document.querySelector("#actions-cast .act-card"));
    await page.click("#actions-cast .act-card button[id^=act-sheet-]");
    await page.waitForSelector("#sheet-pictures li img");
    assert.ok(await pictures(page) >= 2);
    await page.selectOption("#sheet-who", "prop-1");
    await page.waitForFunction(() => document.querySelectorAll("#sheet-pictures li img").length === 1);
    await page.click("#sheet-close");
    assert.deepEqual(outside, []);
  } },
];


const ratio = (page) => page.evaluate(() => { const c = document.querySelector("#viewport canvas"); return c.width / c.clientWidth; });
const tile = async (page, url, level) => {
  await page.goto(`${url}?finish=${level}&tile=${level}`, { waitUntil: "load" });
  await page.waitForSelector("#starter-shoot", { state: "attached" });
  await page.click("#starter-shoot");
  await page.click("#multicam-open");
  await page.waitForFunction(() => Number(document.getElementById("multicam-view").dataset.draws) > 1);
  return page.evaluate(() => ({ look: document.getElementById("multicam-view").dataset.look ?? "", picture: document.querySelector("#multicam-tile-1 canvas").toDataURL() }));
};
const view = [
  { name: "the Multicam tiles are drawn with the Look the view has", async run({ page, url, assert }) {
    const plain = await tile(page, url, "plain"), good = await tile(page, url, "good");
    assert.equal(plain.look, "plain");
    assert.equal(good.look, "good");
    assert.ok(good.picture !== plain.picture, "the tile looks the same with and without the Look");
    await page.screenshot({ path: new URL("./out/p10-multicam.png", import.meta.url).pathname });
    await page.click("#multicam-close");
  } },
  { name: "after a browser zoom the view is drawn at the new pixel ratio", async run({ page, url, assert }) {
    await page.goto(`${url}?finish=plain&zoom=1`, { waitUntil: "load" });
    await page.waitForFunction(() => document.querySelector("#viewport canvas")?.dataset.draws > 1);
    assert.equal(Math.round(await ratio(page) * 100), 100);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 900, height: 500, deviceScaleFactor: 1.5, mobile: false });
    await page.waitForFunction(() => { const c = document.querySelector("#viewport canvas"); return Math.round((c.width / c.clientWidth) * 10) === 15; });
    await cdp.send("Emulation.clearDeviceMetricsOverride");
  } },
  { name: "the editor box cannot be scrolled, even by a script", async run({ page, assert }) {
    const top = await page.evaluate(() => {
      const box = document.getElementById("editor"), tall = document.createElement("div");
      tall.style.cssText = "position:absolute;top:0;width:10px;height:5000px"; box.append(tall);
      box.scrollTop = 400; const top = box.scrollTop; tall.remove(); return top;
    });
    assert.equal(top, 0);
  } },
];

const far = [
  { name: "the model with far copies loads the simplifier only when asked, and names the lighter copies", async run({ page, url, assert, responses }) {
    await page.goto(`${url}?finish=plain&far=1`, { waitUntil: "load" });
    await page.waitForSelector("#starter-shoot", { state: "attached" });
    await page.click("#nl-input");
    await page.fill("#nl-input", "add a tree");
    await page.press("#nl-input", "Enter");
    await page.waitForFunction(() => document.querySelector("#viewport").dataset.shapes > 0);
    assert.equal(responses.filter((r) => r.url.includes("meshoptimizer")).length, 0, "not loaded before it is asked for");
    const [file] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => document.getElementById("export-lod").click())]);
    assert.match(file.suggestedFilename(), /\.far-copies\.glb$/);
    const bytes = fs.readFileSync(await file.path());
    const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
    const names = json.meshes.map((m) => m.name);
    assert.ok(names.some((n) => n.endsWith("_LOD1")), names.join(" "));
    assert.equal(responses.filter((r) => r.url.includes("meshopt_simplifier.js")).length, 1);
    assert.match(await page.locator("#status").innerText(), /lighter far copies/);
  } },
];

await main([...sheets, ...view, ...far], { beforeGoto, screenshot: "p10-looks-sheets.png", timeout: 60000 });
