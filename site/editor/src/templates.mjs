// Eighteen starting templates, each a valid world file (see world.mjs). Items use kinds from kinds.mjs.
import { createWorld, validateWorld, saveWorld } from './world.mjs';
import { kindDef } from './kinds.mjs';
import { createTerrain, TERRAIN_KIND } from './terrain.mjs';

function make(name, ground, build, cast = []) {
  const w = createWorld(name);
  const counts = {};
  const add = (layer, list) => { for (const [kind, x, z, params, rotY, y = 0] of list) {
    counts[kind] = (counts[kind] ?? 0) + 1;
    const item = { id: `${kind}-${counts[kind]}`, kind, label: 'generated', position: [x, y, z] };
    if (params) item.params = params;
    if (rotY) item.rotationY = rotY;
    w.layers[layer].items.push(item);
  } };
  add('ground', ground); add('build', build); add('cast', cast);
  return w;
}
const row = (kind, n, x0, z0, dx, dz, params) => Array.from({ length: n }, (_, i) => [kind, x0 + i * dx, z0 + i * dz, params]);

// The castle hill is real ground, not a dome marker: a flat top `height` m up for the buildings, sloping to nothing `run` m further out.
function hill(world, { top, height, run }) {
  const t = createTerrain({ size: 49, cell: 2 }), half = ((t.size - 1) * t.cell) / 2;
  for (let j = 0; j < t.size; j++) for (let i = 0; i < t.size; i++) {
    const x = i * t.cell - half, z = j * t.cell - half;
    const d = Math.pow(x ** 6 + z ** 6, 1 / 6);   // a square hill with rounded corners
    t.heights[j * t.size + i] = Math.round(height * Math.min(1, Math.max(0, (top + run - d) / run)) * 1000) / 1000;
  }
  world.layers.ground.items.unshift({ ...t, position: [-half, 0, -half], shaped: true });
  return world;
}

