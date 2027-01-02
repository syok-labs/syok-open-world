// Scene Builder package P2 (director): the second stage of the words box, chosen by intent before any model call, with its own prompt.
// words.mjs is not part of it. Pure: no DOM, no three.js, no network.
//
// The flow: wants(sentence) picks the stage; parseIntents(sentence) reads the common requests with no model; anything else goes to the
// model with directorPrompt(world); either way compileIntents(world, intents) turns the intents into ordinary checked operations.
// Intents name people, places and cameras by id or by the words the person used. A word that cannot be matched to exactly one thing
// is never guessed: compileIntents returns a short question with choices, and answer(intents, ask, value) fills the choice in.
//
// Intent shapes:
//   { do:'move', who, to:[ref | [x,z] | { dir:'left'|'right'|'forward'|'back', metres }], from?, pace?, seconds?, start? | after?: who to wait for, then? }
//   { do:'shots', of?:[ref], shots?:['mcu'|'reverse'|'wide'|'medium'|'close'|'two'], count?, mm?, atEnd? }
//   { do:'follow', who, shot?, mm?, side?:'behind'|'front'|'left'|'right' }          { do:'reverse', camera? }          { do:'rename', who, name }
//   { do:'rig', camera, mode?, follow? }      { do:'act', who, text, start?, end? }
//   { do:'dress', who?|all?|pronoun?, items, clear?, taller? }   clothes, hair, hats and what is carried (./lookwords.mjs; never asked of the model)
//   { do:'sway', set:'off'|'on'|'softer'|'stiffer', who?, part?, by? }   how loose parts sway (./swaywords.mjs; never asked of the model)
//   { do:'effect', effect, place?, prep?, size?, start?, length? }   fire, smoke, an explosion ... (./effects.mjs; never asked of the model)
//   { do:'dig', verb, shape, into?, place?, prep?, factor? }   caves, tunnels and rock arches (./dig.mjs; never asked of the model)
//   { do:'trees', act:'add'|'turn'|'remove', ... }   blossom, autumn and bare trees (./treewords.mjs; never asked of the model)
//   { do:'water', act:'add'|'remove', what:'stream'|'lily_pads', ... }   a water stream and lily pads (./waterwords.mjs; never asked of the model)
//   { do:'fronts', on }   windows, doors and shops on the map's buildings (./frontswords.mjs; never asked of the model)
//   { do:'lookcheck', act:'check'|'fix' }   what looks fake (./lookcheckwords.mjs and ./lookcheck.mjs; never asked of the model)
import { shapedGround, standY } from './walkgrid.mjs';
import { weatherIntent, weatherWords } from './weather.mjs';
import { applyOperations } from './ops.mjs';
import { castList, cameraList, clearSpot, addCastOps, addCameraOps, addWaypointOps, clearRouteOps, setSpeedOps, routeOf, buildCastPlan, poseAt, previewDuration } from './editor/shoot-panel.mjs';
import { buildKind, kindDef, ALIASES } from './kinds.mjs';
import { FIGURE_HEIGHT } from './look.mjs';
import { fovDegrees, SENSOR_36, MAX_DURATION } from './shoot.mjs';
import { rerouteAroundBoxes, MAX_COORD, MAX_SPEED } from './routes.mjs';
import { driveLeg } from './drive.mjs';
import { extractJson } from './words.mjs';
import { addActionOp, actPersonOp } from './actions.mjs';
import { sitOps, seatNamed, seatLine, seatLoose, onFloor } from './sit.mjs';
import { findMovement } from './movements.mjs';
import { MAX_ACTS, SITS } from './acts.mjs';
import { rigPose } from './camrig.mjs';
import { filmWorld } from './filmworld.mjs';
import { parseFall, compileFall } from './falling.mjs';
import { parseSway, compileSway } from './swaywords.mjs';
import { parseLook, compileLook } from './lookwords.mjs';
import { effectIntent, effectDef, addEffectOp, effectName, effectEditIntent, effectItems, SIZE_MIN, SIZE_MAX, LENGTH_MIN, TIME_MAX } from './effects.mjs';
import { planCopy, copyable } from './duplicate.mjs';
import { itemName } from './editor/viewtools.mjs';
import { LAYERS } from './world.mjs';
import { roomRects } from './shelter.mjs';
import { parseGround, compileGround } from './ground.mjs';
import { parseFinish, finishOf, raysOf } from './finish.mjs';
import { digIntent, compileDig, isDigItem, shapesIn } from './dig.mjs';
import { parseTrees, compileTrees } from './treewords.mjs';
import { parseWater, compileWater } from './waterwords.mjs';
import { sampleHeight, TERRAIN_ID, TERRAIN_KIND, validateTerrain } from './terrain.mjs';
import { parseLookCheck } from './lookcheckwords.mjs';
import { parseFronts } from './frontswords.mjs';
import { planFixes, fixedSentence } from './lookcheck.mjs';
import { briefPromptText, guardKeep } from './brief.mjs';

export const DIRECTOR_PROMPT_MAX = 2000;
export const PACES = Object.freeze({ sneak: 0.7, stroll: 1, walk: 1.4, jog: 2.5, run: 4, sprint: 6, drive: 8 });
export const SHOT_TYPES = Object.freeze({
  // lens in millimetres; frame = height of the picture at the person, as a share of their height; aim = height looked at, same share
  wide: { mm: 28, frame: 1.7, aim: 0.55, label: 'wide' },
  medium: { mm: 35, frame: 0.68, aim: 0.7, label: 'medium shot' },
  mcu: { mm: 50, frame: 0.46, aim: 0.8, label: 'medium close-up' },
  close: { mm: 85, frame: 0.27, aim: 0.9, label: 'close-up' },
  two: { mm: 40, frame: 1.05, aim: 0.6, label: 'two shot' },
});
export const MAX_SHOTS = 4;
const MAX_INTENTS = 8, MAX_TEXT = 500, EYE = 0.92, ANGLE = (28 * Math.PI) / 180;
// how falling.mjs looks up what a sentence names
const FIND = { places: (world, ref) => findPlaces(world, ref).hits, people: (world, ref) => findPeople(world, ref) };
const DIRS = { left: [-1, 0], right: [1, 0], forward: [0, 1], back: [0, -1] };

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r3 = (v) => Math.round(v * 1000) / 1000 || 0;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const norm = (s) => String(s ?? '').toLowerCase().replace(/[_~-]+/g, ' ').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const bare = (s) => norm(s).replace(/^(?:the|a|an|that|this)\s+/, '');
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
const len = (a) => Math.hypot(a[0], a[1]);
const unit = (a) => { const l = len(a); return l > 1e-9 ? [a[0] / l, a[1] / l] : [0, 1]; };
const shownName = (m) => m.name || m.id;

// ---- what is in the world ----
export const people = (world) => castList(world);
const PRONOUNS = { he: 'male', him: 'male', his: 'male', she: 'female', her: 'female', they: null, them: null };
const GROUP = /^(?:them|they|the two(?: of them)?|two of them|both(?: of them)?|the pair|everyone|them both)$/;
// Words that name a thing, not a person: "the road goes to the house" is a build request.
const THINGS = new Set(['road', 'river', 'path', 'street', 'bridge', 'wall', 'fence', 'line', 'house', 'tree', 'tower', 'water', 'sea', 'city', 'town', 'village', 'world', 'sun', 'sky', 'camera', 'light', 'it', 'building', 'object']);
const isThing = (s) => { const last = bare(s).split(' ').pop() ?? ''; return THINGS.has(last) || THINGS.has(last.replace(/s$/, '')) || !!kindDef(last) || !!kindDef(last.replace(/s$/, '')) || !!ALIASES[last]; };

function peopleAliases(world) {
  return people(world).map((m) => ({ m, names: [...new Set([m.name, m.role, m.id, m.kind === 'vehicle' ? 'vehicle' : null].filter(Boolean).map(bare))] }));
}
// Every cast member the word could mean (id, name or role). Empty when none.
export function findPeople(world, ref) {
  const q = bare(ref);
  if (!q) return [];
  const all = peopleAliases(world);
  const byId = people(world).filter((m) => m.id === ref);
  if (byId.length) return byId;
  for (const pick of [(m) => m.name, (m) => m.role, (m) => m.id]) { const hit = people(world).filter((m) => pick(m) && bare(pick(m)) === q); if (hit.length) return hit; }
  if (/^(?:car|van|truck|bus|bike|vehicle)$/.test(q)) return people(world).filter((m) => m.kind === 'vehicle');
  return all.filter((a) => a.names.includes(q)).map((a) => a.m);
}

// ---- places: things on the ground that have a position, with the words that can name them ----
function footprint(item) {
  if (isDigItem(item) && Array.isArray(item.size)) return { x0: -item.size[0] / 2, x1: item.size[0] / 2, z0: -item.size[2] / 2, z1: item.size[2] / 2, h: item.size[1] };
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, h = 0;
  if (Array.isArray(item.ring)) for (const [x, z] of item.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); h = item.y1 ?? 3; }
  else {
    let parts = [];
    try { if (kindDef(item.kind)) parts = buildKind(item.kind, item.params); } catch { parts = []; }
    for (const p of parts) {
      if (p.shape === 'plane') continue;
      const [sx, sy, sz] = p.size, [ox, oy, oz] = p.offset;
      h = Math.max(h, oy + sy / 2);
      if (oy - sy / 2 >= 1.8) continue;   // a roof or a tree crown overhead is not in the way of feet or of an eye-level camera
      x0 = Math.min(x0, ox - sx / 2); x1 = Math.max(x1, ox + sx / 2); z0 = Math.min(z0, oz - sz / 2); z1 = Math.max(z1, oz + sz / 2);
    }
  }
  if (!(x1 > x0)) { x0 = -0.5; x1 = 0.5; z0 = -0.5; z1 = 0.5; h = h || 1; }
  return { x0, x1, z0, z1, h };
}
const turn = ([x, z], deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; };
export function places(world) {
  const out = [];
  for (const layer of ['build', 'ground']) for (const it of world.layers[layer]?.items ?? []) {
    if (!Array.isArray(it.position) || it.kind === 'terrain' || it.kind === 'splat' || it.kind === 'area') continue;
    const model = it.model?.name ? String(it.model.name).replace(/\.[a-z0-9]+$/i, '') : null;
    const full = norm(it.id), stem = full.replace(/(?: \d+)+$/, '');
    const name = it.name || model || null;
    const kind = it.kind === 'extrusion' ? 'building' : it.kind === 'ribbon' ? 'road' : isDigItem(it) ? 'rock block' : it.kind === 'model' ? null : norm(it.kind);
    out.push({
      id: it.id, layer, item: it, at: [it.position[0], it.position[2]], rot: Number(it.rotationY) || 0, box: footprint(it),
      label: name || (stem && !isDigItem(it) && stem !== kind && !/^(?:g|b|c|m|item|obj|e)$/.test(stem) && /[a-z]{3}/.test(stem) ? stem : kind || stem),
      exact: [name, it.id, full].filter(Boolean).map(bare), loose: [...new Set([stem, kind, ...(isDigItem(it) && Array.isArray(it.strokes) ? shapesIn(it) : []), ...Object.entries(ALIASES).filter(([, v]) => v === it.kind).map(([k]) => k)].filter(Boolean))],
    });
  }
  return out;
}
const PART = /(?:^| )(?:mouth|entrance|door|doorway|front|gate|edge|side|end|steps)$/;
const FRONT = /(?:mouth|entrance|door|doorway|front|gate|steps)$/;
// The places the words could mean, best kind of match first. front = the words name the front of it ("the cave mouth").
export function findPlaces(world, ref) {
  const q = bare(ref), all = places(world);
  const byId = all.filter((p) => p.id === ref);
  if (byId.length) return { hits: byId, front: false };
  if (!q) return { hits: [], front: false };
  const match = (w) => { for (const f of [(p) => p.exact.includes(w), (p) => p.loose.includes(w) || p.loose.includes(w.replace(/s$/, ''))]) { const hit = all.filter(f); if (hit.length) return hit; } return []; };
  let hits = match(q);
  if (hits.length) return { hits, front: false };
  const short = q.replace(PART, '').replace(/^(?:front|entrance|door|edge|side|mouth) of (?:the )?/, '').trim();
  if (short && short !== q) { hits = match(short); if (hits.length) return { hits, front: FRONT.test(q) || /^(?:front|entrance|door|mouth) of /.test(q) }; }
  const head = q.split(' ').pop();   // "old stone house" -> house, only when there is just one
  if (head !== q && !PART.test(q)) { hits = match(head); if (hits.length === 1) return { hits, front: false }; }
  return { hits: [], front: false };
}
const whereWords = ([x, z]) => [x < -2 ? 'left' : x > 2 ? 'right' : '', z < -2 ? 'back' : z > 2 ? 'front' : ''].filter(Boolean).join(', ') || 'middle';

