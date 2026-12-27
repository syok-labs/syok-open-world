// e2e: a clip recorded in the Scene Builder has the sky photo in it. It was a step of assets-sky.mjs; recording draws every frame on a software
// renderer and takes minutes, so it has a file and a job of its own. First the page is brought to the state the recording starts from, by the same
// step assets-sky.mjs runs (level good, 900 x 600, photo saved, loaded again after a reload, things standing in it). Stand-in Poly Haven, no network.
import { main } from "./page.mjs";
import { unexpected, standing, count, beforeGoto } from "./skypage.mjs";

const steps = [
  standing,
  { name: "a recorded clip has the photo in it", async run({ page, assert }) {
    await page.locator("#starter-shoot").click();
    await page.waitForFunction(() => /Starter shoot ready/.test(document.getElementById("record-status").textContent));
    // A wait, not a check. Measured on 27 Dec 2026: this step takes 220 to 270 s on the usual CI machine; a slow one draws every 3D step about
    // 1.8 times slower ("level best" 192 s instead of 111 s) and the recording passed 400 s. Nothing else runs in this job, so it may take 900 s.
    const clip = page.waitForEvent("download", { timeout: 900000 });
    await page.locator("#record").click();
    const path = await (await clip).path();
    const fs = await import("node:fs");
    const found = await page.evaluate(async (b64) => {
      const v = document.createElement("video"); v.muted = true;
      v.src = "data:video/mp4;base64," + b64;   // an address inside itself: seeking it makes no request that could be cut off
      await new Promise((r, no) => { v.onloadeddata = r; v.onerror = () => no(new Error("cannot play the clip")); });
      const c = new OffscreenCanvas(v.videoWidth, v.videoHeight), g = c.getContext("2d"), out = { n: 0 };
      for (const t of [0.1, 3.5, 7, 9.5]) {
        v.currentTime = t; await new Promise((r) => { v.onseeked = r; });
        g.drawImage(v, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        for (let i = 0; i < d.length; i += 16) {
          const [r, gr, b] = [d[i], d[i + 1], d[i + 2]];
          if ((r > 150 && gr < 110 && b > 110) || (r < 110 && gr > 140 && b > 150 && Math.abs(b - gr) < 45) || (r > 160 && gr > 140 && b < 110) || (b > 160 && r < 170 && gr < 120)) out.n++;
        }
      }
            return out.n;
    }, fs.readFileSync(path).toString("base64"));
    assert.ok(found > 300, `the photo's colours are in the recorded frames (${found})`);
    await page.waitForFunction(() => !!document.documentElement.dataset.recorded, null, { timeout: 400000 });
  } },
  { name: "no request left this machine", async run({ assert }) {
    assert.deepEqual(unexpected, [], "no request to any other outside address");
  } },
];

await main(steps, { screenshot: "assets-sky-record.png", timeout: 180000, initScript: count, beforeGoto });
