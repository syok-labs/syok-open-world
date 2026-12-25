// e2e for the live link: building with friends, and a phone as the camera. Headless Chrome, software GL, NO network: the room is a stand-in
// (fakeroom.mjs) that passes messages between pages of this one test, and the "phone" is a page fed made-up orientation events.
// It proves the pages' side (what each sees, who may do what, Undo per person, the saved take and the recorded camera path), NOT the real
// Worker room, a real phone, its sensors or its permission prompt.
import fs from "node:fs"; import path from "node:path";
import { main, OUT, openMenu, reveal } from "./page.mjs";
import { fakeRoom, WORKER } from "./fakeroom.mjs";
import { loadFromStorage, memoryAdapter } from "../../src/storage.mjs";
import { fingerprint } from "../../src/livelink.mjs";

const SHOTS = process.env.SHOTS_DIR || OUT;
const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name) });
const room = fakeRoom();
let guest, phone, invite, problems = [];
const watch = (p, who) => { p.on("console", (m) => { if (m.type() === "error") problems.push(`${who}: ${m.text()}`); }); p.on("pageerror", (e) => problems.push(`${who}: ${e.message}`)); };

// The world a page holds now, read by pressing its own Save button.
async function worldOf(p) {
  await p.evaluate(() => { localStorage.removeItem("syok-open-world:syok-open-world-project"); document.getElementById("save").click(); });
  await p.waitForFunction(() => localStorage.getItem("syok-open-world:syok-open-world-project"));
  const text = await p.evaluate(() => localStorage.getItem("syok-open-world:syok-open-world-project"));
  const store = memoryAdapter(); store.put("w", text);
  return (await loadFromStorage(store, "w")).world;
}
const press = (p, id) => p.evaluate((i) => document.getElementById(i).click(), id);
const until = async (what, f) => { for (let i = 0; i < 200; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error("never happened: " + what); };
const people = async (p) => (await worldOf(p)).layers.cast.items.map((i) => i.id);
const cameras = async (p) => (await worldOf(p)).layers.shoot.items.filter((i) => i.kind === "camera");
const same = async (a, b) => fingerprint(await worldOf(a)) === fingerprint(await worldOf(b));
const newPage = async (page, who, viewport, opts) => {
  const context = await page.context().browser().newContext({ viewport });
  const p = await context.newPage(); watch(p, who);
  await p.addInitScript(() => { try { localStorage.setItem("syok-open-world:entered", "1"); } catch (e) { /* no storage */ } });
  await room.wire(p, opts);
  return p;
};

await main([
  { name: "the owner invites: a link with the room code and the name of their Worker", async run({ page, assert }) {
    watch(page, "owner");
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForSelector("#live-panel[data-mounted=true]", { state: "attached" });
    await openMenu(page, "menu-share");
    await page.click("#live-invite");
    await page.waitForFunction(() => document.querySelector("#live-panel").dataset.state === "owner" && document.querySelector("#live-link").value);
    invite = await page.inputValue("#live-link");
    assert.match(invite, /#live=TESTCODE\d\d&at=fake\.owner$/);
    await shot(page, "owner-invite-1366.png");
    await page.keyboard.press("Escape");
    if (await page.locator("#door-skip").isVisible()) await page.click("#door-skip");
  } },
  { name: "a friend opens the link, is asked first, joins and sees the same world", async run({ page, url, assert }) {
    guest = await newPage(page, "guest", { width: 1366, height: 768 });
    await guest.goto(url + invite.slice(invite.indexOf("#")));
    await guest.waitForSelector("#live-card");
    assert.equal(room.calls.filter((c) => c.page !== 1 && /^wss:/.test(c.url)).length, 0, "nothing connects before the button");
    assert.equal(await guest.evaluate(() => location.hash), "", "the code does not stay in the address");
    await shot(guest, "guest-card-1366.png");
    await guest.fill("#live-name", "Sam");
    await guest.click("#live-join");
    await guest.waitForSelector("#live-chip:not([hidden])");
    if (await guest.locator("#door-skip").isVisible()) await guest.click("#door-skip");
    await page.waitForSelector("#live-people li[data-peer]", { state: "attached" });
    assert.match(await page.locator("#live-people").textContent(), /Sam/);
    assert.ok(await same(page, guest), "same world on both");
  } },
  { name: "changes from both sides reach both; the friend's Undo takes back only the friend's", async run({ page, assert }) {
    await press(guest, "shoot-add-person");
    await until("the owner sees the friend's person", async () => (await people(page)).length === 1);
    await press(page, "shoot-add-camera");
    await until("the friend sees the owner's camera", async () => (await cameras(guest)).length === 1);
    assert.ok(await same(page, guest));
    await until("Undo is offered to the friend", () => guest.evaluate(() => !document.getElementById("undo").disabled));
    await press(guest, "undo");
    await until("the person is gone for the owner", async () => (await people(page)).length === 0);
    await until("and for the friend", async () => (await people(guest)).length === 0);
    assert.equal((await cameras(page)).length, 1, "the owner's camera stays");
    assert.equal((await cameras(guest)).length, 1);
    await press(guest, "redo");
    await until("redo brings the person back", async () => (await people(page)).length === 1 && (await people(guest)).length === 1);
    assert.ok(await same(page, guest));
  } },
  { name: "the friend cannot spend or use the owner's account: those panels are off and no account call is possible", async run({ assert }) {
    for (const id of ["film-panel", "sound-panel", "nl-form"]) assert.equal(await guest.evaluate((i) => document.getElementById(i).inert, id), true, id);
    const refused = await guest.evaluate(() => window.SyokOpenWorldBridge.api("/v1/studio/jobs", { method: "POST" }).then(() => "sent", (e) => e.message));
    assert.match(refused, /Only the owner/);
    const wire = room.traffic.map((t) => t.data).join("\n");
    assert.doesNotMatch(wire, /test-token|example\.com|authorization|bearer/i, "no session or account detail on the wire");
    await shot(guest, "guest-inside-1366.png");
  } },
  { name: "selections are shown with names", async run({ page }) {
    const box = await guest.locator("#viewport canvas").first().boundingBox();
    await guest.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.65);
    await page.waitForFunction(() => [...document.querySelectorAll("#live-tags span")].some((n) => n.textContent.includes("Sam")));
    await shot(page, "owner-with-friend-1366.png");
  } },
  { name: "view only is enforced, and a removed friend is out but keeps a copy", async run({ page, assert }) {
    await reveal(page, "#live-people .live-view");
    await page.click("#live-people .live-view");
    await until("the friend is told", async () => /view only/.test(await guest.locator("#live-chip-text").textContent()));
    const before = fingerprint(await worldOf(page));
    await press(guest, "shoot-add-person");
    await until("the friend reads why", async () => /only look/.test(await guest.evaluate(() => document.getElementById("status").textContent + document.getElementById("shoot-status").textContent)));
    assert.equal(fingerprint(await worldOf(page)), before);
    await reveal(page, "#live-people .live-remove");
    await shot(page, "owner-people-1366.png");
    await page.click("#live-people .live-remove");
    await until("the friend is removed", async () => (await guest.evaluate(() => document.getElementById("live-panel").dataset.state)) === "idle");
    assert.equal(await guest.evaluate(() => document.getElementById("film-panel").inert), false);
    assert.equal(await page.locator("#live-people li").count(), 0);
    await press(page, "shoot-add-vehicle");
    assert.equal((await people(page)).length, 2);
    assert.equal((await people(guest)).length, 1, "the removed friend gets no more changes");
    await reveal(page, "#live-stop");
    await page.click("#live-stop");
    assert.equal(await page.evaluate(() => document.getElementById("live-panel").dataset.state), "idle");
  } },
  { name: "phone as camera: a code and a link; the phone page asks for a tap and then turns the camera", async run({ page, assert }) {
    await reveal(page, "#phonecam-start");
    await page.click("#phonecam-start");
    await page.waitForSelector("#phonecam-panel[data-state=waiting]", { state: "attached" });
    const link = await page.getAttribute("#phonecam-link", "href");
    assert.match(link, /\/editor\/phone\.html#c=TESTCODE\d\d$/);
    assert.ok(await page.evaluate(() => document.getElementById("phonecam-qr").width > 100), "a code is drawn");
    await page.locator("#phonecam-qr").scrollIntoViewIfNeeded();
    await shot(page, "editor-phone-code-1366.png");
    phone = await newPage(page, "phone", { width: 390, height: 844 }, { signedIn: true });
    await phone.addInitScript(() => { window.DeviceOrientationEvent.requestPermission = async () => { document.body.dataset.asked = "true"; return "granted"; }; });
    await phone.goto(link);
    await phone.waitForSelector("#phone-start");
    await shot(phone, "phone-start-390.png");
    assert.equal(await phone.evaluate(() => document.body.dataset.asked), undefined, "motion is asked only after a tap");
    await phone.click("#phone-start");
    await phone.waitForSelector("#phone-controls:not([hidden])");
    await page.waitForSelector("#phonecam-panel[data-state=connected]", { state: "attached" });
    assert.equal(await phone.evaluate(() => document.body.dataset.asked), "true");
  } },
  { name: "turning the phone turns the view; a recorded take becomes keyframes as ONE Undo step", async run({ page, assert }) {
    const turn = (alpha, beta = 90) => phone.evaluate(([a, b]) => window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: a, beta: b, gamma: 0 })), [alpha, beta]);
    const pose = () => page.evaluate(() => (document.getElementById("phonecam-panel").dataset.pose || "").split(",").map(Number));
    await turn(0);
    await until("the first pose arrives", async () => (await pose()).length === 6);
    const first = await pose();
    await turn(60);
    await until("the view turned", async () => Math.hypot((await pose())[3] - first[3], (await pose())[5] - first[5]) > 0.5);
    assert.deepEqual((await pose()).slice(0, 3), first.slice(0, 3), "a tripod: the camera turns, it does not travel");
    await turn(0);
    await until("and back again", async () => Math.abs((await pose())[3] - first[3]) < 0.05 && Math.abs((await pose())[5] - first[5]) < 0.05);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(SHOTS, "editor-phone-live-1366.png") });
    console.log("     pose", JSON.stringify(await pose()));
    const before = (await cameras(page))[0];
    await phone.click("#phone-record");
    await until("recording", () => page.evaluate(() => /Stop and save/.test(document.getElementById("phonecam-record").textContent)));
    await shot(phone, "phone-recording-390.png");
    for (let i = 1; i <= 25; i++) { await turn(i * 3); await page.waitForTimeout(80); }
    await phone.click("#phone-record");
    await until("the take is saved", () => page.evaluate(() => !!document.getElementById("phonecam-panel").dataset.take));
    const after = (await cameras(page))[0];
    assert.ok(after.keyframes.length >= 15, `keyframes: ${after.keyframes.length}`);
    const a = after.keyframes[0].target, z = after.keyframes[after.keyframes.length - 1].target;
    assert.ok(Math.hypot(a[0] - z[0], a[2] - z[2]) > 1, "the saved move turns");
    await press(page, "undo");
    assert.deepEqual((await cameras(page))[0], before, "one Undo takes the whole take back");
    await press(page, "redo");
    assert.deepEqual((await cameras(page))[0].keyframes, after.keyframes);
    await reveal(page, "#phonecam-record");
    await page.waitForTimeout(1200);
    await shot(page, "editor-phone-take-1366.png");
  } },
  { name: "the recorded clip's camera path follows the take, and recording it twice gives the same path", async run({ page, assert }) {
    await reveal(page, "#phonecam-stop");
    await page.setViewportSize({ width: 390, height: 844 });
    await reveal(page, "#phonecam-record");
    await page.locator("#phonecam-record").scrollIntoViewIfNeeded();
    await shot(page, "editor-phone-box-390.png");
    await openMenu(page, "menu-share");
    await page.locator("#live-invite").scrollIntoViewIfNeeded();
    await shot(page, "editor-invite-390.png");
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1366, height: 768 });
    await reveal(page, "#phonecam-stop");
    await page.click("#phonecam-stop");
    const paths = [];
    for (let k = 0; k < 2; k++) {
      const downloads = [], keep = (d) => downloads.push(d);
      page.on("download", keep);
      await page.evaluate(() => { delete document.documentElement.dataset.recorded; });
      await reveal(page, "#record");
      await page.click("#record");
      await page.waitForFunction(() => document.documentElement.dataset.recorded, null, { timeout: 280000 });
      await until("the files are offered", () => downloads.some((d) => d.suggestedFilename() === "Camera path.json"));
      page.off("download", keep);
      const file = path.join(OUT, `livelink-path-${k}.json`);
      await downloads.find((d) => d.suggestedFilename() === "Camera path.json").saveAs(file);
      paths.push(fs.readFileSync(file, "utf8"));
    }
    assert.equal(paths[0], paths[1]);
    const frames = JSON.parse(paths[0]).frames, pans = frames.map((f) => f.rotation[0]);
    assert.ok(Math.max(...pans) - Math.min(...pans) > 20, "the camera pans in the clip");
  } },
  { name: "no page had an error, and no page called anything but the router and the own Worker", async run({ assert }) {
    assert.deepEqual(problems, []);
    for (const c of room.calls) assert.ok(c.url.startsWith(WORKER.replace("https:", "wss:") + "/v1/owlive/ws?") || c.url.startsWith(WORKER) || c.url.startsWith("https://syok-ai-router."), c.url);
    for (const c of room.calls.filter((x) => /^wss:/.test(x.url))) assert.doesNotMatch(c.url, /token|bearer|example\.com/i);
  } },
], { screenshot: "livelink.png", beforeGoto: async (page) => { await room.wire(page, { signedIn: true }); }, gate: false });