// ---- intent check and the no-model reading ----
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const VERBS = { walk: 'walk', walks: 'walk', run: 'run', runs: 'run', jog: 'jog', jogs: 'jog', stroll: 'stroll', strolls: 'stroll', wander: 'stroll', wanders: 'stroll', sneak: 'sneak', sneaks: 'sneak', creep: 'sneak', creeps: 'sneak', sprint: 'sprint', sprints: 'sprint', rush: 'run', rushes: 'run', hurry: 'run', hurries: 'run', dash: 'run', dashes: 'run', drive: 'drive', drives: 'drive', go: 'walk', goes: 'walk', head: 'walk', heads: 'walk', come: 'walk', comes: 'walk', move: 'walk', moves: 'walk', march: 'walk', marches: 'walk', approach: 'walk', approaches: 'walk' };
const VERB = Object.keys(VERBS).join('|');
const PERSON_ONLY = 'walk|run|jog|stroll|sneak|sprint|send';   // verbs that open a command about a person even when the name is not known
const ACTS = 'waves|sits|stands|waits|looks|points|bows|nods|laughs|cries|jumps|dances|sleeps|reads|phones|shouts';
// "wide" and "reverse" are shot names only when nothing else follows them: "add a wide road" is a building request
const SHOT_NOUN = '(?:shots?|cameras?|angles?|close[- ]?ups?|two[- ]?shots?|mcus?|(?:wides?|reverse)(?=\\s*$|\\s*,\\s*(?:and\\s+)?(?:a|an|one|two|the|reverse|medium|close)\\b|\\s+(?:shots?|angles?|of|on|and|at|camera|cam-)\\b))';
const BUILD_VERB = /^(?:add|put|place|build|make|create|remove|delete|clear|turn|change|paint|raise|lower|scale|rotate|set)\b/;
const lead = (s) => s.replace(/^\s*(?:(?:please|now|then|and|also|can you|could you)\s+)+/i, '').replace(/[.!?]+\s*$/, '').trim();

// Splits "Along runs to the cave mouth and then give me three shots" into clauses; "A and B" inside one request stays together.
function clauses(sentence) {
  const starts = `(?:then\\b|(?:sits|stands|waves|dances)\\b|follow\\b|track\\b|give me\\b|show me\\b|film\\b|shoot\\b|reverse\\b|${VERB}\\b\\s+(?:to|towards|over|back|up)\\b)`;
  return String(sentence).split(new RegExp(`\\s*(?:[.;!?]+\\s+|,?\\s+(?=then\\b)|,?\\s+and\\s+(?=${starts})|,\\s+(?=follow\\b|give me\\b))`, 'i')).map((c) => c.trim()).filter(Boolean);
}
const SHOT_ASK = new RegExp(`^(?:(?:give|show|get|make|create|add|set up|put|i want|i need|let me have|can i have|cut)\\s+(?:me\\s+)?)?(?:(?:a|an|the|some|another|one|two|three|four|five|six|\\d+|\\d{2,3}\\s*mm)\\s+){0,2}(?:(?:new|more|wide|medium|close|reverse|over-the-shoulder|matching|different)\\s+){0,3}(?:\\d{2,3}\\s*mm\\s+)?${SHOT_NOUN}\\b`, 'i');

function shotTypes(s) {
  const found = [];
  const re = /(two|three|four|2|3|4)?\s*(medium close[- ]?ups?|mcus?|reverse(?: shot| angle)?s?|medium(?: shot)?s?|close[- ]?ups?|close shots?|wides?(?: shot| angle)?s?|two[- ]shots?|establishing shots?)/gi;
  let m;
  while ((m = re.exec(s))) {
    const w = m[2].toLowerCase();
    const type = /^medium close|^mcu/.test(w) ? 'mcu' : /^reverse/.test(w) ? 'reverse' : /^medium/.test(w) ? 'medium' : /^close/.test(w) ? 'close' : /^two/.test(w) ? 'two' : 'wide';
    if (/s$/.test(w) && m[1]) for (let i = 1; i < (NUM[m[1].toLowerCase()] ?? Number(m[1])); i++) found.push(type);
    found.push(type);
  }
  return found;
}
function knownIn(s, world) {
  const low = ` ${norm(s)} `;
  const found = [];
  for (const { m, names } of peopleAliases(world)) {
    let at = -1;
    for (const n of names) { const i = low.indexOf(` ${n} `); if (i >= 0 && (at < 0 || i < at)) at = i; }
    if (at >= 0) found.push({ at, id: m.id });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.id);
}
function subjects(s, world) {
  if (/\b(?:(?:the )?two of them|them|both(?: of them)?|the pair|the two)\b/i.test(s)) return ['them'];
  const known = knownIn(s, world);
  const pro = /\b(?:of|on|at|for|film|shoot)\s+(him|her)\b/i.exec(s);
  if (pro) known.push(pro[1].toLowerCase());
  const of = /\b(?:of|on)\s+(.+?)(?:\s+(?:talking|chatting|speaking|with|at|from|when)\b.*)?$/i.exec(s);
  if (!of) return known;
  const parts = of[1].split(/\s+and\s+|\s*,\s*/i).map((p) => p.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    if (knownIn(p, world).length || /^(?:him|her)$/i.test(p)) continue;
    if (/^(?:\p{Lu}[\p{L}'-]*)(?:\s\p{Lu}[\p{L}'-]*)?$/u.test(p)) out.push(p);   // a capitalised name nobody here has: ask
  }
  return [...known, ...out];
}

// When a path sets off: "at 5 seconds" / "after 5 seconds", or "after Mei arrives". Anywhere in the clause.
const AT_TIME = /(?:^|\s)(?:(?:starting|start)\s+)?(?:at|after)\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)\b,?/i;
const AFTER_ARRIVES = /(?:^|\s)(?:after|when|once)\s+(.+?)\s+(?:arrives?|has arrived|gets? there|got there)\b,?/i;
const TO = '(?:over |back |up |off |on )?(?:to|towards?|into|up to|over to)';
function parseDestination(rest, intent) {
  let r = ` ${rest.trim()}`;
  const secs = /\s+(?:in|over|within)\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)\b/i.exec(r);
  if (secs) { intent.seconds = Number(secs[1]); r = r.replace(secs[0], ''); }
  const slow = /\s+(slowly|quickly|fast)\b/i.exec(r);
  if (slow) { intent.pace = slow[1].toLowerCase() === 'slowly' ? 'stroll' : 'run'; r = r.replace(slow[0], ''); }
  r = r.trim();
  let m;
  if ((m = /^(-?\d+(?:\.\d+)?)\s*(?:m|metres?|meters?|steps?)\s+(?:to the\s+)?(left|right|forwards?|back(?:wards?)?)$/i.exec(r))) return intent.to = [{ dir: dirWord(m[2]), metres: Number(m[1]) }];
  if ((m = /^(?:to the\s+)?(left|right|forwards?|back(?:wards?)?)(?:\s+(?:by\s+)?(\d+(?:\.\d+)?)\s*(?:m|metres?|meters?|steps?))?$/i.exec(r))) return intent.to = [{ dir: dirWord(m[1]), metres: m[2] ? Number(m[2]) : 5 }];
  m = new RegExp(`^(?:from\\s+(.+?)\\s+)?${TO}\\s+(.+)$`, 'i').exec(r) ?? /^from\s+(.+?)\s+()(.+)$/i.exec(r);
  if (!m) return null;
  if (m[1]) intent.from = m[1].trim();
  const dest = m[2].trim();
  const xz = /^\(?\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*\)?$/.exec(dest);
  return intent.to = [xz ? [Number(xz[1]), Number(xz[2])] : dest];
}
const dirWord = (w) => (w.toLowerCase().startsWith('forward') ? 'forward' : w.toLowerCase().startsWith('back') ? 'back' : w.toLowerCase());
const looksPerson = (who, world) => findPeople(world, who).length > 0 || Object.hasOwn(PRONOUNS, who.toLowerCase()) || (who.split(/\s+/).length <= 3 && !isThing(who));

