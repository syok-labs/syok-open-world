// Nature and history places for the Templates catalogue. Pure and deterministic: no clock, no random numbers.
// Each place has its own ground height grid (src/terrain.mjs), written by a small formula, and every item is set on that ground at its own spot.
import { createWorld } from '../world.mjs';
import { createTerrain, MATERIALS } from '../terrain.mjs';
import { groundHeight } from '../walkgrid.mjs';

const SEA_Y = -0.3;          // the water sheet sits here; its surface is 0.1 higher, so ground above -0.2 is dry
const GROUND_KINDS = new Set(['road', 'pond', 'sea_water']);
const [GRASS, DIRT, SAND, ROCK, SNOW] = MATERIALS.map((_, i) => i);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ramp = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };   // 0 at a, 1 at b, smooth between
const wave = (x, z) => Math.sin(x * 0.17 + z * 0.05) * 0.6 + Math.sin(z * 0.21 - x * 0.08) * 0.4;       // about -1..1
const dist = (x, z, cx, cz) => Math.hypot(x - cx, z - cz);

// A place under construction. land(x, z) gives the height in metres and paint(x, z, height, steepness) the ground material, both in world metres.
function place(name, { size = 61, cell = 2, land = () => 0, paint = () => GRASS, sky }) {
  const w = createWorld(name), half = ((size - 1) * cell) / 2, counts = {};
  const t = createTerrain({ size, cell });
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) t.heights[j * size + i] = Math.round(land(i * cell - half, j * cell - half) * 1000) / 1000 + 0;
  const at = (i, j) => t.heights[clamp(j, 0, size - 1) * size + clamp(i, 0, size - 1)];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const steep = Math.max(Math.abs(at(i + 1, j) - at(i, j)), Math.abs(at(i, j + 1) - at(i, j)), Math.abs(at(i + 1, j + 1) - at(i, j))) / cell;
    t.materials[j * size + i] = paint(i * cell - half + cell / 2, j * cell - half + cell / 2, at(i, j), steep);
  }
  t.position = [-half, 0, -half];
  w.layers.ground.items.push(t);
  if (sky) w.sky = { hour: 12, weather: 'clear', amount: 1, ...sky };
  const heightAt = (x, z) => groundHeight(t, x + half, z + half);
  // o: p params, r turn in degrees, m material, lift metres above the ground, y exact height, foot radius (sit on the lowest ground under it).
  const add = (kind, x, z, o = {}) => {
    counts[kind] = (counts[kind] ?? 0) + 1;
    const f = o.foot ?? 0;
    const base = o.y ?? Math.min(...[[0, 0], [f, 0], [-f, 0], [0, f], [0, -f]].map(([dx, dz]) => heightAt(x + dx, z + dz))) + (o.lift ?? 0);
    const it = { id: `${kind}-${counts[kind]}`, kind, label: 'generated', position: [x, base, z].map((v) => Math.round(v * 100) / 100 + 0) };
    if (o.p) it.params = o.p;
    if (o.r) it.rotationY = o.r;
    if (o.m) it.material = o.m;
    w.layers[GROUND_KINDS.has(kind) ? 'ground' : 'build'].items.push(it);
  };
  const many = (kind, spots, o) => spots.forEach(([x, z, r]) => add(kind, x, z, r === undefined ? o : { ...o, r }));
  // The open sea. At the rim the sea bed is lifted to just under the water, so the far edge of the bed never shows beside the water sheet.
  const sea = (x, z, width, depth) => {
    for (let k = 0; k < size; k++) for (const n of [k, (size - 1) * size + k, k * size, k * size + size - 1]) t.heights[n] = Math.max(t.heights[n], SEA_Y - 0.05);
    add('sea_water', x, z, { y: SEA_Y, p: { width, depth } });
  };
  return { w, add, many, sea, heightAt };
}

// Shared land shapes.
const shore = (edge, fall = 0.18) => (x, z) => -clamp((z - edge - wave(x, 0) * 2) * fall, -0.0001, 3);   // flat land, then down into the sea toward +z
const sandShore = (grassTo) => (x, z, h) => (z < grassTo + wave(x, z) * 3 && h > -0.1 ? GRASS : SAND);
const rocky = (base) => (x, z, h, steep) => (steep > 0.6 ? ROCK : base);
const ring = (cx, cz, radius, n, from = 0) => Array.from({ length: n }, (_, i) => { const a = ((from + (i * 360) / n) * Math.PI) / 180; return [cx + Math.cos(a) * radius, cz + Math.sin(a) * radius]; });
const line = (n, x0, z0, dx, dz) => Array.from({ length: n }, (_, i) => [x0 + i * dx, z0 + i * dz]);

// ---------------- Beach ----------------
function umbrellaBeach() {
  const b = place('Umbrella beach', { land: shore(8), paint: sandShore(-22) });
  b.sea(0, 36, 120, 60);
  [-18, -11, -4, 3, 10, 17].forEach((x, i) => { b.add('beach_umbrella', x, -3 + (i % 2) * 2, { p: { colourIndex: i % 3 } }); b.add('beach_umbrella', x + 3, -11 - (i % 3), { p: { colourIndex: (i + 1) % 3 } }); });
  b.many('palm_tree', [[-30, -16, 0], [-25, -22, 90], [-19, -18, 200], [22, -20, 40], [29, -15, 300], [34, -24, 130]]);
  b.many('house', line(4, -18, -30, 12, 0), { p: { width: 5, depth: 4, height: 2.6 } });
  b.add('boat', -26, 16, { y: -0.3, r: 20 }); b.add('boat', 24, 20, { y: -0.3, r: 160, p: { length: 7 } });
  b.many('bench', [[-8, -20], [8, -20]]); b.add('sign', 26, -5); b.add('flag', -26, -4);
  b.many('rock', [[34, 6], [37, 3], [-37, 7]], { p: { radius: 1.6 } });
  return b.w;
}
function beachCove() {
  const cove = (x, z) => -8 + 20 * ramp(8, 30, Math.abs(x));   // the shoreline bends forward on both sides
  const b = place('Beach cove', {
    land: (x, z) => { const d = z - cove(x, z); return d > 0 ? -Math.min(3, d * 0.2) : (9 + wave(x, z) * 2) * ramp(26, 40, Math.abs(x)); },
    paint: (x, z, h, steep) => (h > 1 || steep > 0.5 ? (h > 6 ? GRASS : ROCK) : z < -24 && h > -0.1 ? GRASS : SAND) });
  b.sea(0, 30, 120, 80);
  b.add('pier', 2, 3, { y: -0.3, r: 90, p: { length: 30, width: 3, height: 0.8 } });
  b.add('boat', 8, 12, { y: -0.3, r: 100 }); b.add('boat', -5, 16, { y: -0.3, r: 80, p: { length: 5 } });
  b.many('house', line(5, -20, -20, 10, 0), { p: { width: 5, depth: 4, height: 2.4, roofHeight: 1.8 } });
  b.many('palm_tree', [[-22, -12, 30], [-16, -27, 100], [16, -26, 250], [22, -11, 160], [4, -30, 0]]);
  b.many('beach_umbrella', [[-13, -12], [-7, -13], [12, -12]]);
  b.many('rock', [[-30, 14], [-34, 9], [30, 15], [35, 11], [27, 19]], { p: { radius: 2.5 } });
  b.many('tree', [[-42, -8], [-44, -22], [42, -6], [45, -20], [38, -34], [-38, -34]], { p: { height: 6 } });
  return b.w;
}
function surfBeach() {
  const b = place('Surf beach lookout', { land: shore(6, 0.12), paint: sandShore(-24), sky: { hour: 9 } });
  b.sea(0, 34, 120, 62);
  b.add('scaffolding', 0, -4, { p: { width: 3, height: 3, depth: 2.5 } });
  b.add('tent_marquee', 0, -4, { lift: 3, p: { width: 3, depth: 3, height: 2.2 } });
  b.add('stairs', 0, -8, { p: { steps: 10, stepHeight: 0.3, stepDepth: 0.27, width: 1 } });
  b.add('flag', 3, -2, { p: { poleHeight: 6 } }); b.add('flag', -30, 2, { p: { poleHeight: 4 } }); b.add('flag', 30, 2, { p: { poleHeight: 4 } });
  // surfboards stood in the sand, and rows of white surf in the shallows
  [-16, -14.6, -13.2, -11.8].forEach((x, i) => b.add('door', x, -8, { p: { width: 0.6, height: 2.2 }, m: ['plaster', 'brick', 'glass', 'wood'][i] }));
  for (const [z, shift] of [[12, 0], [17, 5], [23, -4]]) for (let x = -36; x <= 36; x += 14) b.add('wall', x + shift, z, { y: -0.45, p: { length: 7, height: 0.5, thickness: 0.4 }, m: 'plaster' });
  b.many('beach_umbrella', [[10, -5], [16, -9], [-6, -14]], { p: { colourIndex: 2 } });
  b.add('shop', 20, -22, { p: { width: 10, depth: 6, height: 3.2 } });
  b.many('palm_tree', [[-24, -20, 0], [-19, -26, 120], [30, -18, 220], [35, -27, 300]]);
  b.add('car', -8, -24, { p: { bodyColour: 1 } }); b.add('road', 0, -30, { p: { length: 100, width: 6 } });
  return b.w;
}
function sunsetBar() {
  const b = place('Sunset beach bar', { land: shore(10), paint: sandShore(-20), sky: { hour: 17.6 } });
  b.sea(0, 37, 120, 58);
  b.add('food_stall', 0, -10, { p: { width: 6, depth: 4, height: 3 } });
  b.add('tent_marquee', 0, -10, { lift: 2.2, p: { width: 9, depth: 7, height: 2.2 } });
  b.many('chair', line(5, -2.4, -6.6, 1.2, 0), { r: 180 });
  for (const x of [-10, -4, 4, 10]) { b.add('table', x, -1, { p: { width: 1, depth: 1 } }); b.add('chair', x - 0.9, -1, { r: 90 }); b.add('chair', x + 0.9, -1, { r: 270 }); }
  b.many('lamp_post', [[-13, -5], [13, -5], [-13, 4], [13, 4]], { p: { height: 3 } });
  b.many('palm_tree', [[-9, -13, 200], [9, -13, 340], [-18, -8, 60], [19, -6, 130], [-25, -18, 0], [26, -19, 90]]);
  b.many('beach_umbrella', [[-20, 3], [20, 2]]);
  b.add('speaker_stack', -6, -10, { p: { height: 1.4 } }); b.add('sign', 7, -5);
  return b.w;
}

