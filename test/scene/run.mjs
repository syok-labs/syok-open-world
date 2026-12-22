// Headless scene test: three.js meshes + Spark splats in ONE THREE.Scene. Software-rendered; numbers are NOT laptop numbers.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core"; import zlib from "node:zlib";
const root = path.dirname(fileURLToPath(import.meta.url)); const out = path.join(root, "out");
fs.mkdirSync(out, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".wasm": "application/wasm" };
const server = http.createServer((req, res) => {
  const p = path.normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
  const f = path.join(root, p === "/" ? "index.html" : p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;
let code = 0, browser, pageErr = null;
try {
  const exe = process.env.CHROME_PATH || undefined;
  browser = await chromium.launch({ executablePath: exe, headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on("console", m => console.log("[page]", m.text())); page.on("pageerror", e => { console.log("[pageerror]", e.message); pageErr = e.message; });
  await page.goto(url);
  await Promise.race([new Promise((_, rej) => { const iv = setInterval(() => pageErr && (clearInterval(iv), rej(new Error("pageerror: " + pageErr))), 200); }), page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 120000, polling: 250 })]);
  const err = await page.evaluate(() => window.__error); if (err) throw new Error("page error: " + err);
  console.log("info:", JSON.stringify(await page.evaluate(() => window.__info)));
  await page.evaluate(() => window.__measure(20)); // warm-up: Spark sorts/readbacks asynchronously
  await page.screenshot({ path: path.join(out, "scene-1.png") });
  const t = await page.evaluate(() => window.__measure(60));
  await page.screenshot({ path: path.join(out, "scene-2.png") });
  // pixel check on canvas via 2D readback of a screenshot-independent source: decode PNG
  for (const n of ["scene-1.png", "scene-2.png"]) {
    const { w, h, px } = decodePng(fs.readFileSync(path.join(out, n)));
    let mesh = 0, splat = 0;
    for (let i = 0; i < w * h; i++) { const r = px[i*4], g = px[i*4+1], b = px[i*4+2];
      if (g > 150 && r < 120 && b < 230 || (g > 180 && b > 180 && r < 80) || (r > 200 && g > 170 && b < 80)) mesh++;
      else if (r > 170 && b > 120 && g < 120 && r - g > 100) splat++; }
    console.log(`${n}: ${fs.statSync(path.join(out, n)).size} bytes, ${w}x${h}, mesh-coloured px=${mesh}, splat-coloured px=${splat}`);
    if (mesh < 500 || splat < 500) { console.error("FAIL: canvas missing mesh or splat pixels"); code = 1; }
  }
  const avg = t.reduce((a, b) => a + b, 0) / t.length, sorted = [...t].sort((a, b) => a - b);
  console.log(`frame time over ${t.length} frames (SOFTWARE render, swiftshader, ${process.env.CI ? "CI" : "local"}): avg=${avg.toFixed(1)} ms, median=${sorted[30].toFixed(1)} ms, max=${sorted[59].toFixed(1)} ms`);
  console.log(code ? "RESULT: FAIL" : "RESULT: PASS");
} catch (e) { console.error("FAIL:", e.message); code = 1; }
finally { await browser?.close(); server.close(); }
process.exit(code);

function decodePng(buf) { // minimal 8-bit RGB/RGBA non-interlaced PNG decoder
  let o = 8, w, h, ct, idat = [];
  while (o < buf.length) { const len = buf.readUInt32BE(o), type = buf.toString("ascii", o + 4, o + 8), d = buf.subarray(o + 8, o + 8 + len);
    if (type === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (type === "IDAT") idat.push(d); o += 12 + len; }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, px = new Uint8Array(w * h * 4); let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) { const ft = raw[y * (stride + 1)], line = new Uint8Array(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x++) { const a = x >= bpp ? line[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x]; if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      line[x] = v & 255; }
    for (let x = 0; x < w; x++) { px[(y*w+x)*4] = line[x*bpp]; px[(y*w+x)*4+1] = line[x*bpp+1]; px[(y*w+x)*4+2] = line[x*bpp+2]; px[(y*w+x)*4+3] = 255; }
    prev = line; }
  return { w, h, px };
}
