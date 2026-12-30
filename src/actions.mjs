// Scene Builder package P1 (people rows): what each cast person does, and when, and the words about them that go to a video engine.
// Pure: no DOM, no three.js, no network.
// World file: events layer items { id, kind:'action_row', cast, start, end, text } (label and position like any item).
// A cast member may also carry `role` (checked in cast.mjs). A world without either loads unchanged.
// Spoken lines are NOT stored here: they are the Sound panel's `sound_dialogue` items (soundplan.mjs), edited through set_sound.
import { rigPose } from './camrig.mjs';
import { isAnimalKind } from './kinds-animals.mjs';
import { buildCastPlan, poseAt } from './editor/shoot-panel.mjs';
import { BY_ID, findMovement } from './movements.mjs';
import { seatItem, seatOf, seatWords } from './seats.mjs';
import { bodyInFrame, SUBJECT_HEIGHT } from './shotcheck.mjs';
import { estimateSpeechSeconds, MAX_DURATION } from './soundplan.mjs';

export const ACTION_ROW = 'action_row';
export const MAX_ACTION_TEXT = 200;
export const MAX_ACTIONS = 300;
export const CAST_PROMPT_LIMIT = 800; // the send routes' limit (filmsend.mjs MAX_PROMPT)
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r2 = (v) => Math.round(v * 100) / 100;

export const isActionRow = (item) => !!item && item.kind === ACTION_ROW;

// Returns null when valid, otherwise a plain error message.
export function validateActionRow(it) {
  if (typeof it.cast !== 'string' || !it.cast) return 'action row needs cast (a cast id)';
  if (!isNum(it.start) || !isNum(it.end) || it.start < 0 || it.end > MAX_DURATION || !(it.end > it.start)) return `action row needs start and end seconds from 0 to ${MAX_DURATION}, end after start`;
  if (typeof it.text !== 'string' || !it.text.trim() || it.text.length > MAX_ACTION_TEXT) return `action row needs text of at most ${MAX_ACTION_TEXT} characters`;
  return null;
}

// Every action row of the world, in time order.
export function actionRows(world) {
  return world.layers.events.items.filter(isActionRow).sort((a, b) => a.start - b.start);
}

export function checkActionItems(layer) {
  const out = [];
  if (!layer || !Array.isArray(layer.items)) return out;
  for (const it of layer.items) { const e = isActionRow(it) ? validateActionRow(it) : null; if (e) out.push(`events item "${it.id}": ${e}`); }
  return out;
}

// ---------- the set_actions operation ----------
// { op:'set_actions', items:[{id, cast, start, end, text}] } replaces ALL action rows with the list. One op = one Undo step.
const FIELDS = ['id', 'kind', 'cast', 'start', 'end', 'text'];
export function checkSetActions(o) {
  const extra = Object.keys(o ?? {}).find((k) => k !== 'op' && k !== 'items');
  if (extra) return `unknown field "${extra}" (allowed: items)`;
  if (!Array.isArray(o?.items)) return 'set_actions needs items (a list of action rows)';
  if (o.items.length > MAX_ACTIONS) return `set_actions takes at most ${MAX_ACTIONS} actions`;
  const seen = new Set();
  for (const it of o.items) {
    if (!it || typeof it !== 'object' || typeof it.id !== 'string' || !it.id) return 'every action needs an id';
    if (seen.has(it.id)) return `two actions share the id "${it.id}"`;
    seen.add(it.id);
    const u = Object.keys(it).find((k) => !FIELDS.includes(k)); if (u) return `action "${it.id}": unknown field "${u}"`;
    if (it.kind !== undefined && it.kind !== ACTION_ROW) return `action "${it.id}": kind must be ${ACTION_ROW}`;
    const e = validateActionRow(it); if (e) return `action "${it.id}": ${e}`;
  }
  return true;
}
// Changes the world copy `world` in place. Only reached when checkSetActions returns true.
export function applySetActions(world, o, i) {
  const ev = world.layers.events, keep = ev.items.filter((x) => !isActionRow(x));
  const cast = new Set(world.layers.cast.items.map((m) => m.id));
  for (const it of o.items) {
    if (keep.some((x) => x.id === it.id)) throw new Error(`operation ${i}: id "${it.id}" exists`);
    if (!cast.has(it.cast)) throw new Error(`operation ${i}: no cast member "${it.cast}"`);
  }
  ev.items = [...keep, ...o.items.map((it) => ({ id: it.id, kind: ACTION_ROW, label: 'hand_made', position: [0, 0, 0], cast: it.cast, start: r2(it.start), end: r2(it.end), text: it.text.trim() }))];
}

