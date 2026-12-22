// e2e for the typed-command box, with a FAKE bridge (no network, no real account).
import { main } from "./page.mjs";

// A fake bridge installed before the page scripts. The real bridge.js assignment is ignored (setter does nothing).
const fakeInit = (signedIn) => {
  const lighthouse = JSON.stringify([{ op: "add_item", layer: "build", id: "lighthouse-e2e", kind: "lighthouse", position: [0, 0, 0] }]);
  const fake = { signedIn: () => signedIn, isPaid: () => true, api: async () => ({ text: lighthouse }), signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const shapes = (page) => page.locator("#viewport").getAttribute("data-shapes").then(Number);

const steps = [
  { name: "signed in: typing a sentence adds a lighthouse, status says Done, undo restores", async run({ page, assert }) {
    await page.addInitScript(fakeInit, true);
    await page.reload({ waitUntil: "load" });
    const before = await shapes(page); assert.ok(before > 0);
    await page.fill("#nl-input", "add a lighthouse");
    await page.press("#nl-input", "Enter");
    await page.waitForFunction(() => /^Done: 1 change in \d+\.\d s\. Undo reverses it\.$/.test(document.getElementById("nl-status").textContent));
    const after = await shapes(page); assert.ok(after > before, `shapes ${before} -> ${after}`);
    assert.equal(await page.inputValue("#nl-input"), "");
    await page.click("#undo");
    assert.equal(await shapes(page), before);
  } },
  { name: "Build button works too", async run({ page, assert }) {
    const before = await shapes(page);
    await page.fill("#nl-input", "add another lighthouse"); await page.click("#nl-build");
    await page.waitForFunction(() => /^Done:/.test(document.getElementById("nl-status").textContent));
    assert.ok(await shapes(page) > before);
  } },
  { name: "signed out: friendly sign-in message, scene unchanged, other editor functions still work", async run({ page, assert }) {
    const p2 = page; // init scripts run in order, so this later one replaces the signed-in fake
    await p2.addInitScript(fakeInit, false);
    await p2.reload({ waitUntil: "load" });
    const before = await shapes(p2);
    await p2.fill("#nl-input", "add a lighthouse"); await p2.click("#nl-build");
    await p2.waitForFunction(() => /sign in/i.test(document.getElementById("nl-status").textContent));
    assert.equal(await shapes(p2), before);
    assert.equal(await p2.locator("#undo").isDisabled(), true);
    await p2.selectOption("#template", "village"); await p2.click("#start-template");
    assert.match(await p2.locator("#status").innerText(), /Started from/);
  } },
];
await main(steps);
