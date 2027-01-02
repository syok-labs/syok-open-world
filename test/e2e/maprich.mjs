// e2e: "Load this area" with water, parks, trees and pavements, on the recorded tiles of central Kuala Lumpur that keep those layers
// (test/fixtures/map/rich14-*.mvt), the map hosts answered from disk. Checks what is loaded and drawn, one Undo step, the box switched off,
// and takes pictures from above and at eye height into test/e2e/out/.
import fs from "node:fs"; import { fileURLToPath } from "node:url"; import path from "node:path";
import { main } from "./page.mjs";
import { decodeArea } from "../../src/mapitems.mjs";
import { ringArea } from "../../src/areamesh.mjs";
import { saveWorld, loadWorld } from "../../src/world.mjs";
import { worldToFragment } from "../../src/share.mjs";
import { groundHeight } from "../../src/walkgrid.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => fs.readFileSync(path.join(here, "../fixtures/map", f));
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET" };
const unexpected = [], log = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function beforeGoto(page, srv) {
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  const serve = (host, answer) => page.route(`https://${host}/**`, (route) => { const u = new URL(route.request().url()); log.push(host + u.pathname); return answer(route, u); });
  const ok = (route, contentType, body) => route.fulfill({ status: 200, headers: CORS, contentType, body });
  await serve("tiles.openfreemap.org", (route, u) => {
    if (u.pathname === "/planet") return ok(route, "application/json", fx("tilejson.json"));
    return ok(route, "application/vnd.mapbox-vector-tile", fx(`rich14-12819-${/(\d+)\.pbf$/.exec(u.pathname)[1]}.mvt`));
  });
  await serve("tiles.mapterhorn.com", (route) => ok(route, "image/webp", fx("t12-3204-2012.webp")));
}

const hook = (page, fn, arg) => page.evaluate(fn, arg);
const shapes = (page) => page.evaluate(() => Number(document.getElementById("viewport").dataset.shapes));
const status = (page) => page.innerText("#area-status");
async function press(page) { await page.click("#area-load"); await page.waitForFunction(() => ["done", "error"].includes(document.getElementById("area-status").dataset.state), null, { timeout: 90000 }); }
async function savedWorld(page) {
  await page.click("#save");
  await page.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent), null, { timeout: 60000 }).catch(async (e) => { throw new Error(`not saved: ${await page.innerText("#status")}`); });
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
}
async function picture(page, name, from, to) {
  await hook(page, ([f, t]) => window.SyokOpenWorldFinishTest.look(f, t), [from, to]);
  await sleep(2500);
  await page.locator("#viewport").screenshot({ path: path.join(here, "out", name) });
}
let empty = 0, world = null;

