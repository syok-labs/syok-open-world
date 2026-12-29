// Building with friends, the rules. Pure: no DOM, no network. The owner's page is the single source of truth: a guest only PROPOSES a change,
// the owner's page checks it (the same checks as outside-agent control, so owner-only operations are refused), applies it, numbers it and
// sends it on. Undo is per person: it takes back only what that person changed, and never something another person has since changed or built on.
// The caller supplies send(); messages are plain objects. See site/editor/live-panel.js for the room and the screen.
import { applyOperations, checkOperation } from './ops.mjs';
import { validateWorld, LAYERS } from './world.mjs';
import { checkToOwner, checkToGuest, hasForbidden } from './livemsg.mjs';
import { worldToFragment, fragmentToWorld, NOTICE_KEY } from './share.mjs';

export const HISTORY = 50;                 // undo steps kept per person
export const MAX_GUEST_OPS = 50;           // operations in one proposal (as outside-agent control)
export const MAX_SEND_CHARS = 120000;      // a bigger change goes as a whole-world copy instead (the room's own cap is 140,000)
export const OWNER = 'o';
export const OWNER_ONLY = 'Only the owner can change that.';
export const VIEW_ONLY = 'You can only look. Ask the owner to let you build.';
export const REPACK_MS = 2000;             // the owner packs the whole world for one guest at most this often
export const MAX_BAD = 3;                  // failed updates in a row before a guest gives up and leaves
export const CHAT_MAX = 500;               // characters in one chat line
export const CHAT_BURST = 8, CHAT_WINDOW_MS = 10000;  // lines one friend may send in that time
const line = (t) => String(t ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, CHAT_MAX);

// The plain words for a refused operation: an operation that only the owner's own buttons may use says so.
function guestError(o) {
  const e = checkOperation(o);
  if (e && e.startsWith('unknown operation') && !String(checkOperation(o, { internal: true }) ?? '').startsWith('unknown operation')) return OWNER_ONLY;
  return e;
}
const same = (a, b) => stable(a) === stable(b);
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map((x) => stable(x ?? null)).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v) ?? 'null';
}
const bare = (world) => { const { [NOTICE_KEY]: _n, ...w } = world; return w; };
// A short mark of a world, so a guest can tell that its copy still matches the owner's.
export function fingerprint(world) {
  const t = stable(bare(world));
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36) + '.' + t.length.toString(36);
}

// ---- changes, item by item ----
// What differs between two worlds, as a list: { at:'item', layer, id, was, now, index } | { at:'layer', layer, field, was, now } | { at:'world', field, was, now }.
export function diffWorld(before, after) {
  const out = [];
  for (const layer of Object.keys(after.layers)) {
    const a = before.layers[layer], b = after.layers[layer];
    const old = new Map(a.items.map((x) => [x.id, x])), next = new Map(b.items.map((x) => [x.id, x]));
    a.items.forEach((x, index) => { if (!next.has(x.id)) out.push({ at: 'item', layer, id: x.id, was: x, now: undefined, index }); });
    b.items.forEach((x, index) => { const o = old.get(x.id); if (!o || !same(o, x)) out.push({ at: 'item', layer, id: x.id, was: o, now: x, index }); });
    for (const field of new Set([...Object.keys(a), ...Object.keys(b)])) if (field !== 'items' && !same(a[field], b[field])) out.push({ at: 'layer', layer, field, was: a[field], now: b[field] });
  }
  for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) if (field !== 'layers' && field !== NOTICE_KEY && !same(before[field], after[field])) out.push({ at: 'world', field, was: before[field], now: after[field] });
  return out;
}
const keyOf = (c) => `${c.at}|${c.layer ?? ''}|${c.id ?? c.field}`;
export const invert = (changes) => changes.map((c) => ({ ...c, was: c.now, now: c.was }));
// Two lists of changes made one after the other, as one.
export function mergeChanges(first, second) {
  const map = new Map(first.map((c) => [keyOf(c), c]));
  for (const c of second) { const had = map.get(keyOf(c)); map.set(keyOf(c), had ? { ...c, was: had.was } : c); }
  return [...map.values()].filter((c) => !same(c.was, c.now));
}
const current = (w, c) => (c.at === 'world' ? w[c.field] : c.at === 'layer' ? w.layers[c.layer][c.field] : w.layers[c.layer].items.find((x) => x.id === c.id));
function put(w, c) {
  if (c.at !== 'item') { const o = c.at === 'world' ? w : w.layers[c.layer]; if (c.now === undefined) delete o[c.field]; else o[c.field] = structuredClone(c.now); return; }
  const items = w.layers[c.layer].items, i = items.findIndex((x) => x.id === c.id);
  if (c.now === undefined) { if (i >= 0) items.splice(i, 1); }
  else if (i >= 0) items[i] = structuredClone(c.now);
  else items.splice(Math.min(c.index ?? items.length, items.length), 0, structuredClone(c.now));
}
const LOOSE = new Set(['id', 'kind', 'name', 'label']);   // words in these fields are not links to another item
function refersTo(v, id, key) {
  if (typeof v === 'string') return !LOOSE.has(key) && v === id;
  if (Array.isArray(v)) return v.some((x) => refersTo(x, id, key));
  if (v && typeof v === 'object') return Object.entries(v).some(([k, x]) => refersTo(x, id, k));
  return false;
}
function stillNeeded(w, id) {
  return Object.values(w.layers).some((layer) => layer.items.some((x) => x.id.includes(`~${id}~`) || refersTo(x, id, ''))
    || Object.entries(layer).some(([k, v]) => k !== 'items' && refersTo(v, id, k)));
}
// A change may only name one of the world's own layers, and never a word that reaches an object's prototype.
const safeChange = (c) => !!c && !hasForbidden(c) && (c.at === 'world' ? typeof c.field === 'string' && c.field !== 'layers'
  : LAYERS.includes(c.layer) && (c.at === 'item' ? typeof c.id === 'string' : c.at === 'layer' && typeof c.field === 'string' && c.field !== 'items'));