// ---------- building the operations the panel applies ----------
const bare = (world) => {
  const cast = new Set(world.layers.cast.items.map((m) => m.id));
  return actionRows(world).filter((a) => cast.has(a.cast)).map(({ id, cast: who, start, end, text }) => ({ id, cast: who, start, end, text }));
};
const freeId = (items, stem) => { const used = new Set(items.map((i) => i.id)); let n = 1; while (used.has(`${stem}-${n}`)) n++; return `${stem}-${n}`; };
export function addActionOp(world, cast, { start, end, text }) {
  return { op: 'set_actions', items: [...bare(world), { id: freeId(world.layers.events.items, 'act'), cast, start, end, text }] };
}
export function changeActionOp(world, id, patch) {
  return { op: 'set_actions', items: bare(world).map((a) => (a.id === id ? { ...a, ...patch } : a)) };
}
export function removeActionOp(world, id) {
  return { op: 'set_actions', items: bare(world).filter((a) => a.id !== id) };
}
// The action moved to a new start, keeping its length, never before 0 or past `max` seconds.
export function movedTimes(a, start, max = MAX_DURATION) {
  const len = a.end - a.start, s = r2(Math.min(Math.max(0, start), Math.max(0, max - len)));
  return { start: s, end: r2(s + len) };
}

// ---------- what a person does with their body (acts.mjs) ----------
// The act_person operation that adds one movement at `at` seconds (replacing what started at that very time). `what` is an id or plain words.
export function actPersonOp(world, id, what, at, speed) {
  const found = String(what).startsWith('my:') ? String(what) : findMovement(what)?.id;
  if (!found) throw new Error(`there is no movement "${String(what).slice(0, 40)}"`);
  const when = r2(at), had = world.layers.cast.items.find((m) => m.id === id)?.acts ?? [];
  return { op: 'act_person', id, acts: [...had.filter((a) => a.at !== when), { do: found, at: when, ...(speed === undefined ? {} : { speed }) }].sort((a, b) => a.at - b.at) };
}
const moveName = (world, id) => (id.startsWith('my:') ? world.moves?.[id.slice(3)]?.name : BY_ID.get(id)?.name) ?? id;
// " on the bench" when an act is on a thing that is still there and can still be sat on, else nothing.
const onWords = (world, a) => {
  const it = a.on ? seatItem(world, a.on) : null, seat = it ? seatOf(it) : null;
  return seat ? ` on the ${(typeof it.name === 'string' && it.name.trim().replace(/^the\s+/i, '')) || seatWords(seat.kind)[0]}` : '';
};
// The names of the movements a person makes during a shot; what they sit on is said once.
const actsDuring = (world, m, shot) => {
  let last = '';
  return (m.acts ?? []).filter((a, i) => a.at < shot.end && (m.acts[i + 1]?.at ?? Infinity) > shot.start).map((a) => {
    const on = onWords(world, a), said = on === last ? '' : on;
    if (on) last = on;
    return `${moveName(world, a.do)}${said}`;
  });
};

