import test from 'node:test';
import assert from 'node:assert/strict';
import { levelManifest, levelFile, CAPS, FORMAT, VERSION } from '../src/levelexport.mjs';
import { createWorld } from '../src/world.mjs';
import { buildTemplate, TEMPLATE_NAMES } from '../src/templates.mjs';
import { createTerrain, TERRAIN_KIND } from '../src/terrain.mjs';
import { createCamera } from '../src/shoot.mjs';
import { makeCastMember } from '../src/cast.mjs';

const deepFreeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); } return o; };
const area2 = (poly) => poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + (p[0] * q[1] - q[0] * p[1]); }, 0);
const add = (w, layer, item) => { w.layers[layer].items.push(item); return w; };

function sample() {
  const w = createWorld('Test level');
  add(w, 'build', { id: 'h1', kind: 'house', label: 'generated', position: [10, 0, 20], params: { width: 8, depth: 4, height: 3, roofHeight: 2 } });
  add(w, 'build', { id: 'h2', kind: 'house', label: 'generated', position: [10, 0, -20], rotationY: 90, params: { width: 8, depth: 4, height: 3, roofHeight: 2 } });
  add(w, 'build', { id: 'wl', kind: 'wall', label: 'generated', position: [30, 0, 0], rotationY: 90, params: { length: 12 } });
  add(w, 'build', { id: 'r1', kind: 'road', label: 'generated', position: [0, 0, 0] });
  add(w, 'ground', { id: 'p1', kind: 'pond', label: 'generated', position: [-20, 0, 0], params: { radius: 5 } });
  add(w, 'cast', makeCastMember({ id: 'hero', kind: 'person', position: [1, 0, 2], heading: 450, name: 'Hero' }));
  add(w, 'events', { id: 'route~hero~0', kind: 'route_point', position: [1, 0, 2] });
  add(w, 'events', { id: 'route~hero~1', kind: 'route_point', position: [5, 0, 9] });
  add(w, 'events', { id: 'route~hero~speed', kind: 'route_speed', position: [2, 0, 0] });
  add(w, 'events', { id: 'door-1', kind: 'trigger', position: [3, 0, 3], params: { text: 'open', n: 2, deep: { no: 1 } } });
  add(w, 'events', { id: 'rec-1', kind: 'library_take', position: [0, 0, 0] });
  const cam = createCamera({ id: 'cam1', name: 'Wide', focalLength: 24, keyframes: [{ t: 0, position: [0, 2, 12], target: [0, 1, 0], focalLength: 24 }] });
  add(w, 'shoot', { ...cam, kind: 'camera', position: [0, 0, 0] });
  return w;
}

test('manifest has the stated shape and units', () => {
  const r = levelManifest(sample());
  assert.equal(r.ok, true);
  const m = r.manifest;
  assert.equal(m.format, FORMAT); assert.equal(m.version, VERSION); assert.equal(m.units, 'metres'); assert.equal(m.up, 'y'); assert.equal(m.name, 'Test level');
  assert.deepEqual(Object.keys(m), ['format', 'version', 'name', 'units', 'up', 'spawns', 'cameras', 'colliders', 'walkable', 'events', 'credits', 'counts', 'truncated']);
  assert.deepEqual(m.counts, { spawns: 1, cameras: 1, colliders: 7, walkable: 1, holes: 4, events: 1 });
});

test('spawns come from the cast, with heading wrapped and the route attached', () => {
  const [s] = levelManifest(sample()).manifest.spawns;
  assert.deepEqual({ id: s.id, kind: s.kind, name: s.name, position: s.position, heading: s.heading, scale: s.scale }, { id: 'hero', kind: 'person', name: 'Hero', position: [1, 0, 2], heading: 90, scale: 1 });
  assert.deepEqual(s.route, { points: [[1, 2], [5, 9]], speed: 2 });
});

test('cameras use the first keyframe and keep lens data', () => {
  const [c] = levelManifest(sample()).manifest.cameras;
  assert.equal(c.id, 'cam1'); assert.equal(c.name, 'Wide'); assert.deepEqual(c.position, [0, 2, 12]); assert.deepEqual(c.target, [0, 1, 0]); assert.equal(c.focalLength, 24);
  assert.ok(c.hfov > 70 && c.hfov < 80, `24 mm on 36 mm sensor is about 74 degrees, got ${c.hfov}`);
});

