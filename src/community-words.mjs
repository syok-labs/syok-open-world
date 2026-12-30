// Sentences that ask for a shared work of the Syok Community, read with no model (docs/community.md). Pure: no DOM, no network.
// parseCommunity(sentence) -> { words: 'wooden boat', explicit } or null.
//   explicit  the person named the community ("add a boat from the community", "add a shared boat"): only the community is asked.
//   plain     "add a wooden boat": the community is asked first, and only a good match is placed. Never when the person said "real" or
//             Poly Haven, and never for something Open World draws itself:
//             - with no word for what it is made of or how it looks: a drawn kind (./kinds.mjs), or a thing on the list of what the world
//               itself makes (NOT_OURS in ./thingwords.mjs). "add a boat" and "add a sofa" are drawn.
//             - with such a word ("wooden", "rusty", "old"): the drawn kinds cannot show it, so a drawn kind no longer counts. The list still
//               does (houses, roads, water, people, animals, cameras ...), except its boats and vehicles, which are things a person can share.
// A plain sentence that the page's own readers of effects, weather, trees, water, digging or ground take ("add a campfire") is drawn too.
import { KINDS, HIDDEN_KINDS, ALIASES } from './kinds.mjs';
import { START, REAL, LOOKS, NOT_OURS, JOINS, single } from './thingwords.mjs';
import { effectIntent } from './effects.mjs';
import { weatherIntent } from './weather.mjs';
import { parseTrees } from './treewords.mjs';
import { parseWater } from './waterwords.mjs';
import { digIntent } from './dig.mjs';
import { parseGround } from './ground.mjs';

export const MAX_WORDS_CHARS = 60;   // what the server takes
const MAX_CHARS = 100;
const DRAWN = new Set([...Object.keys(KINDS), ...Object.keys(HIDDEN_KINDS), ...Object.keys(ALIASES)]
  .flatMap((k) => [k.replace(/_/g, ' '), k.replace(/^animal_/, '').replace(/_/g, ' ')]));
const PORTABLE = new Set(['boat', 'car', 'truck', 'van', 'vehicle', 'bus']);
const WORLD = new Set([...NOT_OURS].filter((w) => !PORTABLE.has(w)));
// words that are not the name of a thing, or that ask the words box for something it does with a drawn thing
const VAGUE = new Set(('something anything thing things there here somewhere anywhere wherever bigger smaller larger taller shorter wider longer ' +
  'it them one ones more new shared named called').split(' '));
// people, sky, places and page things: the world's own, though no drawn kind has the name
const MORE_WORLD = new Set(('soldier policeman policewoman zombie king queen princess prince knight pirate farmer doctor nurse teacher chef guard dancer singer baby kid friend player villager ' +
  'storm rainbow sunset sunrise moon star thunder lightning wind aurora room kitchen bedroom bathroom garden park playground sidewalk pavement parking lot market harbour harbor island meadow ' +
  'waterfall volcano desert jungle farm school layer note title level caption label story act take cut frame').split(' '));
const NOT_A_WORK = new Set(['kitchen', 'room', 'house', 'space', 'world', 'worlds', 'link', 'links', 'scene', 'file', 'map', 'something', 'anything', 'thing', 'things', 'model', 'models', 'object', 'objects', 'asset', 'assets', 'work', 'works']);

const VERB = '(?:add|put|place|give me|bring in|i want|i need|get|find(?: me)?|search for|look for|show me)';
const POLITE = '^(?:(?:please|can you|could you|would you|now) )*';
const AN = '(?:(?:a|an|one|another|some|the) )?';
// "show me the people in the community" and "look for mei in the community" are not about a thing
const GET = VERB.replace('|look for|show me', '');
const IN_COMMUNITY = new RegExp(`${POLITE}${GET} ${AN}(.+?) (?:from|in|on) (?:the )?(?:syok )?community(?: please)?$`);
const SEARCH_COMMUNITY = new RegExp(`${POLITE}search (?:the )?(?:syok )?community for ${AN}(.+?)(?: please)?$`);
const SHARED = new RegExp(`${POLITE}${VERB} (?:a|an|one|another|some) shared (.+?)(?: please)?$`);

const NOTHING = Object.freeze({ layers: { build: { items: [] }, events: { items: [] } } });
const drawnElsewhere = (s) => !!(effectIntent(s) || weatherIntent(s) || parseTrees(s) || parseWater(s) || digIntent(s, NOTHING) || parseGround(s));
const clean = (sentence) => sentence.toLowerCase().replace(/[.!?,]+(?=\s|$)/g, '').replace(/\s+/g, ' ').trim();
const cut = (words) => {
  let out = '';
  for (const w of words) { const next = out ? `${out} ${w}` : w; if (next.length > MAX_WORDS_CHARS) break; out = next; }
  return out;
};

function explicit(s) {
  const m = IN_COMMUNITY.exec(s) ?? SEARCH_COMMUNITY.exec(s) ?? SHARED.exec(s);
  if (!m) return null;
  const said = m[1].split(' ').filter((w) => !/^(?:shared|real|free|a|an|the)$/.test(w));
  if (!said.length || said.length > 8 || !said.every((w) => /^[a-z0-9]+(?:['-][a-z0-9]+)*$/.test(w)) || NOT_A_WORK.has(said.at(-1))) return null;
  const words = cut(said);
  return words ? { words, explicit: true } : null;
}

function plain(s) {
  const m = START.exec(s);
  if (!m || / (?:from|off) (?:poly ?haven|the free assets|free assets)(?: please)?$/.test(s)) return null;
  const said = m[1].split(' ');
  if (said.length > 4 || !said.every((w) => /^[a-z]+(?:-[a-z]+)?$/.test(w) && !JOINS.has(w) && !VAGUE.has(w) && !REAL.test(w))) return null;
  let described = false, at = 0;
  while (at < said.length - 1 && Object.hasOwn(LOOKS, said[at])) { at += 1; described = true; }
  const noun = said.slice(at).flatMap((w) => w.split('-')).map(single);
  const last = noun.at(-1);
  if (noun.some((w) => w.length < 2) || Object.hasOwn(LOOKS, last)) return null;
  if (MORE_WORLD.has(last) || noun.some((w) => /^(?:man|woman|person|people|girl|boy|character)$/.test(w))) return null;
  if (described ? WORLD.has(last) : DRAWN.has(noun.join(' ')) || DRAWN.has(last) || NOT_OURS.has(last)) return null;
  const words = cut(said);
  return words && !drawnElsewhere(s) ? { words, explicit: false } : null;
}

export function parseCommunity(sentence) {
  if (typeof sentence !== 'string' || sentence.length > MAX_CHARS) return null;
  const s = clean(sentence);
  return explicit(s) ?? (/\b(?:poly ?haven|community)\b/.test(s) ? null : plain(s));
}
