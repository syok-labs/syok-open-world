// Nothing in any template is sunk into a hill or left hanging in the air.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/templatecatalog.mjs';
import { buildKind } from '../src/kinds.mjs';
import { groundHeight } from '../src/walkgrid.mjs';
import { TERRAIN_KIND } from '../src/terrain.mjs';

const FLAT = ['road', 'pond', 'city_ground', 'sea_water', 'fountain', 'hill_marker', 'zebra_crossing', 'ceiling'];   // lie on the ground, or are the ground
const ROCKY = ['rock'];   // set into cliffs and cave walls on purpose
const NEAR = 0.15;          // a panel fixed to the back of a desk, a board on a wall

function box(it) {
  const parts = buildKind(it.kind, it.params);
  const turn = ((it.rotationY ?? 0) * Math.PI) / 180, c = Math.abs(Math.cos(turn)), s = Math.abs(Math.sin(turn));
  const w = Math.max(...parts.map((p) => Math.abs(p.offset[0]) + p.size[0] / 2)), d = Math.max(...parts.map((p) => Math.abs(p.offset[2]) + p.size[2] / 2));
  return { it, x: it.position[0], z: it.position[2], w: w * c + d * s, d: w * s + d * c,
    lo: it.position[1] + Math.min(...parts.map((p) => p.offset[1] - p.size[1] / 2)), hi: it.position[1] + Math.max(...parts.map((p) => p.offset[1] + p.size[1] / 2)) };
}

export function misplaced(world) {
  const terrain = world.layers.ground.items.find((i) => i.kind === TERRAIN_KIND);
  const boxes = ['ground', 'build'].flatMap((l) => world.layers[l].items).filter((i) => i.kind !== TERRAIN_KIND && i.position && !i.ring && !i.points).map(box);
  const mounds = boxes.filter((b) => b.it.kind === 'hill_marker');
  const out = [];
  for (const b of boxes) {
    if (FLAT.includes(b.it.kind)) continue;
    let ground = 0;
    if (terrain) { const [ox, oy, oz] = terrain.position ?? [0, 0, 0]; ground = oy + groundHeight(terrain, b.x - ox, b.z - oz); }
    for (const m of mounds) { const r = Math.hypot(b.x - m.x, b.z - m.z) / m.w, H = m.hi - m.lo; if (r < 1) ground = Math.max(ground, m.lo + H / 2 + (H / 2) * Math.sqrt(1 - r * r)); }
    const height = b.hi - b.lo;
    if (ground < -0.5) ground = Math.max(ground, Math.min(b.lo, 0));   // under water: boats, piers and sea walls stand anywhere from the bed to the surface
    if (!ROCKY.includes(b.it.kind) && ground - b.lo > Math.max(0.6, height * 0.35)) out.push(`${b.it.id} is buried: it starts at ${b.lo.toFixed(2)} and the ground is ${ground.toFixed(2)}`);
    else if (b.lo - ground > 0.6 && !boxes.some((o) => o !== b && Math.abs(b.x - o.x) <= o.w + b.w + NEAR && Math.abs(b.z - o.z) <= o.d + b.d + NEAR && o.hi >= b.lo - 0.6 && o.lo < b.lo)) {
      out.push(`${b.it.id} floats: it starts at ${b.lo.toFixed(2)} and the ground is ${ground.toFixed(2)}`);
    }
  }
  return out;
}

test('no template has a thing buried in a hill or floating over it', () => {
  const bad = [];
  let seen = 0;
  for (const e of C.catalogue().entries) {
    if (e.type === 'film') continue;
    seen++;
    for (const line of misplaced(C.worldFor(e))) bad.push(`${e.id}: ${line}`);
  }
  assert.ok(seen > 150, String(seen));
  assert.deepEqual(bad, []);
});

test('the castle stands on its hill: the house, walls and towers are on the flat top, the stairs climb to it', () => {
  const world = C.worldFor(C.catalogue().entries.find((e) => e.id === 'castle_ground'));
  const terrain = world.layers.ground.items.find((i) => i.kind === TERRAIN_KIND);
  assert.ok(terrain?.shaped);
  const [ox, , oz] = terrain.position, at = (x, z) => groundHeight(terrain, x - ox, z - oz);
  for (const it of world.layers.build.items.filter((i) => i.kind !== 'stairs')) { assert.equal(it.position[1], 6, it.id); assert.ok(Math.abs(at(it.position[0], it.position[2]) - 6) < 0.05, it.id); }
  const stairs = box(world.layers.build.items.find((i) => i.kind === 'stairs'));
  assert.equal(stairs.lo, 0); assert.ok(Math.abs(stairs.hi - 6) < 0.01);
  assert.equal(at(0, 32), 0); assert.ok(Math.abs(at(0, 20) - 6) < 0.01);
});
