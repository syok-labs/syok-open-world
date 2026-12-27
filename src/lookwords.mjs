// Clothes, hair, hats and what somebody carries, set by a typed sentence with no model: "give Mei a red jacket", "make her hair blonde",
// "put a sun hat on Sam", "take off his backpack", "everyone wears blue shirts", "make Mei taller". parseLook returns one intent or null
// (the sentence is somebody else's); compileLook turns it into checked set_look operations, one Undo step. Pure.
import { castLooks, MIN_HEIGHT, MAX_HEIGHT } from './look.mjs';

export const COLOUR_WORDS = Object.freeze({
  red: '#d62828', orange: '#f77f00', yellow: '#ffd23f', green: '#2e9e44', teal: '#0f8b8d', turquoise: '#0f8b8d', cyan: '#00e5ff',
  'light blue': '#6ec6ff', 'sky blue': '#6ec6ff', 'dark blue': '#22304f', navy: '#22304f', blue: '#1d4ed8', purple: '#7b2cbf', violet: '#7b2cbf',
  pink: '#ff8fb3', white: '#f2f2f2', black: '#1c1c1c', 'dark brown': '#3b2415', 'light brown': '#a08050', brown: '#7f4f24', grey: '#8a8a8a', gray: '#8a8a8a',
  silver: '#a8a8a8', khaki: '#a08050', tan: '#a08050', beige: '#d0c8b6', cream: '#d0c8b6', maroon: '#8c2f39', gold: '#c8a165', blonde: '#d9b45a', blond: '#d9b45a', ginger: '#a4481f', auburn: '#7a3020',
});
const COLOUR = Object.keys(COLOUR_WORDS).sort((a, b) => b.length - a.length).join('|');
// what each word for a thing to wear changes: c is the colour (or undefined)
const top = (c) => (c ? { top: c } : null);
const low = (bottom) => (c) => ({ ...(bottom ? { bottom } : {}), ...(c ? { bottomColour: c } : {}) });
const head = (h) => (c) => ({ head: h, ...(c ? { headColour: c } : {}) });
const carry = (k) => () => ({ carry: k });
const THINGS = [
  [/^(?:t ?-?shirt|shirt|top|jacket|coat|blouse|sweater|jumper|hoodie|vest|cardigan)s?$/, top, 'top'],
  [/^(?:trousers|pants|jeans|shorts|slacks|leggings)$/, low('trousers'), 'bottom'],
  [/^skirts?$/, low('skirt'), 'bottom'], [/^sarongs?$/, low('sarong'), 'bottom'],
  [/^(?:dress|gown)(?:es|s)?$/, (c) => ({ bottom: 'skirt', ...(c ? { top: c, bottomColour: c } : {}) }), 'dress'],
  [/^(?:uniform|outfit|clothes|clothing)s?$/, (c) => (c ? { top: c, bottomColour: c } : null), 'clothes'],
  [/^long hair$/, head('long_hair'), 'hair'], [/^short hair$/, head('short_hair'), 'hair'], [/^(?:bun|hair in a bun)$/, head('bun'), 'hair'],
  [/^(?:big hair|afro|curly hair)$/, head('big_hair'), 'hair'], [/^(?:bald(?: head)?|shaved head|no hair)$/, () => ({ head: 'bald' }), 'hair'],
  [/^hair$/, null, 'hair'],
  [/^(?:sun ?hat|straw hat)s?$/, head('sun_hat'), 'hat'], [/^(?:round cap|songkok|skull ?cap|beanie)s?$/, head('round_cap'), 'hat'],
  [/^(?:head ?scarf|hijab|tudung|veil|head ?scarves)s?$/, head('headscarf'), 'hat'], [/^(?:cap|hat|baseball cap)s?$/, head('cap'), 'hat'],
  [/^(?:back ?pack|ruck ?sack|bag)s?$/, carry('backpack'), 'carry'], [/^guitar(?: case)?s?$/, carry('guitar_case'), 'carry'],
];
const HATS = ['cap', 'sun_hat', 'round_cap', 'headscarf'];
const clean = (s) => String(s).toLowerCase().replace(/[’]/g, "'").replace(/[.!?]+\s*$/, '').replace(/\s+/g, ' ').trim()
  .replace(/^(?:(?:please|now|then|and|can you|could you|i want you to) )+/, '').replace(/(?: (?:please|now|too|instead))+$/, '');

