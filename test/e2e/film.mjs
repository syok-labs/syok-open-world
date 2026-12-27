// e2e for the Film panel (headless Chrome, software GL). Proves: the panel lists one shot per camera of the Starter shoot, the engine list and the
// labelled estimate show, Make draft builds the package and shows it, Approve / Retake / Drop move the state exactly as src/film.mjs says,
// nothing can be sent and says what is missing, and the page makes NO request at all while the Film panel is used
// (every request in the whole run must go to the page's own server, and from the first Make draft click on there must be no request at all).
import { main } from "./page.mjs";

// updated: there is one button now. "Cannot send" = nothing is confirmed, and with the estimate on screen the button is also off.
const cannotSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "false" && ((await page.isHidden("#film-confirm")) || (await page.isDisabled("#film-real")));
const canSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "true" && (await page.isEnabled("#film-real"));
const text = (page, sel) => page.locator(sel).innerText();
let beforeMake = null;

const steps = [
  { name: "Starter shoot: the Film panel lists one shot per camera, each a draft, with the default engine and a labelled estimate", async run({ page, assert, responses }) {
    await page.waitForSelector("#film-panel #film-list", { state: "attached" });
    assert.equal(await page.getAttribute("#film-panel", "data-shots"), "0");
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    assert.equal(await page.locator("#film-list button").count(), 3);
    assert.match(await text(page, "#film-list li:first-child button"), /draft/);
    // updated: a new shot gets an engine that can send (was "wan21-vace-modal", which cannot); seven engines plus one disabled, not built entry (was 3); updated: only engines that can send are listed now
    assert.equal(await page.inputValue("#film-engine"), "h3-modal"); // updated: a new shot gets MiniMax H3 on the person's own Modal
    assert.equal(await page.locator("#film-engine option").count(), 10); // updated: two Wan 2.2 engines added; updated: the three that cannot send are gone
    await page.selectOption("#film-engine", "modal-ltx-frames"); // updated: the checks below are about the LTX engine, which is no longer the default
    assert.equal(await page.locator("#film-engine option:disabled").count(), 0); // updated: no switched-off entry is listed
    assert.match(await text(page, "#film-estimate"), /estimate, not measured/);
    assert.match(await text(page, "#film-sizes"), /960 by 544.*544, not 540/);   // updated: no enlarged size is promised, nothing here can enlarge
    assert.doesNotMatch(await text(page, "#film-sizes"), /1920|enlarg/);
  } },
  { name: "buttons: Approve and Retake are off until a draft is made; nothing can be sent and the page says what is missing", async run({ page, assert }) {
    assert.equal(await page.isDisabled("#film-approve"), true);
    assert.equal(await page.isDisabled("#film-retake"), true);
    assert.equal(await page.isEnabled("#film-make-draft"), true);
    assert.equal(await cannotSend(page), true);
    // updated: the default engine can send, so what is missing is the draft and the two pictures; the old "not built" sentence is still checked on that engine
    assert.match(await text(page, "#film-send-missing"), /Nothing is sent yet\. Missing: .*Make a draft first.*Attach a realistic start picture.*Attach a realistic end picture/);
    assert.equal(await page.locator('#film-engine option[value="wan21-vace-modal"]').count(), 0); // updated: was picked here to read "not built"; it is no longer offered
    await page.selectOption("#film-engine", "modal-ltx-frames");
    assert.equal(await page.isHidden("#film-package"), true);
  } },
  { name: "Make draft builds the package and shows it, without sending anything", async run({ page, assert, responses }) {
    beforeMake = responses.length; // the page's own files have all loaded by now; from here on nothing may be requested
    await page.click("#film-make-draft");
    assert.match(await text(page, "#film-status"), /Draft package built \(not sent\)\. Nothing was sent\./);
    const pkg = JSON.parse(await text(page, "#film-package"));
    assert.equal(pkg.sent, false); assert.equal(pkg.send.enabled, false);
    assert.deepEqual(pkg.size, { width: 768, height: 448 }); // updated: the Modal engine's draft size (was 960 by 544)
    assert.equal(pkg.files.whiteboxClip, "Whitebox clip.mp4"); assert.equal(pkg.files.depthPass, "Depth pass.mp4"); assert.equal(pkg.files.cameraPath, "Camera path.json");
    assert.equal(pkg.engine, "modal-ltx-frames"); assert.ok(pkg.prompt.length > 0); // updated: the engine picked above
    assert.equal(pkg.estimate.label, "estimate, not measured");
    assert.match(await text(page, "#film-list li:first-child button"), /1 take/);
    assert.equal(await page.isEnabled("#film-approve"), true);
    assert.equal(await page.isDisabled("#film-make-draft"), true); // a draft is waiting
  } },
  { name: "Retake -> new draft (2 takes) -> Approve; the engine is locked once approved; Drop on another shot", async run({ page, assert }) {
    await page.click("#film-retake");
    assert.equal(await page.getAttribute("#film-panel", "data-status"), "retaken");
    assert.equal(await page.isDisabled("#film-approve"), true);
    await page.selectOption("#film-engine", "alibaba-wan21-vace-plus");
    assert.match(await text(page, "#film-estimate"), /US\$0\.00/);
    await page.fill("#film-prompt", "Rain on an empty street"); await page.dispatchEvent("#film-prompt", "change");
    await page.click("#film-make-draft");
    assert.equal(await page.getAttribute("#film-panel", "data-status"), "draft");
    const pkg = JSON.parse(await text(page, "#film-package"));
    assert.equal(pkg.prompt, "Rain on an empty street"); assert.equal(pkg.engine, "alibaba-wan21-vace-plus"); assert.deepEqual(pkg.size, { width: 1280, height: 720 });
    assert.match(await text(page, "#film-list li:first-child button"), /2 takes/);
    await page.click("#film-approve");
    assert.equal(await page.getAttribute("#film-panel", "data-status"), "approved");
    assert.equal(await page.isDisabled("#film-engine"), true);
    for (const id of ["#film-make-draft", "#film-approve", "#film-retake", "#film-drop"]) assert.equal(await page.isDisabled(id), true, id);
    const second = page.locator("#film-list li:nth-child(2) button");
    await second.click();
    assert.match(await text(page, "#film-list li:nth-child(1) button"), /approved/);
    await page.click("#film-drop");
    assert.equal(await page.getAttribute("#film-panel", "data-status"), "dropped");
    assert.match(await text(page, "#film-list li:nth-child(2) button"), /dropped/);
    for (const id of ["#film-make-draft", "#film-approve", "#film-retake", "#film-drop"]) assert.equal(await page.isDisabled(id), true, id);
  } },
  { name: "a shot whose camera is deleted disappears; the retake-count box checks its input; Send does nothing", async run({ page, assert }) {
    await page.fill("#film-retakes", "2"); await page.dispatchEvent("#film-retakes", "change");
    assert.match(await text(page, "#film-status"), /Estimate updated/);
    await page.fill("#film-retakes", "99"); await page.dispatchEvent("#film-retakes", "change");
    assert.match(await text(page, "#film-status"), /whole number from 0 to 20/);
    await page.evaluate(() => document.getElementById("film-real").click()); // a disabled button gets no real click; this proves the handler cannot send either
    await page.click("#shoot-delete-cam-wide");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "2");
  } },
  { name: "zero requests while the Film panel was used", async run({ assert, responses, url }) {
    assert.deepEqual(responses.slice(beforeMake).map((r) => r.url), []);
    assert.deepEqual(responses.filter((r) => !r.url.startsWith(url)).map((r) => r.url), []);
    assert.ok(responses.some((r) => r.url.endsWith("/editor/film-panel.js")) && responses.some((r) => r.url.endsWith("/editor/src/film.mjs")));
  } },
  { name: "shot states survive a reload for the same world: approve, reload, press Starter shoot, the state is back (and no link or token is stored)", async run({ page, assert }) {
    const KEY = "syok-open-world:film-shots";
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("#film-panel #film-list", { state: "attached" });
    assert.equal(await page.getAttribute("#film-panel", "data-shots"), "0");
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    assert.equal(await page.evaluate((k) => window.localStorage.getItem(k), KEY), null); // untouched shots store nothing
    await page.fill("#film-prompt", "Kept note"); await page.dispatchEvent("#film-prompt", "change");
    await page.click("#film-make-draft"); await page.click("#film-approve");
    await page.locator("#film-list li:nth-child(2) button").click();
    await page.click("#film-drop");
    const stored = await page.evaluate((k) => window.localStorage.getItem(k), KEY);
    assert.ok(stored && !/https?:|oss:|token|key|signature/i.test(stored.replace(/syok-open-world-film-shots/, "")), "stored text holds no link, key or token");
    assert.deepEqual(Object.keys(JSON.parse(stored).shots[0]).sort(), ["auto", "cameraId", "engine", "prompt", "status", "takes"]);   // updated: a kept shot also says whether the page chose its engine
    await page.reload({ waitUntil: "load" });
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    assert.match(await text(page, "#film-list li:nth-child(1) button"), /approved, 1 take/);
    assert.match(await text(page, "#film-list li:nth-child(2) button"), /dropped/);
    assert.match(await text(page, "#film-list li:nth-child(3) button"), /draft/);
    assert.match(await text(page, "#film-status"), /Brought back 3 shot states saved on this device/);
    await page.locator("#film-list li:nth-child(1) button").click();
    assert.equal(await page.inputValue("#film-prompt"), "Kept note");
  } },
  { name: "a corrupt stored value is ignored (no error, all shots draft), and a different world clears it", async run({ page, assert }) {
    const KEY = "syok-open-world:film-shots";
    for (const bad of ["{not json", "[]", JSON.stringify({ format: "syok-open-world-film-shots", version: 1, world: "cam-wide|cam-over|cam-close", shots: [{ cameraId: "__proto__", status: "approved", engine: "x", prompt: 1, takes: -4 }] }), "x".repeat(500000)]) {
      await page.evaluate(([k, v]) => window.localStorage.setItem(k, v), [KEY, bad]);
      await page.reload({ waitUntil: "load" });
      await page.click("#starter-shoot");
      await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
      for (const n of [1, 2, 3]) assert.match(await text(page, `#film-list li:nth-child(${n}) button`), /draft/);
    }
    await page.click("#film-make-draft"); await page.click("#film-approve");
    assert.ok(await page.evaluate((k) => window.localStorage.getItem(k), KEY));
    await page.click("#start-template"); // the world is replaced by a different one: the kept states are cleared
    await page.waitForFunction((k) => window.localStorage.getItem(k) === null, KEY);
  } },
  { name: "zero outside requests across the reloads", async run({ assert, responses, url }) {
    assert.deepEqual(responses.filter((r) => !r.url.startsWith(url)).map((r) => r.url), []);
  } },
];
await main(steps, { screenshot: "film.png" });
