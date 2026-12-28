// e2e for the Film Editor (headless Chrome, no network). The page itself makes three short test clips in which every frame has its own shade, a voice and a
// music file with their own pitch, and a picture. They are put on layers, trimmed, split, moved, faded and mixed; the film survives a reload; the preview shows the right
// frame; and the exported MP4 is opened again and checked frame by frame and pitch by pitch.
import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process";
import { main, goRoute, OUT } from "./page.mjs";

const until = (page, n) => page.waitForFunction((k) => document.querySelectorAll("#fe-bin button").length === k, n);
const items = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:film-editor:film")).items.map((i) => ({ ...i, asset: undefined })));
const status = (page) => page.locator("#fe-status").innerText();
const pick = (page, title) => page.click(`#fe-bin button[title='Add "${title}" to the film']`);
const seek = (page, frame) => page.evaluate(async (n) => {
  const press = (key, shiftKey = false) => window.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, shiftKey, bubbles: true, cancelable: true }));
  press("Home"); for (let i = 0; i < Math.floor(n / 24); i++) press("ArrowRight", true); for (let i = 0; i < n % 24; i++) press("ArrowRight");
}, frame);
const shade = (page, x = 0.5, y = 0.5) => page.evaluate(([px, py]) => { const c = document.getElementById("fe-canvas"); return [...c.getContext("2d").getImageData(Math.floor(c.width * px), Math.floor(c.height * py), 1, 1).data].slice(0, 3); }, [x, y]);
const near = (a, b, by = 10) => a.every((v, i) => Math.abs(v - b[i]) <= by);
async function waitShade(page, want, by = 10, y = 0.5) {
  for (let i = 0; i < 60; i++) { if (near(await shade(page, 0.5, y), want, by)) return; await page.waitForTimeout(100); }
  throw new Error(`the preview shows ${await shade(page, 0.5, y)} at height ${y}, expected ${want}`);
}
// frame i of clip c is one flat colour: its own channel carries 60 + 3 * i
const colour = (c, i) => [0, 1, 2].map((k) => (k === c ? 60 + 3 * i : 20));

