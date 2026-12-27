// Effects you can see: the catalogue, the saved item, its three checked operations, the words for the Film prompt and the sentences
// the director reads with no model. Pure: no DOM, no three.js, no network, no clock and no random numbers.
// An effect in a world is ONE item of the events layer:
//   { id, kind:'effect', label, position:[x,y,z], effect, size, start, length, loop, file? }
//     size    0.25..4    1 is the natural size
//     start   seconds    when it begins in the shot
//     length  seconds    how long it lasts
//     loop    true/false a lasting effect (fire, smoke) then never stops; a one-off (explosion, splash) happens again every `length` seconds
//     file    { key, name }  only for effect 'file': a person's own Effekseer file, whose bytes stay in their browser
// Times are seconds from the start of the scene, the same clock the recorder films.

export const EFFECT_KIND = 'effect';
export const FILE_EFFECT = 'file';
export const MAX_EFFECTS = 40;
export const SIZE_MIN = 0.25, SIZE_MAX = 4, LENGTH_MIN = 0.2, TIME_MAX = 600;
export const SAMPLE_GROUP = 'Sample effects', FILE_GROUP = 'Your own files';
export const CATEGORIES = Object.freeze(['Fire', 'Smoke', 'Sparks', 'Explosion', 'Water', 'Weather extras', 'Magic and light']);

// once: a one-off burst. lift: how high above the chosen spot it starts. say: what the Film prompt is told. phrase: used in status lines.
const e = (id, name, category, about, phrase, say, { once = false, length = 10, loop = !once, lift = 0 } = {}) =>
  Object.freeze({ id, name, category, about, phrase, say, once, length, loop, lift });

export const EFFECTS = Object.freeze([
  e('campfire', 'Campfire', 'Fire', 'A small wood fire with stones, flames, embers and a warm glow.', 'a campfire', 'A campfire is burning.'),
  e('torch', 'Torch flame', 'Fire', 'A standing torch on a pole with a flickering flame.', 'a torch flame', 'A torch flame is flickering.'),
  e('chimney_smoke', 'Chimney smoke', 'Smoke', 'Soft grey smoke that drifts up, as from a chimney.', 'chimney smoke', 'Grey smoke drifts up from a chimney.'),
  e('thick_smoke', 'Thick smoke', 'Smoke', 'A heavy dark column of smoke, as from something burning.', 'thick smoke', 'Thick dark smoke rises.'),
  e('sparks', 'Sparks', 'Sparks', 'Bright sparks spraying out and falling, as from welding.', 'sparks', 'Bright sparks spray out.'),
  e('explosion', 'Small explosion', 'Explosion', 'One quick blast with a flash, fire and flying sparks.', 'a small explosion', 'There is a small explosion.', { once: true, length: 2 }),
  e('big_explosion', 'Big explosion with smoke', 'Explosion', 'A large blast with a fireball, a ground ring and rising smoke.', 'a big explosion', 'A big explosion throws up fire and smoke.', { once: true, length: 5 }),
  e('fountain', 'Fountain spray', 'Water', 'Water shooting up and falling back in drops.', 'a fountain spray', 'A fountain sprays water.'),
  e('splash', 'Water splash', 'Water', 'One splash of drops with rings on the surface.', 'a water splash', 'Water splashes.', { once: true, length: 1.6 }),
  e('steam', 'Steam', 'Water', 'White steam puffing up and fading quickly.', 'steam', 'White steam rises.'),
  e('leaves', 'Falling leaves', 'Weather extras', 'Autumn leaves drifting and turning as they fall.', 'falling leaves', 'Leaves are falling.'),
  e('dust', 'Dust puff', 'Weather extras', 'One low cloud of dust kicked up from the ground.', 'a dust puff', 'A puff of dust is kicked up.', { once: true, length: 2 }),
  e('fireflies', 'Fireflies', 'Magic and light', 'Little blinking lights wandering about.', 'fireflies', 'Fireflies are blinking.'),
  e('sparkle', 'Magic sparkle', 'Magic and light', 'Twinkling coloured stars rising around one spot.', 'a magic sparkle', 'Magic sparkles twinkle.', { lift: 0.8 }),
  e('portal', 'Glowing portal ring', 'Magic and light', 'A standing ring of swirling violet and blue light.', 'a glowing portal', 'A glowing portal ring swirls.'),
]);