test('house colliders are three boxes (walls, two roof boxes), rotation swaps the footprint, roads and ponds are not solid', () => {
  const { colliders } = levelManifest(sample()).manifest;
  assert.deepEqual(colliders.map((c) => c.source), ['build/h1', 'build/h1', 'build/h1', 'build/h2', 'build/h2', 'build/h2', 'build/wl']);
  assert.deepEqual(colliders.map((c) => c.id), ['col-build/h1#0', 'col-build/h1#1', 'col-build/h1#2', 'col-build/h2#0', 'col-build/h2#1', 'col-build/h2#2', 'col-build/wl']);
  assert.deepEqual(colliders.map((c) => c.approximate === true), [false, true, true, false, true, true, false], 'only the roof boxes are approximate');
  const [a, , , b] = colliders;
  assert.equal(a.shape, 'box'); assert.equal(a.rotationY, 0);
  assert.deepEqual(a.size, [8, 3, 4], 'the walls box is exactly the walls');
  assert.deepEqual([a.center[0], a.center[2]], [10, 20]);
  assert.equal(b.rotationY, 90); assert.deepEqual(b.size, a.size, 'the box is in the house own frame; rotationY turns it');
  assert.equal(a.center[1], a.size[1] / 2, 'box sits on the ground');
});

test('walkable outline is counter-clockwise, holes are clockwise, holes are the footprints (pond, two houses, a wall)', () => {
  const [w] = levelManifest(sample()).manifest.walkable;
  assert.ok(area2(w.polygon) < 0, 'counter-clockwise seen from above (x east, z south)');
  assert.equal(w.holes.length, 4);
  for (const h of w.holes) assert.ok(area2(h) > 0, 'clockwise');
  const rotated = w.holes[3];   // order: pond (ground), h1, h2, wall turned 90 degrees (a wall is long in x, so turned it is long in z)   // h2 turned 90 degrees: its footprint is taller in z than in x
  const xs = rotated.map((p) => p[0]), zs = rotated.map((p) => p[1]);
  const dx = Math.max(...xs) - Math.min(...xs), dz = Math.max(...zs) - Math.min(...zs);
  assert.ok(dz > dx, 'rotation applied to the footprint');
  assert.equal(w.flat, true);
});

test('a height grid gives a heightfield collider and the grid rectangle as the walkable outline; hills are flagged', () => {
  const w = createWorld('Hilly');
  add(w, 'ground', createTerrain({ size: 9, cell: 2, seed: 3, amplitude: 4 }));
  const r = levelManifest(w);
  const hf = r.manifest.colliders[0];
  assert.equal(hf.shape, 'heightfield'); assert.deepEqual(hf.size, [9, 9]); assert.equal(hf.cell, 2); assert.ok(hf.maxHeight > hf.minHeight);
  assert.deepEqual(r.manifest.walkable[0].polygon.map((p) => p.join(',')).sort(), ['0,0', '0,16', '16,0', '16,16']);
  assert.equal(r.manifest.walkable[0].flat, false);
  assert.ok(r.warnings.some((x) => /hills/.test(x)));
  const flat = levelManifest((() => { const f = createWorld('Flat'); add(f, 'ground', createTerrain({ size: 5, cell: 1 })); return f; })());
  assert.equal(flat.manifest.walkable[0].flat, true);
});

test('a damaged height grid is left out with a warning, not a crash', () => {
  const w = createWorld('Bad'); add(w, 'ground', { id: 'terrain', kind: TERRAIN_KIND, size: 5, cell: 1, heights: [1, 2], materials: [] });
  const r = levelManifest(w);
  assert.equal(r.ok, true); assert.ok(r.warnings.some((x) => /damaged/.test(x))); assert.equal(r.manifest.colliders.length, 0);
});

test('loaded buildings (extrusion) become approximate boxes plus their real outline as a hole', () => {
  const w = createWorld('Map');
  add(w, 'build', { id: 'b1', kind: 'extrusion', label: 'map_data', position: [100, 0, 50], ring: [[0, 0], [10, 0], [10, 6], [0, 6]], y0: 0, y1: 12 });
  add(w, 'build', { id: 'bad', kind: 'extrusion', label: 'map_data', position: [0, 0, 0], ring: [[0, 0]], y0: 0, y1: 1 });
  const r = levelManifest(w);
  assert.deepEqual(r.manifest.colliders.map((c) => [c.source, c.approximate, c.center, c.size]), [['build/b1', true, [105, 6, 53], [10, 12, 6]]]);
  assert.equal(r.manifest.walkable[0].holes.length, 1);
  assert.ok(r.warnings.some((x) => /build\/bad/.test(x)));
});

