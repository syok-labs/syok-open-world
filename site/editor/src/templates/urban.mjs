// Urban place templates for the Templates catalogue: streets, buildings, city, towns and villages, industrial, transport and events.
// Each entry's world() builds a complete world from kinds.mjs shapes. Deterministic: no clock, no random numbers, no network, no DOM.
// Axes: +x east, +z south (the default view looks from the south). A building's front faces +z; turn 180 to face north, 90 east, 270 west.
import { createWorld } from '../world.mjs';

// Ground tones of the city_ground kind (src/kinds-urban.mjs).
const GRASS = 0, PAVE = 1, EARTH = 2, SAND = 3, CONCRETE = 4, ASPHALT = 5, WATER = 6, COURT = 7, TRACK = 8, PAINT = 9;
const r2 = (v) => { const n = Math.round(v * 100) / 100; return n === 0 ? 0 : n; };

// One item: [kind, x, z, params?, rotationY?, y?]
const row = (kind, n, x, z, dx, dz, params, rotY, y) => Array.from({ length: n }, (_, i) => [kind, r2(x + i * dx), r2(z + i * dz), params, rotY, y]);
const patch = (x, z, width, depth, tone) => ['city_ground', x, z, { width, depth, tone }];
const road = (x, z, length, width, rotY) => ['road', x, z, { length, width }, rotY];
const block = (x, z, width, depth, floors, tone, rotY, y) => ['tower_block', x, z, { width, depth, floors, tone }, rotY, y];
const house = (x, z, width, depth, height, rotY, y) => ['house', x, z, { width, depth, height }, rotY, y];
const shop = (x, z, width, height, rotY) => ['shop', x, z, { width, height }, rotY];
const tree = (x, z, height = 6, y) => ['tree', x, z, { height }, 0, y];
const car = (x, z, tone = 0, rotY = 0, y) => ['car', x, z, { bodyColour: tone }, rotY, y];
const lamp = (x, z, y) => ['lamp_post', x, z, undefined, 0, y];
const chimney = (x, z, height) => ['column', x, z, { radius: 1.6, height }, 0, 0, 'brick'];
// Cast: a person [x, z, heading, y?, scale?] and a small crowd { crowd: n, at: [x, z], heading }.
const crowd = (count, x, z, heading = 0) => ({ crowd: count, at: [x, z], heading });

function make(name, hour, ground, build, people = []) {
  const w = createWorld(name);
  const counts = {};
  const add = (layer, list) => { for (const [kind, x, z, params, rotY, y, material] of list) {
    counts[kind] = (counts[kind] ?? 0) + 1;
    const item = { id: `${kind}-${counts[kind]}`, kind, label: 'generated', position: [x, y ?? 0, z] };
    if (params) item.params = { ...params };
    if (rotY) item.rotationY = rotY;
    if (material) item.material = material;
    w.layers[layer].items.push(item);
  } };
  add('ground', ground); add('build', build);
  let persons = 0, crowds = 0;
  for (const p of people) {
    if (Array.isArray(p)) {
      const [x, z, heading = 0, y = 0, scale = 1] = p;
      w.layers.cast.items.push({ id: `person-${++persons}`, kind: 'person', label: 'generated', position: [x, y, z], heading, scale });
    } else w.layers.cast.items.push({ id: `crowd-${++crowds}`, kind: 'crowd', label: 'generated', position: [p.at[0], 0, p.at[1]], heading: p.heading, scale: 1, count: p.crowd });
  }
  w.sky = { hour, weather: 'clear', amount: 1 };
  return w;
}

// ---- Streets ----
const highStreet = () => make('High street', 13,
  [patch(0, 0, 80, 34, PAVE), road(0, 0, 80, 9)],
  [...[-30, -18, -6, 6, 18, 30].flatMap((x, i) => [
    block(x, -12, 11, 8, 2 + (i % 2), [0, 1, 4, 5, 0, 1][i]), shop(x, 11.5, 11, [4, 5, 4, 4.5, 5, 4][i], 180)]),
    ...row('sign', 3, -24, -6.8, 24, 0, { width: 2.5, postHeight: 2.6 }),
    ...row('lamp_post', 5, -32, -5.3, 16, 0), ...row('lamp_post', 5, -24, 5.3, 16, 0), ['bench', -12, -6.4], ['bench', 12, 6.4, undefined, 180],
    car(-18, 2.2, 1), car(4, -2.2, 0, 180), car(22, 2.2, 2), ['bus_stop', -2, -6.2], ['zebra_crossing', 12, 0, { width: 9, length: 4 }]],
  [[12, -1, 0], [13, 2, 0], [-22, -6, 90], [-8, 6.5, 270], [6, -6.5, 90], [20, 6.6, 90], [28, -6, 270], [-30, 6.4, 90]]);

const crossroads = () => make('Traffic crossroads', 11,
  [patch(0, 0, 76, 76, PAVE), road(0, 0, 76, 12), road(0, 0, 76, 12, 90)],
  [block(-19, -19, 16, 16, 4, 0), block(19, -19, 16, 16, 6, 3), block(-19, 19, 16, 16, 2, 1, 180), block(19, 19, 16, 16, 3, 4, 180),
    ['traffic_light', 7, 7], ['traffic_light', -7, -7, undefined, 180], ['traffic_light', 7, -7, undefined, 90], ['traffic_light', -7, 7, undefined, 270],
    ['zebra_crossing', 9, 0, { width: 12, length: 4 }], ['zebra_crossing', -9, 0, { width: 12, length: 4 }],
    ['zebra_crossing', 0, 9, { width: 12, length: 4 }, 90], ['zebra_crossing', 0, -9, { width: 12, length: 4 }, 90],
    car(-20, 3, 0), car(-27, 3, 2), car(17, -3, 1, 180), car(3, 20, 2, 90), ['bus_vehicle', -3, -23, { length: 10, tone: 3 }, 270],
    ...row('lamp_post', 3, 10, 8, 12, 0), ...row('lamp_post', 3, -34, -8, 12, 0), ['sign', -8, 12]],
  [[9, 2, 180], [-9, -3, 0], [2, 9, 270], [-2, -9, 90], [8.5, 14, 0], [-12, 8.5, 90], [13, -8.5, 270]]);

const narrowAlley = () => make('Narrow alley', 16,
  [patch(0, 0, 30, 60, PAVE), patch(0, 0, 4.4, 52, CONCRETE)],
  [...[-19.5, -6.5, 6.5, 19.5].flatMap((z, i) => [
    block(-7, z, 12.8, 9.6, [3, 4, 3, 2][i], [1, 0, 5, 1][i], 90), block(7, z, 12.8, 9.6, [2, 3, 4, 3][i], [5, 1, 0, 3][i], 270)]),
    ...[-20, -7, 6, 19].map((z) => ['crate_stack', -1.7, z, { size: 0.55 }, 90]),
    ['sign', 1.8, -13, { width: 0.9, height: 0.7, postHeight: 2.6 }, 90], ['sign', -1.8, 0, { width: 0.9, height: 0.7, postHeight: 2.6 }, 90],
    lamp(1.9, -2), lamp(-1.9, 13), lamp(1.9, 25), ['crate_stack', 1.6, 12, { size: 0.5 }, 90], ['bush', 1.8, 2, { radius: 0.35 }], ['bush', -1.8, -13, { radius: 0.35 }],
    ['arch', 0, -26, { width: 4.4, height: 3.6, thickness: 0.6 }]],
  [[0.4, -10, 0], [-0.6, 3, 180], [0.7, 16, 180], [-0.3, 22, 0]]);

const roundabout = () => {
  const ring = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    return road(r2(Math.cos(a) * 13), r2(Math.sin(a) * 13), 4.2, 8, r2((Math.atan2(-Math.cos(a), -Math.sin(a)) * 180) / Math.PI));
  });
  return make('Roundabout', 10,
    [patch(0, 0, 90, 90, GRASS), ...ring, road(-30, 0, 30, 8), road(30, 0, 30, 8), road(0, -30, 30, 8, 90), road(0, 30, 30, 8, 90)],
    [['hill_marker', 0, 0, { radius: 8, height: 1 }], ['statue', 0, 0, { height: 6 }, 0, 0.98], ...[[5, 0], [-5, 0], [0, 5], [0, -5]].map(([x, z]) => ['bush', x, z, { radius: 0.9 }, 0, 0.85]),
      car(13, -1, 0, 90), car(-9, 9.3, 1, 225), car(-26, 2, 2), car(24, -2, 1, 180), car(2, 28, 0, 90), ['bus_vehicle', -2, -30, { length: 9, tone: 3 }, 270],
      ...[[-22, -22], [22, -22], [-22, 22], [22, 22]].flatMap(([x, z]) => [tree(x, z, 7), tree(x * 1.35, z, 5), tree(x, z * 1.35, 6)]),
      lamp(-18, -6), lamp(18, 6), lamp(6, -18), lamp(-6, 18), ['sign', -20, 6, undefined, 90], ['sign', 20, -6, undefined, 90], ['sign', 6, 20], ['sign', -6, -20]],
    [[22, 6, 270], [-22, -6, 90], [6, 24, 0]]);
};