// Sample effects from Effekseer for WebGL 1.80.8 (MIT, see docs/licence-notes.md), played by the vendored Effekseer runtime.
// scale: how much the sample is shrunk so that size 1 suits a world in metres.
const s = (id, name, file, about, say, length, scale, lift) => Object.freeze({ id, name, category: SAMPLE_GROUP, about, phrase: name.toLowerCase(), say, once: true, length, loop: true, lift, sample: file, scale });
export const SAMPLES = Object.freeze([
  s('efk_laser1', 'Sample laser', 'Laser01.efk', 'An Effekseer sample: a short glowing laser shot.', 'A laser beam fires.', 3, 0.14, 1),
  s('efk_laser2', 'Sample charged laser', 'Laser02.efk', 'An Effekseer sample: a laser that charges, then fires.', 'A charged laser beam fires.', 5, 0.06, 1),
  s('efk_ring1', 'Sample rings', 'Simple_Ring_Shape1.efk', 'An Effekseer sample: coloured rings that open out.', 'Rings of light open out.', 3, 0.6, 0.2),
]);
export const fileDef = (name) => ({ id: FILE_EFFECT, name: name || 'Your effect', category: FILE_GROUP, about: 'Your own Effekseer file.', phrase: 'your effect', say: '', once: true, length: 5, loop: true, lift: 0, scale: 0.35 });

export const effectDef = (id) => EFFECTS.find((x) => x.id === id) ?? SAMPLES.find((x) => x.id === id) ?? (id === FILE_EFFECT ? fileDef() : null);
export const usesRuntime = (item) => !!item && (item.effect === FILE_EFFECT || SAMPLES.some((x) => x.id === item.effect));
export const isEffectItem = (item) => !!item && item.kind === EFFECT_KIND;
export const effectItems = (world) => (world?.layers?.events?.items ?? []).filter(isEffectItem);
export const effectName = (item) => (item.effect === FILE_EFFECT ? item.file?.name ?? 'Your effect' : effectDef(item.effect)?.name ?? item.effect);

// The first four bytes of an Effekseer effect file.
export const isEffectFile = (bytes) => ['SKFE', 'EFKE'].includes(String.fromCharCode(...bytes.slice(0, 4)));

// ---------- checks ----------
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isVec = (p) => Array.isArray(p) && p.length === 3 && p.every(isNum) && p.every((v) => Math.abs(v) <= 100000);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const FIELDS = ['id', 'kind', 'label', 'position', 'effect', 'size', 'start', 'length', 'loop', 'file'];
const fileError = (f) => (!f || typeof f !== 'object' || !/^[0-9a-f]{64}$/.test(f.key ?? '') || typeof f.name !== 'string' || !f.name || f.name.length > 120 || Object.keys(f).some((k) => k !== 'key' && k !== 'name')
  ? 'your own effect needs file {key, name}' : null);

