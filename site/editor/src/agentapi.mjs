// Outside-agent control interface (Phase 8). Pure: no DOM, no network, no storage of its own except through a storage object handed in. OFF by default.
// What it is: when the owner switches it on in Settings > Advanced, the page offers window.SyokOpenWorldAgent and answers postMessage requests from an allow-list of origins.
// What it can do (METHODS): read a world summary, list the operations, check operations without applying them, apply them through the SAME store.apply the editor uses
// (words, buttons and this interface all pass one validator, so an internal operation such as load_map or set_sound is refused), undo, redo, and export.
// What it never does: hold or return a key, token, sign-in, saved endpoint or bridge function (it is given the editor app only); call the network; accept an origin that is not
// on the allow-list; answer a page that is not on it; reply to any address but the one it was called from. See docs/agent-api.md.
import { refusalOf, opWarnings, OP_NAMES, OP_SHAPES, AGENT_OPS } from './ops.mjs';
import { diffWorld, changeLine } from './worlddiff.mjs';

export const AGENT_STORE_KEY = 'syok_open_world_agent';
export const PROTOCOL = 1;                       // every message carries syokAgent: 1
export const METHODS = Object.freeze(['describe', 'summary', 'listOps', 'check', 'apply', 'undo', 'redo', 'export']);
export const EXPORT_FORMATS = Object.freeze(['glb', 'level', 'world']);
export const MAX_ORIGINS = 8, MAX_ORIGIN_LENGTH = 200, MAX_OPS_PER_CALL = 50, MAX_MESSAGE_CHARS = 200000, MAX_ID_CHARS = 64;
export const AGENT_CONSENT_TEXT = 'I understand the risks: any page or program on the origins listed here can change my world, undo my work and read my world while this is on, this can use up my work or my credits, and I am willing to bear the consequences.';
export const defaults = () => ({ origins: [] });   // `enabled` is never stored: it is a per-visit switch, off whenever the page opens

const EXAMPLE = 'https:' + '/' + '/agent.example.com';   // built in parts so no web address sits in the file text
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

// One origin text -> { ok: true, value } or { ok: false, error }. Only an exact origin: https, or http for this device. No wildcard, path, query, fragment or login. The text must already equal its own origin.
export function normaliseOrigin(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text || text.length > MAX_ORIGIN_LENGTH) return { ok: false, error: `An origin must be 1 to ${MAX_ORIGIN_LENGTH} characters, for example ${EXAMPLE}` };
  if (/[*\s\\]/.test(text)) return { ok: false, error: `"${text}": no wildcards, spaces or backslashes. List each origin exactly.` };
  let u; try { u = new URL(text); } catch { return { ok: false, error: `"${text}" is not a web origin. Write it like ${EXAMPLE} (add :port if it has one).` }; }
  if (u.username || u.password) return { ok: false, error: `"${text}": an origin has no user name or password.` };
  const local = LOOPBACK.has(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return { ok: false, error: `"${text}": use https. Plain http is only allowed for this device (localhost).` };
  if (u.origin !== text) return { ok: false, error: `"${text}": write the origin only (${u.origin}), with no path, slash, ? or #.` };
  return { ok: true, value: u.origin };
}

// Whole config -> { origins } or throws one plain sentence.
export function normaliseAgentConfig(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.origins)) throw new Error('The agent settings are missing the origin list.');
  if (raw.origins.length > MAX_ORIGINS) throw new Error(`At most ${MAX_ORIGINS} origins.`);
  const seen = new Set(), origins = [];
  for (const o of raw.origins) {
    const r = normaliseOrigin(o); if (!r.ok) throw new Error(r.error);
    if (seen.has(r.value)) throw new Error(`"${r.value}" is listed twice.`);
    seen.add(r.value); origins.push(r.value);
  }
  return { origins };
}
// The gate, same pattern as Settings > Advanced: it works only when acknowledged is exactly true.
export function applyAgentConfig(raw, { enable, acknowledged } = {}) {
  if (acknowledged !== true) throw new Error('Tick the box to confirm you understand the risks and will bear the consequences before pressing Apply.');
  if (typeof enable !== 'boolean') throw new Error('Choose on or off.');
  const config = normaliseAgentConfig(raw);
  if (enable && config.origins.length === 0) throw new Error('Add at least one origin before turning this on: the page that talks to it must be listed. (A script that runs inside this page can call the agent object of this page without one.)');
  return { config, enabled: enable };
}
export function describeAgentChanges(before, after) {
  const out = [];
  if (before.enabled !== after.enabled) out.push(after.enabled ? 'Turn ON outside-agent control for this visit: listed origins and scripts on this page can read, change, undo and export your world.' : 'Turn OFF outside-agent control.');
  const b = new Set(before.config.origins), a = new Set(after.config.origins);
  for (const o of a) if (!b.has(o)) out.push(`Allow messages from ${o}.`);
  for (const o of b) if (!a.has(o)) out.push(`Stop allowing ${o}.`);
  return out;
}
export function loadAgentConfig(storage) {
  try { const t = storage.getItem(AGENT_STORE_KEY); return t ? normaliseAgentConfig(JSON.parse(t)) : defaults(); } catch { return defaults(); }
}
export function saveAgentConfig(storage, config) {
  const c = normaliseAgentConfig(config);
  try { storage.setItem(AGENT_STORE_KEY, JSON.stringify(c)); return true; } catch { return false; }
}

