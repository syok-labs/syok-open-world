// e2e for "Jump to a city": no request for the city list until the box is focused; typing "Kuala" lists Kuala Lumpur first;
// the keyboard picks it and the page gets one "syok:area-picked" event with its latitude, longitude and name. No account, no network beyond the local server.
import { main } from "./page.mjs";

const listRequests = (responses) => responses.filter((r) => /\/data\/cities15000\.js$/.test(r.url));
const steps = [
  { name: "before any focus: the box is there with its credit and nothing was requested for the city list", async run({ page, assert, responses }) {
    await page.waitForSelector("#city-input", { state: "visible" });
    assert.match(await page.locator("#city-box").innerText(), /Jump to a city/);
    assert.match(await page.locator("#city-box").innerText(), /GeoNames, CC BY 4\.0/);
    assert.equal(listRequests(responses).length, 0);
    assert.equal(await page.locator("#city-list").isHidden(), true);
    assert.equal(await page.getAttribute("#city-input", "aria-expanded"), "false");
  } },
  { name: "focus loads the list once; typing Kuala shows Kuala Lumpur first; ArrowDown + Enter picks it and fires syok:area-picked", async run({ page, assert, responses }) {
    await page.evaluate(() => { window.__picked = []; document.addEventListener("syok:area-picked", (e) => window.__picked.push(e.detail)); });
    await page.focus("#city-input");
    await page.waitForFunction(() => /cities ready/.test(document.getElementById("city-status").textContent), null, { timeout: 15000 });
    assert.equal(listRequests(responses).length, 1);
    assert.equal(listRequests(responses)[0].status, 200);
    await page.keyboard.type("Kuala");
    await page.waitForSelector("#city-list li");
    assert.equal(await page.getAttribute("#city-input", "aria-expanded"), "true");
    const first = await page.locator("#city-list li").first().innerText();
    assert.match(first, /^Kuala Lumpur, MY \(1,453,975 people\)$/);
    assert.equal(await page.locator("#city-list li").count(), 10);
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.locator("#city-list li").first().getAttribute("aria-selected"), "true");
    assert.equal(await page.getAttribute("#city-input", "aria-activedescendant"), "city-opt-0");
    await page.keyboard.press("Enter");
    const picked = await page.evaluate(() => window.__picked);
    assert.equal(picked.length, 1);
    assert.deepEqual(picked[0], { lat: 3.1412, lon: 101.68653, name: "Kuala Lumpur, MY" });
    assert.equal(await page.inputValue("#city-input"), "Kuala Lumpur, MY");
    assert.equal(await page.locator("#city-list").isHidden(), true);
    assert.match(await page.locator("#city-status").innerText(), /Area set to Kuala Lumpur, MY \(3\.1412, 101\.6865\)/);
  } },
  { name: "Enter with no arrow key picks the first result; a click picks that row; Escape closes; an unknown name says so; the list file was requested only once", async run({ page, assert, responses }) {
    await page.fill("#city-input", "");
    await page.keyboard.type("kuantan");
    await page.waitForSelector("#city-list li");
    await page.keyboard.press("Enter");
    assert.equal((await page.evaluate(() => window.__picked)).at(-1).name, "Kuantan, MY");
    await page.fill("#city-input", "zürich");
    await page.waitForSelector("#city-list li");
    await page.locator("#city-list li").first().click();
    const last = (await page.evaluate(() => window.__picked)).at(-1);
    assert.equal(last.name, "Zürich, CH");
    await page.fill("#city-input", "Kua");
    await page.waitForSelector("#city-list li");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#city-list").isHidden(), true);
    await page.fill("#city-input", "qqqqzzzz");
    await page.waitForFunction(() => /No city found/.test(document.getElementById("city-status").textContent));
    assert.equal((await page.evaluate(() => window.__picked)).length, 3);
    assert.equal(listRequests(responses).length, 1);
  } },
];
main(steps, { screenshot: "cities.png" });