// ---------- spoken lines: the Sound panel's items, the one source of truth ----------
const SOUND_FIELDS = ['id', 'kind', 'cast', 'text', 't', 'voice', 'mood', 'start', 'end', 'what'];
const soundItems = (world) => world.layers.events.items.filter((i) => typeof i.kind === 'string' && i.kind.startsWith('sound_'));
const strip = (it) => Object.fromEntries(SOUND_FIELDS.filter((k) => it[k] !== undefined).map((k) => [k, it[k]]));
export const spokenLines = (world) => soundItems(world).filter((i) => i.kind === 'sound_dialogue').sort((a, b) => a.t - b.t);
const setSound = (items) => ({ op: 'set_sound', items: items.map(strip) });
export function addLineOp(world, cast, { t, text }) {
  return setSound([...soundItems(world), { id: freeId(world.layers.events.items, 'snd'), kind: 'sound_dialogue', cast, text: text.trim(), t }]);
}
export function changeLineOp(world, id, patch) {
  return setSound(soundItems(world).map((i) => (i.id === id ? { ...i, ...patch } : i)));
}
export function removeLineOp(world, id) {
  return setSound(soundItems(world).filter((i) => i.id !== id));
}

// ---------- the words about the people in one shot ----------
const COLOURS = [['red', 214, 40, 40], ['dark red', 140, 47, 57], ['orange', 247, 127, 0], ['yellow', 255, 210, 63], ['tan', 190, 150, 100], ['brown', 105, 62, 36], ['dark brown', 55, 35, 22], ['green', 46, 158, 68], ['dark green', 60, 95, 70], ['teal', 15, 139, 141], ['light blue', 110, 198, 255], ['blue', 29, 78, 216], ['navy', 34, 48, 79], ['purple', 123, 44, 191], ['pink', 255, 143, 179], ['white', 242, 242, 242], ['cream', 220, 212, 195], ['grey', 160, 160, 160], ['dark grey', 74, 74, 74], ['black', 25, 22, 20]];
export function colourName(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex ?? ''));
  if (!m) return '';
  const [r, g, b] = [1, 2, 3].map((i) => parseInt(m[i], 16));
  let best = '', d = Infinity;
  for (const [n, x, y, z] of COLOURS) { const e = (r - x) ** 2 + (g - y) ** 2 + (b - z) ** 2; if (e < d) { d = e; best = n; } }
  return best;
}
const HEAD = { short_hair: ['', 'short', 'hair'], long_hair: ['', 'long', 'hair'], bun: ['', '', 'hair in a bun'], big_hair: ['', 'big', 'hair'], cap: ['a', '', 'cap'], sun_hat: ['a', '', 'sun hat'], round_cap: ['a', '', 'round cap'], headscarf: ['a', '', 'headscarf'] };
const CARRY = { backpack: 'a backpack', guitar_case: 'a guitar case' };
// The colours and shapes a viewer sees on the plain figure, in words. A person with a real head has no hair or hat drawn.
export function lookWords(look, { realHead = false } = {}) {
  if (!look) return '';
  const join = (...w) => w.filter(Boolean).join(' ');
  const [a, size, noun] = HEAD[look.head] ?? [];
  const head = realHead ? '' : look.head === 'bald' ? 'bald' : noun ? join(a, size, colourName(look.headColour), noun) : '';
  return [join(colourName(look.top), 'top'), join(colourName(look.bottomColour), look.bottom), head, CARRY[look.carry]].filter(Boolean).join(', ');
}