// ---- what the interface returns ----
// A short, plain description of the world: counts and names, no item bodies. Never throws.
export function worldSummary(world) {
  const layers = {};
  for (const [name, layer] of Object.entries(world?.layers ?? {})) {
    const kinds = {};
    for (const it of layer?.items ?? []) { const k = typeof it?.kind === 'string' ? it.kind : 'unknown'; kinds[k] = (kinds[k] ?? 0) + 1; }
    layers[name] = { items: (layer?.items ?? []).length, kinds };
  }
  const shoot = world?.layers?.shoot;
  const cameras = (shoot?.items ?? []).filter((i) => i && i.kind === 'camera').map((c) => ({ id: c.id, name: c.name ?? c.id }));
  return { name: typeof world?.name === 'string' ? world.name : '', layers, cameras, cuts: (shoot?.cuts ?? []).length, duration: shoot?.duration ?? null, fps: shoot?.fps ?? null, sky: world?.sky ?? null };
}

const fail = (error, code) => ({ ok: false, code, error: String(error) });
// Operations in, plain data out: a JSON round trip drops functions and prototypes, and a too-large or non-JSON value is refused.
function cleanOps(ops) {
  if (!Array.isArray(ops) || ops.length === 0) return { error: 'ops must be a non-empty list of operations. Call listOps for the shapes.' };
  if (ops.length > MAX_OPS_PER_CALL) return { error: `At most ${MAX_OPS_PER_CALL} operations per call.` };
  let text; try { text = JSON.stringify(ops); } catch { return { error: 'ops must be plain data.' }; }
  if (typeof text !== 'string' || text.length > MAX_MESSAGE_CHARS) return { error: 'ops are too large.' };
  return { ops: JSON.parse(text) };
}

