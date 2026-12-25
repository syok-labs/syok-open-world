// The sentences of Sway, read and carried out with no model: "make the tail stiffer", "turn off sway for Rex", "make her cape softer",
// "more sway", "stop the hair moving". parseSway returns one intent or null (the sentence is somebody else's); compileSway turns it into
// checked set_sway operations. Pure.
import { buildKind } from './kinds.mjs';
import { isAnimalKind } from './kinds-animals.mjs';
import { castLooks, figureParts } from './look.mjs';
import { animalChains, personChains, swayOf, SWAY_DEFAULT, SWAY_OFF } from './sway.mjs';

// the words a person uses for a loose part -> the kinds of part (sway.mjs) each covers
const PARTS = [
  ['tail', /^tails?$/, ['tail']], ['ears', /^ears?$/, ['ear']], ['hair', /^(?:hair|ponytail|pigtails?|mane|braids?)$/, ['hair']],
  ['cape', /^(?:cape|cloak)$/, ['cape']], ['skirt', /^(?:skirt|sarong|dress)$/, ['skirt']], ['scarf', /^(?:scarf|headscarf)$/, ['scarf', 'cloth']],
  ['cloth', /^(?:cloth|clothes|clothing)$/, ['cloth', 'skirt', 'scarf', 'cape']], ['flag', /^(?:flags?|banners?)$/, ['flag']], ['antenna', /^(?:antennas?|antennae)$/, ['antenna']],
];
const SPOKEN = { tail: 'tail', ear: 'ears', hair: 'long hair', scarf: 'headscarf', skirt: 'skirt' };
const PRONOUN = /^(?:it|them|everything|everyone)$/, OWNER = /^(?:its|his|her|their)$/;
const clean = (s) => String(s).toLowerCase().replace(/[’]/g, "'").replace(/[.!?]+\s*$/, '').replace(/[,]/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/^(?:(?:please|now|then|and|can you|could you|i want you to) )+/, '').replace(/(?: (?:please|now|too))+$/, '');

// "Rex's tail", "her cape", "the ears", "Rex" -> { who, part } or null when the words are not about a figure or a loose part.
function subject(words, world, find) {
  let w = words.replace(/^(?:all )?(?:(?:the|a|an|that|this|those|these) )+/, '').trim();
  if (!w) return null;
  const last = w.split(' ').pop(), found = PARTS.find(([, re]) => re.test(last));
  if (found) w = w.slice(0, -last.length).trim().replace(/(?:'s|s')$/, '').replace(/^(?:the) /, '');
  const part = found?.[0];
  if (!w) return part ? { part } : null;
  if (OWNER.test(w)) return { part, who: w === 'her' || w === 'his' ? w : undefined };
  if (PRONOUN.test(w) || /^(?:him|he|she)$/.test(w)) return { part, who: /^(?:him|he|she)$/.test(w) ? 'him' : undefined, loose: w };
  const name = w.replace(/(?:'s|s')$/, '');
  return named(world, name, find).length ? { part, who: name } : null;
}
// Cast members and imported models a word can mean: a name, a role, an id, the kind of animal ("the dog"), or a model's file name.
function named(world, word, find) {
  const cast = world.layers.cast.items, w = word.replace(/^(?:the|a|an) /, '');
  const hit = find.people(world, w).filter((m) => m.kind !== 'vehicle' && m.kind !== 'crowd').map((it) => ({ layer: 'cast', it }));
  if (hit.length) return hit;
  const animal = cast.filter((m) => isAnimalKind(m.kind) && (m.kind === `animal_${w}` || `${m.kind}s` === `animal_${w}`)).map((it) => ({ layer: 'cast', it }));
  if (animal.length) return animal;
  return models(world).filter(({ it }) => [it.name, it.model.name, it.model.name.replace(/\.(glb|gltf)$/i, ''), it.id].some((n) => n && n.toLowerCase() === w));
}
const models = (world) => world.layers.build.items.filter((i) => i.kind === 'model' && i.model).map((it) => ({ layer: 'build', it }));

