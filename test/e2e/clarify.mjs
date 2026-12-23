// e2e for the short clarifying question and the new templates, with a FAKE bridge (no network, no real account).
// Proves: a vague sentence shows ONE question with 2 to 4 tap choices and sends nothing yet; a pick sends the sentence with the choice appended;
// Skip sends it as typed; a clear sentence is sent at once with no question; the four new templates start and draw.
import { main } from "./page.mjs";

const fakeInit = () => {
  const sent = [];
  window.__sent = sent;
  // a new id on every request, so a second answer is never refused as a duplicate (which would trigger a retry and change the request count)
  const reply = () => JSON.stringify([{ op: "add_item", layer: "build", id: `lighthouse-e2e-${sent.length}`, kind: "lighthouse", position: [sent.length * 8, 0, 0] }]);
  const fake = { signedIn: () => true, isPaid: () => true, api: async (path, o) => { sent.push(JSON.parse(o.body).messages.at(-1).content); return { text: reply() }; }, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const shapes = (page) => page.locator("#viewport").getAttribute("data-shapes").then(Number);
const sent = (page) => page.evaluate(() => window.__sent.length);
const lastRequest = (page) => page.evaluate(() => window.__sent.at(-1));

const steps = [
  { name: "a vague sentence shows one question with tap choices and sends nothing yet", async run({ page, assert }) {
    await page.addInitScript(fakeInit);
    await page.reload({ waitUntil: "load" });
    assert.equal(await page.locator("#nl-clarify").isHidden(), true);
    await page.fill("#nl-input", "add a tree there");
    await page.click("#nl-build");
    await page.waitForSelector("#nl-clarify:not([hidden])");
    assert.equal(await page.locator("#nl-clarify-question").innerText(), "Where should it go?");
    const n = await page.locator("#nl-clarify-choices button").count();
    assert.ok(n >= 2 && n <= 4, `choices ${n}`);
    assert.equal(await page.getAttribute("#nl-clarify", "data-rule"), "place");
    assert.equal(await sent(page), 0, "nothing was sent before the answer");
    assert.equal(await page.inputValue("#nl-input"), "add a tree there");
  } },
  { name: "picking a choice sends the sentence with the choice appended, hides the question, and the change is done", async run({ page, assert }) {
    const before = await shapes(page);
    await page.click("#nl-clarify-choices button:nth-child(2)");
    await page.waitForFunction(() => /^Done: 1 change/.test(document.getElementById("nl-status").textContent));
    assert.equal(await sent(page), 1);
    assert.match(await lastRequest(page), /Request: add a tree there Put it on the left side\.$/);
    assert.equal(await page.locator("#nl-clarify").isHidden(), true);
    assert.ok(await shapes(page) > before);
  } },
  { name: "Skip sends the sentence exactly as typed", async run({ page, assert }) {
    await page.fill("#nl-input", "make it bigger");
    await page.click("#nl-build");
    await page.waitForSelector("#nl-clarify:not([hidden])");
    assert.equal(await page.getAttribute("#nl-clarify", "data-rule"), "size");
    await page.click("#nl-clarify-skip");
    await page.waitForFunction(() => window.__sent.length === 2);
    assert.match(await lastRequest(page), /Request: make it bigger$/);
    assert.equal(await page.locator("#nl-clarify").isHidden(), true);
  } },
  { name: "a clear sentence is sent at once with no question", async run({ page, assert }) {
    await page.waitForFunction(() => /^Done:/.test(document.getElementById("nl-status").textContent));
    await page.fill("#nl-input", "add a lighthouse on the left");
    await page.click("#nl-build");
    await page.waitForFunction(() => window.__sent.length === 3);
    assert.equal(await page.locator("#nl-clarify").isHidden(), true);
    assert.match(await lastRequest(page), /Request: add a lighthouse on the left$/);
  } },
  { name: "the eight new templates are in the picker and each starts and draws shapes", async run({ page, assert }) {
    await page.waitForFunction(() => /^Done:/.test(document.getElementById("nl-status").textContent));
    assert.equal(await page.locator("#template option").count(), 18);
    for (const id of ["street_scene", "village_square", "warehouse_yard", "city_park", "concert_stage", "outdoor_market", "construction_site", "festival_grounds"]) {
      await page.selectOption("#template", id); await page.click("#start-template");
      assert.match(await page.locator("#status").innerText(), /Started from/);
      assert.ok(await shapes(page) > 60, `${id}: ${await shapes(page)} shapes`);
    }
  } },
];
await main(steps);