// app: the editor app of src/editor/app.mjs (only nlStore, undo, redo, canUndo, canRedo, exportGlb, exportLevel and the read-only toolBook list are used). Returns { call(method, params), describe() }.
// Every answer is { ok: true, ... } or { ok: false, code, error }. It never throws.
const NAME = 'Developer';   // the tool book's name for this door (./toolbook.mjs)
export function createAgentApi({ app } = {}) {
  const store = () => app.nlStore();
  const open = (o) => (Object.hasOwn(AGENT_OPS, o?.op) ? { internal: true } : {});
  const describe = () => ({
    protocol: PROTOCOL, methods: [...METHODS], exportFormats: [...EXPORT_FORMATS], maxOpsPerCall: MAX_OPS_PER_CALL,
    notes: 'apply goes through the same checks as the editor. Internal operations are refused, except the ones listOps names. No sign-in details and no saved addresses are ever returned.',
    tools: (app?.toolBook ?? []).map(({ name, tip, asks, effect }) => ({ name, tip, asks: [...asks], effect })),   // the tool book the page put on the app, read only; no method acts on it
  });
  // what really changed, from the world before and after (./worlddiff.mjs)
  const changed = (before) => { const d = diffWorld(before, store().getWorld()); return { changed: !d.same, line: changeLine(d) }; };
  const stepped = (step, done, none) => {
    const before = store().getWorld();
    if (!step()) return fail(none, 'nothing_to_do');
    const what = changed(before);
    return { ok: true, message: what.changed ? `${done} ${NAME}: ${what.line}` : `${NAME}: ${what.line}`, ...what, canUndo: app.canUndo(), canRedo: app.canRedo() };
  };
  const methods = {
    describe: () => ({ ok: true, ...describe() }),
    summary: () => ({ ok: true, summary: worldSummary(store().getWorld()), canUndo: app.canUndo(), canRedo: app.canRedo() }),
    listOps: () => ({ ok: true, ops: [...OP_NAMES.map((name) => ({ name, shape: OP_SHAPES[name] ?? null })), ...Object.entries(AGENT_OPS).map(([name, shape]) => ({ name, shape }))] }),
    check: (p) => {
      const c = cleanOps(p?.ops); if (c.error) return fail(c.error, 'bad_request');
      const problems = []; c.ops.forEach((o, i) => { const e = refusalOf(o, open(o)); if (e) problems.push({ index: i, error: e.message, type: e.type }); });
      const warnings = opWarnings(c.ops);
      return problems.length ? { ok: false, code: 'refused', type: problems[0].type, error: `operation ${problems[0].index}: ${problems[0].error}`, problems, warnings } : { ok: true, message: `${c.ops.length} operation${c.ops.length === 1 ? '' : 's'} pass the checks. Nothing was applied.`, warnings };
    },
    apply: (p) => {
      const c = cleanOps(p?.ops); if (c.error) return fail(c.error, 'bad_request');
      const before = store().getWorld();
      // the whole batch is applied with internal operations allowed only when every internal one in it is on the agents' list
      const own = c.ops.some((o) => open(o).internal);
      for (const [i, o] of c.ops.entries()) { const e = own ? refusalOf(o, open(o)) : null; if (e) return { ...fail(`operation ${i}: ${e.message}`, 'refused'), type: e.type }; }
      try { store().apply(c.ops, own ? { internal: true } : undefined); } catch (e) { return { ...fail(e.message, 'refused'), type: e.type ?? 'bad_value' }; }   // the store checks every operation and refuses the whole batch on one bad one: nothing changes
      const what = changed(before), warnings = opWarnings(c.ops);
      return { ok: true, message: what.changed ? `Applied ${c.ops.length} operation${c.ops.length === 1 ? '' : 's'} as one undo step. ${NAME}: ${what.line}` : `${NAME}: ${what.line}`, ...what, warnings, canUndo: app.canUndo(), canRedo: app.canRedo() };
    },
    undo: () => stepped(() => app.undo(), 'Undone.', 'Nothing to undo.'),
    redo: () => stepped(() => app.redo(), 'Redone.', 'Nothing to redo.'),
    export: (p) => {
      const format = p?.format;
      if (!EXPORT_FORMATS.includes(format)) return fail(`format must be one of: ${EXPORT_FORMATS.join(', ')}.`, 'bad_request');
      if (format === 'world') return { ok: true, format, filename: 'world.json', text: JSON.stringify(store().getWorld()) };
      if (format === 'level') { const r = app.exportLevel(); return r.ok ? { ok: true, format, filename: r.filename, text: r.text, message: r.message } : fail(r.message, 'export_failed'); }
      const r = app.exportGlb({ modelBoxes: true });   // imported models go in as boxes; heads the page has not loaded are exported as plain boxes; this interface never triggers the 32 MB download
      return r.ok ? { ok: true, format, filename: r.filename, bytes: r.bytes, message: r.message } : fail(r.message, 'export_failed');
    },
  };
  const call = (method, params) => {
    if (typeof method !== 'string' || !METHODS.includes(method)) return fail(`unknown method (allowed: ${METHODS.join(', ')})`, 'unknown_method');
    try { return methods[method](params && typeof params === 'object' ? params : {}); } catch (e) { return fail(e && e.message ? e.message : 'failed', 'failed'); }
  };
  return { call, describe };
}

// ---- postMessage ----
// One incoming message event ({ origin, data }) -> null when it is to be ignored without a word, or { origin, message } where message is the reply to post to exactly that origin.
// Ignored (no reply, nothing run): the interface is off, the origin is not on the allow-list (exact match; the text "null" never matches), the data is not a syokAgent request object (a reply, or no method, is never answered).
// A request from a listed origin that is malformed gets an error reply, never an action.
export function handleMessage({ origin, data } = {}, { enabled, origins, api } = {}) {
  if (enabled !== true || !Array.isArray(origins) || typeof origin !== 'string' || !origins.includes(origin)) return null;
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.syokAgent !== PROTOCOL) return null;
  if (typeof data.method !== 'string' || Object.hasOwn(data, 'ok')) return null;   // a reply (it has ok, no method) is never answered, so two pages can never talk to each other in a loop
  const id = typeof data.id === 'string' || (typeof data.id === 'number' && Number.isFinite(data.id)) ? data.id : null;
  const reply = (body) => ({ origin, message: { syokAgent: PROTOCOL, id, ...body } });
  if (id === null || String(id).length > MAX_ID_CHARS) return reply({ ok: false, code: 'bad_request', error: `id must be a short string or number (up to ${MAX_ID_CHARS} characters).` });
  if (data.params !== undefined) {
    let size; try { size = JSON.stringify(data.params).length; } catch { size = Infinity; }
    if (!(size <= MAX_MESSAGE_CHARS)) return reply({ ok: false, code: 'bad_request', error: 'params must be plain data and under 200000 characters.' });
  }
  return reply(api.call(data.method, data.params));
}