export function parseSway(sentence, world, find) {
  const s = clean(sentence);
  if (!s || s.length > 120) return null;
  const about = (set, words, extra = {}) => {
    if (words === undefined) return { do: 'sway', set, ...extra };
    const sub = subject(words, world, find);
    return sub ? { do: 'sway', set, ...extra, ...sub } : null;
  };
  let m;
  const TARGET = '(?: (?:for|on|of|to) (.+?))?';
  if ((m = new RegExp(`^(?:turn|switch) off (?:the )?sway(?:ing)?${TARGET}$`).exec(s) ?? new RegExp(`^(?:turn|switch) (?:the )?sway(?:ing)? off${TARGET}$`).exec(s)
    ?? new RegExp(`^(?:no|stop(?: the)?|remove(?: the)?) sway(?:ing)?${TARGET}$`).exec(s))) return about('off', m[1]);
  if ((m = new RegExp(`^(?:turn|switch) on (?:the )?sway(?:ing)?${TARGET}$`).exec(s) ?? new RegExp(`^(?:turn|switch) (?:the )?sway(?:ing)? on${TARGET}$`).exec(s)
    ?? new RegExp(`^(?:reset (?:the )?sway(?:ing)?|(?:set )?sway(?:ing)? (?:back )?to normal)${TARGET}$`).exec(s))) return about('on', m[1]);
  if ((m = new RegExp(`^(?:(?:add|give me) )?(a (?:bit|little) |much |a lot )?(more|less) sway(?:ing)?${TARGET}$`).exec(s))) return about(m[2] === 'more' ? 'softer' : 'stiffer', m[3], step(m[1]));
  if ((m = /^give (.+?) (a (?:bit|little) |much |a lot )?(more|less) sway(?:ing)?$/.exec(s))) return about(m[3] === 'more' ? 'softer' : 'stiffer', m[1], step(m[2]));
  // "stop the hair moving": only for a loose part, so "stop Rex moving" stays a question about walking
  if ((m = /^stop (.+?) (?:from )?(?:moving|swaying|swinging|flapping|flowing|wagging|bouncing)$/.exec(s))) {
    const sub = subject(m[1], world, find);
    return sub?.part ? { do: 'sway', set: 'off', ...sub } : null;
  }
  if ((m = /^make (.+?) (?:(a (?:bit|little) |much |a lot ))?(?:(more|less) )?(stiffer|softer|floppier|floppy|bouncier|bouncy|stiff)$/.exec(s))) {
    const less = m[3] === 'less', firm = /^stiff/.test(m[4]);
    const sub = subject(m[1], world, find);
    // "make it softer" alone could be about light or sound: a part, a name, or a word only loose things have
    if (!sub || (!sub.part && !sub.who && !/flopp|bounc/.test(m[4]))) return null;
    return { do: 'sway', set: firm !== less ? 'stiffer' : 'softer', ...step(m[2]), ...sub };
  }
  if ((m = /^make (.+?) (?:sway|swing|move|flow|flap|wag|bounce) (a (?:bit|little) |much |a lot )?(more|less)$/.exec(s))) {
    const sub = subject(m[1], world, find);
    return sub?.part || /sway|swing/.test(s) && sub ? { do: 'sway', set: m[3] === 'more' ? 'softer' : 'stiffer', ...step(m[2]), ...sub } : null;
  }
  if ((m = /^(?:make|let) (.+?) (sway|swing|move|flow|flap|wag|bounce)(?: again)?$/.exec(s))) {
    const sub = subject(m[1], world, find);
    return sub?.part || (/sway|swing/.test(m[2]) && sub) ? { do: 'sway', set: 'on', ...sub } : null;
  }
  if ((m = /^(stiffer|softer|floppier) (.+)$/.exec(s))) {
    const sub = subject(m[2], world, find);
    return sub?.part ? { do: 'sway', set: m[1] === 'stiffer' ? 'stiffer' : 'softer', ...sub } : null;
  }
  return null;
}
const step = (much) => (much === undefined ? {} : { by: /bit|little/.test(much) ? 1 : 4 });

