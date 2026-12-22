// Depth-occlusion check: does a mesh in front of a splat hide it, and a splat in front of a mesh hide the mesh?
// Same camera, same objects, only depth order swapped; pixels read with gl.readPixels. Exits non-zero on any failed assertion.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
const root = path.dirname(fileURLToPath(import.meta.url));
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".wasm": "application/wasm" };
const server = http.createServer((req, res) => {
  const p = path.normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
  const f = path.join(root, p === "/" ? "occlusion.html" : p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;
const isGreen = ([r, g, b]) => g > 200 && r < 60 && b < 60;
const isMagenta = ([r, g, b]) => r > 200 && b > 200 && g < 60;
const isBlack = ([r, g, b]) => r < 20 && g < 20 && b < 20;
let code = 0, browser, pageErr = null; const fails = [];
const check = (label, name, got, want, fn) => { const ok = fn(got); console.log(`  ${ok ? "ok  " : "FAIL"} ${label} @${name}: got rgb(${got}) expected ${want}`); if (!ok) fails.push(`${label} @${name}`); };
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on("console", m => console.log("[page]", m.text())); page.on("pageerror", e => { pageErr = e.message; console.log("[pageerror]", e.message); });
  await page.goto(url);
  await Promise.race([new Promise((_, rej) => { const iv = setInterval(() => pageErr && (clearInterval(iv), rej(new Error("pageerror: " + pageErr))), 200); }), page.waitForFunction(() => window.__ready, null, { timeout: 120000, polling: 250 })]);
  if (pageErr) throw new Error("pageerror: " + pageErr);
  console.log("info:", JSON.stringify(await page.evaluate(() => window.__info)));
  const cap = (o) => page.evaluate((o) => window.__capture(o), o);
  const ctl1 = await cap("meshOnly"), ctl2 = await cap("splatOnly"), A = await cap("meshFront"), B = await cap("splatFront");
  console.log("sample points (px):", JSON.stringify(A.points));
  console.log("control: mesh alone"); check("mesh alone", "meshOnlyRegion", ctl1.out.meshOnlyRegion, "green", isGreen); check("mesh alone", "empty", ctl1.out.empty, "black", isBlack);
  console.log("control: splat alone"); check("splat alone", "splatOnlyRegion", ctl2.out.splatOnlyRegion, "magenta", isMagenta); check("splat alone", "empty", ctl2.out.empty, "black", isBlack);
  console.log("frame A: mesh IN FRONT of splat (mesh must hide splat in the overlap)");
  check("A", "meshOnlyRegion", A.out.meshOnlyRegion, "green", isGreen); check("A", "splatOnlyRegion", A.out.splatOnlyRegion, "magenta", isMagenta);
  check("A", "overlapRegion", A.out.overlapRegion, "GREEN (mesh hides splat)", isGreen);
  console.log("frame B: splat IN FRONT of mesh (splat must hide mesh in the overlap)");
  check("B", "meshOnlyRegion", B.out.meshOnlyRegion, "green", isGreen); check("B", "splatOnlyRegion", B.out.splatOnlyRegion, "magenta", isMagenta);
  check("B", "overlapRegion", B.out.overlapRegion, "MAGENTA (splat hides mesh)", isMagenta);
  const differ = A.out.overlapRegion.some((v, i) => Math.abs(v - B.out.overlapRegion[i]) > 100);
  console.log(`  ${differ ? "ok  " : "FAIL"} overlap colour differs between A and B: A=rgb(${A.out.overlapRegion}) B=rgb(${B.out.overlapRegion})`); if (!differ) fails.push("A vs B overlap identical");
  if (fails.length) { code = 1; console.error("failed:", fails.join("; ")); }
  console.log(code ? "RESULT: FAIL" : "RESULT: PASS");
} catch (e) { console.error("FAIL:", e.message); code = 1; }
finally { await browser?.close(); server.close(); }
process.exit(code);
