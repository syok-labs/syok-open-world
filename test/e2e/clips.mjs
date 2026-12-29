// e2e for the Library's real files (headless Chrome, no network): a recording lands in the Library by itself (colour and depth clip), plays, downloads and is
// still there after the page is closed and opened again; a picture and a sound from this computer can be added; a wrong file is refused; Delete asks twice and
// removes the bytes too.
import fs from "node:fs";
import { main, goRoute } from "./page.mjs";

const ids = (page) => page.locator("#library-list li[data-id]").evaluateAll((n) => n.map((x) => x.dataset.id).sort());
const files = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const r = indexedDB.open("syok-open-world-clips", 1);
  r.onerror = () => reject(r.error);
  r.onsuccess = () => { const q = r.result.transaction("data").objectStore("data").getAll(); q.onsuccess = () => { resolve(q.result.map((b) => ({ size: b.size, type: b.type }))); r.result.close(); }; };
}));
const until = (page, n) => page.waitForFunction((k) => document.getElementById("library-panel").dataset.files === String(k), n);
const wav = () => { // half a second of a 440 Hz tone, 8 kHz mono 16 bit
  const n = 4000, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(12000 * Math.sin(2 * Math.PI * 440 * i / 8000)), 44 + i * 2);
  return b;
};
const choose = (page, name, mimeType, buffer) => page.setInputFiles("#library-file", { name, mimeType, buffer });
let clipBytes = 0;

const steps = [
  { name: "pressing Record puts the colour clip and the depth clip in the Library, with a picture, length and size", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.click("#record");
    await page.waitForFunction(() => document.documentElement.dataset.recorded, null, { timeout: 420000 });
    clipBytes = (await page.evaluate(() => JSON.parse(document.documentElement.dataset.recorded))).clipBytes;
    await until(page, 2);
    await goRoute(page, "library");
    assert.deepEqual(await ids(page), ["whitebox-1", "whitebox-2"]);
    const text = await page.locator("#library-list").innerText();
    assert.match(text, /whitebox clip/); assert.match(text, /depth clip/); assert.match(text, /10\.0 s, 1280 by 720/);
    assert.equal(await page.locator("#library-list .lib-thumb img").count(), 2);
    assert.ok((await files(page)).some((f) => f.size === clipBytes && f.type === "video/mp4"));
  } },
  { name: "after closing and opening the page the clips are still there and play", async run({ page, assert }) {
    await page.reload(); await until(page, 2);
    await goRoute(page, "library");
    assert.deepEqual(await ids(page), ["whitebox-1", "whitebox-2"]);
    await page.click("#library-play-whitebox-1");
    await page.waitForFunction(() => document.getElementById("library-player-media")?.currentTime > 0.1);
    assert.equal(await page.evaluate(() => document.getElementById("library-player-media").videoWidth), 1280);
    await page.click("#library-player-close");
    await page.waitForFunction(() => !document.getElementById("library-player-media"));   // closing is announced a moment later
  } },
  { name: "the page says it is still busy until the Library has drawn its small pictures again", async run({ page, assert }) {
    await page.waitForFunction(() => !document.documentElement.dataset.keeping);
    const seen = await page.evaluate(async () => {
      const list = document.getElementById("library-list"), at = [], root = document.documentElement;
      const old = list.querySelector("img"), drawn = new Promise((go) => new MutationObserver((_, o) => { if (list.querySelector("img") && list.querySelector("img") !== old) { o.disconnect(); at.push(root.dataset.keeping ?? "done"); go(); } }).observe(list, { childList: true }));
      document.dispatchEvent(new CustomEvent("syok:library")); at.push(root.dataset.keeping ?? "done");
      await drawn; return at;
    });
    assert.ok(seen.length === 2 && seen.every((v) => Number(v) >= 1), `busy at the start and when the pictures were drawn: ${seen}`);
    await page.waitForFunction(() => !document.documentElement.dataset.keeping);
  } },
  { name: "Download saves the same bytes", async run({ page, assert }) {
    const [d] = await Promise.all([page.waitForEvent("download"), page.click("#library-download-whitebox-1")]);
    assert.match(d.suggestedFilename(), /whitebox clip\.mp4$/);
    assert.equal(fs.statSync(await d.path()).size, clipBytes);
  } },
  { name: "a picture and a sound from this computer are kept; a wrong or broken file is refused and leaves nothing behind", async run({ page, assert }) {
    await page.click("#library-box summary");
    await choose(page, "Sheet.png", "image/png", await page.screenshot());
    assert.equal(await page.inputValue("#library-title"), "Sheet"); assert.equal(await page.inputValue("#library-type"), "reference");
    await page.click("#library-add"); await until(page, 3);
    assert.deepEqual(await ids(page), ["reference-1"]);
    await page.waitForFunction(() => !document.getElementById("library-add").disabled);
    await choose(page, "Tone.wav", "audio/wav", wav());
    assert.equal(await page.inputValue("#library-type"), "sound");
    await page.click("#library-add"); await until(page, 4);
    assert.match(await page.locator('#library-list li[data-id="sound-1"]').innerText(), /0\.5 s/);
    await page.waitForFunction(() => !document.getElementById("library-add").disabled);
    await choose(page, "notes.txt", "text/plain", Buffer.from("hello"));
    assert.match(await page.locator("#library-status").innerText(), /cannot be kept/);
    await choose(page, "broken.mp4", "video/mp4", Buffer.from("not a video"));
    await page.click("#library-add");
    await page.waitForFunction(() => /cannot open that file/.test(document.getElementById("library-status").textContent));
    assert.equal((await files(page)).length, 4);
    assert.equal((await ids(page)).length, 3);   // two clips and the sound; the picture is under Uploads
  } },
  { name: "Delete asks twice for a real file, then the bytes are gone too", async run({ page, assert }) {
    await page.click("#library-delete-sound-1");
    assert.match(await page.locator("#library-delete-sound-1").innerText(), /Press again to delete/);
    assert.equal((await files(page)).length, 4);
    await page.click("#library-delete-sound-1"); await until(page, 3);
    assert.deepEqual(await ids(page), ["whitebox-1", "whitebox-2"]);
    assert.equal((await files(page)).length, 3);
  } },
];
main(steps, { screenshot: "clips.png", timeout: 60000 });
