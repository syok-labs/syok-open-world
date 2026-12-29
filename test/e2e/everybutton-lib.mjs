// The every-button crawler. It opens every page, menu, panel and folded section, finds every control a person can see, presses each one from a fresh
// load, and fails on a control that does nothing. Imported by the everybutton*.mjs files; see those for which combinations each CI job runs.
// No network: the page's own server only, plus a stand-in for the Syok router; every other request is aborted (and counts as something the control did).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { startServer } from "./server.mjs";
import { ROUTES, DEV_PAGES, parseRoute } from "../../src/editor/frame.mjs";
import { SETTINGS_SECTIONS } from "../../src/workspace.mjs";
import { cubePly } from "../helpers/cube-splat.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "out");
const siteRoot = path.resolve(here, "../../site");
const ROUTER = "https://syok-ai-router.hosehmanagement.workers.dev";
const WORKER = "https://me.standin.workers.dev";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpUuQAAAABJRU5ErkJggg==", "base64");
const EMPTY_WORLD = JSON.stringify({ format: "syok-open-world", version: 1, name: "Empty", layers: Object.fromEntries(["ground", "build", "cast", "shoot", "events"].map((l) => [l, { label: "hand_made", items: [] }])) });

/* Controls that are allowed to show no effect, or to stay switched off. Every entry is [pattern matched against the control's key, reason].
   Keep this short: the rule is that a control does something. */
export const EXCEPTIONS = [];
/* A control that is off in every state this job reaches passes only when it says what is needed: its hover text, or the reason written beside it. */
export const SAYS_WHAT_IS_NEEDED = /\bfirst\b|\bnothing\b|\bno\b|\bnot (yet|signed in)\b|\bis empty\b|\boff here\b|\bsigned? in to\b/i;

// The smallest model a page will take: one triangle.
function triangleGlb() {
  const bin = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
  const json = JSON.stringify({ asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteLength: bin.length }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }] });
  const text = Buffer.from(json + " ".repeat((4 - (json.length % 4)) % 4));
  const word = (...n) => Buffer.from(new Uint32Array(n).buffer);
  return Buffer.concat([word(0x46546c67, 2, 28 + text.length + bin.length), word(text.length, 0x4e4f534a), text, word(bin.length, 0x004e4942), bin]);
}
const loaded = (input, name, buffer, route) => async (page) => {
  await page.locator(input).setInputFiles({ name, mimeType: "application/octet-stream", buffer });
  await page.waitForFunction((r) => ["ready", "loaded"].includes(document.getElementById("route-" + r).dataset.state) || !!document.getElementById("route-" + r).dataset.count, route, { timeout: 30000 }).catch(() => {});
};

/* ---------------------------------------------------------------- in the page ---------------------------------------------------------------- */

// Runs before the page's own scripts.
function prepare({ signed }) {
  localStorage.setItem("syok-open-world:entered", "1");
  if (signed) {
    localStorage.setItem("syok_access_token", "standin-access");
    localStorage.setItem("syok_refresh_token", "standin-refresh");
    localStorage.setItem("syok_token_expiry", String(Date.now() + 36e5 * 24));
  }
  const log = (window.__eb = []);
  const raf = window.requestAnimationFrame.bind(window);   // fewer frames: software GL, and nothing here depends on the frame rate
  window.requestAnimationFrame = (cb) => setTimeout(() => raf(cb), 120);
  const wrap = (obj, name, tag, result) => { if (!obj || typeof obj[name] !== "function") return; obj[name] = function () { log.push(tag); return result === undefined ? undefined : Promise.resolve(result); }; };
  wrap(window, "print", "print");
  window.open = (u) => { log.push("window.open " + u); return { closed: false, close() {}, focus() {}, location: { href: "" } }; };
  wrap(Element.prototype, "requestFullscreen", "fullscreen", null);
  wrap(Document.prototype, "exitFullscreen", "exit fullscreen", null);
  wrap(navigator.clipboard, "writeText", "clipboard", null);
  wrap(navigator.clipboard, "write", "clipboard", null);
  wrap(navigator.clipboard, "readText", "clipboard read", "");
  wrap(navigator, "share", "share", null);
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => { log.push("camera or microphone asked"); return Promise.reject(new DOMException("denied in the test", "NotAllowedError")); };
  const typed = (v) => { try { return /a red lighthouse/.test(typeof v === "string" ? v : JSON.stringify(v)); } catch (e) { return false; } };
  for (const m of ["put", "add", "delete", "clear"]) { const o = IDBObjectStore.prototype[m]; IDBObjectStore.prototype[m] = function (...a) { log.push("saved data " + m); if (typed(a[0])) log.push("kept the typed words"); return o.apply(this, a); }; }
  for (const m of ["setItem", "removeItem"]) { const o = Storage.prototype[m]; Storage.prototype[m] = function (k, ...a) { const was = this.getItem(k); o.call(this, k, ...a); if (typed(a[0])) log.push("kept the typed words"); if (this.getItem(k) !== was && k !== "syok_sa") log.push("stored " + k); }; }
  for (const name of ["SpeechRecognition", "webkitSpeechRecognition"]) window[name] = class { start() { log.push("speech started"); setTimeout(() => this.onstart?.(), 0); } stop() { log.push("speech stopped"); setTimeout(() => this.onend?.(), 0); } abort() { this.stop(); } };
  if (window.speechSynthesis) window.speechSynthesis.speak = () => log.push("speak");
  const click = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function (...a) { if (this.type === "file") log.push("file chooser " + (this.id || this.accept)); return click.apply(this, a); };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...a) { log.push("media play"); return play.apply(this, a); };
  const scroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (...a) { if (!window.__ebQuiet) log.push("scrolled to " + (this.id || this.className || this.tagName)); return scroll.apply(this, a); };
}

