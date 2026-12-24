// e2e for Splat Viewer (headless Chrome, software GL, no network). Uses SYNTHETIC splats (points on the faces of a cube, test/helpers/cube-splat.mjs):
// it proves the page and the code path, NOT anything about real captures.
import { runPage } from "./page.mjs";
import { cubePly, cubePoints, spzFromPoints } from "../helpers/cube-splat.mjs";
import { outside, beforeGoto, openFromSidebar, decodePng, downloadOf, logRows, sideways } from "./splatpage.mjs";

const N = cubePoints(1, 33).length;
const PLY = { name: "cube.ply", mimeType: "application/octet-stream", buffer: Buffer.from(cubePly(1, 33)) };
const SPZ = { name: "cube.spz", mimeType: "application/octet-stream", buffer: Buffer.from(spzFromPoints(cubePoints(1, 33))) };
const R = "#route-splat-viewer";
const yellow = (r, g, b) => r > 190 && g > 160 && b < 110;
const blue = (r, g, b) => b > 170 && r < 90 && g > 90;
const frames = (page) => page.evaluate(() => new Promise((res) => { let n = 0; const f = () => (++n > 12 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
const picture = async (page, button) => { await frames(page); const d = await downloadOf(page, () => page.click(button)); return { ...d, png: decodePng(d.bytes) }; };
const view = async (page) => JSON.parse(await page.getAttribute(`${R} .sv-canvas`, "data-view"));
const off = (page, id) => page.locator(id).isDisabled();
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-3);
let first, full;

const steps = [
  { name: "opens from the sidebar with the drop card, View chosen, nothing to undo, and no splat renderer requested", async run({ page, assert, responses }) {
    await openFromSidebar(page, "splat-viewer");
    const card = await page.locator("#sv-drop").innerText();
    assert.match(card, /Drop or click a splat/); assert.match(card, /SPZ · PLY · SPLAT/);
    for (const id of ["#sv-undo", "#sv-redo", "#sv-gizmo", "#sv-crop", "#sv-shot", "#sv-reset"]) assert.equal(await off(page, id), true, id);
    assert.equal(await page.getAttribute("#sv-mode-view", "aria-pressed"), "true");
    assert.equal(responses.filter((r) => /vendor\/spark\//.test(r.url)).length, 0);
  } },
  { name: "a file that is not a splat is refused with a reason", async run({ page, assert }) {
    await page.setInputFiles("#sv-file", { name: "notes.ply", mimeType: "application/octet-stream", buffer: Buffer.from("not a ply") });
    await page.waitForFunction(() => /not a \.ply file/.test(document.getElementById("sv-status").textContent));
    assert.equal(await page.isVisible("#sv-drop"), true);
  } },
  { name: "a .ply loads and is drawn, with its point count, size and name", async run({ page, assert, responses }) {
    await page.setInputFiles("#sv-file", PLY);
    await page.waitForFunction(() => document.getElementById("route-splat-viewer").dataset.state === "ready", null, { timeout: 60000 });
    assert.equal(await page.getAttribute(R, "data-count"), String(N));
    assert.match(await page.locator("#sv-info").innerText(), new RegExp(`cube\\.ply · ${N.toLocaleString("en-US")} points · [0-9.]+ KB`));
    assert.ok(responses.some((r) => /vendor\/spark\/spark\.module\.min\.js$/.test(r.url) && r.status === 200));
    await page.waitForFunction(() => document.body.innerText.includes("cube.ply"));
    await frames(page);
    full = await picture(page, "#sv-shot");
    assert.equal(full.name, "cube-view.png");
    const box = await page.locator(`${R} .sv-stage`).boundingBox();
    assert.ok(Math.abs(full.png.w - box.width) <= 1 && Math.abs(full.png.h - box.height) <= 1, `${full.png.w}x${full.png.h}`);
    assert.ok(full.png.count(yellow) > 1000 && full.png.count(blue) > 1000, "the cube is in the picture");
    assert.deepEqual(full.png.pixel(2, 2), [255, 255, 255]);
    assert.ok((await logRows(page)).some((r) => r.task === "Save splat picture" && r.status === "Succeeded"));
  } },
  { name: "dragging orbits; undo and redo walk the views; reset view fits the splat again", async run({ page, assert }) {
    first = await view(page);
    const b = await page.locator(`${R} .sv-stage`).boundingBox();
    await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.5); await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.6, { steps: 5 }); await page.mouse.up();
    await page.waitForFunction(() => !document.getElementById("sv-undo").disabled);
    await page.waitForTimeout(600);
    assert.ok(!near((await view(page)).position, first.position), "the camera moved");
    await page.click("#sv-reset");
    assert.ok(near((await view(page)).position, first.position), "reset");
    await page.click("#sv-undo");
    assert.ok(!near((await view(page)).position, first.position), "undo goes back to the dragged view");
    await page.click("#sv-redo");
    assert.ok(near((await view(page)).position, first.position), "redo");
  } },
  { name: "background colours change the picture; undo puts the last one back", async run({ page, assert }) {
    for (const [id, want] of [["grey", [232, 230, 220]], ["black", [20, 20, 19]]]) {
      await page.click("#sv-bg"); await page.click(`#sv-bg-${id}`);
      assert.deepEqual((await picture(page, "#sv-shot")).png.pixel(2, 2), want, id);
    }
    await page.click("#sv-bg"); await page.click("#sv-bg-sky");
    const sky = (await picture(page, "#sv-shot")).png.pixel(2, 2);
    assert.ok(sky[2] > sky[0] + 40, `sky ${sky}`);
    await page.click("#sv-undo");
    assert.equal((await view(page)).bg, "black");
    await page.click("#sv-bg"); await page.click("#sv-bg-white");
  } },
  { name: "the crop box hides the points outside it, and switching it off brings them back", async run({ page, assert }) {
    const before = (await picture(page, "#sv-shot")).png.count(yellow);
    await page.click("#sv-crop");
    assert.equal(await page.isVisible("#sv-crop-panel"), true);
    await page.locator("#sv-crop-x1").fill("50");
    await page.waitForTimeout(800);
    const cut = (await picture(page, "#sv-shot")).png.count(yellow);
    assert.ok(cut < before * 0.6, `the face at x = 1 is hidden: ${cut} of ${before} yellow pixels left`);
    await page.click("#sv-crop");
    await page.waitForTimeout(800);
    assert.ok((await picture(page, "#sv-shot")).png.count(yellow) > before * 0.9);
  } },
  { name: "Picture mode frames a square and saves exactly that; key 1 goes back to View", async run({ page, assert }) {
    await page.click("#sv-mode-picture");
    await page.selectOption("#sv-aspect", "square");
    assert.equal(await page.isVisible("#sv-guide"), true);
    const p = await picture(page, "#sv-save");
    assert.equal(p.png.w, p.png.h);
    assert.ok(p.png.count(blue) > 500);
    await page.click("#sv-mode-view");
    await page.keyboard.press("2");
    assert.equal(await page.getAttribute("#sv-mode-picture", "aria-pressed"), "true");
    await page.keyboard.press("1");
    assert.equal(await page.isVisible("#sv-picture-bar"), false);
  } },
  { name: "axes marker and upside down switch on and off; full screen button is there", async run({ page, assert }) {
    await page.click("#sv-gizmo");
    assert.equal(await page.getAttribute("#sv-gizmo", "aria-pressed"), "true");
    await page.click("#sv-gizmo");
    await page.check("#sv-flip");
    assert.equal((await view(page)).flip, true);
    await page.uncheck("#sv-flip");
    await page.click("#sv-full");
    await page.waitForFunction(() => !!document.fullscreenElement);
    await page.click("#sv-full");
    await page.waitForFunction(() => !document.fullscreenElement);
  } },
  { name: "close the file, then an .spz loads; 390 px wide has no sideways scroll", async run({ page, assert }) {
    await page.click("#sv-more"); await page.click("#sv-close");
    assert.equal(await page.isVisible("#sv-drop"), true);
    assert.equal(await off(page, "#sv-undo"), true);
    await page.setInputFiles("#sv-file", SPZ);
    await page.waitForFunction(() => document.getElementById("route-splat-viewer").dataset.state === "ready", null, { timeout: 60000 });
    assert.equal(await page.getAttribute(R, "data-count"), String(N));
    await page.setViewportSize({ width: 390, height: 844 });
    await frames(page);
    assert.ok((await sideways(page)) <= 0, "no sideways scroll");
    await page.setViewportSize({ width: 1280, height: 640 });
  } },
  { name: "Open in Scene Builder hands the same file to the Captured place panel", async run({ page, assert }) {
    await page.click("#sv-more"); await page.click("#sv-open-scene");
    await page.waitForFunction(() => document.getElementById("captured-panel").dataset.drawn === "true", null, { timeout: 60000 });
    assert.equal(await page.getAttribute("#captured-panel", "data-count"), String(N));
    assert.equal(await page.getAttribute("#captured-panel", "data-file"), "cube.spz");
    /* read straight from the page: the harness's isHidden() first opens the route that holds the element */
    assert.deepEqual(await page.evaluate(() => [location.hash, document.getElementById("route-splat-viewer").hidden]), ["#/scene-builder", true]);
  } },
  { name: "no request left this site", async run({ assert }) { assert.deepEqual(outside, []); } },
];
const r = await runPage(steps, { beforeGoto, screenshot: "splatviewer.png", timeout: 30000 });
process.exit(r.ok ? 0 : 1);
