// e2e for "Find a place by name" with a stand-in Photon answer (no real network): nothing is sent on load or while typing; one press sends
// exactly one request; a repeat sends none, also after a reload; choosing a result fills the Area fields and loads nothing; results are text
// only; 429 and a failure are said plainly; no sideways scroll at 380 px.
import { main, reveal } from "./page.mjs";

const log = [], outside = [], times = [];
const mode = { status: 200 };
const BAD = '<img src=x onerror="window.__pwned=1">';
const feature = (name, lon, lat, osm_value) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { name, osm_value, city: "Kuala Lumpur", country: "Malaysia" } });
const ANSWER = { type: "FeatureCollection", features: [feature("Petronas Towers", 101.711861, 3.157743, "attraction"), feature(BAD + " A-very-long-name-without-any-space-" + "x".repeat(60), 101.7, 3.1, "bus_stop")] };
const CORS = { "access-control-allow-origin": "*" };

async function beforeGoto(page, srv) {
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { outside.push(route.request().url()); route.abort("blockedbyclient"); });
  await page.route("https://photon.komoot.io/**", async (route) => {
    const req = route.request();
    log.push({ url: req.url(), method: req.method(), headers: await req.allHeaders() }); times.push(Date.now());
    if (mode.status !== 200) return route.fulfill({ status: mode.status, headers: CORS, contentType: "text/plain", body: "no" });
    return route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: JSON.stringify(ANSWER) });
  });
}
const status = (page) => page.locator("#place-status").innerText();
const said = (page, re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("place-status").textContent), re.source, { timeout: 15000 });
const open = async (page) => {
  await reveal(page, "#place-box > summary");
  if (!(await page.evaluate(() => document.getElementById("place-box").open))) await page.click("#place-box > summary");
};

const steps = [
  { name: "the box starts closed with its credit; opening it and typing sends nothing", async run({ page, assert }) {
    await page.waitForSelector("#place-box", { state: "attached" });
    assert.equal(await page.evaluate(() => document.getElementById("place-box").open), false);
    await open(page);
    assert.match(await page.locator("#place-box").innerText(), /Photon by komoot, © OpenStreetMap contributors \(ODbL\)/);
    await page.focus("#place-input");
    await page.keyboard.type("Petronas Towers", { delay: 30 });
    await page.waitForTimeout(800);
    assert.equal(log.length, 0);
  } },
  { name: "one press of Search sends exactly one request, and the results are text only", async run({ page, assert }) {
    await page.click("#place-go");
    await said(page, /2 found/);
    assert.equal(log.length, 1);
    assert.equal(log[0].url, "https://photon.komoot.io/api/?q=Petronas%20Towers&limit=6&lang=en");
    assert.equal(log[0].method, "GET");
    assert.equal(log[0].headers.referer, undefined); assert.equal(log[0].headers.cookie, undefined);
    assert.equal(await page.locator("#place-list button").first().innerText(), "Petronas Towers · attraction · Kuala Lumpur · Malaysia");
    assert.ok((await page.locator("#place-list button").nth(1).innerText()).includes(BAD));
    assert.equal(await page.locator("#place-list img").count(), 0);
    assert.equal(await page.evaluate(() => window.__pwned), undefined);
  } },
  { name: "a repeat, by Enter or by the button, sends nothing", async run({ page, assert }) {
    await page.focus("#place-input"); await page.keyboard.press("Enter");
    await said(page, /kept from an earlier search/);
    await page.click("#place-go");
    assert.equal(log.length, 1);
  } },
  { name: "choosing a result with the keyboard fills the Area fields and loads nothing", async run({ page, assert }) {
    await page.locator("#place-list button").first().focus(); await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("#area-lat"), "3.1577");
    assert.equal(await page.inputValue("#area-lon"), "101.7119");
    assert.match(await page.locator("#area-status").textContent(), /Petronas Towers, Kuala Lumpur, Malaysia: latitude and longitude filled in/);
    await page.waitForTimeout(500);
    assert.deepEqual(outside, [], "no map tile was asked for");
    assert.equal(log.length, 1);
  } },
  { name: "Enter counts as a press; two quick searches are at least a second apart", async run({ page, assert }) {
    await page.fill("#place-input", "first words"); await page.focus("#place-input"); await page.keyboard.press("Enter");
    await said(page, /2 found/);
    await page.fill("#place-input", "second words"); await page.keyboard.press("Enter");
    await said(page, /2 found/);
    assert.equal(log.length, 3);
    assert.ok(times[2] - times[1] >= 950, `${times[2] - times[1]} ms apart`);
  } },
  { name: "429 and a failure are said plainly, point to the offline ways, and are not retried", async run({ page, assert }) {
    mode.status = 429;
    await page.fill("#place-input", "busy service"); await page.click("#place-go");
    await said(page, /too many requests/);
    assert.match(await status(page), /Jump to a city.*latitude and longitude/);
    mode.status = 500;
    await page.fill("#place-input", "broken service"); await page.click("#place-go");
    await said(page, /did not work/);
    await page.waitForTimeout(1500);
    assert.equal(log.length, 5);
    assert.equal(await page.locator("#place-list").isHidden(), true);
    mode.status = 200;
  } },
  { name: "at 380 px there is no sideways scroll, and after a reload the kept answer is used", async run({ page, assert }) {
    await page.setViewportSize({ width: 380, height: 800 });
    await page.reload();
    await page.waitForSelector("#place-box", { state: "attached" });
    await open(page);
    await page.fill("#place-input", "petronas towers"); await page.click("#place-go");
    await said(page, /kept from an earlier search/);
    assert.equal(log.length, 5);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.getElementById("place-box").scrollWidth <= document.getElementById("place-box").clientWidth + 1));
  } },
];
await main(steps, {
  screenshot: "placesearch.png", beforeGoto,
  expectedFailures: [/HTTP (429|500): https:\/\/photon\.komoot\.io\//, { browser: "chromium", re: /console error: Failed to load resource: the server responded with a status of (429|500)/ }, { browser: "chromium", optional: true, re: /request failed: https:\/\/photon\.komoot\.io\/.*net::ERR_ABORTED/ }],
});