// "a long red jacket" -> { kind, changes } or null when any word of it is not about what somebody wears
function thing(words, loose) {
  let w = words.trim().replace(/^(?:(?:a|an|the|some|his|her|their|new|pair of) )+/, '');
  const colour = new RegExp(`\\b(${COLOUR})(?:[- ]coloured|[- ]colored)?\\b`).exec(w)?.[1];
  if (colour) w = w.replace(new RegExp(`\\b${colour}(?:[- ]coloured|[- ]colored)?\\b`), '').replace(/\s+/g, ' ').trim();
  w = w.replace(/^(?:(?:a|an|the|new) )+/, '');
  const hex = colour ? COLOUR_WORDS[colour] : undefined;
  if (!w) return hex && loose ? { kind: loose, changes: loose === 'hair' ? { headColour: hex } : top(hex) } : null;   // "dress Mei in red"
  const styled = /^(long|short|big|curly) (?:\w+ )?hair$/.exec(w);
  const found = THINGS.find(([re]) => re.test(styled ? `${styled[1]} hair` : w));
  if (!found) return null;
  const [, make, kind] = found;
  const changes = kind === 'hair' && !make ? (hex ? { headColour: hex, hairOnly: true } : null) : make(hex);
  return changes && Object.keys(changes).length ? { kind, changes } : null;
}
const things = (words, loose) => {
  const list = words.split(/\s*(?:,| and | with )\s*/).filter(Boolean).map((w) => thing(w, loose));
  return list.length && list.every(Boolean) ? list : null;
};

const ALL = /^(?:every ?one|everybody|all (?:the )?(?:people|persons|characters)|the people|all of them)$/;
const PRONOUN = /^(?:him|her|them|he|she|they|his|their)$/;
// -> { all } | { pronoun } | { who } for words that mean one or more cast people, else null
function somebody(words, world, find) {
  const w = words.trim();
  if (ALL.test(w)) return { all: true };
  if (PRONOUN.test(w)) return { pronoun: true };
  if (/^(?:the |my )?(?:person|man|woman|character|guy|girl|boy)$/.test(w)) return { pronoun: true };
  return find.people(world, w).some((m) => m.kind === 'person') ? { who: w } : null;
}
const BUILDS = { slim: 'slim', thin: 'slim', skinny: 'slim', heavy: 'heavy', heavier: 'heavy', stout: 'heavy', plump: 'heavy', fat: 'heavy', average: 'average', slimmer: 'slim', thinner: 'slim' };

