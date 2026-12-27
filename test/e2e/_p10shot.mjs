import path from "node:path";
import { runPage, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";
const mk = (items, hour, eye, at) => worldToFragment(applyOperations(createWorld("Looks"), [...items,
  { op: "set_sky", hour },
  { op: "add_camera", id: "cam-1", name: "Camera 1", focalLength: 35 },
  { op: "add_keyframe", camera: "cam-1", t: 0, position: eye, target: at }]));
const car = mk([{ op: "add_item", layer: "build", id: "car-1", kind: "car", position: [0, 0, 0] }, { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [0, 0, -12] }], 13, [6, 3, 7], [0, 0.8, 0]);
const night = mk([{ op: "add_item", layer: "build", id: "tower-1", kind: "tower", position: [-7, 0, 0] }, { op: "add_item", layer: "build", id: "light-1", kind: "lighthouse", position: [8, 0, 0] }], 22, [0, 8, 38], [0, 8, 0]);
const steps = [["car", car], ["night", night]].map(([n, h]) => ({ name: n, async run({ page, url }) {
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.goto(`${url}?finish=good&finish-test=1&n=${n}#`.slice(0,-1) + h, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("#viewport canvas")?.dataset.draws > 2);
  await page.waitForTimeout(1500);
  const b = await page.evaluate(() => { const s = document.getElementById("camera-view") || null; return null; });
  await page.screenshot({ path: path.join(OUT, `p10-${n}.png`) });
} }));
const r = await runPage(steps, { screenshot: "p10-shot.png" });
process.exit(r.ok ? 0 : 1);
