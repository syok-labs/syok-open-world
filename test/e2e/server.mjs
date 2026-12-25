// Static server for site/, mounted at /syok-open-world/ so absolute paths match production.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
export const BASE = "/syok-open-world/";
const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../site");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".glb": "model/gltf-binary" };
export async function startServer(root = siteRoot) {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (!pathname.startsWith(BASE)) { res.writeHead(404); return res.end(); }
    let rel = pathname.slice(BASE.length) || "index.html";
    if (rel.endsWith("/")) rel += "index.html";
    const f = path.resolve(root, rel);
    if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}${BASE}`, root, close: () => new Promise(r => server.close(r)) };
}