function parseClause(raw, world, prev) {
  let s = lead(raw);
  if (!s) return null;
  const known = (w) => findPeople(world, w).length > 0 || Object.hasOwn(PRONOUNS, w.toLowerCase());
  let m;
  // names: "call person 1 Along", "rename Person 2 to Mei", "Person 1 is called Along"
  if ((m = /^(?:rename|call|name)\s+(.+)$/i.exec(s))) {
    const words = m[1].split(/\s+/);
    for (let i = words.length - 1; i > 0; i--) {   // the longest start of the words that is somebody here; the rest is the new name
      const who = words.slice(0, i).join(' ').replace(/\s+(?:to|as)$/i, ''), name = words.slice(i).join(' ').replace(/^(?:to|as)\s+/i, '').replace(/^["“]|["”]$/g, '');
      if (name && findPeople(world, who).length) return { do: 'rename', who, name };
    }
    return null;
  }
  if ((m = /^(.+?)\s+is\s+(?:called|named)\s+["“]?([^"”]+?)["”]?$/i.exec(s)) && findPeople(world, m[1]).length) return { do: 'rename', who: m[1], name: m[2] };
  // camera feel: "make camera 2 handheld"
  if ((m = /^(?:make\s+|put\s+|set\s+)?(camera\s*\d+|cam-\d+|the camera)\s+(?:on a\s+|to\s+|be\s+)?(handheld|gimbal|tripod|smooth|shaky)$/i.exec(s))) return { do: 'rig', camera: m[1], mode: m[2].toLowerCase() === 'smooth' ? 'gimbal' : m[2].toLowerCase() === 'shaky' ? 'handheld' : m[2].toLowerCase() };
  if ((m = /^(?:make\s+|have\s+)?(camera\s*\d+|cam-\d+|the camera)\s+follows?\s+(.+)$/i.exec(s)) && looksPerson(m[2], world)) return { do: 'rig', camera: m[1], follow: m[2] };
  // follow: "follow her with a medium shot", "follow her from the front"
  const from = /\s+from\s+(?:the\s+)?(behind|front|back|left|right|side)\b/i.exec(s);
  const side = from ? { behind: 'behind', back: 'behind', front: 'front', left: 'left', right: 'right', side: 'right' }[from[1].toLowerCase()] : null;
  if (from && /\b(?:follow|track)/i.test(s)) s = s.replace(from[0], '');
  if ((m = /^(?:(?:a\s+)?(wide|medium close[- ]?up|medium|close[- ]?up)(?:\s+shot)?\s+)?(?:follow(?:ing)?|track(?:ing)?(?:\s+shot\s+of)?)\s+(.+?)(?:\s+with\s+(?:a\s+|an\s+)?(.+?))?(?:\s+camera)?$/i.exec(s)) && looksPerson(m[2], world)) {
    const t = shotTypes(`${m[1] ?? ''} ${m[3] ?? ''}`)[0];
    const mm = /(\d{2,3})\s*mm/i.exec(s);
    return { do: 'follow', who: m[2], ...(t ? { shot: t } : {}), ...(mm ? { mm: Number(mm[1]) } : {}), ...(side ? { side } : {}) };
  }
  // shots
  const film = /^(?:film|shoot)\s+(.+)$/i.exec(s);
  if (SHOT_ASK.test(s) || (film && (knownIn(film[1], world).length || /^(?:them|him|her|both|the two)\b/i.test(film[1])))) {
    const types = shotTypes(s);
    const n = new RegExp(`\\b(a|an|one|two|three|four|five|six|\\d+)\\s+(?:(?:new|more|different|matching|camera)\\s+)*(?:shots|cameras|angles)\\b`, 'i').exec(s);
    const mm = /(\d{2,3})\s*mm/i.exec(s);
    const count = n ? (NUM[n[1].toLowerCase()] ?? Number(n[1])) : undefined;
    const onlyReverse = types.length === 1 && types[0] === 'reverse' && !count;
    if (onlyReverse) {
      const of = /\b(?:of|for|to)\s+(camera\s*\d+|cam-\d+|the last (?:camera|shot|one)|that (?:camera|shot|one))\b/i.exec(s);
      if (of || !subjects(s, world).length) return { do: 'reverse', ...(of ? { camera: of[1] } : {}) };
    }
    if (!types.length && !count && !/\b(?:shot|camera|angle)\b/i.test(s) && !film) return null;
    // only a name, a number or a shot word tells us enough; "add a camera" alone stays with the words box
    if (!types.length && !count && !subjects(s, world).length && /\bcameras?\b/i.test(s)) return null;
    const of = subjects(s, world);
    return { do: 'shots', ...(of.length ? { of } : {}), ...(types.length && (!count || types.length >= count) ? { shots: types } : {}), ...(count ? { count } : types.length ? {} : { count: 1 }), ...(mm ? { mm: Number(mm[1]) } : {}), ...(/\b(?:when (?:they|he|she) arrives?|at the end)\b/i.test(s) ? { atEnd: true } : {}) };
  }
  // movement
  const then = /^\s*(?:and\s+)?then\b/i.test(raw);
  const timing = {};
  const at = AT_TIME.exec(s);
  if (at) { timing.start = Number(at[1]); s = lead(s.replace(at[0], ' ').trim()); }
  const wait = AFTER_ARRIVES.exec(s);
  if (wait) { timing.after = wait[1].trim(); s = lead(s.replace(wait[0], ' ').trim()); }
  s = s.replace(/^(?:make|have|let|get)\s+(?=.+?\s+(?:walk|run|jog|stroll|sneak|sprint|drive|go|head|come|move)\b)/i, '');
  let who = null, verb = null, rest = null;
  if ((m = new RegExp(`^(?:(slowly|quickly)\\s+)?(${VERB})\\s+(.*)$`, 'i').exec(s)) && prev?.do === 'move' && parseDestination(m[3], {})) { who = prev.who; verb = m[2]; rest = `${m[3]} ${m[1] ?? ''}`; }
  else if ((m = new RegExp(`^(${PERSON_ONLY}|move|drive|bring)\\s+(.+?)\\s+((?:${TO}|from)\\s+.+|-?\\d+(?:\\.\\d+)?\\s*(?:m|metres?|meters?|steps?)\\s+.+|(?:to the )?(?:left|right|forwards?|back(?:wards?)?)(?:\\s+by.+)?)$`, 'i').exec(s))) {
    who = m[2]; verb = m[1].toLowerCase(); rest = m[3];
    if (!known(who) && (!new RegExp(`^(?:${PERSON_ONLY})$`, 'i').test(verb) || !looksPerson(who, world))) return null;
    if (verb === 'send' || verb === 'bring') verb = 'walk';
  } else if ((m = new RegExp(`^(.+?)\\s+(?:(slowly|quickly)\\s+)?(${VERB})\\b\\s*(.*)$`, 'i').exec(s))) {
    who = m[1]; verb = m[3]; rest = `${m[4]} ${m[2] ?? ''}`;
    if (!known(who) && (!looksPerson(who, world) || BUILD_VERB.test(who.toLowerCase()))) return null;
  }
  if (who !== null) {
    const intent = { do: 'move', who, pace: VERBS[verb.toLowerCase()] ?? 'walk', ...(then ? { then: true } : {}), ...timing };
    if (parseDestination(rest, intent)) return intent;
    return null;
  }
  // written actions: "Along waves from 2 to 4 seconds"
  if ((m = new RegExp(`^(.+?)\\s+((?:${ACTS})\\b.*?)(?:\\s+from\\s+(\\d+(?:\\.\\d+)?)\\s*(?:s|seconds?)?\\s+to\\s+(\\d+(?:\\.\\d+)?)\\s*(?:s|seconds?)?)?$`, 'i').exec(s)) && known(m[1])) return { do: 'act', who: m[1], text: m[2], ...(m[3] ? { start: Number(m[3]), end: Number(m[4]) } : {}) };
  return null;
}
// The intents of a sentence the director can read with no model, or null when it cannot read all of it.
export function parseIntents(sentence, world) {
  if (typeof sentence !== 'string' || !sentence.trim() || sentence.length > MAX_TEXT) return null;
  const check = parseLookCheck(sentence);   // the Look check: "what looks fake", "fix the look"
  if (check) return [{ do: 'lookcheck', ...check }];
  const lk = parseFinish(sentence);      // the Look: "make it look like a film", "plain look"; drawing only, never asked of the model
  if (lk) return [{ do: 'look', ...lk }];
  const front = parseFronts(sentence);   // windows, doors and shops on the map's buildings; never asked of the model
  if (front) return [{ do: 'fronts', ...front }];
  const dup = parseDuplicate(sentence, world);   // Duplicate: "duplicate the bench"; never asked of the model
  if (dup) return [dup];
  const shape = parseGround(sentence);   // the Ground tool: "make the ground snowy" paints the ground, it is not the weather
  if (shape) return [shape];
  const sky = weatherIntent(sentence);
  if (sky) return [{ do: 'weather', ...sky }];
  const fxe = effectEditIntent(sentence);   // "put out the fire", "make the smoke bigger": an effect already in the world
  if (fxe && (fxe.sure || effectItems(world).some((x) => !fxe.ids || fxe.ids.includes(x.effect)))) return [{ do: 'effect_edit', ...fxe }];
  const sw = parseSway(sentence, world, FIND);     // how loose parts sway (./swaywords.mjs): never asked of the model
  if (sw) return [sw];
  const dress = parseLook(sentence, world, FIND);   // clothes, hair and hats (./lookwords.mjs): never asked of the model
  if (dress) return [dress];
  const fall = parseFall(sentence, world, FIND);   // falling and colliding: read as a whole, before clauses are split
  if (fall) return [fall];
  const dug = digIntent(sentence, world);   // rock blocks: caves, tunnels, arches and overhangs
  if (dug) return [{ do: 'dig', ...dug }];
  const trees = parseTrees(sentence);   // blossom, autumn and bare trees
  if (trees) return [trees];
  const water = parseWater(sentence);   // a water stream and lily pads
  if (water) return [water];
  const fx = effectIntent(sentence);
  if (fx) return [{ do: 'effect', ...fx }];
  const out = [];
  for (const c of clauses(sentence)) {
    // "... and sits down": what the same person does next has no name of its own
    const bare2 = /^(?:(?:and|then)\s+)*(?:sits|stands|waves|dances)\b/i.test(c) && out[out.length - 1]?.who;
    const it = parseClause(bare2 ? `${out[out.length - 1].who} ${lead(c)}` : c, world, out[out.length - 1]);
    if (!it) return null;
    const last = out[out.length - 1];
    if (it.do === 'move' && it.then && it.start === undefined && it.after === undefined && last?.do === 'move' && bare(last.who) === bare(it.who)) { last.to.push(...it.to); continue; }
    const both = it.do === 'move' && !findPeople(world, it.who).length ? it.who.split(/\s+and\s+|\s*,\s*/i) : [];
    if (both.length > 1 && both.every((w) => findPeople(world, w).length)) out.push(...both.map((who) => ({ ...it, who, to: [...it.to] })));   // "Along and Mei walk to the tree"
    else out.push(it);
  }
  return out.length && out.length <= MAX_INTENTS ? out : null;
}
// True when the sentence asks for movement or shots that the director handles.
export function wants(sentence, world) {
  if (typeof sentence !== 'string' || !sentence.trim() || sentence.length > MAX_TEXT) return false;
  if (parseIntents(sentence, world)) return true;
  const s = lead(sentence);
  if (SHOT_ASK.test(s) && /\b(?:shots?|angles?|close[- ]?ups?|reverse|two[- ]?shot|wide)\b/i.test(s)) return true;
  if (BUILD_VERB.test(s.toLowerCase()) && !/^(?:make|set)\s+(?:him|her|them)\b/i.test(s) && !(/^make\s/i.test(s) && findPeople(world, s.slice(5).split(/\s+/)[0]).length)) return false;
  const person = knownIn(s, world).length > 0 || /\b(?:him|her|them|he|she|they)\b/i.test(s);
  return person && /\b(?:walks?|runs?|jogs?|goes|go|heads?|circles?|follows?|chases?|moves?|sneaks?|strolls?|drives?|paces?|turns? back|path|route|film|shot)\b/i.test(s);
}

// "duplicate the bench", "make a copy of this". A bare "copy X" counts only when X is something in the world, so that "copy the map credits"
// and "copy a picture into a scene" stay what they were.
const NOT_THINGS = /\b(?:worlds?|links?|scenes?|maps?|credits?|projects?|files?|layouts?|pictures?|videos?)\b/i;
const ITSELF = /^(?:|it|this|that|the selected(?: (?:object|thing|item|one))?|selection)$/i;
function parseDuplicate(sentence, world) {
  const s = lead(sentence);
  const sure = /^(?:duplicate|clone|(?:make|create|add)\s+(?:a\s+|another\s+)?(?:copy|duplicate)\s+of)(?:\s+(.*))?$/i.exec(s), loose = /^copy\s+(.+)$/i.exec(s);
  const what = (sure?.[1] ?? loose?.[1] ?? '').trim();
  if ((!sure && !loose) || what.length > 60 || NOT_THINGS.test(what)) return null;
  if (loose && !ITSELF.test(what) && !copyHits(world, what).length) return null;
  return { do: 'duplicate', what };
}
// Everything the words could mean, as { layer, id, label }: cast members, cameras, effects and things on the ground.
function copyHits(world, ref) {
  const q = bare(ref), cast = world.layers.cast.items;
  const as = (layer, list) => list.map((x) => ({ layer, id: x.id, label: x.name || x.id }));
  const byId = LAYERS.flatMap((l) => as(l, world.layers[l].items.filter((x) => x.id === ref && copyable(l, x))));
  if (byId.length) return byId;
  // the name a copy is announced by ("Tree 2") works too
  const named = LAYERS.flatMap((l) => as(l, world.layers[l].items.filter((x) => copyable(l, x) && bare(itemName(x)) === q)));
  if (named.length) return named;
  const cams = cameraList(world).filter((c) => bare(c.name) === q || bare(c.id) === q);
  if (cams.length) return as('shoot', cams);
  const someone = findPeople(world, ref);
  const members = someone.length ? someone : cast.filter((m) => m.kind === q);   // "the crowd"
  if (members.length) return as('cast', members);
  const found = findPlaces(world, ref).hits.map((p) => ({ layer: p.layer, id: p.id, label: p.label, at: p.at }));
  if (found.length) return found;
  return as('events', world.layers.events.items.filter((x) => x.kind === 'effect' && [bare(effectName(x)), bare(x.effect)].includes(q)));
}

// ---- compiling ----
class Ask { constructor(question, choices, path) { this.ask = { question, choices: choices.slice(0, 4), path }; } }
class Refuse { constructor(message) { this.message = message; } }

const heightOf = (e) => (e.look?.height ?? FIGURE_HEIGHT) * e.scale;
const distanceFor = (type, H, mm) => { const t = SHOT_TYPES[type]; return (t.frame * H) / 2 / Math.tan((fovDegrees(SENSOR_36 / (16 / 9), t.mm) * Math.PI) / 360) * (mm ? mm / t.mm : 1); };

// How many things stand between the camera and what it looks at (0 = a clear view).
function blocked(boxes, from, to) {
  let n = 0;
  for (const b of boxes) {
    for (let i = 0; i <= 20; i++) {
      const u = i / 24;   // stop short of the subject, who may stand right beside a wall
      const x = from[0] + (to[0] - from[0]) * u, y = from[1] + (to[1] - from[1]) * u, z = from[2] + (to[2] - from[2]) * u;
      const [lx, lz] = turn([x - b.at[0], z - b.at[1]], -b.rot);
      if (y < b.box.h && lx > b.box.x0 && lx < b.box.x1 && lz > b.box.z0 && lz < b.box.z1) { n++; break; }
    }
  }
  return n;
}
// The things around as boxes along the axes, for a way round them. h = how high they are.
export const thingBoxes = (world) => places(world).filter((p) => p.box.h > 0.3 && p.item.kind !== 'ribbon' && !NOT_BUILDINGS.has(p.item.kind)).map((p) => {
  const c = [[p.box.x0, p.box.z0], [p.box.x1, p.box.z0], [p.box.x1, p.box.z1], [p.box.x0, p.box.z1]].map((v) => add(p.at, turn(v, p.rot)));
  return { id: p.id, h: p.box.h, minX: Math.min(...c.map((v) => v[0])), maxX: Math.max(...c.map((v) => v[0])), minZ: Math.min(...c.map((v) => v[1])), maxZ: Math.max(...c.map((v) => v[1])) };
}).filter((b) => b.maxX - b.minX < 40 && b.maxZ - b.minZ < 40).slice(0, 200);
const solids = (world) => places(world).filter((p) => p.box.h > 0.9 && p.item.kind !== 'ribbon');

// A spot near `centre` that is not inside a building or a room: { at: [x, z], moved: the label of what was in the way, or null }.
const NOT_BUILDINGS = new Set(['hill_marker', 'raised_ground', 'city_ground', 'bridge']);
export function openSpot(world, centre, margin = 0.7, viewFrom = null) {
  const houses = places(world).filter((p) => p.layer === 'build' && !NOT_BUILDINGS.has(p.item.kind) && p.box.h >= 1.8 && p.box.x1 - p.box.x0 >= 1.5 && p.box.z1 - p.box.z0 >= 1.5);
  const rooms = roomRects(world);
  const inWay = ([x, z]) => {
    if (rooms.some((r) => x > r.x0 - margin && x < r.x1 + margin && z > r.z0 - margin && z < r.z1 + margin)) return 'room';
    return houses.find((p) => { const [lx, lz] = turn([x - p.at[0], z - p.at[1]], -p.rot); return lx > p.box.x0 - margin && lx < p.box.x1 + margin && lz > p.box.z0 - margin && lz < p.box.z1 + margin; })?.label ?? null;
  };
  const first = inWay(centre);
  if (!first) return { at: centre, moved: null };
  // the nearest free spot, looking toward the person first so the effect can be seen
  const toward = viewFrom ? Math.atan2((viewFrom.x ?? viewFrom[0]) - centre[0], (viewFrom.z ?? viewFrom[2]) - centre[1]) : 0;
  for (let r = 0.5; r <= 80; r += 0.5) {
    for (let k = 0; k < 24; k++) {
      const a = toward + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 12;
      const at = [Math.round((centre[0] + Math.sin(a) * r) * 1000) / 1000, Math.round((centre[1] + Math.cos(a) * r) * 1000) / 1000];
      if (!inWay(at)) return { at, moved: first };
    }
  }
  return { at: centre, moved: null };
}

export function compileIntents(world, intents, context = {}) {
  try {
    if (!Array.isArray(intents) || !intents.length || intents.length > MAX_INTENTS) throw new Refuse('The director could not read that request.');
    let w = world;
    const ops = [], notes = [];
    let last = context.last ?? null, internal = false, needsWalkMap = false, select = null;
    const run = (batch, opts) => { w = applyOperations(w, batch, opts); ops.push(...batch); };

    const person = (ref, path) => {
      if (ref && typeof ref === 'object' && ref.add) {
        const spot = clearSpot(w, [0, 0], people(w).map((m) => [m.position[0], m.position[2]]));
        const { id, ops: o } = addCastOps(w, 'person', { at: spot });
        o[0].name = String(ref.add).slice(0, 60);
        run(o); notes.push(`Added ${o[0].name}.`);
        return people(w).find((m) => m.id === id);
      }
      const word = String(ref ?? '').trim();
      const low = word.toLowerCase();
      const all = people(w);
      const choose = (list, q) => new Ask(q, list.map((m) => ({ label: m.role ? `${shownName(m)}, ${m.role}` : shownName(m), value: m.id })), path);
      if (!all.length) {
        if (word && !Object.hasOwn(PRONOUNS, low)) throw new Ask(`There is nobody in the scene yet. Add ${word}?`, [{ label: `Add ${word}`, value: { add: word } }, { label: 'No, leave it', value: null }], path);
        throw new Refuse('There is nobody in the scene yet. Add a person in the Shoot panel first.');
      }
      if (Object.hasOwn(PRONOUNS, low)) {
        const g = PRONOUNS[low];
        const fits = (m) => !g || !m.face || m.face.gender === g;
        const selected = all.find((m) => m.id === context.selected);
        const had = all.find((m) => m.id === last);
        const only = all.filter((m) => m.kind === 'person' && fits(m));
        const pick = (had && fits(had) && had) || (selected && fits(selected) && selected) || (only.length === 1 && only[0]);
        if (pick) return pick;
        throw choose(only.length > 1 ? only : all, `Who do you mean by “${word}”?`);
      }
      const hits = findPeople(w, word);
      if (hits.length === 1) return hits[0];
      if (hits.length > 1) throw choose(hits, `Which “${word}” do you mean?`);
      const addable = /^\p{Lu}[\p{L}'-]*(?:\s\p{Lu}[\p{L}'-]*)?$/u.test(word);
      const list = choose(all.slice(0, addable ? 3 : 4), `There is nobody called “${word}”. Who do you mean?`);
      if (addable) list.ask.choices.push({ label: `Add a new person called ${word}`, value: { add: word } });
      else if (all.length === 1) list.ask.choices.push({ label: 'Add a new person', value: { add: word || 'Person' } });
      throw list;
    };

    // a place or person to go to: { at:[x,z], label, place? }
    const spot = (ref, from, mover, path) => {
      if (Array.isArray(ref)) {
        if (ref.length !== 2 || !ref.every((v) => isNum(v) && Math.abs(v) <= MAX_COORD)) throw new Refuse('That position is not on the ground.');
        return { at: [ref[0], ref[1]], label: `${r3(ref[0])}, ${r3(ref[1])}` };
      }
      if (ref && typeof ref === 'object') {
        if (ref.dir && DIRS[ref.dir] && isNum(ref.metres) && ref.metres !== 0 && Math.abs(ref.metres) <= 1000) return { at: add(from, DIRS[ref.dir], ref.metres), label: `${Math.abs(ref.metres)} m ${ref.dir === 'back' ? 'back' : ref.dir}` };
        throw new Refuse('The director could not read where to go.');
      }
      const word = String(ref ?? '').trim();
      if (/^(?:here|there|it|this|that|the selected (?:object|thing|one))$/i.test(word)) {
        const p = places(w).find((x) => x.id === context.selected);
        if (p) return approach(p, from, false);
      }
      const other = findPeople(w, word).filter((m) => m.id !== mover.id);
      const pro = Object.hasOwn(PRONOUNS, word.toLowerCase());
      if (other.length === 1 || pro) {
        const m = other.length === 1 ? other[0] : people(w).filter((x) => x.id !== mover.id && x.kind === 'person')[0];
        if (!m || (pro && people(w).filter((x) => x.id !== mover.id && x.kind === 'person').length > 1)) throw new Ask(`Who do you mean by “${word}”?`, people(w).filter((x) => x.id !== mover.id).map((x) => ({ label: shownName(x), value: x.id })), path);
        const e = buildCastPlan(w).find((x) => x.id === m.id);
        const at = poseAt(e, MAX_DURATION).position;
        const goal = [at[0], at[2]];
        return { at: add(goal, unit(sub(from, goal)), 1.2), label: shownName(m), person: m.id };
      }
      const { hits, front } = findPlaces(w, word);
      if (hits.length === 1) return approach(hits[0], from, front);
      const near = (list) => [...list].sort((a, b) => len(sub(a.at, from)) - len(sub(b.at, from)));
      if (hits.length > 1) throw new Ask(`Which ${bare(word)}?`, near(hits).map((p) => ({ label: `${p.label} (${whereWords(p.at)})`, value: p.id })), path);
      const seen = new Set();
      const list = near(places(w)).filter((p) => !seen.has(p.label) && seen.add(p.label)).slice(0, 3).map((p) => ({ label: `${p.label} (${whereWords(p.at)})`, value: p.id }));
      const sel = places(w).find((x) => x.id === context.selected);
      if (sel) list.unshift({ label: `The selected ${sel.label}`, value: sel.id });
      list.splice(3);
      list.push({ label: 'The middle of the world', value: [0, 0] });
      throw new Ask(`I cannot find “${bare(word)}” in this scene. Where should ${shownName(mover)} go?`, list, path);
    };
    // where to stop beside an object: just outside it, at its front when the words name the front, else on the side you come from
    const approach = (p, from, front) => {
      const { x0, x1, z0, z1 } = p.box, gap = 0.7;
      let local;
      if (front) local = [(x0 + x1) / 2, z1 + gap];
      else {
        const f = turn(sub(from, p.at), -p.rot);
        const c = [(x0 + x1) / 2, (z0 + z1) / 2], d = unit(sub(f, c));
        const hx = (x1 - x0) / 2 + gap, hz = (z1 - z0) / 2 + gap;
        const k = Math.min(Math.abs(d[0]) > 1e-9 ? hx / Math.abs(d[0]) : Infinity, Math.abs(d[1]) > 1e-9 ? hz / Math.abs(d[1]) : Infinity);
        local = add(c, d, k);
      }
      return { at: add(p.at, turn(local, p.rot)), label: front ? `the front of the ${p.label}` : `the ${p.label}`, place: p.id };
    };

    // seconds into the clip at which the path sets off; "after NAME arrives" reads NAME's path as it is now (earlier parts of the same request included)
    const startTime = (it, m, i) => {
      if (it.after === undefined) {
        if (it.start === undefined) return 0;
        if (!isNum(it.start) || it.start < 0 || it.start > MAX_DURATION) throw new Refuse(`A start time is from 0 to ${MAX_DURATION} seconds, for example "at 5 seconds".`);
        return r3(it.start);
      }
      const other = person(it.after, [i, 'after']);
      if (other.id === m.id) throw new Refuse(`${shownName(m)} cannot wait for themselves to arrive. Say who to wait for.`);
      const path = entry(other.id).route;
      if (!path) throw new Refuse(`${shownName(other)} has no path yet, so there is no arrival to wait for. Give ${shownName(other)} a path first.`);
      const arrives = (path.start ?? 0) + path.points.slice(1).reduce((s, p, j) => s + len(sub(p, path.points[j])), 0) / path.speed;
      if (arrives > MAX_DURATION) throw new Refuse(`${shownName(other)} arrives after ${MAX_DURATION} s, which is longer than a clip can be.`);
      return r3(arrives);
    };

    const move = (it, i) => {
      const m = person(it.who, [i, 'who']);
      const waits = it.start !== undefined || it.after !== undefined;
      const wait = startTime(it, m, i);   // before "last" moves on, so that "after she arrives" means the one spoken about before
      last = m.id;
      if (!Array.isArray(it.to) || !it.to.length || it.to.length > 20) throw new Refuse('The director needs to know where to go.');
      const old = routeOf(w, m.id);
      const keep = it.then && old;
      if (keep && waits) throw new Refuse(`A path can wait before it starts, but not in the middle. Say where ${shownName(m)} goes and when they set off.`);
      let from = keep ? old.points[old.points.length - 1] : [m.position[0], m.position[2]];
      if (it.from !== undefined && !keep) from = spot(it.from, from, m, [i, 'from']).at;
      const points = [from.map(r3)];
      const goals = [];
      for (let j = 0; j < it.to.length; j++) {
        const g = spot(it.to[j], points[points.length - 1], m, [i, 'to', j]);
        goals.push(g);
        let leg = [points[points.length - 1], g.at.map(r3)];
        if (len(sub(leg[1], leg[0])) < 0.05) continue;
        const boxes = solids(w).map((p) => {
          const c = [[p.box.x0, p.box.z0], [p.box.x1, p.box.z0], [p.box.x1, p.box.z1], [p.box.x0, p.box.z1]].map((v) => add(p.at, turn(v, p.rot)));
          return { minX: Math.min(...c.map((v) => v[0])), maxX: Math.max(...c.map((v) => v[0])), minZ: Math.min(...c.map((v) => v[1])), maxZ: Math.max(...c.map((v) => v[1])) };
        }).filter((b) => b.maxX - b.minX < 40 && b.maxZ - b.minZ < 40).slice(0, 200);
        // context.walk (the walking map, ./navmesh.mjs) goes round buildings, fences, walls and water for people and animals
        if (context.walk && m.kind !== 'vehicle' && m.kind !== 'crowd') {
          const way = context.walk(w, leg);
          leg = way.points; needsWalkMap ||= way.needsMap;
          if (way.note && !notes.includes(way.note)) notes.push(way.note);
        } else if (m.kind === 'vehicle') {   // on the roads when there are roads (./drive.mjs)
          const way = driveLeg(w, leg[0], leg[1], boxes.map((b, k) => ({ id: `solid-${k}`, poly: [[b.minX, b.minZ], [b.maxX, b.minZ], [b.maxX, b.maxZ], [b.minX, b.maxZ]] })));
          leg = way.points;
          if (way.blocked && !notes.includes('Something may be in the way of the path.')) notes.push('Something may be in the way of the path.');
        } else try { leg = rerouteAroundBoxes(leg, boxes, { margin: 0.3 }); } catch { notes.push('Something may be in the way of the path.'); }
        points.push(...leg.slice(1).map((v) => v.map(r3)));
      }
      if (points.length < 2) throw new Refuse(`${shownName(m)} is already there.`);
      if (points.some((v) => v.some((n) => Math.abs(n) > MAX_COORD))) throw new Refuse('That is outside the world.');
      let total = 0;
      for (let j = 1; j < points.length; j++) total += len(sub(points[j], points[j - 1]));
      let speed = PACES[it.pace] ?? PACES.walk;
      if (it.seconds !== undefined) {
        if (!isNum(it.seconds) || it.seconds <= 0 || it.seconds > MAX_DURATION) throw new Refuse('Say how many seconds, for example "in 6 seconds".');
        speed = Math.min(MAX_SPEED, Math.max(0.01, r3(total / it.seconds)));
      } else if (keep) speed = old.speed;
      if (old) run(clearRouteOps(w, m.id));
      for (const p of points) run(addWaypointOps(w, m.id, p));
      const start = keep ? (old.start ?? 0) : wait;
      run(setSpeedOps(w, m.id, speed, start));
      const secs = total / speed;
      const verb = { walk: 'walks', run: 'runs', jog: 'jogs', stroll: 'strolls', sneak: 'sneaks', sprint: 'sprints', drive: 'drives' }[it.pace] ?? 'walks';
      const towards = it.to.every((g) => g && g.dir) ? goals.map((g) => g.label).join(', then ') : `${total.toFixed(1)} m to ${goals.map((g) => g.label).join(', then ')}`;
      notes.push(`${shownName(m)} ${verb} ${towards} in ${secs.toFixed(1)} s${start ? `, setting off at ${r3(start)} s` : ''}${old && !keep ? ' (this replaces the old path)' : ''}.`);
      if (start + secs > previewDuration(w) + 0.05) notes.push(`The clip is ${previewDuration(w)} s long, so it ends before they arrive.`);
    };

    // ---- cameras ----
    const entry = (id) => buildCastPlan(w).find((e) => e.id === id);
    const at2 = (e, t) => { const p = poseAt(e, t).position; return [p[0], p[2]]; };
    const addCam = (title, keys, interpolation) => {
      const { id, ops: o } = addCameraOps(w, { position: keys[0].position, target: keys[0].target });
      o[0].name = `${o[0].name}: ${title}`.slice(0, 60);
      o[0].keyframes = keys.map((k) => ({ t: k.t, position: k.position.map(r3), target: k.target.map(r3), focalLength: k.focalLength }));
      o[0].focalLength = keys[0].focalLength;
      if (interpolation) o[0].interpolation = interpolation;
      run(o);
      return id;
    };
    const still = (title, position, target, mm) => addCam(title, [{ t: 0, position, target, focalLength: mm }]);
    // the side of the line between two people that the cameras stay on (the 180 degree rule)
    const sideOfLine = (a, b, type) => {
      const u = unit(sub(b, a)), n = [-u[1], u[0]], mid = add(a, sub(b, a), 0.5), d = len(sub(b, a));
      for (const c of cameraList(w)) {   // a camera already filming them fixes the side
        const k = c.keyframes[0];
        if (!k || len(sub([k.target[0], k.target[2]], mid)) > d / 2 + 0.6) continue;
        const s = (k.position[0] - mid[0]) * n[0] + (k.position[2] - mid[1]) * n[1];
        if (Math.abs(s) > 0.3) return Math.sign(s);
      }
      const boxes = solids(w);
      const score = (sg) => blocked(boxes, [mid[0] + n[0] * sg * 3.5, 1.6, mid[1] + n[1] * sg * 3.5], [mid[0], 1, mid[1]]) * 10 - (n[1] * sg);   // ties: the front of the world
      return score(1) <= score(-1) ? 1 : -1;
    };

    const pair = (refs, i) => {
      const all = people(w).filter((m) => m.kind === 'person');
      if (refs.length === 1 && typeof refs[0] === 'object' && refs[0].pair) refs = refs[0].pair;
      if (!refs.length || (refs.length === 1 && GROUP.test(String(refs[0]).toLowerCase()))) {
        if (all.length === 2) return all;
        if (all.length < 2) throw new Refuse(`A shot of two people needs two people in the scene. There ${all.length ? 'is one' : 'are none'} now; add ${2 - all.length} in the Shoot panel.`);
        const list = [];
        const had = all.find((m) => m.id === last);
        for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) if (!had || all[a] === had || all[b] === had) list.push({ label: `${shownName(all[a])} and ${shownName(all[b])}`, value: { pair: [all[a].id, all[b].id] } });
        throw new Ask('Which two people?', list, [i, 'of']);
      }
      return refs.map((r, j) => person(r, [i, 'of', j]));
    };

    const shots = (it, i) => {
      let types = Array.isArray(it.shots) ? it.shots.filter((t) => t === 'reverse' || Object.hasOwn(SHOT_TYPES, t)) : [];
      const count = it.count ?? (types.length || 1);
      if (!Number.isInteger(count) || count < 1 || count > MAX_SHOTS) throw new Refuse(`The director makes 1 to ${MAX_SHOTS} shots at a time.`);
      if (it.mm !== undefined && !(isNum(it.mm) && it.mm >= 8 && it.mm <= 400)) throw new Refuse('A lens is 8 to 400 mm.');
      const refs = Array.isArray(it.of) ? it.of : [];
      // the lens: what was said, else the default of this kind of world (./filmworld.mjs), else the shot's own
      const fw = filmWorld(w), used = new Set();
      const lensOf = (type) => { if (it.mm !== undefined) return it.mm; const own = fw?.lens[type]; if (own !== undefined) used.add(`${own} mm`); return own; };
      const all = people(w).filter((m) => m.kind === 'person');
      const group = refs.length === 1 && (typeof refs[0] === 'object' || GROUP.test(String(refs[0]).toLowerCase()));
      const needTwo = group || refs.length > 1 || types.includes('reverse') || types.includes('two') || (!refs.length && all.length >= 2);
      let subs;
      if (needTwo) {
        subs = pair(refs, i);
        if (subs.length === 1) subs = [subs[0], ...all.filter((m) => m !== subs[0])].slice(0, 2);
        if (subs.length < 2) throw new Refuse('A shot of two people needs two people in the scene. Add another person in the Shoot panel first.');
      } else subs = refs.length ? [person(refs[0], [i, 'of', 0])] : all.length === 1 ? all : null;
      if (!subs) throw new Refuse('There is nobody to film yet. Add a person in the Shoot panel first.');
      let two = subs.length > 1;
      if (!types.length) types = two ? [['wide'], ['mcu', 'reverse'], ['mcu', 'reverse', 'wide'], ['mcu', 'reverse', 'wide', 'two']][count - 1] : [['mcu'], ['wide', 'close'], ['wide', 'medium', 'close'], ['wide', 'medium', 'mcu', 'close']][count - 1];
      const t = it.atEnd ? MAX_DURATION : 0;
      // one person with somebody next to them is filmed from that side, as in a conversation, so that a reverse shot matches
      const named = [...subs];
      if (!two && types.every((x) => ['mcu', 'close', 'medium'].includes(x))) {
        const me = at2(entry(subs[0].id), t);
        const partner = all.filter((m) => m !== subs[0]).map((m) => ({ m, d: len(sub(at2(entry(m.id), t), me)) })).filter((x) => x.d >= 0.3 && x.d <= 4).sort((x, y) => x.d - y.d)[0];
        if (partner) { subs = [subs[0], partner.m]; two = true; }
      }
      const [A, B] = [entry(subs[0].id), two ? entry(subs[1].id) : null];
      const a = at2(A, t), b = B ? at2(B, t) : null;
      const HA = heightOf(A), HB = B ? heightOf(B) : 0;
      if (two && len(sub(b, a)) < 0.3) {
        // people added one after another often stand on the same spot: offer to stand them face to face (never done without a yes)
        const why = `${shownName(subs[0])} and ${shownName(subs[1])} are standing in the same spot.`;
        if (it.apart !== true || A.route || B.route) {
          if (A.route || B.route) throw new Refuse(`${why} Move one of them first, then ask again.`);
          throw new Ask(`${why} Stand them 1.5 metres apart, face to face?`, [{ label: 'Yes, stand them apart', value: true }, { label: 'No, leave them', value: null }], [i, 'apart']);
        }
        run([{ op: 'set_cast', id: subs[0].id, heading: 90 }, { op: 'set_cast', id: subs[1].id, position: [r3(a[0] + 1.5), subs[1].position[1], r3(a[1])], heading: 270 }]);
        notes.push(`Stood ${shownName(subs[1])} 1.5 m from ${shownName(subs[0])}.`);
        return shots(it, i);
      }
      const made = [];
      let lastSingle = null;
      if (two) {
        const u = unit(sub(b, a)), d = len(sub(b, a)), side = sideOfLine(a, b), n = [-u[1] * side, u[0] * side], mid = add(a, u, d / 2);
        // the camera for one person looks from the other person's side; the reverse is its mirror across the middle of the line
        const single = (type, first) => {
          const me = first ? a : b, H = first ? HA : HB, toOther = first ? u : [-u[0], -u[1]], spec = SHOT_TYPES[type];
          const angle = Math.max(ANGLE, Math.asin(Math.min(0.87, 0.5 / d)));   // far enough round that the other person is not in the way
          const dist = distanceFor(type, (HA + HB) / 2, lensOf(type));
          const p = add(add(me, toOther, dist * Math.cos(angle)), n, dist * Math.sin(angle));
          return still(`${shownName(subs[first ? 0 : 1])} ${spec.label}`, [p[0], EYE * ((HA + HB) / 2), p[1]], [me[0], spec.aim * H, me[1]], lensOf(type) ?? spec.mm);
        };
        for (const type of types) {
          if (type === 'reverse') { const base = lastSingle ?? { type: 'mcu', first: true }; if (!lastSingle) made.push(single('mcu', true)); made.push(single(base.type, !base.first)); lastSingle = { type: base.type, first: !base.first }; continue; }
          if (type === 'wide' || type === 'two') {
            const spec = SHOT_TYPES[type], mm = lensOf(type) ?? spec.mm, H = Math.max(HA, HB);
            const hfov = (fovDegrees(SENSOR_36, mm) * Math.PI) / 180, vfov = (fovDegrees(SENSOR_36 / (16 / 9), mm) * Math.PI) / 180;
            const dist = Math.max((d + (type === 'wide' ? 2.5 : 1)) / 2 / Math.tan(hfov / 2), (spec.frame * H) / 2 / Math.tan(vfov / 2));
            const p = add(mid, n, dist);
            made.push(still(`${shownName(subs[0])} and ${shownName(subs[1])}, ${spec.label}`, [p[0], type === 'wide' ? 1.7 : EYE * H, p[1]], [mid[0], spec.aim * H, mid[1]], mm));
            continue;
          }
          const first = lastSingle && lastSingle.type === type ? !lastSingle.first : true;
          made.push(single(type, first)); lastSingle = { type, first };
        }
        last = subs[0].id;
      } else {
        const m = subs[0], h = (poseAt(A, t).heading * Math.PI) / 180, boxes = solids(w);
        let k = 0;
        for (const type of types) {
          const spec = SHOT_TYPES[type] ?? SHOT_TYPES.mcu;
          const dist = distanceFor(type, HA, lensOf(type));
          let best = null;
          for (const off of [[25, -25, 0][k % 3], -30, 45, -70, 90, -90, 150]) {
            const g = h + (off * Math.PI) / 180, p = add(a, [Math.sin(g), Math.cos(g)], dist);
            const score = blocked(boxes, [p[0], EYE * HA, p[1]], [a[0], spec.aim * HA, a[1]]);
            if (!best || score < best.score) best = { p, score };
            if (!score) break;
          }
          k++;
          made.push(still(`${shownName(m)} ${spec.label}`, [best.p[0], type === 'wide' ? 1.7 : EYE * HA, best.p[1]], [a[0], spec.aim * HA, a[1]], lensOf(type) ?? spec.mm));
        }
        last = m.id;
      }
      const names = named.map(shownName).join(' and ');
      notes.push(`Added ${made.length} camera${made.length === 1 ? '' : 's'} on ${names}: ${made.map((id) => cameraList(w).find((c) => c.id === id).name).join('; ')}.`);
      if (used.size) notes.push(`Used ${[...used].join(' and ')}, the default for “${fw.name}”. Say a lens, such as “50 mm”, to change it.`);
      if (subs.some((m) => routeOf(w, m.id))) notes.push(`They are framed where they are at the ${it.atEnd ? 'end' : 'start'} of the clip.`);
      const boxes = solids(w);
      if (made.some((id) => { const k = cameraList(w).find((c) => c.id === id).keyframes[0]; return blocked(boxes, k.position, k.target); })) notes.push('Something may block one of the views, so check it in the preview.');
      cutsFor(made);
    };
    // a new scene has no cut list, so Record would have nothing to show: the new cameras share the clip. An existing cut list is left alone.
    const cutsFor = (ids, seconds) => {
      const layer = w.layers.shoot;
      if (layer.cuts?.length) return void notes.push('Your cut list is unchanged.');
      const total = Math.min(MAX_DURATION, Math.max(layer.duration ?? 10, seconds ?? 0));
      const fps = layer.fps ?? 24;
      const edge = (k) => (k === ids.length ? r3(total) : r3(Math.round((total * k * fps) / ids.length) / fps));
      run([{ op: 'set_cut_list', cuts: ids.map((camera, k) => ({ camera, start: edge(k), end: edge(k + 1) })), duration: r3(total) }]);
    };

    const follow = (it, i) => {
      const m = person(it.who, [i, 'who']);
      last = m.id;
      const type = Object.hasOwn(SHOT_TYPES, it.shot) && it.shot !== 'two' ? it.shot : 'medium';
      const fw = filmWorld(w);
      const spec = SHOT_TYPES[type], mm = it.mm ?? fw?.lens[type] ?? spec.mm, mode = fw && fw.feel !== 'tripod' ? { mode: fw.feel } : {};
      if (!(isNum(mm) && mm >= 8 && mm <= 400)) throw new Refuse('A lens is 8 to 400 mm.');
      const e = entry(m.id), H = m.kind === 'person' ? heightOf(e) : (e.height ?? FIGURE_HEIGHT) * e.scale;
      const times = [0];
      let dir;
      if (e.route) {
        let t = 0;
        const pts = e.route.points;
        for (let j = 1; j < pts.length; j++) { t += len(sub(pts[j], pts[j - 1])) / e.route.speed; const v = r3(Math.min(t, MAX_DURATION)); if (v > times[times.length - 1]) times.push(v); }
        dir = unit(sub(pts[pts.length - 1], pts[0]));
      } else { const h = (poseAt(e, 0).heading * Math.PI) / 180; dir = [-Math.sin(h), -Math.cos(h)]; }
      const total = times[times.length - 1];
      const boxes = solids(w);
      const samples = [...Array(9).keys()].map((k) => r3((total * k) / 8));
      const still = e.route ? '' : ` They have no path yet, so the camera holds still until they are given one.`;
      let id;
      if (m.kind !== 'crowd') {
        // the camera feel's own follow (camrig.mjs): it keeps following when the path changes, and the Camera panel shows it
        const size = { wide: 'wide', medium: 'medium', mcu: 'closeup', close: 'closeup' }[type];
        const probe = (side) => ({ sensorWidth: SENSOR_36, aspect: 16 / 9, interpolation: 'linear', keyframes: [{ t: 0, position: [0, 0, 0], target: [0, 0, 1], focalLength: mm }], rig: { follow: m.id, size, side } });
        let best = null;
        for (const side of ['front', 'left', 'right', 'behind'].includes(it.side) ? [it.side] : ['behind', 'right', 'left']) {
          const score = samples.reduce((n, t) => { const p = rigPose(probe(side), w, t); return n + blocked(boxes, p.position, p.target); }, 0);
          if (!best || score < best.score) best = { side, score };
          if (!score) break;
        }
        const p = rigPose(probe(best.side), w, 0);
        const title = `follow ${shownName(m)}, ${spec.label}`;
        id = addCam(title, [{ t: 0, position: p.position, target: p.target, focalLength: mm }]);
        later([{ op: 'set_rig', id, rig: { follow: m.id, size, side: best.side, ...mode } }], 'Following cameras');
        if (mode.mode) notes.push(`It is ${mode.mode === 'handheld' ? 'hand held' : 'smooth'}, the default for “${fw.name}”.`);
        notes.push(`Added a ${spec.label} camera that follows ${shownName(m)} from ${best.side === 'behind' ? 'behind' : `the ${best.side}`}.${still}`);
        if (best.score) notes.push('Something may block the view, so check it in the preview.');
      } else {
        // a crowd: the same move written as keyframes
        const dist = distanceFor(type, H, it.mm ?? fw?.lens[type]) * 2.5;
        const keys = times.map((t) => { const p = at2(e, t), c = add(p, dir, -dist); return { t, position: [c[0], EYE * H * 1.3, c[1]], target: [p[0], spec.aim * H, p[1]], focalLength: mm }; });
        id = addCam(`follow ${shownName(m)}, ${spec.label}`, keys, 'linear');
        notes.push(`Added a camera that follows ${shownName(m)}.${still}`);
      }
      cutsFor([id], total);
    };

    const cameraRef = (ref) => {
      const cams = cameraList(w);
      if (!cams.length) throw new Refuse('There is no camera yet. Ask for a shot first.');
      const word = norm(ref ?? '');
      const n = /(?:camera|cam) ?(\d+)/.exec(word);
      if (n) {
        const c = cams.find((x) => x.id === `cam-${n[1]}`) ?? cams.find((x) => new RegExp(`^camera ${n[1]}\\b`, 'i').test(x.name)) ?? cams[Number(n[1]) - 1];
        if (!c) throw new Refuse(`There is no camera ${n[1]}.`);
        return c;
      }
      const byName = cams.find((x) => x.id === ref || norm(x.name) === word);
      if (byName) return byName;
      return cams.find((x) => x.id === context.selected) ?? cams[cams.length - 1];
    };

    const reverse = (it) => {
      const c = cameraRef(it.camera);
      const k0 = c.keyframes[0];
      if (!k0) throw new Refuse(`${c.name} has no keyframe yet.`);
      const plan = buildCastPlan(w).filter((e) => e.kind === 'person');
      if (plan.length < 2) throw new Refuse('A reverse shot needs two people in the scene.');
      const t = [k0.target[0], k0.target[2]];
      const byNear = (p) => [...plan].sort((x, y) => len(sub(at2(x, k0.t), p)) - len(sub(at2(y, k0.t), p)));
      const A = byNear(t)[0];
      const B = byNear(at2(A, k0.t)).find((e) => e !== A);
      const a = at2(A, k0.t), b = at2(B, k0.t), d = len(sub(b, a));
      if (d < 0.3) throw new Refuse(`${A.name} and ${B.name} are standing in the same spot. Move one of them first.`);
      const u = unit(sub(b, a)), mid = add(a, u, d / 2), rise = heightOf(B) - heightOf(A);
      const toB = len(sub(t, a)) <= len(sub(t, b));
      // mirrored across the middle of the line between the two people: the other end, the same side of the line
      const flip = (p) => { const along = (p[0] - mid[0]) * u[0] + (p[2] - mid[1]) * u[1]; return [p[0] - 2 * along * u[0], p[1], p[2] - 2 * along * u[1]]; };
      const keys = c.keyframes.map((k) => {
        const position = flip(k.position), target = flip(k.target);
        target[1] += (toB ? rise : -rise) * 0.8;
        return { t: k.t, position, target, focalLength: k.focalLength };
      });
      if (len([keys[0].target[0] - k0.target[0], keys[0].target[2] - k0.target[2]]) < 0.25) throw new Refuse(`${c.name} looks at both of them from the middle, so its reverse would be the same picture. Name a camera on one person.`);
      const title = `reverse of ${c.name.replace(/:.*$/, '')}`;
      const id = addCam(title, keys, c.interpolation);
      if (c.rig && !c.rig.follow) later([{ op: 'set_rig', id, rig: { ...c.rig } }], 'Camera feel changes');   // the same handheld or gimbal feel
      notes.push(`Added ${cameraList(w).find((x) => x.id === id).name}: it looks at ${(toB ? B : A).name} from the same side of the line.`);
      cutsFor([id]);
    };

    const later = (batch, what) => {
      try { run(batch, { internal: true }); internal = true; } catch (e) { throw new Refuse(/not built yet/.test(e.message) ? `${what} are not built yet.` : `${what} could not be saved: ${e.message}`); }
    };

    // ---- effects: where the words point. A place nobody can find is never invented: the effect goes to the middle of the view and says so. ----
    const groundY = (x, z) => {
      const t = w.layers.ground.items.find((g) => g.id === TERRAIN_ID && g.kind === TERRAIN_KIND && !validateTerrain(g));
      if (!t) return 0;
      const [ox, oy, oz] = t.position ?? [0, 0, 0];
      return r3(oy + sampleHeight(t, x - ox, z - oz));
    };
    const duplicate = (it, i) => {
      const word = String(it.what ?? '').trim();
      let pick;
      if (ITSELF.test(word) || word === context.selected) {
        pick = context.selected ? copyHits(w, context.selected)[0] : null;
        if (!pick) throw new Refuse('Click the thing you want copied first, or name it: “duplicate the bench”.');
      } else {
        const hits = copyHits(w, word);
        if (!hits.length) throw new Refuse(`There is nothing called “${word}” that can be copied.`);
        pick = hits.length === 1 ? hits[0] : hits.find((h) => h.id === context.selected);
        if (!pick) throw new Ask(`Which “${word}” should be copied?`, hits.map((h) => ({ label: h.at ? `${h.label} (${whereWords(h.at)})` : h.label, value: h.id })), [i, 'what']);
      }
      const plan = planCopy(w, pick.layer, pick.id);
      if (plan.error) throw new Refuse(plan.error);
      later([plan.op], 'Copies');
      select = { layer: plan.layer, id: plan.id };
      notes.push(plan.message);
    };

    const effect = (it) => {
      const def = effectDef(it.effect);
      if (!def) throw new Refuse('There is no effect of that kind.');
      const centre = context.centre ? [context.centre.x, context.centre.z] : [0, 0];
      const near = (list) => [...list].sort((a, b) => len(sub(a.at, centre)) - len(sub(b.at, centre)))[0];
      const prep = it.prep ?? 'by', on = /^(?:on|on top of|above|over)$/.test(prep), inside = /^(?:in|inside|from|at|under)$/.test(prep);
      let spot = null, where = '';
      // "the middle of the house" means inside the house
      const word = bare(it.place ?? '').replace(/^(?:very )?(?:middle|centre|center) of (?!(?:the |a |my )?(?:view|world|scene|map|screen|village|town|place|yard|garden|square)$)(?:the |a |my )?/, '');
      const top = /^(?:chimney|roof)(?: of (?:the |a )?(.+))?$/.exec(word);
      const pronoun = /^(?:here|there|it|this|that|the selected (?:object|thing|one))$/.test(word);
      const person = !top && word ? (pronoun ? w.layers.cast.items.find((c) => c.id === context.selected && c.position) : findPeople(w, word)[0]) : null;
      let thing = null;
      if (top) {
        const list = top[1] ? findPlaces(w, top[1]).hits : places(w).filter((p) => p.layer === 'build' && /house|cabin|cottage|factory|building|hut|barn/.test(`${p.item.kind} ${p.label}`));
        thing = near(list.length || top[1] ? list : places(w).filter((p) => p.layer === 'build' && p.box.h >= 2.5));
        if (thing) { spot = [thing.at[0], (thing.item.position[1] ?? 0) + thing.box.h, thing.at[1]]; where = `on top of the ${thing.label}`; }
      } else if (pronoun && context.selected) {
        thing = places(w).find((p) => p.id === context.selected) ?? null;
      }
      if (!spot && person) {
        const h = ((person.heading ?? 0) * Math.PI) / 180, [x, , z] = person.position, y = standY(shapedGround(w), person.position);
        const ahead = (d) => [r3(x + Math.sin(h) * d), r3(z + Math.cos(h) * d)];
        if (it.effect === 'sparks') { const [px, pz] = ahead(0.6); spot = [px, y + 1, pz]; }
        else if (person.kind === 'vehicle') spot = it.effect.includes('explosion') ? [x, y + 0.6, z] : [r3(x + 2), y, z];
        else if (inside || it.effect === 'sparkle') spot = [x, y, z];
        else { const [px, pz] = ahead(1.4); spot = [px, y, pz]; }
        where = `${person.kind === 'vehicle' || !inside ? 'by' : 'at'} ${shownName(person)}`;
      }
      const middle = /^(?:very )?(?:middle|centre|center)(?: of (?:the |my )?(?:view|world|scene|map|screen|village|town|place|yard|garden|square))?$/.test(word);
      if (!spot && !thing && word && !middle) thing = near(findPlaces(w, word).hits) ?? null;
      if (!spot && thing) {
        const { x0, x1, z0, z1, h } = thing.box, y = thing.item.position[1] ?? 0, gap = 0.5 + 0.5 * (it.size ?? 1);
        let local, up = 0;
        if (on) { local = [(x0 + x1) / 2, (z0 + z1) / 2]; up = h + (prep === 'above' || prep === 'over' ? 0.6 : 0); }
        else if (it.effect === 'sparks') { local = [(x0 + x1) / 2, z1 + 0.15]; up = Math.min(1.1, h); }
        else if (inside) { local = [(x0 + x1) / 2, (z0 + z1) / 2]; up = it.effect.includes('explosion') ? Math.min(0.5, h / 2) : it.effect === 'fireflies' || it.effect === 'leaves' ? 0 : Math.min(h, 1.2); }
        else local = prep === 'behind' ? [(x0 + x1) / 2, z0 - gap] : [(x0 + x1) / 2, z1 + gap];
        const off = turn(local, thing.rot);
        spot = [thing.at[0] + off[0], y + up, thing.at[1] + off[1]];
        where = `${on ? 'on' : inside ? prep : prep === 'behind' ? 'behind' : 'beside'} the ${thing.label}`;
      }
      if (!spot) {
        // the middle of the view is a choice nobody pointed at, so it is never inside a building
        const free = openSpot(w, centre, 0.4 + 0.3 * (it.size ?? 1), context.viewFrom);
        spot = [free.at[0], groundY(...free.at), free.at[1]];
        where = word && !middle ? `in the middle of your view, because I could not find “${word}”` : 'in the middle of your view';
        if (free.moved) where += `, just outside the ${free.moved} so it is not inside`;
      }
      const extra = {};
      for (const k of ['size', 'start', 'length', 'loop', 'file']) if (it[k] !== undefined) extra[k] = it[k];
      later([addEffectOp(w, it.effect, spot, extra)], 'Effects');
      notes.push(`Added ${def.phrase} ${where}${it.start ? `, starting after ${it.start} seconds` : ''}.`);
    };

    // change or remove effects that are already there; a named place picks the one nearest to it
    const effectEdit = (it) => {
      let found = effectItems(w).filter((x) => !it.ids || it.ids.includes(x.effect));
      if (!found.length) throw new Refuse(it.ids ? `There is no ${it.noun} effect in this world to change.` : 'There are no effects in this world to change.');
      if (it.place) {
        const person = findPeople(w, it.place)[0];
        const spots = person ? [[person.position[0], person.position[2]]] : findPlaces(w, it.place).hits.map((p) => p.at);
        if (!spots.length) throw new Refuse(`I could not find “${it.place}”, so no effect was changed.`);
        const gap = (x) => Math.min(...spots.map((s) => len(sub([x.position[0], x.position[2]], s))));
        found = [[...found].sort((a, b) => gap(a) - gap(b))[0]];
      }
      const names = [...new Set(found.map((x) => effectName(x).toLowerCase()))];
      const many = found.length > 1;
      const what = !many ? `the ${names[0]}` : names.length === 1 ? `all ${found.length} ${names[0]} effects` : `all ${found.length} effects`;
      const within = (v, lo, hi) => Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100;
      const patch = (x) => (it.change === 'size' ? { size: within(x.size * it.factor, SIZE_MIN, SIZE_MAX) }
        : it.change === 'length' ? { length: within(it.seconds, LENGTH_MIN, TIME_MAX) }
          : it.change === 'longer' ? { length: within(x.length * it.factor, LENGTH_MIN, TIME_MAX) }
            : it.change === 'start' ? { start: within(it.seconds, 0, TIME_MAX) } : { loop: it.loop });
      if (it.change === 'remove') {
        later(found.map((x) => ({ op: 'remove_effect', id: x.id })), 'Effects');
        return void notes.push(`Removed ${what}. Undo brings ${many ? 'them' : 'it'} back.`);
      }
      const changed = found.map((x) => ({ x, p: patch(x) })).filter(({ x, p }) => Object.entries(p).some(([k, v]) => x[k] !== v));
      if (!changed.length) throw new Refuse(it.change === 'size' ? `${what[0].toUpperCase()}${what.slice(1)} cannot get any ${it.factor > 1 ? 'bigger' : 'smaller'}.` : `${what[0].toUpperCase()}${what.slice(1)} is already like that.`);
      later(changed.map(({ x, p }) => ({ op: 'set_effect', id: x.id, ...p })), 'Effects');
      const v = (one, more) => (many ? more : one);
      const said = it.change === 'size' ? `Made ${what} ${it.factor > 1 ? 'bigger' : 'smaller'}` : it.change === 'start' ? `${what} now ${v('starts', 'start')} after ${it.seconds} seconds`
        : it.change === 'loop' ? `${what} now ${it.loop ? v('keeps going', 'keep going') : v('happens once', 'happen once')}` : `${what} now ${v('lasts', 'last')} ${it.change === 'length' ? `${changed[0].p.length} seconds` : it.factor > 1 ? 'longer' : 'a shorter time'}`;
      notes.push(`${said[0].toUpperCase()}${said.slice(1)}. Undo reverses it.`);
    };

    const dig = (it) => {
      const r = compileDig(w, it, { centre: context.centre ? [context.centre.x, context.centre.z] : [0, 0], viewFrom: context.viewFrom ? [context.viewFrom.x ?? context.viewFrom[0], context.viewFrom.z ?? context.viewFrom[2]] : null,
        find: (ref) => findPlaces(w, ref).hits.filter((p) => !isDigItem(p.item)) });
      if (r.error) throw new Refuse(r.error);
      later(r.ops, 'Rock blocks');
      notes.push(r.message);
    };

    const trees = (it) => {
      const r = compileTrees(w, it, { find: (word) => findPlaces(w, word).hits, all: places(w), selected: context.selected, centre: context.centre ? [context.centre.x, context.centre.z] : [0, 0], groundY });
      if (!r.ok) throw new Refuse(r.message);
      if (r.internal) later(r.ops, 'Trees'); else run(r.ops);
      notes.push(r.message);
    };

    const water = (it) => {
      const r = compileWater(w, it, { find: (word) => findPlaces(w, word).hits, all: places(w), selected: context.selected, centre: context.centre ? [context.centre.x, context.centre.z] : [0, 0], groundY });
      if (!r.ok) throw new Refuse(r.message);
      run(r.ops);
      notes.push(r.message);
    };

    intents.forEach((it, i) => {
      if (!it || typeof it !== 'object') throw new Refuse('The director could not read that request.');
      if (it.do === 'move') move(it, i);
      else if (it.do === 'shots') shots(it, i);
      else if (it.do === 'follow') follow(it, i);
      else if (it.do === 'reverse') reverse(it);
      else if (it.do === 'fall') {
        const r = compileFall(w, it, context, FIND);
        if (r.error) throw new Refuse(r.error);
        later(r.ops, 'Falling things');
        notes.push(r.message);
      }
      else if (it.do === 'dress') {
        const r = compileLook(w, it, context, FIND);
        if (r.error) throw new Refuse(r.error);
        later(r.ops, 'Clothes and hair');
        notes.push(r.message);
      }
      else if (it.do === 'sway') {
        const r = compileSway(w, it, context, FIND);
        if (r.error) throw new Refuse(r.error);
        later(r.ops, 'Sway settings');
        notes.push(r.message);
      }
      else if (it.do === 'effect') effect(it);
      else if (it.do === 'duplicate') duplicate(it, i);
      else if (it.do === 'effect_edit') effectEdit(it);
      else if (it.do === 'look' && (it.rays !== undefined || it.raysAtLeast !== undefined || it.raysStep !== undefined)) {
        const was = raysOf(w), rays = it.rays ?? (it.raysAtLeast === undefined ? Math.round(Math.min(1, Math.max(0, was + it.raysStep)) * 100) / 100 : Math.max(was, it.raysAtLeast));
        later([{ op: 'set_finish', rays }], 'Look settings');
        const plain = finishOf(w).style === 'plain' ? ' They do not show with the plain look.' : '';
        notes.push((rays === 0 ? 'Look: sun rays off. Undo takes it back.' : `Look: sun rays ${rays > was ? 'stronger' : rays < was ? 'softer' : 'on'}. They show when you face a low sun. Undo takes it back.`) + plain);
      }
      else if (it.do === 'fronts') {
        if (!w.layers.build.items.some((x) => x.kind === 'extrusion')) throw new Refuse('There are no map buildings in the world yet. Load a real place in the Area panel first.');
        const on = it.on === true;
        if ((w.fronts !== false) === on) throw new Refuse(on ? 'The map buildings already show windows, doors and shops.' : 'The map buildings are already plain.');
        later([{ op: 'set_fronts', on }], 'Building fronts');
        notes.push(on ? 'The map buildings now show windows, doors and shops. They are our guess, not the real buildings.' : 'The map buildings are plain now, without windows, doors or shops.');
      }
      else if (it.do === 'lookcheck') {
        if (it.act !== 'fix') throw new Refuse('Open the Scene Builder to see the Look check.');
        const r = planFixes(w);
        if (!r.ops.length) throw new Refuse('The Look check found nothing it can fix here.');
        later(r.ops, 'Look check fixes');
        notes.push(fixedSentence(r.done));
      }
      else if (it.do === 'look') {
        const wear = it.wear ?? (it.wearStep === undefined ? undefined : Math.round(Math.min(1, Math.max(0, finishOf(w).wear + it.wearStep)) * 100) / 100);
        later([{ op: 'set_finish', ...(it.style ? { style: it.style } : {}), ...(wear === undefined ? {} : { wear }) }], 'Look settings');
        notes.push(it.style ? `Look: ${it.style}. Undo takes it back.`
          : `Look: surfaces set to ${wear === 0 ? 'brand new' : it.wearStep > 0 ? 'older' : 'newer'}. It shows on detailed surfaces. Undo takes it back.`);
      }
      else if (it.do === 'ground') {
        const all = places(w);
        const r = compileGround(w, it, { find: (word) => findPlaces(w, word).hits, all, selected: context.selected, centre: context.centre ? [context.centre.x, context.centre.z] : [0, 0] });
        if (!r.ok) throw new Refuse(r.message);
        run(r.ops);
        notes.push(r.message);
      }
      else if (it.do === 'dig') dig(it);
      else if (it.do === 'trees') trees(it);
      else if (it.do === 'water') water(it);
      else if (it.do === 'weather') {
        const { do: _, ...sky } = it;
        run([{ op: 'set_sky', ...sky }]);
        notes.push(weatherWords(w.sky) || 'The weather is now clear.');
      }
      else if (it.do === 'rename') {
        const m = person(it.who, [i, 'who']);
        const name = String(it.name ?? '').trim();
        if (!name || name.length > 60) throw new Refuse('A name is 1 to 60 characters.');
        run([{ op: 'set_cast', id: m.id, name }]);
        last = m.id;
        notes.push(`${shownName(m)} is now called ${name}.`);
      } else if (it.do === 'rig') {
        const c = cameraRef(it.camera);
        if (it.mode !== undefined && !['tripod', 'handheld', 'gimbal'].includes(it.mode)) throw new Refuse('Camera feel is tripod, handheld or gimbal.');
        if (it.mode === undefined && it.follow === undefined) throw new Refuse('Camera feel is tripod, handheld or gimbal.');
        const who = it.follow === undefined ? null : person(it.follow, [i, 'follow']);
        later([{ op: 'set_rig', id: c.id, rig: { ...(c.rig ?? {}), ...(it.mode ? { mode: it.mode } : {}), ...(who ? { follow: who.id } : {}) } }], 'Camera feel changes');
        notes.push(`${c.name} ${who ? `now follows ${shownName(who)}` : `is now ${it.mode}`}.`);
      } else if (it.do === 'act') {
        const m = person(it.who, [i, 'who']);
        const text = String(it.text ?? '').trim().slice(0, 200);
        const start = it.start ?? 0, end = it.end ?? Math.min(previewDuration(w), start + 3);
        later([addActionOp(w, m.id, { start, end, text })], 'Written actions');
        last = m.id;
        notes.push(`${shownName(m)}: “${text}” from ${start} to ${end} s.`);
        // words that name a ready-made movement ("sits down") also move the body: after the walk, when they are still walking then
        const moving = findMovement(text), who = w.layers.cast.items.find((c) => c.id === m.id);
        if (moving && who.kind === 'person' && (who.acts?.length ?? 0) < MAX_ACTS) {
          const e = buildCastPlan(w).find((c) => c.id === m.id);
          let at = start;
          if (e.route && it.start === undefined) { let len = 0; for (let n = 1; n < e.route.points.length; n++) len += Math.hypot(e.route.points[n][0] - e.route.points[n - 1][0], e.route.points[n][1] - e.route.points[n - 1][1]); at = Math.ceil(((e.route.start ?? 0) + len / e.route.speed) * 100) / 100; }
          const seat = SITS.includes(moving.id) && !onFloor(text) ? sitOps(w, m.id, { from: at, word: seatNamed(text), loose: seatLoose(text), walk: context.walk, boxes: thingBoxes }, moving.id) : null;
          if (seat?.problem) throw new Refuse(seat.problem);
          if (seat) {
            const way = seat.ops.filter((o) => o.op !== 'act_person');
            if (way.length) run(way);
            later(seat.ops.filter((o) => o.op === 'act_person'), 'Movements');
            notes.push(`${shownName(m)} ${seatLine(seat)}.`);
          } else {
            later([actPersonOp(w, m.id, moving.id, at)], 'Movements');
            notes.push(`${shownName(m)} does “${moving.name}” from ${at} s.`);
          }
        }
      } else throw new Refuse('The director cannot do that yet. It makes paths, shots, follow cameras and reverse shots.');
    });
    if (!ops.length) return { ok: false, ops: [], message: 'Nothing to change.' };
    // the brief's Keep list wins over whatever was asked: the refused part is left out, and the notes about it are not repeated as if done
    const guard = guardKeep(world, ops);
    if (guard.kept.length && !guard.ops.length) return { ok: false, ops: [], message: guard.line };
    return { ok: true, ops: guard.ops, message: guard.kept.length ? `${guard.line} The other changes were made.` : notes.join(' '), ...(guard.kept.length ? { note: guard.line } : {}), last, internal, ...(needsWalkMap ? { needsWalkMap } : {}), ...(select && !guard.kept.length ? { select } : {}) };
  } catch (e) {
    if (e instanceof Ask) {
      if (e.ask.choices.length < 2) return { ok: false, ops: [], message: e.ask.question };
      return { ok: false, ops: [], message: e.ask.question, ask: e.ask };
    }
    if (e instanceof Refuse) return { ok: false, ops: [], message: e.message };
    return { ok: false, ops: [], message: `The director could not do that: ${e.message}` };
  }
}