const culDeSac = () => make('Cul-de-sac', 17,
  [patch(0, 0, 70, 80, GRASS), road(0, 14, 44, 8, 90), patch(0, -14, 22, 16, ASPHALT), patch(-6.5, 14, 3, 44, PAVE), patch(6.5, 14, 3, 44, PAVE)],
  [house(-18, 26, 9, 7, 3.2, 90), house(-18, 10, 9, 7, 3.2, 90), house(18, 26, 9, 7, 3.2, 270), house(18, 10, 9, 7, 3.2, 270),
    house(-19, -14, 9, 7, 5, 90), house(19, -14, 9, 7, 5, 270), house(-9, -30, 9, 7, 3.2), house(9, -30, 9, 7, 3.2),
    ...[18, 2].flatMap((z) => [patch(-11, z, 7, 3, CONCRETE), patch(11, z, 7, 3, CONCRETE)]),
    car(-11, 18, 1), car(11, 2, 2), car(3, -14, 0, 90),
    ...[[-27, 18], [27, 18], [-27, 2], [27, 2], [-20, -30], [20, -30], [0, -37]].map(([x, z]) => tree(x, z, 6)),
    ...row('fence', 3, -10, -35, 10, 0, { length: 9 }), ['bush', -10, 7], ['bush', 10, 22], ['bush', -10, -22], ['bush', 10, -22],
    lamp(-7, -5), lamp(7, -5), lamp(-7, 30), ['sign', 6, 34]],
  [[-6.5, 8, 180], [6.5, 20, 0], [-2, -11, 45, 0, 0.7], [-4, -13, 90, 0, 0.7], [-7, -16, 90]]);

// ---- Buildings ----
const glassTower = () => make('Glass tower plaza', 15,
  [patch(0, 0, 66, 66, PAVE), road(0, 30, 66, 8), patch(-19, -6, 12, 26, GRASS), patch(19, -6, 12, 26, GRASS)],
  [block(0, -12, 16, 16, 20, 2), ['fountain', 0, 9, { radius: 3.5 }], ...row('bench', 3, -8, 15, 8, 0, { length: 2.4 }, 180),
    ...[-19, 19].flatMap((x) => [tree(x, -15, 6), tree(x, -6, 7), tree(x, 3, 6)]),
    ...row('lamp_post', 4, -24, 23, 16, 0), ['bench', -9, 7, undefined, 90], ['bench', 9, 7, undefined, 270], ['flag', -13, 1, { poleHeight: 10 }], ['flag', 13, 1, { poleHeight: 10 }],
    car(-14, 32, 0), car(12, 28, 1, 180)],
  [[-3, 0, 180], [3, 2, 0], [-6, 12, 90], [7, 18, 270], [12, 5, 200], [-12, -2, 20], crowd(5, 0, 20)]);

const terracedRow = () => make('Terraced houses', 9,
  [patch(0, 0, 70, 42, PAVE), road(0, 0, 70, 7), patch(0, -18, 62, 6, GRASS), patch(0, 18, 62, 6, GRASS)],
  [...row('house', 9, -26, -11, 6.5, 0, { width: 6.3, depth: 7, height: 5 }), ...row('house', 9, -26, 11, 6.5, 0, { width: 6.3, depth: 7, height: 5 }, 180),
    ...row('fence', 8, -23, -5.6, 6.5, 0, { length: 4.4, height: 0.9, posts: 6 }), ...row('fence', 8, -23, 5.6, 6.5, 0, { length: 4.4, height: 0.9, posts: 6 }),
    ...row('bush', 5, -26, -16.5, 13, 0), ...row('bush', 5, -26, 16.5, 13, 0),
    car(-20, -2, 0), car(-6, -2, 2), car(9, 2, 1, 180), car(22, 2, 0, 180),
    lamp(-19.5, -4.6), lamp(6.5, -4.6), lamp(-6.5, 4.6), lamp(19.5, 4.6)],
  [[-13, -4.8, 90], [2, 4.8, 270], [15, -4.8, 90, 0, 0.7], [16.5, -4.8, 90]]);

const courtyard = () => make('Apartment courtyard', 14,
  [patch(0, 0, 60, 58, PAVE), patch(0, 4, 32, 30, GRASS), patch(0, 4, 3, 30, CONCRETE), patch(0, 4, 32, 3, CONCRETE)],
  [block(-12, -18, 22, 9, 5, 0), block(12, -18, 22, 9, 5, 0), block(-23, 4, 30, 9, 4, 1, 90), block(23, 4, 30, 9, 4, 1, 270),
    ['swing_set', -9, -4], ['swing_set', -9, 12, { width: 4 }], ['picnic_table', 8, -4], ['picnic_table', 11, 3], ['fountain', 0, 4, { radius: 1.8 }],
    tree(-13, -8, 5), tree(13, -8, 5), tree(-13, 16, 5), tree(13, 16, 5), ['bench', 8, 12, undefined, 180], ['bench', -5, 4, undefined, 90],
    ['bush', 4, 16], ['bush', -4, 16], lamp(3, -9), lamp(-3, 17), ['fence', -10, 24, { length: 14 }], ['fence', 10, 24, { length: 14 }]],
  [[-8, -2, 0, 0, 0.7], [-10, 9, 180, 0, 0.7], [7, -2, 200], [9, 1, 300], [1, 14, 180], [2, 20, 0]]);

const schoolYard = () => make('School yard', 10,
  [patch(0, 0, 70, 56, CONCRETE), patch(-6, 8, 30, 20, COURT), patch(-6, 8, 0.2, 20, PAINT), patch(-6, -1.9, 30, 0.2, PAINT), patch(-6, 17.9, 30, 0.2, PAINT),
    patch(26, 10, 14, 22, GRASS), road(0, 32, 70, 7)],
  [block(-12, -18, 34, 10, 3, 1), block(18, -16, 18, 14, 2, 0), ['flag', 6, -9, { poleHeight: 9 }], ['sign', 3, 24, { width: 3, height: 1 }],
    ['goal_post', -20, 8, { width: 4 }, 90], ['goal_post', 8, 8, { width: 4 }, 270], ['swing_set', 26, 4], ['swing_set', 26, 14, { width: 4 }],
    ...row('bench', 3, -18, -10, 8, 0), tree(30, -4, 6), tree(-30, -8, 6), tree(-30, 4, 6), tree(-30, 16, 6),
    ...row('fence', 4, -26, 25, 9, 0, { length: 8.5 }), ...row('fence', 3, 12, 25, 9, 0, { length: 8.5 }),
    ['bus_vehicle', -18, 33.8, { length: 9, tone: 3 }]],
  [[-12, 6, 90, 0, 0.7], [-6, 9, 270, 0, 0.7], [-2, 4, 200, 0, 0.7], [2, 12, 250, 0, 0.7], [-14, 13, 60, 0, 0.7], [-8, -11, 0, 0, 0.7], [-4, -10, 340], [4, 20, 180], [22, 9, 90, 0, 0.7]]);

const hospital = () => make('Hospital forecourt', 12,
  [patch(0, 0, 76, 60, PAVE), road(0, 8, 56, 8), road(-30, 18, 20, 7, 90), road(30, 18, 20, 7, 90), road(0, 27, 76, 7), patch(0, 17.5, 40, 9, GRASS)],
  [block(0, -16, 30, 14, 7, 4), block(-24, -14, 16, 12, 4, 4), block(24, -14, 16, 12, 4, 4),
    ['tent_marquee', 0, -4.5, { width: 11, depth: 6, height: 3.2 }], ['bus_vehicle', 5, 6, { length: 6, tone: 2 }], ['bus_vehicle', -9, 6, { length: 6, tone: 2 }],
    car(18, 10, 1), car(-22, 10, 0), ['bus_stop', -20, 22.5], ['bench', -12, -3], ['bench', 12, -3], ['flag', 17, 17, { poleHeight: 9 }],
    ['sign', 0, 17, { width: 4, height: 1.4, postHeight: 1 }], ...row('bush', 6, -16, 15, 6.4, 0), tree(-17, 19, 5), tree(-8, 19, 5), tree(8, 19, 5),
    lamp(-27, 2.5), lamp(-10, 2.5), lamp(10, 2.5), lamp(27, 2.5)],
  [[-2, -3, 0], [2, -2, 180], [-6, 1, 90], [8, 1.5, 270], [-19, 21, 0], [-11, -2.5, 0]]);

