// e2e: "Photo picture" of a shop front. The page's windows and shops are painted by its own shader, which the path tracer cannot run, so the copy
// makes them again as ordinary shapes (src/frontsolid.mjs). On the recorded tile of Petaling Street (test/fixtures/map/shops14-*.mvt), the map hosts
// answered from disk, a picture is made at eye height in front of a shop: its panes have to be dark and its board over the door coloured. The path
// tracer is replaced, through the test hook (?photo-test=1), by a stand-in that draws the COPIED scene the ordinary way (see photopic.mjs).
import fs from "node:fs"; import { fileURLToPath } from "node:url"; import path from "node:path";
import { main, OUT } from "./page.mjs";
import { worldFronts } from "../../src/frontscene.mjs";
import { onWall, outworks, SHOP_TOP, GROUND } from "../../src/fronts.mjs";
import { SIGNS } from "../../src/frontsigns.mjs";
import { pointInShape } from "../../src/polygon.mjs";
import { groundHeight } from "../../src/walkgrid.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => fs.readFileSync(path.join(here, "../fixtures/map", f));
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET" };
const unexpected = [];
const size = { width: 1280, height: 720 };

async function beforeGoto(page, srv) {
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  const serve = (host, answer) => page.route(`https://${host}/**`, (route) => answer(route, new URL(route.request().url())));
  const ok = (route, contentType, body) => route.fulfill({ status: 200, headers: CORS, contentType, body });
  await serve("tiles.openfreemap.org", (route, u) => {
    if (u.pathname === "/planet") return ok(route, "application/json", fx("tilejson.json"));
    return ok(route, "application/vnd.mapbox-vector-tile", u.pathname.endsWith("/14/12820/8048.pbf") ? fx("shops14-12820-8048.mvt") : Buffer.alloc(0));
  });
  // no height tile is recorded for this box: the neighbour's stands in, and the camera is placed by whatever ground comes out of it
  await serve("tiles.mapterhorn.com", (route) => ok(route, "image/webp", fx("t12-3204-2012.webp")));
}

// A shop front to stand before: a glass shop with a strongly coloured board, on a wall with room in front and no awning over it. Returns where to
// stand and where to look, and points of the wall that have to show a pane, the board and plain wall, all in world metres.
function shopFront(world) {
  const { list } = worldFronts(world);
  const terrain = world.layers.ground.items.find((i) => i.kind === "heightgrid");
  const ground = (x, z) => (terrain ? terrain.position[1] + groundHeight(terrain, x - terrain.position[0], z - terrain.position[2]) : 0);
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (const front of list) for (const [wi, wall] of front.walls.entries()) {
    if (!wall.street || wall.free < 3 || wall.hidden) continue;
    const awnings = outworks(front).filter((o) => o.kind === "awning" && o.wall === wi);
    for (const [i, bay] of wall.bays.entries()) {
      if (bay.kind !== GROUND.glass || bay.sign < 0 || bay.blind || bay.balcony) continue;
      const colour = rgb(SIGNS[bay.sign][3]);
      if (Math.max(...colour) - Math.min(...colour) < 100) continue;
      const rows = front.style === "shophouse" || front.style === "terrace";
      const first = i - (i % front.unit), share = Math.min(front.unit, wall.bays.length - first) * wall.bay;
      const centre = wall.margin + (i + 0.5) * wall.bay, middle = rows ? wall.margin + first * wall.bay + share / 2 : centre;
      const wide = rows ? share / 2 - 0.22 : wall.bay / 2 - 0.1, top = SHOP_TOP(front.ground), tall = Math.min(0.78, front.ground - top - 0.12);
      if (tall < 0.4 || awnings.some((o) => Math.abs(o.u - centre) < o.w / 2)) continue;
      const lift = front.at[1] ?? 0, base = front.base + lift;
      const at = (u, v, d) => { const p = onWall(wall, u); return [p.x - p.n[0] * d, base + v, p.z - p.n[1] * d]; };
      const here = onWall(wall, centre), stand = [here.x + here.n[0] * 7, here.z + here.n[1] * 7];
      if (list.some((f) => pointInShape(stand[0], stand[1], f.ring))) continue;
      const half = wall.bay / 2 - (wall.arcade ? 0.05 : 0.14), deep = (wall.arcade ? 1.9 : 0) + 0.35;
      return {
        from: [stand[0], ground(...stand) + 1.9, stand[1]], to: at(centre, 2.3, 0), colour, kind: front.style, walk: wall.arcade,
        pane: [-0.68, -0.58, 0.58, 0.68].flatMap((k) => [1.5, 1.75].map((v) => at(centre + k * half, v, deep))),
        board: [-0.8, -0.65, -0.5, 0.5, 0.65, 0.8].map((k) => at(middle + k * wide, top + 0.06 + tall / 2 + 0.34 * tall, -0.015)),
        wall: [1.2, 1.5, 1.8].map((v) => at(wall.margin + first * wall.bay + 0.06, v, 0)),
      };
    }
  }
  return null;
}

