// e2e: the Starter 3-camera shoot fits the world (software GL, headless Chrome, no network). On the Seaside town the page starts with, press the
// button, open Film and pick cam-mid (it used to stand inside shop-2): "Check this shot" passes. The other two shots pass as well.
import { main } from "./page.mjs";

const steps = [
  { name: "Seaside town, Starter 3-camera shoot, Film: cam-mid passes Check this shot", async run({ page, assert }) {
    await page.waitForSelector("#film-panel #film-list", { state: "attached" });
    assert.equal(await page.getAttribute("#film-panel", "data-shots"), "0");
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    await page.click("#film-select-shot-cam-mid");
    assert.equal(await page.locator("#film-checks-summary").innerText(), "Check this shot: All checks passed.");
    assert.equal(await page.getAttribute("#film-panel", "data-checks-blocked"), "0");
  } },
  { name: "the other two starter shots pass too", async run({ page, assert }) {
    for (const id of ["cam-wide", "cam-close"]) {
      await page.click(`#film-select-shot-${id}`);
      assert.equal(await page.locator("#film-checks-summary").innerText(), "Check this shot: All checks passed.", id);
    }
  } },
];
await main(steps, { screenshot: "starterfit.png", timeout: 120000 });