// ---- City ----
const downtown = () => make('Downtown towers', 18,
  [patch(0, 0, 96, 84, PAVE), road(0, 0, 96, 12), road(-2, 0, 84, 10, 90)],
  [block(-19, -17, 14, 14, 16, 2), block(-37, -20, 12, 14, 10, 3), block(16, -18, 14, 14, 20, 3), block(35, -17, 14, 12, 12, 2), block(-20, -34, 16, 10, 8, 4), block(17, -34, 18, 10, 14, 0),
    block(-22, 19, 14, 12, 7, 0, 180), block(-39, 19, 12, 12, 4, 1, 180), block(18, 20, 16, 14, 9, 2, 180), block(37, 18, 12, 12, 5, 4, 180),
    car(-22, 3, 2), car(-32, -3, 0, 180), car(24, -3, 1, 180), car(1, 16, 0, 90), car(-5, -12, 2, 270), ['bus_vehicle', 16, 3, { length: 11, tone: 0 }],
    ['traffic_light', 5, 7], ['traffic_light', -9, -7, undefined, 180], ['zebra_crossing', 7, 0, { width: 12 }], ['zebra_crossing', -11, 0, { width: 12 }],
    ...row('lamp_post', 4, 9, 7.5, 11, 0), ...row('lamp_post', 4, -42, -7.5, 9, 0), ...row('tree', 4, 10, 9, 10, 0, { height: 5 })],
  [[7, -2, 0], [7.5, 2, 180], [-11, 1, 0], [10, -8, 90], [20, -8, 270], [-14, 8.5, 90], crowd(6, -28, 10), crowd(5, 30, -9)]);

const riverside = () => make('Riverside promenade', 17.2,
  [patch(0, -16, 90, 30, PAVE), patch(0, 12, 100, 26, WATER), patch(0, 35, 90, 20, PAVE), patch(0, -8, 90, 5, GRASS)],
  [['bridge', 14, 12, { length: 30, width: 6, height: 2.5 }, 90], ['stairs', 14, -7.5, { steps: 10, stepHeight: 0.28, stepDepth: 0.5, width: 6 }],
    ['stairs', 14, 31.5, { steps: 10, stepHeight: 0.28, stepDepth: 0.5, width: 6 }, 180],
    ...row('barrier_fence', 6, -40, -1.4, 8.6, 0, { length: 8.4 }), ...row('barrier_fence', 3, 22, -1.4, 8.6, 0, { length: 8.4 }),
    ...row('lamp_post', 5, -38, -3, 12, 0), lamp(22, -3), lamp(34, -3), ...row('bench', 4, -32, -4.5, 12, 0), ...row('tree', 7, -42, -8, 8.5, 0, { height: 5 }), tree(24, -8, 5), tree(36, -8, 5),
    block(-32, -23, 14, 9, 5, 0), block(-14, -23, 14, 9, 7, 1), block(2, -23, 12, 9, 4, 4), block(29, -23, 16, 9, 6, 5), block(-18, 36, 20, 9, 3, 1, 180), block(28, 36, 18, 9, 4, 3, 180),
    ['boat', -18, 9, { length: 9, width: 3 }], ['boat', 32, 17, { length: 6 }, 180], ['food_stall', -6, -12]],
  [[-30, -2.6, 0], [-28.5, -2.6, 0], [-12, -10, 90], [-6, -9.4, 180], [4, -5, 90], [20, -4, 270], [32, -12, 90], [14, 12, 0, 2.9]]);

const petrol = () => make('Petrol station', 14,
  [patch(0, 0, 60, 46, GRASS), patch(0, -3, 48, 28, CONCRETE), road(0, 18, 60, 9)],
  [['fuel_canopy', 0, 0, { width: 22, depth: 11, height: 4.8 }], ...row('fuel_pump', 3, -6, -1.5, 6, 0), ...row('fuel_pump', 3, -6, 3, 6, 0),
    shop(-2, -13, 14, 4), ['sign', -20, 10, { width: 4, height: 3, postHeight: 4 }],
    car(-7.5, 0.8, 0), car(2, 5.3, 2), car(20, -6, 1, 90), ['lorry', 14, 20.5, { length: 9, tone: 1 }], car(-18, 15.5, 2, 180),
    ['crate_stack', 7, -10, { size: 0.6 }], ['crate_stack', 9, -10, { size: 0.6 }], ['sign', -10, -7.5, { width: 1.6 }],
    ['bush', -22, -16], ['bush', 22, -16], tree(-24, -8, 5), tree(-24, 2, 5), tree(24, 2, 5), lamp(-22, 12), lamp(22, 12)],
  [[-4.5, 1.2, 270], [5, 2, 250], [-3, -8, 0], [0, -8.5, 180], [17, -5, 90]]);

const carPark = () => {
  const bays = [-22, -7, 8].flatMap((z) => [patch(0, z - 3, 44, 0.2, PAINT), ...Array.from({ length: 12 }, (_, i) => patch(r2(-22 + i * 4), z, 0.2, 6, PAINT))]);
  const parked = [[-22, 0, 1, 3, 4, 6, 7, 9, 10], [-7, 1, 2, 3, 5, 8, 9], [8, 0, 2, 4, 5, 6, 8, 10]].flatMap(([z, ...slots]) => slots.map((s) => car(-20 + s * 4, z, (s + z + 30) % 3, 90)));
  return make('Car park', 12,
    [patch(0, -2, 62, 56, ASPHALT), patch(0, 30, 62, 8, PAVE), patch(0, 38, 62, 8, ASPHALT), ...bays],
    [...parked, ...row('lamp_post', 3, -26, -14.5, 26, 0, { height: 7 }), ...row('lamp_post', 3, -26, 0.5, 26, 0, { height: 7 }),
      house(-24, 19, 3, 3, 2.6), ['barrier_fence', -17, 19, { length: 8, height: 1 }], ['sign', 24, 20, { width: 3, height: 2 }],
      ...row('fence', 6, -26, -29, 10.4, 0, { length: 10 }), ...row('bush', 9, -28, 26, 7, 0), tree(-28, 30, 5), tree(-10, 30, 5), tree(10, 30, 5), tree(28, 30, 5),
      car(8, 19, 0)],
    [[-18, -2.5, 90], [-16.5, -2.5, 90], [6, 2, 180], [20, 13, 0], [-20, 20, 90]]);
};

// ---- Towns and villages ----
const canalStreet = () => make('Canal street', 16.5,
  [patch(0, 0, 76, 46, PAVE), patch(0, 0, 76, 9, WATER)],
  [['raised_ground', 0, -4.8, { width: 76, depth: 0.6, height: 0.4 }], ['raised_ground', 0, 4.8, { width: 76, depth: 0.6, height: 0.4 }],
    ...[-31, -21, -11, -1, 9, 19, 29].flatMap((x, i) => [block(x, -15, 9, 8, [3, 4, 3, 4, 3, 2, 4][i], [1, 0, 5, 4, 1, 0, 5][i]),
      house(x, 15, 9, 8, [5, 6, 4, 6, 5, 7, 5][i], 180)]),
    ['bridge', -16, 0, { length: 11, width: 3.4, height: 1 }, 90], ['bridge', 16, 0, { length: 11, width: 3.4, height: 1 }, 90],
    ['boat', -4, -1.5, { length: 7, width: 2, mastHeight: 0 }], ['boat', 7, 1.8, { length: 6, width: 1.8, mastHeight: 0 }], ['boat', 28, -1, { length: 8, width: 2.2, mastHeight: 0 }],
    ...row('lamp_post', 5, -28, -6.4, 14, 0), ...row('lamp_post', 4, -21, 6.4, 14, 0), ['bench', -6, -7.5], ['bench', 24, 7.5, undefined, 180], ['market_table', -26, 7.5]],
  [[-26, -8, 90], [-10, -7, 270], [4, 7.5, 90], [13, -8, 45], [-16, 0, 180, 1.4], [22, 8, 270], [30, -7, 0]]);