// The fields a friend's copy accepts from the owner. Anything else makes it ask for the whole world instead.
const WORLD_FIELDS = new Set(['format', 'version', 'name', 'sky', 'bible']);
const LAYER_FIELDS = new Set(['label', 'duration', 'fps', 'cuts', 'credit']);
const knownChange = (c) => safeChange(c) && (c.at === 'item' ? [c.was, c.now].every((x) => x === undefined || x?.id === c.id) : (c.at === 'world' ? WORLD_FIELDS : LAYER_FIELDS).has(c.field));
export function applyChanges(world, changes) {
  if (!changes.every(safeChange)) throw new Error('bad change');
  const w = structuredClone(world);
  for (const c of changes) put(w, c);
  return w;
}
// Takes back (or repeats) one person's step on today's world. Parts that somebody else has changed since are left alone.
// -> { ok, world, changes } or { ok: false, error }
export function takeBack(world, changes) {
  const mine = changes.filter((c) => same(current(world, c), c.was));
  if (!mine.length) return { ok: false, error: 'Somebody else has changed that since, so there is nothing of yours to take back there.' };
  const next = applyChanges(world, mine);
  for (const c of mine) if (c.at === 'item' && c.now === undefined && !next.layers[c.layer].items.some((x) => x.id === c.id) && stillNeeded(next, c.id)) return { ok: false, error: `Something else now uses "${c.id}", so it was left in place.` };
  if (validateWorld(next).length) return { ok: false, error: 'That cannot be taken back now without breaking the world.' };
  return { ok: true, world: next, changes: mine };
}

// The store the editor uses: every call goes to the live link when there is one, otherwise straight to the plain store.
export function hookStore(base, getLink) {
  const via = (name, linkName = name) => (...args) => { const l = getLink(); return l ? l[linkName](...args) : base[name](...args); };
  return { base, getWorld: base.getWorld, subscribe: base.subscribe, historySize: base.historySize, history: base.history,
    apply: via('apply'), replace: via('replace'), undo: via('undo'), redo: via('redo'), canUndo: via('canUndo'), canRedo: via('canRedo'),
    beginGroup: () => { const l = getLink(); if (l) l.group(true); else base.beginGroup(); },
    endGroup: () => { const l = getLink(); if (l) l.group(false); else base.endGroup(); } };
}

const cleanSel = (s) => (s && LAYERS.includes(s.layer) && typeof s.id === 'string' && s.id.length <= 200 ? { layer: s.layer, id: s.id } : null);
const cleanAt = (p) => (Array.isArray(p) && p.length === 3 && p.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e5) ? p.map((v) => Math.round(v * 100) / 100) : null);