const steps = [
  { name: "the choice is there, on by default, with a tip", async run({ page, assert }) {
    await page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
    assert.equal(await page.isChecked("#area-surroundings"), true);
    const tip = await page.getAttribute("#area-surroundings", "data-tip"), words = tip.split(/\s+/).length;
    assert.ok(words >= 3 && words <= 20, tip);
    empty = await shapes(page);
  } },
  { name: "Load this area adds water, green, trees and pavements, says so, and asks for nothing new", async run({ page, assert }) {
    const t0 = Date.now();
    await press(page);
    assert.equal(await page.locator("#area-status").getAttribute("data-state"), "done", await status(page));
    console.log(`  load with surroundings: ${Date.now() - t0} ms; ${await status(page)}`);
    assert.match(await status(page), /Also added: \d+ water surfaces?, .*\d+ trees, pavements along \d+ road pieces/);
    assert.match(await status(page), /pitched roof, which is our guess/);
    assert.equal(log.length, 4, log.join(" ")); assert.deepEqual(unexpected, []);
    world = await savedWorld(page);
    const ground = world.layers.ground.items, build = world.layers.build.items;
    for (const cover of ["water", "grass", "wood", "pavement"]) assert.ok(ground.some((i) => i.kind === "area" && i.cover === cover), cover);
    assert.ok(build.filter((i) => i.kind === "tree").length > 50);
    assert.equal(build.filter((i) => i.kind === "extrusion").length, 50);   // updated from 43: two long outlines with a street running through them are roofs on posts now, in 7 and 2 pieces
    assert.equal(build.filter((i) => i.kind === "extrusion" && i.bottom && i.y1 - i.y0 < 1).length, 9);
    const drawn = await hook(page, () => window.SyokOpenWorldFinishTest.objects().filter((o) => /^map-a-/.test(o.userData.id)).length);
    assert.equal(drawn, ground.filter((i) => i.kind === "area").length);
    const saved = saveWorld(loadWorld(JSON.stringify(world))).length, link = worldToFragment(world).length;
    console.log(`  saved world ${saved} characters, share link ${link}`);
    assert.ok(link < 60 * 1024, `link ${link}`);
  } },
  { name: "pictures: from above, over the lake, and at eye height on a street and by the trees", async run({ page, assert }) {
    await picture(page, "maprich-above.png", [0, 560, 190], [0, 0, 0]);
    const ground = world.layers.ground.items;
    const terrain = ground.find((i) => i.kind === "heightgrid");
    const centre = (cover) => { const ring = ground.filter((i) => i.cover === cover).flatMap((i) => decodeArea(i).rings).sort((p, q) => ringArea(q) - ringArea(p))[0];
      const x = ring.reduce((n, p) => n + p[0], 0) / ring.length, z = ring.reduce((n, p) => n + p[1], 0) / ring.length;
      return [x, terrain.position[1] + groundHeight(terrain, x - terrain.position[0], z - terrain.position[2]), z]; };
    for (const cover of ["water", "wood"]) { const [x, y, z] = centre(cover); await picture(page, `maprich-${cover}.png`, [x + 45, y + 30, z + 45], [x, y, z]); }
    // eye height: 1.7 m above a long minor street, looking along it
    const road = ground.filter((i) => i.kind === "ribbon" && i.roadClass === "minor" && i.path.length > 3).sort((a, b) => b.path.length - a.path.length)[0];
    const at = (k) => [0, 1, 2].map((c) => road.position[c] + road.path[k][c]);
    const a = at(0), b = at(Math.min(3, road.path.length - 1));
    await picture(page, "maprich-street.png", [a[0], a[1] + 1.7, a[2]], [b[0], b[1] + 1.5, b[2]]);
    const tree = world.layers.build.items.filter((i) => i.kind === "tree").sort((p, q) => Math.hypot(...p.position) - Math.hypot(...q.position))[0];
    await picture(page, "maprich-trees.png", [tree.position[0] + 14, tree.position[1] + 1.7, tree.position[2] + 14], [tree.position[0], tree.position[1] + 2.5, tree.position[2]]);
    // at eye height on open ground, looking down to the lake
    const t = terrain, g = (x, z) => t.position[1] + groundHeight(t, x - t.position[0], z - t.position[2]);
    await picture(page, "maprich-eye.png", [-30, g(-30, -100) + 1.7, -100], [-80, g(-80, -143) + 1, -143]);
    const pix = await hook(page, () => window.SyokOpenWorldFinishTest.objects().length);
    assert.ok(pix > 300);
  } },
  { name: "one Undo takes everything back; with the box off only buildings and roads are loaded", async run({ page, assert }) {
    await page.click("#undo"); assert.equal(await shapes(page), empty);
    await page.uncheck("#area-surroundings");
    await press(page);
    assert.equal(await page.locator("#area-status").getAttribute("data-state"), "done", await status(page));
    assert.doesNotMatch(await status(page), /Also added/);
    const w = await savedWorld(page);
    assert.equal(w.layers.ground.items.some((i) => i.kind === "area"), false);
    assert.equal(w.layers.build.items.some((i) => i.kind === "tree"), false);
    await picture(page, "maprich-off-above.png", [0, 560, 190], [0, 0, 0]);
  } },
];
main(steps, { path: "?finish=good&finish-test=1", screenshot: "maprich-page.png", beforeGoto, timeout: 120000 });