const hillTown = () => make('Hill town', 15,
  [patch(0, 4, 80, 76, GRASS), road(0, 24, 80, 6), patch(0, 14, 60, 8, PAVE)],
  [['raised_ground', 0, 3, { width: 60, depth: 14, height: 3 }], ['raised_ground', 0, -10.5, { width: 46, depth: 13, height: 6 }], ['raised_ground', 0, -23, { width: 30, depth: 12, height: 9 }],
    ['stairs', -5, 14.8, { steps: 12, stepHeight: 0.25, stepDepth: 0.4, width: 3 }, 180], ['stairs', 7, 0.8, { steps: 12, stepHeight: 0.25, stepDepth: 0.4, width: 3 }, 180],
    ['stairs', -3, -12.2, { steps: 12, stepHeight: 0.25, stepDepth: 0.4, width: 3 }, 180],
    ...[-24, -16, 4, 13, 23].map((x, i) => house(x, i % 2 ? 0 : 1.5, 6.5, 5.5, [3, 4, 3.5, 3, 4][i], 0, 3)),
    ...[-18, -10, 2, 15].map((x, i) => house(x, -12, 6.5, 5.5, [4, 3, 3.5, 3][i], 0, 6)),
    house(-9, -24, 6.5, 5.5, 3.5, 0, 9), house(9, -24, 6.5, 5.5, 3, 0, 9), ['tower', 0, -25, { radius: 2.5, height: 10, capHeight: 4 }, 0, 9],
    ['bush', -28, 8, undefined, 0, 3], ['bush', 28, 8, undefined, 0, 3], tree(21, -8, 4, 6), tree(-21, -15, 4, 6), tree(-32, 8, 7), tree(33, 4, 6), tree(-30, -16, 8), tree(28, -20, 7), tree(20, -32, 6), tree(-19, -32, 6),
    lamp(-12, 14), lamp(2, 14), lamp(18, 14), car(-20, 25.5, 0), car(16, 22.5, 2, 180)],
  [[-5, 16.5, 180], [3, 13, 90], [1, 6, 0, 3], [-10, 6, 90, 3], [7, -6, 0, 6], [5, -19, 0, 9]]);

const fishingLane = () => make('Fishing village lane', 8,
  [patch(0, -8, 74, 34, SAND), patch(0, 19, 100, 20, WATER), patch(0, -2, 68, 5, PAVE)],
  [...[-28, -18, -8, 2, 12, 22].flatMap((x, i) => [house(x, -9.5 - (i % 2), 7, 6, [3, 2.6, 3.4, 2.8, 3, 2.6][i])]),
    ...[-22, -10, 14, 26].map((x, i) => house(x, -21 - (i % 2) * 1.5, 6, 5, 2.6)),
    ['raised_ground', 0, 9, { width: 74, depth: 1.2, height: 0.5 }], ['pier', -12, 16, { length: 13, width: 2.4 }, 90], ['pier', 16, 17, { length: 15, width: 2.4 }, 90],
    ['boat', -17, 17, { length: 6, width: 2 }, 90], ['boat', -6, 15, { length: 5, width: 1.8, mastHeight: 3 }, 90], ['boat', 11, 19, { length: 7 }, 90], ['boat', 22, 16, { length: 6 }, 270], ['boat', 2, 5.5, { length: 4.5, width: 1.7, mastHeight: 0 }, 20],
    ...row('fence', 3, -26, 4, 7, 0, { length: 5 }), ['crate_stack', -3, 5, { size: 0.7 }], ['crate_stack', 24, 5, { size: 0.7 }], ['market_table', 8, 4],
    lamp(-20, 1.5), lamp(0, 1.5), lamp(20, 1.5), ['lighthouse', 34, 6, { height: 12, radius: 2 }], ['bench', 14, 1.2, undefined, 0]],
  [[-14, -2, 90], [-2, -1, 270], [8, 2.6, 180], [9.5, 6, 0], [18, -2, 90], [-4, 3.6, 0]]);

const villageGreen = () => make('Village green', 15.5,
  [patch(0, 0, 80, 70, GRASS), road(0, -18, 62, 5), road(0, 22, 62, 5), road(-29, 2, 45, 5, 90), road(29, 2, 45, 5, 90), patch(0, 2, 1.8, 35, EARTH), patch(0, 2, 53, 1.8, EARTH), ['pond', -15, 11, { radius: 4.5 }]],
  [['gazebo', 0, 2, { radius: 3.5 }], tree(14, -8, 11), tree(-16, -8, 9), tree(18, 12, 7), ['bench', 14, -4.5], ['bench', -6, 2, undefined, 90], ['bench', 6, 2, undefined, 270], ['picnic_table', 10, 11],
    house(-18, -27, 8, 6, 3.5), house(-6, -27, 8, 6, 3), shop(8, -27, 9, 4), house(20, -27, 8, 6, 3.5), house(-38, -6, 8, 6, 3, 90), house(-38, 12, 8, 6, 3.5, 90),
    house(38, -6, 8, 6, 3, 270), house(38, 12, 8, 6, 3, 270), house(-12, 31, 8, 6, 3, 180), house(12, 31, 8, 6, 3.5, 180),
    ['tower', 30, -28, { radius: 2.5, height: 14, capHeight: 6 }], ['fence', -15, 17.5, { length: 12 }], lamp(-24, -14), lamp(24, -14), lamp(-24, 18), lamp(24, 18),
    ['sign', 3, 18], ['bush', -22, 14], ['bush', -9, 14]],
  [[2, 7, 200], [-2, 8, 160], [1, 2, 0, 0.2], [9, 9, 30], [-11, 13, 270], [20, 2, 90, 0, 0.7], [22, 3, 270], [-4, -14, 90]]);

// ---- Industrial ----
const factory = () => make('Factory yard', 9.5,
  [patch(0, 0, 84, 68, CONCRETE), road(0, 27, 84, 9)],
  [block(-14, -14, 34, 18, 3, 3), block(20, -18, 20, 14, 2, 5),
    chimney(-28, -28, 24), chimney(-20, -28, 20), ['storage_tank', 34, -8, { radius: 4, height: 9 }], ['storage_tank', 34, 2, { radius: 4, height: 6 }],
    ['crane', 18, 6, { height: 16, jibLength: 14 }], ['lorry', -20, 6, { length: 11, tone: 1 }], ['lorry', -20, 13, { length: 11, tone: 4 }],
    ...row('container', 2, -2, 14, 0, 4, { colourIndex: 1 }), ['container', -2, 14, { colourIndex: 2 }, 0, 2.6], ['forklift', 8, 2], ['forklift', 0, -1, undefined, 90],
    ...row('crate_stack', 3, -6, -2.5, -4, 0), ...row('shipping_pallet', 3, 10, 12, 2.2, 0),
    ...row('fence', 5, -32, 20, 13, 0, { length: 12.5, height: 2 }), ['sign', 30, 19.5, { width: 3, height: 1.5 }], lamp(-36, 0), lamp(30, 14), car(24, 27, 1)],
  [[-6, 2, 90], [6, 4, 0], [12, 10, 200], [-12, 10, 270], [3, -3, 180]]);

const containerPort = () => make('Container port', 12,
  [patch(0, -12, 96, 40, CONCRETE), patch(0, 26, 110, 36, WATER), road(0, -28, 96, 7)],
  [...[-34, -20, -6, 8].flatMap((x, i) => [0, 1].flatMap((r) => Array.from({ length: [3, 1, 2, 3, 2, 3, 1, 2][i * 2 + r] }, (_, k) =>
      ['container', x, -17 + r * 6, { colourIndex: (i + r + k) % 3 }, 0, r2(k * 2.6)]))),
    ['raised_ground', 0, 8.4, { width: 96, depth: 1, height: 0.6 }],
    ['crane', -22, 4, { height: 24, jibLength: 22 }, 270], ['crane', 12, 4, { height: 24, jibLength: 22 }, 270],
    ['boat', -4, 20, { length: 30, width: 8, mastHeight: 0 }], ['boat', 34, 30, { length: 10, width: 3, mastHeight: 2 }, 180],
    ...[-12, -5, 2].flatMap((x, i) => [['container', x, 18, { length: 6, colourIndex: i % 3 }, 0, 1.6], ['container', x, 21.5, { length: 6, colourIndex: (i + 1) % 3 }, 0, 1.6]]),
    ['lorry', 26, -2, { length: 12, tone: 0 }], ['lorry', -30, -28, { length: 12, tone: 2 }, 180], ['forklift', 20, -10], ['forklift', -28, 1, undefined, 90],
    block(32, -16, 22, 12, 2, 3), lamp(-40, 2), lamp(40, 2)],
  [[20, -6, 90], [23, -3, 200], [-14, 4, 0], [2, 3, 180], [30, 3, 270]]);