// ---- carrying out ----
function looseOf(world, { layer, it }, looks) {
  if (layer === 'build') return null;   // a model's pieces are read from its file by the page; the world does not list them
  if (isAnimalKind(it.kind)) return new Set(animalChains(buildKind(it.kind)).map((c) => c.type));
  if (it.kind === 'person') return new Set(personChains(figureParts(looks.get(it.id), { realHead: !!it.face })).map((c) => c.type));
  return new Set();
}
const nameOf = ({ it }) => it.name ?? it.model?.name ?? it.id;
const list = (a) => (a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);

export function compileSway(world, intent, context, find) {
  const looks = castLooks(world.layers.cast.items), kinds = intent.part ? PARTS.find(([n]) => n === intent.part)[2] : null;
  const fits = (t) => { const has = looseOf(world, t, looks); return has === null || (kinds ? kinds.some((k) => has.has(k)) : has.size > 0); };
  const figures = world.layers.cast.items.filter((i) => i.kind === 'person' || isAnimalKind(i.kind)).map((it) => ({ layer: 'cast', it }));
  const person = /^(?:her|him|his)$/.test(intent.who ?? '');
  const wanted = intent.who && !person ? named(world, intent.who, find) : null;
  // "the tail" with no name: every figure that has one. A model may have anything, so it is included only when no figure fits.
  const byKind = () => { const c = figures.filter(fits); return c.length && intent.part ? c : [...c, ...models(world)]; };
  let targets;
  if (wanted) targets = wanted.filter(fits);
  else {
    const chosen = [context.selected, person || intent.loose ? context.last : null].map((id) => [...figures, ...models(world)].find((t) => t.it.id === id)).find((t) => t && fits(t));
    const pool = byKind(), people = pool.filter((t) => t.it.kind === 'person');
    targets = chosen ? [chosen] : person && people.length ? people : pool;
  }
  if (!targets.length) {
    if (intent.part === 'flag') return { error: 'Flags and tree tops follow the wind. Change the wind in Terrain and sky to change their sway.' };
    const who = wanted?.[0] ?? [context.selected].map((id) => figures.find((t) => t.it.id === id))[0];
    if (who) {
      const has = [...(looseOf(world, who, looks) ?? [])].map((k) => SPOKEN[k] ?? k);
      return { error: has.length ? `Sway: ${nameOf(who)} has no ${intent.part}. What can sway on ${nameOf(who)}: ${list(has)}.` : `Sway: nothing on ${nameOf(who)} hangs loose, so there is nothing to change.` };
    }
    return { error: intent.part ? `Sway: nothing here has a ${intent.part.replace(/s$/, '')} that can sway.` : 'Sway: there is nothing here with loose parts. Add an animal, a person with long hair or a skirt, or your own model.' };
  }
  const by = intent.by ?? 2, ops = [], said = [];
  for (const t of targets) {
    const now = swayOf(t.it);
    const next = intent.set === 'off' ? SWAY_OFF : intent.set === 'on' ? (now >= SWAY_OFF ? SWAY_DEFAULT : now)
      : intent.set === 'softer' ? Math.max(0, now - by) : now >= SWAY_OFF ? now : Math.min(SWAY_OFF - 1, now + by);
    if (next === now) continue;
    ops.push({ op: 'set_sway', layer: t.layer, id: t.it.id, sway: next });
    said.push(nameOf(t));
  }
  if (!ops.length) {
    const t = targets[0], now = swayOf(t.it);
    return { error: intent.set === 'off' ? `Sway is already off for ${nameOf(t)}.` : now >= SWAY_OFF ? `Sway is off for ${nameOf(t)}. Say “turn on sway” first.`
      : intent.set === 'on' ? `Sway is already on for ${nameOf(t)}. Press Play preview: it shows when ${nameOf(t)} moves or the wind blows.` : `Sway for ${nameOf(t)} is already as ${intent.set === 'softer' ? 'soft' : 'stiff'} as it goes.` };
  }
  const who = said.length > 4 ? `${said.length} figures` : list(said);
  const word = { off: 'turned off', on: 'turned on', softer: 'softer', stiffer: 'stiffer' }[intent.set];
  const whole = intent.part && targets.some((t) => (looseOf(world, t, looks)?.size ?? 0) > 1) ? ' It is one setting for all their loose parts.' : '';
  return { ops, message: `Sway ${word === 'softer' || word === 'stiffer' ? `is now ${word}` : word} for ${who}.${whole}` };
}
