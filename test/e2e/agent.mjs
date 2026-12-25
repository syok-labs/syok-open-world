// e2e for Outside-agent control (Settings > Advanced), with a FAKE bridge that holds a fake token and no network. Proves: the page object does not exist and messages go
// unanswered by default; the risk box gates Apply; bad origins are refused; once on, the object and an allowed-origin message work through the editor's own checks (apply = one undo
// step, internal operations refused, export is real GLB bytes); a message from an origin that is not listed, and from a sandboxed frame (origin "null"), gets no reply; turning off removes
// the object; after a reload it is off again while the origin list is kept; no answer or storage holds the fake token; the page called no outside host.
import { runPage, openAdvanced } from "./page.mjs";

const TOKEN = "FAKE-TOKEN-AGENT-9999";
const outside = [];
const fakeBridge = () => {
  const api = async () => ({ ok: true });
  const fake = { signedIn: () => true, isPaid: () => true, api, apiRaw: api, signInUrl: () => "/app/", ready: async () => {}, account: () => ({ token: "FAKE-TOKEN-AGENT-9999" }) };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
  window.__replies = [];
  window.addEventListener("message", (e) => { if (e.data && e.data.syokAgent === 1 && "ok" in e.data) window.__replies.push({ origin: e.origin, data: e.data }); });
};
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:") || u === "about:srcdoc") return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
const stored = (page) => page.evaluate(() => localStorage.getItem("syok_open_world_agent"));
const has = (page) => page.evaluate(() => typeof window.SyokOpenWorldAgent !== "undefined");
const callAgent = (page, method, params) => page.evaluate(([m, p]) => window.SyokOpenWorldAgent.call(m, p), [method, params]);
const postSelf = (page, id, method, params) => page.evaluate(([i, m, p]) => { window.postMessage({ syokAgent: 1, id: i, method: m, params: p }, location.origin); }, [id, method, params]);
const replies = (page) => page.evaluate(() => window.__replies.map((r) => ({ origin: r.origin, id: r.data.id, ok: r.data.ok })));
const settle = (page) => page.waitForTimeout(400);
const add = { op: "add_item", layer: "build", id: "agent-box-1", kind: "box", position: [3, 0, 3] };
const answers = [];
let own = "";