const scrapyard = () => make('Scrapyard', 16.5,
  [patch(0, 0, 66, 56, EARTH), road(0, 33, 66, 7), patch(0, 8, 8, 44, CONCRETE)],
  [...[[-20, -14, 3], [-14, -14, 2], [-8, -14, 3], [10, -14, 2], [16, -14, 3], [-20, -5, 2], [-14, -5, 3], [12, -4, 3]].flatMap(([x, z, n], i) =>
      Array.from({ length: n }, (_, k) => car(x + (k % 2 ? 0.3 : -0.2), z, (i + k) % 3, k % 2 ? 96 : 84, r2(k * 1.6)))),
    car(-17, 8, 1, 30), car(-12, 13, 2, 140), car(22, 6, 0, 70), ['rock', -23, 4, { radius: 1.6 }], ['rock', -20, 6, { radius: 1 }], ['rock', 23, -16, { radius: 2 }], ['rock', 25, -12, { radius: 1.2 }],
    ['crane', 3, -18, { height: 15, jibLength: 14 }], ['container', 23, 16, { length: 8, colourIndex: 1 }, 90], ['container', -2, -24, { length: 10, colourIndex: 0 }],
    house(14, 18, 7, 5, 2.8, 180), ['lorry', 0, 4, { length: 9, tone: 4 }, 90], ['forklift', 7, 6, undefined, 90],
    ...row('wall', 6, -27, -27, 10.8, 0, { length: 10.4, height: 2.6 }), ...row('wall', 3, -18, 27, 0, 0, { length: 26, height: 2 }).slice(0, 1), ['wall', 19, 27, { length: 24, height: 2 }],
    ['wall', -32, 0, { length: 54, height: 2.6 }, 90], ['wall', 32, 0, { length: 54, height: 2.6 }, 90], ['sign', 6, 29, { width: 3, height: 1.4 }], ['crate_stack', 20, 24], lamp(-6, 24)],
  [[5, 14, 200], [-6, -3, 90], [9, 20, 270], [-9, 9, 45]]);

const substation = () => make('Power substation', 11,
  [patch(0, 0, 70, 56, GRASS), patch(0, 0, 50, 36, CONCRETE), road(0, 25, 70, 6)],
  [...[-14, -2, 10].flatMap((x) => [['transformer', x, -4, { width: 4 }], ['transformer', x, 7, { width: 3 }]]),
    ['pylon', -20, -12, { height: 20 }], ['pylon', 0, -13, { height: 20 }], ['pylon', 20, -12, { height: 20 }],
    ...[-14, -2, 10].flatMap((x) => [['column', x - 3, 1.5, { radius: 0.2, height: 5 }], ['column', x + 3, 1.5, { radius: 0.2, height: 5 }], ['wall', x, 1.5, { length: 6, height: 0.5, thickness: 0.2 }, 0, 5.2]]),
    house(20, 9, 7, 6, 3, 270),
    ...row('fence', 5, -20, -18, 10, 0, { length: 10, height: 2.4, posts: 8 }), ...row('fence', 4, -20, 18, 10, 0, { length: 10, height: 2.4, posts: 8 }),
    ...[-12, 0, 12].flatMap((z) => [['fence', -25, z, { length: 12, height: 2.4, posts: 9 }, 90], ['fence', 25, z, { length: 12, height: 2.4, posts: 9 }, 90]]),
    ['sign', 17, 18.6, { width: 2, height: 1 }], car(19, 14, 2), tree(-30, -20, 5), tree(30, -20, 6), tree(-30, 12, 5), ['bush', 30, 10], lamp(-22, 14), lamp(22, -6)],
  [[16, 13, 270], [4, 12, 180]]);

const tankFarm = () => make('Tank farm', 14.5,
  [patch(0, 0, 76, 62, CONCRETE), patch(0, -6, 62, 36, EARTH), road(0, 23, 76, 9)],
  [...[-20, 0, 20].flatMap((x, i) => [['storage_tank', x, -15, { radius: 7.5, height: [12, 9, 13][i] }], ['storage_tank', x, 4, { radius: 6, height: [8, 11, 7][i] }]]),
    ...[-28, -20, -12, -4, 4, 12, 20, 28].map((x) => ['column', x, 13.6, { radius: 0.2, height: 1 }]),
    ['wall', 0, 13.6, { length: 60, height: 0.5, thickness: 0.5 }, 0, 1.3, 'metal'],
    ['wall', 0, -25.5, { length: 60, height: 1.2 }], ['wall', -32, -6, { length: 40, height: 1.2 }, 90], ['wall', 32, -6, { length: 40, height: 1.2 }, 90],
    ['lorry', -16, 21, { length: 12, tone: 0 }], ['lorry', 14, 25, { length: 12, tone: 1 }, 180], house(32, 16, 6, 5, 3), ['sign', -30, 17, { width: 3, height: 1.5 }],
    lamp(-34, 17), lamp(0, 17), lamp(24, 17)],
  [[28, 17, 270], [2, 16, 180], [-10, 16, 90]]);

// ---- Transport ----
const railPlatform = () => make('Railway platform', 8.5,
  [patch(0, 0, 76, 46, GRASS), patch(0, -5, 76, 8, CONCRETE), patch(0, 13, 76, 10, PAVE)],
  [['railway_track', 0, -7, { length: 76 }], ['railway_track', 0, -2.8, { length: 76 }], ['raised_ground', 0, 3.2, { width: 56, depth: 6, height: 1 }],
    ['train_carriage', -19, -2.8, { length: 17, tone: 1 }, 0, 0.1], ['train_carriage', -1.5, -2.8, { length: 17, tone: 1 }, 0, 0.1], ['train_carriage', 16, -2.8, { length: 17, tone: 1 }, 0, 0.1],
    ['tram_stop', -12, 4.4, { length: 10 }, 180, 1], ['tram_stop', 12, 4.4, { length: 10 }, 180, 1],
    ...row('lamp_post', 4, -24, 4.8, 16, 0, undefined, 0, 1), ['bench', 0, 5, undefined, 180, 1], ['sign', 24, 4, { width: 3, height: 0.8 }, 0, 1],
    ['stairs', -5, 8.2, { steps: 5, stepHeight: 0.2, stepDepth: 0.4, width: 4 }, 180], ['stairs', 19, 8.2, { steps: 5, stepHeight: 0.2, stepDepth: 0.4, width: 4 }, 180],
    block(-4, 16, 18, 7, 2, 1, 180), ['fence', 17, 11, { length: 22 }], car(14, 15, 1), car(22, 15, 0), ...row('tree', 6, -32, -15, 13, 0, { height: 7 }), tree(-28, 16, 6), tree(32, 16, 6)],
  [[-14, 2.4, 180, 1], [-8, 3, 120, 1], [-2, 1.8, 180, 1], [6, 2.4, 200, 1], [15, 1.6, 270, 1], [21, 3, 180, 1], [2, 10, 180]]);

const apron = () => make('Airport apron', 10,
  [patch(0, 2, 96, 72, CONCRETE), patch(0, 30, 96, 12, ASPHALT), patch(0, 30, 90, 0.4, PAINT), patch(-20, 8, 0.4, 30, PAINT), patch(16, 8, 0.4, 30, PAINT), patch(0, -36, 96, 6, GRASS)],
  [['aeroplane', -20, 4, { length: 26 }, 90], ['aeroplane', 16, 4, { length: 26 }, 90],
    block(-4, -24, 50, 10, 2, 2), ['tower', 34, -24, { radius: 2.5, height: 18, capHeight: 2 }], ['gazebo', 34, -24, { radius: 4, height: 3 }, 0, 18],
    ['bus_vehicle', -36, -6, { length: 9, tone: 3 }, 90], ['lorry', 34, 0, { length: 8, tone: 2 }, 90], ['bus_vehicle', -2, -10, { length: 6, tone: 3 }],
    ['stairs', -16.5, -6, { steps: 8, stepHeight: 0.3, stepDepth: 0.4, width: 1.6 }, 270],
    ...row('shipping_pallet', 4, -6, 14, 1.8, 0), ['forklift', 4, 16], ...row('barrier_fence', 8, -30, -16, 8, 0, { length: 3 }),
    ['flag', -34, -22, { poleHeight: 9 }], lamp(-42, -16), lamp(42, -16), ['sign', 40, 14]],
  [[-10, -15, 0], [-2, -15.5, 180], [6, -14, 90], [-2, 12, 200], [30, 8, 270]]);