// Every control that can be seen now, each with a key that stays the same over a reload.
function collect() {
  const SEL = 'button, a[href], a[id], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"], select, input:not([type="hidden"]):not([readonly]), textarea:not([readonly]), summary';   // a read-only box only shows text
  const list = [...document.querySelectorAll(SEL)];
  // things that only look pressable: a pointer cursor with no control around or inside it
  for (const n of document.querySelectorAll("body div, body span, body li, body img, body figure, body article, body p, body td")) {
    if (getComputedStyle(n).cursor !== "pointer" || getComputedStyle(n.parentElement).cursor === "pointer") continue;
    if (n.closest(SEL + ", label") || n.querySelector(SEL + ", label")) continue;
    list.push(n);
  }
  const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const seen = new Map(), out = [];
  for (const n of document.querySelectorAll("[data-eb]")) n.removeAttribute("data-eb");
  let i = 0;
  for (const n of list) {
    if (n.closest("[hidden], [inert]") || !n.getClientRects().length || !n.checkVisibility({ visibilityProperty: true })) continue;
    const r = n.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const owner = n.parentElement?.closest("[id]")?.id ?? "";
    const label = clean(n.getAttribute("aria-label") || (n.matches("input, select, textarea") ? n.closest("label")?.textContent || n.getAttribute("name") : n.textContent) || n.value).slice(0, 40);
    const data = [...n.attributes].filter((a) => /^data-(route|type|step|walk|move|act|id|sub|tool|group|target|section|kind|value)$|^(name|value)$/.test(a.name)).map((a) => `[${a.name}=${a.value.slice(0, 30)}]`).join("");
    let key = n.id ? "#" + n.id : `${owner ? "#" + owner + " " : ""}${n.tagName.toLowerCase()}${data} "${label.replace(/\d+(\.\d+)?/g, "N")}"`;
    const k = (seen.get(key) ?? 0) + 1; seen.set(key, k);
    if (k > 1) key += " ~" + k;
    n.setAttribute("data-eb", String(i));
    const off = n.disabled === true || n.getAttribute("aria-disabled") === "true" || !!n.closest("fieldset:disabled");
    out.push({
      i: i++, key, label, tag: n.tagName.toLowerCase(), type: (n.getAttribute("type") || "").toLowerCase(), id: n.id, off,
      tip: clean(n.dataset.tip || n.title), why: off ? clean([...(n.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? ""), n.closest('[role="tabpanel"]')?.querySelector(".cx-why:not([hidden])")?.textContent ?? "", n.title].join(" ")).slice(0, 200) : "", href: n.tagName === "A" ? n.getAttribute("href") : null,
      chosen: n.getAttribute("aria-selected") === "true" || !!n.getAttribute("aria-current") || (n.tagName === "A" && n.getAttribute("href") === location.hash) || (n.type === "radio" && n.checked) || (n.getAttribute("aria-pressed") === "true" && [...n.parentElement.children].filter((c) => c.hasAttribute("aria-pressed")).length > 1),
    });
  }
  return out;
}

