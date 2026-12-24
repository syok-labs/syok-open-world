// e2e for "Export for Godot": click the button on the real page (software GL, no network), read the downloaded GLB and check the Godot names,
// the level manifest in the scene extras, and that the normal Export GLB button still gives the file without any Godot names.
import fs from "node:fs";
import { main } from "./page.mjs";

const readGlb = (buf) => {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(8, true) !== buf.length) throw new Error("not a GLB");
  return JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + dv.getUint32(12, true))));
};
const download = async (page, selector) => {
  const dl = page.waitForEvent("download");
  await page.click(selector);
  const d = await dl;
  return { name: d.suggestedFilename(), json: readGlb(fs.readFileSync(await d.path())) };
};

const steps = [
  { name: "Export for Godot downloads a .godot.glb with -col names, one -navmesh and the level manifest in the scene extras", async run({ page, assert }) {
    await page.waitForSelector("html[data-guide-ready=true]");
    assert.equal(await page.locator("#export-godot").isVisible(), true);
    const { name, json } = await download(page, "#export-godot");
    assert.match(name, /^seaside-town\.godot\.glb$/);
    const names = json.nodes.map((n) => n.name);
    assert.equal(new Set(names).size, names.length, "node names are unique");
    assert.ok(names.filter((n) => n.endsWith("-col")).length >= 10, "solid shapes carry -col");
    assert.deepEqual(names.filter((n) => n.endsWith("-navmesh")), ["walkable/walk-1-navmesh"]);
    assert.ok(names.every((n) => !n.endsWith("-col") || /^(build|ground)\//.test(n)), "only build and ground shapes are solid");
    assert.deepEqual(json.meshes.map((m) => m.name), names);
    const lm = json.scenes[0].extras.syokLevel;
    assert.equal(lm.format, "syok-level"); assert.equal(lm.version, 1);
    assert.equal(lm.walkable.length, 1);
    assert.match(await page.locator("#status").innerText(), /Godot names: \d+ shapes? with -col, 1 -navmesh/);
  } },
  { name: "the normal Export GLB is unchanged: no Godot names, no extras on the scene", async run({ page, assert }) {
    const { name, json } = await download(page, "#export");
    assert.match(name, /^seaside-town\.glb$/);
    assert.ok(json.nodes.every((n) => !/-(col|navmesh)$/.test(n.name)));
    assert.equal("extras" in json.scenes[0], false);
  } },
];
main(steps);