// ---------------- Seaside ----------------
function promenade() {
  const b = place('Seaside promenade', { land: (x, z) => (z < 8 ? 0 : -3 * ramp(8, 10, z)), paint: (x, z, h) => (h < -0.1 ? SAND : z > -2 ? DIRT : GRASS) });
  b.sea(0, 36, 120, 56);
  b.many('wall', line(6, -37.5, 7.4, 15, 0), { p: { length: 15, height: 0.8, thickness: 0.6 } });
  b.add('road', 0, -9, { p: { length: 100, width: 7 } });
  b.many('lamp_post', line(7, -36, 4.5, 12, 0));
  b.many('bench', line(6, -30, 5, 12, 0));
  b.many('shop', line(5, -32, -20, 16, 0), { p: { width: 11, depth: 8, height: 4.5 } });
  b.many('palm_tree', line(6, -30, -2, 12, 0), { p: { height: 5 } });
  b.add('car', -12, -10.5); b.add('car', 18, -7.5, { p: { bodyColour: 2 } });
  b.add('boat', -20, 24, { y: -0.3 }); b.add('boat', 22, 32, { y: -0.3, p: { length: 10, width: 3 } });
  return b.w;
}
function harbourWall() {
  const b = place('Lighthouse harbour wall', { land: (x, z) => (z < -16 ? 0 : -Math.min(3, (z + 16) * 1.5)), paint: (x, z, h) => (h < -0.1 ? SAND : DIRT) });
  b.sea(0, 21, 120, 84);
  // a stone arm out into the water with the lighthouse at its end
  b.many('wall', line(8, -18, -13.5, 0, 6), { y: -1.5, p: { length: 6, height: 2.6, thickness: 3 }, r: 90 });
  b.many('wall', line(3, -14, 31, 6, 0), { y: -1.5, p: { length: 6, height: 2.6, thickness: 3 } });
  b.add('lighthouse', 3, 31, { y: 0, p: { height: 16, radius: 2.4 } });
  b.add('rock', 3, 31, { y: -2.6, p: { radius: 4, flatten: 0.4 } });
  b.many('rock', [[-21, 2], [-22, 14], [-21, 27], [-18, 33], [6, 34], [6, 28], [-9, 34]], { y: -1.2, p: { radius: 1.8 } });
  b.add('boat', -6, -4, { y: -0.3, r: 90 }); b.add('boat', 3, -6, { y: -0.3, r: 90, p: { length: 8 } }); b.add('boat', 12, -3, { y: -0.3, r: 100, p: { length: 5 } });
  b.many('house', line(5, -22, -28, 11, 0), { p: { width: 7, depth: 6, height: 4 } });
  b.many('crate_stack', [[-12, -19], [14, -19]]); b.add('bench', 0, -19); b.many('lamp_post', line(5, -24, -17.5, 12, 0));
  return b.w;
}
function tidePools() {
  const b = place('Rocky tide pools', { land: (x, z) => (z < 4 ? Math.max(0, wave(x * 2, z * 2)) * 0.25 : -clamp((z - 4) * 0.12, 0, 3)), paint: (x, z, h) => (z < -22 ? GRASS : wave(x, z * 1.7) > 0.25 ? SAND : ROCK), sky: { hour: 10, weather: 'overcast', amount: 0.4 } });
  b.sea(0, 37, 120, 62);
  for (const [x, z, r] of [[-12, -6, 3], [-3, -11, 2], [7, -4, 4], [16, -10, 2.5], [-20, 1, 2], [1, 3, 2.2]]) {
    b.add('pond', x, z, { lift: 0.2, p: { radius: r } });
    ring(x, z, r + 1.1, 5, x * 20).forEach(([rx, rz], i) => b.add('rock', rx, rz, { lift: -0.2, p: { radius: 0.6 + (i % 3) * 0.3, flatten: 0.6 } }));
  }
  b.many('rock', [[-28, 8], [-22, 13], [24, 7], [29, 14], [10, 15], [-8, 17], [34, -2], [-34, -4]], { lift: -0.5, p: { radius: 3, flatten: 0.7 } });
  b.many('bush', [[-24, -26], [-10, -28], [12, -27], [27, -24]], { p: { radius: 1.2 } });
  return b.w;
}
function fishingJetty() {
  const b = place('Fishing jetty', { land: shore(-12, 0.3), paint: sandShore(-18), sky: { hour: 7.5 } });
  b.sea(0, 26, 120, 80);
  b.add('pier', 0, 0, { y: -0.3, r: 90, p: { length: 30, width: 3.5, height: 0.9 } });
  b.add('pier', 0, 13.5, { y: -0.3, p: { length: 14, width: 3.5, height: 0.9 } });
  b.many('bench', [[-4, 13.5], [4, 13.5]], { y: 0.9 });
  b.add('crate_stack', 0, 12.8, { y: 0.9, p: { size: 0.5 } });
  b.add('boat', -6, 4, { y: -0.3, r: 90 }); b.add('boat', 6, 8, { y: -0.3, r: 85, p: { length: 7 } }); b.add('boat', 12, -2, { y: -0.3, r: 110, p: { length: 4 } });
  b.add('house', -12, -22, { p: { width: 6, depth: 5, height: 2.6 } }); b.add('shop', 9, -23, { p: { width: 7, depth: 6, height: 3 } });
  b.many('crate_stack', [[-5, -17], [4, -18]]); b.add('market_table', 12, -17); b.add('sign', 3, -15.5); b.add('lamp_post', -3, -15.5);
  b.many('palm_tree', [[-22, -24, 0], [20, -22, 200]]);
  b.many('tree', [[-30, -32], [-18, -36], [0, -34], [22, -35], [32, -28]], { p: { height: 7 } });
  return b.w;
}

