// e2e for human heads: nothing from the head model loads at page start; the Shoot panel's "Add person with a face" loads it once, from our own
// folder only; a head is drawn (skin-coloured pixels in the 3D view); Export GLB carries the head and the Google credit.
// Software GL, no account, no network beyond the local server.
import fs from "node:fs"; import path from "node:path";
import { main, OUT } from "./page.mjs";

const isModel = (u) => /\/vendor\/gnm\//.test(u);
const steps = [
  { name: "page start: no head-model file was requested", async run({ page, assert, responses }) {
    await page.waitForSelector("#viewport canvas");
    assert.equal(responses.filter((r) => isModel(r.url)).length, 0, "model loaded at page start");
  } },
  { name: "Add a person with a face: the model (about 32 MB) loads once from our own folder, same origin, all 200", async run({ page, assert, responses, url }) {
    await page.locator("#shoot-add-person-face").scrollIntoViewIfNeeded();
    await page.click("#shoot-add-person-face");
    await page.waitForFunction(() => /Head model ready/.test(document.getElementById("status").textContent), null, { timeout: 120000 });
    const model = responses.filter((r) => isModel(r.url));
    const names = model.map((r) => r.url.split("/").pop()).sort();
    assert.deepEqual(names, ["gnm-head-core.bin", "gnm-head-expression.bin", "gnm-head-identity.bin", "gnm-head-pose.bin", "gnm-head-sampler.bin", "gnm-head.json", "gnm.mjs"].sort());
    for (const r of model) { assert.ok(r.url.startsWith(url), "same origin: " + r.url); assert.equal(r.status, 200); }
    assert.equal(await page.locator("#shoot-panel").getAttribute("data-cast"), "1");
    assert.ok(await page.locator("#shoot-select-face-1").isVisible(), "listed in the Shoot panel");
  } },
  { name: "a head is drawn: with the person deselected, the face area of the view is mostly skin-coloured", async run({ page, assert }) {
    // Deselect: add a camera (the panel selects it), then delete it (nothing is selected after). Then the skin shows its own colour, not the pink highlight.
    await page.click("#shoot-add-camera"); await page.click("#shoot-delete-cam-1");
    await page.waitForFunction(() => document.getElementById("shoot-panel").dataset.cameras === "0");
    await page.locator("#viewport canvas").scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    const png = await page.locator("#viewport canvas").screenshot({ path: path.join(OUT, "faces-closeup.png") });
    const f = await page.evaluate(async (b64) => {
      const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0);
      const x0 = Math.floor(img.width * 0.455), x1 = Math.floor(img.width * 0.535), y0 = Math.floor(img.height * 0.38), y1 = Math.floor(img.height * 0.52); // the face, from the fixed focus view
      const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data; let skin = 0, white = 0; const n = d.length / 4;
      for (let i = 0; i < d.length; i += 4) { const [r, gg, b] = [d[i], d[i + 1], d[i + 2]]; if (r > 110 && r > gg + 25 && gg > b + 8 && r - b < 130) skin++; if (r > 190 && gg > 190 && b > 180) white++; }
      return { skin: skin / n, white: white / n, size: [img.width, img.height] };
    }, png.toString("base64"));
    console.log("face crop: skin", f.skin.toFixed(3), "(eyes are only a few pixels at this size: judged by eye in out/faces-closeup.png, not asserted)");
    assert.ok(f.skin > 0.5, `skin fraction in the face crop ${f.skin}`);
  } },
  { name: "Export GLB: the file holds skin, eyes, teeth and tongue meshes and the Google GNM credit", async run({ page, assert }) {
    const dl = page.waitForEvent("download");
    await page.click("#export");
    const d = await dl; const f = path.join(OUT, "faces.glb"); await d.saveAs(f);
    const u8 = fs.readFileSync(f); const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const j = JSON.parse(new TextDecoder().decode(u8.subarray(20, 20 + dv.getUint32(12, true))));
    const names = j.meshes.map((m) => m.name);
    for (const n of ["skin", "eyes", "teeth", "tongue"]) assert.ok(names.includes(`cast/face-1#1/${n}`), n);
    assert.ok(j.asset.extras.credits.some((c) => /Google GNM Head/.test(c)));
    assert.match(await page.locator("#status").innerText(), /1 with a human head/);
  } },
];
main(steps, { screenshot: "faces.png", timeout: 120000 });
