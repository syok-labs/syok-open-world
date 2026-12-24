// e2e for Settings > Advanced, with a FAKE bridge and no network. Proves: Apply stays off until the risk box is ticked (and a forced click does nothing),
// nothing is saved before Apply, "turn off the connection" makes the bridge refuse and survives a reload, turning it on restores the original calls,
// bad endpoint addresses (login, ?key=) are refused, endpoints are saved without any secret, and the page called no outside host.
import { runPage } from "./page.mjs";

const outside = [];
const fakeBridge = () => {
  window.__bridgeCalls = 0;
  const api = async () => { window.__bridgeCalls += 1; return { ok: true }; };
  const fake = { signedIn: () => true, isPaid: () => true, api, apiRaw: api, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
const call = (page) => page.evaluate(async () => { try { await window.SyokOpenWorldBridge.api("/v1/x"); return "ok"; } catch (e) { return e.code || e.message; } });
const stored = (page) => page.evaluate(() => localStorage.getItem("syok_open_world_advanced"));

const steps = [
  { name: "Settings > Advanced is on the page, closed; nothing is stored; Apply is off", async run({ page, assert }) {
    /* updated: the panel now lives in the Settings page, section Advanced settings, not in a menu of the editor */
    await page.evaluate(() => { location.hash = "#/settings/advanced"; });
    await page.waitForSelector("#settings-wrap:visible");
    assert.equal(await page.isVisible("#settings-wrap"), true);
    await page.click("#settings-wrap > summary"); await page.click("#adv-box > summary");
    assert.equal(await page.isDisabled("#adv-apply"), true);
    assert.equal(await stored(page), null);
    assert.match(await text(page, "#adv-state"), /Connection to Syok: on\. Saved endpoints: 0/);
    assert.equal(await call(page), "ok");
  } },
  { name: "changing the switch alone changes nothing: Apply stays off until the risk box is ticked, a forced click does nothing", async run({ page, assert }) {
    await page.check("#adv-connections-off");
    assert.match(await text(page, "#adv-changes"), /Turn OFF the connection to Syok/);
    assert.equal(await page.isDisabled("#adv-apply"), true);
    await page.evaluate(() => { const b = document.getElementById("adv-apply"); b.disabled = false; b.click(); });
    assert.match(await text(page, "#adv-status"), /Tick the box/);
    assert.equal(await stored(page), null);
    assert.equal(await call(page), "ok");                                                         // still connected: nothing was applied
  } },
  { name: "ticking the risk box then Apply turns the connection off: the bridge refuses, the state says OFF, the box un-ticks", async run({ page, assert }) {
    await page.check("#adv-consent");
    assert.equal(await page.isEnabled("#adv-apply"), true);
    await page.click("#adv-apply");
    assert.equal(await call(page), "connections_off");
    assert.equal(await page.evaluate(async () => { try { await window.SyokOpenWorldBridge.apiRaw("/v1/x"); return "ok"; } catch (e) { return e.code; } }), "connections_off");
    assert.match(await text(page, "#adv-state"), /Connection to Syok: OFF/);
    assert.equal(await page.isChecked("#adv-consent"), false);
    assert.equal(await page.isDisabled("#adv-apply"), true);
    assert.deepEqual(JSON.parse(await stored(page)), { connectionsOff: true, endpoints: [] });
  } },
  { name: "after a reload the saved OFF still holds (no call gets through)", async run({ page, assert }) {
    await page.reload({ waitUntil: "load" });
    assert.equal(await call(page), "connections_off");
    await page.click("#settings-wrap > summary"); await page.click("#adv-box > summary");
    assert.match(await text(page, "#adv-state"), /Connection to Syok: OFF/);
  } },
  { name: "bad endpoints are refused with a reason: login in the address, a ?key= part, plain http to the internet, no name", async run({ page, assert }) {
    const tryAdd = async (name, url) => { await page.fill("#adv-name", name); await page.fill("#adv-url", url); await page.click("#adv-add"); return text(page, "#adv-status"); };
    assert.match(await tryAdd("A", "https://user:pw@x.example.com"), /user name or password/);
    assert.match(await tryAdd("A", "https://x.example.com/?key=abc"), /\? or # part/);
    assert.match(await tryAdd("A", "http://x.example.com"), /use https/);
    assert.match(await tryAdd("", "https://x.example.com"), /name must be/);
    assert.equal(await page.locator("#adv-list li").count(), 0);
  } },
  { name: "Modal shortcut fills the name and kind; a good endpoint joins the draft but is not saved until Apply", async run({ page, assert }) {
    await page.click("#adv-preset-modal");
    assert.equal(await page.inputValue("#adv-name"), "Modal"); assert.equal(await page.inputValue("#adv-kind"), "gpu");
    await page.fill("#adv-url", "https://me--wan.modal.run"); await page.click("#adv-add");
    assert.equal(await page.locator("#adv-list li").count(), 1);
    assert.deepEqual(JSON.parse(await stored(page)), { connectionsOff: true, endpoints: [] });    // still the old saved config
    assert.match(await text(page, "#adv-changes"), /Add Cloud GPU "Modal" at https:\/\/me--wan\.modal\.run/);
    assert.equal(await page.isDisabled("#adv-apply"), true);
  } },
  { name: "turn the connection back on, tick, Apply: original calls are restored; the endpoint is saved with no secret", async run({ page, assert }) {
    await page.uncheck("#adv-connections-off"); await page.check("#adv-consent"); await page.click("#adv-apply");
    assert.equal(await call(page), "ok");
    assert.match(await text(page, "#adv-state"), /Connection to Syok: on\. Saved endpoints: 1/);
    assert.deepEqual(JSON.parse(await stored(page)), { connectionsOff: false, endpoints: [{ name: "Modal", kind: "gpu", url: "https://me--wan.modal.run" }] });
    const dump = await page.evaluate(() => JSON.stringify({ l: Object.entries(localStorage), s: Object.entries(sessionStorage), c: document.cookie }));
    assert.ok(!/token|secret|password|key=/i.test(dump), "no secret-looking text in storage");
  } },
  { name: "Discard changes drops the draft; the page called no outside host", async run({ page, assert }) {
    await page.fill("#adv-name", "Temp"); await page.selectOption("#adv-kind", "mcp"); await page.fill("#adv-url", "https://mcp.example.com/sse"); await page.click("#adv-add");
    assert.equal(await page.locator("#adv-list li").count(), 2);
    await page.click("#adv-discard");
    assert.equal(await page.locator("#adv-list li").count(), 1);
    assert.deepEqual(outside, []);
  } },
  { name: "later fixes: Remove, preset and any draft change un-tick the risk box; corrupt saved text keeps OFF with a message; save-blocked message survives", async run({ page, assert }) {
    await page.fill("#adv-name", "Tmp2"); await page.fill("#adv-url", "https://t2.example.com"); await page.click("#adv-add");
    await page.check("#adv-consent"); assert.equal(await page.isEnabled("#adv-apply"), true);
    await page.click("#adv-list li:last-child button");                                              // Remove
    assert.equal(await page.isChecked("#adv-consent"), false); assert.equal(await page.isDisabled("#adv-apply"), true);
    await page.fill("#adv-name", "Tmp3"); await page.fill("#adv-url", "https://t3.example.com"); await page.click("#adv-add"); await page.check("#adv-consent");
    await page.click("#adv-preset-runpod"); assert.equal(await page.isChecked("#adv-consent"), false);   // preset
    await page.check("#adv-consent"); await page.click("#adv-discard"); assert.equal(await page.isChecked("#adv-consent"), false);
    const tryAdd = async (name, url) => { await page.fill("#adv-name", name); await page.fill("#adv-url", url); await page.click("#adv-add"); return text(page, "#adv-status"); };
    assert.match(await tryAdd("N", "http://10.evil.com"), /use https/);
    assert.match(await tryAdd("N", "https://x.example.com/a%3Fb"), /encoded/);
    assert.match(await tryAdd("N", "https://x.example.com/sk-abc"), /key or token/);
    assert.match(await tryAdd("N\u202eX", "https://x.example.com"), /name must be/);
    await page.evaluate(() => localStorage.setItem("syok_open_world_advanced", "{broken"));
    await page.reload({ waitUntil: "load" });
    assert.equal(await call(page), "connections_off");
    await page.click("#settings-wrap > summary"); await page.click("#adv-box > summary");
    assert.match(await text(page, "#adv-status"), /Saved settings could not be read; connection kept off until you apply new settings/);
    assert.match(await text(page, "#adv-state"), /Connection to Syok: OFF/);
    await page.evaluate(() => { Storage.prototype.setItem = function () { throw new Error("blocked"); }; });
    await page.uncheck("#adv-connections-off"); await page.check("#adv-consent"); await page.click("#adv-apply");
    assert.match(await text(page, "#adv-status"), /This browser blocked saving/);
    assert.ok(!/^Applied\./.test(await text(page, "#adv-status")));
    assert.equal(await call(page), "ok");
    assert.deepEqual(outside, []);
  } },
];

const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "settings.png" });
process.exit(r.ok ? 0 : 1);