// ---------------- Cliff ----------------
function cliffPath() {
  // high ground on the north side, a sheer face, then the sea
  const b = place('Cliff coast path', {
    land: (x, z) => { const edge = 2 + wave(x, 0) * 3; return z < edge ? 16 : 16 - 19 * ramp(edge, edge + 3, z); },
    paint: (x, z, h, steep) => (steep > 0.8 ? ROCK : h < 0 ? SAND : z > -9 + wave(x, 0) * 3 && z < -4 + wave(x, 0) * 3 ? DIRT : GRASS) });
  b.sea(0, 32, 120, 60);
  b.many('fence', line(9, -40, -1.5, 10, 0), { p: { length: 8, height: 1.1 } });
  b.add('bench', -8, -10); b.add('bench', 16, -10); b.add('sign', -28, -10);
  b.add('house', 24, -30, { p: { width: 9, depth: 7 } }); b.add('lighthouse', -30, -24, { p: { height: 14, radius: 2 } });
  b.many('bush', [[-16, -16], [-2, -20], [8, -15], [34, -13], [-42, -12]], { p: { radius: 1.1 } });
  b.many('rock', [[-30, 9], [-12, 11], [5, 8], [20, 12], [36, 9], [-42, 8], [12, 15]], { y: -1, p: { radius: 3.5 } });
  b.add('boat', -5, 30, { y: -0.3, r: 10 });
  return b.w;
}
function clifftopLookout() {
  const b = place('Clifftop lookout', {
    land: (x, z) => { const d = dist(x * 0.8, z, 0, -10) + wave(x, z) * 1.5; return 14 * (1 - ramp(22, 26, d)); },
    paint: rocky(GRASS), sky: { hour: 16.5 } });
  b.add('gazebo', 0, -14, { p: { radius: 3.5 } });
  b.many('fence', ring(0, -10, 19, 14).map(([x, z]) => [x * 1.18, z]).map(([x, z], i) => [x, z, -(i * 360) / 14 - 90]).filter((s) => !(s[0] > -5 && s[0] < 5 && s[1] < -20)), { p: { length: 6 } });
  b.add('bench', -6, -2); b.add('bench', 6, -2); b.add('flag', 0, 3); b.add('sign', -5, -22);
  b.add('stairs', 0, -40, { lift: 0, p: { steps: 30, stepHeight: 0.45, stepDepth: 0.4, width: 3 } });
  b.many('tree', [[-13, -18], [13, -16], [-16, -8]], { p: { height: 5, conifer: 1 } });
  b.many('tree', [[-40, -30], [-34, 6], [38, -26], [36, 14], [-20, 28], [16, 30], [44, -4], [-46, -8]], { p: { height: 7, conifer: 1 } });
  b.many('rock', [[-30, -14], [28, -6], [8, 22], [-12, 20]], { p: { radius: 2.5 } });
  return b.w;
}
function quarryCliff() {
  // three benches cut into the hill, and a flat dusty floor
  const step = (z, at) => 6 * ramp(at, at - 2, z);
  const b = place('Quarry cliff', {
    land: (x, z) => { const k = Math.abs(x) * 0.35; return step(z + k, -6) + step(z + k, -16) + step(z + k, -26); },
    paint: (x, z, h, steep) => (steep > 0.8 ? ROCK : h > 17 ? GRASS : DIRT) });
  b.add('crane', -18, 4, { p: { height: 16, jibLength: 12 } });
  b.add('forklift', 6, 10); b.add('forklift', -6, 18, { r: 140 });
  b.add('container', 18, 16, { r: 30, p: { length: 7 } }); b.add('warehouse', 26, 24, { p: { width: 14, depth: 10, height: 5 } });
  b.many('rock', [[-8, 0], [-4, 2], [-6, 4], [2, -1], [12, 3], [15, 5]], { p: { radius: 1.6, flatten: 0.7 }, m: 'concrete' });
  b.many('crate_stack', [[-16, 24], [-12, 26]]); b.add('road', 0, 36, { p: { length: 90, width: 7 } });
  b.many('barrier_fence', line(7, -16, 29, 5, 0), { p: { length: 4 } });
  b.many('shipping_pallet', [[8, 20], [11, 22], [14, 20]], { p: { loadHeight: 1.4 } });
  b.many('tree', [[-24, -40], [-8, -38], [10, -40], [26, -42]], { p: { height: 6, conifer: 1 } });
  return b.w;
}
function redCanyon() {
  const mid = (z) => Math.sin(z * 0.06) * 8;   // the canyon floor winds north to south
  const b = place('Red rock canyon', {
    land: (x, z) => { const d = Math.abs(x - mid(z)) + wave(x, z) * 1.5; return 11 * ramp(9, 12, d) + 9 * ramp(19, 23, d); },
    paint: (x, z, h, steep) => (steep > 0.8 ? DIRT : h > 15 ? ROCK : SAND), sky: { hour: 15.5 } });
  for (let z = -48; z <= 48; z += 12) b.add('rock', mid(z) + (z % 24 === 0 ? 7 : -7), z, { lift: -0.4, p: { radius: 1.8 }, m: 'brick' });
  b.many('pond', [[mid(-10), -10], [mid(-18) + 1, -18]], { lift: 0.05, p: { radius: 3.5 } });
  b.add('tent', mid(14) - 3, 14); b.add('tent', mid(20) + 3, 20); b.add('flag', mid(10) + 3, 10);
  b.many('cactus', [[mid(30) - 5, 30], [mid(2) + 6, 2], [mid(-34) - 4, -34], [mid(40) + 5, 40]], { p: { height: 2.5 } });
  b.many('rock', [[mid(-6) - 10.5, -6], [mid(24) + 10.5, 24]], { p: { radius: 3, flatten: 1 }, m: 'brick' });
  return b.w;
}

