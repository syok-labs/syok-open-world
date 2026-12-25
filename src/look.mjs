// Looks: how a cast person is drawn in whitebox shots. A person is a small figure of simple shapes (head, hair or hat, torso, two arms,
// two legs), and every person looks different. Pure functions: no DOM, no three.js, no network, no random.
//
// A look setting is a plain object on a cast item of kind "person"; every field is optional and only what the user set is stored:
//   item.look = {
//     height: metres 0.5..2.5 (feet to top of head, before the item's own scale), build: 'slim'|'average'|'heavy',
//     top: '#rrggbb' (shirt), bottom: 'trousers'|'skirt'|'sarong', bottomColour: '#rrggbb',
//     head: one of HEADS (hair or hat), headColour: '#rrggbb' (colour of that hair or hat), skin: '#rrggbb',
//     carry: 'none'|'backpack'|'guitar_case' }
// Fields that are not set come from the person's id (castLooks), so a world saved before looks existed opens unchanged and its people simply
// look different. The file is never rewritten for this.
export const BUILDS = ['slim', 'average', 'heavy'];
export const BOTTOMS = ['trousers', 'skirt', 'sarong'];
export const HEADS = ['short_hair', 'long_hair', 'bun', 'big_hair', 'bald', 'cap', 'sun_hat', 'round_cap', 'headscarf'];
export const CARRIES = ['none', 'backpack', 'guitar_case'];
export const LOOK_FIELDS = ['height', 'build', 'top', 'bottom', 'bottomColour', 'head', 'headColour', 'skin', 'carry'];
export const MIN_HEIGHT = 0.5, MAX_HEIGHT = 2.5;
export const FIGURE_HEIGHT = 1.7; // the figure below is built at this height, then scaled