// in the page: 48-frame clips (2 s at 24), keyframe only at the start so exact seeking is really tested; the first one has its own 300 Hz sound
const makeMedia = () => (async () => {
  const mb = await import("./vendor/mediabunny/mediabunny.min.mjs");
  const tone = (hz, seconds, rate = 48000) => { const b = new AudioBuffer({ length: seconds * rate, sampleRate: rate, numberOfChannels: 1 }), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = 0.4 * Math.sin(2 * Math.PI * hz * i / rate); return b; };
  const out = {};
  for (const c of [0, 1, 2]) {
    const canvas = new OffscreenCanvas(320, 180), g = canvas.getContext("2d");
    const o = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
    const v = new mb.CanvasSource(canvas, { codec: "avc", quality: mb.QUALITY_VERY_HIGH, keyFrameInterval: 60 }); o.addVideoTrack(v, { frameRate: 24 });
    const a = c === 0 ? new mb.AudioBufferSource({ codec: "opus", quality: mb.QUALITY_HIGH }) : null; if (a) o.addAudioTrack(a);
    await o.start(); if (a) await a.add(tone(300, 2));
    for (let i = 0; i < 48; i++) { g.fillStyle = `rgb(${[0, 1, 2].map((k) => (k === c ? 60 + 3 * i : 20)).join()})`; g.fillRect(0, 0, 320, 180); await v.add(i / 24, 1 / 24); }
    await o.finalize(); out[`Shot ${c + 1}.mp4`] = ["video/mp4", [...new Uint8Array(o.target.buffer)]];
  }
  for (const [name, hz, s] of [["Voice.wav", 1000, 2], ["Music.wav", 3000, 40]]) {
    const o = new mb.Output({ format: new mb.WavOutputFormat(), target: new mb.BufferTarget() }), a = new mb.AudioBufferSource({ codec: "pcm-s16" });
    o.addAudioTrack(a); await o.start(); await a.add(tone(hz, s, 8000)); await o.finalize(); out[name] = ["audio/wav", [...new Uint8Array(o.target.buffer)]];
  }
  const p = new OffscreenCanvas(100, 100), g = p.getContext("2d"); g.fillStyle = "#ffffff"; g.fillRect(0, 0, 100, 100);
  out["Logo.png"] = ["image/png", [...new Uint8Array(await (await p.convertToBlob()).arrayBuffer())]];
  return out;
})();
// in the page: colours of chosen frames and loudness of each pitch in chosen half seconds of an MP4
const inspect = async ([bytes, frames, halves]) => {
  const mb = await import("./vendor/mediabunny/mediabunny.min.mjs");
  const input = new mb.Input({ source: new mb.BlobSource(new Blob([new Uint8Array(bytes)])), formats: mb.ALL_FORMATS });
  const v = await input.getPrimaryVideoTrack(), sink = new mb.CanvasSink(v), a = await input.getPrimaryAudioTrack(), stats = await v.computePacketStats(), colours = {};
  for (const [n, x, y] of frames) { const { canvas } = await sink.getCanvas((n + 0.5) / 24); const w = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d"); w.drawImage(canvas, 0, 0); colours[`${n}@${x},${y}`] = [...w.getImageData(Math.floor(canvas.width * x), Math.floor(canvas.height * y), 1, 1).data].slice(0, 3); }
  const sound = a && await new OfflineAudioContext(1, 1, 48000).decodeAudioData(new Uint8Array(bytes).buffer), d = sound?.getChannelData(0);
  const level = (hz, t) => { let s = 0, c = 0; const from = Math.round((t + 0.05) * 48000), n = 9600; for (let i = 0; i < n; i++) { const p = 2 * Math.PI * hz * i / 48000, x = d[from + i] ?? 0; s += x * Math.sin(p); c += x * Math.cos(p); } return Math.round(2000 * Math.hypot(s, c) / n) / 1000; };
  return { packets: stats.packetCount, seconds: await input.computeDuration(), width: await v.getDisplayWidth(), sound: await a?.getCodec(), colours, levels: halves.map((t) => [300, 1000, 3000].map((hz) => level(hz, t))) };
};
let exported = null;

const steps = [
  { name: "files from this computer land in Your clips; a wrong file is explained", async run({ page, assert }) {
    await goRoute(page, "film-editor"); await page.waitForSelector("#route-film-editor[data-ready]");
    assert.match(await page.locator("#fe-bin").innerText(), /No clips yet/);
    assert.equal(await page.isDisabled("#fe-export"), true);
    const made = await page.evaluate(makeMedia);
    await page.setInputFiles("#fe-file", [...Object.entries(made).map(([name, [mimeType, data]]) => ({ name, mimeType, buffer: Buffer.from(data) })), { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("x") }]);
    await until(page, 6);
    await page.waitForFunction(() => /Added 6 files/.test(document.getElementById("fe-status").textContent));
    assert.match(await status(page), /notes\.txt: This kind of file cannot be kept/);
  } },
  { name: "three shots line up one after another; the preview shows exactly the asked frame, across a cut", async run({ page, assert }) {
    for (const t of ["Shot 1", "Shot 2", "Shot 3"]) await pick(page, t);
    assert.deepEqual((await items(page)).map((i) => [i.track, i.start, i.length]), [["main", 0, 48], ["main", 48, 48], ["main", 96, 48]]);
    for (const [f, c, i] of [[0, 0, 0], [17, 0, 17], [47, 0, 47], [48, 1, 0], [100, 2, 4], [31, 0, 31]]) { await seek(page, f); await waitShade(page, colour(c, i), 6); }
    assert.match(await page.locator("#fe-clock").innerText(), /00:01:07 of 00:06:00/);
  } },
  { name: "split, delete and close the gap, undo and redo", async run({ page, assert }) {
    await seek(page, 60); await page.click("#fe-item-2");
    await page.keyboard.press("s");
    assert.deepEqual((await items(page)).map((i) => [i.start, i.length, i.offset]), [[0, 48, 0], [48, 12, 0], [96, 48, 0], [60, 36, 12]]);
    await page.click("#fe-item-2"); await page.click("#fe-delete-close");
    assert.deepEqual((await items(page)).map((i) => [i.start, i.length, i.offset]), [[0, 48, 0], [84, 48, 0], [48, 36, 12]]);
    await seek(page, 48); await waitShade(page, colour(1, 12), 6);
    await page.keyboard.press("Control+z"); assert.equal((await items(page)).length, 4);
    await page.keyboard.press("Control+Shift+z"); assert.equal((await items(page)).length, 3);
  } },
  { name: "drag an end to trim, drag the middle to another layer, and let it snap", async run({ page, assert }) {
    const box = async (sel) => page.locator(sel).boundingBox();
    const drag = async (from, dx, dy = 0) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 }); await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 }); await page.mouse.up(); };
    await page.locator("#fe-time").scrollIntoViewIfNeeded(); await seek(page, 0);
    let b = await box("#fe-item-3");
    await drag({ x: b.x + b.width - 3, y: b.y + b.height / 2 }, -32);
    assert.deepEqual((await items(page)).find((i) => i.id === "item-3").length, 24);
    b = await box("#fe-item-3"); const up = await box('[data-track="over"]'), here = await box('[data-track="main"]');
    await drag({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, 35, up.y - here.y);
    const moved = (await items(page)).find((i) => i.id === "item-3"); assert.equal(moved.track, "over"); assert.ok(Math.abs(moved.start - 110) <= 1, `start ${moved.start}`);
    await drag({ x: (await box("#fe-item-3")).x + 14, y: up.y + up.height / 2 }, -32);   // lands 1 or 2 frames from the end of the item below: it snaps to it
    assert.equal((await items(page)).find((i) => i.id === "item-3").start, 84);
    await page.click("#fe-undo"); await page.click("#fe-undo"); await page.click("#fe-undo");
    assert.deepEqual((await items(page)).map((i) => [i.track, i.start, i.length]), [["main", 0, 48], ["main", 84, 48], ["main", 48, 36]]);
  } },
  { name: "a title, a picture, a voice and music on their own layers, with words, size, volume and fades", async run({ page, assert }) {
    await seek(page, 24); await page.click("#fe-title");
    await page.fill("#fe-text", "███"); await page.locator("#fe-text").dispatchEvent("change");
    await page.fill("#fe-letter", "20"); await page.locator("#fe-letter").dispatchEvent("change"); await page.fill("#fe-color", "#ff00ff"); await page.locator("#fe-color").dispatchEvent("change");
    await waitShade(page, [255, 0, 255], 12);
    await seek(page, 0); await pick(page, "Logo");
    for (const [id, v] of [["#fe-scale", "20"], ["#fe-x", "10"], ["#fe-y", "15"]]) { await page.fill(id, v); await page.locator(id).dispatchEvent("change"); }
    await seek(page, 48); await pick(page, "Voice"); await seek(page, 0); await pick(page, "Music");
    await page.fill("#fe-volume", "50"); await page.locator("#fe-volume").dispatchEvent("change");
    const f = Object.fromEntries((await items(page)).map((i) => [i.name, i]));
    assert.deepEqual([f.Title.track, f.Logo.track, f.Voice.track, f.Music.track], ["titles", "over", "voice", "music"]);
    assert.deepEqual([f.Voice.start, f.Music.volume, f.Logo.scale], [48, 0.5, 20]);
    // end the 40 second music with the pictures (5.5 s), and fade it out over the last second
    const id = f.Music.id; await page.evaluate((id) => { const n = document.getElementById(`fe-${id}`); n.focus(); }, id);
    await seek(page, 132); await page.keyboard.press("s"); await page.keyboard.press("Delete");
    await page.click(`#fe-${id}`); await page.fill("#fe-fade-out", "1"); await page.locator("#fe-fade-out").dispatchEvent("change");
    const m = (await items(page)).find((i) => i.id === id); assert.deepEqual([m.length, m.fadeOut], [132, 24]);
    await page.fill("#fe-volume", "900"); await page.locator("#fe-volume").dispatchEvent("change");
    assert.match(await status(page), /volume must be 0 to 200/); assert.equal(await page.inputValue("#fe-volume"), "50");
  } },
  { name: "a value typed but not entered goes to its own item, not to the one pressed next; the keyboard keeps its place", async run({ page, assert }) {
    await page.click("#fe-item-1"); await page.fill("#fe-volume", "30"); await page.locator("#fe-item-3").click({ position: { x: 30, y: 10 } });
    const v = async () => Object.fromEntries((await items(page)).map((i) => [i.id, i.volume]));
    assert.deepEqual([(await v())["item-1"], (await v())["item-3"]], [0.3, 1]); assert.equal(await page.getAttribute("#fe-item-3", "aria-pressed"), "true");
    await page.keyboard.press("Control+z"); assert.equal((await v())["item-1"], 1);
    await page.click("#fe-mute-voice"); assert.equal(await page.evaluate(() => document.activeElement.id), "fe-mute-voice"); await page.click("#fe-mute-voice");
  } },
  { name: "the film and its clips are still there after the page is opened again", async run({ page, assert }) {
    const before = await items(page);
    await page.reload(); await page.waitForSelector("#route-film-editor[data-ready]");
    assert.deepEqual(await items(page), before); assert.equal(await page.locator(".fe-item").count(), before.length); assert.equal(await page.locator('.fe-item[data-lost="true"]').count(), 0);
    await seek(page, 90); await waitShade(page, colour(2, 6), 6, 0.9);   // below the title
  } },
  { name: "Play moves through the film in step with the clock and stops at the end", async run({ page, assert }) {
    await seek(page, 72); await page.click("#fe-play");
    await page.waitForFunction(() => document.getElementById("fe-play").textContent === "Pause");
    await page.waitForFunction(() => { const c = document.getElementById("fe-canvas"), d = c.getContext("2d").getImageData(c.width / 2, c.height * 0.9, 1, 1).data; return d[2] > 100; });   // the third shot came up by itself
    await page.waitForFunction(() => document.getElementById("fe-play").textContent === "Play", null, { timeout: 15000 });
    assert.match(await page.locator("#fe-clock").innerText(), /^00:05:11/);
  } },
  { name: "Export writes one MP4 with the right frames, the title, the picture and the mixed sounds", async run({ page, assert }) {
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), page.click("#fe-export")]);
    assert.equal(d.suggestedFilename(), "My film.mp4");
    const file = path.join(OUT, "film.mp4"); await d.saveAs(file); exported = fs.readFileSync(file);
    await page.waitForFunction(() => document.getElementById("route-film-editor").dataset.exported);
    const frames = [[0, 0.5, 0.9], [23, 0.5, 0.9], [47, 0.5, 0.9], [48, 0.5, 0.9], [83, 0.5, 0.9], [84, 0.5, 0.9], [131, 0.5, 0.9], [30, 0.5, 0.5], [10, 0.1, 0.15]];
    const r = await page.evaluate(inspect, [[...exported], frames, [0, 1.5, 2, 3.5, 4.0, 5.0]]);
    assert.equal(r.packets, 132); assert.ok(Math.abs(r.seconds - 5.5) < 0.05, `${r.seconds} s`); assert.equal(r.width, 1280);
    const want = { "0@0.5,0.9": colour(0, 0), "23@0.5,0.9": colour(0, 23), "47@0.5,0.9": colour(0, 47), "48@0.5,0.9": colour(1, 12), "83@0.5,0.9": colour(1, 47), "84@0.5,0.9": colour(2, 0), "131@0.5,0.9": colour(2, 47), "30@0.5,0.5": [255, 0, 255], "10@0.1,0.15": [255, 255, 255] };
    for (const [k, v] of Object.entries(want)) assert.ok(near(r.colours[k], v, 12), `frame ${k}: ${r.colours[k]}, expected ${v}`);
    // [the first shot's own sound, voice, music] per half second: 0.4 loud each, the music at half volume and fading out in the last second
    const [a, b, c, e, g, h] = r.levels, is = (v, w, by = 0.05) => Math.abs(v - w) < by;
    assert.ok(is(a[0], 0.4) && is(a[1], 0) && is(a[2], 0.2) && is(b[0], 0.4) && is(b[1], 0), JSON.stringify(r.levels));
    assert.ok(is(c[0], 0) && is(c[1], 0.4) && is(c[2], 0.2) && is(e[1], 0.4) && is(g[1], 0) && is(g[2], 0.2) && h[2] < 0.12 && h[2] > 0.01, JSON.stringify(r.levels));
    console.log(`     sound ${r.sound}, levels ${JSON.stringify(r.levels)}`);
    if (spawnSync("ffprobe", ["-version"]).status === 0) {
      const p = JSON.parse(spawnSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "stream=codec_name,codec_type,nb_read_frames,width,height", "-of", "json", file], { encoding: "utf8" }).stdout).streams;
      assert.equal(p.find((s) => s.codec_type === "video").nb_read_frames, "132"); assert.ok(p.some((s) => s.codec_type === "audio")); console.log(`     ffprobe: ${p.map((s) => s.codec_name).join(", ")}`);
    }
  } },
  { name: "Keep a copy puts the film in the Library; Put in film brings a clip back; a file that is gone is named", async run({ page, assert }) {
    await page.click("#fe-export-keep"); await until(page, 7);
    await goRoute(page, "library"); await page.waitForSelector("#library-film-take-1", { state: "attached" });
    await page.click("#library-film-take-1");
    await page.waitForFunction(() => document.documentElement.dataset.route === "film-editor" && /Added "My film"/.test(document.getElementById("fe-status").textContent));
    assert.equal((await items(page)).at(-1).length, 132); await page.keyboard.press("Control+z");
    await goRoute(page, "library"); await page.click("#library-delete-sound-1");
    assert.match(await page.locator("#library-status").innerText(), /used in your film/);
    await page.click("#library-delete-sound-1"); await page.waitForFunction(() => document.getElementById("library-panel").dataset.files === "6");
    await goRoute(page, "film-editor"); await page.click("#fe-export");
    await page.waitForFunction(() => /file of "(Voice|Music)" is not in this browser/.test(document.getElementById("fe-export-text").textContent));
  } },
  { name: "a file deleted in the Library leaves the clips here at once, and what used it is marked", async run({ page, assert }) {
    assert.equal(await page.locator("#fe-bin button").count(), 6); assert.ok(await page.locator('.fe-item[data-lost="true"]').count() >= 1);
  } },
  { name: "one clip on three layers at once: each keeps its own frame in the export", async run({ page, assert }) {
    await page.evaluate(() => document.getElementById("fe-new").click()); await page.click("#fe-add-picture-layer");
    for (const [layer, drop, x] of [["main", 0, 17], ["over", 10, 50], ["titles", 20, 83]]) {   // a third of the width each, from frame 0, 10 and 20 of the clip
      await seek(page, 0); if (await page.getAttribute(`#fe-target-${layer}`, "aria-pressed") !== "true") await page.click(`#fe-target-${layer}`);
      await pick(page, "Shot 3");
      if (drop) { await seek(page, drop); await page.keyboard.press("s"); await page.keyboard.press("ArrowLeft"); }
      if (drop) { const cut = (await items(page)).filter((i) => i.track === layer).sort((a, b) => a.start - b.start); await page.click(`#fe-${cut[0].id}`, { position: { x: 3, y: 10 } }); await page.click("#fe-delete-close"); await page.click(`#fe-${cut[1].id}`); }
      for (const [id, n] of [["#fe-scale", 30], ["#fe-x", x]]) { await page.fill(id, String(n)); await page.locator(id).press("Enter"); }
    }
    const [d] = await Promise.all([page.waitForEvent("download"), page.click("#fe-export")]);
    const frames = [[5, 0.17, 0.5], [5, 0.5, 0.5], [5, 0.83, 0.5]], bytes = [...fs.readFileSync(await d.path())];
    const { colours } = await page.evaluate(inspect, [bytes, frames, []]);
    [5, 15, 25].forEach((n, i) => { const k = frames[i], got = colours[`${k[0]}@${k[1]},${k[2]}`]; assert.ok(near(got, colour(2, n), 8), `${got}, expected ${colour(2, n)}`); });
  } },
  { name: "a stopped export saves nothing", async run({ page, assert }) {
    await page.evaluate(() => { document.getElementById("fe-new").click(); }); await pick(page, "Shot 1");
    const said = await page.evaluate(() => { document.getElementById("fe-export").click(); document.getElementById("fe-export-stop").click(); return document.getElementById("fe-export-text").textContent; });
    assert.equal(said, "Stopping...", "Stop answers at once");
    await page.waitForFunction(() => /Export stopped/.test(document.getElementById("fe-export-text").textContent));
    assert.equal(await page.isDisabled("#fe-export"), false);
  } },
  { name: "a film layout from Templates: its guide notes show in the preview and are never in the saved film; the real title is", async run({ page, assert }) {
    await page.evaluate(async () => {
      const { ENTRIES } = await import("./editor/src/templates/films.mjs");
      localStorage.setItem("syok-open-world:film-editor:film", JSON.stringify(ENTRIES.find((e) => e.id === "film_advert_15").film()));
    });
    await page.reload(); await page.waitForSelector("#route-film-editor[data-ready]");
    assert.equal(await page.locator('.fe-track[data-guide="true"]').count(), 3);
    assert.equal(await page.locator('[data-track="layer-3"] .fe-guide').innerText(), "Guide: not in the saved film");
    // in the preview: frame 30 holds only the first shot note (white words and a yellow dashed outline, in the lower part)
    await seek(page, 30);
    await page.waitForFunction(() => {
      const c = document.getElementById("fe-canvas"), d = c.getContext("2d").getImageData(0, Math.floor(c.height * 0.7), c.width, Math.floor(c.height * 0.3)).data;
      let white = 0, yellow = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200) white++; if (d[i] > 200 && d[i + 1] > 170 && d[i + 2] < 90) yellow++; }
      return white > 100 && yellow > 100;
    });
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 180000 }), page.click("#fe-export")]);
    const bytes = [...fs.readFileSync(await d.path())];
    // the exported MP4: how many bright or yellow pixels each chosen frame has, in the middle (the title card) and in the lower part (where the notes were)
    const r = await page.evaluate(async ([bytes, frames]) => {
      const mb = await import("./vendor/mediabunny/mediabunny.min.mjs");
      const input = new mb.Input({ source: new mb.BlobSource(new Blob([new Uint8Array(bytes)])), formats: mb.ALL_FORMATS });
      const v = await input.getPrimaryVideoTrack(), sink = new mb.CanvasSink(v), out = { packets: (await v.computePacketStats()).packetCount, frames: [] };
      for (const n of frames) {
        const { canvas } = await sink.getCanvas((n + 0.5) / 24), g = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d"); g.drawImage(canvas, 0, 0);
        const count = (from, to) => { const px = g.getImageData(0, Math.floor(canvas.height * from), canvas.width, Math.floor(canvas.height * (to - from))).data; let lit = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 60 || px[i + 1] > 60) lit++; return lit; };
        out.frames.push({ n, middle: count(0.3, 0.6), notes: count(0.7, 1) });
      }
      return out;
    }, [bytes, [0, 30, 150, 263, 300, 359]]);
    assert.equal(r.packets, 360);
    // "Bring back my earlier film" swaps two kept films: the guide flag goes out and comes back with each
    await page.evaluate(() => localStorage.setItem("syok-open-world:film-editor:before-template", localStorage.getItem("syok-open-world:film-editor:film")));
    await page.reload(); await page.waitForSelector("#route-film-editor[data-ready]");
    await page.click("#fe-new"); assert.equal(await page.locator('.fe-track[data-guide="true"]').count(), 0);
    await page.click("#fe-earlier");
    await page.waitForFunction(() => document.querySelectorAll('.fe-track[data-guide="true"]').length === 3);
    for (const f of r.frames) { assert.equal(f.notes, 0, `a guide note is in exported frame ${f.n}`); assert.ok(f.n < 264 ? f.middle === 0 : f.middle > 500, `frame ${f.n}: ${f.middle} lit pixels in the middle`); }
    // with the title card gone there are only notes left: nothing is exported, and the page says why
    const card = await page.locator('[data-track="titles"] .fe-item').getAttribute("data-item");
    await page.evaluate((id) => document.getElementById(`fe-${id}`).focus(), card); await page.keyboard.press("Delete");
    await page.click("#fe-export");
    await page.waitForFunction(() => /only guide notes/.test(document.getElementById("fe-export-text").textContent));
  } },
];
main(steps, { screenshot: "filmeditor.png", timeout: 30000 });