// ---------------- Caves ----------------
// There is no digging tool, so a cave is built: a ring of big boulders two high, and a roof of wide flat boulders resting on them.
function chamber(b, cx, cz, radius, m) {
  ring(cx, cz, radius, 22, 0).forEach(([x, z], i) => {
    const a = (i * 360) / 22;
    if (a > 65 && a < 115) return;   // the way in, toward +z
    b.add('rock', x, z, { y: -0.8, p: { radius: 3.4 + (i % 3) * 0.4, flatten: 1 }, m });
    b.add('rock', x * 0.985, cz + (z - cz) * 0.97, { y: 3.6 + (i % 2) * 0.7, p: { radius: 3 + (i % 2) * 0.6, flatten: 0.85 }, m });
  });
  [[0, 0, 7.6], ...ring(cx, cz, radius * 0.55, 6, 15).map(([x, z]) => [x - cx, z - cz, 7]), ...ring(cx, cz, radius * 0.95, 10, 0).map(([x, z]) => [x - cx, z - cz, 6.4])]
    .forEach(([dx, dz, y], i) => b.add('rock', cx + dx, cz + dz, { y: y + (i % 3) * 0.3, p: { radius: 6, flatten: 0.3 }, m }));
}
function caveMouth() {
  // a hill with a level cut running into it; boulders frame the opening and roof the cut
  const b = place('Hillside cave mouth', {
    land: (x, z) => 17 * ramp(-4, -20, z) * ramp(4, 7, Math.abs(x)) + 17 * ramp(-24, -30, z) * (1 - ramp(4, 7, Math.abs(x))) + Math.max(0, wave(x, z)) * ramp(-20, -40, z) * 3,
    paint: (x, z, h, steep) => (steep > 0.7 ? ROCK : h < 0.5 && Math.abs(x) < 4 && z < 30 ? DIRT : GRASS) });
  for (const s of [-1, 1]) {
    [[5.6, -5, 2.8, 0], [6, -9, 3, 0], [6, -14, 3, 0], [6, -19, 3, 0], [5.6, -5, 2.2, 3.8], [9, -4, 2.5, 0]].forEach(([x, z, r, y]) => b.add('rock', s * x, z, { y: y - 0.4, p: { radius: r, flatten: 1 } }));
  }
  for (const [x, z, y] of [[-2.8, -5, 5], [2.8, -5, 5.3], [0, -6, 6.2], [0, -10, 5.4], [0, -15, 5.2], [0, -20, 5]]) b.add('rock', x, z, { y, p: { radius: 4, flatten: 0.45 } });
  b.many('rock', [[-3, -23], [0, -24], [3, -23]], { y: 0, p: { radius: 3, flatten: 1 }, m: 'asphalt' });
  b.add('stalagmite', -2.6, -15, { p: { height: 1.8 } }); b.add('stalagmite', 2.7, -11, { p: { height: 1.2 } });
  b.many('rock', [[-8, 1], [9, 3], [-12, 6]], { p: { radius: 1.2 } });
  b.many('bush', [[-10, -1], [11, -2], [-15, 3], [14, 8]], { p: { radius: 1.1 } });
  b.many('tree', [[-22, 0], [-26, 14], [-18, 24], [22, -2], [27, 12], [20, 26], [-34, -4], [34, 2]], { p: { height: 7, conifer: 1 } });
  b.add('sign', 6, 5);
  return b.w;
}
function caveChamber() {
  const b = place('Rock cave chamber', { size: 41, paint: (x, z) => (dist(x, z, 0, 0) < 16 ? (wave(x * 2, z * 2) > 0.2 ? DIRT : ROCK) : GRASS), sky: { hour: 17.8, weather: 'overcast', amount: 0.6 } });
  chamber(b, 0, 0, 12);
  b.many('stalagmite', [[-7, -4], [6, -6], [-3, -8], [8, 2]], { p: { height: 2.6 } });
  b.many('stalagmite', [[-8, 3], [3, -8], [7, -2]], { p: { height: 1.4 } });
  b.many('rock', [[-5, 1], [4, -3], [1, -6], [6, 5]], { p: { radius: 0.8, flatten: 0.6 } });
  b.add('crate_stack', -4, -3, { p: { size: 0.6 } }); b.add('lamp_post', -1.5, -5, { p: { height: 2 } }); b.add('lamp_post', 6.5, 0, { p: { height: 2 } });
  return b.w;
}
function cavePool() {
  const b = place('Cave pool chamber', { size: 41, paint: (x, z) => (dist(x, z, 0, 0) < 17 ? ROCK : GRASS), sky: { hour: 7.6, weather: 'overcast', amount: 0.7 } });
  chamber(b, 0, 0, 13);
  b.add('pond', 0, -3, { lift: 0.05, p: { radius: 6 } });
  ring(0, -3, 7.4, 9, 10).forEach(([x, z], i) => b.add('rock', x, z, { lift: -0.2, p: { radius: 0.5 + (i % 3) * 0.25, flatten: 0.7 } }));
  b.many('stalagmite', [[-9, 0], [8, -6], [-7, -7], [9, 1], [0, -11]], { p: { height: 3 } });
  b.many('stalagmite', [[-2, -3], [2.5, -5]], { p: { height: 1.6 } });
  b.add('lamp_post', -6, 5, { p: { height: 2.2 } }); b.add('lamp_post', 6, 5, { p: { height: 2.2 } });
  return b.w;
}
function mineEntrance() {
  const b = place('Mine entrance rails', {
    land: (x, z) => 15 * ramp(-8, -18, z) * ramp(3.5, 6, Math.abs(x)) + 15 * ramp(-22, -28, z) * (1 - ramp(3.5, 6, Math.abs(x))),
    paint: (x, z, h, steep) => (steep > 0.7 ? ROCK : h > 8 ? GRASS : DIRT), sky: { hour: 16 } });
  b.add('rail_track', 0, 4, { r: 90, p: { length: 40 } });
  for (const z of [-8, -12, -16, -20]) b.add('arch', 0, z, { p: { width: 5.4, height: 3.6, thickness: 0.5 }, m: 'wood' });
  for (const z of [-10, -15, -20]) b.add('rock', 0, z, { y: 4, p: { radius: 4.2, flatten: 0.45 } });
  b.many('rock', [[-6, -9], [6, -9], [-6.5, -14], [6.5, -14]], { y: -0.5, p: { radius: 2.8, flatten: 1 } });
  b.many('rock', [[-2.5, -24], [2.5, -24]], { y: 0, p: { radius: 3, flatten: 1 }, m: 'asphalt' });
  b.many('crate_stack', [[6, -2], [8, 1]]); b.add('shipping_pallet', 6, 5); b.add('warehouse', -17, 6, { r: 90, p: { width: 10, depth: 8, height: 4 } });
  b.add('sign', 3.5, -4); b.add('lamp_post', -3.8, -5); b.add('lamp_post', 3.8, 9);
  b.many('rock', [[10, 14], [13, 11], [11, 9]], { p: { radius: 1.5, flatten: 0.6 } });
  b.many('tree', [[-20, 20], [18, 22], [26, 6], [-28, -4]], { p: { height: 7, conifer: 1 } });
  return b.w;
}

