// e2e for the Edit export buttons: Starter shoot, download the EDL, OTIO and Final Cut XML, check the files, drop a shot and check it is left out,
// and prove no request leaves the page's own server after the page has loaded (software GL, no network).
import fs from "node:fs";
import { main } from "./page.mjs";

let afterLoad = null;
const grab = async (page, id) => { const dl = page.waitForEvent("download"); await page.click(id); const d = await dl; return { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), "utf8") }; };

const steps = [
  { name: "before any cut list the three buttons are off and say why", async run({ page, assert, responses }) {
    await page.waitForSelector("html[data-guide-ready=true]");
    afterLoad = responses.length;
    for (const f of ["edl", "otio", "fcpxml"]) assert.equal(await page.isDisabled(`#edit-export-${f}`), true);
    assert.match(await page.locator("#edit-export-status").innerText(), /Nothing to export yet/);
  } },
  { name: "Starter shoot: all three buttons turn on; EDL, OTIO and FCPXML download with correct non-empty content", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("edit-export").dataset.kept === "3");
    for (const f of ["edl", "otio", "fcpxml"]) assert.equal(await page.isEnabled(`#edit-export-${f}`), true);
    const edl = await grab(page, "#edit-export-edl");
    assert.equal(edl.name, "Syok Open World cut.edl"); assert.match(edl.name, /^[A-Za-z0-9 ._-]+$/);
    assert.match(edl.text, /^TITLE: .+\nFCM: NON-DROP FRAME\n/); assert.equal((edl.text.match(/^\d{3}  AX /gm) || []).length, 3);
    const otio = await grab(page, "#edit-export-otio");
    assert.equal(otio.name, "Syok Open World cut.otio");
    const t = JSON.parse(otio.text); assert.equal(t.OTIO_SCHEMA, "Timeline.1");
    assert.equal(t.tracks.children[0].children.length, 3);
    const fcp = await grab(page, "#edit-export-fcpxml");
    assert.equal(fcp.name, "Syok Open World cut.fcpxml");
    assert.match(fcp.text, /^<\?xml version="1\.0"/); assert.match(fcp.text, /<fcpxml version="1\.10">/); assert.equal((fcp.text.match(/<asset-clip /g) || []).length, 3);
    assert.match(await page.locator("#status").innerText(), /Saved Syok Open World cut\.fcpxml \(3 kept cuts\)\. Nothing was sent anywhere\./);
  } },
  { name: "dropping a shot in the Film panel leaves its cut out of the files", async run({ page, assert }) {
    await page.click("#film-list li:nth-child(2) button");
    await page.click("#film-drop");
    await page.waitForFunction(() => document.getElementById("edit-export").dataset.kept === "2");
    const edl = await grab(page, "#edit-export-edl");
    assert.equal((edl.text.match(/^\d{3}  AX /gm) || []).length, 2);
    const t = JSON.parse((await grab(page, "#edit-export-otio")).text); assert.equal(t.tracks.children[0].children.length, 2);
    assert.equal(((await grab(page, "#edit-export-fcpxml")).text.match(/<asset-clip /g) || []).length, 2);
  } },
  { name: "with every shot dropped the buttons turn off again", async run({ page, assert }) {
    await page.click("#film-list li:nth-child(1) button"); await page.click("#film-drop");
    await page.click("#film-list li:nth-child(3) button"); await page.click("#film-drop");
    await page.waitForFunction(() => document.getElementById("edit-export").dataset.kept === "0");
    for (const f of ["edl", "otio", "fcpxml"]) assert.equal(await page.isDisabled(`#edit-export-${f}`), true);
  } },
  { name: "no request left the page's own server after it loaded", async run({ assert, responses, url }) {
    assert.deepEqual(responses.slice(afterLoad).map((r) => r.url), []);
    assert.deepEqual(responses.filter((r) => !r.url.startsWith(url)).map((r) => r.url), []);
  } },
];
main(steps);