const steps = [
  { name: "off by default: no page object, nothing stored, Apply is off, and a message to the page gets no reply", async run({ page, assert }) {
    own = await page.evaluate(() => location.origin);
    assert.equal(await has(page), false);
    await openAdvanced(page);   // updated: the frame unfolds these panels on #/settings/advanced, so they are only clicked when still folded
    assert.match(await text(page, "#agent-box legend"), /Outside-agent control \(off\)/);
    assert.equal(await page.isDisabled("#agent-apply"), true);
    assert.equal(await stored(page), null);
    assert.equal(await page.getAttribute("#agent-box", "data-agent"), "off");
    await postSelf(page, "x1", "summary"); await settle(page);
    assert.deepEqual(await replies(page), []);
  } },
  { name: "bad origins are refused with a reason (wildcard, path, plain http to the internet, login, null, empty)", async run({ page, assert }) {
    const tryAdd = async (v) => { await page.fill("#agent-origin", v); await page.click("#agent-add"); return text(page, "#agent-status"); };
    assert.match(await tryAdd("*"), /no wildcards/);
    assert.match(await tryAdd("https://*.example.com"), /no wildcards/);
    assert.match(await tryAdd("https://a.example.com/path"), /origin only/);
    assert.match(await tryAdd("http://a.example.com"), /use https/);
    assert.match(await tryAdd("https://u:p@a.example.com"), /no user name/);
    assert.match(await tryAdd("null"), /not a web origin/);
    assert.match(await tryAdd(""), /1 to 200/);
    assert.equal(await page.locator("#agent-origins li").count(), 0);
  } },
  { name: "turning it on without a listed origin is refused; the switch alone changes nothing until the risk box is ticked (a forced click does nothing)", async run({ page, assert }) {
    await page.check("#agent-enabled");
    assert.match(await text(page, "#agent-changes"), /Turn ON outside-agent control/);
    assert.equal(await page.isDisabled("#agent-apply"), true);
    await page.evaluate(() => { const b = document.getElementById("agent-apply"); b.disabled = false; b.click(); });
    assert.match(await text(page, "#agent-status"), /Tick the box/);
    assert.equal(await has(page), false);
    await page.check("#agent-consent"); await page.click("#agent-apply");
    assert.match(await text(page, "#agent-status"), /at least one origin/);
    assert.equal(await has(page), false); assert.equal(await stored(page), null);
  } },
  { name: "add this page's own origin, tick the risk box, Apply: the object appears (frozen), the state says ON, only the origin list is stored", async run({ page, assert }) {
    await page.fill("#agent-origin", own); await page.click("#agent-add");
    assert.equal(await page.locator("#agent-origins li").count(), 1);
    assert.equal(await page.isChecked("#agent-consent"), false);                                   // the draft changed: the tick must be given again
    await page.check("#agent-consent"); assert.equal(await page.isEnabled("#agent-apply"), true);
    await page.click("#agent-apply");
    assert.equal(await has(page), true);
    assert.equal(await page.evaluate(() => Object.isFrozen(window.SyokOpenWorldAgent)), true);
    assert.match(await text(page, "#agent-box legend"), /Outside-agent control \(ON\)/);
    assert.match(await text(page, "#agent-state"), /ON for this visit/);
    assert.deepEqual(JSON.parse(await stored(page)), { origins: [own] });
    assert.equal(await page.isChecked("#agent-consent"), false);
  } },
  { name: "page object: summary and listOps read the world; apply adds one item as ONE undo step the Undo button sees; undo and redo work", async run({ page, assert }) {
    const s = await callAgent(page, "summary"); answers.push(s);
    assert.equal(s.ok, true); assert.equal(s.canUndo, false);
    const before = s.summary.layers.build.items;
    const ops = await callAgent(page, "listOps"); answers.push(ops);
    assert.ok(ops.ops.some((o) => o.name === "add_item"));
    const c = await callAgent(page, "check", { ops: [add] }); assert.equal(c.ok, true);
    assert.equal((await callAgent(page, "summary")).summary.layers.build.items, before, "check applied nothing");
    const a = await callAgent(page, "apply", { ops: [add] }); answers.push(a);
    assert.equal(a.ok, true);
    assert.equal((await callAgent(page, "summary")).summary.layers.build.items, before + 1);
    assert.equal(await page.isEnabled("#undo"), true);                                              // the same store: the page's own Undo button sees the agent's step
    assert.match(await text(page, "#agent-state"), /Calls so far: \d+ \(last: summary\)/);
    assert.equal((await callAgent(page, "undo")).ok, true);
    assert.equal((await callAgent(page, "summary")).summary.layers.build.items, before);
    assert.equal((await callAgent(page, "redo")).ok, true);
    await page.click("#undo");                                                                      // and the page's own Undo undoes the agent's step
    assert.equal((await callAgent(page, "summary")).summary.layers.build.items, before);
  } },
  { name: "the editor's own checks hold: a bad batch changes nothing, an internal operation is refused", async run({ page, assert }) {
    const before = (await callAgent(page, "summary")).summary.layers.build.items;
    const bad = await callAgent(page, "apply", { ops: [add, { op: "remove_item", layer: "nope", id: "x" }] });
    assert.equal(bad.ok, false); assert.equal(bad.code, "refused");
    const internal = await callAgent(page, "apply", { ops: [{ op: "load_map", buildings: [], roads: [] }] });
    assert.equal(internal.ok, false); assert.match(internal.error, /unknown operation/);
    assert.equal((await callAgent(page, "summary")).summary.layers.build.items, before);
    assert.equal((await callAgent(page, "apply", { ops: [] })).code, "bad_request");
    assert.equal((await callAgent(page, "eval")).code, "unknown_method");
  } },
  { name: "export gives real GLB bytes, a level text and the world as JSON", async run({ page, assert }) {
    const g = await page.evaluate(() => { const r = window.SyokOpenWorldAgent.call("export", { format: "glb" }); return { ok: r.ok, magic: String.fromCharCode(...r.bytes.slice(0, 4)), len: r.bytes.length, name: r.filename }; });
    assert.equal(g.ok, true); assert.equal(g.magic, "glTF"); assert.ok(g.len > 100); assert.match(g.name, /\.glb$/);
    const w = await callAgent(page, "export", { format: "world" }); answers.push({ ...w });
    assert.ok(JSON.parse(w.text).layers.build.items.length > 0);
    assert.equal((await callAgent(page, "export", { format: "exe" })).code, "bad_request");
  } },
  { name: "postMessage from a listed origin gets a reply posted back to that exact origin; an apply by message is one undo step", async run({ page, assert }) {
    await postSelf(page, "m1", "summary"); await postSelf(page, "m2", "apply", { ops: [add] }); await postSelf(page, "m3", "nope");
    await page.waitForFunction(() => window.__replies.length >= 3);
    const r = await replies(page);
    assert.deepEqual(r.map((x) => [x.id, x.ok]), [["m1", true], ["m2", true], ["m3", false]]);
    assert.ok(r.every((x) => x.origin === own));
    assert.equal(await page.isEnabled("#undo"), true);
    await callAgent(page, "undo");
  } },
  { name: "a sandboxed frame (origin null) and a malformed message get no reply and change nothing", async run({ page, assert }) {
    const before = (await callAgent(page, "summary")).summary.layers.build.items;
    const got = await page.evaluate(() => new Promise((resolve) => {
      const f = document.createElement("iframe"); f.setAttribute("sandbox", "allow-scripts");
      f.srcdoc = "<script>var n=0;addEventListener('message',function(e){n++});parent.postMessage({syokAgent:1,id:'frame',method:'apply',params:{ops:[{op:'add_item',layer:'build',id:'frame-1',kind:'box',position:[0,0,0]}]}},'*');setTimeout(function(){parent.postMessage({probe:true,got:n},'*')},700);<\/script>";
      window.addEventListener("message", (e) => { if (e.data && e.data.probe) resolve({ got: e.data.got, origin: e.origin }); });
      document.body.append(f);
    }));
    assert.equal(got.got, 0, "the frame received nothing back");
    assert.equal((await callAgent(page, "summary")).summary.layers.build.items, before);
    const n = (await replies(page)).length;
    await page.evaluate(() => { window.postMessage("hello", location.origin); window.postMessage({ syokAgent: 2, id: 1, method: "summary" }, location.origin); window.postMessage({ id: 1, method: "summary" }, location.origin); });
    await settle(page);
    assert.equal((await replies(page)).length, n);
  } },
  { name: "list only another origin: a message from this page's own origin is now ignored; the origin check is exact", async run({ page, assert }) {
    await page.fill("#agent-origin", "https://agent.example.com"); await page.click("#agent-add");
    await page.click("#agent-origins li:first-child button");                                       // remove the page's own origin
    assert.deepEqual(await page.locator("#agent-origins li").allInnerTexts().then((t) => t.map((x) => x.replace(/\s*Remove\s*$/, ""))), ["https://agent.example.com"]);
    await page.check("#agent-consent"); await page.click("#agent-apply");
    assert.deepEqual(JSON.parse(await stored(page)), { origins: ["https://agent.example.com"] });
    const n = (await replies(page)).length;
    await postSelf(page, "m9", "summary"); await settle(page);
    assert.equal((await replies(page)).length, n);
    assert.equal(await has(page), true);
  } },
  { name: "turn it off: the object is gone and messages are not answered; the list is kept", async run({ page, assert }) {
    await page.uncheck("#agent-enabled"); await page.check("#agent-consent"); await page.click("#agent-apply");
    assert.equal(await has(page), false);
    assert.match(await text(page, "#agent-box legend"), /\(off\)/);
    assert.deepEqual(JSON.parse(await stored(page)), { origins: ["https://agent.example.com"] });
  } },
  { name: "after a reload it is off again, the origin list is kept, and no stored text holds the on switch", async run({ page, assert }) {
    await page.click("#agent-origins li:first-child button"); await page.check("#agent-enabled");   // draft only: nothing applied
    await page.reload({ waitUntil: "load" });
    assert.equal(await has(page), false);
    await openAdvanced(page);
    assert.match(await text(page, "#agent-state"), /off\. Allowed origins saved: 1/);
    assert.equal(await page.locator("#agent-origins li").count(), 1);
    assert.ok(!/enabled|true/i.test(await stored(page)));
  } },
  { name: "no answer or storage holds the fake token or an endpoint; the page called no outside host", async run({ page, assert }) {
    const all = JSON.stringify(answers) + await page.evaluate(() => JSON.stringify({ l: Object.entries(localStorage), s: Object.entries(sessionStorage), c: document.cookie }));
    assert.ok(!all.includes(TOKEN), "token found");
    assert.ok(!/token|secret|password|bearer|authorization|workers\.dev|SyokOpenWorldBridge/i.test(JSON.stringify(answers)));
    assert.deepEqual(outside, []);
  } },
];

const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "agent.png", timeout: 30000 });
process.exit(r.ok ? 0 : 1);
