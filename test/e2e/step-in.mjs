// e2e for "Step in": walking further into a place made from ONE picture, with a STAND-IN bridge and no network. The place is made up here (a
// wall with a block in front of it) and comes in through the page's own One image start. Proves: the box shows only for such a place; a step
// counts the gaps; nothing is sent without the tick and one press sends exactly one picture; an answer that redrew the picture is refused;
// Throw away adds nothing; Keep opens a bigger place and keeps the first. No engine was run: this proves the page, not the painting.
import zlib from "node:zlib";
import path from "node:path";
import { main, OUT } from "./page.mjs";

const JOB = "00aa11bb22cc33dd", HOST = "https://me.stand-in.workers.dev/s/";
// A made-up .spz (version 2), y up, seen from 0,0,0 looking along -z: a wall 4 away that ends a little inside the view, and a block 2 away.
const SPZ = (() => {
  const pts = [];
  const plane = (x0, x1, y0, y1, z, gap, rgb) => { for (let x = x0; x <= x1; x += gap) for (let y = y0; y <= y1; y += gap) pts.push([x, y, z, rgb]); };
  plane(-3.4, 3.4, -1.9, 1.9, -4, 0.04, [180, 140, 90]);
  plane(-0.45, 0.45, -0.7, 0.5, -2, 0.02, [60, 120, 200]);
  const n = pts.length, head = Buffer.alloc(16), pos = Buffer.alloc(n * 9), col = Buffer.alloc(n * 3), scale = Buffer.alloc(n * 3);
  head.writeUInt32LE(0x5053474e, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(n, 8); head[13] = 12;
  pts.forEach(([x, y, z, rgb], i) => {
    [x, y, z].forEach((v, k) => pos.writeIntLE(Math.round(v * 4096), i * 9 + k * 3, 3));
    rgb.forEach((c, k) => { col[i * 3 + k] = Math.round(((c / 255 - 0.5) / 0.28209) * 0.15 * 255 + 127.5); });
    const s = z === -4 ? 0.035 : 0.018;
    for (let k = 0; k < 3; k++) scale[i * 3 + k] = Math.round((Math.log(s) + 10) * 16);
  });
  return { n, bytes: zlib.gzipSync(Buffer.concat([head, pos, Buffer.alloc(n, 255), col, scale, Buffer.alloc(n * 3, 128)])) };
})();
// A picture that has nothing to do with the view (64x36 green), for the answer that comes as a web link.
const PNG = (() => {
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); out.write(type, 4); data.copy(out, 8); out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length); return out; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(64, 0); ihdr.writeUInt32BE(36, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: 64 }, () => [30, 200, 60]).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(36).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
})();

