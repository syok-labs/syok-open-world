// e2e for Mesh Maker (headless Chrome, software GL, no network). Uses a SYNTHETIC splat (points on the faces of a 1 unit cube): at a 0.25 cell it fills a
// 4 x 4 x 4 shell of 56 cells with 96 outer and 24 inner faces. It proves the page and the code path, NOT anything about real captures.
// The downloaded .glb is checked with gltf-validator (a dev dependency of the repository root: run npm ci there first).
import { runPage } from "./page.mjs";
import { cubePly } from "../helpers/cube-splat.mjs";
import { outside, beforeGoto, openFromSidebar, downloadOf, logRows, sideways } from "./splatpage.mjs";

const PLY = { name: "cube.ply", mimeType: "application/octet-stream", buffer: Buffer.from(cubePly(1, 17)) };
const R = "#route-mesh-maker";
const made = (page) => page.waitForFunction(() => document.getElementById("route-mesh-maker").dataset.mesh === "current", null, { timeout: 30000 });
const attr = (page, a) => page.getAttribute(R, a).then(Number);
async function glb(page) {
  await page.click("#mm-more");
  const d = await downloadOf(page, () => page.click("#mm-download"));
  const validator = await import("gltf-validator");
  const report = await validator.validateBytes(new Uint8Array(d.bytes));
  return { ...d, report, json: JSON.parse(d.bytes.subarray(20, 20 + d.bytes.readUInt32LE(12)).toString()) };
}

const steps = [
  { name: "opens from the sidebar: drop zone, Interior chosen, Create mesh and Download off", async run({ page, assert }) {
    await openFromSidebar(page, "mesh-maker");
    assert.match(await page.locator("#mm-drop").innerText(), /Choose or drop SPZ, PLY or SPLAT/);
    assert.equal(await page.locator("#mm-target-interior").isChecked(), true);
    assert.equal(await page.locator("#mm-create").isDisabled(), true);
    await page.click("#mm-more");
    assert.equal(await page.locator("#mm-download").isDisabled(), true);
    await page.click("#mm-more");
    assert.match(await page.locator("#mm-honest").innerText(), /not a photo-real mesh/);
  } },
  { name: "a file that is not a splat is refused", async run({ page, assert }) {
    await page.setInputFiles("#mm-file", { name: "notes.ply", mimeType: "application/octet-stream", buffer: Buffer.from("not a ply") });
    await page.waitForFunction(() => /not a \.ply file/.test(document.getElementById("mm-status").textContent));
    assert.equal(await page.locator("#mm-create").isDisabled(), true);
  } },
  { name: "the cube loads with its point count and Create mesh turns on", async run({ page, assert }) {
    await page.setInputFiles("#mm-file", PLY);
    await page.waitForFunction(() => document.getElementById("route-mesh-maker").dataset.state === "ready", null, { timeout: 60000 });
    assert.equal(await page.getAttribute(R, "data-count"), "1538");
    assert.match(await page.locator("#mm-drop-text").innerText(), /cube\.ply · 1,538 points/);
    assert.equal(await page.locator("#mm-create").isDisabled(), false);
  } },
  { name: "Create mesh makes 120 faces from 56 cells, says it is not photo-real, and is logged", async run({ page, assert }) {
    await page.click("#mm-advanced summary");
    await page.fill("#mm-cell", "0.25");
    await page.click("#mm-create"); await made(page);
    assert.equal(await attr(page, "data-quads"), 120);
    assert.equal(await attr(page, "data-triangles"), 240);
    assert.equal(await attr(page, "data-solid"), 56);
    assert.match(await page.locator("#mm-result").innerText(), /Coloured surface, not a photo-real mesh: 120 faces/);   // updated: the mesh now takes the points' colours
    assert.equal(await page.getAttribute(R, "data-coloured"), "true");
    assert.ok((await logRows(page)).some((r) => r.task === "Make mesh" && r.status === "Succeeded" && /120 faces/.test(r.detail)));
  } },
  { name: "Download GLB is a valid glTF with 240 triangles and the source note", async run({ page, assert }) {
    const d = await glb(page);
    assert.equal(d.name, "cube-mesh.glb");
    assert.equal(d.report.issues.numErrors, 0, JSON.stringify(d.report.issues.messages));
    assert.equal(d.report.issues.numWarnings, 0, JSON.stringify(d.report.issues.messages));
    assert.equal(d.report.info.totalTriangleCount, 240);
    assert.ok("COLOR_0" in d.json.meshes[0].primitives[0].attributes, "the file carries colours");
    assert.equal(d.json.meshes[0].name, "mesh-col");
    assert.match(d.json.asset.copyright, /from cube\.ply.*not a photo-real mesh/);
  } },
  { name: "a changed setting marks the mesh as old; smoothing, Object, wireframe and a half box work; a refusal is plain", async run({ page, assert }) {
    await page.fill("#mm-smooth", "2");
    assert.equal(await page.getAttribute(R, "data-mesh"), "stale");
    await page.locator("#mm-target-object").check();
    await page.click("#mm-create"); await made(page);
    assert.equal(await attr(page, "data-quads"), 120);
    assert.ok((await attr(page, "data-vertices")) < 480);
    assert.equal((await glb(page)).report.issues.numErrors, 0);
    await page.click("#mm-view"); await page.check("#mm-wire"); await page.uncheck("#mm-show-splat"); await page.click("#mm-reset");
    await page.check("#mm-area-box");
    await page.locator("#mm-box-x1").fill("50");
    assert.ok(Math.abs(JSON.parse(await page.getAttribute(R, "data-box")).max[0] - 0.5) < 1e-6);
    await page.click("#mm-create"); await made(page);
    assert.ok((await attr(page, "data-quads")) < 120);
    await page.fill("#mm-min", "1000");
    await page.click("#mm-create");
    await page.waitForFunction(() => /no surface/.test(document.getElementById("mm-status").textContent));
    assert.equal(await page.getAttribute(R, "data-mesh"), "none");
    assert.ok((await logRows(page)).some((r) => r.task === "Make mesh" && r.status === "Failed"));
  } },
  { name: "the panel hides and shows; Clear empties the page; 390 px wide has no sideways scroll", async run({ page, assert }) {
    await page.click("#mm-panel-toggle");
    assert.equal(await page.isVisible("#mm-panel"), false);
    await page.click("#mm-panel-toggle");
    assert.equal(await page.isVisible("#mm-panel"), true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);
    assert.ok((await sideways(page)) <= 0, "no sideways scroll");
    /* the settings, Create mesh and the view are stacked: a real scroll must reach the view under the panel */
    await page.mouse.move(195, 420);
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 600);
    await page.waitForTimeout(500);
    const under = await page.locator("#route-mesh-maker .mm-canvas").boundingBox();
    assert.ok(under.y < 844 - 100 && under.y + under.height <= 844 + 40, `the 3D view can be scrolled to (${JSON.stringify(under)})`);
    await page.setViewportSize({ width: 1280, height: 640 });
    await page.click("#mm-more"); await page.click("#mm-clear");
    assert.equal(await page.getAttribute(R, "data-state"), "empty");
    assert.equal(await page.locator("#mm-create").isDisabled(), true);
  } },
  { name: "no request left this site", async run({ assert }) { assert.deepEqual(outside, []); } },
];
const r = await runPage(steps, { beforeGoto, screenshot: "meshmaker.png", timeout: 30000 });
process.exit(r.ok ? 0 : 1);
