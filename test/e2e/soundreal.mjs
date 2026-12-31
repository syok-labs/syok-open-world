// e2e for the real sounds (headless Chrome, real Web Audio and MP3 decoding, no outside network): four sounds made from the shipped files
// are not silent, not clipped, the right length, the right loudness and the same every time; a missing file falls back to the made sound.
import { main, goRoute } from "./page.mjs";

const outside = [], asked = [];
let block = null, junk = null;
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => {
    const u = route.request().url();
    if (u.includes("/editor/sounds/")) { asked.push(u.split("/").pop()); if (block && u.endsWith(block)) return route.fulfill({ status: 404, body: "" }); if (junk && u.endsWith(junk)) return route.fulfill({ status: 200, contentType: "audio/mpeg", body: "not a sound" }); }
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    outside.push(u); return route.abort();
  });
};
// renders in the page: what came back, measured
const make = (page, list) => page.evaluate(async (list) => {
  const r = await import("./editor/soundmake-render.js"), s = await import("./editor/src/soundreal.mjs");
  const out = [];
  for (const [kind, opts] of list) {
    try {
      const recipe = s.recipeFor(kind, opts), a = await r.renderSound(kind, opts, recipe), b = await r.renderSound(kind, opts, recipe);
      const x = a.samples; let top = 0, sq = 0; for (const v of x) { top = Math.max(top, Math.abs(v)); sq += v * v; }
      out.push({ kind, computer: a.computer, length: x.length, want: recipe.natural ? null : Math.round(recipe.seconds * 48000), peak: recipe.peak, top, rms: Math.sqrt(sq / x.length), same: x.length === b.samples.length && x.every((v, i) => v === b.samples[i]) });
    } catch (e) { out.push({ kind, error: e.message }); }
  }
  return out;
}, list);
const good = (assert, got) => {
  for (const g of got) {
    assert.ok(!g.error && !g.computer && g.same, JSON.stringify(g));
    assert.ok(g.rms > 0.005 && Math.abs(g.top - g.peak) < 0.001 && g.top < 1, JSON.stringify(g));
    if (g.want) assert.equal(g.length, g.want, JSON.stringify(g)); else assert.ok(g.length > 4800, JSON.stringify(g));
  }
};

const steps = [
  { name: "no sound file is read before a sound is made; the list shows the groups and the credits", async run({ page, assert }) {
    await goRoute(page, "film-editor"); await page.waitForSelector("#route-film-editor[data-ready]");
    await page.click("#fe-sound"); await page.waitForSelector("#sf-one-kind");
    assert.deepEqual(asked, []);
    assert.deepEqual(await page.$$eval("#sf-one-kind optgroup", (g) => g.map((x) => x.label)), ["Weather", "Nature", "Places", "People", "Vehicles", "Things", "Steps"]);
    await page.click("#sf-credits summary"); await page.waitForSelector("#sf-credits-list li");
    assert.ok(await page.locator("#sf-credits-list li").count() > 60);
    assert.deepEqual(asked, ["sounds.json"]);
  } },
  { name: "four sounds from the files: a lasting one, footsteps, a once-only one and a new kind; each file is read once", async run({ page, assert }) {
    const got = await make(page, [["rain", { seconds: 6, seed: 1 }], ["footsteps", { seconds: 3, seed: 2, surface: "tile", times: [0.2, 0.7, 1.2, 1.7, 2.2] }], ["door", { seed: 1 }], ["cafe", { seconds: 4, seed: 1 }]]);
    good(assert, got);
    assert.equal(asked.length, new Set(asked).size, asked.join(" "));
  } },
  { name: "a missing file: the made sound is used and said so; a kind the computer cannot make says why", async run({ page, assert }) {
    block = "car-horn.mp3";
    const [horn] = await make(page, [["car_horn", { seed: 1 }]]);
    assert.match(horn.error, /could not be loaded/);
    junk = "thunder.mp3";                          // there, but not a sound: it cannot be decoded
    const [thunder] = await make(page, [["thunder", { seconds: 2, seed: 1 }]]);
    assert.ok(thunder.computer && thunder.rms > 0.005, JSON.stringify(thunder));
    junk = null;
    block = "river.mp3";
    const [river] = await make(page, [["river", { seconds: 3, seed: 1 }]]);
    assert.ok(river.computer && river.same && river.rms > 0.005 && river.length === 144000, JSON.stringify(river));
    await page.selectOption("#sf-one-kind", "river"); await page.click("#sf-one-add");
    await page.waitForFunction(() => document.getElementById("sf-panel").dataset.busy === "false" && /Put River/.test(document.getElementById("sf-status").textContent));
    assert.match(await page.locator("#sf-status").innerText(), /made by the computer/);
    const names = () => page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:film-editor:film")).items.map((i) => i.name));
    assert.match((await names()).join("|"), /River 5 s \(made by the computer\)/);
    block = null;                                   // the file is back: the same choice now comes from the recording
    await page.click("#sf-one-add");
    await page.waitForFunction(() => document.getElementById("sf-panel").dataset.busy === "false" && /Put River/.test(document.getElementById("sf-status").textContent));
    assert.doesNotMatch(await page.locator("#sf-status").innerText(), /made by the computer/);
    assert.ok((await names()).includes("River 5 s"), (await names()).join("|"));
    assert.deepEqual(outside, []);
  } },
];
// the two 404s are the missing files this test makes on purpose
main(steps, { beforeGoto, screenshot: "soundreal.png", timeout: 60000, expectedFailures: [/404: .*car-horn\.mp3/, /404: .*river\.mp3/, /console error: Failed to load resource: .*404/] });
