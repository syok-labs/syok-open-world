// e2e for the Connectors page. The page uses the REAL page bridge (site/bridge.js) with a made-up session; every address it asks for is answered
// inside this test by a PRETEND router whose rules and error sentences are copied from the router code (syok-ai-router: src/customer-worker-entry.ts,
// src/mcp.ts, src/mcpoauth.ts, src/webapi.ts). No real host, service or tool is ever called and nothing is spent.
import path from "node:path"; import fs from "node:fs";
import { runPage, OUT } from "./page.mjs";

const HOST = "https://me.example.workers.dev", CENTRAL = "https://syok-ai-router.hosehmanagement.workers.dev", APP = "https://syok-ai.com/syok-open-world/";
const SITE = path.resolve(import.meta.dirname, "../../site");
const KEYS = ["sk-live-KEY0000000000000001", "ctx7-KEY0000000000000002", "shop-KEY0000000000000003", "cs-SECRET000000000000004"];
const log = [], outside = [], refused = [], consoleText = [];
const mode = { old: false, hold: 0, toolError: false };
const st = { keys: {}, custom: [], pending: {} };
const HOSTILE = '<img src=x onerror="window.__owned=1"><a href="https://evil.example">click</a>';

const CATALOG = [
  { id: "exa", label: "Exa web search", url: "https://mcp.exa.ai/mcp", icon: "🌐", blurb: "Live web search and page reading, with links.", keyHeader: "x-api-key", keyHint: "Optional Exa API key for higher limits", signup: "https://dashboard.exa.ai/api-keys" },
  { id: "context7", label: "Context7 docs", url: "https://mcp.context7.com/mcp", icon: "📚", blurb: "Up-to-date documentation and code examples.", keyHeader: "CONTEXT7_API_KEY", keyHint: "Optional Context7 API key for higher limits", signup: "https://context7.com/dashboard" },
  { id: "deepwiki", label: "DeepWiki (GitHub repos)", url: "https://mcp.deepwiki.com/mcp", icon: "🐙", blurb: "Ask questions about any public GitHub repository." },
];
const TOOLS = [
  { name: "search", description: `Searches. ${HOSTILE}`, readOnly: true, inputSchema: { type: "object", required: ["query"], properties: { query: { type: "string", description: "What to look for" }, count: { type: "integer", default: 5 }, deep: { type: "boolean" }, kind: { type: "string", enum: ["web", "news"] }, filters: { type: "object" } } } },
  { name: "ping", readOnly: true, inputSchema: { type: "object", properties: {} } },
];
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
const cleanCustom = (label, url) => {
  let u; try { u = new URL(String(url ?? "").trim()); } catch { u = null; }
  if (!u || u.protocol !== "https:" || !u.hostname.includes(".")) return { error: "The address must be a public https:// MCP server (Streamable HTTP), e.g. https://example.com/mcp." };
  const l = String(label ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || u.hostname;
  return { id: `c-${slug(l) || "server"}`, label: l, url: u.toString() };
};
const full = (id) => st.custom.length >= 24 && !st.custom.some((x) => x.id === id);
const checkArgs = (schema, a) => {
  const props = schema.properties ?? {}, req = schema.required ?? [], out = {};
  for (const r of req) if (a[r] === undefined || a[r] === null || a[r] === "") return { error: `“${r}” is required.` };
  for (const [k, v] of Object.entries(a)) {
    const p = props[k], t = p?.type;
    if (!p) out[k] = v; else if (t === "integer" || t === "number") out[k] = Number(v); else if (t === "boolean") out[k] = v === true || v === "true"; else if (t === "object") out[k] = v; else out[k] = String(v);
    if (p?.enum && !p.enum.includes(out[k])) return { error: `“${k}” must be one of: ${p.enum.join(", ")}.` };
  }
  return { args: out };
};
const UNKNOWN_PASTE = "Syok couldn't tell what this is. Paste an OpenAPI/Swagger file (JSON or YAML), a cURL command, or an MCP config JSON.";
// what the router makes of the few texts this test pastes
function parsePaste(text, baseUrl) {
  const t = String(text ?? "");
  if (/^https:\/\/\S+$/.test(t.trim())) return { kind: "openapi", title: "Found API", base: baseUrl || "https://api.found.example", auth: { type: "none" }, warnings: [`Syok found the API description at ${t.trim()}/openapi.json.`], tools: 1 };
  if (/^curl\s/.test(t)) return { kind: "curl", title: "api.shop.example/v1/orders", base: baseUrl || "https://api.shop.example", auth: { type: "bearer" }, token: /Bearer (\S+?)["']/.exec(t)?.[1], warnings: [], tools: 1 };
  let doc; try { doc = JSON.parse(t); } catch { return { error: UNKNOWN_PASTE }; }
  if (doc.mcpServers) {
    const servers = [], warnings = [];
    for (const [label, v] of Object.entries(doc.mcpServers)) {
      if (!v.url) warnings.push(`“${label}” runs a program on a computer (a stdio server started with “${v.command}”). Syok runs in the cloud and can only use MCP servers that have an https:// address, so it can't be added.`);
      else servers.push({ label, url: v.url, hasHeaders: !!v.headers });
    }
    if (servers.some((s) => s.hasHeaders)) warnings.push("Some servers send headers (often a key). Syok doesn't copy them from here: paste the key in the key box when you add the server.");
    return { kind: "mcp", title: "MCP config", base: "", auth: { type: "none" }, warnings, servers, tools: 0 };
  }
  if (!doc.openapi) return { error: UNKNOWN_PASTE };
  const base = baseUrl || doc.servers?.[0]?.url;
  if (!base) return { error: "This file doesn't say where the API lives. Type the API's https:// address in Base URL." };
  return { kind: "openapi", title: doc.info.title, base, auth: { type: "none" }, warnings: [HOSTILE], tools: 2 };
}
const toolsOf = (n) => Array.from({ length: n }, (_, i) => ({ name: `op_${i + 1}`, title: `op_${i + 1}`, description: `GET /thing/${i + 1}`, method: "GET", path: `/thing/${i + 1}`, readOnly: true, inputSchema: { type: "object", properties: {} } }));

function router(method, p, body) {
  const no = (error, status = 400) => [status, { error }];
  if (mode.old) return [404, { error: "not_found" }];
  if (p === "/v1/work/mcp" && method === "GET") return [200, { servers: [...CATALOG.map((m) => ({ ...m, hasKey: !!st.keys[m.id] })), ...st.custom.map((c) => (c.api ? { id: c.id, label: c.label, url: c.url, icon: "🔗", blurb: "Your own web API.", custom: true, api: true, hasKey: !!c.token, oauth: false } : { id: c.id, label: c.label, url: c.url, icon: "🔌", blurb: "Your own MCP server.", custom: true, hasKey: !!c.token || !!c.oauth, oauth: !!c.oauth }))], maxCustom: 24 }];
  if (p === "/v1/work/mcp/custom" && method === "POST") {
    const c = cleanCustom(body.label, body.url); if (c.error) return no(c.error);
    if (full(c.id)) return no("You can add up to 24 of your own MCP servers — remove one first.");
    if (new URL(c.url).hostname.startsWith("locked.")) return no(`The MCP server needs a key or login (it answered 401). ${body.token ? "Got " + body.token : ""}`.trim());
    st.custom = [...st.custom.filter((x) => x.id !== c.id), { ...c, token: body.token }];
    return [200, { ok: true, server: { ...c, icon: "🔌", custom: true, hasKey: !!body.token }, tools: TOOLS.length }];
  }
  let m;
  if ((m = /^\/v1\/work\/mcp\/custom\/([^/]+)$/.exec(p)) && method === "DELETE") { st.custom = st.custom.filter((x) => x.id !== m[1]); return [200, { ok: true }]; }
  if ((m = /^\/v1\/work\/mcp\/key\/([^/]+)$/.exec(p)) && (method === "PUT" || method === "DELETE")) {
    const cat = CATALOG.find((x) => x.id === m[1]), api = !cat && st.custom.find((x) => x.id === m[1] && x.api), key = String(body?.key ?? "").trim();
    if (!api && !cat?.keyHeader) return no("This connector doesn't take a key.");
    if (method === "DELETE") { if (api) delete api.token; else delete st.keys[m[1]]; return [200, { ok: true }]; }
    if (key.length < (api ? 4 : 8) || key.length > (api ? 4000 : 500)) return no("That doesn't look like a key — copy it again.");
    if (api) api.token = key; else st.keys[m[1]] = key;
    return [200, { ok: true, masked: "…" + key.slice(-4) }];
  }
  if (p === "/v1/work/mcp/oauth/start" && method === "POST") {
    const c = cleanCustom(body.label, body.url); if (c.error) return no(c.error);
    let back; try { back = new URL(body.redirectUri); } catch { back = null; }
    if (!back || back.protocol !== "https:" || !/^(?:[a-z0-9-]+\.)*syok-ai\.com$/i.test(back.hostname) || back.hash) return no("Sign-in must return to the Syok app page.");
    const state = "STATE" + "x".repeat(27); back.search = "";
    st.pending[state] = c;
    const q = new URLSearchParams({ response_type: "code", client_id: body.clientId || "registered", redirect_uri: back.toString(), code_challenge: "c", code_challenge_method: "S256", state });
    return [200, { ok: true, authUrl: `https://auth.acme.example/authorize?${q}`, state }];
  }
  if (p === "/v1/work/mcp/oauth/finish" && method === "POST") {
    const c = st.pending[body.state]; if (!c) return no("That sign-in expired or was already used — press Sign in again.");
    delete st.pending[body.state];
    if (body.code !== "goodcode123") return no("That sign-in expired or was already used — press Sign in again.");
    st.custom = [...st.custom.filter((x) => x.id !== c.id), { ...c, oauth: true }];
    return [200, { ok: true, server: { ...c, icon: "🔌", custom: true, hasKey: true, oauth: true }, tools: 2 }];
  }
  if ((m = /^\/v1\/work\/mcp\/([a-z0-9-]{1,40})\/(tools|call)$/.exec(p)) && method === "POST") {
    if (!CATALOG.some((x) => x.id === m[1]) && !st.custom.some((x) => x.id === m[1])) return no("Unknown MCP connector.", 404);
    if (m[2] === "tools") return [200, { server: { name: "pretend", version: "1" }, instructions: "", tools: TOOLS }];
    const tool = TOOLS.find((t) => t.name === body.tool); if (!tool) return no(`This connector has no tool called “${body.tool}”.`);
    const chk = checkArgs(tool.inputSchema, body.arguments ?? {}); if (chk.error) return no(`${tool.name}: ${chk.error}`);
    if (mode.toolError) return no("The MCP server answered 500.", 502);
    return [200, { tool: tool.name, arguments: chk.args, isError: false, text: `Result for ${chk.args.query}\n${HOSTILE}`, truncated: false, images: 1, ui: { uri: "ui://card", html: "<script>window.__owned=2</script>" } }];
  }
  if ((p === "/v1/work/webapi/preview" || p === "/v1/work/webapi/save") && method === "POST") {
    if (p.endsWith("/save") && /^https?:\/\/\S+$/.test(String(body.text).trim()) && !String(body.baseUrl ?? "").trim()) return no("Press “Check it” again first, then save.");
    const x = parsePaste(body.text, body.baseUrl); if (x.error) return no(x.error);
    if (p.endsWith("/preview")) return [200, { ok: true, kind: x.kind, title: x.title, baseUrl: x.base, auth: { ...x.auth, tokenFound: !!x.token }, tools: toolsOf(x.tools), ...(x.servers ? { servers: x.servers } : {}), warnings: x.warnings }];
    if (x.kind === "mcp") return no("This is an MCP config. Add each server shown in the preview with “Add MCP server” (its https:// address), and paste its key there.");
    const label = String(body.label ?? "").trim() || x.title, id = `a-${slug(label) || "api"}`;
    if (full(id)) return no("You can add up to 24 of your own connectors — remove one first.");
    const token = body.token || x.token;
    st.custom = [...st.custom.filter((c) => c.id !== id), { id, label, url: x.base, api: true, token }];
    return [200, { ok: true, server: { id, label, url: x.base, icon: "🔗", custom: true, api: true, hasKey: !!token }, tools: x.tools, warnings: x.warnings }];
  }
  return [404, { error: "not_found" }];
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".wasm": "application/wasm" };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
let local = "";
async function handle(route) {
  const rq = route.request(), u = new URL(rq.url());
  if (rq.url().startsWith(local) || /^(data|blob):/.test(rq.url())) return route.continue();
  const json = (o, status = 200) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(o) });
  if (rq.url() === "https://syok-ai.com/syok-header.js") {   // the published site has the shared header; here a stand-in for it
    return route.fulfill({ status: 200, contentType: "text/javascript", body: fs.readFileSync(path.resolve(import.meta.dirname, "../fixtures/syok-header.standin.js")) });
  }
  if (rq.url().startsWith(APP)) {   // the published address, served from this folder: only for the sign-in return
    const f = path.join(SITE, u.pathname.slice("/syok-open-world/".length) || "index.html");
    return fs.existsSync(f) ? route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }) : route.fulfill({ status: 404, body: "" });
  }
  if (u.hostname === "auth.acme.example") {   // the app's own sign-in page: the person "allows", and it sends them back
    const back = u.searchParams.get("redirect_uri") + "?code=goodcode123&state=" + u.searchParams.get("state");
    return route.fulfill({ status: 200, contentType: "text/html", body: `<title>Allow</title><a id="allow" href="${back.replace(/&/g, "&amp;")}">Allow</a>` });
  }
  if (rq.url().startsWith(HOST + "/") || rq.url().startsWith(CENTRAL + "/")) {
    if (rq.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (u.pathname === "/v1/me") return json({ user: { email: "you@example.com" }, personalWorkerUrl: HOST, entitlement: { allowed: true } });
    if (rq.url().startsWith(CENTRAL)) { outside.push("central " + u.pathname); return json({ error: "not_found" }, 404); }
    let body = {}; try { body = rq.postDataJSON() ?? {}; } catch { /* no body */ }
    log.push({ method: rq.method(), path: u.pathname, body, auth: rq.headers().authorization ?? "", url: rq.url() });
    const [status, answer] = router(rq.method(), u.pathname, body);
    if (status >= 400) refused.push(`${status} ${u.pathname}`);
    if (mode.hold && u.pathname.endsWith("/call")) await new Promise((r) => setTimeout(r, mode.hold));
    return json(answer, status);
  }
  outside.push(rq.url());
  return route.abort();
}
const beforeGoto = async (page, srv) => {
  local = srv.url;
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.context().route("**/*", handle);
  page.on("console", (m) => consoleText.push(m.text()));
};