export function validateEffectItem(it) {
  if (!it || typeof it !== 'object') return 'not an object';
  const unknown = Object.keys(it).find((k) => !FIELDS.includes(k));
  if (unknown) return `unknown field "${unknown}"`;
  if (!effectDef(it.effect)) return `unknown effect "${it.effect}"`;
  if (!isVec(it.position)) return 'position must be [x,y,z] numbers';
  if (!isNum(it.size) || it.size < SIZE_MIN || it.size > SIZE_MAX) return `size must be ${SIZE_MIN} to ${SIZE_MAX}`;
  if (!isNum(it.start) || it.start < 0 || it.start > TIME_MAX) return `start must be 0 to ${TIME_MAX} seconds`;
  if (!isNum(it.length) || it.length < LENGTH_MIN || it.length > TIME_MAX) return `length must be ${LENGTH_MIN} to ${TIME_MAX} seconds`;
  if (typeof it.loop !== 'boolean') return 'loop must be true or false';
  if (it.effect === FILE_EFFECT) return fileError(it.file);
  return it.file === undefined ? null : 'only your own effect has a file';
}
export function checkEffectItems(layer) {
  const out = [];
  const list = (Array.isArray(layer?.items) ? layer.items : []).filter(isEffectItem);
  if (list.length > MAX_EFFECTS) out.push(`a world takes at most ${MAX_EFFECTS} effects`);
  for (const it of list) { const err = validateEffectItem(it); if (err) out.push(`events item "${it.id}": ${err}`); }
  return out;
}

// ---------- the three operations (internal: the typed-words prompt never offers them) ----------
const NUMBERS = { size: [SIZE_MIN, SIZE_MAX], start: [0, TIME_MAX], length: [LENGTH_MIN, TIME_MAX] };
const badFields = (o, allowed) => { const u = Object.keys(o).filter((k) => k !== 'op' && !allowed.includes(k)); return u.length ? `unknown field "${u[0]}" (allowed: ${allowed.join(', ')})` : null; };
function badValues(o) {
  for (const k of Object.keys(NUMBERS)) if (o[k] !== undefined && !isNum(o[k])) return `${k} must be a number`;
  if (o.loop !== undefined && typeof o.loop !== 'boolean') return 'loop must be true or false';
  if (o.position !== undefined && !isVec(o.position)) return 'position must be [x,y,z] numbers';
  return null;
}
const hasId = (o) => (typeof o.id === 'string' && o.id && o.id.length <= 80 ? null : `${o.op} needs id`);
export const checkAddEffect = (o) => hasId(o) || badFields(o, ['id', 'effect', 'position', 'size', 'start', 'length', 'loop', 'file'])
  || (effectDef(o.effect) ? null : `unknown effect "${o.effect}"`) || badValues(o) || (o.effect === FILE_EFFECT ? fileError(o.file) : o.file === undefined ? null : 'only your own effect has a file') || true;
export const checkSetEffect = (o) => hasId(o) || badFields(o, ['id', 'position', 'size', 'start', 'length', 'loop']) || badValues(o) || (Object.keys(o).length > 2 ? null : 'set_effect needs something to change') || true;
export const checkRemoveEffect = (o) => hasId(o) || badFields(o, ['id']) || true;

const clamped = (o) => Object.fromEntries(Object.entries(NUMBERS).filter(([k]) => o[k] !== undefined).map(([k, [lo, hi]]) => [k, clamp(o[k], lo, hi)]));
const find = (world, id, i) => { const it = world.layers.events.items.find((x) => x.id === id && isEffectItem(x)); if (!it) throw new Error(`operation ${i}: no effect "${id}"`); return it; };
export function applyAddEffect(world, o, i) {
  const items = world.layers.events.items;
  if (items.some((x) => x.id === o.id)) throw new Error(`operation ${i}: id "${o.id}" exists`);
  if (effectItems(world).length >= MAX_EFFECTS) throw new Error(`operation ${i}: a world takes at most ${MAX_EFFECTS} effects`);
  const def = effectDef(o.effect);
  items.push({ id: o.id, kind: EFFECT_KIND, label: 'hand_made', position: [...(o.position ?? [0, 0, 0])], effect: o.effect,
    size: 1, start: 0, length: def.length, loop: def.loop, ...clamped(o), ...(o.loop === undefined ? {} : { loop: o.loop }), ...(o.file ? { file: { ...o.file } } : {}) });
}
export function applySetEffect(world, o, i) {
  const it = find(world, o.id, i);
  Object.assign(it, clamped(o), o.loop === undefined ? {} : { loop: o.loop }, o.position ? { position: [...o.position] } : {});
}
export function applyRemoveEffect(world, o, i) {
  find(world, o.id, i);
  world.layers.events.items = world.layers.events.items.filter((x) => x.id !== o.id);
}