// The intents with the picked choice put where the question was. Returns null for "leave it".
export function answer(intents, ask, value) {
  if (value === null) return null;
  const out = structuredClone(intents);
  const [i, field, j] = ask.path;
  if (field === 'of') {
    if (value && value.pair) out[i].of = [...value.pair];
    else { const list = out[i].of ?? []; list[j ?? 0] = value; out[i].of = list; }
  } else if (j !== undefined) out[i][field][j] = value;
  else out[i][field] = value;
  return out;
}

// ---- the model stage ----
const SYSTEM = `You direct a 3D scene. Turn the request into ONLY a JSON array of intents, no other text.
{"do":"move","who":ID,"to":[PLACE_ID or PERSON_ID or [x,z], ...],"pace":"walk|run|jog|stroll|sneak","seconds":n (optional),"start":s or "after":PERSON_ID (optional: wait until then)}
{"do":"shots","of":[ID] or [ID,ID],"shots":["mcu"|"reverse"|"wide"|"medium"|"close"|"two"] (max 4),"mm":lens (optional)}
{"do":"follow","who":ID,"shot":"wide|medium|close","side":"behind|front|left|right" (optional)}
{"do":"reverse","camera":ID}
{"do":"rig","camera":ID,"mode":"handheld|gimbal|tripod","follow":person ID (optional)}
{"do":"act","who":ID,"text":str,"start":s,"end":s}
{"do":"rename","who":ID,"name":str}
Use only ids listed below. x is right, z is towards the front, metres. If the request uses a name or place that is not listed, put the person's own words there instead of an id; never pick another one. If the request is not about movement, people or cameras, answer [].`;