const fakeBridge = ({ job, host, png }) => {
  window.__calls = []; window.__in = true; window.__keys = true; window.__answer = "paint"; let polls = 0;
  const fail = (status, data) => Object.assign(new Error(data.message || data.error), { status, code: data.error, data });
  // Paints every green pixel of the sent picture and leaves the rest as it was, which is what a good engine does.
  const paint = async (sent) => {
    const img = new Image(); img.src = sent; await img.decode();
    const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
    for (let i = 0; i < px.length; i += 4) if (window.__answer === "same") continue; else if (window.__answer === "redraw") { px[i] = 240; px[i + 1] = 30; px[i + 2] = 200; } else if (px[i + 1] > 150 && px[i] < 110 && px[i + 2] < 110) { px[i] = 120; px[i + 1] = 165; px[i + 2] = 110; }
    g.putImageData(d, 0, 0);
    return c.toDataURL("image/png");
  };
  const api = async (path, o = {}) => {
    const call = { method: o.method || "GET", path };
    if (typeof o.body === "string") call.body = JSON.parse(o.body);
    window.__calls.push(call);
    if (path === "/v1/effects/keys") return { services: [{ provider: "modalh3", connected: true }] };
    if (path === "/v1/effects/modal/scan") { polls = 0; return { job, state: "queued" }; }
    if (path === `/v1/effects/modal/scan/status/${job}`) { polls += 1; return { job, kind: "scan", swap: { state: polls < 2 ? "queued" : "done" } }; }
    if (path === `/v1/effects/modal/scan/save/${job}`) return { file: { url: `${host}place.spz`, name: "place.spz" } };
    if (path === "/v1/keys") return { providers: window.__keys ? [{ provider: "gemini", status: "active" }] : [] };
    if (path === "/v1/keys/free-only") { if (window.__free === "old") throw fail(404, { error: "not found" }); return { ok: true, pictures: window.__free !== "noplan", photoEdits: !!window.__free }; }
    if (path === "/v1/qwen/status") return { hasKey: window.__keys };
    if (path === "/v1/media") {
      if (window.__answer === "error") throw fail(429, { error: "quota", message: "Your Gemini key has no credit left." });
      return { url: await paint(call.body.images[0]), provider: call.body.freeOnly ? "builtin" : "gemini", model: "stand-in" };
    }
    if (path === "/v1/qwen/image") { window.__sent = call.body.images[0]; if (window.__hold) await new Promise((go) => { window.__go = go; }); return { url: window.__ali ? "https://dash.oss.aliyuncs.com/a.png?Expires=1&Signature=x" : `${host}other.png` }; }
    if (/^\/v1\/(me|usage)/.test(path)) return {};
    throw fail(404, { error: "not found" });
  };
  // The router's two readers of a web link: Alibaba's own, and the one for pictures from anywhere else.
  const apiRaw = async (path, o = {}) => {
    window.__reads = [...(window.__reads ?? []), path];
    if (window.__noRead) return new Response("{}", { status: 502 });
    if (path === "/v1/studio/fetch-image" && JSON.parse(o.body).url === `${host}other.png`) return new Response(Uint8Array.from(atob(png), (c) => c.charCodeAt(0)), { headers: { "content-type": "image/png" } });
    if (path.startsWith("/v1/qwen/proxy?url=https%3A%2F%2Fdash.oss.aliyuncs.com%2F")) { const u = await paint(window.__sent); return new Response(Uint8Array.from(atob(u.split(",")[1]), (c) => c.charCodeAt(0)), { headers: { "content-type": "image/png" } }); }
    return new Response("{}", { status: 404 });
  };
  const fake = { signedIn: () => window.__in, isPaid: () => true, api, apiRaw, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const outside = [];
const beforeGoto = async (page, srv) => {
  await page.addInitScript(fakeBridge, { job: JOB, host: HOST, png: PNG.toString("base64") });
  await page.route("**/*", async (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    const cors = { "access-control-allow-origin": "*" };
    if (u === `${HOST}place.spz`) return route.fulfill({ status: 200, contentType: "application/octet-stream", body: SPZ.bytes, headers: cors });
    if (u === `${HOST}other.png`) return route.fulfill({ status: 200, contentType: "image/png", body: PNG, headers: cors });
    outside.push(u); return route.abort();
  });
};

const state = (page, s) => page.waitForFunction((v) => document.getElementById("vm-step").dataset.state === v, s, { timeout: 90000 });
const says = (page, re, id = "vm-step-status") => page.waitForFunction(([r, i]) => new RegExp(r).test(document.getElementById(i).textContent), [re.source, id], { timeout: 90000 });
const paid = (page) => page.evaluate(() => window.__calls.filter((c) => c.path === "/v1/media" || c.path === "/v1/qwen/image"));
const points = async (page) => Number((await page.locator("#vm-info").innerText()).split(" points")[0].replace(/,/g, ""));
const holes = async (page) => Number(await page.getAttribute("#vm-step", "data-holes"));
const adds = async (page) => Number(await page.getAttribute("#vm-step", "data-adds"));
const eye = async (page) => { await page.evaluate(() => new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go)))); return (await page.getAttribute("#vm-view", "data-eye")).split(",").map(Number); };
const step = async (page, id) => { await page.click(`#vm-step-${id}`); await state(page, "idle"); };
const fill = async (page) => { await page.click("#vm-step-fill"); await state(page, "staged"); };
const send = async (page) => { await page.check("#vm-step-tick"); await page.click("#vm-step-send"); };
const force = (page, id) => page.evaluate((i) => { const b = document.getElementById(i); b.disabled = false; b.click(); }, id);
const openDialog = (page) => page.waitForSelector("#vm-step-dialog[open]", { timeout: 90000 });
const size = (page, w, h) => page.setViewportSize({ width: w, height: h });
// Software GL draws in proportion to the window, so the steps run in a small one and each picture to look at is taken at a real size.
const shot = async (page, name, h = 768) => { await size(page, 1366, h); await page.screenshot({ path: path.join(OUT, name) }); await size(page, 960, 640); };

