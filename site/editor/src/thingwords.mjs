// Sentences that ask for a real thing from Poly Haven, read with no model: "add a wooden picnic table", "put a real armchair".
// Pure: no DOM, no network. parseThing(sentence) -> { noun: ['picnic', 'table'], look: ['wood'], sure } or null; bestThing picks from a list.
//   sure = the person said "real" (or "from Poly Haven"): when nothing fits they are told. Otherwise the sentence goes on to the words box.
// Deliberately shy: one thing, no place ("by the house"), and never a building, a road, weather, a person or anything else the world itself makes.

const MAX_CHARS = 80;
export const START = /^(?:(?:please|can you|could you|would you|now) )*(?:add|put|place|give me|bring in|i want|i need) (?:a|an|one|another) (.+?)(?: (?:from|off) (?:poly ?haven|the free assets|free assets))?(?: please)?$/;
export const REAL = /^(?:real|realistic|real[- ]life|photo[- ]?real(?:istic)?|lifelike)$/;
// words that say what it is made of or how it looks, which the drawn kinds cannot show
export const LOOKS = { wooden: 'wood', wood: 'wood', metal: 'metal', metallic: 'metal', steel: 'metal', iron: 'metal', brass: 'brass', leather: 'leather', plastic: 'plastic', ceramic: 'ceramic', stone: 'stone', marble: 'marble', glass: 'glass', wicker: 'wicker', antique: 'antique', vintage: 'vintage', old: 'old', rusty: 'rust' };
export const NOT_OURS = new Set(('house cottage cabin home building tower shop wall road street path fence gate bridge ground floor roof stairs door window sky sun cloud weather ' +
  'tree bush forest hill mountain rock cliff cave tunnel water pond river lake sea beach field grass flower ' +
  'person man woman people child boy girl figure character crowd animal dog cat horse bird car truck van vehicle bus boat ' +
  'camera shot scene world place city town village block area map template ' +
  'model thing object item asset prop one look shadow video film photo picture image clip sound music voice light fire smoke').split(' '));
export const JOINS = new Set(('by near next beside behind in on at around along to with and or of under over above below between front left right for from into onto where that which ' +
  'facing against inside outside').split(' '));
export const single = (w) => (w.length > 3 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const words = (s) => String(s).toLowerCase().match(/[a-z]+/g) ?? [];

export function parseThing(sentence) {
  if (typeof sentence !== 'string' || sentence.length > MAX_CHARS) return null;
  const s = sentence.toLowerCase().replace(/[.!?,]+(?=\s|$)/g, '').replace(/\s+/g, ' ').trim();
  const m = START.exec(s);
  if (!m) return null;
  const said = m[1].split(' ');
  let sure = / (?:from|off) (?:poly ?haven|the free assets|free assets)(?: please)?$/.test(s);
  const look = [];
  while (said.length > 1 && (REAL.test(said[0]) || Object.hasOwn(LOOKS, said[0]))) {
    const w = said.shift();
    if (REAL.test(w)) sure = true; else look.push(LOOKS[w]);
  }
  if (!sure && !look.length) return null;
  if (said.length > 3 || !said.every((w) => /^[a-z]+(?:-[a-z]+)?$/.test(w) && !JOINS.has(w))) return null;
  const noun = said.flatMap((w) => w.split('-')).map(single);
  if (noun.some((w) => w.length < 2) || NOT_OURS.has(noun.at(-1)) || noun.some((w) => REAL.test(w))) return null;
  return { noun, look, sure };
}

// The words of an entry, with neighbours joined, so "armchair" finds "Arm Chair 01".
const bag = (list) => { const w = list.flatMap(words).map(single); return new Set([...w, ...w.slice(1).map((x, i) => w[i] + x)]); };

// The entry that is really the thing asked for, or null: the last word must be in its name, every other word in its name or tags.
// Among those, one with more of the asked looks wins, then the shorter name, then the service's own order.
export function bestThing(entries, { noun, look }) {
  let best = null, top = 0;
  for (const entry of entries ?? []) {
    const name = bag([entry.name]), all = bag([entry.name, ...(entry.tags ?? [])]);
    const joined = noun.join('');
    if (!name.has(joined) && !(name.has(noun.at(-1)) && noun.every((w) => all.has(w)))) continue;
    const score = 1000 + look.filter((w) => all.has(w) || all.has(`${w}en`)).length * 100 - Math.min(99, words(entry.name).length);
    if (score > top) { top = score; best = entry; }
  }
  return best;
}