export function parseLook(sentence, world, find) {
  const s = clean(sentence);
  if (!s || s.length > 160) return null;
  const to = (who, items, extra = {}) => { const sub = somebody(who, world, find); return sub && items ? { do: 'dress', ...sub, items, ...extra } : null; };
  let m;
  // "take off Mei's backpack", "remove his hat", "Mei takes off the cap"
  if ((m = /^(?:take off|remove|take away) (his|her|their|.+?'s) (.+)$/.exec(s)) || (m = /^(.+?) (?:takes|take) off (?:his |her |their |the )?(.+)$/.exec(s))) {
    const t = thing(m[2], null) ?? thing(`red ${m[2]}`, null);
    if (t && (t.kind === 'hat' || t.kind === 'carry')) return to(m[1].replace(/'s$/, ''), [{ kind: t.kind, changes: t.kind === 'hat' ? { head: 'short_hair' } : { carry: 'none' } }]);
    return null;
  }
  if ((m = /^(?:reset|clear) (.+?)(?:'s)? (?:look|clothes)$/.exec(s))) return to(m[1], [], { clear: true });
  if ((m = /^(?:give|hand) (.+?) ((?:a|an|some) .+|(?:long|short|big|curly|bald|no) .+)$/.exec(s))) return to(m[1], things(m[2]));
  if ((m = /^give (\S+(?: \d+)?) (.+)$/.exec(s))) return to(m[1], things(m[2]));
  if ((m = /^put (?:a |an |the )?(.+?) on (.+)$/.exec(s))) return to(m[2], things(m[1]));
  if ((m = /^(?:put|dress) (.+?) in (.+)$/.exec(s))) return to(m[1], things(m[2], 'clothes'));
  if ((m = /^(.+?) (?:wears|wear|is wearing|should wear|puts on|put on) (.+)$/.exec(s))) return to(m[1], things(m[2]));
  // "change Mei's shirt to green", "make her hair blonde", "set his trousers black", "Mei's hair should be brown"
  if ((m = new RegExp(`^(?:change|make|set|turn|colour|color|dye|paint) (his|her|their|.+?'s) (.+?) (?:to |into )?(${COLOUR}|long|short|big|curly)$`).exec(s)
    ?? new RegExp(`^(.+?'s) (.+?) (?:is|should be) (${COLOUR}|long|short)$`).exec(s))) return to(m[1].replace(/'s$/, ''), things(`${m[3]} ${m[2]}`));
  if ((m = /^(?:make|shave) (.+?)(?:'s head)? bald$/.exec(s)) ?? (m = /^shave (.+?)(?:'s)? head$/.exec(s))) return to(m[1], [{ kind: 'hair', changes: { head: 'bald' } }]);
  if ((m = /^make (.+?) (taller|shorter)$/.exec(s))) return to(m[1], [], { taller: m[2] === 'taller' ? 0.1 : -0.1 });
  if ((m = /^make (.+?) (\d(?:\.\d+)?) ?(?:m|metres?|meters?) tall$/.exec(s))) return to(m[1], [{ kind: 'height', changes: { height: Number(m[2]) } }]);
  if ((m = new RegExp(`^make (.+?) (?:look )?(${Object.keys(BUILDS).join('|')})$`).exec(s))) return to(m[1], [{ kind: 'build', changes: { build: BUILDS[m[2]] } }]);
  return null;
}

const SAY = { top: 'top', bottom: 'clothes below', bottomColour: 'clothes below', head: 'hair or hat', headColour: 'hair or hat colour', carry: 'what they carry', build: 'build', height: 'height' };
const list = (a) => (a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);

export function compileLook(world, intent, context, find) {
  const persons = world.layers.cast.items.filter((i) => i.kind === 'person');
  let targets;
  if (intent.all) targets = persons;
  else if (intent.who) targets = find.people(world, intent.who).filter((m) => m.kind === 'person');
  else {
    const chosen = [context.selected, context.last].map((id) => persons.find((p) => p.id === id)).find(Boolean);
    targets = chosen ? [chosen] : persons.length === 1 ? persons : [];
    if (!targets.length) return { error: persons.length ? `Who do you mean? Say a name: ${list(persons.slice(0, 4).map((p) => p.name ?? p.id))}.` : 'There is nobody to dress yet. Add a person in the Shoot panel first.' };
  }
  if (!targets.length) return { error: 'There is nobody to dress yet. Add a person in the Shoot panel first.' };
  const looks = castLooks(world.layers.cast.items), ops = [], changed = new Set();
  for (const t of targets) {
    if (intent.clear) { if (t.look) ops.push({ op: 'set_look', id: t.id, clear: true }); continue; }
    const now = looks.get(t.id), set = {};
    for (const item of intent.items) {
      const { hairOnly, ...c } = item.changes;
      Object.assign(set, c);
      if (hairOnly && HATS.concat('bald').includes(set.head ?? now.head)) set.head = 'short_hair';   // hair colour shows on hair, not on a hat
    }
    if (intent.taller) set.height = Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, now.height + intent.taller)) * 100) / 100;
    for (const k of Object.keys(set)) if (set[k] === now[k]) delete set[k];
    if (!Object.keys(set).length) continue;
    if (set.height !== undefined && !(set.height >= MIN_HEIGHT && set.height <= MAX_HEIGHT)) return { error: `A person is from ${MIN_HEIGHT} to ${MAX_HEIGHT} metres tall.` };
    Object.keys(set).forEach((k) => changed.add(SAY[k] ?? k));
    ops.push({ op: 'set_look', id: t.id, ...set });
  }
  const who = targets.length > 4 ? `${targets.length} people` : list(targets.map((t) => t.name ?? t.id));
  if (!ops.length) return { error: intent.clear ? `${who} already has the automatic look.` : `${who} already looks like that.` };
  return { ops, message: intent.clear ? `${who} is back to the automatic look.` : `Changed the ${list([...changed])} of ${who}. Undo takes it back.` };
}
