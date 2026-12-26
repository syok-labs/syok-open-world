// What each plain part of each kind is made of, what glows, and how it ages. Pure tables and pure functions: no DOM, no three.js.
//
// ruleFor({ kind, type, colour, material }) -> { is, texture, roughness, metalness, glass, glow, wear }
//   is      a plain word for what it is ('brick', 'wood', 'glass', 'window' ...)
//   texture a name from surfacepatterns.mjs, or null (smooth)
//   glass   'see' (you see through it) | 'pane' (a shiny window with a wall behind it) | null
//   glow    null | { role, when: 'dark'|'always', strength, colour? }
//   wear    { dirt, streak, fade, moss, rust } each 0..1, how much that sign of age applies to this surface
import { isAnimalKind } from './kinds-animals.mjs';

// The colours of the kinds (src/kinds*.mjs), by what they are.
export const COLOUR_NAMES = Object.freeze({
  '#8a5a33': 'wood', '#5a4330': 'wood', '#b9895a': 'wood', '#c49a6c': 'wood',
  '#8d9096': 'stone', '#8d877c': 'stone', '#b7b2a6': 'stone',
  '#d9c9a8': 'plaster', '#e8e4da': 'plaster', '#c99a5b': 'plaster', '#e6dcc8': 'plaster',
  '#8b3a2f': 'rooftile', '#a85a48': 'brick', '#9c4a3a': 'brick', '#a85a3a': 'clay', '#b0623f': 'clay',
  '#9a9a96': 'concrete', '#a9a9a3': 'concrete', '#c4bfb3': 'concrete', '#999da3': 'concrete', '#c4c4bc': 'concrete',
  '#6c7a89': 'metal', '#8a96a3': 'metal', '#d9dde0': 'metal', '#c3c9ce': 'metal', '#7f8b80': 'metal',
  '#34363a': 'asphalt', '#4a4d52': 'asphalt', '#4a4d55': 'asphalt', '#7d776d': 'gravel', '#b5533f': 'asphalt',
  '#6aa84f': 'grass', '#7fa861': 'grass', '#5f9e48': 'grass',
  '#d8c690': 'sand', '#9b7b55': 'earth', '#a58862': 'earth',
  '#9fd3e6': 'glass', '#5d7f93': 'window', '#cfeaf5': 'window', '#6f9ab4': 'bluewall',
  '#3f7d3a': 'leaf', '#7fa348': 'leaf', '#4f8a4a': 'leaf', '#2f6030': 'leaf', '#3a78b5': 'water',
  '#f2a7c3': 'leaf', '#f7f0ee': 'leaf', '#b8402a': 'leaf', '#d97a22': 'leaf', '#d9ac2b': 'leaf', '#7a6a5c': 'wood',   // blossom, autumn and bare trees (kinds-trees.mjs)
  '#f2f2f2': 'white', '#f7f7f4': 'white', '#eef3f7': 'white', '#c0392b': 'red', '#e8c547': 'yellow', '#2e5fa8': 'blue',
  '#3b3f45': 'dark', '#222428': 'black', '#23262b': 'black',
  '#4fd06a': 'led', '#4aa3ff': 'led',
});
export const colourName = (hex) => COLOUR_NAMES[String(hex).toLowerCase()] ?? 'other';

