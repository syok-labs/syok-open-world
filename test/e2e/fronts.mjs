// e2e: the drawing of the building fronts, on the recorded Petaling Street box (test/fixtures/map/shops14-12820-8048.mvt, the map hosts answered
// from disk; the terrain tile is the recorded one of central Kuala Lumpur). The windows and shops are painted with no shader trouble and no program
// for each building, the box takes them away and brings them back, the real parts come near the camera and follow it, a selected building is the
// selection colour, lit windows show at night, and the plain level paints them without asking for the parts.
import fs from "node:fs"; import { fileURLToPath } from "node:url"; import path from "node:path";
import { main } from "./page.mjs";
import { worldFronts } from "../../src/frontscene.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => fs.readFileSync(path.join(here, "../fixtures/map", f));
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET" };
const unexpected = [], asked = [], warnings = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function beforeGoto(page, srv) {
  page.on("console", (m) => { if (m.type() === "warning" && /shader|program|THREE\.|GL_INVALID/i.test(m.text()) && !/GPU stall|ReadPixels/i.test(m.text())) warnings.push(m.text().slice(0, 300)); });
  page.on("request", (r) => asked.push(r.url()));
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  const serve = (host, answer) => page.route(`https://${host}/**`, (route) => answer(route, new URL(route.request().url())));
  const ok = (route, contentType, body) => route.fulfill({ status: 200, headers: CORS, contentType, body });
  await serve("tiles.openfreemap.org", (route, u) => {
    if (u.pathname === "/planet") return ok(route, "application/json", fx("tilejson.json"));
    return ok(route, "application/vnd.mapbox-vector-tile", /\/14\/12820\/8048\.pbf$/.test(u.pathname) ? fx("shops14-12820-8048.mvt") : Buffer.alloc(0));
  });
  await serve("tiles.mapterhorn.com", (route) => ok(route, "image/webp", fx("t12-3204-2012.webp")));
}

const ready = (page) => page.waitForFunction(() => window.SyokOpenWorldFinishTest && /^Ready\./.test(document.getElementById("status").textContent));
async function load(page, side) {
  await page.evaluate((s) => {
    const put = (id, v) => { const n = document.getElementById(id); n.value = v; n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); };
    document.getElementById("area-status").dataset.state = "";
    put("area-lat", 3.144); put("area-lon", 101.6977); put("area-side", s); document.getElementById("area-load").click();
  }, side);
  await page.waitForFunction(() => ["done", "error"].includes(document.getElementById("area-status").dataset.state), null, { timeout: 90000 });
  assert_(await page.getAttribute("#area-status", "data-state") === "done", await page.textContent("#area-status"));
}
function assert_(ok, why) { if (!ok) throw new Error(why); }
async function savedWorld(page) {
  await page.evaluate(() => document.getElementById("save").click());
  await page.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent), null, { timeout: 60000 });
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
}
// A spot in the street in front of the widest shop front that has room before it: where to stand and what to look at.
function inFrontOfAShop(world) {
  const fronts = worldFronts(world), found = [];
  for (const f of fronts.list) for (const w of f.walls) if (w.street && w.free > 4 && w.bays.filter((b) => b.shop).length >= 2 && f.top - f.base > 5) found.push({ f, w });
  found.sort((a, b) => b.w.len - a.w.len || (a.f.id < b.f.id ? -1 : 1));
  const { f, w } = found[0], e = w.edges[Math.floor(w.edges.length / 2)], mid = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2], far = Math.min(w.free + 2.5, 11);
  return { from: [mid[0] + e.n[0] * far, f.base + 1.7, mid[1] + e.n[1] * far], to: [mid[0], f.base + 3, mid[1]], id: f.id };
}
const look = (page, view, wait = 1500) => page.evaluate(([a, b]) => window.SyokOpenWorldFinishTest.look(a, b), [view.from, view.to]).then(() => sleep(wait));
// The middle of the 3D view, away from the panels, as a PNG.
async function picture(page) {
  await page.mouse.move(2, 2);
  const r = await page.locator("#viewport canvas").first().boundingBox();
  return (await page.screenshot({ clip: { x: Math.round(r.x + r.width * 0.3), y: Math.round(r.y + r.height * 0.25), width: Math.round(r.width * 0.4), height: Math.round(r.height * 0.5) } })).toString("base64");
}
// Two pictures of one size: the share of pixels that differ clearly, and how bright each one is (a sorted list of lightness, 0..255).
const compare = (page, a, b) => page.evaluate(async ([x, y]) => {
  const pixels = async (png) => { const img = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: "image/png" })); const c = new OffscreenCanvas(img.width, img.height), g = c.getContext("2d"); g.drawImage(img, 0, 0); return g.getImageData(0, 0, img.width, img.height).data; };
  const p = await pixels(x), q = await pixels(y);
  let changed = 0;
  const light = (d) => { const out = new Float32Array(d.length / 4); for (let i = 0; i < d.length; i += 4) out[i / 4] = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; return out.sort(); };
  for (let i = 0; i < p.length; i += 4) if (Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) > 24) changed++;
  const at = (l, k) => l[Math.floor((l.length - 1) * k)], A = light(p), B = light(q);
  return { changed: changed / (p.length / 4), median: at(A, 0.5), top: at(A, 0.98), otherMedian: at(B, 0.5), otherTop: at(B, 0.98) };
}, [a, b]);
const drawn = (page) => page.evaluate(() => {
  const all = window.SyokOpenWorldFinishTest.objects(), rig = all.find((o) => o.userData.frontParts);
  return { buildings: all.filter((o) => o.userData.footing && o.userData.id).length, painted: all.filter((o) => o.geometry?.attributes?.frontUv).length,
    parts: rig?.userData.frontParts ?? null,
    where: rig ? rig.children.filter((m) => m.visible).map((m) => `${m.count} ${Array.from(m.instanceMatrix.array.slice(12, 15), (v) => v.toFixed(1)).join()}`).join(";") : "" };
});
const programs = (page) => page.evaluate(() => window.SyokOpenWorldFinishTest.programs());
// The programs of a newly loaded place once nothing new comes any more. About a second after a new scene is drawn the page builds the programs of the
// lamps' other state ahead of time and then notes it in data-warmed (site/editor/editor.js); on a slow machine that is many seconds after the load.
// `before`: that note before the load. This only reads: a picture asked for here would put the building ahead off again and again.
const warmed = (page) => page.evaluate(() => document.getElementById("viewport").dataset.warmed ?? null);
async function settledPrograms(page, before) {
  await page.waitForFunction((w) => { const v = document.getElementById("viewport").dataset.warmed; return v !== undefined && v !== w; }, before, { timeout: 90000 });
  let last = [], note = null, same = 0;
  for (let i = 0; i < 120 && same < 8; i++) {
    const now = await programs(page), at = await warmed(page);
    same = now.length === last.length && at === note ? same + 1 : 0; last = now; note = at;
    await sleep(500);
  }
  assert_(same >= 8, `the number of programs never came to rest: ${last.length}`);
  return last;
}
const setBox = (page, on) => page.evaluate((v) => { const n = document.getElementById("fronts-on"); if (n.checked !== v) n.click(); }, on);
async function hour(page, h) { await page.evaluate((v) => { const n = document.getElementById("sky-hour"); n.value = v; n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); }, String(h)); }