// The colours an unset field can get. Tops are the strongest cue at a distance, so they are far apart from each other.
export const TOP_COLOURS = ['#d62828', '#f77f00', '#ffd23f', '#2e9e44', '#0f8b8d', '#6ec6ff', '#1d4ed8', '#7b2cbf', '#ff8fb3', '#f2f2f2', '#1c1c1c', '#7f4f24'];
export const BOTTOM_COLOURS = ['#22304f', '#4a4a4a', '#a08050', '#5b3a29', '#56705a', '#8c2f39', '#d0c8b6'];
export const HAIR_COLOURS = ['#17120f', '#3b2415', '#7a4a22', '#a8a8a8'];
export const HAT_COLOURS = ['#c8a165', '#23395b', '#8c2f39', '#2f5d3a', '#e6e1d6', '#1c1c1c'];
export const SKIN_COLOURS = ['#f1c9a5', '#dba577', '#c07f4a', '#8d5524', '#5c3a21'];
const HATS = ['cap', 'sun_hat', 'round_cap', 'headscarf'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isColour = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

// Returns null when valid, otherwise a plain error message.
export function validateLook(l) {
  if (!l || typeof l !== 'object' || Array.isArray(l)) return 'look must be an object';
  const unknown = Object.keys(l).find((k) => !LOOK_FIELDS.includes(k));
  if (unknown) return `unknown look field "${unknown}" (allowed: ${LOOK_FIELDS.join(', ')})`;
  if (l.height !== undefined && !(isNum(l.height) && l.height >= MIN_HEIGHT && l.height <= MAX_HEIGHT)) return `height must be a number of metres from ${MIN_HEIGHT} to ${MAX_HEIGHT}`;
  for (const [k, list] of [['build', BUILDS], ['bottom', BOTTOMS], ['head', HEADS], ['carry', CARRIES]]) if (l[k] !== undefined && !list.includes(l[k])) return `${k} must be one of ${list.join(', ')}`;
  for (const k of ['top', 'bottomColour', 'headColour', 'skin']) if (l[k] !== undefined && !isColour(l[k])) return `${k} must be a colour like "#c68e6e"`;
  return null;
}

// ---- looks from ids ----
function rng(text) { // FNV-1a seed, mulberry32 sequence: same text, same numbers
  let a = 2166136261;
  for (const ch of text) a = Math.imul(a ^ ch.codePointAt(0), 16777619) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// The look an id gives. `turn` picks the next one when the first is too close to somebody else's. A carried item is never guessed: it is a story choice.
export function lookFromId(id, turn = 0) {
  const r = rng(turn ? `${id}#${turn}` : String(id)), pick = (list) => list[Math.floor(r() * list.length)];
  const look = { height: Math.round((1.52 + r() * 0.36) * 100) / 100, build: pick(BUILDS), top: pick(TOP_COLOURS), bottom: pick(['trousers', 'trousers', 'skirt', 'sarong']), bottomColour: pick(BOTTOM_COLOURS), head: pick(HEADS) };
  return { ...look, headColour: pick(HATS.includes(look.head) ? HAT_COLOURS : HAIR_COLOURS), skin: pick(SKIN_COLOURS), carry: 'none' };
}
// How different two looks are at a glance: a different shirt counts 2, every other visible difference 1.
export function lookDifference(a, b) {
  return (a.top !== b.top ? 2 : 0) + (a.head !== b.head) + (a.bottom !== b.bottom) + (a.bottomColour !== b.bottomColour) + (a.build !== b.build) + (a.skin !== b.skin) + (a.carry !== b.carry) + (Math.abs(a.height - b.height) >= 0.1);
}
export const MIN_DIFFERENCE = 4;
const COMPARE = 60, TURNS = 40; // each person is compared with the 60 before; after 40 tries the most different look is kept

// Map of person id -> full look for the people of a cast layer (items in world order). An id's own look is used unless it is too close to that of
// somebody earlier in the list; then the id's next look is tried. Adding people at the end never changes the ones before, and settings the user
// makes for one person never change another, because only the looks from ids are compared.
export function castLooks(items) {
  const out = new Map(), given = [];
  for (const it of items) {
    if (it?.kind !== 'person') continue;
    const near = given.slice(-COMPARE);
    let best = null, bestScore = -1;
    for (let turn = 0; turn < TURNS && bestScore < MIN_DIFFERENCE; turn++) {
      const l = lookFromId(it.id, turn), score = near.reduce((m, g) => Math.min(m, lookDifference(l, g)), Infinity);
      if (score > bestScore) { best = l; bestScore = score; }
    }
    given.push(best);
    out.set(it.id, { ...best, ...(validateLook(it.look ?? {}) ? {} : it.look) });
  }
  return out;
}

// ---- the figure ----
// Points the arms and legs swing about, in the figure's own space (metres at FIGURE_HEIGHT, feet at y = 0, facing +z).
const WIDTH = { slim: 0.86, average: 1, heavy: 1.26 }, DEPTH = { slim: 0.88, average: 1, heavy: 1.4 };
const ARM_TILT = 6; // degrees the arms stand away from the body
export const LIMBS = ['legL', 'legR', 'armL', 'armR'];
export function limbPivots(look) {
  const w = WIDTH[look.build];
  return { legL: [-0.09 * w, 0.84, 0], legR: [0.09 * w, 0.84, 0], armL: [-0.225 * w, 1.37, 0], armR: [0.225 * w, 1.37, 0] };
}
// A long skirt or sarong hides the legs, so they swing less when walking.
export const strideOf = (look) => (look.bottom === 'trousers' ? 1 : 0.4);
export const figureScale = (look) => look.height / FIGURE_HEIGHT;

// Parts of the figure: [{ part, limb: 'body'|'legL'|'legR'|'armL'|'armR', shape: 'box'|'cylinder'|'cone'|'sphere', size, offset: centre, tilt: degrees about z, colour }].
// The torso always comes first. realHead: leave the head, hair and hat out (a person with a GNM face gets the real head on the same body).
export function figureParts(look, { realHead = false } = {}) {
  const w = WIDTH[look.build], d = DEPTH[look.build], P = limbPivots(look), out = [];
  const add = (part, shape, size, offset, colour, limb = 'body', tilt = 0) => out.push({ part, limb, shape, size, offset, tilt, colour });
  const { top, bottomColour: low, skin, headColour: hc } = look, SHOE = '#2a2320';
  add('torso', 'cylinder', [0.35 * w, 0.46, 0.22 * d], [0, 1.16, 0], top);
  add('shoulders', 'sphere', [0.46 * w, 0.17, 0.225 * d], [0, 1.37, 0], top);
  if (look.build === 'heavy') add('belly', 'sphere', [0.4 * w, 0.62, 0.37], [0, 1.09, 0.015], top);
  add('hips', 'cylinder', [0.345 * w, 0.18, 0.225 * d], [0, 0.85, 0], low);
  add('neck', 'cylinder', [0.11, 0.12, 0.11], [0, 1.45, 0], skin);
  if (look.bottom === 'skirt') add('skirt', 'cone', [0.62 * w, 0.88, 0.5 * w], [0, 0.82, 0], low);
  if (look.bottom === 'sarong') add('sarong', 'cylinder', [0.37 * w, 0.76, 0.27 * d], [0, 0.49, 0], low);
  for (const limb of ['legL', 'legR']) {
    const [x] = P[limb];
    if (look.bottom === 'trousers') add(limb, 'cylinder', [0.15 * w, 0.78, 0.16 * w], [x, 0.45, 0], low, limb);
    else add(limb, 'cylinder', [0.1, 0.78, 0.1], [x, 0.45, 0], skin, limb);
    add(`${limb}-shoe`, 'box', [0.1, 0.08, 0.25], [x, 0.04, 0.04], SHOE, limb);
  }
  for (const limb of ['armL', 'armR']) {
    const [x, y] = P[limb], side = Math.sign(x), a = (ARM_TILT * Math.PI) / 180, tilt = side * ARM_TILT;
    const down = (n) => [x + side * Math.sin(a) * n, y - Math.cos(a) * n, 0];
    add(`${limb}-sleeve`, 'cylinder', [0.1 * w, 0.32, 0.11 * w], down(0.15), top, limb, tilt);
    add(`${limb}-forearm`, 'cylinder', [0.07, 0.28, 0.07], down(0.42), skin, limb, tilt);
    add(`${limb}-hand`, 'sphere', [0.08, 0.11, 0.09], down(0.59), skin, limb, tilt);
  }
  if (!realHead) {
    add('head', 'sphere', [0.19, 0.25, 0.22], [0, 1.575, 0], skin);
    add('nose', 'sphere', [0.035, 0.05, 0.05], [0, 1.565, 0.112], skin);
    for (const x of [-0.04, 0.04]) add(x < 0 ? 'eyeL' : 'eyeR', 'sphere', [0.028, 0.028, 0.02], [x, 1.595, 0.1], '#111111');
    const cap = () => add('hair', 'sphere', [0.215, 0.2, 0.235], [0, 1.625, -0.025], hc);
    switch (look.head) {
      case 'short_hair': cap(); break;
      case 'long_hair': cap(); add('hair-back', 'sphere', [0.27, 0.48, 0.16], [0, 1.49, -0.07], hc); break;
      case 'bun': cap(); add('bun', 'sphere', [0.12, 0.12, 0.12], [0, 1.75, -0.06], hc); break;
      case 'big_hair': add('hair', 'sphere', [0.36, 0.33, 0.32], [0, 1.65, -0.075], hc); break;
      case 'cap': add('cap', 'sphere', [0.225, 0.2, 0.25], [0, 1.65, -0.01], hc); add('brim', 'box', [0.17, 0.018, 0.14], [0, 1.655, 0.16], hc); break;
      case 'sun_hat': add('brim', 'cylinder', [0.46, 0.02, 0.46], [0, 1.66, 0], hc); add('crown', 'cylinder', [0.22, 0.13, 0.24], [0, 1.72, 0], hc); break;
      case 'round_cap': add('crown', 'cylinder', [0.205, 0.11, 0.24], [0, 1.695, 0], hc); break;
      case 'headscarf': add('scarf', 'sphere', [0.25, 0.32, 0.26], [0, 1.6, -0.045], hc); add('drape', 'sphere', [0.38 * w, 0.3, 0.28 * d], [0, 1.39, 0], hc); break;
      default: break; // bald
    }
  }
  if (look.carry === 'backpack') {
    const back = -0.11 * d;
    add('backpack', 'box', [0.33, 0.46, 0.18], [0, 1.18, back - 0.08], '#6b6a2f');
    for (const x of [-0.11, 0.11]) add(x < 0 ? 'strapL' : 'strapR', 'box', [0.045, 0.36, 0.02], [x * w, 1.24, 0.105 * d], '#3f3e1b');
  }
  if (look.carry === 'guitar_case') {
    const back = -0.11 * d - 0.07;
    add('case', 'box', [0.38, 0.52, 0.13], [-0.06, 0.98, back], '#2b1d14', 'body', -16);
    add('case-neck', 'box', [0.13, 0.62, 0.1], [0.095, 1.52, back], '#2b1d14', 'body', -16);
  }
  return out;
}