const busTerminal = () => make('Bus terminal', 17,
  [patch(0, 0, 70, 56, ASPHALT), patch(0, -19, 70, 12, PAVE), patch(0, 25, 70, 8, PAVE),
    ...[-24, -12, 0, 12, 24].flatMap((x) => [patch(x - 5.5, -3, 0.25, 18, PAINT)]), patch(29.5, -3, 0.25, 18, PAINT)],
  [...[-24, -12, 0, 12, 24].flatMap((x) => [['raised_ground', x - 4, -3, { width: 1.8, depth: 14, height: 0.25 }], ['bus_stop', x, -15, { length: 6 }]]),
    ['bus_vehicle', -24, -3, { length: 11, tone: 1 }, 90], ['bus_vehicle', -12, -5, { length: 11, tone: 0 }, 90], ['bus_vehicle', 12, -3, { length: 11, tone: 4 }, 90], ['bus_vehicle', 24, -4, { length: 11, tone: 3 }, 90],
    ['bus_vehicle', -6, 16, { length: 11, tone: 1 }], block(0, -28, 34, 8, 2, 4), ['sign', -30, -14, { width: 2.4, height: 1.4, postHeight: 3 }], ['sign', 30, -14, { width: 2.4, height: 1.4, postHeight: 3 }],
    ...row('lamp_post', 4, -28, 22, 18.6, 0, { height: 6 }), ...row('bench', 4, -24, 25, 16, 0, undefined, 180), tree(-30, 27, 5), tree(30, 27, 5)],
  [[-20, -14, 0], [-13, -13, 20], [-1, -13.5, 0], [2, -12.5, 340], [13, -13, 200], [22, -14, 90], [-8, -21, 90], crowd(6, 6, -20), [8, 24, 90]]);

const busDepot = () => make('Bus depot', 7.5,
  [patch(0, 0, 76, 62, CONCRETE), road(0, 29, 76, 8), patch(4, 4, 44, 0.3, PAINT)],
  [block(-10, -19, 42, 16, 2, 3), block(25, -20, 14, 10, 2, 5),
    ...[-22, -15, -8, -1, 6].flatMap((x, i) => [['bus_vehicle', x, -2, { length: 11, tone: [1, 1, 3, 1, 0][i] }, 90], patch(x + 3.5, -1, 0.2, 13, PAINT)]),
    ['bus_vehicle', -18, 14, { length: 11, tone: 1 }], ['bus_vehicle', 4, 14, { length: 11, tone: 3 }],
    ['fuel_canopy', 24, 2, { width: 10, depth: 7, height: 4.5 }], ['fuel_pump', 24, 2], ['bus_vehicle', 24, 4.2, { length: 8, tone: 4 }],
    ...row('fence', 4, -30, 23, 14, 0, { length: 13, height: 2 }), ['sign', 22, 23, { width: 3, height: 1.4 }], lamp(-34, -6), lamp(-34, 14), lamp(34, 14), car(31, 16, 2, 90), ['crate_stack', 33, -8]],
  [[13, -4, 270], [15, 9, 200], [-26, 9, 90], [22, -11, 0]]);

const ferryLanding = () => make('Ferry landing', 11,
  [patch(0, -13, 70, 26, PAVE), patch(0, 20, 110, 40, WATER)],
  [['raised_ground', -16, -0.2, { width: 30, depth: 0.8, height: 0.7 }], ['raised_ground', 22, -0.2, { width: 26, depth: 0.8, height: 0.7 }],
    ['pier', 4, 10, { length: 20, width: 7, height: 1 }, 90],
    ['boat', 14, 18, { length: 22, width: 8, mastHeight: 0 }, 90], block(14, 19, 6, 11, 2, 4, 0, 0.8), ['column', 14, 15, { radius: 0.8, height: 2 }, 0, 7.6],
    ['boat', -24, 10, { length: 6 }, 90], ['boat', 30, 30, { length: 7 }, 200],
    block(-16, -16, 18, 8, 1, 1), ['tent_marquee', 4, -9, { width: 8, depth: 8 }], ...row('barrier_fence', 3, -2, -3.4, 0, -2, { length: 1.5 }),
    ...row('bench', 3, -22, -6, 6, 0, undefined, 180), ['sign', 9, -3, { width: 2.4, height: 1.2 }], ['food_stall', 22, -12], car(30, -18, 0), car(30, -13, 1),
    ...row('lamp_post', 4, -30, -3, 20, 0), tree(-31, -16, 6), tree(14, -22, 6), ['flag', -6, -3, { poleHeight: 8 }]],
  [[3, -4, 0, 0], [5, -6, 0], [4, -8, 0], [4, 8, 0, 1.3], [3.5, 13, 0, 1.3], [-18, -7, 180], [20, -9, 180]]);

const tramStreet = () => make('Tram stop street', 13.5,
  [patch(0, 0, 80, 40, PAVE), road(0, 0, 80, 11)],
  [['railway_track', 0, 0, { length: 80 }], ['train_carriage', -8, 0, { length: 14, tone: 4 }, 0, 0.1], ['train_carriage', 6.5, 0, { length: 14, tone: 4 }, 0, 0.1],
    ['tram_stop', 2, -7, { length: 10 }], ['tram_stop', -22, 7, { length: 8 }, 180],
    ...[-31, -19, -7, 7, 19, 31].flatMap((x, i) => [block(x, -15, 11, 8, [4, 3, 5, 3, 4, 3][i], [0, 1, 4, 5, 1, 0][i]), shop(x, 15, 11, [4, 5, 4, 5, 4, 5][i], 180)]),
    ...row('lamp_post', 5, -32, -6.2, 16, 0), ...row('lamp_post', 4, -12, 6.2, 16, 0), car(24, 3.6, 0), car(-30, -3.6, 1, 180), ['bench', 16, 7.5, undefined, 180],
    tree(-13, -8, 5), tree(14, -8, 5)],
  [[-1, -6.4, 0], [2, -6.6, 340], [5, -6.3, 20], [-21, 6.4, 180], [-24, 6.2, 160], [14, 8.5, 90], [26, -8, 270]]);

// ---- Events ----
const nightMarket = () => make('Night market', 17.6,
  [patch(0, 0, 70, 34, ASPHALT), patch(0, 0, 70, 7, PAVE)],
  [...[-24, -16, -8, 0, 8, 16, 24].flatMap((x) => [['food_stall', x, -6.5, { width: 4 }], ['food_stall', x, 6.5, { width: 4 }, 180]]),
    ...[-28, -20, -12, -4, 4, 12, 20, 28].flatMap((x) => [lamp(x, -3.4), lamp(x, 3.4)]),
    ...[-20, -4, 12].flatMap((x) => [['flag', x, -9.5, { poleHeight: 6 }], ['flag', x + 8, 9.5, { poleHeight: 6 }]]),
    ['arch', -31, 0, { width: 7, height: 5 }, 90], ['arch', 31, 0, { width: 7, height: 5 }, 90],
    ...row('picnic_table', 4, -18, 12.5, 12, 0), block(-24, -15, 16, 6, 3, 1), block(-4, -15, 18, 6, 2, 0), block(18, -15, 18, 6, 3, 5), ['crate_stack', -28, 9], ['crate_stack', 28, -9]],
  [crowd(9, -16, 0, 90), crowd(9, 4, 0, 270), crowd(8, 21, 0, 90), [-8, -3, 180], [0, 3, 0], [8, -3, 180], [-24, 3, 0], [16, 12.5, 0]]);