// ---------------- Mountain ----------------
function mountainPass() {
  const b = place('Mountain pass road', {
    cell: 2.5,
    land: (x, z) => { const d = Math.abs(z) + wave(x, z) * 2; return ramp(8, 42, d) * (26 + 9 * Math.sin(x * 0.09 + (z > 0 ? 1 : 3))); },
    paint: (x, z, h, steep) => (h > 24 ? SNOW : steep > 0.7 ? ROCK : GRASS) });
  b.add('road', 0, 0, { p: { length: 100, width: 6 } });
  b.add('car', -14, -1.5); b.add('car', 20, 1.5, { r: 180, p: { bodyColour: 1 } });
  b.add('sign', -30, 4.5); b.add('sign', 30, -4.5);
  b.many('barrier_fence', line(8, -28, 4.2, 8, 0), { p: { length: 6 } });
  b.many('tree', [[-40, -9], [-28, -12], [-18, -10], [4, -13], [14, -9], [36, -11], [-34, 12], [-8, 10], [8, 13], [26, 10], [42, 12]], { foot: 1, p: { height: 6, conifer: 1 } });
  b.many('rock', [[-4, -7], [30, 7], [-22, 7]], { p: { radius: 1.6 } });
  return b.w;
}
function alpineHut() {
  const peak = (x, z, cx, cz, h, r) => h * Math.max(0, 1 - dist(x, z, cx, cz) / r);
  const b = place('Alpine hut', {
    cell: 2.5,
    land: (x, z) => ramp(14, 26, dist(x, z, 0, 4)) * Math.max(peak(x, z, -28, -48, 42, 46), peak(x, z, 24, -52, 34, 42), peak(x, z, 60, 0, 20, 36), peak(x, z, -62, 8, 22, 36)),
    paint: (x, z, h, steep) => (h > 17 ? SNOW : steep > 0.65 ? ROCK : GRASS), sky: { hour: 10 } });
  b.add('house', 0, -4, { p: { width: 9, depth: 7, height: 3, roofHeight: 3.5 }, m: 'wood' });
  b.add('fence', -9, 4, { p: { length: 10 } }); b.add('fence', 9, 4, { p: { length: 10 } });
  b.add('picnic_table', 6, 8); b.add('bench', -5, 1); b.add('flag', 9, -4); b.add('sign', -3, 9);
  b.many('crate_stack', [[-8, -4]], { p: { size: 0.6 } });
  b.add('pond', -16, 12, { lift: 0.05, p: { radius: 5 } });
  b.many('tree', [[-18, -10], [-22, -2], [17, -12], [22, -2], [16, 14], [-8, 22], [6, 24], [25, 20]], { foot: 1, p: { height: 7, conifer: 1 } });
  b.many('rock', [[12, 6], [-12, -8], [20, 8]], { p: { radius: 1.2 } });
  return b.w;
}
function snowCamp() {
  const b = place('Snowy peak camp', {
    cell: 2.5,
    land: (x, z) => ramp(14, 24, dist(x, z, 0, 4)) * Math.max(44 * Math.max(0, 1 - dist(x, z, 4, -48) / 44), 24 * Math.max(0, 1 - dist(x, z, -46, -14) / 32), 16 * Math.max(0, 1 - dist(x, z, 46, 4) / 30)) + Math.max(0, wave(x, z)) * ramp(14, 30, dist(x, z, 0, 4)),
    paint: (x, z, h, steep) => (steep > 0.95 ? ROCK : SNOW), sky: { hour: 11, weather: 'snow', amount: 0.25 } });
  b.add('tent', -4, 2, { p: { radius: 2.5, height: 2.6 } }); b.add('tent', 4, 0); b.add('tent', 0, -6);
  b.add('flag', 7, -5, { p: { poleHeight: 7 } });
  b.many('crate_stack', [[-9, -2], [8, 5]], { p: { size: 0.6 } });
  b.many('bench', [[0, 7]]); b.add('rock', 0, 3, { p: { radius: 0.5 } });
  b.many('rock', [[-14, -8], [13, -9], [17, 8], [-16, 12]], { foot: 1, p: { radius: 2 } });
  b.many('shipping_pallet', [[-7, 7]]);
  return b.w;
}

// ---------------- Forest ----------------
// Trees in a jittered grid, fixed by their position in the grid; keep(x, z) leaves clearings.
function woods(b, keep, { step = 9, reach = 36, conifer = 1, height = 8 } = {}) {
  let n = 0;
  for (let gz = -reach; gz <= reach; gz += step) for (let gx = -reach; gx <= reach; gx += step) {
    n++;
    const x = gx + ((n * 7) % 5) - 2, z = gz + ((n * 3) % 5) - 2;
    if (keep(x, z)) b.add('tree', x, z, { foot: 0.5, p: { height: height + (n % 4), conifer, crownRadius: conifer ? 2 : 2.5 } });
  }
}
function pineClearing() {
  const b = place('Pine forest clearing', { land: (x, z) => Math.max(0, wave(x, z)) * 4 * ramp(16, 34, dist(x, z, 0, 0)), paint: (x, z) => (dist(x, z, 0, 0) < 6 || (Math.abs(x) < 2 && z > 0) ? DIRT : GRASS), sky: { hour: 9.5 } });
  woods(b, (x, z) => dist(x, z, 0, 0) > 15 && !(Math.abs(x) < 6 && z > 0), { step: 8, reach: 40 });
  b.add('house', -6, -7, { p: { width: 5, depth: 4, height: 2.4 }, m: 'wood' });
  b.many('rock', ring(2, 1, 1.2, 6), { p: { radius: 0.3 } });
  b.add('bench', 2, 4.5, { r: 180 }); b.add('bench', 6, 1, { r: 270 });
  b.many('crate_stack', [[6, -6]], { p: { size: 0.5 } });
  b.many('bush', [[-12, 4], [11, -9], [10, 8], [-9, 11]], { p: { radius: 0.9 } });
  b.add('rock', -10, -1, { p: { radius: 1.3 } });
  return b.w;
}
function jungleRiver() {
  const bed = (x) => Math.sin(x * 0.07) * 4;   // the river runs east to west
  const b = place('Jungle river crossing', {
    land: (x, z) => -2.2 * (1 - ramp(4, 7, Math.abs(z - bed(x)))),
    paint: (x, z, h) => (h < -0.5 ? SAND : Math.abs(x) < 2 ? DIRT : GRASS), sky: { hour: 11, weather: 'fog', amount: 0.15 } });
  b.add('sea_water', 0, 0, { y: -0.9, p: { width: 120, depth: 24 } });
  b.add('bridge', 0, 0, { y: -1.6, r: 90, p: { length: 18, width: 3, height: 1.4 } });
  woods(b, (x, z) => Math.abs(z - bed(x)) > 9 && Math.abs(x) > 6, { step: 10, reach: 35, conifer: 0, height: 7 });
  b.many('palm_tree', [[-8, -11, 0], [8, -13, 90], [-9, 12, 200], [7, 13, 300], [-22, 10, 40], [20, -10, 150], [-6, -24, 250], [6, 25, 20]], { p: { height: 7 } });
  b.many('bush', [[-12, -9], [13, 10], [-4, 14], [4, -13], [26, 10], [-28, -10]], { p: { radius: 1.6 } });
  b.many('rock', [[-14, bed(-14)], [12, bed(12) + 2], [28, bed(28) - 1]], { y: -1.5, p: { radius: 1.4 } });
  return b.w;
}
function bambooGrove() {
  const b = place('Bamboo grove path', { paint: (x, z) => (Math.abs(x) < 3 ? DIRT : GRASS), sky: { hour: 14 } });
  let n = 0;
  for (let z = -30; z <= 30; z += 5) for (const x of [-17, -11, -5.5, 5.5, 11, 17]) {
    n++;
    b.add('bamboo_clump', x + ((n * 7) % 3) * 0.6 - 0.6, z + ((n * 5) % 4) * 0.5, { r: (n * 47) % 360, p: { height: 6 + (n % 4) } });
  }
  b.many('lamp_post', [[-3, -18], [3, 0], [-3, 18]], { p: { height: 2 } });
  b.add('bench', 3, 12, { r: 270 }); b.add('rock', -3, 6, { p: { radius: 0.7 } });
  b.add('arch', 0, -26, { p: { width: 6, height: 4 }, m: 'wood' });
  return b.w;
}