// ---- the owner's side ----
// base(): the plain store of the world now open. send(message, to): to one guest id, or to every guest when `to` is left out.
// changed(): something the screen shows has changed.
// onChat(line), onReady(id): a friend has the world and can be sent its files, onNeed(id, hashes): which of them that friend lacks.
export function createOwnerLink({ base, send, changed = () => {}, note = () => {}, now = () => Date.now(), later = (fn, ms) => setTimeout(fn, ms), onChat = () => {}, onReady = () => {}, onNeed = () => {} }) {
  const people = new Map();   // id -> { id, name, canEdit, sel, at, ready }
  const hist = new Map();     // id -> { undo: [], redo: [], group: false, pushed: false }
  let seq = 0, closed = false;
  const of = (id) => { if (!hist.has(id)) hist.set(id, { undo: [], redo: [], group: false, pushed: false }); return hist.get(id); };
  const joined = () => [...people.values()].filter((p) => p.ready);
  const out = (msg, to) => { if (!closed && (to || joined().length)) send(msg, to); };
  const stateTo = (id) => { if (id !== OWNER) out({ k: 'state', canUndo: of(id).undo.length > 0, canRedo: of(id).redo.length > 0 }, id); };
  const snapshot = (world) => { try { return worldToFragment(world); } catch (e) { note(e.code === 'too_big' ? 'This world is now too big to send to your friends.' : e.message); return null; } };
  function sendWorld(by, to) {
    const world = base().getWorld(), text = snapshot(world);
    out(text ? { k: 'world', seq, by, world: text, h: fingerprint(world) } : { k: 'toobig' }, to);
  }
  function publish(kind, by, body) {
    seq++;
    if (!joined().length) return;
    const msg = { k: kind, seq, by, ...body, h: fingerprint(base().getWorld()) };
    if (JSON.stringify(msg).length > MAX_SEND_CHARS) sendWorld(by); else out(msg);
  }
  function remember(id, changes) {
    const h = of(id);
    if (!changes.length) return;
    if (h.group && h.pushed) { const top = h.undo.pop() ?? []; h.undo.push(mergeChanges(top, changes)); }
    else { h.undo.push(changes); if (h.undo.length > HISTORY) h.undo.shift(); }
    if (h.group) h.pushed = true;
    h.redo = [];
  }
  function applyAs(id, ops, opts) {
    const store = base(), before = store.getWorld();
    store.apply(ops, opts);                     // throws on a bad operation and changes nothing
    remember(id, diffWorld(before, store.getWorld()));
    publish('op', id, { ops });
    stateTo(id);
    return store.getWorld();
  }
  function step(id, from, to) {
    const h = of(id), changes = h[from].pop();
    if (!changes) return { ok: false, error: 'Nothing to take back.' };
    h.group = false;
    const r = takeBack(base().getWorld(), from === 'undo' ? invert(changes) : changes);
    if (!r.ok) { stateTo(id); changed(); return r; }
    h[to].push(from === 'undo' ? invert(r.changes) : r.changes);
    base().replace(r.world);
    publish('patch', id, { patch: r.changes });
    stateTo(id);
    return r;
  }
  const list = () => [{ id: OWNER, name: 'Owner', canEdit: true }, ...joined().map(({ id, name, canEdit }) => ({ id, name, canEdit }))];
  const tellPeople = () => { out({ k: 'people', list: list() }); changed(); };

  // The whole world for one guest (on arrival, or when their copy is out of step). Packing it is the costly part, so a guest who keeps
  // asking gets one answer per REPACK_MS: the extra asks wait and are answered together.
  function welcome(p) {
    p.packed = now(); p.waiting = false;
    const world = base().getWorld(), text = snapshot(world);
    p.ready = true;
    if (!text) { out({ k: 'toobig' }, p.id); return; }
    out({ k: 'welcome', you: { id: p.id, name: p.name, canEdit: p.canEdit }, seq, world: text, h: fingerprint(world) }, p.id);
    stateTo(p.id); tellPeople(); onReady(p.id);
  }
  function chat(id, name, words) {
    const msg = { k: 'chat', id, name, text: words };
    out(msg); onChat(msg);
  }
  function askWorld(p) {
    if (p.waiting) return;
    const wait = p.packed === null ? 0 : p.packed + REPACK_MS - now();
    if (wait <= 0) { welcome(p); return; }
    p.waiting = true;
    later(() => { if (!closed && people.get(p.id) === p) welcome(p); }, wait);
  }

  return {
    role: 'owner',
    say(words) { const t = line(words); if (t) chat(OWNER, 'Owner', t); return !!t; },
    apply: (ops, opts) => applyAs(OWNER, ops, opts),
    replace(world) {
      const before = base().getWorld();
      base().replace(world);
      const changes = diffWorld(before, base().getWorld());
      remember(OWNER, changes);
      publish('patch', OWNER, { patch: changes });
      return base().getWorld();
    },
    undo() { const r = step(OWNER, 'undo', 'redo'); if (!r.ok) note(r.error); return r.ok; },
    redo() { const r = step(OWNER, 'redo', 'undo'); if (!r.ok) note(r.error); return r.ok; },
    canUndo: () => of(OWNER).undo.length > 0,
    canRedo: () => of(OWNER).redo.length > 0,
    group(on) { const h = of(OWNER); h.group = on; h.pushed = false; },
    replaced() { hist.clear(); seq++; if (joined().length) sendWorld(OWNER); },     // a new world was opened
    // ---- the room ----
    join(id, name) { people.set(id, { id, name: String(name ?? '').slice(0, 24) || 'Friend', canEdit: true, sel: null, at: null, ready: false, packed: null, waiting: false }); changed(); },
    leave(id) { people.delete(id); hist.delete(id); tellPeople(); },
    receive(id, m) {
      const p = people.get(id);
      if (!p) return;
      const refuse = (error) => out({ k: 'refused', rid: Number.isSafeInteger(m?.rid) && m.rid > 0 ? m.rid : 0, error: String(error).slice(0, 300) }, id);
      const bad = checkToOwner(m);
      if (bad) {
        if (bad !== 'unknown' && p.ready && m && m.k === 'propose') refuse(Array.isArray(m.ops) || hasForbidden(m) ? 'That change was not understood, so it was not made.' : `A change holds 1 to ${MAX_GUEST_OPS} operations.`);
        return;
      }
      if (m.k === 'hello' || m.k === 'resync') { askWorld(p); return; }
      if (!p.ready) return;
      if (m.k === 'need') { onNeed(id, m.hashes); return; }
      // Talking is not changing the world, so a friend who can only look may still talk. Relayed by the owner: friends never reach each other.
      if (m.k === 'chat') {
        const t = line(m.text), from = now() - CHAT_WINDOW_MS;
        p.said = (p.said ?? []).filter((x) => x > from);
        if (!t) return;
        if (p.said.length >= CHAT_BURST) { refuse('Slow down a moment before sending more messages.'); return; }
        p.said.push(now()); chat(id, p.name, t); return;
      }
      if (m.k === 'sel') { p.sel = cleanSel(m.sel); p.at = cleanAt(m.at); for (const q of joined()) if (q.id !== id) out({ k: 'sel', id, name: p.name, sel: p.sel, at: p.at }, q.id); changed(); return; }
      if (m.k === 'group') { const h = of(id); h.group = m.on === true; h.pushed = false; return; }
      if (!p.canEdit) { refuse(VIEW_ONLY); return; }
      if (m.k !== 'propose') { const r = m.k === 'undo' ? step(id, 'undo', 'redo') : step(id, 'redo', 'undo'); if (!r.ok) refuse(r.error); else changed(); return; }
      if (!Array.isArray(m.ops) || !m.ops.length || m.ops.length > MAX_GUEST_OPS) { refuse(`A change holds 1 to ${MAX_GUEST_OPS} operations.`); return; }
      try {
        const ops = JSON.parse(JSON.stringify(m.ops));
        for (const o of ops) { const e = guestError(o); if (e) throw new Error(e); }
        applyAs(id, ops);
      } catch (e) { refuse(e.message.replace(/^operation \d+: /, '')); }
    },
    setEdit(id, canEdit) { const p = people.get(id); if (!p) return; p.canEdit = canEdit === true; out({ k: 'perm', canEdit: p.canEdit }, id); tellPeople(); },
    select(sel, at) { out({ k: 'sel', id: OWNER, name: 'Owner', sel: cleanSel(sel), at: cleanAt(at) }); },
    people: () => joined().map(({ packed, waiting, said, ...p }) => ({ ...p })),
    end() { closed = true; people.clear(); changed(); },
  };
}

