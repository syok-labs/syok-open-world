// e2e for "Export level": click the button on the real page (software GL, no network) and check the downloaded .level.json.
import fs from "node:fs";
import { main } from "./page.mjs";

const steps = [
  { name: "Export level downloads a level file for the Seaside town: boxes, a walkable area with footprints cut out, no cast so a warning", async run({ page, assert }) {
    await page.waitForSelector("html[data-guide-ready=true]");
    assert.equal(await page.locator("#export-level").isVisible(), true);
    const dl = page.waitForEvent("download");
    await page.click("#export-level");
    const d = await dl;
    assert.match(d.suggestedFilename(), /^seaside-town\.level\.json$/);
    const m = JSON.parse(fs.readFileSync(await d.path(), "utf8"));
    assert.equal(m.format, "syok-level"); assert.equal(m.version, 1); assert.equal(m.units, "metres");
    assert.ok(m.colliders.length >= 10 && m.colliders.every((c) => c.shape === "box" && c.size.every((v) => v > 0)));
    assert.equal(m.walkable.length, 1);
    assert.equal(m.walkable[0].polygon.length, 4);
    assert.ok(m.walkable[0].holes.length >= new Set(m.colliders.map((c) => c.source)).size, "every object (several boxes make one object) and the pond are cut out of the walkable area");
    assert.deepEqual(m.walkable[0].agent, { height: 1.8, radius: 0.3, stepUp: 0.5, maxSlopeDegrees: 45 });
    assert.match(await page.locator("#status").innerText(), /Exported level: 0 spawns, 0 cameras, \d+ colliders/);
  } },
  { name: "with the Starter 3-camera shoot the level has cameras", async run({ page, assert }) {
    await page.click("#starter-shoot");
    const dl = page.waitForEvent("download");
    await page.click("#export-level");
    const m = JSON.parse(fs.readFileSync(await (await dl).path(), "utf8"));
    assert.equal(m.cameras.length, 3);
    assert.ok(m.cameras.every((c) => c.position.length === 3 && c.target.length === 3 && c.hfov > 0));
  } },
];
main(steps);
