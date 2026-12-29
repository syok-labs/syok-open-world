// The live link's message schema. Pure: no DOM, no network. Everything that arrives from the other side (a friend, the owner, the phone,
// the room) is checked here before anything looks inside it: only known keys, only the expected shapes, and never a word that reaches a
// JavaScript object's prototype. An invite link can point at anybody's Worker, so nothing it sends is trusted.
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const NAMING = new Set(['layer', 'field', 'id', 'by', 'from', 'kind', 'rid']);   // values under these keys are used to find or name things
const MAX_DEPTH = 64;

// True when a forbidden word is a key anywhere inside v, or a naming value, or v is nested too deeply to check.
export function hasForbidden(v) {
  const todo = [[v, 0]];
  while (todo.length) {
    const [x, depth] = todo.pop();
    if (!x || typeof x !== 'object') continue;
    if (depth > MAX_DEPTH) return true;
    for (const k of Object.keys(x)) {
      if (FORBIDDEN.has(k)) return true;
      const y = x[k];
      if (NAMING.has(k) && typeof y === 'string' && FORBIDDEN.has(y)) return true;
      if (y && typeof y === 'object') todo.push([y, depth + 1]);
    }
  }
  return false;
}

const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (max) => (v) => typeof v === 'string' && v.length <= max;
const text = str(200000);
const short = str(600);
const bool = (v) => typeof v === 'boolean';
const num = (v) => Number.isFinite(v);
const count = (v) => Number.isSafeInteger(v) && v >= 0;
const peer = (v) => typeof v === 'string' && /^(o|p|g[0-9]{1,9})$/.test(v);
const list = (v) => Array.isArray(v);
const orNull = (test) => (v) => v === null || test(v);
const any = () => true;

// A record with these keys and no others. Keys in `may` can be left out; all the rest must be there.
function shape(o, spec, may = []) {
  if (!plain(o)) return false;
  for (const k of Object.keys(o)) if (!spec.has(k) || !spec.get(k)(o[k])) return false;
  for (const k of spec.keys()) if (!Object.hasOwn(o, k) && !may.includes(k)) return false;
  return true;
}
const rec = (fields, may) => { const spec = new Map(Object.entries(fields)); return (o) => shape(o, spec, may); };

const sel = orNull(rec({ layer: str(20), id: str(200) }));
const at = orNull((v) => Array.isArray(v) && v.length === 3 && v.every(num));
const person = rec({ id: peer, name: str(48), canEdit: bool });
// Text chat, and the owner's imported models and scans (src/livefiles.mjs). A page that does not know these kinds ignores them.
const hash = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const said = str(500);
const fileInfo = rec({ hash, kind: (v) => v === 'model' || v === 'scan', name: str(200), size: count });
const change = rec({ at: (v) => v === 'item' || v === 'layer' || v === 'world', layer: str(20), id: str(400), field: str(40), was: any, now: any, index: count }, ['layer', 'id', 'field', 'was', 'now', 'index']);

// One table per direction: kind -> the check for the rest of the message.
const table = (kinds) => new Map(Object.entries(kinds).map(([k, [fields, may]]) => [k, rec({ k: any, ...fields }, may)]));
export const TO_OWNER = table({
  hello: [{}], resync: [{}],
  propose: [{ rid: count, ops: any }],                    // the operations themselves are checked by the editor's own rules
  undo: [{ rid: count }], redo: [{ rid: count }],
  group: [{ on: bool }],
  sel: [{ sel, at }],
  chat: [{ text: said }],
  need: [{ hashes: (v) => list(v) && v.length <= 64 && v.every(hash) }],
});
export const TO_GUEST = table({
  welcome: [{ you: person, seq: count, world: text, h: short }],
  op: [{ seq: count, by: peer, ops: list, h: short }],
  patch: [{ seq: count, by: peer, patch: (v) => list(v) && v.every(change), h: short }],
  world: [{ seq: count, by: peer, world: text, h: short }],
  people: [{ list: (v) => list(v) && v.length <= 16 && v.every(person) }],
  sel: [{ id: peer, name: str(48), sel, at }],
  state: [{ canUndo: bool, canRedo: bool }],
  refused: [{ rid: count, error: short }],
  perm: [{ canEdit: bool }],
  toobig: [{}],
  chat: [{ id: peer, name: str(48), text: said }],
  files: [{ files: (v) => list(v) && v.length <= 64 && v.every(fileInfo), left: (v) => list(v) && v.length <= 64 && v.every(str(200)) }],
  big: [{ files: (v) => list(v) && v.length <= 64 && v.every((f) => plain(f) && /^[rob][a-f0-9]{32}$/.test(f.id) && fileInfo((({ id: _i, ...rest }) => rest)(f))) }],   // kept in the owner's own storage
  part: [{ hash, i: count, n: count, data: str(100000) }],
});
export const FROM_PHONE = table({
  pose: [{ a: num, b: num, g: num, s: num, f: num, r: num }],
  recenter: [{}],
  rec: [{ on: bool }],
});
export const TO_PHONE = table({ status: [{ text: short, recording: bool }] });

// The room's own envelopes. What a friend or the phone says travels in `m`, which the tables above check.
const envelope = (kinds) => new Map(Object.entries(kinds).map(([t, [fields, may]]) => [t, rec({ t: any, ...fields }, may)]));
export const FROM_ROOM = envelope({
  hello: [{ id: peer, role: str(10), owner: bool }],
  join: [{ id: peer, name: str(48) }],
  leave: [{ id: peer }],
  owner: [{ online: bool }],
  msg: [{ from: peer, m: any }, ['from']],
  closed: [{ reason: str(40) }],
  err: [{ code: str(40) }],
});

// -> null when the message is good; 'unknown' for a kind this version does not know (ignore it); otherwise what is wrong, in words.
function check(table, key, m) {
  if (!plain(m) || !Object.hasOwn(m, key) || typeof m[key] !== 'string') return 'not a message';
  if (hasForbidden(key === 't' && m.t === 'msg' ? { ...m, m: null } : m)) return 'it holds a forbidden word';
  const test = table.get(m[key]);
  if (!test) return 'unknown';
  return test(m) ? null : `a "${m[key]}" message of the wrong shape`;
}
export const checkToOwner = (m) => check(TO_OWNER, 'k', m);
export const checkToGuest = (m) => check(TO_GUEST, 'k', m);
export const checkFromPhone = (m) => check(FROM_PHONE, 'k', m);
export const checkToPhone = (m) => check(TO_PHONE, 'k', m);
export const checkRoom = (v) => check(FROM_ROOM, 't', v);
