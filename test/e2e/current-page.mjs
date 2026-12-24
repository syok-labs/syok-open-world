import fs from "node:fs"; import path from "node:path";
import { main } from "./page.mjs";

// Files the HTML references (src/href, relative), checked against the server independent of the browser.
function referenced(html) {
  return [...html.matchAll(/\b(?:src|href)\s*=\s*"([^"#]+)"/g)].map(m => m[1]).filter(u => !/^(https?:|mailto:|data:)/.test(u));
}
const steps = [
  { name: "every referenced file returns HTTP 200", async run({ page, url, assert, root }) {
    const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
    const refs = referenced(html); assert.ok(refs.length >= 3, "expected css and js references");
    for (const ref of refs) { const r = await page.request.get(new URL(ref, url).href); assert.equal(r.status(), 200, `${ref} -> ${r.status()}`); }
  } },
  { name: "heading text", async run({ page, assert }) { assert.equal((await page.locator("h1").innerText()).trim(), "Build a 3D world in your browser"); } },
  { name: "footer licence text", async run({ page, assert }) { assert.match(await page.locator("footer").innerText(), /Licensed under Apache-2\.0/); } },
  // updated: the owner decided light only. No dark theme and no theme switch anywhere.
  { name: "light only, no theme switch", async run({ page, assert }) {
    assert.equal(await page.locator("#theme-toggle").count(), 0);
    assert.equal(await page.locator("html").getAttribute("data-theme"), null);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgb(250, 249, 245)");
  } },
  { name: "terrain: make, raise with a drag, undo is one step; sky: hour slider changes the background", async run({ page, assert }) {
    const info = () => page.locator("#terrain-info");
    assert.match(await info().innerText(), /No terrain yet/);
    await page.selectOption("#terrain-size", "33");
    await page.click("#terrain-make");
    await page.waitForFunction(() => document.querySelector("#terrain-info").dataset.max !== undefined);
    assert.match(await info().innerText(), /33 x 33 points, 64 m across\. Highest 0\.00 m, lowest 0\.00 m/);
    // Synthetic drag across the middle of the 3D view (the camera looks at the terrain centre).
    await page.selectOption("#terrain-tool", "raise");
    await page.locator("#viewport canvas").scrollIntoViewIfNeeded();
    const box = await page.locator("#viewport canvas").boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await page.mouse.move(cx - 60, cy); await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(cx - 60 + i * 10, cy, { steps: 2 });
    await page.mouse.up();
    const raised = Number(await info().getAttribute("data-max"));
    assert.ok(raised > 0.3, "terrain was raised: " + raised);
    assert.equal(await page.locator("#undo").isDisabled(), false);
    await page.click("#undo");
    assert.equal(Number(await info().getAttribute("data-max")), 0, "one undo removes the whole stroke");
    assert.match(await info().innerText(), /Highest 0\.00 m/);
    await page.click("#undo");   // second undo removes the terrain itself
    assert.match(await info().innerText(), /No terrain yet/);
    // Sky
    const bg = () => page.locator("#sky-info").getAttribute("data-background");
    const noon = await bg();
    assert.match(noon, /^#[0-9a-f]{6}$/);
    await page.locator("#sky-hour").fill("0");
    const night = await bg();
    assert.notEqual(night, noon, "background colour changed with the hour");
    assert.equal(await page.locator("#sky-hour-text").innerText(), "0:00");
    await page.selectOption("#sky-weather", "fog");
    assert.equal(await page.locator("#sky-info").getAttribute("data-weather"), "fog");
    await page.click("#undo"); await page.click("#undo");     // weather step, then the whole slider move
    assert.equal(await bg(), noon, "undo restores the sky");
  } },
];
await main(steps);