const steps = [
  { name: "a place made from one picture gets the Step in box, with a description on every control", async run({ page, assert }) {
    await size(page, 960, 640);
    await page.evaluate(() => { location.hash = "#/view-maker"; });
    await page.waitForSelector("#route-view-maker #vm-canvas");
    assert.equal(await page.evaluate(() => document.getElementById("vm-step").hidden), true);
    await page.evaluate(() => { document.getElementById("vm-run").dataset.pollMs = "100"; });
    await page.click("#vm-tile-image");
    await page.evaluate(async () => {
      const c = document.createElement("canvas"); c.width = 640; c.height = 360; c.getContext("2d").fillRect(0, 0, 320, 360);
      const dt = new DataTransfer(); dt.items.add(new File([await new Promise((r) => c.toBlob(r, "image/png"))], "Kitchen.png", { type: "image/png" }));
      const i = document.getElementById("vm-image-file"); i.files = dt.files; i.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForSelector("#vm-image-view:not([hidden])");
    await page.click("#vm-make"); await page.waitForSelector("#vm-tick-row:not([hidden])");
    await page.check("#vm-tick"); await page.click("#vm-make");
    await page.waitForFunction(() => document.getElementById("vm-canvas").dataset.screen === "splat", null, { timeout: 90000 });
    await page.waitForSelector("#vm-step:not([hidden])");
    assert.equal(await points(page), SPZ.n);
    const tips = await page.$$eval("#vm-step :is(input, select, button, a), #vm-step-dialog :is(button, a)", (all) => all.map((n) => [n.id, n.dataset.tip ?? "", n.textContent.trim()]));
    assert.ok(tips.length >= 16, String(tips.length));
    for (const [id, tip, label] of tips) { const n = tip.split(/\s+/).filter(Boolean).length; assert.ok(n >= 3 && n <= 20 && tip.endsWith(".") && tip !== label, `${id}: "${tip}"`); }
    await shot(page, "step-1-opened.png");
  } },
  { name: "with the side bar open, the tool buttons never lie on the Step in panel, from 900 to 1600 wide and 600 to 1000 high", async run({ page, assert }) {
    const bad = [];
    // Real places have long names (the words they were made from), and the panel is full once a send is being set up: both are put in here.
    const was = await page.evaluate(() => {
      const name = document.getElementById("vm-name"), before = name.textContent;
      document.getElementById("vm-gl").style.display = "none";   // only boxes are measured, and drawing big views here is very slow
      const tall = document.createElement("div"); tall.id = "tall-for-test"; tall.style.cssText = "height:900px;flex:none"; document.getElementById("vm-step").append(tall);
      return before;
    });
    for (const title of [was, "A cosy old kitchen with a wooden table and a window (from a picture).spz", "A long narrow street market at night with paper lanterns, food stalls, wet cobbles and a red bicycle leaning on the wall (from words).spz"]) {
    await page.evaluate((t) => { document.getElementById("vm-name").textContent = t; }, title);
    for (const w of [900, 1000, 1100, 1200, 1280, 1366, 1440, 1600]) for (const h of [600, 700, 815, 900, 1000]) {
      await size(page, w, h);
      await page.evaluate(() => new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go))));
      const r = await page.evaluate(() => {
        const rect = (n) => n.getBoundingClientRect(), panel = rect(document.getElementById("vm-panel")), view = rect(document.getElementById("vm-canvas"));
        const over = [...document.querySelectorAll("#vm-tools > *, #vm-full")].filter((n) => { const a = rect(n); return a.width && a.left < panel.right && a.right > panel.left && a.top < panel.bottom && a.bottom > panel.top; }).map((n) => n.id || n.className);
        const head = document.querySelector("#vm-step h2") ?? document.querySelector("#vm-step > *"), h = rect(head);
        const at = document.elementFromPoint(h.left + h.width / 2, h.top + h.height / 2);
        return { over, seen: at === head || head.contains(at), inside: panel.top >= view.top && panel.bottom <= view.bottom + 0.5, tall: Math.round(panel.height), side: document.documentElement.dataset.sidebar ?? "open" };
      });
      assert.notEqual(r.side, "collapsed");
      if (r.over.length || !r.seen || !r.inside || r.tall < 150) bad.push(`${title.length} letters ${w}x${h}: over=[${r.over}] heading seen=${r.seen} inside=${r.inside} panel=${r.tall}`);
    }
    }
    await page.evaluate((t) => { document.getElementById("vm-name").textContent = t; document.getElementById("tall-for-test").remove(); document.getElementById("vm-gl").style.display = ""; }, was);
    await size(page, 1280, 815);
    await page.evaluate(() => { document.getElementById("vm-name").textContent = "A cosy old kitchen with a wooden table and a window (from a picture).spz"; });
    await page.screenshot({ path: path.join(OUT, "step-panel-1280x815.png") });
    await page.evaluate((t) => { document.getElementById("vm-name").textContent = t; }, was);
    await size(page, 960, 640);
    assert.deepEqual(bad, []);
  } },
  { name: "a step forward moves the eye and counts the gaps; nothing is sent", async run({ page, assert }) {
    const from = await eye(page);
    await step(page, "forward");
    const to = await eye(page);
    assert.ok(to[2] < from[2] - 0.15, `forward went from ${from} to ${to}`);
    await step(page, "left");
    assert.ok((await eye(page))[0] < to[0] - 0.15);
    await step(page, "left");   // the picture fills the view through its own lens, so the wall's end comes into view only from further to the side
    assert.ok((await holes(page)) > 1000, "gaps at the side of the wall");
    assert.match(await page.locator("#vm-step-gap").innerText(), /of the view is missing/);
    assert.equal((await paid(page)).length, 0);
  } },
  { name: "signed out, and with no engine connected, one plain line and no price", async run({ page, assert }) {
    await page.evaluate(() => { window.__in = false; });
    await page.click("#vm-step-fill");
    await says(page, /^Please sign in to Syok AI first/);
    assert.equal(await page.isVisible("#vm-step-signin"), true);
    assert.equal(await page.isHidden("#vm-step-ask"), true);
    await page.evaluate(() => { window.__in = true; window.__keys = false; });
    await page.click("#vm-step-fill");
    await says(page, /^No picture engine can be used\..*add a picture key/);
    assert.equal(await page.isHidden("#vm-step-ask"), true);
    await page.evaluate(() => { window.__free = "noplan"; });
    await page.click("#vm-step-fill");
    await says(page, /needs a paid Syok plan or free trial/);
    assert.equal(await page.isHidden("#vm-step-ask"), true);
    await page.evaluate(() => { window.__free = "old"; });   // a router that does not know the question is never offered the free one
    await page.evaluate(() => { window.__keys = true; });
    assert.equal((await paid(page)).length, 0);
  } },
  { name: "the free photo editor comes first: no price, no tick, one press, and no key of the person's is offered to the router", async run({ page, assert }) {
    const n = await points(page), all = () => page.evaluate(() => window.__calls.filter((c) => c.path === "/v1/media" || c.path === "/v1/qwen/image"));
    await page.evaluate(() => { window.__free = true; });
    await fill(page);
    assert.equal(await page.inputValue("#vm-step-engine"), "free");
    assert.match(await page.innerText("#vm-step-estimate"), /^Free\. No key of yours is used/);
    assert.equal(await page.isHidden("#vm-step-tick"), true); assert.equal(await page.locator("#vm-step-send").isDisabled(), false);
    assert.equal((await all()).length, 0, "choosing it sends nothing");
    await shot(page, "step-2b-free.png");
    await page.selectOption("#vm-step-engine", "providers");
    assert.equal(await page.isVisible("#vm-step-tick"), true); assert.equal(await page.locator("#vm-step-send").isDisabled(), true);
    assert.match(await page.innerText("#vm-step-estimate"), /then the free photo editor if none of them can/);
    await page.selectOption("#vm-step-engine", "free");
    await page.click("#vm-step-send"); await openDialog(page);
    const sent = await all();
    assert.equal(sent.length, 3, "one press: three free tries");
    assert.ok(sent.every((c) => c.body.freeOnly === true && !("chatKeys" in c.body)));
    const [w, h] = await page.evaluate(async (src) => { const i = new Image(); i.src = src; await i.decode(); return [i.naturalWidth, i.naturalHeight]; }, sent[0].body.lite[0]);
    assert.ok(w < 512 && h < 512 && Math.abs(w / h - 16 / 9) < 0.01, `${w} x ${h}`);
    assert.match(await page.innerText("#vm-step-dialog"), /painted by AI \(Built-in Cloudflare AI\)/);
    await page.click("#vm-step-toss");
    assert.doesNotMatch(await page.innerText("#vm-step"), /may still charge/);
    assert.equal(await points(page), n);
    await page.evaluate(() => { window.__free = false; window.__calls.length = 0; });
  } },
  { name: "the estimate needs the tick; moving or changing the engine takes it away", async run({ page, assert }) {
    await fill(page);
    assert.match(await page.locator("#vm-step-estimate").innerText(), /price not known to this page.*Gemini/);
    assert.deepEqual(await page.$$eval("#vm-step-engine option", (o) => o.map((x) => x.value)), ["free", "providers", "alibaba"]);
    assert.equal(await page.$eval("#vm-step-engine option[value=free]", (o) => o.disabled), true, "this router did not promise a free one");
    assert.equal(await page.isChecked("#vm-step-tick"), false);
    assert.equal(await page.locator("#vm-step-send").isDisabled(), true);
    await size(page, 1366, 768);
    const panel = await page.locator("#vm-panel").boundingBox(), at = await page.locator("#vm-step-send").boundingBox();
    assert.ok(at.y >= panel.y && at.y + at.height <= panel.y + panel.height, "Send is in view without scrolling by hand");
    await page.mouse.move(5, 5);
    await shot(page, "step-2-estimate.png");
    await size(page, 1366, 700);
    await page.locator("#vm-step-send").scrollIntoViewIfNeeded();
    await shot(page, "step-3-estimate-700.png", 700);
    await force(page, "vm-step-send");
    assert.equal((await paid(page)).length, 0, "no tick, no send");
    await page.check("#vm-step-tick");
    await page.selectOption("#vm-step-engine", "alibaba");
    assert.equal(await page.isChecked("#vm-step-tick"), false, "a new engine needs a new tick");
    assert.match(await page.locator("#vm-step-estimate").innerText(), /US\$0\.035/);
    await page.check("#vm-step-tick");
    await page.locator("#vm-view").focus();
    await page.keyboard.down("s"); await state(page, "idle"); await page.keyboard.up("s");
    assert.equal(await page.isHidden("#vm-step-ask"), true, "flying takes the cost away");
    await says(page, /Nothing was sent/);
    await fill(page);
    await page.click("#vm-step-turn-left"); await state(page, "idle");
    assert.equal(await page.isHidden("#vm-step-ask"), true, "a step takes the cost away");
    await step(page, "turn-right");
    assert.equal((await paid(page)).length, 0);
  } },
  { name: "a refused send says why and adds nothing; it is not tried again", async run({ page, assert }) {
    const n = await points(page);
    await page.evaluate(() => { window.__answer = "error"; });
    await fill(page); await page.selectOption("#vm-step-engine", "providers"); await send(page);
    await says(page, /no credit left.*Nothing was added, and nothing more was sent/);
    await page.waitForTimeout(500);
    assert.equal((await paid(page)).length, 1);
    assert.equal(await points(page), n);
    // the other connected engine is offered at once, with its price, and nothing goes out without a new tick and press
    await says(page, /Alibaba qwen-image-2\.0 .*is chosen now instead/);
    assert.equal(await page.inputValue("#vm-step-engine"), "alibaba");
    assert.match(await page.innerText("#vm-step"), /US\$0\.035/);
    assert.equal(await page.isChecked("#vm-step-tick"), false); assert.equal(await page.locator("#vm-step-send").isDisabled(), true);
    await shot(page, "step-3b-other-engine.png");
    await force(page, "vm-step-send"); await page.waitForTimeout(300);
    assert.equal((await paid(page)).length, 1);
    await step(page, "left"); await step(page, "right");   // moving takes the offer away
    await fill(page); assert.equal(await page.inputValue("#vm-step-engine"), "alibaba", "the engine that said no is not chosen first again");
    await step(page, "left"); await step(page, "right");
  } },
  { name: "an answer that redrew the picture is not used (data picture, and a web link)", async run({ page, assert }) {
    const n = await points(page);
    await page.evaluate(() => { window.__answer = "redraw"; });
    await fill(page); await page.selectOption("#vm-step-engine", "providers"); await send(page);
    await says(page, /drew a different picture.*nothing was added/);
    assert.equal(await page.isHidden("#vm-step-show"), true);
    await page.click("#vm-step-refused"); await openDialog(page);
    assert.equal(await page.isHidden("#vm-step-keep"), true);
    await shot(page, "step-4-refused.png");
    await page.click("#vm-step-later");
    await fill(page); await page.selectOption("#vm-step-engine", "alibaba"); await send(page);
    await says(page, /drew a different picture.*nothing was added/);
    assert.deepEqual(await page.evaluate(() => window.__reads), ["/v1/studio/fetch-image"], "a web link is read through the person's own router");
    assert.equal(await page.isVisible("#vm-step-refused"), true); assert.equal(await page.isHidden("#vm-step-link"), true);
    assert.equal((await paid(page)).length, 3);
    await page.evaluate(() => { window.__answer = "same"; });
    await fill(page); await page.selectOption("#vm-step-engine", "providers"); await send(page);
    await says(page, /gaps still empty, so nothing was added/);
    assert.equal((await paid(page)).length, 4);
    assert.equal(await points(page), n);
  } },
  { name: "a finished picture is never lost: a link that cannot be read is read again for free, and closing or leaving keeps it", async run({ page, assert }) {
    const n = await points(page), dialog = () => page.evaluate(() => document.getElementById("vm-step-dialog").open);
    await page.evaluate(() => { window.__answer = "paint"; window.__ali = true; window.__noRead = true; });
    await fill(page); await page.selectOption("#vm-step-engine", "alibaba"); await send(page);
    await says(page, /could not be fetched.*costs nothing/);
    assert.equal(await page.locator("#vm-step-fill").isDisabled(), true, "no second paid picture while this one waits");
    assert.match(await page.getAttribute("#vm-step-link", "href"), /^https:\/\/dash\.oss\.aliyuncs\.com/);
    await page.evaluate(() => { window.__noRead = false; });
    await page.click("#vm-step-again"); await openDialog(page);
    assert.equal((await paid(page)).length, 5);
    assert.equal(await page.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }), true, "the browser asks before the page is left");
    await page.click("#vm-step-later");
    await page.click("#vm-close");   // the place is closed with the picture undecided
    await says(page, /kept until you leave Open World/, "vm-status");
    await page.click("#vm-made-0"); await page.waitForSelector("#vm-step:not([hidden])");
    assert.equal(await page.isVisible("#vm-step-show"), true, "it is still there");
    await page.click("#vm-step-show"); await openDialog(page); await page.click("#vm-step-toss");
    // closed, reopened and left for another page while the picture is being made
    await page.evaluate(() => { window.__hold = true; });
    await step(page, "left"); await step(page, "left"); await fill(page); await page.selectOption("#vm-step-engine", "alibaba"); await send(page);
    await page.waitForFunction(() => window.__go);
    await page.click("#vm-close"); await page.click("#vm-made-0"); await page.waitForSelector("#vm-step:not([hidden])");
    assert.equal(await page.getAttribute("#vm-step", "data-state"), "send", "the picture on its way still counts");
    assert.equal(await page.locator("#vm-step-fill").isDisabled(), true);
    await page.evaluate(() => { location.hash = "#/library"; }); await page.waitForFunction(() => document.getElementById("route-view-maker").hidden);
    await page.evaluate(() => { window.__hold = false; window.__go(); });
    await page.waitForFunction(() => document.getElementById("vm-step").dataset.state === "result", null, { timeout: 90000 });
    assert.equal(await dialog(), false, "nothing opens in front of another page");
    await page.evaluate(() => { location.hash = "#/view-maker"; });
    await page.click("#vm-step-show"); await openDialog(page); await page.click("#vm-step-toss");
    assert.equal((await paid(page)).length, 6);
    assert.equal(await points(page), n);
  } },
  { name: "one press sends one picture; before and after are shown; Throw away adds nothing", async run({ page, assert }) {
    const n = await points(page);
    await page.evaluate(() => { window.__answer = "paint"; });
    await step(page, "left"); await step(page, "left");   // the place was reopened, which starts where the picture was taken
    await fill(page); await page.selectOption("#vm-step-engine", "providers"); await send(page);
    await force(page, "vm-step-send");
    await openDialog(page);
    const all = await paid(page), body = all.at(-1).body;
    assert.equal(all.length, 7, "exactly one more send");
    assert.equal(body.kind, "image"); assert.equal(body.images.length, 1); assert.match(body.images[0], /^data:image\/jpeg/); assert.match(body.prompt, /bright green/i);
    for (const id of ["vm-step-before", "vm-step-after"]) assert.deepEqual(await page.evaluate((i) => { const n = document.getElementById(i); return [n.naturalWidth, n.naturalHeight]; }, id), [1280, 720]);
    await shot(page, "step-5-before-after.png");
    await shot(page, "step-6-before-after-700.png", 700);
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#vm-step-save")]);
    assert.match(download.suggestedFilename(), /Kitchen.*painted\.png$/);
    await page.click("#vm-step-later");
    assert.equal(await page.locator("#vm-step-fill").isDisabled(), true, "a paid picture is waiting");
    await page.click("#vm-step-show"); await openDialog(page);
    await page.click("#vm-step-toss");
    await says(page, /Thrown away\. Nothing was added/);
    assert.equal(await points(page), n);
    assert.equal((await page.$$("#vm-made li")).length, 1);
  } },
  { name: "Keep adds the painted points, opens the bigger place at the same spot and keeps the first one", async run({ page, assert }) {
    // back to where the picture was taken and a little to the side: the gaps a person would fill first
    await page.click("#vm-close"); await page.click("#vm-made-0"); await page.waitForSelector("#vm-step:not([hidden])");
    await step(page, "left"); await step(page, "left");
    const n = await points(page), at = await eye(page);
    await fill(page); const gaps = await holes(page), more = await adds(page); assert.ok(more >= gaps); await send(page); await openDialog(page);
    await page.click("#vm-step-keep");
    await says(page, /^Kept\. The bigger place is open/);
    await page.waitForFunction(() => /stepped in\.spz/.test(document.getElementById("vm-name").textContent));
    assert.equal(await points(page), n + more);
    assert.match(await page.locator("#vm-info").innerText(), /added by Step in/);
    assert.ok((await eye(page)).every((v, i) => Math.abs(v - at[i]) < 0.01), "same spot");
    assert.equal(await page.isVisible("#vm-step"), true, "it can be done again from here");
    await page.click("#vm-step-fill");
    await page.waitForFunction(() => ["idle", "staged"].includes(document.getElementById("vm-step").dataset.state) && document.getElementById("vm-step").dataset.holes !== "");
    assert.ok((await holes(page)) < gaps / 4, `the gaps are filled: ${await holes(page)} left of ${gaps}`);
    await shot(page, "step-7-kept.png");
  } },
  { name: "a second step from the new spot works: more gaps, one more picture, Keep adds again", async run({ page, assert }) {
    const n = await points(page), sends = (await paid(page)).length;
    await step(page, "left");
    assert.match(await page.locator("#vm-step-gap").innerText(), /of the view is missing/);
    await fill(page); const gaps = await holes(page), more = await adds(page); assert.ok(more >= gaps); await send(page); await openDialog(page);
    assert.equal((await paid(page)).length, sends + 1);
    await page.click("#vm-step-keep");
    await says(page, /^Kept\. The bigger place is open/);
    await page.waitForFunction(() => /stepped in 2\.spz/.test(document.getElementById("vm-name").textContent));
    assert.equal(await points(page), n + more);
  } },
  { name: "both places are under Places you made; the box is there when one is reopened and absent for a file from disk", async run({ page, assert }) {
    await page.click("#vm-close");
    assert.equal(await page.evaluate(() => document.getElementById("vm-step").hidden), true);
    const names = await page.$$eval("#vm-made li span", (all) => all.map((x) => x.textContent));
    assert.deepEqual(names, ["Kitchen (from a picture), stepped in 2", "Kitchen (from a picture), stepped in", "Kitchen (from a picture)"]);
    await page.click("#vm-made-2");
    await page.waitForSelector("#vm-step:not([hidden])");
    assert.equal(await points(page), SPZ.n);
    await page.click("#vm-close");
    await page.locator("#vm-file").setInputFiles({ name: "from-disk.spz", mimeType: "application/octet-stream", buffer: SPZ.bytes });
    await page.waitForFunction(() => document.getElementById("vm-name").textContent === "from-disk.spz", null, { timeout: 60000 });
    assert.equal(await page.isHidden("#vm-step"), true);
    assert.deepEqual(outside, []);
  } },
];
for (const s of steps) { const run = s.run; s.run = async (a) => { const t = Date.now(); try { await run(a); } finally { console.log(`     ${((Date.now() - t) / 1000).toFixed(0)} s`); } }; }
await main(steps, { beforeGoto, screenshot: "step-in.png", timeout: 90000 });