export const TEMPLATES = {
  seaside_town: () => make('Seaside town', [['pond', -30, 20, { radius: 20 }], ['road', 0, 0, { length: 60, width: 6 }]],
    [['lighthouse', 30, -10, { height: 30 }], ['pier', 20, 12, { length: 24 }], ['boat', 28, 18], ['boat', 18, 22, { length: 8 }],
     ...row('house', 4, -20, -8, 10, 0), ...row('shop', 2, -10, 10, 14, 0), ['lamp_post', -5, 4], ['lamp_post', 10, 4], ['bench', 0, 5]]),
  village: () => make('Village', [['road', 0, 0, { length: 50, width: 5 }], ['pond', 15, 18, { radius: 5 }]],
    [...row('house', 3, -15, -8, 12, 0), ...row('house', 2, -10, 10, 14, 0), ['shop', 20, -10], ['tree', -22, 14], ['tree', 25, 10], ['fence', -10, 18, { length: 12 }], ['lamp_post', 0, 4]]),
  city_block: () => make('City block', [['road', 0, -20, { length: 80, width: 8 }], ['road', 0, 20, { length: 80, width: 8 }]],
    [...row('shop', 3, -20, -6, 20, 0, { height: 9 }), ...row('warehouse', 2, -10, 6, 24, 0), ...row('lamp_post', 5, -30, -14, 15, 0), ['car', -10, -20], ['car', 15, 20], ['bench', 5, 12], ['sign', 0, -13]]),
  farm: () => make('Farm', [['pond', 25, 15, { radius: 6 }], ['hill_marker', -34, -24, { radius: 14 }]],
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
  castle_ground: () => hill(make('Castle ground', [['road', 0, 35, { length: 40, width: 5 }]],
    [...[['tower', -15, -15, { height: 24 }], ['tower', 15, -15, { height: 24 }], ['tower', -15, 15, { height: 24 }], ['tower', 15, 15, { height: 24 }],
      ['wall', 0, -15, { length: 30, height: 8 }], ['wall', 0, 15, { length: 30, height: 8 }], ['arch', 0, 16, { width: 6, height: 8 }], ['house', 0, 0, { width: 12, depth: 10, height: 8, roofHeight: 4 }], ['flag', 0, 0, { poleHeight: 18 }]]
      .map(([kind, x, z, params]) => [kind, x, z, params, 0, 6]),
    ['stairs', 0, 32, { steps: 24, stepHeight: 0.25, stepDepth: 0.5, width: 3 }, 180]]), { top: 20, height: 6, run: 12 }),
  street_scene: () => make('Street scene', [['road', 0, 0, { length: 90, width: 8 }], ['road', 32, 0, { length: 50, width: 6 }, 90]],
    [...row('shop', 3, -30, -12, 20, 0, { height: 7 }), ...row('house', 3, -30, 13, 20, 0), ['bus_stop', -14, -6.3], ['traffic_light', 27, 5], ['traffic_light', 37, -5],
     ...row('lamp_post', 5, -36, 5.5, 18, 0), ['car', -20, 2], ['car', 12, -2, { bodyColour: 1 }], ['bench', 4, -6], ['sign', 20, -6.5], ['tree', -40, 8], ['tree', 44, -10], ['bush', -4, 7.5]]),
  village_square: () => make('Village square', [['road', 0, 30, { length: 70, width: 6 }]],
    [['fountain', 0, 0, { radius: 4 }], ['statue', 0, -12], ...row('house', 4, -24, -26, 16, 0), ['shop', -28, 0, null, 90], ['shop', 28, 0, null, 270], ['shop', -28, 14, null, 90], ['shop', 28, 14, null, 270],
     ['bench', -8, 0, null, 90], ['bench', 8, 0, null, 270], ['bench', 0, 8], ...row('lamp_post', 4, -18, 18, 12, 0), ['tree', -20, -12], ['tree', 20, -12], ['flag', 0, -20], ['arch', 0, 23, { width: 8, height: 6 }]]),
  warehouse_yard: () => make('Warehouse yard', [['road', 0, 32, { length: 90, width: 10 }]],
    [['warehouse', 0, -14, { width: 44, depth: 24, height: 9 }], ...row('pallet_rack', 4, -12, 8, 8, 0), ['forklift', -16, 18], ['forklift', 14, 22, null, 90],
     ...row('crate_stack', 3, 20, 4, 5, 0), ...row('container', 3, -30, 12, 0, 6), ['car', 30, 28], ['sign', 0, 2.5], ...row('lamp_post', 4, -30, 26, 20, 0), ['fence', -30, 40, { length: 30 }], ['flag', 32, -4]]),
  city_park: () => make('City park', [['pond', -16, 10, { radius: 8 }], ['hill_marker', 36, -12, { radius: 14, height: 4 }], ['road', 0, 34, { length: 70, width: 5 }]],
    [['fountain', 6, -6], ['gazebo', 20, 8], ['statue', 6, -16], ['bridge', -16, 10, { length: 20, width: 3 }], ...row('picnic_table', 3, 12, 20, 6, 0), ['swing_set', -26, -10], ['swing_set', -26, -20, { width: 4 }],
     ...row('bench', 4, -2, 1, 5, 0), ...row('tree', 6, -34, -30, 12, 0), ...row('tree', 4, -30, 24, 14, 0), ['bush', 0, -12], ['bush', 12, -14], ['lamp_post', 0, 8], ['lamp_post', 16, 8], ['fence', -10, 30, { length: 24 }]]),
  concert_stage: () => make('Concert stage', [['road', 0, 44, { length: 90, width: 8 }]],
    [['stage', 0, -24, { width: 30, depth: 12, height: 1.6 }], ['truss', -16, -16, { length: 10, height: 7 }], ['truss', 16, -16, { length: 10, height: 7 }], ['truss', 0, -16, { length: 24, height: 8 }],
     ...row('speaker_stack', 2, -19, -12, 38, 0, { height: 3 }), ...row('barrier_fence', 8, -14, -10, 4, 0, { length: 3.8 }),
     ['tent_marquee', -34, 6, { width: 8, depth: 8 }], ['tent_marquee', 34, 6, { width: 8, depth: 8 }], ['food_stall', -34, 18], ['food_stall', 34, 18], ['food_stall', 26, 28, null, 270],
     ['forklift', -30, -24], ...row('crate_stack', 2, -34, -30, 6, 0), ...row('lamp_post', 4, -30, 38, 20, 0), ...row('flag', 3, -20, -40, 20, 0), ...row('tree', 5, -40, -42, 20, 0)]),
  outdoor_market: () => make('Outdoor market', [['road', 0, 30, { length: 80, width: 8 }]],
    [...row('market_table', 5, -16, -8, 8, 0), ...row('market_table', 5, -16, 4, 8, 0), ...row('tent_marquee', 3, -20, -20, 20, 0, { width: 8, depth: 6 }), ...row('food_stall', 3, -20, 16, 20, 0),
     ['fountain', 0, 14, { radius: 2 }], ['tram_stop', 30, 22, { length: 8 }], ['bench', -30, 8], ['bench', 30, -6], ...row('lamp_post', 4, -30, 22, 20, 0), ['sign', 0, 22], ['flag', -34, -24],
     ['tree', -36, 0], ['tree', 36, 2], ['bush', -34, 14], ['bush', 34, 12], ['car', 10, 30], ['crate_stack', 24, -14], ['shipping_pallet', 28, -12], ['shipping_pallet', 30, -10, { loadHeight: 1.6 }]]),
  construction_site: () => make('Construction site', [['road', 0, 36, { length: 90, width: 10 }], ['hill_marker', -40, -30, { radius: 12, height: 3 }]],
    [['scaffolding', -14, -14, { width: 12, height: 10 }], ['scaffolding', 6, -14, { width: 8, height: 6 }], ['scaffolding', 20, -14, { width: 8, height: 14, depth: 2 }],
     ['crane', -28, -20, { height: 30, jibLength: 24 }], ...row('container', 3, -30, 8, 0, 6), ...row('shipping_pallet', 4, 0, 6, 3, 0), ...row('shipping_pallet', 3, 0, 10, 3, 0, { loadHeight: 1.8 }),
     ['crate_stack', 14, 8], ['crate_stack', 18, 10], ['forklift', 8, 18], ['forklift', 22, 18, null, 90], ['warehouse', 30, 2, { width: 14, depth: 10 }], ['truss', -4, 20, { length: 12, height: 3 }],
     ...row('barrier_fence', 10, -32, 28, 4.4, 0, { length: 4.2 }), ['sign', -34, 24], ['sign', 36, 24], ...row('lamp_post', 3, -20, 30, 20, 0), ['rock', -22, -2], ['rock', 34, -20], ['car', 16, 38]]),
  festival_grounds: () => make('Festival grounds', [['pond', 34, 20, { radius: 9 }], ['road', 0, 46, { length: 90, width: 8 }]],
    [['stage', 0, -28, { width: 24, depth: 10, height: 1.4 }], ['truss', 0, -20, { length: 20, height: 7 }], ...row('speaker_stack', 2, -15, -20, 30, 0, { height: 3 }), ...row('barrier_fence', 6, -12, -14, 4.2, 0, { length: 4 }),
     ...row('tent_marquee', 4, -30, 0, 20, 0, { width: 7, depth: 7 }), ...row('food_stall', 4, -30, 14, 20, 0), ...row('picnic_table', 4, -18, 26, 12, 0), ['gazebo', 20, 20], ['fountain', 0, 10, { radius: 3 }],
     ['tram_stop', -30, 40, { length: 8 }], ['bus_stop', 30, 40], ...row('flag', 4, -36, -10, 24, 0), ...row('lamp_post', 4, -30, 36, 20, 0), ...row('tree', 5, -40, -40, 20, 0), ['bush', -10, 20], ['bush', 12, 24], ['bench', 8, 10], ['bench', -8, 10]]),
  empty_field: () => make('Empty field', [['hill_marker', 40, 40, { radius: 15 }]], [['rock', -6, 4], ['tree', 8, -5], ['bush', 3, 6]]),
};

export const TEMPLATE_NAMES = Object.keys(TEMPLATES);
export function buildTemplate(name) {
  if (!Object.hasOwn(TEMPLATES, name)) throw new Error(`unknown template "${name}"`);
  const w = TEMPLATES[name]();
  const errors = validateWorld(w);
  if (errors.length) throw new Error(`template "${name}" invalid: ${errors.join('; ')}`);
  for (const l of ['ground', 'build', 'cast']) for (const it of w.layers[l].items) if (it.kind !== TERRAIN_KIND && !kindDef(it.kind)) throw new Error(`template "${name}" uses unknown kind "${it.kind}"`);
  return w;
}
export const templateText = (name) => saveWorld(buildTemplate(name));
