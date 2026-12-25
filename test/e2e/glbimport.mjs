// e2e for Scene Builder package P5 (GLB import). Seam placeholder: the package's box is in the page and mounted, with no console errors (checked by the harness).
import { main } from "./page.mjs";

await main([
  { name: "the GLB import box is mounted", async run({ page, assert }) {
    await page.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
    assert.equal(await page.locator("#glbimport-panel").count(), 1);
  } },
], { screenshot: "glbimport.png" });