const openAirCinema = () => make('Open-air cinema', 17.7,
  [patch(0, 0, 60, 58, GRASS), patch(0, 5, 2.4, 30, PAVE)],
  [['cinema_screen', 0, -18, { width: 20 }], ['speaker_stack', -13, -16], ['speaker_stack', 13, -16],
    ...[-6, -1, 4, 9].flatMap((z) => [-11, -8.6, -6.2, -3.8, 3.8, 6.2, 8.6, 11].map((x) => ['chair', x, z, { size: 0.7, height: 1 }, 180])),
    ['food_stall', -20, 12, undefined, 90], ['food_stall', 20, 12, undefined, 270], ['truss', 0, 17, { length: 4, height: 3 }], ['crate_stack', 0, 18],
    ...row('barrier_fence', 6, -20, 24, 8, 0, { length: 6 }), lamp(-22, -6), lamp(22, -6), lamp(-22, 22), lamp(22, 22),
    tree(-26, -20, 8), tree(26, -20, 8), tree(-27, -6, 7), tree(27, -6, 7), tree(-27, 6, 6), tree(27, 6, 6), ['flag', -15, -22], ['flag', 15, -22]],
  [[-17, 12, 270], [-16, 14, 200], [17, 12.5, 90], [-1, 14, 180], [1.2, 2, 180], crowd(8, -16, 0, 180), crowd(8, 16, 2, 180), [1.5, 19, 180]]);

const sportsField = () => {
  const line = (x, z, w, d) => patch(x, z, w, d, PAINT);
  return make('Sports field', 14,
    [patch(0, 0, 90, 70, GRASS), patch(0, -19.5, 60, 5, TRACK), patch(0, 19.5, 60, 5, TRACK), patch(-27.5, 0, 5, 44, TRACK), patch(27.5, 0, 5, 44, TRACK),
      line(0, -15, 46, 0.3), line(0, 15, 46, 0.3), line(-23, 0, 0.3, 30), line(23, 0, 0.3, 30), line(0, 0, 0.3, 30),
      line(-18, -7, 10, 0.3), line(-18, 7, 10, 0.3), line(-13, 0, 0.3, 14.3), line(18, -7, 10, 0.3), line(18, 7, 10, 0.3), line(13, 0, 0.3, 14.3),
      line(0, -4, 8, 0.3), line(0, 4, 8, 0.3), line(-4, 0, 0.3, 8.3), line(4, 0, 0.3, 8.3)],
    [['goal_post', -23, 0, { width: 7.3 }, 90], ['goal_post', 23, 0, { width: 7.3 }, 270],
      ['grandstand', 0, -26.5, { length: 40, rows: 6 }], ['grandstand', 0, 25, { length: 30, rows: 3 }, 180],
      ...[[-33, -26], [33, -26], [-33, 26], [33, 26]].map(([x, z]) => ['lamp_post', x, z, { height: 12 }]),
      ...[-23, 23].flatMap((x) => [['flag', x, -15, { poleHeight: 2 }], ['flag', x, 15, { poleHeight: 2 }]]), ['bench', -8, 17, undefined, 180], ['bench', 8, 17, undefined, 180],
      block(39, 0, 12, 8, 2, 1, 270)],
    [[-1.5, 0, 90], [6, -5, 270], [10, 8, 250], [-9, -9, 60], [-14, 4, 90], [-21, 0, 90], [21, 0, 270], [3, 11, 320], [-5, 8, 120], [15, -3, 270], [0, -21, 90], crowd(8, -12, 30), crowd(6, 12, 30)]);
};

const parade = () => make('Parade route', 12,
  [patch(0, 0, 80, 44, PAVE), road(0, 0, 80, 11)],
  [...row('barrier_fence', 9, -32, -6.4, 8, 0, { length: 7.6 }), ...row('barrier_fence', 9, -32, 6.4, 8, 0, { length: 7.6 }),
    ['lorry', 14, 0, { length: 10, tone: 3 }], ['flag', 11, 0, { poleHeight: 5, flagWidth: 2 }, 0, 3.6], ['statue', 14.5, 0, { height: 2.5 }, 0, 3.6], ['lorry', -20, 0, { length: 10, tone: 0 }], ['speaker_stack', -21, 0, { height: 1.6 }, 0, 3.6],
    ['arch', 30, 0, { width: 13, height: 7 }, 90], ['arch', -32, 0, { width: 13, height: 7 }, 90],
    ...row('flag', 6, -30, -11, 12, 0, { poleHeight: 7 }), ...row('flag', 6, -24, 11, 12, 0, { poleHeight: 7 }),
    ...[-30, -18, -6, 6, 18, 30].flatMap((x, i) => [block(x, -18, 11, 8, 3 + (i % 2), [0, 4, 1, 5, 0, 4][i]), block(x, 18, 11, 8, 2 + (i % 2), [1, 5, 4, 0, 1, 5][i], 180)])],
  [...[-10, -7, -4, -1, 2].flatMap((x) => [[x, -1.6, 90], [x, 1.6, 90]]), crowd(9, -20, -10.2), crowd(9, 2, -10.2), crowd(9, 22, -10.2), crowd(9, -10, 10.2, 180), crowd(9, 14, 10.2, 180)]);

const fairground = () => make('Fairground', 17.5,
  [patch(0, 0, 80, 66, GRASS), patch(0, 6, 50, 26, PAVE), patch(0, 26, 6, 14, EARTH)],
  [['ferris_wheel', 0, -20, { radius: 12 }], ['gazebo', -18, 2, { radius: 6, height: 3.2 }], ...[0, 1, 2, 3, 4, 5].map((i) => ['chair', r2(-18 + Math.cos((i * Math.PI) / 3) * 3.5), r2(2 + Math.sin((i * Math.PI) / 3) * 3.5), { size: 0.7, height: 1.2 }, 0, 0.2]),
    ['tent', 21, -8, { radius: 7, height: 8 }], ['flag', 21, -8, { poleHeight: 11 }], ['tent', 26, 8, { radius: 3.5, height: 4 }], ['tent', -28, -14, { radius: 4, height: 5 }],
    ['food_stall', -12, 17], ['food_stall', -4, 17, undefined, 0], ['food_stall', 8, 17], ['food_stall', 17, 15, undefined, 270], ['swing_set', 8, 1, { width: 5, height: 3.5 }],
    ['arch', 0, 30, { width: 8, height: 6 }], ['sign', 6, 30, { width: 2.4, height: 1.2 }], ...row('flag', 6, -30, 24, 12, 0, { poleHeight: 6 }),
    ...row('barrier_fence', 4, -10, -13, 6.6, 0, { length: 6 }), ...row('picnic_table', 3, -28, 14, 4, 0), lamp(-10, 8), lamp(14, 8), lamp(-24, 22), lamp(24, 22), tree(-36, -26, 8), tree(36, -26, 8), tree(-36, 6, 7), tree(36, 16, 7)],
  [crowd(8, -2, 8), crowd(6, 14, 4), [-12, 2, 270], [-6, -11, 180], [3, -11, 180], [-4, 20, 0, 0], [8.5, 20.5, 180], [1, 26, 180], [2, 27, 180, 0, 0.7]]);

const weddingLawn = () => make('Wedding lawn', 16.8,
  [patch(0, 0, 60, 54, GRASS), patch(0, 0, 2.6, 24, SAND), patch(0, -13, 9, 6, PAVE)],
  [['arch', 0, -13, { width: 4, height: 3.6, thickness: 0.4 }], ...[-2.6, 2.6].flatMap((x) => [['bush', x, -13, { radius: 0.7 }], ['bush', x * 1.6, -13, { radius: 0.5 }]]),
    ...[-6, -3, 0, 3, 6].flatMap((z) => [-6.4, -4.8, -3.2, -1.9, 1.9, 3.2, 4.8, 6.4].filter((x) => Math.abs(x) !== 6.4 || z !== 6).map((x) => ['chair', x, z, { size: 0.65, height: 1.1 }, 180])),
    ['tent_marquee', 18, 8, { width: 10, depth: 12 }], ['table', 16, 6, { width: 1.8, depth: 1.8 }], ['table', 20, 11, { width: 1.8, depth: 1.8 }], ['market_table', 18, 3],
    ['gazebo', -18, -8, { radius: 3.5 }], ['table', -18, 10, { width: 2.4, depth: 1 }], ['fountain', -18, 3, { radius: 2 }],
    tree(-24, -18, 8), tree(-12, -21, 7), tree(12, -21, 7), tree(24, -16, 9), tree(26, 20, 7), tree(-25, 19, 7), ...row('fence', 4, -18, -25, 12, 0, { length: 11 }), ['sign', 4, 13]],
  [[0, -12, 0], [-0.9, -12, 45], [0.9, -12, 315], [0, 10, 180], [1, 11, 180, 0, 0.7], [-7.8, -3, 90], [7.8, 0, 270], [16, 8, 90], [19, 6, 270], [-16, 9, 90]]);