// The page as lines, one per element, so that two moments can be compared.
function snapshot() {
  const lines = [];
  const skip = new Set(["SCRIPT", "STYLE", "LINK", "META"]);
  const walk = (n, at) => {
    if (skip.has(n.tagName) || n.id === "tip-bubble" || n.hasAttribute("data-eb-target")) return;
    // only what a person can see counts: a change in a hidden part is not an effect
    if (n.hidden || (!["OPTION", "OPTGROUP"].includes(n.tagName) && n.getClientRects().length === 0 && getComputedStyle(n).display !== "contents")) return;
    const attrs = [...n.attributes].filter((a) => !/^(data-eb|aria-describedby)/.test(a.name)).map((a) => `${a.name}=${a.value.slice(0, 200)}`).join(" ");
    const text = [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join(" ").replace(/\s+/g, " ").trim().slice(0, 300);
    const state = n.matches("input, select, textarea") ? `v=${n.value} c=${n.checked}` : "";
    const sc = n.scrollTop || n.scrollLeft ? `s=${Math.round(n.scrollTop)},${Math.round(n.scrollLeft)}` : "";
    lines.push(`${at}<${n.tagName.toLowerCase()} ${attrs}> ${text} ${state} ${sc}`.trim());
    if (n.tagName.toLowerCase() === "svg") return;
    [...n.children].forEach((c, i) => walk(c, `${at}.${i}`));
  };
  walk(document.body, "b");
  const a = document.activeElement;
  return { lines, url: location.href, title: document.title, focus: a && a !== document.body && !a.hasAttribute("data-eb-target") ? a.id || a.tagName + " " + (a.textContent || "").slice(0, 30) : "", scroll: `${scrollX},${scrollY}`, root: [...document.documentElement.attributes].map((x) => x.name + "=" + x.value).join(" "), log: window.__eb.length };
}

/* ---------------------------------------------------------------- outside the page ---------------------------------------------------------------- */

const standIn = (url, method) => {
  const p = new URL(url).pathname;
  if (p === "/v1/me") return { user: { email: "stand-in@example.com" }, personalWorkerUrl: WORKER, entitlement: { allowed: true }, isAdmin: false };
  if (p === "/v1/auth/refresh") return { accessToken: "standin-access", refreshToken: "standin-refresh", expiresIn: 86400 };
  if (p === "/v1/keys") return { keys: [], providers: [] };
  // one ready-made connector and one of the person's own, with one tool each (the shape test/e2e/connectors.mjs uses)
  if (p === "/v1/work/mcp") return { maxCustom: 24, servers: [{ id: "exa", label: "Exa web search", url: "https://mcp.exa.ai/mcp", blurb: "Live web search.", keyHeader: "x-api-key", keyHint: "Optional key", hasKey: false }, { id: "c-shop", label: "Shop", url: "https://mcp.shop.example/mcp", blurb: "Your own server.", custom: true, hasKey: true }] };
  if (/^\/v1\/work\/mcp\/[a-z0-9-]+\/tools$/.test(p)) return { server: { name: "stand-in", version: "1" }, instructions: "", tools: [{ name: "search", description: "Searches.", readOnly: true, inputSchema: { type: "object", required: ["query"], properties: { query: { type: "string" } } } }] };
  return { ok: true, hasKey: true, connected: false, pictures: true, keys: [], items: [], providers: [], models: [], jobs: [], history: [], status: method === "GET" ? "ready" : "queued" };
};

async function open(env, combo, seed) {
  const context = await env.browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce", acceptDownloads: true });
  const happened = [], errors = [], outside = [];
  await context.addInitScript(prepare, { signed: combo.signed });
  await context.route("**/*", (route) => {
    const u = route.request().url();
    if (u.startsWith(env.srv.url) || /^(data|blob):/.test(u)) return route.continue();
    if (u.startsWith(new URL("/app/", env.srv.url).href)) { happened.push("went to sign-in"); return route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>sign in</title>" }); }
    if (u.startsWith(ROUTER) || u.startsWith(WORKER)) {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      happened.push(`sent ${route.request().method()} ${new URL(u).pathname}`);
      if (/a red lighthouse/.test(route.request().postData() ?? "")) happened.push("sent the typed words");
      return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify(standIn(u, route.request().method())) });
    }
    outside.push(u); happened.push("request to " + new URL(u).host);
    if (route.request().resourceType() === "document") return route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>elsewhere</title>" });
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("request", (r) => { if (r.url().startsWith(env.srv.url)) happened.push("loaded " + r.url().slice(env.srv.url.length)); });
  page.on("response", (r) => { if (r.url().startsWith(env.srv.url) && r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url().slice(env.srv.url.length)}`); });
  page.on("pageerror", (e) => { if (page.url().startsWith(env.srv.url)) errors.push("page error: " + e.message); });
  page.on("download", (d) => happened.push("download " + d.suggestedFilename()));
  page.on("filechooser", () => happened.push("file chooser"));
  page.on("popup", (p) => { happened.push("new window"); p.close().catch(() => {}); });
  page.on("dialog", (d) => { happened.push("dialog: " + d.message()); d.dismiss().catch(() => {}); });
  await page.goto(env.srv.url, { waitUntil: "load" });
  await page.waitForSelector("html[data-door-ready=true]");
  const s = { context, page, happened, errors, outside, within: env.within, without: env.without };
  if (!seed.door && await page.evaluate(() => document.documentElement.dataset.doorOpen === "true")) await page.locator("#door-skip").click();
  if (combo.world === "empty") {
    await page.locator("#open-file-input").setInputFiles({ name: "empty.json", mimeType: "application/json", buffer: Buffer.from(EMPTY_WORLD) });
    await page.waitForFunction(() => /Empty/.test(document.getElementById("world-name").textContent));
    if (seed.door) await page.evaluate(() => document.dispatchEvent(new CustomEvent("syok:show-start")));
  }
  if (seed.hash) {
    await page.evaluate((h) => { location.hash = h; }, seed.hash);
    await page.waitForFunction((r) => document.documentElement.dataset.route === r, parseRoute(seed.hash).route);
  }
  if (seed.run) await seed.run(page);
  await quiet(s);
  return s;
}

// Waits until the page has stopped asking for things and stopped changing its element count.
async function quiet(s, max = 4000) {
  const end = Date.now() + max; let last = -1, lastN = -1;
  while (Date.now() < end) {
    await s.page.waitForTimeout(220);
    const n = await s.page.evaluate(() => document.getElementsByTagName("*").length + window.__eb.length).catch(() => -2);
    if (n === last && s.happened.length === lastN) return;
    last = n; lastN = s.happened.length;
  }
}

async function visible(s) {
  const list = await s.page.evaluate(collect);
  if (s.without) {   // a card that has jobs of its own (test/e2eworkflow.test.mjs checks it does)
    const theirs = new Set(await s.page.locator(`${s.without} [data-eb]`).evaluateAll((l) => l.map((n) => Number(n.getAttribute("data-eb")))));
    return list.filter((c) => !theirs.has(c.i));
  }
  if (!s.within) return list;   // a job for one card presses only what is in it; the page around it is pressed by the other jobs
  const inside = new Set(await s.page.locator(`${s.within} [data-eb]`).evaluateAll((l) => l.map((n) => Number(n.getAttribute("data-eb")))));
  return list.filter((c) => inside.has(c.i));
}

// Does to one control what a person would do.
const SLOW = new Set();   // controls that needed more than 3 s to take a press
async function act(s, c) {
  const page = s.page, el = page.locator(`[data-eb="${c.i}"]`);
  await el.evaluate((n) => { window.__ebQuiet = true; n.scrollIntoView({ block: "center", inline: "center" }); window.__ebQuiet = false; });
  if (c.tag === "select") {
    const next = await el.evaluate((n) => [...n.options].find((o) => !o.disabled && o.value !== n.value)?.value ?? null);
    if (next === null) return "only one choice";
    await el.selectOption(next, { timeout: 3000 });
    return "";
  }
  if (c.tag === "input" && c.type === "file") { await el.setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: PNG }, { timeout: 3000 }).catch(() => {}); return ""; }
  if (c.tag === "input" && c.type === "range") {
    await el.evaluate((n) => { const lo = Number(n.min || 0), hi = Number(n.max || 100), step = Number(n.step) || 1; n.value = String(Number(n.value) + step <= hi ? Number(n.value) + step * Math.max(1, Math.floor((hi - Number(n.value)) / step / 2)) : lo); n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); });
    return "";
  }
  if (c.tag === "input" && c.type === "color") { await el.evaluate((n) => { n.value = n.value === "#336699" ? "#993366" : "#336699"; n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); }); return ""; }
  if (c.tag === "textarea" || (c.tag === "input" && !["checkbox", "radio", "button", "submit"].includes(c.type))) {
    const v = c.type === "number" ? "3" : c.type === "date" ? "2027-01-02" : c.type === "url" ? "https://example.com/a" : "a red lighthouse";
    await el.fill(v, { timeout: 3000 });
    if (c.tag !== "textarea") await el.press("Enter"); else await el.blur();
    return "";
  }
  try { await el.click({ timeout: 3000 }); }
  catch (e) {
    // A busy machine drawing 3D in software can take longer than that. Only when the control itself is what a pointer
    // would hit is it given more time, and it is listed as slow. It still has to have an effect to pass.
    const clear = /Timeout/.test(e.message) && await el.evaluate((n) => { const r = n.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (t === n || n.contains(t)); });
    if (!clear) throw e;
    SLOW.add(c.key ?? c.i);
    if (!/performing click action/.test(e.message)) await el.click({ timeout: 20000 });   // never pressed twice
  }
  return "";
}

const shot = async (s, c) => crypto.createHash("sha1").update(await s.page.screenshot({ mask: [s.page.locator(`[data-eb="${c.i}"]`), s.page.locator("#tip-bubble")], animations: "disabled", caret: "hide" })).digest("hex");

// What the control itself says about being on or chosen.
const ownState = (s, c) => s.page.locator(`[data-eb="${c.i}"]`).evaluate((n) => ["aria-checked", "aria-pressed", "aria-selected", "aria-expanded", "open"].map((a) => n.getAttribute(a)).join() + "|" + !!n.checked + "|" + !!n.selected + "|" + !!n.parentElement?.open, null, { timeout: 2000 }).catch(() => null);

const hiddenNow = (s, c) => s.page.evaluate((i) => { const n = document.querySelector(`[data-eb="${i}"]`); return !n || !n.checkVisibility(); }, c.i).catch(() => false);

// A button that is there only while a short job runs (Stop): start the job and press the button in one step, so the job cannot end in between.
// Only words that change at the button's own press count. Null when either of the two is not on the page: the first answer stands.
async function pressAtOnce(s, starter, key) {
  if (![starter, key].every((k) => /^#[\w-]+$/.test(k))) return null;
  const words = await s.page.evaluate(([a, b]) => {
    const start = document.querySelector(a), n = document.querySelector(b);
    if (!start || !n) return null;
    start.click();
    if (!n.checkVisibility()) return null;
    const read = () => document.body.innerText, before = read().split("\n");
    n.click();
    return read().split("\n").filter((l) => l.trim() && !before.includes(l));
  }, [starter, key]);
  return words && { effects: words.map((w) => `says "${w.trim().slice(0, 80)}"`), errors: [], note: words.length ? "" : "nothing happened at its press" };
}

// Presses one control and says what changed outside it.
async function press(s, c) {
  const page = s.page;
  await page.locator(`[data-eb="${c.i}"]`).evaluate((n) => { n.setAttribute("data-eb-target", ""); n.addEventListener("click", (e) => { const a = e.currentTarget; if (a.tagName === "A" && a.hasAttribute("download")) { window.__eb.push("download link " + a.download); e.preventDefault(); } }); });
  await page.mouse.move(1279, 719);
  const a = await page.evaluate(snapshot);
  await page.waitForTimeout(180);
  const b = await page.evaluate(snapshot);
  const noise = new Set([...a.lines.filter((l) => !b.lines.includes(l)), ...b.lines.filter((l) => !a.lines.includes(l))].map((l) => l.split("<")[0]));
  const px = await shot(s, c);
  const own = await ownState(s, c);
  const mark = s.happened.length, errMark = s.errors.length, logMark = b.log;
  let note = "";
  try { note = await act(s, c); } catch (e) {
    // a press that closed its own control (Close) can be reported late on a slow machine: then what changed is read below, as for any press
    const closed = await page.evaluate((i) => { const n = document.querySelector(`[data-eb="${i}"]`); return !!n && !n.checkVisibility(); }, c.i).catch(() => false);
    if (!closed) {
    const top = await page.evaluate((i) => { const n = document.querySelector(`[data-eb="${i}"]`); if (!n) return "it went away"; const r = n.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t === n || n.contains(t) ? "nothing covers it, the press took too long" : t ? "covered by " + (t.id ? "#" + t.id : t.tagName + "." + t.className) : "off the screen"; }, c.i).catch(() => "?");
    return { effects: [], cannot: `${top}: ${e.message.split("\n")[0]}`, errors: [] };
    }
  }
  await quiet(s);
  await page.mouse.move(1279, 719);
  const after = await page.evaluate(snapshot).catch(() => null);
  const effects = [...new Set(s.happened.slice(mark))];
  if (!after) effects.push("page left");
  else {
    if (after.url !== b.url) effects.push("address " + after.url.replace(/^https?:\/\/[^/]+/, ""));
    if (after.log < logMark) effects.push("page reloaded");
    effects.push(...new Set(await page.evaluate((n) => window.__eb.slice(n), logMark)));
    if (after.title !== b.title) effects.push("title");
    if (after.root !== b.root) effects.push("page state " + after.root);
    if (after.scroll !== b.scroll) effects.push("scrolled");
    if (after.focus && after.focus !== b.focus) effects.push("focus to " + after.focus);
    const was = new Set(b.lines), now = new Set(after.lines);
    const changed = after.lines.filter((l) => !was.has(l) && !noise.has(l.split("<")[0]));
    const gone = b.lines.filter((l) => !now.has(l) && !noise.has(l.split("<")[0]));
    if (changed.length || gone.length) effects.push("page: " + (changed.length ? changed : gone.map((l) => "gone " + l)).slice(0, 6).map((l) => l.replace(/^[b.\d]+/, "").slice(0, 160)).join(" | "));
    // nothing in the page changed: compare what it looks like (the 3D view), when that stands still
    if (!effects.length) {
      const one = await shot(s, c).catch(() => px);
      if (one !== px && one === await shot(s, c).catch(() => "")) effects.push("the view changed");
    }
  }
  // a switch or check box that only turned itself over: that is a change of state, listed for a person to look at
  const now = effects.length ? null : await ownState(s, c);
  if (!effects.length && own !== null && now !== null && now !== own) effects.push("only its own on or off state changed");
  return { effects, note, errors: s.errors.slice(errMark) };
}

const isText = (c) => c.tag === "textarea" || c.tag === "select" || (c.tag === "input" && !["checkbox", "radio", "button", "submit", "file", "range", "color"].includes(c.type));
// Marks the button that goes with a text box: the first one that is on, in the nearest part of the page holding both.
const ownButton = (s, c) => s.page.evaluate((i) => {
  const field = document.querySelector(`[data-eb="${i}"]`);
  if (!field) return null;
  let box = field.parentElement;
  for (let up = 0; box && up < 4; up++, box = box.parentElement) {
    const buttons = [...box.querySelectorAll("button")].filter((b) => !b.disabled && b.getClientRects().length && b.checkVisibility());
    const b = buttons.find((x) => field.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING) ?? buttons[0];
    if (b) { document.querySelector("[data-eb-own]")?.removeAttribute("data-eb-own"); b.setAttribute("data-eb-own", ""); return b.id ? "#" + b.id : `"${b.textContent.trim().slice(0, 30)}"`; }
  }
  return null;
}, c.i);
// The first button after a typing box in the same row, when that one is switched off: its number in this list of controls, or null.
const offButton = (s, c) => s.page.evaluate((i) => {
  const field = document.querySelector(`[data-eb="${i}"]`);
  const next = field && [...field.parentElement.querySelectorAll("button")].find((x) => x.getClientRects().length && x.checkVisibility() && (field.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING));
  return next?.disabled ? next.getAttribute("data-eb") : null;
}, c.i);
// What pressing that button does. Digits are dropped so that times and counters do not make two runs differ.
async function pressOwn(s) {
  const page = s.page;
  const before = await page.evaluate(snapshot), mark = s.happened.length;
  await page.locator("[data-eb-own]").click({ timeout: 3000 });
  await quiet(s);
  const after = await page.evaluate(snapshot);
  const was = new Set(before.lines);
  return [...s.happened.slice(mark), ...after.lines.filter((l) => !was.has(l)).map((l) => l.replace(/^[b.\d]+/, "").replace(/ v=.*? c=\w+/, "")), ...await page.evaluate((n) => window.__eb.slice(n), before.log), after.url].map((x) => x.replace(/\d+/g, "N")).sort();
}

/* ---------------------------------------------------------------- the crawl ---------------------------------------------------------------- */

export function seedsFor(group) {
  const at = (name, hash, extra = {}) => ({ name, hash, ...extra });
  const press1 = (sel) => async (page) => { await page.locator(sel).click(); };
  const scene = [
    at("scene builder", "#/scene-builder"),
    at("start card", "", { door: true }),
    ...["build", "edit", "shoot", "film"].map((s) => at("step " + s, "#/scene-builder", { run: press1(`#steps .step[data-step="${s}"]`) })),
    at("world menu", "#/scene-builder", { run: press1("#crumb-session") }),
    at("export menu", "#/scene-builder", { run: press1("#act-export") }),
    at("share menu", "#/scene-builder", { run: press1("#act-share") }),
    at("help menu", "#/scene-builder", { run: press1("#act-help") }),
    at("something selected", "#/scene-builder", { run: async (page) => { await page.locator("#toggle-outline").click(); await page.locator("#outline-list button").first().click({ timeout: 2000 }).catch(() => {}); } }),
    at("edit with something selected", "#/scene-builder", { run: async (page) => { await page.locator("#toggle-outline").click(); await page.locator("#outline-list button").first().click({ timeout: 2000 }).catch(() => {}); await page.locator('#steps .step[data-step="edit"]').click(); } }),
    at("after saving", "", { door: true, run: async (page) => { await page.evaluate(() => document.getElementById("save").click()); await page.waitForTimeout(800); await page.evaluate(() => document.dispatchEvent(new CustomEvent("syok:show-start"))); } }),
    at("edit with cuts", "#/scene-builder", { run: async (page) => { await page.locator('#steps .step[data-step="shoot"]').click(); await page.locator("#starter-shoot").click(); await page.locator('#steps .step[data-step="edit"]').click(); } }),
    at("export menu with cuts", "#/scene-builder", { run: async (page) => { await page.locator('#steps .step[data-step="shoot"]').click(); await page.locator("#starter-shoot").click(); await page.locator("#act-export").click(); } }),
    at("a person with a route", "#/scene-builder", { run: async (page) => { await page.locator('#steps .step[data-step="shoot"]').click(); await page.locator("#shoot-add-person").click(); await page.evaluate(() => { const b = document.querySelector('[id^="shoot-select-person"]'); if (b && b.getAttribute("aria-pressed") !== "true") b.click(); document.getElementById("shoot-wp-x").value = "4"; document.getElementById("shoot-wp-z").value = "4"; document.getElementById("shoot-wp-add").click(); }); } }),
    at("a captured scan", "#/scene-builder", { run: async (page) => { await page.locator('#steps .step[data-step="build"]').click(); await page.locator("#captured-file").setInputFiles({ name: "cube.ply", mimeType: "application/octet-stream", buffer: Buffer.from(cubePly(1, 17)) }); await page.waitForFunction(() => !document.getElementById("captured-remove").disabled, null, { timeout: 30000 }).catch(() => {}); } }),
    at("cameras switched by hand", "#/scene-builder", { own: true, run: async (page) => { await page.locator('#steps .step[data-step="shoot"]').click(); await page.locator("#starter-shoot").click(); await page.locator("#multicam-open").click(); await page.locator("#multicam-auto").click({ timeout: 5000 }).catch(() => {}); await page.keyboard.press("2"); } }),
    at("shoot with cameras", "#/scene-builder", { run: async (page) => { await page.locator('#steps .step[data-step="shoot"]').click(); await page.locator("#starter-shoot").click(); await page.locator("#shoot-add-person").click().catch(() => {}); } }),
  ];
  const tools = ["view-maker", "layout-builder", "picture-maker", "lighting", "mesh-maker", "splat-viewer", "film-editor"].map((r) => at(r, "#/" + r));
  tools.push(at("film editor with a picture", "#/film-editor", { run: async (page) => { await page.locator("#fe-add-picture-layer").click(); await page.locator("#fe-file").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: PNG }); await page.waitForSelector(".fe-clip"); } }));
  tools.push(at("lighting with a model", "#/lighting", { run: loaded("#lt-file-model", "one.glb", triangleGlb(), "lighting") }),
    at("mesh maker with a scan", "#/mesh-maker", { run: loaded("#mm-file", "cube.ply", Buffer.from(cubePly(1, 17)), "mesh-maker") }),
    at("splat viewer with a scan", "#/splat-viewer", { run: loaded("#sv-file", "cube.ply", Buffer.from(cubePly(1, 17)), "splat-viewer") }));
  const fromTemplate = async (page) => { await page.evaluate(() => { const t = document.getElementById("template"); t.selectedIndex = 0; document.getElementById("start-template").click(); }); };
  const open = (...ids) => async (page) => { for (const id of ids) await page.locator(id).click({ timeout: 5000 }).catch(() => {}); };
  const both = (a, b) => async (page) => { await a(page); await b(page); };
  tools.push(at("search with things", "#/scene-builder", { own: true, run: async (page) => { await fromTemplate(page); await page.evaluate(() => { location.hash = "#/layout-builder"; }); await open("#lb-coach-ok", "#lb-search")(page); } }),
    at("lighting export with a model", "#/lighting", { own: true, run: both(loaded("#lt-file-model", "one.glb", triangleGlb(), "lighting"), open("#lt-export")) }),
    at("mesh view with a scan", "#/mesh-maker", { own: true, run: both(loaded("#mm-file", "cube.ply", Buffer.from(cubePly(1, 17)), "mesh-maker"), open("#mm-create", "#mm-view")) }));
  tools.push(at("layout builder with things", "#/scene-builder", { run: async (page) => { await fromTemplate(page); await page.evaluate(() => { location.hash = "#/layout-builder"; }); } }));
  const work = [
    at("switches ticked, ready to apply", "#/settings/advanced", { own: true, run: async (page) => { await page.locator("#agent-enabled").check(); await page.locator("#agent-consent").check(); } }),
    at("logbook with rows", "#/scene-builder", { run: async (page) => { await page.evaluate(() => { document.getElementById("save-file").click(); document.getElementById("save").click(); location.hash = "#/settings/logbook"; }); } }),
    at("playground with agents allowed", "#/settings/advanced", { run: async (page) => { await page.locator("#agent-enabled").check(); await page.locator("#agent-origin").fill("https://example.com"); await page.locator("#agent-add").click(); await page.locator("#agent-consent").check(); await page.locator("#agent-apply").click(); await page.waitForFunction(() => !!window.SyokOpenWorldAgent); await page.evaluate(() => { location.hash = "#/developer/playground"; }); } }),
    ...["library", "templates", "activity", "connectors"].map((r) => at(r, "#/" + r)),
    ...SETTINGS_SECTIONS.map((id) => at("settings " + id, "#/settings/" + id)),
    at("settings", "#/settings"),
    ...DEV_PAGES.map((p) => at("developer " + p, "#/developer/" + p)),
    at("account menu", "#/settings", { run: press1("#crumb-parent") }),
  ];
  // the tool pages are two halves, so that each job ends in good time
  const second = /lighting|mesh|splat|film/;
  const all = { scene, work, layout: tools.filter((t) => !second.test(t.name)), stage: tools.filter((t) => second.test(t.name)) };
  if (!all[group]) throw new Error("unknown group " + group);
  return all[group];
}

// only / except: a name of a starting state. A state with very many buttons (a person, with every ready movement) gets jobs of its own; test/e2eworkflow.test.mjs
// checks that whatever one job leaves out is in another.
export async function crawl({ groups, combos, name, only: onlyState, except, within, without, workers = Math.min(4, os.cpus().length), minutes = 17, depth = 3 }) {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await startServer();
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, args: ["--no-sandbox"] });
  const env = { srv, browser, within, without };
  const started = Date.now(), only = process.env.EB_ONLY ? new RegExp(process.env.EB_ONLY) : null;
  const results = [], disabled = new Map(), problems = [], outsideLinks = new Set();
  const notReached = new Set();
  let pressed = 0, stopped = "";
  for (const combo of combos) {
    const tag = `${combo.signed ? "signed in" : "signed out"}, ${combo.world} world`;
    const done = new Set(), queued = new Set(), worked = new Set();
    const queue = groups.flatMap(seedsFor).filter((s) => (!only || only.test(s.name)) && (!onlyState || s.name === onlyState) && s.name !== except).map((s) => ({ ...s, path: [] }));
    let active = 0;
    const replay = async (state) => {
      const s = await open(env, combo, state);
      for (const key of state.path) {
        // updated: some controls come only when a job on the page is done (a film export's "Keep a copy"), which takes longer on a busy machine: wait
        // for the control, up to 30 s. One that never comes is still a problem.
        let c; for (const end = Date.now() + 30000; ;) { c = (await visible(s)).find((x) => x.key === key); if (c || Date.now() > end) break; await s.page.waitForTimeout(250); }
        if (!c) { await s.context.close(); throw new Error("cannot get back to " + key); }
        await act(s, c); await quiet(s);
      }
      return s;
    };
    const work = async () => {
      for (;;) {
        const state = queue.shift();
        if (!state) { if (!active) return; await new Promise((r) => setTimeout(r, 200)); continue; }
        active++;
        const where = [state.name, ...state.path].join(" > ");
        let s = null;
        try {
          s = await replay(state);
          const list = await visible(s);
          const base = new Set(list.filter((c) => !c.off).map((c) => c.key));
          for (const c of list) if (c.href != null) checkLink(c, where, problems, outsideLinks);
          for (const c of list) if (c.off && !disabled.has(c.key)) disabled.set(c.key, { where: `${tag}: ${where}`, tip: c.tip, why: c.why, label: c.label });
          const todo = list.filter((c) => !c.off && (!done.has(c.key) || (state.own && !state.path.length && !worked.has(c.key))));
          for (const c of todo) done.add(c.key);
          for (const t of todo) {
            if (Date.now() - started > minutes * 60000) {
              stopped = "out of time";
              for (const left of todo.slice(todo.indexOf(t))) notReached.add(`${left.key} "${left.label}" in ${where}`);
              for (const q of queue.splice(0)) notReached.add(`the whole state ${[q.name, ...q.path].join(" > ")}`);
              break;
            }
            if (!s) s = await replay(state);
            let c = (await visible(s)).find((x) => x.key === t.key);
            if (!c) { done.delete(t.key); await s.context.close(); s = null; continue; }
            if (c.off) { if (!disabled.has(c.key)) disabled.set(c.key, { where: `${tag}: ${where}`, tip: c.tip, why: c.why, label: c.label }); done.delete(c.key); continue; }
            // the guided tour lies over part of the page: close it first, as a person would
            if (!/^#tour-/.test(c.key) && await s.page.locator(`[data-eb="${c.i}"]`).evaluate((n) => { n.scrollIntoView({ block: "center" }); const r = n.getBoundingClientRect(); return !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("#tour-box"); }).catch(() => false)) {
              await s.page.locator("#tour-skip").click(); await quiet(s);
              c = (await visible(s)).find((x) => x.key === t.key);
              if (!c) { notReached.add(`${t.key} (under the guided tour in ${where})`); continue; }
            }
            // the option already chosen may rightly do nothing: choose another beside it first, then press it
            let target = c;
            if (c.chosen) {
              const other = await s.page.locator(`[data-eb="${c.i}"]`).evaluate((n) => {
                const group = n.closest('[role="radiogroup"], [role="tablist"], [role="group"], nav, ul, .ws-seg, .bar') ?? n.parentElement;
                const o = [...group.querySelectorAll('[data-eb]')].find((x) => x !== n && !x.disabled && x.tagName === n.tagName);
                return o ? o.getAttribute("data-eb") : null;
              });
              if (other !== null) {
                await act(s, { ...c, i: other, chosen: false }).catch(() => {}); await quiet(s);
                target = (await visible(s)).find((x) => x.key === t.key) ?? null;
                if (!target) { await s.context.close(); s = await replay(state); target = (await visible(s)).find((x) => x.key === t.key); }
              }
            }
            let r = await press(s, target);
            if (r.cannot && state.path.length && await hiddenNow(s, target)) {   // it lives only while a short job runs, and the job ended before the press
              await s.context.close(); s = await replay({ ...state, path: state.path.slice(0, -1) });
              r = await pressAtOnce(s, state.path.at(-1), target.key) ?? r;
            }
            if (!r.effects.length && !r.cannot && isText(target)) {
              // its own button is off here (signed out, for example): the box can only wait for it, and the button must say what is needed.
              // The jobs where that button is on prove that it reads the box.
              const off = await offButton(s, target).catch(() => null), waits = off === null ? null : (await visible(s)).find((x) => String(x.i) === off);
              const button = waits && SAYS_WHAT_IS_NEEDED.test(`${waits.tip} ${waits.why}`) ? null : await ownButton(s, target).catch(() => null);
              if (waits && !button) r.effects.push(`waits for its button ${waits.key}, which is off here and says what is needed`);
              if (button) {
                const typedRun = await pressOwn(s).catch(() => null);
                let proven = !!typedRun?.some((x) => /typed words/.test(x));
                if (!proven && typedRun) {   // the same button with nothing typed, from the same start: the difference is what was typed
                  await s.context.close(); s = await replay(state);
                  const again = (await visible(s)).find((x) => x.key === t.key);
                  const plain = again && await ownButton(s, again).catch(() => null) ? await pressOwn(s).catch(() => null) : null;
                  proven = !!plain && JSON.stringify(plain) !== JSON.stringify(typedRun);
                }
                if (proven) r.effects.push(`read by the button ${button}`); else r.note = `its button ${button} did the same with and without typing`;
              }
              await s.context.close(); s = null;
            }
            pressed++;
            if (r.effects.length) worked.add(target.key);
            results.push({ combo: tag, where, key: c.key, tag: c.tag, type: c.type, label: c.label, tip: c.tip, chosen: c.chosen, id: c.id, ...r });
            if (process.env.EB_LOG || !r.effects.length) console.log(`${r.effects.length ? "  " : "??"} [${where}] ${c.key} -> ${r.cannot || r.effects.join("; ").slice(0, 200)}${r.errors.length ? " ERR " + r.errors[0] : ""}`);
            // did it show controls not seen before? then that is a state of its own
            // (another page is not: every page is a start of its own)
            if (s && state.path.length < depth && !r.effects.some((e) => e.startsWith("address "))) {
              const fresh = await visible(s).then((l) => l.filter((x) => !x.off && !base.has(x.key) && !done.has(x.key) && !queued.has(x.key))).catch(() => []);
              if (fresh.length) { for (const x of fresh) queued.add(x.key); queue.push({ ...state, path: [...state.path, c.key] }); }
            }
            if (s && (r.effects.length || r.cannot || ["input", "select", "textarea"].includes(c.tag))) { await s.context.close(); s = null; }
          }
        } catch (e) { problems.push(`[${tag}: ${where}] ${e.message.split("\n")[0]}`); }
        finally { if (s) await s.context.close().catch(() => {}); active--; }
      }
    };
    await Promise.all(Array.from({ length: workers }, work));
    console.log(`${tag}: ${done.size} controls, ${Math.round((Date.now() - started) / 1000)} s`);
  }
  await browser.close(); await srv.close();
  return report({ name, results, disabled, problems, outsideLinks, pressed, stopped, notReached: [...notReached].filter((x) => !results.some((r) => x.startsWith(r.key + " "))) });
}