// A readable id that nobody in the events layer has yet: campfire-1, campfire-2 ...
export function freeEffectId(world, effect) {
  const used = new Set((world?.layers?.events?.items ?? []).map((i) => i.id));
  const stem = effect.replace(/^efk_/, 'sample_');
  let n = 1;
  while (used.has(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}
const r3 = (v) => Math.round(v * 1000) / 1000 || 0;
// The add_effect operation for one new effect at a spot on the ground [x, y, z].
export function addEffectOp(world, effect, at, extra = {}) {
  const def = effectDef(effect);
  return { op: 'add_effect', id: freeEffectId(world, effect), effect, position: [r3(at[0]), r3(at[1] + def.lift), r3(at[2])], ...extra };
}

// ---------- timing ----------
// Is anything of this effect to be seen between a and b seconds of the scene?
export function activeBetween(item, a, b) {
  if (item.start >= b) return false;
  return item.loop || item.start + item.length > a;
}
// The sentences added to the Film prompt for what the shot shows, the same effect only once. Own files have no words.
export function effectWords(world, shot) {
  const a = Number.isFinite(shot?.start) ? shot.start : 0, b = Number.isFinite(shot?.end) ? shot.end : TIME_MAX;
  const seen = [...new Set(effectItems(world).filter((it) => activeBetween(it, a, b)).map((it) => it.effect))];
  return seen.map((id) => effectDef(id)?.say ?? '').filter(Boolean);
}

// ---------- words: the few sentence forms the director reads with no model ----------
// [verb] [a|an|some|the] [size] EFFECT [at|by|... the THING] [after N seconds] [for N seconds]
// Anything else returns null and goes on to the words box unchanged.
const NOUNS = Object.freeze([
  ['big_explosion', '(?:(?:big|huge|large|massive) (?:explosion|blast)(?: with smoke)?|explosion with smoke)'],
  ['explosion', '(?:explosions?|blast)'],
  ['campfire', '(?:camp ?fires?|bonfires?|fire)'],
  ['torch', '(?:torch flames?|torch fire|flaming torch)'],
  ['chimney_smoke', 'chimney smoke'],
  ['thick_smoke', '(?:(?:thick|black|dark|heavy) smoke)'],
  ['smoke', 'smoke'],
  ['sparks', '(?:welding )?sparks?'],
  ['fountain', '(?:fountain spray|water spray|spray of water)'],
  ['splash', '(?:water splash|splash of water|splash)'],
  ['steam', 'steam'],
  ['leaves', '(?:falling (?:autumn )?leaves|(?:autumn )?leaves falling)'],
  ['dust', '(?:dust puff|puff of dust|dust cloud|cloud of dust)'],
  ['fireflies', '(?:fireflies|firefly)'],
  ['sparkle', '(?:magic(?:al)? sparkles?|sparkles?|magic)'],
  ['portal', '(?:(?:glowing |magic )?portal(?: ring)?)'],
]);
const PREP = 'in front of|next to|close to|by|at|near|beside|behind|on top of|on|in|from|above|over|under|around|inside';
const SECONDS = '(\\d+(?:\\.\\d+)?) ?(?:s|sec|secs|seconds?)';
const AFTER = new RegExp(`(?:^| )(?:after|at) ${SECONDS}\\b,?`);
const FOR = new RegExp(`(?:^| )for ${SECONDS}\\b,?`);
const ASK = new RegExp(`^(?:(?:please|now|can you|could you) )*(?:(?:add|put|make|create|place|start|light|set off|give me|i want|i need|show)(?: me)? )?(?:(?:a|an|some|the|a few|some more|more) )?`
  + `(?:(small|little|tiny|big|huge|large) (?!explosion|blast))?(?:(?:a|an) )?(?:(${NOUNS.map((n) => n[1]).join('|')}))(?: (?:(${PREP}) ((?:(?!and\\b)[a-z0-9' -]){1,40})))?(?: please)?$`);
const NOUN_ID = NOUNS.map(([id, pattern]) => [id, new RegExp(`^(?:${pattern})$`)]);
const SIZES = { small: 0.6, little: 0.6, tiny: 0.4, big: 1.7, large: 1.7, huge: 2.5 };

// Returns { effect, size?, start?, length?, prep?, place? } or null.
export function effectIntent(sentence) {
  if (typeof sentence !== 'string' || sentence.length > 140) return null;
  let text = sentence.toLowerCase().replace(/[’]/g, "'").replace(/[.!]+$/g, '').replace(/\s+/g, ' ').trim();
  const out = {};
  const after = AFTER.exec(text);
  if (after) { out.start = Math.min(TIME_MAX, Number(after[1])); text = text.replace(after[0], ' ').replace(/\s+/g, ' ').trim(); }
  const long = FOR.exec(text);
  if (long) { out.length = clamp(Number(long[1]), LENGTH_MIN, TIME_MAX); text = text.replace(long[0], ' ').replace(/\s+/g, ' ').trim(); }
  const m = ASK.exec(text);
  if (!m) return null;
  const [, size, noun, prep, place] = m;
  let effect = NOUN_ID.find(([, re]) => re.test(noun))[0];
  const bare = place?.replace(/^(?:the|a|an|my|that|this) /, '').trim();
  if (effect === 'smoke') effect = /\b(?:chimney|roof|house|cabin|cottage)\b/.test(bare ?? '') ? 'chimney_smoke' : 'thick_smoke';
  if (size) out.size = SIZES[size];
  if (bare) { out.prep = prep; out.place = bare; }
  return { effect, ...out };
}

// ---------- words that change or remove an effect that is already there: "put out the fire", "make the smoke bigger" ----------
// [ids it can mean (null = every effect), the words, sure]. `sure` words can only mean an effect, so with none in the world the answer says so;
// the others ("fountain", "torch", "campfire") can also be a built thing, and are left alone unless such an effect is there.
const EDIT_NOUNS = [
  [['campfire'], 'camp ?fires?|bonfires?', false],
  [['torch'], 'torch(?:es)?(?: flames?| fire)?', false],
  [['campfire', 'torch'], 'fires?|flames?|blaze', true],
  [['chimney_smoke'], 'chimney smoke', true],
  [['thick_smoke'], '(?:thick|black|dark|heavy) smoke', true],
  [['thick_smoke', 'chimney_smoke'], 'smoke|smoking', true],
  [['sparks'], '(?:welding )?sparks?', true],
  [['big_explosion'], '(?:big|huge|large) (?:explosions?|blasts?)', true],
  [['explosion', 'big_explosion'], 'explosions?|blasts?', true],
  [['fountain'], 'fountain spray|water spray|spray of water|fountain', false],
  [['splash'], '(?:water )?splash(?:es)?|splash of water', false],
  [['steam'], 'steam', true],
  [['leaves'], 'falling (?:autumn )?leaves|(?:autumn )?leaves (?:from )?falling', true],
  [['dust'], 'dust puffs?|puff of dust|dust clouds?|cloud of dust|dust', false],
  [['fireflies'], 'fireflies|firefly', false],
  [['sparkle'], '(?:magic(?:al)? )?sparkles?|magic', false],
  [['portal'], '(?:glowing |magic )?portal(?: ring)?', false],
  [['efk_laser1', 'efk_laser2'], 'sample lasers?|lasers?', false],
  [['efk_ring1'], 'sample rings', false],
  [null, 'effects?|special effects', true],
];
const EN = `(${EDIT_NOUNS.map((n) => n[1]).join('|')})(?: effects?)?`;
const DET = '(?:(?:all (?:of )?(?:the |my )?|every |the |that |this |those |these |my |a |an ))?';
const AT = `(?: (?:${PREP}) ([a-z0-9' -]{1,40}?))?`;
const AMOUNT = '(?:(much|a lot|a bit|a little|slightly|even|way) )?';
const FORMS = [
  ['remove', new RegExp(`^(put out|extinguish|remove|delete|take away|take out|get rid of|stop|end|turn off|switch off|clear away|clear|no more) ${DET}${EN}${AT}(?: (?:burning|falling|smoking))?$`), (m) => ({ verb: m[1], noun: m[2], place: m[3] })],
  ['remove', new RegExp(`^(put|turn|switch|take) ${DET}${EN}${AT} (out|off|away)$`), (m) => ({ verb: `${m[1]} ${m[4]}`, noun: m[2], place: m[3] })],
  ['size', new RegExp(`^make ${DET}${EN}${AT} ${AMOUNT}(bigger|larger|smaller)$`), (m) => ({ noun: m[1], place: m[2], factor: sizeFactor(m[4], m[3]) })],
  ['size', new RegExp(`^make ${DET}${EN}${AT} (twice as big|double the size|half as big|half the size)$`), (m) => ({ noun: m[1], place: m[2], factor: /half/.test(m[3]) ? 0.5 : 2 })],
  ['size', new RegExp(`^(enlarge|grow|shrink) ${DET}${EN}${AT}$`), (m) => ({ noun: m[2], place: m[3], factor: m[1] === 'shrink' ? 1 / 1.5 : 1.5 })],
  ['size', new RegExp(`^(?:a )?${AMOUNT}(bigger|larger|smaller) ${EN}${AT}$`), (m) => ({ noun: m[3], place: m[4], factor: sizeFactor(m[2], m[1]) })],
  ['length', new RegExp(`^make ${DET}${EN}${AT} last (?:for )?${SECONDS}$`), (m) => ({ noun: m[1], place: m[2], seconds: Number(m[3]) })],
  ['longer', new RegExp(`^make ${DET}${EN}${AT} last (longer|shorter)$`), (m) => ({ noun: m[1], place: m[2], factor: m[3] === 'longer' ? 2 : 0.5 })],
  ['start', new RegExp(`^make ${DET}${EN}${AT} start (?:after|at) ${SECONDS}$`), (m) => ({ noun: m[1], place: m[2], seconds: Number(m[3]) })],
  ['loop', new RegExp(`^(?:keep ${DET}${EN}${AT} going|make ${DET}(?:${EN})${AT} (?:loop|repeat|keep going))$`), (m) => ({ noun: m[1] ?? m[3], place: m[2] ?? m[4], loop: true })],
  ['loop', new RegExp(`^make ${DET}${EN}${AT} (?:happen |go off )?(?:only once|just once|once)$`), (m) => ({ noun: m[1], place: m[2], loop: false })],
];
function sizeFactor(word, amount) {
  const k = amount === 'much' || amount === 'a lot' || amount === 'way' ? 2 : amount === 'a bit' || amount === 'a little' || amount === 'slightly' ? 1.2 : 1.5;
  return word === 'smaller' ? 1 / k : k;
}
// Returns { change, ids, noun, sure, place?, factor?, seconds?, loop? } or null.
export function effectEditIntent(sentence) {
  if (typeof sentence !== 'string' || sentence.length > 140) return null;
  const text = sentence.toLowerCase().replace(/[’]/g, "'").replace(/[.!]+$/g, '').replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:please|now|can you|could you) )+/, '').replace(/ (?:please|now)$/, '');
  for (const [change, re, read] of FORMS) {
    const m = re.exec(text);
    if (!m) continue;
    const { verb, noun, place, ...rest } = read(m);
    const [ids, , sure] = EDIT_NOUNS.find(([, pattern]) => new RegExp(`^(?:${pattern})$`).test(noun));
    const where = place?.replace(/^(?:the|a|an|my|that|this) /, '').trim();
    return { change, ids: ids && [...ids], noun, sure: sure || verb === 'put out' || verb === 'extinguish', ...rest, ...(where ? { place: where } : {}) };
  }
  return null;
}
