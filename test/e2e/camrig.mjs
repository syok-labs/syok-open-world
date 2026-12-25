// e2e for Scene Builder package P4 (Camera feel). Seam placeholder: the package's box is in the page and mounted, with no console errors (checked by the harness).
import { main } from "./page.mjs";

await main([
  { name: "the Camera feel box is mounted", async run({ page, assert }) {
    await page.waitForSelector("#camrig-panel[data-mounted=true]", { state: "attached" });
    assert.equal(await page.locator("#camrig-panel").count(), 1);
  } },
], { screenshot: "camrig.png" });