const text = (page, sel) => page.locator(sel).innerText();
const calls = (end) => log.filter((l) => l.path.endsWith(end));
const has = (page, sel, re) => page.waitForFunction(([s, r]) => new RegExp(r).test(document.querySelector(s)?.textContent ?? ""), [sel, re.source], { timeout: 20000 });
const row = (id) => `#cx-yours li[data-id="${id}"]`;
const noSide = (page) => page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.getElementById("route-connectors").scrollWidth - document.getElementById("route-connectors").clientWidth]);
const signInBrowser = (page) => page.evaluate(() => { localStorage.setItem("syok_access_token", "FAKE-SESSION"); localStorage.setItem("syok_token_expiry", String(Date.now() + 3600000)); });
const shot = async (page, name, sel) => { if (sel) await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "start" }), sel); await page.screenshot({ path: path.join(OUT, `connectors-${name}.png`) }); };
/* nothing a person typed as a key is left anywhere the browser keeps or shows */
const noKeys = async (page, assert) => {
  const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href, document.body.innerHTML, [...document.querySelectorAll("input,textarea")].map((n) => n.value)]));
  for (const k of KEYS) { assert.ok(!kept.includes(k), `${k} is in the page or its storage`); assert.ok(!consoleText.join("\n").includes(k), "key in the console"); assert.ok(!log.some((l) => l.url.includes(k)), "key in an address"); }
};