const oneLine = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const nameOf = (m) => oneLine(m.name) || (m.kind === 'crowd' ? 'A crowd' : m.kind === 'vehicle' ? 'A vehicle' : isAnimalKind(m.kind) ? 'An animal' : 'A person');
const ended = (s) => (/[.!?。！？]["'”’]?$/.test(s) ? s : `${s}.`);

const SAMPLES = 25;
// The cast members the shot's camera sees at some moment of the shot, as [{ member, plan }]. Head, middle or knees in frame; walls in front are not tested.
export function visibleCast(world, shot) {
  const cam = (world?.layers?.shoot?.items ?? []).find((i) => i.kind === 'camera' && i.id === shot?.cameraId);
  // a camera that is not fully set up sees nobody we can name
  if (!cam || !cam.keyframes?.length || !(cam.sensorWidth > 0) || !(cam.aspect > 0)) return [];
  const views = [];
  for (let i = 0; i < SAMPLES; i++) {
    const t = shot.start + ((shot.end - shot.start) * i) / (SAMPLES - 1);
    views.push({ t, s: { cam, ...rigPose(cam, world, t), sensorHeight: cam.sensorWidth / cam.aspect } });
  }
  const members = new Map(world.layers.cast.items.map((m) => [m.id, m]));
  return buildCastPlan(world).filter((e) => {
    const h = (e.look?.height ?? e.height ?? SUBJECT_HEIGHT[e.kind] ?? 1.7) * (e.scale ?? 1);
    return views.some(({ t, s }) => {
      const pose = poseAt(e, t);
      return (e.people ?? [{ dx: 0, dz: 0 }]).some((p) => {
        const x = pose.position[0] + p.dx, z = pose.position[2] + p.dz;
        return bodyInFrame(s, [x, e.people && e.ground ? e.ground(x, z) : pose.position[1], z], h);
      });
    });
  }).map((e) => ({ member: members.get(e.id), plan: e }));
}

// The pieces of text for one shot: who is in view (name, role, look), then what they do and say during the shot, each in time order.
export function castPieces(world, shot) {
  if (!world?.layers?.cast || !world.layers.events || !shot) return [];
  const seen = visibleCast(world, shot);
  const actions = actionRows(world).filter((a) => a.start < shot.end && a.end > shot.start);
  const lines = spokenLines(world).filter((c) => c.t < shot.end && c.t + estimateSpeechSeconds(c.text) > shot.start);
  const who = [], did = [], said = [];
  for (const { member: m, plan } of seen) {
    const mine = actions.filter((a) => a.cast === m.id);
    const role = oneLine(m.role);
    const about = [role, m.kind === 'crowd' ? `${m.count} people` : '', m.kind === 'person' ? lookWords(plan.look, { realHead: !!m.face }) : ''].filter(Boolean).join('; ');
    // a vehicle or crowd with no role and nothing written is already in the picture: it gets no words
    if (m.kind === 'person' || role || mine.length) who.push(about ? `${nameOf(m)} (${about}).` : `${nameOf(m)}.`);
  }
  const names = new Map(seen.map(({ member }) => [member.id, nameOf(member)]));
  for (const { member: m } of seen) { const moves = actsDuring(world, m, shot); if (moves.length) did.push(ended(`${nameOf(m)} moves: ${moves.join(', then ')}`)); }
  for (const a of actions) if (names.has(a.cast)) did.push(ended(`${names.get(a.cast)}: ${oneLine(a.text)}`));
  for (const c of lines) if (names.has(c.cast)) said.push(`${names.get(c.cast)} says "${oneLine(c.text)}".`);
  return [...who, ...did, ...said];
}

// The sentence first, whole (never cut, even when it is over the limit by itself), then each piece that still fits within `limit` characters.
export function fitCastPrompt(sentence, pieces = [], limit = CAST_PROMPT_LIMIT) {
  let text = String(sentence ?? '').trim(), left = 0;
  for (const piece of pieces) {
    const next = text ? `${ended(text)} ${piece}` : piece;
    if (next.length > limit) left += 1; else text = next;
  }
  return { text, left };
}

// The whole prompt of one shot: { text, left }. `sentence` defaults to what the person typed for the shot.
export function castPromptFor(world, shot, limit = CAST_PROMPT_LIMIT, sentence = shot?.prompt) {
  return fitCastPrompt(sentence, castPieces(world, shot), limit);
}