function checkLink(c, where, problems, outsideLinks) {
  const h = c.href;
  if (/^(data|blob):/.test(h)) return;
  if (/^https?:/.test(h)) { outsideLinks.add(h); return; }
  if (h.startsWith("#/")) {
    const [name, sub = ""] = h.slice(2).split(/[/?]/);
    if (!ROUTES.includes(name) || (name === "settings" && sub && !SETTINGS_SECTIONS.includes(sub) && sub !== "advanced") || (name === "developer" && sub && !DEV_PAGES.includes(sub))) problems.push(`[${where}] ${c.key} links to ${h}, which is no page`);
    return;
  }
  if (h.startsWith("#")) return;
  if (h.startsWith("/")) { outsideLinks.add(h + " (another part of syok-ai.com)"); return; }
  const f = path.join(siteRoot, h.split(/[?#]/)[0]);
  if (!fs.existsSync(f)) problems.push(`[${where}] ${c.key} links to ${h}, which is not a file of the site`);
}

function report({ name, results, disabled, problems, outsideLinks, pressed, stopped, notReached }) {
  const allowed = (key) => EXCEPTIONS.find(([re]) => re.test(key));
  const enabled = new Set(results.map((r) => r.key));
  const dead = [], selected = [], errors = [];
  const worked = new Set(results.filter((r) => r.effects.length).map((r) => r.key));
  for (const r of results) {
    for (const e of r.errors) errors.push(`[${r.combo}: ${r.where}] ${r.key}: ${e}`);
    if (r.effects.length) continue;
    if (r.chosen) selected.push(r.key);
    else if (r.note === "only one choice") dead.push(`[${r.combo}: ${r.where}] ${r.key} "${r.label}": a list with only one choice`);
    else if (isText(r) && worked.has(r.key)) continue;   // a box that works where there is something for it to find or a button that is on
    else if (!allowed(r.key)) dead.push(`[${r.combo}: ${r.where}] ${r.key} "${r.label}" (${r.tip}): ${r.cannot || r.note || "nothing happened"}`);
  }
  const stillOff = [...disabled].filter(([key]) => !enabled.has(key) && !allowed(key));
  const line = ([key, d]) => `[${d.where}] ${key} "${d.label}" hover: ${d.tip || "(none)"}${d.why ? ` beside it: ${d.why}` : ""}`;
  const says = ([, d]) => SAYS_WHAT_IS_NEEDED.test(`${d.tip} ${d.why}`);
  const neverOn = stillOff.filter((x) => !says(x)).map(line), offSays = stillOff.filter(says).map(line);
  const summary = { pressed, controls: enabled.size, dead, neverOn, problems, errors: [...new Set(errors)], outsideLinks: [...outsideLinks].sort(), selected: [...new Set(selected)], notReached, stopped };
  summary.waits = [...new Set(results.flatMap((r) => r.effects.filter((e) => /^waits for its button/.test(e)).map((e) => `${r.key} ${e}`)))];
  summary.own = [...new Set(results.filter((r) => r.effects[0] === "only its own on or off state changed").map((r) => r.key))];
  summary.words = [...new Set(results.flatMap((r) => r.effects.filter((e) => /coming soon|not built|not yet/i.test(e)).map((e) => `${r.key}: ${e.slice(0, 200)}`)))];
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify({ summary, results, disabled: [...disabled] }, null, 1));
  const text = [`${pressed} presses on ${enabled.size} different controls (${worked.size} did something)`];
  for (const [title, list] of [["DEAD", dead], ["SWITCHED OFF EVERYWHERE HERE AND NOT SAYING WHY", neverOn], ["OFF IN THIS JOB, SAYING WHAT IS NEEDED", offSays], ["PROBLEMS", problems], ["ERRORS WHILE PRESSING", summary.errors], ["ONLY ITS OWN STATE CHANGED", summary.own], ["TYPING BOXES WHOSE BUTTON IS OFF HERE", summary.waits], ["SLOW TO PRESS (over 3 s with nothing over it)", [...SLOW]], ["SAYS NOT BUILT OR SOON AFTER A PRESS", summary.words], ["OUTSIDE LINKS (not fetched)", summary.outsideLinks], ["NOT REACHED (not pressed)", notReached], ["ALLOWED (with reason)", EXCEPTIONS.map(([re, why]) => `${re}: ${why}`)]]) {
    text.push("", `${title}: ${list.length}`, ...list.map((l) => "  " + l));
  }
  if (stopped) text.push("", "STOPPED: " + stopped);
  fs.writeFileSync(path.join(OUT, `${name}.txt`), text.join("\n") + "\n");
  console.log("\n" + text.join("\n"));
  return !dead.length && !neverOn.length && !problems.length && !summary.errors.length && !stopped;
}
