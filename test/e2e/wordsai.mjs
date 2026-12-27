// e2e for the words box and the AI's manners, in headless Chrome (software GL). The bridge and Poly Haven are stand-ins: no model, no account, no network.
// It proves: "find a wooden table" opens the free shelf and searches it; a pasted web link is explained and sent nowhere; an attached document goes to the
// Story bible and can be read as a screenplay; suggested brief lines are marked "guessed"; a picture goes to Start from a picture; the Look check sends the
// view only after a tick and a press; the director's defaults are listed; and it all fits a phone 390 px wide.
import path from "node:path";
import { runPage, OUT, reveal } from "./page.mjs";
import { PNG } from "../helpers/textured-glb.mjs";
import { buildTemplate } from "../../src/templates.mjs";
import { worldToFragment } from "../../src/share.mjs";

const fakeInit = () => {
  window.__sent = [];
  const fake = { signedIn: () => true, isPaid: () => true, signInUrl: () => "/app/", ready: async () => {}, account: () => null,
    api: async (p, o) => {
      const body = JSON.parse(o?.body ?? "{}"); window.__sent.push({ path: p, body });
      if (body.image) return { text: JSON.stringify([{ what: "The houses are all alike.", try: "Turn one of them a little." }]) };
      return { text: JSON.stringify({ keep: ["the boats"], avoid: ["rain"], outOfScope: [] }) };
    } };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const LIST = { wooden_picnic_table: { name: "Wooden Picnic Table", type: 2, category: "Furniture/Tables", tags: ["wood"], polycount: 12 } };
const outside = [], asked = [];
const watch = async (page, srv) => {
  await page.context().route(/^https:\/\/(api\.polyhaven\.com|dl\.polyhaven\.org|cdn\.polyhaven\.com)\//, (route) => {
    const u = new URL(route.request().url()); asked.push(u.pathname + u.search);
    const json = u.pathname === "/assets" ? LIST : u.pathname === "/search" ? { results: [{ slug: "wooden_picnic_table", score: 1 }] } : null;
    return route.fulfill({ status: 200, body: json ? JSON.stringify(json) : Buffer.from(PNG), contentType: json ? "application/json" : "image/png", headers: { "access-control-allow-origin": "*" } });
  });
  page.on("request", (r) => { const u = r.url(); if (!u.startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(u) && !/polyhaven\./.test(new URL(u).host)) outside.push(u); });
};
const sent = (page) => page.evaluate(() => window.__sent);
const has = (page, sel, re) => page.waitForFunction(([s, r]) => new RegExp(r).test(document.querySelector(s)?.textContent ?? ""), [sel, re.source], { timeout: 60000 });
const say = async (page, sentence) => { await reveal(page, "#nl-input"); await page.fill("#nl-input", sentence); await page.press("#nl-input", "Enter"); };
const shot = async (page, sel, name) => { await reveal(page, sel); await page.locator(sel).scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(OUT, name) }); };

