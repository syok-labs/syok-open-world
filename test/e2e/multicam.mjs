// e2e for Scene Builder package P3 (Multicam). Seam placeholder: the package's box is in the page and mounted, with no console errors (checked by the harness).
import { main } from "./page.mjs";

await main([
  { name: "the Multicam box is mounted", async run({ page, assert }) {
    await page.waitForSelector("#multicam-panel[data-mounted=true]", { state: "attached" });
    assert.equal(await page.locator("#multicam-panel").count(), 1);
  } },
], { screenshot: "multicam.png" });
