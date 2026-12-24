// Shared by splatviewer.mjs and meshmaker.mjs: outside requests are cut off and counted, the page is opened by its sidebar link, and a small PNG reader.
import zlib from "node:zlib";
import fs from "node:fs";

export const outside = [];
export const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
export async function openFromSidebar(page, id) {
  await page.locator(`a[href="#/${id}"], [data-go="${id}"]`).first().click();
  await page.waitForSelector(`#route-${id}:not([hidden])`);
  await page.waitForFunction((r) => document.getElementById("route-" + r).dataset.state !== undefined, id, { timeout: 20000 });
}
export function decodePng(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("ascii", p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; if (data[8] !== 8 || data[12] !== 0) throw new Error("unsupported png"); }
    if (type === "IDAT") idat.push(data);
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= bpp && y ? out[(y - 1) * stride + x - bpp] : 0;
      let v = row[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, pixel: (x, y) => [...out.subarray(y * stride + x * bpp, y * stride + x * bpp + 3)], count: (test) => { let n = 0; for (let i = 0; i < w * h; i++) if (test(out[i * bpp], out[i * bpp + 1], out[i * bpp + 2])) n++; return n; } };
}
export async function downloadOf(page, action) {
  const wait = page.waitForEvent("download");
  await action();
  const d = await wait;
  return { name: d.suggestedFilename(), bytes: fs.readFileSync(await d.path()) };
}
export const logRows = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith("activity:log")).flatMap((k) => JSON.parse(localStorage.getItem(k))));
export const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