const protestSquare = () => make('Protest square', 11.5,
  [patch(0, 0, 70, 58, PAVE), patch(0, 2, 36, 30, CONCRETE), road(0, 27, 70, 7)],
  [['stage', 0, -12, { width: 10, depth: 5, height: 1.2 }], ['statue', 16, 4, { height: 6 }],
    ...[-12, -7, -2, 3, 8, 13].flatMap((x, i) => [['sign', x, i % 2 ? 2 : 6, { width: 1.6, height: 1, postHeight: 2.2 }], ['sign', x + 2, i % 2 ? 12 : 9, { width: 1.4, height: 0.9, postHeight: 2.4 }]]),
    ['flag', -10, -3, { poleHeight: 4.5, flagWidth: 2 }], ['flag', 9, -2, { poleHeight: 4.5, flagWidth: 2 }],
    ...row('barrier_fence', 7, -18, 19, 6, 0, { length: 5.6 }), block(0, -24, 30, 8, 4, 4), block(-28, -6, 24, 8, 3, 0, 90), block(28, -6, 24, 8, 3, 5, 270),
    ['bus_vehicle', -24, 27, { length: 9, tone: 2 }], car(20, 27, 1), lamp(-19, -12), lamp(19, -12), lamp(-19, 16), lamp(19, 16), ['speaker_stack', -6.5, -11, { height: 2 }], ['speaker_stack', 6.5, -11, { height: 2 }]],
  [[0, -12, 0, 1.2], crowd(20, -7, 3, 180), crowd(20, 7, 4, 180), crowd(12, 0, 11, 180), [-17, 21.5, 0], [17, 21.5, 0]]);

const place = (id, name, category, tags, about, world) => Object.freeze({ id, name, type: 'place', category, tags: Object.freeze(tags), about, world });

export const ENTRIES = Object.freeze([
  place('high_street', 'High street', 'Streets', ['street', 'shops', 'road'], 'A straight street with shops on both sides, a crossing, a bus shelter and passers-by.', highStreet),
  place('traffic_crossroads', 'Traffic crossroads', 'Streets', ['junction', 'lights', 'road'], 'Two wide roads meet, with traffic lights, striped crossings and a building on each corner.', crossroads),
  place('narrow_alley', 'Narrow alley', 'Streets', ['alley', 'lane', 'walls'], 'A tight passage between tall walls, with crates, lamps and a few people.', narrowAlley),
  place('roundabout', 'Roundabout', 'Streets', ['junction', 'road', 'cars'], 'A round junction with four roads, a green centre island, a statue and trees.', roundabout),
  place('cul_de_sac', 'Cul-de-sac', 'Streets', ['suburb', 'houses', 'road'], 'A quiet dead-end road with family houses, driveways, gardens and parked cars.', culDeSac),

  place('glass_tower_plaza', 'Glass tower plaza', 'Buildings', ['tower', 'plaza', 'glass'], 'One tall glass tower above a paved square with a fountain, benches and trees.', glassTower),
  place('terraced_houses', 'Terraced houses', 'Buildings', ['houses', 'row', 'homes'], 'Two rows of joined houses facing each other, with low fences and parked cars.', terracedRow),
  place('apartment_courtyard', 'Apartment courtyard', 'Buildings', ['flats', 'garden', 'homes'], 'Blocks of flats around a green yard with swings, picnic tables and paths.', courtyard),
  place('school_yard', 'School yard', 'Buildings', ['school', 'playground', 'court'], 'A school building with a ball court, swings, a flag and children playing.', schoolYard),
  place('hospital_forecourt', 'Hospital forecourt', 'Buildings', ['hospital', 'entrance'], 'A large white building with a covered entrance, a drop-off road and white vans.', hospital),

  place('downtown_towers', 'Downtown towers', 'City', ['skyline', 'office', 'traffic'], 'A busy city centre of tall towers around a crossroads with cars and a bus.', downtown),
  place('riverside_promenade', 'Riverside promenade', 'City', ['river', 'bridge', 'walk'], 'A walkway along a river with a bridge, railings, trees and buildings behind.', riverside),
  place('petrol_station', 'Petrol station', 'City', ['fuel', 'forecourt', 'cars'], 'Fuel pumps under a flat roof, a small shop, a price board and a road.', petrol),
  place('city_car_park', 'Car park', 'City', ['parking', 'cars'], 'Rows of marked bays with parked cars, tall lamps, a ticket hut and a barrier.', carPark),

  place('canal_street', 'Canal street', 'Towns and villages', ['canal', 'boats', 'bridge'], 'Narrow tall houses on both sides of a canal with two footbridges and boats.', canalStreet),
  place('hill_town', 'Hill town', 'Towns and villages', ['hill', 'terraces', 'steps'], 'Houses on three stepped terraces with stairs and a round tower on top.', hillTown),
  place('fishing_village_lane', 'Fishing village lane', 'Towns and villages', ['harbour', 'boats', 'sea'], 'A sandy lane of small houses beside two jetties, fishing boats and a lighthouse.', fishingLane),
  place('village_green', 'Village green', 'Towns and villages', ['green', 'pond', 'village'], 'A grassy green with a bandstand, a duck pond and cottages all around.', villageGreen),

  place('factory_yard', 'Factory yard', 'Industrial', ['factory', 'crane', 'lorries'], 'Factory sheds with two tall chimneys, tanks, a crane, lorries and stacked goods.', factory),
  place('container_port', 'Container port', 'Industrial', ['port', 'ship', 'cranes'], 'Stacked shipping containers, two large cranes and a cargo ship at the quay.', containerPort),
  place('scrapyard', 'Scrapyard', 'Industrial', ['scrap', 'cars', 'yard'], 'Old cars piled high inside a walled yard with a crane and a small office.', scrapyard),
  place('power_substation', 'Power substation', 'Industrial', ['electricity', 'pylons'], 'A fenced yard of transformers and steel pylons beside a small control house.', substation),
  place('tank_farm', 'Tank farm', 'Industrial', ['tanks', 'storage', 'pipes'], 'Six large round storage tanks with a pipe line, low walls and tanker lorries.', tankFarm),

  place('railway_platform', 'Railway platform', 'Transport', ['train', 'station', 'rail'], 'A station platform with a three-carriage train, shelters and waiting people.', railPlatform),
  place('airport_apron', 'Airport apron', 'Transport', ['aeroplane', 'airport'], 'Two parked aeroplanes by a low terminal, a control tower and service vehicles.', apron),
  place('bus_terminal', 'Bus terminal', 'Transport', ['bus', 'bays', 'station'], 'Five bus bays with shelters, waiting buses, a ticket hall and travellers.', busTerminal),
  place('bus_depot', 'Bus depot', 'Transport', ['bus', 'garage', 'yard'], 'A big garage with a line of parked buses and a fuel point in the yard.', busDepot),
  place('ferry_landing', 'Ferry landing', 'Transport', ['ferry', 'pier', 'water'], 'A ferry tied to a wide pier, with a waiting hall and a queue of passengers.', ferryLanding),
  place('tram_stop_street', 'Tram stop street', 'Transport', ['tram', 'street', 'rail'], 'A two-car tram on rails in a street of shops, with two shelters and riders.', tramStreet),

  place('night_market', 'Night market', 'Events', ['market', 'food', 'evening'], 'Two lines of food stalls with lamps and crowds along a street at dusk.', nightMarket),
  place('open_air_cinema', 'Open-air cinema', 'Events', ['cinema', 'film', 'lawn'], 'A large screen on a lawn facing rows of chairs, with snack stalls at the sides.', openAirCinema),
  place('sports_field', 'Sports field', 'Events', ['football', 'stands', 'pitch'], 'A marked pitch with two goals, a running track, stands and players.', sportsField),
  place('parade_route', 'Parade route', 'Events', ['parade', 'crowd', 'floats'], 'A street with barriers, floats, marchers and crowds watching from both sides.', parade),
  place('fairground', 'Fairground', 'Events', ['fair', 'wheel', 'tents'], 'A big wheel, a roundabout ride, red-roofed stalls, tents and visitors.', fairground),
  place('wedding_lawn', 'Wedding lawn', 'Events', ['wedding', 'garden', 'chairs'], 'An arch at the end of an aisle of chairs on a lawn, with a marquee for guests.', weddingLawn),
  place('protest_square', 'Protest square', 'Events', ['protest', 'crowd', 'square'], 'A city square with a crowd holding placards in front of a small stage.', protestSquare),
]);