// ---------------- Desert ----------------
const dunes = (amp, calm) => (x, z) => amp * ramp(calm, calm + 20, dist(x, z, 0, 0)) * (0.5 + 0.5 * Math.sin(x * 0.13 + Math.sin(z * 0.09) * 2));
function oasis() {
  const b = place('Desert oasis', { land: dunes(6, 18), paint: (x, z) => (dist(x, z, 0, -2) < 14 + wave(x, z) * 2 ? GRASS : SAND), sky: { hour: 14 } });
  b.add('pond', 0, -2, { lift: 0.05, p: { radius: 8 } });
  ring(0, -2, 11, 9, 20).forEach(([x, z], i) => b.add('palm_tree', x, z, { r: (i * 77) % 360, p: { height: 5 + (i % 3) * 1.5 } }));
  b.many('bush', ring(0, -2, 9.8, 7, 0), { p: { radius: 0.8 } });
  b.many('rock', [[-9, 7], [10, 5]], { p: { radius: 1.2 } });
  b.add('tent', -5, 17, { p: { radius: 3, height: 3 } }); b.add('tent', 3, 19); b.add('market_table', 9, 15);
  b.many('cactus', [[-26, -10], [28, 8], [24, -20], [-22, 22]], { foot: 0.5 });
  return b.w;
}
function duneCamp() {
  const b = place('Dune camp', { cell: 2.5, land: dunes(9, 14), paint: () => SAND, sky: { hour: 17.4 } });
  ring(0, 0, 9, 5, 200).forEach(([x, z], i) => b.add('tent', x, z, { p: { radius: 2.6, height: 2.8 + (i % 2) * 0.4 }, m: ['plaster', 'brick'][i % 2] }));
  b.many('rock', ring(0, 0, 1, 6), { p: { radius: 0.25 } });
  b.add('tent_marquee', 0, 11, { p: { width: 7, depth: 5, height: 2.4 } }); b.add('table', 0, 11, { p: { width: 2.4, depth: 1, height: 0.45 } });
  b.many('crate_stack', [[10, 6], [12, 8]], { p: { size: 0.7 } });
  b.many('shipping_pallet', [[-10, 7], [-12, 5]], { p: { loadHeight: 0.8 } });
  b.add('lamp_post', -4, 4, { p: { height: 2 } }); b.add('flag', 6, -6, { p: { poleHeight: 6 } });
  b.many('fence', [[-14, -4]], { r: 90, p: { length: 8 } });
  b.many('cactus', [[30, -22], [-34, 18]], { foot: 0.5, p: { height: 4 } });
  return b.w;
}
function desertStop() {
  const b = place('Desert road stop', { land: (x, z) => 8 * ramp(22, 48, Math.abs(z + 2)) * (0.6 + 0.4 * Math.sin(x * 0.1 + z * 0.04)), paint: (x, z) => (Math.abs(z) < 6 || (z < 0 && z > -20 && Math.abs(x) < 20) ? DIRT : SAND), sky: { hour: 15 } });
  b.add('road', 0, 2, { p: { length: 100, width: 8 } });
  b.add('shop', -6, -12, { p: { width: 10, depth: 7, height: 3.6 } });
  b.add('tent_marquee', 8, -10, { p: { width: 8, depth: 6, height: 3.4 } });
  b.add('speaker_stack', 6, -10, { p: { width: 0.7, height: 1.6 } }); b.add('speaker_stack', 10, -10, { p: { width: 0.7, height: 1.6 } });   // fuel pumps
  b.add('car', 8, -8); b.add('car', -22, 4, { r: 180, p: { length: 7, width: 2.4, bodyColour: 2 } });
  b.add('sign', 17, -4, { p: { width: 4, height: 2, postHeight: 5 } });
  b.add('picnic_table', -16, -9); b.add('bench', 0, -7);
  b.many('cactus', [[-26, -16], [22, -18], [30, -6], [-34, 12], [14, 16], [-8, 18], [38, 14]], { foot: 0.5 });
  b.many('rock', [[24, 12], [-20, 14], [34, -16]], { foot: 1, p: { radius: 1.8, flatten: 0.7 }, m: 'brick' });
  return b.w;
}

// ---------------- Island ----------------
const isle = (cx, cz, r, h) => (x, z) => { const d = dist(x, z, cx, cz) + wave(x, z) * 2; return d < r ? h * ramp(r, r * 0.45, d) : -Math.min(3, (d - r) * 0.3); };
function tropicalIsland() {
  const b = place('Small tropical island', { land: isle(0, 0, 22, 4), paint: (x, z, h) => (h > 1.2 ? GRASS : SAND) });
  b.sea(0, 0, 120, 120);
  b.many('palm_tree', [[0, -2, 0], [-6, 3, 140], [5, 5, 260], [-3, -9, 60], [9, -5, 320], [-11, -3, 200], [2, 10, 90]], { p: { height: 7 } });
  b.add('house', 1, -5, { p: { width: 4, depth: 3.5, height: 2.2 }, m: 'wood' });
  b.many('bush', [[-8, -8], [8, 2], [-2, 6], [6, -10]], { p: { radius: 1 } });
  b.add('beach_umbrella', -7, 17); b.add('beach_umbrella', 10, 15, { p: { colourIndex: 1 } });
  b.many('rock', [[18, -10], [-19, 9], [-16, -15]], { p: { radius: 1.6 } });
  b.add('boat', 4, 30, { y: -0.3, r: 15 });
  return b.w;
}
function dockIsland() {
  const b = place('Island with dock', { land: isle(0, -12, 20, 3), paint: (x, z, h) => (h > 1 ? GRASS : SAND), sky: { hour: 16 } });
  b.sea(0, 0, 120, 120);
  b.add('pier', 0, 17, { y: -0.3, r: 90, p: { length: 24, width: 3, height: 0.9 } });
  b.add('pier', 4, 27.5, { y: -0.3, p: { length: 8, width: 3, height: 0.9 } });
  b.add('boat', -4.5, 24, { y: -0.3, r: 90, p: { length: 7 } }); b.add('boat', 9, 23, { y: -0.3, r: 80 });
  b.add('house', 0, -14, { p: { width: 8, depth: 6, height: 3 } });
  b.add('flag', 6, -10); b.add('crate_stack', 0, 5.5, { p: { size: 0.6 } }); b.add('lamp_post', 2.5, 4);
  b.many('tree', [[-9, -16], [9, -18], [-6, -23], [5, -24]], { p: { height: 6 } });
  b.many('palm_tree', [[-11, -6, 30], [11, -5, 210], [-13, -18, 100]]);
  b.many('rock', [[-20, -2], [19, -20], [15, -28]], { p: { radius: 2 } });
  return b.w;
}

