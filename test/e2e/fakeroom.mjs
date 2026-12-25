// A stand-in for the live room of a person's own Worker, for the e2e: pages in one test, messages passed directly between them.
// It follows the relay rules of the router's room (who gets what); it is NOT the real Worker, Durable Object or a network.
export const WORKER = "https://fake.owner.workers.dev", ROUTER = "https://syok-ai-router.hosehmanagement.workers.dev";

export function fakeRoom() {
  const rooms = new Map(), traffic = [], calls = [];
  let n = 0, ticket = 0;
  const peersOf = (room) => [...room.sockets.values()];
  const owner = (room) => peersOf(room).find((s) => s.role === "owner");
  const deliver = (s, msg) => { const data = msg === null ? null : JSON.stringify(msg); if (msg !== null) traffic.push({ to: s.role, data }); s.queue = s.queue.then(() => s.page.evaluate(([id, d]) => window.__liveIn?.(id, d), [s.sid, data])).catch(() => {}); };
  const drop = (room, s) => { room.sockets.delete(s.key); };
  function join(page, sid, url) {
    const q = new URL(url).searchParams, room = rooms.get(q.get("code"));
    const s = { page, sid, key: `${sid}`, queue: Promise.resolve(), role: "guest", id: "", name: q.get("name") || "Friend", tab: q.get("key") || "" };
    const refuse = (reason) => { deliver(s, { t: "closed", reason }); deliver(s, null); };
    if (!room) return refuse("not_found");
    const role = room.tickets.get(q.get("ticket"));
    s.role = role === "owner" ? "owner" : room.kind === "phone" ? "phone" : "guest";
    if (s.role === "phone" && role !== "phone") return refuse("sign_in");
    if (s.role === "guest" && (room.banned.has(s.tab) || room.locked)) return refuse(room.locked ? "locked" : "removed");
    s.id = s.role === "owner" ? "o" : s.role === "phone" ? "p" : "g" + ++room.next;
    s.room = room; room.sockets.set(s.key, s);
    deliver(s, { t: "hello", id: s.id, role: s.role, owner: !!owner(room) });
    if (s.role === "owner") for (const p of peersOf(room)) { if (p !== s) { deliver(p, { t: "owner", online: true }); deliver(s, { t: "join", id: p.id, name: p.name }); } }
    else if (owner(room)) deliver(owner(room), { t: "join", id: s.id, name: s.name });
    return s;
  }
  function message(room, s, text) {
    if (text === "ping") return;
    traffic.push({ from: s.role, data: text });
    const v = JSON.parse(text);
    if (s.role !== "owner") { if (v.m !== undefined && owner(room)) deliver(owner(room), { t: "msg", from: s.id, m: v.m }); return; }
    if (v.t === "close") { for (const p of peersOf(room)) { deliver(p, { t: "closed", reason: "owner" }); drop(room, p); } return; }
    if (v.t === "open") { room.locked = false; return; }
    if (v.t === "kick") { const p = peersOf(room).find((x) => x.id === v.id); if (p) { room.banned.add(p.tab); room.locked = true; deliver(p, { t: "closed", reason: "removed" }); drop(room, p); deliver(s, { t: "leave", id: p.id }); } return; }
    for (const p of peersOf(room)) if (p !== s && (v.to === undefined || v.to === p.id)) deliver(p, { t: "msg", from: s.id, m: v.m });
  }
  function leave(sid) {
    for (const room of rooms.values()) { const s = room.sockets.get(`${sid}`); if (s) { drop(room, s); if (s.role !== "owner" && owner(room)) deliver(owner(room), { t: "leave", id: s.id }); } }
  }
  // Puts the stand-in in one page. signedIn: the page holds a session and /v1/me names the fake own Worker.
  async function wire(page, { signedIn = false } = {}) {
    const tag = ++n;
    const find = (sid) => { for (const room of rooms.values()) { const s = room.sockets.get(`${tag}:${sid}`); if (s) return { room, s }; } return null; };
    await page.exposeFunction("__liveOpen", (sid, url) => { calls.push({ page: tag, url }); join(page, sid, url); const s = [...rooms.values()].flatMap(peersOf).find((x) => x.page === page && x.sid === sid); if (s) { s.room.sockets.delete(s.key); s.key = `${tag}:${sid}`; s.room.sockets.set(s.key, s); } });
    await page.exposeFunction("__liveSend", (sid, text) => { const f = find(sid); if (f) message(f.room, f.s, text); });
    await page.exposeFunction("__liveClose", (sid) => leave(`${tag}:${sid}`));
    await page.addInitScript(({ signedIn }) => {
      const sockets = {};
      let k = 0;
      window.WebSocket = class {
        constructor(url) { this.readyState = 0; this.id = `s${++k}-${Math.random().toString(36).slice(2, 7)}`; sockets[this.id] = this; window.__liveOpen(this.id, url); }
        send(d) { window.__liveSend(this.id, d); }
        close() { this.readyState = 3; window.__liveClose(this.id); }
      };
      window.__liveIn = (id, data) => { const s = sockets[id]; if (!s) return; if (data === null) { s.readyState = 3; s.onclose?.(); return; } s.readyState = 1; s.onmessage?.({ data }); };
      if (signedIn) { try { localStorage.setItem("syok_access_token", "test-token-never-on-the-wire"); localStorage.setItem("syok_token_expiry", String(Date.now() + 36e5)); } catch (e) { /* no storage */ } }
    }, { signedIn });
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };
    const answer = (route, body) => route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
    for (const base of [ROUTER, WORKER]) await page.route(base + "/**", (route) => {
      const url = new URL(route.request().url()), body = () => JSON.parse(route.request().postData() || "{}");
      calls.push({ page: tag, url: url.origin + url.pathname, method: route.request().method() });
      if (url.pathname === "/v1/me") return answer(route, { user: { email: "someone@example.com" }, entitlement: { allowed: true }, personalWorkerUrl: WORKER });
      if (url.pathname === "/v1/owlive/rooms") {
        const code = `TESTCODE${String(rooms.size + 1).padStart(2, "0")}`, t = "t" + ++ticket;
        rooms.set(code, { kind: body().kind, sockets: new Map(), next: 0, banned: new Set(), locked: false, tickets: new Map([[t, "owner"]]) });
        return answer(route, { ok: true, code, ticket: t });
      }
      if (url.pathname === "/v1/owlive/ticket") { const t = "t" + ++ticket; rooms.get(body().code)?.tickets.set(t, body().role); return answer(route, { ok: true, ticket: t }); }
      return answer(route, {});
    });
    return tag;
  }
  return { wire, rooms, traffic, calls };
}
