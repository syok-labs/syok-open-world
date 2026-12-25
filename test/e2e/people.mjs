// e2e for Scene Builder package P1 (People rows). Seam placeholder: the package's box is in the page and mounted, with no console errors (checked by the harness).
import { main } from "./page.mjs";

await main([
  { name: "the People rows box is mounted", async run({ page, assert }) {
    await page.waitForSelector("#actions-panel[data-mounted=true]", { state: "attached" });
    assert.equal(await page.locator("#actions-panel").count(), 1);
  } },
], { screenshot: "people.png" });