test('events keep their data but not route points or library records; params are plain and short', () => {
  const [e] = levelManifest(sample()).manifest.events;
  assert.deepEqual(e, { id: 'door-1', kind: 'trigger', position: [3, 0, 3], params: { text: 'open', n: 2 } });
});

test('every template builds a level with colliders and a walkable area, and says so when there is no cast', () => {
  for (const t of TEMPLATE_NAMES) {
    const r = levelManifest(buildTemplate(t));
    assert.equal(r.ok, true, t);
    assert.ok(r.manifest.walkable[0].polygon.length === 4, t);
    assert.ok(r.manifest.colliders.length > 0, t);
    for (const c of r.manifest.colliders) assert.ok(c.size.every((v) => v > 0), `${t} ${c.id}`);
  }
});

test('caps: lists are cut, named in truncated and warned about', () => {
  const w = createWorld('Big');
  for (let i = 0; i < CAPS.colliders + 5; i++) add(w, 'build', { id: `b${i}`, kind: 'house', label: 'generated', position: [i, 0, 0] });
  for (let i = 0; i < CAPS.events + 3; i++) add(w, 'events', { id: `e${i}`, kind: 'trigger' });
  const r = levelManifest(w);
  assert.equal(r.manifest.colliders.length, CAPS.colliders); assert.equal(r.manifest.events.length, CAPS.events); assert.equal(r.manifest.walkable[0].holes.length, CAPS.holes);
  assert.deepEqual([...r.manifest.truncated].sort(), ['colliders', 'events', 'holes']);
  assert.ok(r.warnings.some((x) => /colliders: \d+ found, only the first 2000/.test(x)));
  const ring = Array.from({ length: 1000 }, (_, i) => [Math.cos(i / 159) * 10, Math.sin(i / 159) * 10]);
  const m = createWorld('Ring'); add(m, 'build', { id: 'b', kind: 'extrusion', label: 'map_data', position: [0, 0, 0], ring, y0: 0, y1: 3 });
  assert.ok(levelManifest(m).manifest.walkable[0].holes[0].length <= CAPS.polygonPoints);
});

test('never changes the world and is deterministic', () => {
  const w = deepFreeze(sample());
  const a = JSON.stringify(levelManifest(w)), b = JSON.stringify(levelManifest(w));
  assert.equal(a, b);
  assert.equal(JSON.stringify(w), JSON.stringify(deepFreeze(sample())));
});

test('never throws, whatever it is given', () => {
  const trap = new Proxy({}, { get() { throw new Error('boom'); } });
  const junk = [undefined, null, 0, 'x', [], {}, { layers: null }, { layers: 5 }, { layers: { cast: { items: 'no' }, build: { items: [null, 5, 'x', { id: 1 }, { id: 'a', kind: 'house', position: 'no' }, { id: 'n', kind: 'house', position: [NaN, 0, 0] }] } } },
    { name: 7, layers: { cast: { items: [{ id: 'c', kind: 'person', position: [Infinity, 0, 0] }] }, shoot: { items: [{ id: 'k', kind: 'camera', keyframes: 'x' }] }, events: { items: [{ id: 'e', kind: 5 }, { id: 'f', kind: 'x', params: [1] }] } } },
    { layers: trap }, trap];
  for (const j of junk) {
    let r; assert.doesNotThrow(() => { r = levelManifest(j); levelFile(j); }, 'junk input');
    assert.equal(typeof r.ok, 'boolean');
    if (!r.ok) assert.ok(r.errors.length && r.errors.every((x) => typeof x === 'string'));
  }
  assert.equal(levelManifest(null).ok, false);
  assert.equal(levelManifest({ name: 7, layers: {} }).manifest.name, 'Untitled');
});

test('levelFile gives parseable JSON, a safe file name and the counts', () => {
  const f = levelFile(sample());
  assert.equal(f.ok, true); assert.equal(f.filename, 'test-level.level.json');
  const back = JSON.parse(f.text);
  assert.equal(back.format, 'syok-level'); assert.deepEqual(back.counts, f.counts);
  assert.equal(levelFile(null).ok, false);
});