// the usual colour (the middle value of each of red, green and blue) of the picture at these places of the world, as the picture's camera sees them
const colourAt = (page, points) => page.evaluate((points) => {
  const { T, camera } = window.__photo, canvas = document.getElementById("photo-canvas"), g = canvas.getContext("2d");
  const seen = points.map((p) => {
    const q = new T.Vector3(...p).project(camera), x = Math.round((q.x + 1) / 2 * canvas.width), y = Math.round((1 - q.y) / 2 * canvas.height);
    if (!(q.z < 1 && x >= 1 && y >= 1 && x < canvas.width - 1 && y < canvas.height - 1)) return null;
    return [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
  }).filter(Boolean);
  return { count: seen.length, colour: [0, 1, 2].map((c) => seen.map((s) => s[c]).sort((a, b) => a - b)[seen.length >> 1]) };
}, points);
const light = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

let shop = null;
const steps = [
  { name: "Petaling Street loads with its shops", async run({ page, assert, url }) {
    await page.goto("about:blank");
    await page.goto(`${url}?finish=good&finish-test=1&photo-test=1`, { waitUntil: "load" });
    await page.setViewportSize(size);
    await page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
    await page.evaluate(() => {
      for (const [id, v] of [["area-lat", 3.144], ["area-lon", 101.6977], ["area-side", 300]]) { const n = document.getElementById(id); n.value = v; n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); }
      document.getElementById("area-load").click();
    });
    await page.waitForFunction(() => ["done", "error"].includes(document.getElementById("area-status").dataset.state), null, { timeout: 120000 });
    assert.equal(await page.locator("#area-status").getAttribute("data-state"), "done", await page.innerText("#area-status"));
    await page.evaluate(() => document.getElementById("save").click());
    await page.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent), null, { timeout: 60000 });
    const world = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
    shop = shopFront(world);
    assert.ok(shop, "no glass shop with a coloured board to stand before");
  } },
  { name: "the photo picture of a shop front has dark panes and a coloured board", async run({ page, assert }) {
    await page.evaluate(([f, t]) => window.SyokOpenWorldFinishTest.look(f, t), [shop.from, shop.to]);
    await page.waitForTimeout(2500);
    await page.evaluate(() => {
      const hook = window.SyokOpenWorldPhotoTest;
      hook.engine = (T, copy, { width, height }, { target }) => {
        const renderer = new T.WebGPURenderer({ antialias: true, forceWebGL: true });
        let calls = 0;
        window.__photo = { T, camera: copy.camera, fronts: copy.scene.children.filter((o) => o.name.startsWith("front-")).map((o) => o.name) };
        return {
          canvas: renderer.domElement,
          async prepare() { renderer.setSize(width, height, false); renderer.toneMapping = copy.tone; renderer.toneMappingExposure = copy.exposure; await renderer.init(); },
          sample() { calls++; renderer.render(copy.scene, copy.camera); },
          wait: () => new Promise((done) => setTimeout(done, 100)),
          passes: () => Math.floor(calls * target / 3), done: () => calls >= 3,
          dispose() { renderer.dispose(); },
        };
      };
      document.getElementById("photo-size").value = "960";
      document.getElementById("photo-quality").value = "quick";
      document.getElementById("photo-picture").click();
    });
    await page.waitForFunction(() => ["done", "failed"].includes(document.getElementById("photo-dialog").dataset.state), null, { timeout: 240000 });
    assert.equal(await page.evaluate(() => document.getElementById("photo-dialog").dataset.state), "done", await page.innerText("#photo-status"));
    const made = await page.evaluate(() => document.getElementById("photo-canvas").toDataURL("image/png"));
    fs.writeFileSync(path.join(OUT, "fronts-photo.png"), Buffer.from(made.split(",")[1], "base64"));
    const names = await page.evaluate(() => window.__photo.fronts);
    for (const surface of ["wall", "glass", "inside", "frame", "sign"]) assert.ok(names.includes(`front-${surface}`), `${surface}: ${names}`);
    const [pane, board, wall] = [await colourAt(page, shop.pane), await colourAt(page, shop.board), await colourAt(page, shop.wall)];
    console.log(`     ${shop.kind}${shop.walk ? " with a covered walk" : ""}: pane ${pane.colour}, board ${board.colour} (painted ${shop.colour}), wall ${wall.colour}; ${JSON.stringify(await page.evaluate(() => window.SyokOpenWorldPhotoTest.last.counts))}`);
    assert.ok(pane.count >= 4 && board.count >= 4 && wall.count >= 2, "the shop front is not in the picture");
    assert.ok(light(pane.colour) < 110, `the pane is not dark: ${pane.colour}`);
    assert.ok(light(wall.colour) - light(pane.colour) > 40, `the pane ${pane.colour} is not darker than the wall ${wall.colour}`);
    assert.ok(Math.max(...board.colour) - Math.min(...board.colour) > 50, `the board has no colour: ${board.colour}`);
    const strongest = (c) => c.indexOf(Math.max(...c)), weakest = (c) => c.indexOf(Math.min(...c));
    assert.ok(strongest(board.colour) === strongest(shop.colour) || weakest(board.colour) === weakest(shop.colour), `the board is ${board.colour}, painted ${shop.colour}`);
  } },
  { name: "nothing was asked of any other site", async run({ assert }) { assert.deepEqual(unexpected, []); } },
];

await main(steps, { screenshot: "fronts-photo-page.png", beforeGoto, timeout: 240000 });