// ---- a guest's side ----
// base(): the plain store holding the guest's copy. send(message): to the owner. A guest never changes the copy itself: it asks, and applies what comes back.
// bail(why): the owner's side sent something this page will not accept, so the guest should leave.
export function createGuestLink({ base, send, changed = () => {}, note = () => {}, leave = () => {}, bail = note, onChat = () => {}, onFiles = () => {} }) {
  let seq = 0, rid = 0, canEdit = true, canUndo = false, canRedo = false, waiting = false, failed = 0, dead = false;
  const giveUp = (why) => { dead = true; bail(`The owner's page sent something this page will not accept (${why}), so you left.`); };
  const others = new Map();
  let list = [], me = null;
  const resync = () => { if (waiting) return; waiting = true; send({ k: 'resync' }); };
  const take = (text) => {
    const w = bare(fragmentToWorld(text, { remix: false }));   // throws on a world that is not valid
    if (hasForbidden(w)) { giveUp('a world holding a forbidden word'); return false; }
    base().replace(w);
    return true;
  };
  const may = () => { if (!canEdit) throw new Error(VIEW_ONLY); };
  return {
    role: 'guest',
    apply(ops, opts = {}) {
      may();
      if (opts.internal) throw new Error(OWNER_ONLY);
      for (const o of ops) { const e = guestError(o); if (e) throw new Error(e); }
      applyOperations(base().getWorld(), ops);          // the same checks here first, so a mistake is said at once
      send({ k: 'propose', rid: ++rid, ops });
      return base().getWorld();
    },
    replace() { throw new Error(OWNER_ONLY); },
    undo() { if (!canEdit || !canUndo) return false; send({ k: 'undo', rid: ++rid }); return true; },
    redo() { if (!canEdit || !canRedo) return false; send({ k: 'redo', rid: ++rid }); return true; },
    canUndo: () => canEdit && canUndo,
    canRedo: () => canEdit && canRedo,
    group(on) { send({ k: 'group', on }); },
    replaced() { leave(); },                              // the guest opened something else
    hello() { send({ k: 'hello' }); },
    say(words) { const t = line(words); if (t) send({ k: 'chat', text: t }); return !!t; },
    need(hashes) { send({ k: 'need', hashes }); },
    // -> true when the message was taken in.
    receive(m) {
      if (dead) return false;
      const bad = checkToGuest(m);
      if (bad === 'unknown') return false;
      if (bad) { giveUp(bad); return false; }
      if (m.k === 'chat') { onChat({ ...m, name: m.name.slice(0, 24), text: line(m.text) }); return true; }
      if (m.k === 'files' || m.k === 'part' || m.k === 'big') { onFiles(m); return true; }
      try {
        if (m.k === 'welcome') { waiting = false; if (!take(m.world)) return false; seq = m.seq; canEdit = m.you.canEdit; me = m.you; failed = 0; }
        else if (m.k === 'world') { waiting = false; if (!take(m.world)) return false; seq = m.seq; failed = 0; }
        else if (m.k === 'op' || m.k === 'patch') {
          if (waiting) return false;
          if (m.seq !== seq + 1) { resync(); return false; }
          if (m.k === 'patch' && !m.patch.every(knownChange)) throw new Error('a change to something this page does not know');
          const next = m.k === 'op' ? applyOperations(base().getWorld(), m.ops, { internal: true }) : applyChanges(base().getWorld(), m.patch);
          if (validateWorld(next).length) throw new Error('the result is not a valid world');
          seq = m.seq; failed = 0;
          base().replace(next);
          if (fingerprint(next) !== m.h) resync();
        } else if (m.k === 'state') { canUndo = m.canUndo; canRedo = m.canRedo; }
        else if (m.k === 'perm') { canEdit = m.canEdit; note(canEdit ? 'You can build now.' : VIEW_ONLY); }
        else if (m.k === 'people') { list = m.list; for (const id of others.keys()) if (!list.some((p) => p.id === id)) others.delete(id); }
        else if (m.k === 'sel') others.set(m.id, { id: m.id, name: m.name.slice(0, 24), sel: cleanSel(m.sel), at: cleanAt(m.at) });
        else if (m.k === 'refused') note(m.error);
        else if (m.k === 'toobig') note('This world is too big to send, so your copy may be behind. Ask the owner to make it smaller.');
      } catch (e) {
        if (++failed > MAX_BAD) giveUp(e.message.slice(0, 120));
        else { waiting = false; resync(); }
        return false;
      }
      changed();
      return true;
    },
    select(sel, at) { send({ k: 'sel', sel: cleanSel(sel), at: cleanAt(at) }); },
    people: () => others,
    list: () => list,
    me: () => me,
    canEdit: () => canEdit,
  };
}