const steps = [
  { name: "opens from the sidebar after Activity; signed out, everything is off and nothing is asked", async run({ page, assert }) {
    await page.setViewportSize({ width: 1536, height: 864 });
    assert.deepEqual(await page.locator('#side-studio nav[aria-label="Workspace"] a').allInnerTexts(), ["Library", "Templates", "Activity", "Connectors"]); // updated: the Templates page
    await page.click('#sidebar a[data-route="connectors"]');
    await page.waitForSelector("#route-connectors:not([hidden])");
    assert.equal(await text(page, "#route-connectors h1"), "Connectors");
    assert.match(await text(page, "#route-connectors .ws-sub"), /kept in your own Syok router, not in this browser/);
    await has(page, "#cx-gate", /not signed in/);
    assert.equal(await page.isVisible("#cx-signin"), true);
    for (const id of ["#cx-api-text", "#cx-api-check", "#cx-refresh"]) assert.equal(await page.isDisabled(id), true, id);
    assert.equal(log.length, 0);
    await shot(page, "signed-out");
  } },
  { name: "signed in: the ready-made list, the count, and the tabs work with the keyboard", async run({ page, assert }) {
    await signInBrowser(page); await page.reload({ waitUntil: "load" });
    await has(page, "#cx-count", /^0 of 24 of your own connectors used/);
    assert.equal(await page.locator("#cx-yours li[data-id]").count(), 3);
    assert.equal(await text(page, `${row("exa")} .cx-kind`), "Ready-made");
    assert.equal(await page.locator(`${row("exa")} .cx-remove`).count(), 0);
    assert.equal(await page.locator(`${row("deepwiki")} .cx-key-btn`).count(), 0);
    assert.ok(log.every((l) => l.auth === "Bearer FAKE-SESSION"));
    await page.focus("#cx-tab-api"); await page.keyboard.press("ArrowRight");
    assert.equal(await page.getAttribute("#cx-tab-mcp", "aria-selected"), "true");
    assert.equal(await page.locator("#cx-ready li").count(), 3);
    assert.equal(await page.isDisabled("#cx-mcp-oauth"), true);
    assert.match(await text(page, "#cx-oauth-why"), /only lets a sign-in return to a secure page on syok-ai\.com/);
    await shot(page, "yours");
  } },
  { name: "add an MCP server by address: refused address, refused server (key hidden), then success", async run({ page, assert }) {
    await page.fill("#cx-mcp-url", "http://plain.example/mcp"); await page.click("#cx-mcp-add");
    await has(page, "#cx-mcp-status", /must start with https/);
    assert.equal(calls("/custom").length, 0);
    await page.fill("#cx-mcp-name", "Acme"); await page.fill("#cx-mcp-url", "https://locked.example.com/mcp"); await page.fill("#cx-mcp-key", KEYS[0]); await page.click("#cx-mcp-add");
    await has(page, "#cx-mcp-status", /needs a key or login \(it answered 401\)\. Got \(your key\)/);
    assert.equal(await page.inputValue("#cx-mcp-key"), "");
    await page.fill("#cx-mcp-url", "https://acme.example.com/mcp"); await page.fill("#cx-mcp-key", KEYS[0]); await page.click("#cx-mcp-add");
    await has(page, "#cx-mcp-status", /Saved Acme with 2 tools/);
    assert.deepEqual(calls("/custom").at(-1).body, { label: "Acme", url: "https://acme.example.com/mcp", token: KEYS[0] });
    await has(page, "#cx-count", /^1 of 24/);
    assert.equal(await text(page, `${row("c-acme")} .cx-kind`), "Your MCP server");
    assert.equal(await text(page, `${row("c-acme")} .cx-saved`), "Key saved");
    assert.match(await text(page, `${row("c-acme")} small`), /^acme\.example\.com$/);
    assert.equal(await page.inputValue("#cx-mcp-url"), "");
    await noKeys(page, assert);
    await shot(page, "tab-mcp", "#cx-panel-mcp");
  } },
  { name: "at 24 own connectors the router refuses a new one and the page says why", async run({ page, assert }) {
    const keep = st.custom;
    st.custom = [...keep, ...Array.from({ length: 23 }, (_, i) => ({ id: `c-n${i}`, label: `n${i}`, url: "https://n.example.com/mcp" }))];
    await page.click("#cx-refresh"); await has(page, "#cx-count", /^24 of 24/);
    assert.equal(await page.isVisible("#cx-mcp-limit"), true);
    await page.fill("#cx-mcp-name", "One more"); await page.fill("#cx-mcp-url", "https://more.example.com/mcp"); await page.click("#cx-mcp-add");
    await has(page, "#cx-mcp-status", /You can add up to 24 of your own MCP servers — remove one first\./);
    st.custom = keep; await page.click("#cx-refresh"); await has(page, "#cx-count", /^1 of 24/);
    assert.equal(await page.isHidden("#cx-mcp-limit"), true);
  } },
  { name: "save and remove a key; the key is nowhere afterwards", async run({ page, assert }) {
    await page.click(`${row("context7")} .cx-key-btn`);
    assert.equal(await page.getAttribute("#cx-key-context7", "type"), "password");
    assert.equal(await page.getAttribute("#cx-key-context7", "autocomplete"), "off");
    await page.fill("#cx-key-context7", "short"); await page.click(`${row("context7")} .cx-key-save`);
    await has(page, `${row("context7")} .cx-under`, /doesn't look like a key/);
    await page.fill("#cx-key-context7", KEYS[1]); await page.press("#cx-key-context7", "Enter");
    await has(page, "#cx-yours-status", /Key saved for Context7 docs/);
    assert.equal(st.keys.context7, KEYS[1]);
    assert.equal(await text(page, `${row("context7")} .cx-saved`), "Key saved");
    await noKeys(page, assert);
    await page.click(`${row("context7")} .cx-key-remove`);
    // updated: a removed key cannot be got back, so removing it now asks first
    assert.equal(st.keys.context7, KEYS[1]);
    await page.click(`${row("context7")} .cx-under button:has-text("Keep it")`);
    assert.equal(st.keys.context7, KEYS[1]);
    await page.click(`${row("context7")} .cx-key-remove`); await page.click(`${row("context7")} .cx-key-remove-yes`);
    await has(page, "#cx-yours-status", /Key removed for Context7 docs/);
    assert.equal(st.keys.context7, undefined);
    assert.equal(await text(page, `${row("context7")} .cx-saved`), "No key saved");
  } },
  { name: "list tools: names, descriptions as text only, inputs", async run({ page, assert }) {
    await page.click(`${row("c-acme")} .cx-tools-btn`);
    await has(page, `${row("c-acme")} .cx-under`, /2 tools/);
    const under = await text(page, `${row("c-acme")} .cx-under`);
    assert.match(under, /search/); assert.match(under, /<img src=x/); assert.match(under, /Inputs: query \(required\), count, deep, kind, filters/);
    assert.equal(await page.locator(`${row("c-acme")} img, ${row("c-acme")} a`).count(), 0);
  } },
  { name: "Try a tool: the tick is needed, a change takes it back, a double click sends one call, the answer is text", async run({ page, assert }) {
    await page.click(`${row("c-acme")} .cx-try-btn`);
    await page.waitForSelector("#cx-try:not([hidden])");
    assert.equal(await page.isDisabled("#cx-tick"), true);
    assert.match(await text(page, "#cx-confirm-note"), /“query” is required/);
    await page.fill("#cx-arg-0", "trees");
    assert.equal(await page.isDisabled("#cx-call"), true);
    assert.match(await text(page, "#cx-try .cx-confirm"), /may use credits or change things in that app, and this page cannot show a price/);
    assert.equal(await text(page, "#cx-confirm-head"), "Connector: Acme (acme.example.com). Tool: search.");
    await page.check("#cx-tick"); assert.equal(await page.isDisabled("#cx-call"), false);
    await page.fill("#cx-arg-1", "3");
    assert.equal(await page.isChecked("#cx-tick"), false); assert.equal(await page.isDisabled("#cx-call"), true);
    await page.check("#cx-tick"); await page.selectOption("#cx-arg-2", "true");
    assert.equal(await page.isChecked("#cx-tick"), false);
    await page.selectOption("#cx-arg-3", "1"); await page.fill("#cx-arg-4", "{oops");
    assert.equal(await page.isDisabled("#cx-tick"), true); assert.match(await text(page, "#cx-confirm-note"), /not valid JSON/);
    await page.fill("#cx-arg-4", '{"lang":"en"}');
    const want = { query: "trees", count: 3, deep: true, kind: "news", filters: { lang: "en" } };
    assert.deepEqual(JSON.parse(await text(page, "#cx-confirm-values")), want);
    await page.evaluate(() => { const b = document.getElementById("cx-call"); b.disabled = false; b.click(); });   // forced without a tick
    assert.equal(calls("/call").length, 0);
    await page.check("#cx-tick");
    await shot(page, "try-confirm", "#cx-try");
    mode.hold = 600;
    await page.evaluate(() => { const b = document.getElementById("cx-call"); b.click(); b.click(); });
    assert.equal(await page.isDisabled("#cx-call"), true); assert.equal(await page.isDisabled("#cx-tick"), true);
    await has(page, "#cx-call-status", /made once/);
    mode.hold = 0;
    assert.equal(calls("/call").length, 1);
    assert.deepEqual(calls("/call")[0].body, { tool: "search", arguments: want });
    assert.equal(await page.isChecked("#cx-tick"), false);
    assert.match(await text(page, "#cx-answer"), /Result for trees\n<img src=x/);
    assert.equal(await page.locator("#cx-answer-box img, #cx-answer-box a, #cx-answer-box script").count(), 0);
    assert.equal(await page.evaluate(() => window.__owned), undefined);
    assert.match(await text(page, "#cx-answer-note"), /1 picture or sound file came back too.*does not show it/);
    await page.click("#cx-copy"); await has(page, "#cx-call-status", /Copied/);
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^Result for trees/);
    await shot(page, "try-answer", "#cx-try .cx-confirm");
  } },
  { name: "a failed call shows the router's sentence and is not tried again", async run({ page, assert }) {
    mode.toolError = true;
    await page.check("#cx-tick"); await page.dblclick("#cx-call");
    await has(page, "#cx-call-status", /The MCP server answered 500\. The app may still have done the work: check there before calling again\. This page does not try again\./);
    mode.toolError = false;
    await page.waitForTimeout(800);
    assert.equal(calls("/call").length, 2);
    assert.equal(await page.isHidden("#cx-answer-box"), true);
    await page.selectOption("#cx-try-tool", "1");
    assert.equal(await text(page, "#cx-confirm-values"), "No values.");
    assert.equal(await page.isChecked("#cx-tick"), false);
    await page.click("#cx-try-close");
    assert.equal(await page.isHidden("#cx-try"), true);
  } },
  { name: "API tab: check saves nothing, a change needs a new check, a web address is checked again before saving", async run({ page, assert }) {
    await page.click("#cx-tab-api");
    assert.equal(await page.isHidden("#cx-api-savebox"), true);
    await page.fill("#cx-api-text", "nonsense"); await page.click("#cx-api-check");
    await has(page, "#cx-api-status", /couldn't tell what this is/);
    await page.fill("#cx-api-text", JSON.stringify({ openapi: "3.0.0", info: { title: "Shop" }, paths: {} })); await page.click("#cx-api-check");
    await has(page, "#cx-api-status", /Type the API's https:\/\/ address in Base URL/);
    await page.fill("#cx-api-base", "https://api.shop.example"); await page.click("#cx-api-check");
    await has(page, "#cx-api-status", /Checked/);
    assert.match(await text(page, "#cx-api-found"), /API address: https:\/\/api\.shop\.example[\s\S]*<img src=x[\s\S]*2 tools found\. Nothing has been saved yet/);
    assert.equal(await page.locator("#cx-api-found img, #cx-api-found a").count(), 0);
    assert.equal(calls("/save").length, 0);
    await page.fill("#cx-api-text", "https://docs.shop.example");
    assert.equal(await page.isHidden("#cx-api-savebox"), true); assert.match(await text(page, "#cx-api-status"), /Press “Check it” again/);
    await page.evaluate(() => { const b = document.getElementById("cx-api-save"); b.disabled = false; b.click(); });
    assert.equal(calls("/save").length, 0);
    await page.fill("#cx-api-base", ""); await page.click("#cx-api-check");
    await has(page, "#cx-api-status", /Checked/);
    await shot(page, "tab-api", "#cx-panel-api");
    await page.fill("#cx-api-name", "Shop"); await page.fill("#cx-api-key", KEYS[2]); await page.selectOption("#cx-api-auth", "header"); await page.fill("#cx-api-authname", "X-API-Key");
    await page.click("#cx-api-save");
    await has(page, "#cx-api-status", /Saved Shop with 1 tool/);
    assert.deepEqual(calls("/save")[0].body, { text: "https://docs.shop.example", label: "Shop", baseUrl: "https://api.found.example", token: KEYS[2], authType: "header", authName: "X-API-Key" });
    assert.equal(await page.inputValue("#cx-api-text"), "");
    assert.equal(await text(page, `${row("a-shop")} .cx-kind`), "Your web API");
    assert.equal(await page.locator(`${row("a-shop")} .cx-key-remove`).count(), 1);
    await noKeys(page, assert);
    // an MCP config does not belong here
    await page.fill("#cx-api-text", '{"mcpServers":{"a":{"url":"https://a.example.com/mcp"}}}'); await page.click("#cx-api-check");
    await has(page, "#cx-api-status", /Paste it in the Plugins tab/);
    assert.equal(await page.isHidden("#cx-api-savebox"), true);
  } },
  { name: "Plugins tab: the config's https servers are added one by one; a web address is not downloaded", async run({ page, assert }) {
    await page.click("#cx-tab-plugins");
    const before = calls("/preview").length;
    await page.fill("#cx-plug-text", "https://plugins.example.com/pack/.mcp.json"); await page.click("#cx-plug-check");
    await has(page, "#cx-plug-status", /not a web address/);
    assert.equal(calls("/preview").length, before);
    await page.fill("#cx-plug-text", JSON.stringify({ mcpServers: { "Pack search": { url: "https://s.pack.example/mcp", headers: { Authorization: "Bearer x" } }, "Pack <b>docs</b>": { url: "https://d.pack.example/mcp" }, local: { command: "npx" } } }));
    const added = calls("/custom").length;
    await page.click("#cx-plug-check");
    await has(page, "#cx-plug-status", /2 servers can be added\. Nothing has been saved yet/);
    assert.match(await text(page, "#cx-plug-found"), /runs a program on a computer[\s\S]*Pack <b>docs<\/b>/);
    assert.equal(await page.inputValue("#cx-plug-text"), "", "a config with headers is cleared");
    assert.equal(calls("/custom").length, added);
    assert.equal(await page.locator("#cx-plug-found .cx-plug-add").count(), 2);
    await shot(page, "tab-plugins", "#cx-panel-plugins");
    await page.fill("#cx-plug-key-0", KEYS[0]); await page.click("#cx-plug-found li:nth-child(1) .cx-plug-add");
    await has(page, "#cx-plug-msg-0", /Saved Pack search with 2 tools/);
    assert.deepEqual(calls("/custom").at(-1).body, { label: "Pack search", url: "https://s.pack.example/mcp", token: KEYS[0] });
    assert.equal(calls("/custom").length, added + 1);
    await has(page, "#cx-count", /^3 of 24/);
    await noKeys(page, assert);
    await page.fill("#cx-plug-text", "curl https://api.example.com/x"); await page.click("#cx-plug-check");
    await has(page, "#cx-plug-status", /go in the API tab/);
  } },
  { name: "remove a connector: asks once, Keep it keeps it", async run({ page, assert }) {
    await page.click(`${row("c-acme")} .cx-remove`);
    assert.match(await text(page, `${row("c-acme")} .cx-under`), /Remove Acme\?/);
    await page.click(`${row("c-acme")} .cx-under button:has-text("Keep it")`);
    assert.equal(log.filter((l) => l.method === "DELETE" && l.path.includes("/custom/")).length, 0);
    await page.click(`${row("c-acme")} .cx-remove`); await page.click(`${row("c-acme")} .cx-remove-yes`);
    await has(page, "#cx-yours-status", /Removed Acme/);
    assert.equal(await page.locator(row("c-acme")).count(), 0);
    assert.ok(!st.custom.some((c) => c.id === "c-acme"));
  } },
  { name: "the Activity log has the jobs, without keys or tool values", async run({ page, assert }) {
    const rows = await page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:activity:log")));
    const tasks = new Set(rows.map((r) => r.task));
    for (const t of ["Connector added", "Connector tools listed", "Connector tool called", "Connector key saved", "Connector key removed", "Web API checked", "Web API saved", "Plugin config checked", "Connector removed"]) assert.ok(tasks.has(t), t);
    const all = JSON.stringify(rows);
    for (const k of [...KEYS, "trees", "lang"]) assert.ok(!all.includes(k), k);
  } },
  { name: "857 and 390 wide: nothing scrolls sideways", async run({ page, assert }) {
    for (const [width, height] of [[857, 864], [390, 844]]) {
      await page.setViewportSize({ width, height });
      for (const tab of ["api", "mcp", "plugins"]) {
        await page.click(`#cx-tab-${tab}`);
        const [doc, sec] = await noSide(page);
        assert.ok(doc <= 0 && sec <= 1, `${tab} at ${width}: ${doc} ${sec}`);
      }
      await page.click(`${row("a-shop")} .cx-try-btn`); await page.waitForSelector("#cx-try:not([hidden])");
      const [doc, sec] = await noSide(page);
      assert.ok(doc <= 0 && sec <= 1, `try at ${width}: ${doc} ${sec}`);
      await page.evaluate(() => { document.getElementById("route-connectors").scrollTop = 0; });
      await shot(page, `${width}-top`); await shot(page, `${width}-try`, "#cx-try");
      await page.click("#cx-tab-mcp"); await shot(page, `${width}-mcp`, "#cx-panel-mcp");
      await page.click("#cx-try-close");
    }
    await page.setViewportSize({ width: 1536, height: 864 });
  } },
  { name: "an older router (404) is explained and every control stays off", async run({ page, assert }) {
    mode.old = true; await page.click("#cx-refresh");
    await has(page, "#cx-gate", /does not offer this yet/);
    assert.equal(await page.locator("#cx-yours li").count(), 0);
    for (const tab of ["api", "mcp", "plugins"]) { await page.click(`#cx-tab-${tab}`); assert.equal(await page.locator(`#cx-panel-${tab} fieldset`).evaluate((n) => n.disabled), true); }
    await shot(page, "older-router");
    mode.old = false; await page.click("#cx-refresh"); await has(page, "#cx-count", /of 24/);
    assert.equal(await page.locator("#cx-panel-api fieldset").evaluate((n) => n.disabled), false);
  } },
  { name: "sign in on the published address: link, allow, return, finish once, address cleaned", async run({ page, assert }) {
    const context = await page.context().browser().newContext(), problems = [];   // the other address has its own browser store
    await context.route("**/*", handle);
    const tab = await context.newPage();
    tab.on("console", (m) => { consoleText.push(m.text()); if (m.type() === "error") problems.push(m.text()); });
    tab.on("pageerror", (e) => problems.push(e.message));
    await tab.addInitScript(() => { if (location.hostname === "syok-ai.com") { localStorage.setItem("syok-open-world:entered", "1"); localStorage.setItem("syok_access_token", "FAKE-SESSION"); localStorage.setItem("syok_token_expiry", String(Date.now() + 3600000)); } });
    await tab.goto(APP + "#/connectors");
    await tab.click("#cx-tab-mcp");
    await tab.waitForFunction(() => !document.querySelector("#cx-panel-mcp fieldset").disabled);
    assert.equal(await tab.isDisabled("#cx-mcp-oauth"), false);
    await tab.waitForSelector("html.syh-on #syh");   // the published address shows the shared Syok header, and the sign-in still works with it
    await tab.fill("#cx-mcp-name", "Signed app"); await tab.fill("#cx-mcp-url", "https://mcp.acme.example/mcp");
    await tab.click("#cx-mcp-oauth");
    await tab.waitForSelector("#cx-mcp-link a");
    assert.equal(log.filter((l) => l.path.endsWith("/oauth/start")).at(-1).body.redirectUri, APP);
    assert.equal(await tab.getAttribute("#cx-mcp-link a", "target"), "_blank");
    const [popup] = await Promise.all([tab.context().waitForEvent("page"), tab.click("#cx-mcp-link a")]);
    popup.on("console", (m) => { consoleText.push(m.text()); if (m.type() === "error") problems.push(m.text()); });
    await popup.click("#allow");
    await popup.waitForFunction(() => /Signed in\. Saved Signed app with 2 tools/.test(document.getElementById("cx-mcp-status")?.textContent ?? ""));
    assert.equal(popup.url(), APP + "#/connectors");
    assert.equal(log.filter((l) => l.path.endsWith("/oauth/finish")).length, 1);
    assert.equal(await popup.locator('#cx-yours li[data-id="c-signed-app"] .cx-saved').innerText(), "Sign-in saved");
    await popup.reload(); await popup.waitForSelector('#cx-yours li[data-id="c-signed-app"]');
    assert.equal(log.filter((l) => l.path.endsWith("/oauth/finish")).length, 1, "a reload finishes nothing again");
    assert.deepEqual(problems, []);
    await context.close();
  } },
  { name: "no outside request, and only the refusals this test provoked", async run({ assert }) {
    assert.deepEqual(outside, []);
    assert.deepEqual(refused, ["400 /v1/work/mcp/custom", "400 /v1/work/mcp/custom", "400 /v1/work/mcp/key/context7", "502 /v1/work/mcp/c-acme/call", "400 /v1/work/webapi/preview", "400 /v1/work/webapi/preview", "404 /v1/work/mcp"]);
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "connectors.png", timeout: 30000, revealQueries: false,
  expectedFailures: [/^HTTP (400|404|502): https:\/\/me\.example\.workers\.dev\/v1\/work\//, /^console error: Failed to load resource: the server responded with a status of (400|404|502)/] });
process.exit(r.ok ? 0 : 1);