let view = null, world = null, few = 0, withFronts = null;
const steps = [
  { name: "a small box, then the whole street: every building is painted and no program is built for each one", async run({ page, assert }) {
    await ready(page);
    // the world the page opens with is drawn and its programs are built first: Undo below goes back to it, so they belong to both counts
    await page.waitForFunction(() => document.getElementById("viewport").dataset.warmed !== undefined, null, { timeout: 90000 });
    let note = await warmed(page);
    await load(page, 120);
    few = await settledPrograms(page, note);
    const small = await drawn(page);
    await page.evaluate(() => document.getElementById("undo").click());
    note = await warmed(page);
    await load(page, 300);
    world = await savedWorld(page);
    view = inFrontOfAShop(world);
    await look(page, view, 2500);
    const many = await settledPrograms(page, note), big = await drawn(page);
    const count = (list, word) => list.filter((p) => p.includes(word)).length, others = (list) => list.filter((p) => !/front-kit|fronts/.test(p)).length;
    console.log(`  ${small.painted} then ${big.painted} buildings painted, ${few.length} then ${many.length} programs (painting: ${count(few, "fronts")} then ${count(many, "fronts")})`);
    assert.ok(small.painted > 3 && big.painted > small.painted * 3);
    assert.equal(big.painted, world.layers.build.items.filter((i) => i.kind === "extrusion").length);
    assert.equal(count(few, "fronts"), 1);
    assert.equal(count(many, "fronts"), 1, "one program paints every building");
    assert.ok(count(many, "front-kit") <= 4, "one for each kind of surface of the parts");
    const fresh = many.map((p) => p.split("#")[0]).filter((p) => !few.some((q) => q.startsWith(`${p}#`)));
    assert.ok(others(many) <= others(few) + 1, `${others(few)} -> ${others(many)} (the larger box may add one of the ground); new: ${[...new Set(fresh)].join(" ").slice(0, 600)}`);
  } },
  { name: "the real parts arrive near the camera, within their budget, and follow it", async run({ page, assert }) {
    await page.waitForFunction(() => window.SyokOpenWorldFinishTest.objects().some((o) => o.userData.frontParts?.buildings > 0), null, { timeout: 60000 });
    withFronts = await drawn(page);
    console.log(`  parts: ${JSON.stringify(withFronts.parts)}`);
    assert.ok(withFronts.parts.buildings > 0 && withFronts.parts.parts > 0);
    assert.ok(withFronts.parts.triangles > 0 && withFronts.parts.triangles <= 90000);
    assert.equal(asked.filter((u) => u.endsWith("/fronts/parts.bin")).length, 1);
    await look(page, { from: view.from.map((v, i) => v + [100, 0, 0][i]), to: view.to.map((v, i) => v + [100, 0, 0][i]) });
    const moved = await drawn(page);
    assert.notEqual(moved.where, withFronts.where);
    await look(page, view);
  } },
  { name: "in front of a shop the box changes the picture strongly, on again it is the same picture, and Undo takes the switch back", async run({ page, assert }) {
    const on = await picture(page);
    await setBox(page, false);
    await sleep(2000);
    const off = await picture(page), plainBlocks = await drawn(page);
    assert.equal(plainBlocks.painted, 0); assert.equal(plainBlocks.parts, null);
    assert.equal((await savedWorld(page)).fronts, false);
    await setBox(page, true);
    await sleep(2500);
    const again = await picture(page);
    const changed = (await compare(page, on, off)).changed, same = (await compare(page, on, again)).changed;
    console.log(`  pixels changed: box off ${(changed * 100).toFixed(1)}%, on again ${(same * 100).toFixed(2)}%`);
    assert.ok(changed > 0.25, `${changed}`);
    assert.ok(same < 0.02, `${same}`);
    await setBox(page, false);
    await page.evaluate(() => document.getElementById("undo").click());
    await page.waitForFunction(() => document.getElementById("fronts-on").checked);
    assert.equal("fronts" in (await savedWorld(page)), false);
  } },
  { name: "a clicked building takes the selection colour, and its front comes back after", async run({ page, assert }) {
    await look(page, view, 2000);
    const state = () => page.evaluate(() => window.SyokOpenWorldFinishTest.objects().filter((o) => o.userData.footing && o.userData.id).map((o) => ({ id: o.userData.id, painted: !!o.geometry.attributes.frontUv, colour: [].concat(o.material)[0].color.getHexString() })));
    const r = await page.locator("#viewport canvas").first().boundingBox();
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await page.waitForFunction(() => window.SyokOpenWorldFinishTest.objects().some((o) => o.userData.id && o.userData.footing && !o.geometry.attributes.frontUv), null, { timeout: 30000 });
    const picked = (await state()).filter((b) => !b.painted);
    assert.equal(picked.length, 1);
    assert.equal(picked[0].colour, "ff2d55");
    await look(page, { from: view.from, to: [view.from[0], view.from[1] + 100, view.from[2] + 1] }, 1000);
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);   // the sky: nothing selected
    await page.waitForFunction(() => window.SyokOpenWorldFinishTest.objects().filter((o) => o.userData.footing && o.userData.id).every((o) => o.geometry.attributes.frontUv), null, { timeout: 30000 });
    assert.equal((await state()).find((b) => b.id === picked[0].id).painted, true);
  } },
  { name: "at night lit windows and shops stand out from the wall around them", async run({ page, assert }) {
    await look(page, view, 500);
    await hour(page, 22);
    await sleep(2500);
    const on = await picture(page);
    await setBox(page, false);
    await sleep(2000);
    const off = await picture(page);
    const c = await compare(page, on, off);
    console.log(`  night lightness: with fronts middle ${c.median.toFixed(0)}, brightest ${c.top.toFixed(0)}; plain blocks ${c.otherMedian.toFixed(0)}, ${c.otherTop.toFixed(0)}`);
    assert.ok(c.top > c.median + 50, "lit places are much lighter than the wall");
    assert.ok(c.top > c.otherTop + 30, "plain blocks have no such places");
    await setBox(page, true);
    await hour(page, 12);
  } },
  { name: "at the plain level the windows are still painted, and the parts are not asked for", async run({ page, assert }) {
    await page.evaluate(() => localStorage.removeItem("syok-open-world:syok-open-world-project"));
    await page.goto(page.url().replace("finish=good", "finish=plain").replace(/#.*$/, ""), { waitUntil: "load" });
    await ready(page);
    const before = asked.length;
    if (!(await drawn(page)).buildings) await load(page, 300);
    await look(page, view, 2500);
    const on = await picture(page), state = await drawn(page);
    assert.ok(state.painted > 100); assert.equal(state.parts, null);
    await setBox(page, false);
    await sleep(2000);
    const changed = (await compare(page, on, await picture(page))).changed;
    console.log(`  plain level, pixels changed by the box: ${(changed * 100).toFixed(1)}%`);
    assert.ok(changed > 0.15, `${changed}`);
    assert.equal(asked.slice(before).filter((u) => /\/fronts\/parts\./.test(u)).length, 0);
    assert.deepEqual(warnings, []);
    assert.deepEqual(unexpected, []);
  } },
];
main(steps, { path: "?finish=good&finish-test=1", screenshot: "fronts.png", beforeGoto, timeout: 120000 });
