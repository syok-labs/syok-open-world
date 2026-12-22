// Ten starting templates, each a valid world file (see world.mjs). Items use kinds from kinds.mjs.
import { createWorld, validateWorld, saveWorld } from './world.mjs';
import { KINDS } from './kinds.mjs';

function make(name, ground, build, cast = []) {
  const w = createWorld(name);
  const counts = {};
  const add = (layer, list) => { for (const [kind, x, z, params, rotY] of list) {
    counts[kind] = (counts[kind] ?? 0) + 1;
    const item = { id: `${kind}-${counts[kind]}`, kind, label: 'generated', position: [x, 0, z] };
    if (params) item.params = params;
    if (rotY) item.rotationY = rotY;
    w.layers[layer].items.push(item);
  } };
  add('ground', ground); add('build', build); add('cast', cast);
  return w;
}
const row = (kind, n, x0, z0, dx, dz, params) => Array.from({ length: n }, (_, i) => [kind, x0 + i * dx, z0 + i * dz, params]);

export const TEMPLATES = {
  seaside_town: () => make('Seaside town', [['pond', -30, 20, { radius: 20 }], ['road', 0, 0, { length: 60, width: 6 }]],
    [['lighthouse', 30, -10, { height: 30 }], ['pier', 20, 12, { length: 24 }], ['boat', 28, 18], ['boat', 18, 22, { length: 8 }],
     ...row('house', 4, -20, -8, 10, 0), ...row('shop', 2, -10, 10, 14, 0), ['lamp_post', -5, 4], ['lamp_post', 10, 4], ['bench', 0, 5]]),
  village: () => make('Village', [['road', 0, 0, { length: 50, width: 5 }], ['pond', 15, 18, { radius: 5 }]],
    [...row('house', 3, -15, -8, 12, 0), ...row('house', 2, -10, 10, 14, 0), ['shop', 20, -10], ['tree', -22, 14], ['tree', 25, 10], ['fence', -10, 18, { length: 12 }], ['lamp_post', 0, 4]]),
  city_block: () => make('City block', [['road', 0, -20, { length: 80, width: 8 }], ['road', 0, 20, { length: 80, width: 8 }]],
    [...row('shop', 3, -20, -6, 20, 0, { height: 9 }), ...row('warehouse', 2, -10, 6, 24, 0), ...row('lamp_post', 5, -30, -14, 15, 0), ['car', -10, -20], ['car', 15, 20], ['bench', 5, 12], ['sign', 0, -13]]),
  farm: () => make('Farm', [['pond', 25, 15, { radius: 6 }], ['hill_marker', -30, -20, { radius: 14 }]],
    [['house', 0, 0, { width: 10, depth: 8 }], ['warehouse', 20, -12, { width: 18, depth: 12 }], ['fence', -15, 15, { length: 30 }], ['fence', -15, 25, { length: 30 }],
     ...row('tree', 4, -25, -10, 6, 3), ['rock', 12, 20], ['bush', -5, 7], ['road', 0, 12, { length: 40, width: 4 }]]),
  forest_camp: () => make('Forest camp', [['hill_marker', 25, -25, { radius: 12 }]],
    [['tent', -3, 0], ['tent', 4, 2], ['tent', 0, -5, { radius: 3 }], ['flag', 8, -4], ['rock', -8, 5], ['rock', 9, 8], ['bench', 0, 6],
     ...row('tree', 6, -24, -22, 8, 0, { conifer: 1, height: 10 }), ...row('tree', 6, -24, 22, 8, 0, { height: 8 }), ['bush', -12, 0], ['bush', 12, -2]]),
  harbour_dock: () => make('Harbour dock', [['pond', 0, 25, { radius: 25 }]],
    [['pier', 0, 0, { length: 40, width: 5 }], ['crane', -20, -8], ['crane', 20, -8], ...row('container', 4, -18, -16, 12, 0), ['warehouse', 0, -30], ['boat', 10, 6, { length: 12, width: 4 }], ['boat', -12, 8], ['lamp_post', -5, 3], ['sign', 15, -4]]),
  airfield_strip: () => make('Airfield strip', [['road', 0, 0, { length: 100, width: 14 }]],
    [['warehouse', -20, -20, { width: 30 }], ['tower', 25, -18, { radius: 2, height: 14 }], ['flag', 35, -10], ...row('lamp_post', 6, -40, 9, 16, 0, { height: 2 }), ['car', -5, -12], ['container', 10, -25], ['sign', 0, -9]]),
  market_street: () => make('Market street', [['road', 0, 0, { length: 60, width: 8 }]],
    [...row('shop', 4, -24, -10, 16, 0), ...row('shop', 3, -16, 10, 16, 0), ...row('lamp_post', 4, -22, 5, 14, 0), ['bench', -8, 6], ['bench', 12, -6], ['sign', 0, 6], ['arch', 0, -22, { width: 8, height: 7 }], ['flag', 28, 6]]),
  castle_ground: () => make('Castle ground', [['hill_marker', 0, 0, { radius: 30, height: 8 }], ['road', 0, 35, { length: 40, width: 5 }]],
    [['tower', -15, -15, { height: 24 }], ['tower', 15, -15, { height: 24 }], ['tower', -15, 15, { height: 24 }], ['tower', 15, 15, { height: 24 }],
     ['wall', 0, -15, { length: 30, height: 8 }], ['wall', 0, 15, { length: 30, height: 8 }], ['arch', 0, 16, { width: 6, height: 8 }], ['house', 0, 0, { width: 12, depth: 10, height: 8, roofHeight: 4 }], ['flag', 0, 0, { poleHeight: 18 }], ['stairs', 0, 22]]),
  empty_field: () => make('Empty field', [['hill_marker', 40, 40, { radius: 15 }]], [['rock', -6, 4], ['tree', 8, -5], ['bush', 3, 6]]),
};

export const TEMPLATE_NAMES = Object.keys(TEMPLATES);
export function buildTemplate(name) {
  if (!Object.hasOwn(TEMPLATES, name)) throw new Error(`unknown template "${name}"`);
  const w = TEMPLATES[name]();
  const errors = validateWorld(w);
  if (errors.length) throw new Error(`template "${name}" invalid: ${errors.join('; ')}`);
  for (const l of ['ground', 'build', 'cast']) for (const it of w.layers[l].items) if (!KINDS[it.kind]) throw new Error(`template "${name}" uses unknown kind "${it.kind}"`);
  return w;
}
export const templateText = (name) => saveWorld(buildTemplate(name));