// ---------------- Farm ----------------
function orchard() {
  const b = place('Fruit orchard', { land: (x, z) => Math.max(0, wave(x * 0.5, z * 0.5)) * 2 * ramp(32, 45, dist(x, z, 0, 0)), paint: (x, z) => (Math.abs(x) < 2.5 ? DIRT : GRASS), sky: { hour: 15 } });
  for (const x of [-24, -18, -12, -6, 6, 12, 18, 24]) for (const z of [-16, -8, 0, 8, 16]) b.add('tree', x, z, { p: { height: 3.5, crownRadius: 1.8 } });
  b.add('house', 0, -30, { p: { width: 9, depth: 7 } }); b.add('warehouse', 18, -30, { p: { width: 10, depth: 8, height: 4 } });
  b.many('crate_stack', [[1.5, -4], [-1.5, 9]], { p: { size: 0.6 } });
  b.add('forklift', 14, 22);
  b.many('fence', line(7, -30, 26, 10, 0).filter(([x]) => x !== 0), { p: { length: 10 } });
  b.many('fence', line(6, -30, -23, 12, 0).filter(([x]) => Math.abs(x) > 6), { p: { length: 12 } });
  b.add('sign', 3.5, 28);
  return b.w;
}
function paddyFields() {
  const b = place('Paddy fields', { land: (x, z) => 14 * ramp(-34, -58, z) * (0.8 + 0.2 * Math.sin(x * 0.08)), paint: (x, z, h) => (h > 0.5 ? GRASS : DIRT), sky: { hour: 8.5 } });
  for (const x of [-27, -9, 9, 27]) for (const z of [-18, -3, 12]) {
    b.add('sea_water', x, z, { y: 0, p: { width: 15, depth: 12 }, });
    for (let dx = -5; dx <= 5; dx += 5) b.add('bush', x + dx, z + (dx === 0 ? 2 : -2), { p: { radius: 0.45 } });
  }
  b.many('house', [[-20, -30], [-6, -31], [20, -30]], { p: { width: 6, depth: 5, height: 2.4, roofHeight: 2.6 }, m: 'wood' });
  b.many('palm_tree', [[-38, -28, 0], [-13, -29, 90], [12, -30, 200], [34, -28, 300], [-40, 22, 40], [40, 20, 130]]);
  b.add('road', 0, 23, { p: { length: 100, width: 4 } });
  return b.w;
}
function ranch() {
  const b = place('Ranch with paddock', { land: (x, z) => 7 * ramp(34, 56, dist(x, z, 0, 0)) * (0.7 + 0.3 * Math.sin(x * 0.07 + z * 0.09)), paint: (x, z) => (x > 2 && x < 30 && z > -16 && z < 12 ? DIRT : GRASS), sky: { hour: 17 } });
  b.many('fence', [...line(3, 6, -16, 10, 0), ...line(3, 6, 12, 10, 0)], { p: { length: 10, height: 1.4 } });
  b.many('fence', [...line(3, 1, -11, 0, 9.4), ...line(3, 31, -11, 0, 9.4)], { r: 90, p: { length: 9.4, height: 1.4 } });
  b.add('house', -18, -14, { p: { width: 12, depth: 8, height: 3.5 } });
  b.add('warehouse', -20, 10, { r: 90, p: { width: 12, depth: 10, height: 5 }, m: 'brick' });
  b.many('shipping_pallet', [[-9, 8], [-9, 11]], { p: { loadHeight: 0.9 } });
  b.add('container', 16, -10, { p: { length: 4, width: 1.5, height: 1.5, colourIndex: 2 } });
  b.add('pond', 22, 4, { lift: 0.05, p: { radius: 2 } });
  b.add('car', -10, -6, { p: { bodyColour: 2, length: 5, width: 2.1 } });
  b.add('road', 0, 26, { p: { length: 90, width: 5 } });
  b.add('arch', -6, 22, { p: { width: 6, height: 4.5, thickness: 0.4 }, m: 'wood' });
  b.many('tree', [[-30, -20], [-26, -26], [10, -28], [24, -26], [38, -8], [-34, 0]], { p: { height: 7 } });
  return b.w;
}

// ---------------- Historical ----------------
function stoneCircle() {
  const b = place('Standing stone circle', { land: (x, z) => 4 * (1 - ramp(16, 40, dist(x, z, 0, 0))), paint: (x, z) => (dist(x, z, 0, 0) < 4 ? DIRT : GRASS), sky: { hour: 6.8, weather: 'fog', amount: 0.2 } });
  ring(0, 0, 11, 12).forEach(([x, z], i) => b.add('wall', x, z, { lift: -0.2, r: -(i * 30) + 90, p: { length: 1.8, height: 3.6 + (i % 3) * 0.5, thickness: 0.9 } }));
  b.add('wall', 0, 0, { p: { length: 3, height: 0.9, thickness: 1.6 } });
  b.many('rock', [[14, 6], [-15, -5], [3, 15]], { p: { radius: 0.9, flatten: 0.6 } });
  b.many('bush', [[-20, 10], [18, -14], [22, 12]], { foot: 0.5, p: { radius: 1.2 } });
  b.many('tree', [[-40, -30], [-32, -36], [38, 28], [-36, 30], [40, -24]], { p: { height: 8 } });
  return b.w;
}
function ruinedTemple() {
  const b = place('Ruined temple', { land: (x, z) => Math.max(0, wave(x, z)) * 3 * ramp(22, 36, dist(x, z, 0, 0)), paint: (x, z) => (dist(x, z, 0, 0) < 20 && wave(x * 3, z * 3) > -0.1 ? SAND : GRASS), sky: { hour: 16.8 } });
  for (const x of [-9, 9]) [-12, -6, 0, 6, 12].forEach((z, i) => b.add('column', x, z, { p: { radius: 0.7, height: (x < 0 ? [6, 6, 6, 3, 1.5] : [6, 6, 2.5, 6, 4])[i] } }));
  for (const x of [-3.5, 3.5]) b.add('column', x, -12, { p: { radius: 0.7, height: 6 } });
  b.add('wall', 0, -12, { y: 6.6, p: { length: 20, height: 0.9, thickness: 1.8 } });   // the beam still on the back columns
  b.add('wall', -9, -9, { y: 6.6, r: 90, p: { length: 8, height: 0.8, thickness: 1.6 } });
  b.add('wall', 0, -17, { p: { length: 14, height: 3, thickness: 1 } });
  b.add('wall', -13, 2, { r: 90, p: { length: 9, height: 1.4, thickness: 0.8 } });
  b.add('statue', 0, -9, { p: { height: 4 } });
  b.add('stairs', 0, 20, { r: 180, p: { steps: 4, stepHeight: 0.2, stepDepth: 0.8, width: 6 } });
  b.many('column', [[4, 9], [-5, 5]], { p: { radius: 0.6, height: 1 } });
  b.many('rock', [[6, 7], [-3, 3], [5, -3], [12, 9]], { p: { radius: 0.8, flatten: 0.5 } });
  b.many('tree', [[-20, -14], [19, -8], [-18, 16], [21, 17], [-28, 2], [8, -26]], { foot: 0.5, p: { height: 7 } });
  b.many('bush', [[-11, -15], [12, -3], [-12, 11]], { p: { radius: 1 } });
  return b.w;
}
function townGate() {
  const b = place('Old town gate', { paint: (x, z) => (Math.abs(x) < 4 ? DIRT : GRASS), sky: { hour: 11 } });
  b.many('tower', [[-7, 0], [7, 0]], { p: { radius: 3.2, height: 13 } });
  b.add('arch', 0, 0, { p: { width: 7, height: 6.5, thickness: 1.6 } });
  b.add('wall', 0, 0, { y: 8, p: { length: 8, height: 2.6, thickness: 1.8 } });
  b.many('wall', [[-20, 0], [20, 0], [-36, 0], [36, 0]], { p: { length: 17, height: 7, thickness: 2 } });
  b.many('flag', [[-7, 0], [7, 0]], { y: 17, p: { poleHeight: 4 } });
  b.many('house', [[-11, -14], [-11, -26], [11, -14], [11, -26], [-24, -18], [24, -18]], { p: { width: 8, depth: 7, height: 4, roofHeight: 3 } });
  b.add('market_table', -8, 8); b.add('crate_stack', 8, 9); b.add('lamp_post', -4, 7); b.add('lamp_post', 4, 7);
  b.many('tree', [[-22, 18], [-34, 26], [20, 20], [32, 16]], { p: { height: 7 } });
  return b.w;
}
function hillFort() {
  const b = place('Hill fort', {
    land: (x, z) => 11 * (1 - ramp(21, 40, Math.max(Math.abs(x), Math.abs(z)))),
    paint: (x, z, h, steep) => (h > 10.9 || (Math.abs(x) < 3 && z > 0) ? DIRT : GRASS), sky: { hour: 15 } });
  b.many('tower', [[-16, -16], [16, -16], [-16, 16], [16, 16]], { p: { radius: 3, height: 10 } });
  b.many('wall', [[0, -16]], { p: { length: 30, height: 5, thickness: 1.5 } });
  b.many('wall', [[-16, 0], [16, 0]], { r: 90, p: { length: 30, height: 5, thickness: 1.5 } });
  b.many('wall', [[-9.5, 16], [9.5, 16]], { p: { length: 11, height: 5, thickness: 1.5 } });
  b.add('arch', 0, 16, { p: { width: 6, height: 5, thickness: 1.5 } });
  b.add('house', 0, -6, { p: { width: 12, depth: 9, height: 6, roofHeight: 4 } });
  b.add('flag', -16, -16, { lift: 14, p: { poleHeight: 5 } }); b.add('flag', 16, 16, { lift: 14, p: { poleHeight: 5 } });
  b.add('tent', -9, 6); b.add('crate_stack', 9, 6); b.add('fountain', 7, -1, { p: { radius: 1.2, height: 1 } });
  b.many('tree', [[-40, 10], [-36, -30], [38, -14], [34, 36], [-26, 42], [44, 8]], { foot: 0.5, p: { height: 7 } });
  b.many('rock', [[-30, 20], [30, -30], [28, 24]], { foot: 1.5, p: { radius: 2 } });
  return b.w;
}