export function directorPrompt(world) {
  const q = (s) => `"${String(s).replace(/["\n]/g, ' ').slice(0, 30)}"`;
  const xz = (x, z) => `${Math.round(x * 10) / 10},${Math.round(z * 10) / 10}`;
  const lines = [['People (id "name" role x,z):', people(world).map((m) => `${m.id} ${q(shownName(m))}${m.role ? ` ${q(m.role)}` : ''} ${xz(m.position[0], m.position[2])}`)],
    ['Cameras (id "name"):', cameraList(world).map((c) => `${c.id} ${q(c.name)}`)],
    ['Places (id "name" x,z):', places(world).map((p) => `${p.id} ${q(p.label)} ${xz(...p.at)}`)]];
  let text = SYSTEM + briefPromptText(world);   // the brief's Keep and Avoid come first; the lists below get the room that is left
  for (const [head, rows] of lines) {
    let block = `\n${head}`;
    for (const row of rows) { if (text.length + block.length + row.length + 2 > DIRECTOR_PROMPT_MAX) break; block += `\n${row}`; }
    if (text.length + block.length <= DIRECTOR_PROMPT_MAX) text += block;
  }
  return text;
}
const DO_NAMES = 'move, shots, follow, reverse, act, rename, rig, sway, effect, look, lookcheck, ground, dig, trees, water, weather, fall';
// Asks the model (complete(messages) -> text) for intents and compiles them; one retry with the reason when the reply cannot be read.
export async function askModel(sentence, world, complete, context = {}) {
  const messages = [{ role: 'system', content: directorPrompt(world) }, { role: 'user', content: String(sentence).slice(0, MAX_TEXT) }];
  let why = '';
  for (let n = 0; n < 2; n++) {
    let reply;
    try { reply = await complete(messages.map((m) => ({ ...m }))); } catch (e) { return { ok: false, ops: [], message: e?.friendly ? e.message : 'The director could not reach Syok AI. Please try again.' }; }
    let intents;
    try { intents = extractJson(reply); if (!Array.isArray(intents)) intents = intents?.intents ?? (intents?.do ? [intents] : null); if (!Array.isArray(intents)) throw new Error('not a JSON array'); } catch (e) {
      why = e.message;
      messages.push({ role: 'assistant', content: String(reply).slice(0, 800) }, { role: 'user', content: `That failed: ${why}. Error type: bad_value. Valid "do" names: ${DO_NAMES}. Answer with ONLY the JSON array.` });
      continue;
    }
    if (!intents.length) return { ok: false, ops: [], message: 'The director makes paths and shots. That request is not one of them.' };
    return { ...compileIntents(world, intents, context), intents };
  }
  return { ok: false, ops: [], message: `The director could not read the answer (${why}). Please try again.` };
}
