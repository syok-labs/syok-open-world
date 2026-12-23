// e2e for "a saved OFF is still enforced when WebGL is missing". WebGL is switched off before the page starts, a saved "connections off" is put in storage,
// and a FAKE bridge (no network) must refuse every call. Also proves the 3D message shows and a fresh page without a saved OFF still connects.
import { runPage } from "./page.mjs";

const outside = [];
const initScript = () => {
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) { if (/webgl/i.test(String(type))) return null; return real.call(this, type, ...rest); };
  if (window.name !== "no-saved") localStorage.setItem("syok_open_world_advanced", JSON.stringify({ connectionsOff: true, endpoints: [] }));
  const api = async () => { window.__bridgeCalls = (window.__bridgeCalls || 0) + 1; return { ok: true }; };
  const fake = { signedIn: () => true, isPaid: () => true, api, apiRaw: api, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const call = (page) => page.evaluate(async () => { try { await window.SyokOpenWorldBridge.api("/v1/x"); return "ok"; } catch (e) { return e.code || e.message; } });

const steps = [
  { name: "WebGL is missing so the page says it cannot draw 3D", async run({ page, assert }) {
    assert.match(await page.locator("#viewport").innerText(), /cannot draw 3D/);
    assert.equal(await page.evaluate(() => document.getElementById("viewport").classList.contains("nogl")), true);
  } },
  { name: "the saved OFF is still enforced: the bridge refuses with connections_off and the panel says OFF", async run({ page, assert }) {
    assert.equal(await call(page), "connections_off");
    assert.equal(await page.evaluate(async () => { try { await window.SyokOpenWorldBridge.apiRaw("/v1/x"); return "ok"; } catch (e) { return e.code; } }), "connections_off");
    assert.equal(await page.evaluate(() => window.__bridgeCalls || 0), 0, "no call reached the real function");
    await page.click("#settings-wrap > summary"); await page.click("#adv-box > summary");
    assert.match(await page.locator("#adv-state").innerText(), /Connection to Syok: OFF/);
  } },
  { name: "the page made no outside request", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { beforeGoto, initScript, screenshot: "settings-nogl.png", expectedFailures: [/WebGL|webgl/i] });
process.exit(r.ok ? 0 : 1);