// The Look's grass is darker and less yellow than the flat colours, which under its light read as a lime toy lawn. Every green of grass the Look
// draws goes through this one step (ground paint, mounds, lawns, tufts), so they stay matched. The plain look, exports and the map never use it.
// The numbers are how much of the red, green and blue light is kept.
export const GRASS_SHADE = Object.freeze([0.55, 0.46, 0.4]);
export function grassShade(hex) {
  const bytes = GRASS_SHADE.map((keep, i) => {
    const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255, lin = (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * keep;
    return Math.round((lin <= 0.0031308 ? lin * 12.92 : 1.055 * lin ** (1 / 2.4) - 0.055) * 255);
  });
  return `#${bytes.map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

const S = (texture, roughness, metalness = 0, wear = {}) => ({ texture, roughness, metalness, wear: { dirt: 1, streak: 1, fade: 1, moss: 0, rust: 0, ...wear } });
// What a word is drawn as.
export const SURFACES = Object.freeze({
  wood: S('wood', 0.72, 0, { moss: 0.15 }),
  stone: S('stone', 0.92, 0, { moss: 1 }),
  plaster: S('plaster', 0.9, 0, { streak: 0.6, fade: 0.7 }),
  brick: S('brick', 0.9, 0, { moss: 0.35 }),
  concrete: S('concrete', 0.93, 0, { moss: 0.5 }),
  rooftile: S('rooftile', 0.8, 0, { moss: 0.9, dirt: 0.3 }),
  clay: S('plaster', 0.85, 0, { moss: 0.5 }),
  metal: S('metal', 0.42, 0.85, { rust: 1, streak: 0.6 }),
  asphalt: S('asphalt', 0.93, 0, { streak: 0, dirt: 0.3 }),
  gravel: S('asphalt', 0.95, 0, { streak: 0, rust: 0.3 }),
  grass: S('grass', 1, 0, { dirt: 0, streak: 0, fade: 0.6 }),
  sand: S('sand', 1, 0, { dirt: 0.2, streak: 0 }),
  earth: S('sand', 1, 0, { dirt: 0.2, streak: 0 }),
  white: S('paint', 0.6, 0, { streak: 1 }),
  red: S('paint', 0.5), yellow: S('paint', 0.5), blue: S('paint', 0.5),
  dark: S('paint', 0.55, 0.25, { rust: 0.45 }),
  black: S(null, 0.7),
  bluewall: S('plaster', 0.6),
  cloth: S('fabric', 0.95, 0, { streak: 0, moss: 0 }),
  water: S(null, 0.12, 0, { dirt: 0, streak: 0, fade: 0 }),
  leaf: S(null, 0.85, 0, { dirt: 0, streak: 0, fade: 0.6 }),
  led: S(null, 0.4, 0, { dirt: 0, streak: 0, fade: 0 }),
  window: S(null, 0.08, 0.35, { dirt: 0.25, streak: 0.3, fade: 0.2 }),
  glass: S(null, 0.05, 0, { dirt: 0.15, streak: 0.15, fade: 0 }),
  mirror: S(null, 0.04, 1, { dirt: 0, streak: 0, fade: 0 }),
  screen: S(null, 0.15, 0, { dirt: 0, streak: 0, fade: 0 }),
  skin: S(null, 0.8, 0, { dirt: 0, streak: 0, fade: 0, rust: 0 }),
});

// Kinds whose glass has open air behind it, so you see through it. Every other glass part sits on a closed body (a house, a car) and is drawn
// as a shiny window: seeing through it would only show the wall or the empty inside of the box.
export const SEE_THROUGH_KINDS = Object.freeze(['bus_stop', 'tram_stop']);
const PANE_KINDS = ['house', 'shop', 'window_frame', 'train_carriage', 'bus_vehicle', 'lorry', 'car', 'aeroplane', 'tower_block'];
// Which windows light up after dark.
const LIT_WINDOWS = ['house', 'shop', 'window_frame', 'train_carriage', 'bus_vehicle', 'tower_block'];
const SCREEN_KINDS = ['screen', 'hospital_bed'];
// Cloth: what hangs or covers.
const CLOTH = { curtain: null, clothes_rail: null, seat_row: ['red', 'blue'], barber_chair: ['red'], tent: ['yellow'], flag: ['red'], sofa: ['blue', 'dark'], bed: ['white'], hospital_bed: ['white'], beach_umbrella: ['red', 'blue', 'yellow'] };
// Kinds that move or are alive: no patterns and no signs of age.
const ALIVE = (kind) => kind === 'person' || isAnimalKind(kind);

// THE TABLE OF WHAT GLOWS. kind + colour word (+ shape) -> glow. 'dark' means only after sunset; 'always' means day and night.
export const GLOW_TABLE = Object.freeze([
  { kind: 'lamp_post', is: 'yellow', type: 'sphere', role: 'lamp', when: 'dark', strength: 2.6, colour: '#ffd9a0' },
  { kind: 'lighthouse', is: 'yellow', type: 'cylinder', role: 'lamp', when: 'dark', strength: 3, colour: '#fff0c0' },
  { kind: 'traffic_light', is: 'red', type: 'sphere', role: 'signal', when: 'always', strength: 2.2, colour: '#ff3b28' },
  { kind: 'traffic_light', is: 'yellow', type: 'sphere', role: 'signal', when: 'always', strength: 2.2, colour: '#ffb421' },
  { kind: 'traffic_light', is: 'leaf', type: 'sphere', role: 'signal', when: 'always', strength: 2.2, colour: '#2dff7a' },
  { kind: 'screen', is: 'glass', role: 'screen', when: 'always', strength: 0.9, colour: '#8fc8ff' },
  { kind: 'hospital_bed', is: 'glass', role: 'screen', when: 'always', strength: 0.9, colour: '#7dffb0' },
  { kind: 'server_rack', is: 'led', role: 'screen', when: 'always', strength: 1.8 },
  { kind: 'cinema_screen', is: 'white', role: 'screen', when: 'always', strength: 0.8 },
  { kind: 'cinema_screen', is: 'bluewall', role: 'screen', when: 'always', strength: 0.8 },
  { kind: 'cinema_screen', is: 'yellow', role: 'screen', when: 'always', strength: 1 },
  { kind: 'sign', is: 'white', role: 'sign', when: 'dark', strength: 0.55 },
  { kind: 'bus_stop', is: 'blue', role: 'sign', when: 'dark', strength: 0.6 },
  { kind: 'tram_stop', is: 'blue', role: 'sign', when: 'dark', strength: 0.6 },
  ...LIT_WINDOWS.map((kind) => ({ kind, is: kind === 'tower_block' ? 'window' : 'glass', role: 'window', when: 'dark', strength: 1.1, colour: '#ffc977' })),
  { kind: 'tower_block', is: 'glass', role: 'window', when: 'dark', strength: 1.1, colour: '#ffc977' },
]);
export const glowFor = (kind, is, type) => GLOW_TABLE.find((g) => g.kind === kind && g.is === is && (!g.type || g.type === type)) ?? null;

export function ruleFor({ kind, type = 'box', colour, material }) {
  const preset = typeof material === 'string' ? material : material?.name;
  const own = colourName(colour);
  let is = own, glass = null;
  if (preset) {
    // the material picker wins: every part of the item is made of the one thing picked
    is = preset === 'plaster' || preset === 'brick' || preset === 'concrete' || preset === 'wood' || preset === 'metal' || preset === 'grass' || preset === 'asphalt' ? preset : 'glass';
    if (is === 'glass') glass = 'see';
  } else if (ALIVE(kind)) is = 'skin';
  else {
    if (own === 'glass') {
      if (SEE_THROUGH_KINDS.includes(kind)) glass = 'see';
      else if (SCREEN_KINDS.includes(kind)) is = 'screen';
      else if (kind === 'washbasin') is = type === 'box' ? 'mirror' : 'water';
      else if (kind === 'bathtub' || kind === 'toilet') is = 'water';
      else if (PANE_KINDS.includes(kind)) { is = 'window'; glass = 'pane'; }
      else { is = 'window'; glass = 'pane'; }
    } else if (own === 'window') glass = 'pane';
    if (Object.hasOwn(CLOTH, kind) && (CLOTH[kind] === null ? own !== 'metal' : CLOTH[kind].includes(own))) is = 'cloth';
    if (kind === 'curtain') is = 'cloth';
  }
  const base = SURFACES[is] ?? S(null, 0.8);
  const alive = ALIVE(kind);
  const glow = preset || alive ? null : glowFor(kind, own, type);
  const wear = alive ? { dirt: 0, streak: 0, fade: 0, moss: 0, rust: 0 } : { ...base.wear };
  if (glow) { wear.dirt = 0; wear.streak = 0; wear.fade = 0; wear.moss = 0; wear.rust = 0; }
  return { is, texture: base.texture, roughness: base.roughness, metalness: base.metalness, glass, glow, wear };
}

// Signs of age. `wear` is world.finish.wear (0 new .. 1 old). The result is what the shader is given.
export const DEFAULT_WEAR = 0.3;
export function wearAmounts(rule, wear = DEFAULT_WEAR) {
  const w = Math.max(0, Math.min(1, Number.isFinite(wear) ? wear : DEFAULT_WEAR));
  return { dirt: rule.wear.dirt * w, streak: rule.wear.streak * w, fade: rule.wear.fade * w, moss: rule.wear.moss * w * w ** 0.3, rust: rule.wear.rust * w };
}

// Is it dark enough for lamps? From the direction toward the sun (y is its height): on from just before the sun sets, off by day.
export const darkness = (sunDir) => Math.max(0, Math.min(1, (0.1 - (sunDir?.[1] ?? 1)) / 0.15));

// Small real lights under the nearest lamps at night. More than this many are only bright, not lighting.
export const LAMP_LIGHTS = Object.freeze({ good: 3, best: 6 });
export function nearestLamps(lamps, from, cap) {
  const d = (p) => (p[0] - from[0]) ** 2 + (p[1] - from[1]) ** 2 + (p[2] - from[2]) ** 2;
  return lamps.map((p, i) => ({ p, i, d: d(p) })).sort((a, b) => a.d - b.d || a.i - b.i).slice(0, Math.max(0, cap)).map((x) => x.p);
}

// Where a point of a surface falls in its pattern, in METRES, so a brick is brick-sized on any size of wall. p is the point in the item's own
// space (metres), n the direction the surface faces there. `round` is for posts and towers (the pattern goes around them); `grain` turns the
// pattern to run along the longer side of the part (wood, brushed metal). The shader in surfacedraw.mjs does exactly this.
export function patternAt(p, n, { size = [1, 1, 1], offset = [0, 0, 0], round = false, grain = false } = {}) {
  const [ax, ay, az] = n.map(Math.abs), swap = (a, b) => grain && size[b] > size[a];
  if (round && ay < 0.75) {
    const x = p[0] - offset[0], z = p[2] - offset[2];
    const uv = [Math.atan2(x, z) * ((size[0] + size[2]) / 4), p[1]];
    return swap(0, 1) ? [uv[1], uv[0]] : uv;
  }
  const [a, b] = ay > ax && ay > az ? [0, 2] : ax > az ? [2, 1] : [0, 1];
  return swap(a, b) ? [p[b], p[a]] : [p[a], p[b]];
}
