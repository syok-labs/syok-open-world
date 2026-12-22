import fs from "node:fs"; import path from "node:path";
import { main } from "./page.mjs";

// Files the HTML references (src/href, relative), checked against the server independent of the browser.
function referenced(html) {
  return [...html.matchAll(/\b(?:src|href)\s*=\s*"([^"#]+)"/g)].map(m => m[1]).filter(u => !/^(https?:|mailto:|data:)/.test(u));
}
const steps = [
  { name: "every referenced file returns HTTP 200", async run({ page, url, assert, root }) {
    const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
    const refs = referenced(html); assert.ok(refs.length >= 3, "expected css and js references");
    for (const ref of refs) { const r = await page.request.get(new URL(ref, url).href); assert.equal(r.status(), 200, `${ref} -> ${r.status()}`); }
  } },
  { name: "heading text", async run({ page, assert }) { assert.equal((await page.locator("h1").innerText()).trim(), "Build a 3D world in your browser"); } },
  { name: "footer licence text", async run({ page, assert }) { assert.match(await page.locator("footer").innerText(), /Licensed under Apache-2\.0/); } },
  { name: "theme toggle works", async run({ page, assert }) {
    const theme = () => page.locator("html").getAttribute("data-theme");
    assert.equal(await theme(), "dark");
    await page.click("#theme-toggle"); assert.equal(await theme(), "light");
    await page.click("#theme-toggle"); assert.equal(await theme(), "dark");
  } },
];
await main(steps);