const steps = [
  { name: "“find a wooden table” opens the free shelf and searches it, with nothing sent to a model", async run({ page, assert }) {
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    await say(page, "find a wooden table");
    await has(page, "#nl-status", /Searching things for “wooden table”/);
    await page.waitForFunction(() => document.getElementById("assets-search").value === "wooden table");
    await has(page, "#assets-grid", /Wooden Picnic Table/);
    assert.deepEqual(await sent(page), []);
    await shot(page, "#assets-search", "wordsai-shelf.png");
  } },
  { name: "a web link is explained plainly, never opened and never sent", async run({ page, assert }) {
    await say(page, "https://www.youtube.com/watch?v=abc123");
    await has(page, "#nl-status", /never opens or reads web links.*View Maker/);
    await say(page, "make it look like www.example.com/page");
    await has(page, "#nl-status", /Nothing was built/);
    assert.deepEqual(await sent(page), []);
    assert.equal(await page.$eval("#undo", (b) => b.disabled), true);
    await shot(page, "#nl-input", "wordsai-link.png");
  } },
  { name: "Attach: a document goes to the Story bible and can be read as a screenplay; a video is told where to go", async run({ page, assert }) {
    await reveal(page, "#nl-attach");
    assert.match(await page.getAttribute("#nl-attach", "data-tip"), /^Adds a picture or a document .+\.$/);
    await page.setInputFiles("#nl-file", { name: "clip.mp4", mimeType: "video/mp4", buffer: Buffer.from("x") });
    await has(page, "#nl-attach-note", /View Maker/);
    await page.setInputFiles("#nl-file", { name: "story.txt", mimeType: "text/plain", buffer: Buffer.from("INT. KITCHEN - DAY\n\nMEI\nHello.\n") });
    await has(page, "#nl-attach-note", /story\.txt went to the Story bible.*Undo takes it back/);
    assert.equal(await page.$eval("#undo", (b) => b.disabled), false);
    await shot(page, "#nl-attach-note", "wordsai-attached.png");
    await reveal(page, "[id$='-screenplay']");
    await page.click("[id$='-screenplay']");
    await has(page, "#bible-scenes", /KITCHEN/);
    await shot(page, "[id$='-screenplay']", "wordsai-screenplay.png");
  } },
  { name: "suggested brief lines are marked guessed, and only the words are sent, on a press", async run({ page, assert }) {
    await reveal(page, "#bible-brief-words");
    await page.fill("#bible-brief-words", "A quiet harbour with boats.");
    assert.deepEqual(await sent(page), []);
    await page.click("#bible-brief-guess");
    await has(page, "#bible-brief-guess-status", /2 lines added, marked “guessed”/);
    assert.match(await page.textContent("#bible-keep-0-by"), /guessed/);
    const calls = await sent(page);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.messages.at(-1).content, "A quiet harbour with boats.");
    await shot(page, "#bible-brief-guess-status", "wordsai-guessed.png");
  } },
  { name: "Attach: a picture goes to Start from a picture, and nothing is sent", async run({ page, assert }) {
    const picture = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 64; c.height = 48; const g = c.getContext("2d"); g.fillStyle = "#3a7"; g.fillRect(0, 0, 64, 48); return c.toDataURL("image/png").split(",")[1]; });
    await reveal(page, "#nl-attach");
    await page.setInputFiles("#nl-file", { name: "place.png", mimeType: "image/png", buffer: Buffer.from(picture, "base64") });
    await has(page, "#nl-attach-note", /Start from a picture.*Nothing is sent until you press Send/);
    assert.equal((await sent(page)).length, 1);
  } },
  { name: "Look check: the AI sees the view only after a tick and a press, and changes nothing", async run({ page, assert }) {
    await say(page, "ask the ai to look at the picture");
    await page.waitForFunction(() => document.getElementById("look-check-box").open);
    await reveal(page, "#look-ai-ask");
    await page.click("#look-ai-ask");
    assert.match(await page.textContent("#look-ai-confirm"), /Estimate: one picture-reading request/);
    assert.equal(await page.$eval("#look-ai-send", (b) => b.disabled), true);
    assert.equal((await sent(page)).length, 1, "nothing sent yet");
    // the picture shown is the real view, not a blank one
    const colours = await page.$eval("#look-ai-picture", async (img) => { await img.decode(); const c = document.createElement("canvas"); c.width = 64; c.height = 64; const g = c.getContext("2d"); g.drawImage(img, 0, 0, 64, 64); const d = g.getImageData(0, 0, 64, 64).data, seen = new Set(); for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`); return seen.size; });
    assert.ok(colours > 3, `the picture has ${colours} colours`);
    await shot(page, "#look-ai-send", "wordsai-look-ask.png");
    await page.check("#look-ai-tick");
    await page.click("#look-ai-send");
    await has(page, "#look-ai-status", /The AI noted 1 thing\. It is advice only: nothing was changed\./);
    await has(page, "#look-ai-notes", /houses are all alike.*Try: Turn one/);
    const calls = await sent(page);
    assert.equal(calls.length, 2);
    assert.match(calls[1].body.image, /^data:image\/jpeg;base64,/);
    await shot(page, "#look-ai-notes", "wordsai-look-notes.png");
  } },
  { name: "the director lists its defaults for this place, each with why and when to change it", async run({ page, assert }) {
    await reveal(page, "#director-defaults");
    await page.click("#director-defaults summary");
    assert.match(await page.textContent("#director-defaults"), /Defaults for this place: .+Why: .+Change it when: /);
    await shot(page, "#director-defaults", "wordsai-defaults.png");
  } },
  { name: "the words box with Attach fits a phone 390 px wide", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await reveal(page, "#nl-input");
    const at = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, right: document.getElementById("nl-attach").getBoundingClientRect().right, typing: document.getElementById("nl-input").getBoundingClientRect().width }));
    assert.ok(at.over <= 0 && at.right <= 390 && at.typing >= 90, JSON.stringify(at));
    await page.screenshot({ path: path.join(OUT, "wordsai-phone.png") });
  } },
  { name: "nothing left this site but the stand-in shelf", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { path: worldToFragment(buildTemplate("seaside_town")), initScript: fakeInit, screenshot: "wordsai.png", timeout: 45000, beforeGoto: watch });
process.exit(r.ok ? 0 : 1);