const entry = (id, name, category, tags, about, world) => Object.freeze({ id, name, type: 'place', category, tags: Object.freeze(tags), about, world });
export const ENTRIES = Object.freeze([
  entry('beach_umbrellas', 'Umbrella beach', 'Beach', ['sea', 'sand', 'umbrella', 'summer'], 'A wide sandy beach with rows of umbrellas, palm trees and beach huts.', umbrellaBeach),
  entry('beach_cove', 'Beach cove', 'Beach', ['sea', 'sand', 'pier', 'boat'], 'A curved sandy cove between rocky headlands, with a pier, two boats and huts.', beachCove),
  entry('beach_surf', 'Surf beach lookout', 'Beach', ['sea', 'surf', 'lifeguard'], 'An open surf beach with a lifeguard lookout, surfboards and rows of white surf.', surfBeach),
  entry('beach_sunset_bar', 'Sunset beach bar', 'Beach', ['sunset', 'bar', 'sand', 'palm'], 'A beach bar with tables, lamps and palm trees under an evening sky.', sunsetBar),
  entry('seaside_promenade', 'Seaside promenade', 'Seaside', ['sea', 'walk', 'shops'], 'A sea wall walk with benches, lamps, palm trees and a row of shops.', promenade),
  entry('seaside_harbour_wall', 'Lighthouse harbour wall', 'Seaside', ['harbour', 'lighthouse', 'boat'], 'A stone harbour wall reaching out to a lighthouse, with boats moored inside.', harbourWall),
  entry('seaside_tide_pools', 'Rocky tide pools', 'Seaside', ['rocks', 'water', 'shore'], 'A rocky shore dotted with small pools and boulders at low tide.', tidePools),
  entry('seaside_fishing_jetty', 'Fishing jetty', 'Seaside', ['pier', 'fishing', 'boat', 'morning'], 'A wooden jetty over calm morning water, with fishing boats and a small shore shop.', fishingJetty),
  entry('cliff_coast_path', 'Cliff coast path', 'Cliff', ['sea', 'path', 'height'], 'A path along the top of a sheer sea cliff, with a fence, a cottage and a lighthouse.', cliffPath),
  entry('cliff_lookout', 'Clifftop lookout', 'Cliff', ['view', 'gazebo', 'height'], 'A fenced lookout with a gazebo on top of a rocky bluff among pine trees.', clifftopLookout),
  entry('cliff_quarry', 'Quarry cliff', 'Cliff', ['quarry', 'stone', 'work'], 'Stepped quarry faces over a dusty working floor with a crane and loaders.', quarryCliff),
  entry('cliff_canyon', 'Red rock canyon', 'Cliff', ['canyon', 'desert', 'rock'], 'A winding canyon floor between tall red walls, with a small camp.', redCanyon),
  entry('cave_mouth', 'Hillside cave mouth', 'Caves', ['cave', 'hill', 'rock'], 'A dark cave opening framed by boulders at the foot of a wooded hill.', caveMouth),
  entry('cave_chamber', 'Rock cave chamber', 'Caves', ['cave', 'inside', 'underground'], 'Inside a round cave of boulders with rock spikes, lamps and a rock roof.', caveChamber),
  entry('cave_pool', 'Cave pool chamber', 'Caves', ['cave', 'water', 'underground'], 'A dim cave with a still underground pool ringed by rocks and spikes.', cavePool),
  entry('cave_mine', 'Mine entrance rails', 'Caves', ['mine', 'rails', 'tunnel'], 'A timber-framed mine entrance in a hillside, with rails running into the dark.', mineEntrance),
  entry('mountain_pass', 'Mountain pass road', 'Mountain', ['road', 'snow', 'valley'], 'A road through a narrow pass between steep snow-topped slopes.', mountainPass),
  entry('mountain_alpine_hut', 'Alpine hut', 'Mountain', ['hut', 'peaks', 'meadow'], 'A wooden hut in a high meadow with pine trees and snowy peaks behind.', alpineHut),
  entry('mountain_snow_camp', 'Snowy peak camp', 'Mountain', ['snow', 'camp', 'tent'], 'Three tents on a snow field below a tall peak while light snow falls.', snowCamp),
  entry('forest_pine_clearing', 'Pine forest clearing', 'Forest', ['pine', 'cabin', 'woods'], 'A quiet clearing in tall pines with a small cabin and a fire ring.', pineClearing),
  entry('forest_jungle_river', 'Jungle river crossing', 'Forest', ['jungle', 'river', 'bridge'], 'A stone footbridge over a river in thick green jungle with palm trees.', jungleRiver),
  entry('forest_bamboo', 'Bamboo grove path', 'Forest', ['bamboo', 'path', 'garden'], 'A straight earth path through tall bamboo, with a wooden gate and lamps.', bambooGrove),
  entry('desert_oasis', 'Desert oasis', 'Desert', ['water', 'palm', 'sand'], 'A pool ringed with palm trees and grass in the middle of sand dunes.', oasis),
  entry('desert_dune_camp', 'Dune camp', 'Desert', ['dunes', 'camp', 'sunset'], 'A circle of traveller tents and packed goods among high dunes at dusk.', duneCamp),
  entry('desert_road_stop', 'Desert road stop', 'Desert', ['road', 'fuel', 'cactus'], 'A lonely road stop with a shop, fuel pumps, a tall sign and cactus plants.', desertStop),
  entry('island_tropical', 'Small tropical island', 'Island', ['palm', 'sea', 'sand'], 'A tiny round island with palm trees, a hut and a boat offshore.', tropicalIsland),
  entry('island_dock', 'Island with dock', 'Island', ['dock', 'boat', 'sea'], 'A green island with a house and a wooden dock where two boats wait.', dockIsland),
  entry('farm_orchard', 'Fruit orchard', 'Farm', ['trees', 'rows', 'harvest'], 'Neat rows of fruit trees beside a farmhouse and a packing shed.', orchard),
  entry('farm_paddy', 'Paddy fields', 'Farm', ['rice', 'water', 'village'], 'Flooded rice plots with wooden houses, palm trees and green hills behind.', paddyFields),
  entry('farm_ranch', 'Ranch with paddock', 'Farm', ['ranch', 'fence', 'barn'], 'A ranch house and barn next to a fenced paddock with a small water pool.', ranch),
  entry('historical_stone_circle', 'Standing stone circle', 'Historical', ['stones', 'ancient', 'mist'], 'A ring of tall standing stones on a low grassy hill in morning mist.', stoneCircle),
  entry('historical_ruined_temple', 'Ruined temple', 'Historical', ['ruin', 'columns', 'ancient'], 'Broken rows of stone columns around a statue, overgrown at the edges.', ruinedTemple),
  entry('historical_town_gate', 'Old town gate', 'Historical', ['gate', 'wall', 'towers'], 'A stone gate with two towers in a long town wall, with houses behind.', townGate),
  entry('historical_hill_fort', 'Hill fort', 'Historical', ['fort', 'towers', 'hill'], 'A square stone fort with four towers on the flat top of a hill.', hillFort),
]);
