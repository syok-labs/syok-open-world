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
    assert.doesNotMatch(edl.text + otio.text + fcp.text, /SOUND|syok_sound|<note>/);   // no cues yet: no sound text at all
  } },
  { name: "sound cues saved in the Sound panel appear as plain text in the EDL, OTIO and Final Cut XML, on the first shot only", async run({ page, assert }) {
    await page.click("#sound-add-music"); await page.click("#sound-add-ambience");
    await page.click("#sound-save");
    await page.waitForFunction(() => /2 cues/.test(document.querySelector("#sound-shots li:first-child button").textContent));
    const edl = await grab(page, "#edit-export-edl");
    const lines = edl.text.split("\n").filter((l) => l.startsWith("* SOUND:"));
    assert.equal(lines.length, 2); assert.ok(lines.every((l) => /^\* SOUND: (music|ambience) \d+(\.\d+)?-\d+(\.\d+)? s: [^\n]+$/.test(l)), lines.join("|"));
    const ev1 = edl.text.split("\n\n")[1];
    assert.match(ev1, /^001  AX /); assert.match(ev1, /\* CAMERA: cam-wide\n\* SOUND: music /);
    const t = JSON.parse((await grab(page, "#edit-export-otio")).text);
    const [a, b, c] = t.tracks.children[0].children;
    assert.equal(a.metadata.syok_sound.music.length, 1); assert.equal(a.metadata.syok_sound.ambience.length, 1); assert.deepEqual(a.metadata.syok_sound.spoken, []);
    assert.equal(typeof a.metadata.syok_sound.music[0].text, "string"); assert.ok(a.metadata.syok_sound.music[0].end > a.metadata.syok_sound.music[0].start);
    assert.equal(b.metadata.syok_sound, undefined); assert.equal(c.metadata.syok_sound, undefined);
    const fcp = (await grab(page, "#edit-export-fcpxml")).text;
    assert.equal((fcp.match(/<note>SOUND /g) || []).length, 1); assert.match(fcp, /<asset-clip ref="r2" name="cam-wide"[^>]*>\n\s*<note>SOUND music /);
    assert.equal((fcp.match(/<asset-clip /g) || []).length, 3);
  } },
  { name: "the clip file chosen in the Film panel is the file the three exports link to; a refused name shows a plain message and downloads nothing", async run({ page, assert }) {
    const pick = (name) => page.setInputFiles("#film-clip-file", { name, mimeType: "video/mp4", buffer: Buffer.alloc(64) });
    await pick("Harbour take 2.mp4");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.clipName === "Harbour take 2.mp4");
    const edl = await grab(page, "#edit-export-edl");
    assert.match(edl.text, /\* SOURCE FILE: Harbour take 2\.mp4\n/); assert.doesNotMatch(edl.text, /Whitebox clip\.mp4/);
    const t = JSON.parse((await grab(page, "#edit-export-otio")).text);
    assert.equal(t.tracks.children[0].children[0].media_references.DEFAULT_MEDIA.target_url, "Harbour take 2.mp4");
    const fcp = (await grab(page, "#edit-export-fcpxml")).text;
    assert.match(fcp, /<asset id="r2" name="Harbour take 2\.mp4"/); assert.match(fcp, /src="Harbour%20take%202\.mp4"/);
    assert.match(await page.locator("#status").innerText(), /linked to Harbour take 2\.mp4/);
    await pick(`${"x".repeat(90)}.mp4`);
    let downloads = 0; page.on("download", () => { downloads += 1; });
    await page.click("#edit-export-edl");
    assert.match(await page.locator("#edit-export-status").innerText(), /takes up to 80/); assert.match(await page.locator("#status").innerText(), /takes up to 80/);
    await page.waitForTimeout(300); assert.equal(downloads, 0);
    await page.setInputFiles("#film-clip-file", []);                                                  // no file chosen again: the usual default name is back
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.clipName === "");
    assert.match((await grab(page, "#edit-export-edl")).text, /\* SOURCE FILE: Whitebox clip\.mp4\n/);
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
