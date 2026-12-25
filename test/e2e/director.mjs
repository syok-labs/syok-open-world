// e2e for Scene Builder package P2 (Director). Seam placeholder: the package's box is in the page and mounted, with no console errors (checked by the harness).
import { main } from "./page.mjs";

await main([
  { name: "the Director box is mounted", async run({ page, assert }) {
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    assert.equal(await page.locator("#director-panel").count(), 1);
  } },
], { screenshot: "director.png" });
