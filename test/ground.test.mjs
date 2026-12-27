// The Ground tool (src/ground.mjs, the brush in src/terrain.mjs): brushes, sentences with no model, height map files, and that the rest
// of the world follows the new ground (walking, falling, level and Godot export, share links, saved versions).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import * as core from '../site/vendor/recast/recast-core.mjs';
import wasm from '../site/vendor/recast/recast-navigation.wasm-compat.js';
import { createWorld, validateWorld, loadWorld, saveWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { createStroke } from '../src/editor/panels.mjs';
import { createTerrain, applyBrush, sampleHeight, validateTerrain, terrainMesh, MATERIALS, MATERIAL_COLOURS, MAX_HEIGHT } from '../src/terrain.mjs';
import { parseGround, groundOps, groundOf, heightPng, heightRaw, heightLevels, heightInfoText, heightFileName, GROUND_MAX_SIZE, GROUND_MAX_CELL, MAX_CHANGE } from '../src/ground.mjs';
import { parseIntents, compileIntents, wants } from '../src/director.mjs';
import { createNavmesh, walkWorld, walkArea, meshKey, groundSoup, findRoute } from '../src/navmesh.mjs';
import { shapedGround } from '../src/walkgrid.mjs';
import { buildCastPlan, poseAt, addCastOps, addWaypointOps } from '../src/editor/shoot-panel.mjs';
import { followed } from '../src/camrig.mjs';
import { bakeMotion } from '../src/physics.mjs';
import { createWalk } from '../src/play.mjs';
import { levelManifest } from '../src/levelexport.mjs';
import { godotLevel, COL } from '../src/godotexport.mjs';
import { buildScene, sceneToGlbParts } from '../src/editor/scene.mjs';
import { worldToFragment, fragmentToWorld, MAX_FRAGMENT_CHARS } from '../src/share.mjs';
import { createVersions, saveVersion, restoreVersion } from '../src/versions.mjs';
import { addDigOp, baseY, digItems } from '../src/dig.mjs';
import { pickTool } from '../src/toolpick.mjs';
import { buildTemplate, TEMPLATE_NAMES } from '../src/templates.mjs';
import { catalogue, worldFor } from '../src/templatecatalog.mjs';

let J;
before(async () => { await core.init(wasm); J = await (await import('../site/vendor/jolt/jolt-physics.wasm.js')).default(); });

const town = () => applyOperations(createWorld('Ground test'), [['house', 0, 0], ['tower', 24, 0], ['pier', 10, 24]].map(([kind, x, z]) => ({ op: 'add_item', layer: 'build', id: `${kind}-1`, kind, position: [x, 0, z] })));
// one sentence as the page does it: read, compile, apply as one batch
function say(world, sentence, context = {}) {
  const intents = parseIntents(sentence, world);
  assert.ok(intents, `not read: ${sentence}`);
  const r = compileIntents(world, intents, { centre: { x: 0, z: 0 }, ...context });
  return { ...r, world: r.ok ? applyOperations(world, r.ops, { internal: true }) : world };
}
const height = (w, x, z) => { const t = groundOf(w); return t.position[1] + sampleHeight(t, x - t.position[0], z - t.position[2]); };
const surface = (w, x, z) => { const t = groundOf(w), i = Math.round((x - t.position[0]) / t.cell), j = Math.round((z - t.position[2]) / t.cell); return MATERIALS[t.materials[j * t.size + i]]; };
const flat = () => createTerrain({ size: 33, cell: 1 });
const at = (t, i, j) => t.heights[j * t.size + i];

// ---- brushes ----
test('every brush does its job, and the same strokes give the same numbers', () => {
  const run = () => {
    let t = applyBrush(flat(), { tool: 'raise', x: 16, z: 16, radius: 8, strength: 3 });
    const raised = t;
    t = applyBrush(t, { tool: 'lower', x: 8, z: 8, radius: 4, strength: 1 });
    t = applyBrush(t, { tool: 'smooth', x: 16, z: 16, radius: 8, strength: 1 });
    const smooth = t;
    t = applyBrush(t, { tool: 'flatten', x: 16, z: 16, radius: 6, strength: 1, height: 1, core: 3 });
    t = applyBrush(t, { tool: 'paint', x: 16, z: 16, radius: 4, material: 'path' });
    return { raised, smooth, t };
  };
  const { raised, smooth, t } = run();
  assert.equal(at(raised, 16, 16), 3);
  assert.equal(at(smooth, 8, 8) < 0, true);
  assert.ok(at(smooth, 16, 16) < 3, 'smooth takes the top off');
  for (const [i, j] of [[16, 16], [18, 16], [16, 19]]) assert.equal(at(t, i, j), 1, 'inside the core the ground is exactly flat');
  assert.equal(MATERIALS[t.materials[16 * 33 + 16]], 'path');
  assert.equal(MATERIAL_COLOURS.length, MATERIALS.length);
  assert.ok(t.heights.every((h) => Math.abs(h * 1000 - Math.round(h * 1000)) < 1e-9), 'kept to the millimetre');
  assert.deepEqual(run().t, t);
  assert.equal(validateTerrain(t), null);
});

test('a brush core is checked, heights stay inside the limits, only shaping marks the ground as shaped', () => {
  assert.throws(() => applyBrush(flat(), { tool: 'raise', x: 1, z: 1, radius: 3, core: 3 }), /core/);
  assert.throws(() => applyBrush(flat(), { tool: 'raise', x: 1, z: 1, radius: 3, core: -1 }), /core/);
  let t = flat();
  for (let k = 0; k < 1000; k++) t = applyBrush(t, { tool: 'raise', x: 16, z: 16, radius: 5, strength: 10 });   // updated: more strokes, the highest allowed ground is 9000 m now (it was 100 m)
  assert.equal(at(t, 16, 16), MAX_HEIGHT);
  assert.equal(applyBrush(flat(), { tool: 'paint', x: 16, z: 16, radius: 5, material: 'sand' }).shaped, undefined);
  assert.equal(applyBrush(flat(), { tool: 'flatten', x: 16, z: 16, radius: 5 }).shaped, undefined, 'flattening flat ground changes nothing');
  assert.equal(t.shaped, true);
  assert.equal(validateTerrain({ ...t, shaped: 'yes' }), 'bad shaped');
});

test('a brush stroke on a world with no ground makes one and the whole stroke is one Undo', () => {
  const app = createEditorApp({ adapter: null });
  const world = app.nlStore().getWorld();
  assert.equal(app.terrain(), null);
  const made = groundOps(world, [[0, 0]]), [ox, , oz] = made.terrain.position;
  const s = createStroke(app, { tool: 'raise', radius: 6, strength: 1, make: () => app.nlStore().apply(made.ops) });
  assert.ok(s.start(-ox, -oz).ok); s.move(-ox + 4, -oz); s.move(-ox + 8, -oz); s.end();
  assert.ok(app.terrain().heights.some((h) => h > 0));
  assert.ok(app.undo()); assert.equal(app.terrain(), null); assert.deepEqual(app.nlStore().getWorld(), world);
});

test('a ground made by itself is centred, covers what stands there, and is capped', () => {
  const small = groundOps(createWorld('a')).terrain;
  assert.deepEqual([small.size, small.cell, small.position], [65, 2, [-64, 0, -64]]);
  const wide = groundOps(createWorld('a'), [[100, -20]]).terrain;
  assert.ok((wide.size - 1) * wide.cell / 2 >= 112);
  const huge = groundOps(createWorld('a'), [[5000, 0]]).terrain;
  assert.deepEqual([huge.size, huge.cell], [GROUND_MAX_SIZE, GROUND_MAX_CELL]);
});

// ---- sentences ----
const FORMS = [
  ['make a hill behind the house', 'hill'], ['Please make a big hill', 'hill'], ['add a small mound next to the tower', 'hill'], ['create a hill 6 metres high', 'hill'], ['build a gentle hill in the middle', 'hill'],
  ['dig a pond-shaped dip next to the house', 'dip'], ['dig a deep hole', 'dip'], ['make a shallow hollow by the tower 1 m deep', 'dip'],
  ['raise the ground under the tower by 2 metres', 'raise'], ['lift the land', 'raise'], ['raise the ground by three meters behind the house', 'raise'],
  ['lower the ground near the pier', 'lower'], ['sink the ground under the house by 1 m', 'lower'],
  ['flatten the ground under the house', 'flatten'], ['level the land', 'flatten'], ['make the ground flat around the tower', 'flatten'], ['flatten all the ground', 'flatten'],
  ['smooth the ground', 'smooth'], ['smooth out the ground near the tower', 'smooth'], ['make the ground smoother', 'smooth'],
  ['make the ground rocky near the cliff', 'paint'], ['make the ground snowy', 'paint'], ['paint the ground with sand', 'paint'], ['cover the ground in snow', 'paint'], ['paint the ground around the house grass', 'paint'], ['put dirt on the ground by the tower', 'paint'],
  ['paint a sand path from the house to the pier', 'path'], ['make a path from the tower to the house', 'path'],
  ['reset the ground', 'reset'], ['download the height map', 'export'], ['save the ground height map as png', 'export'],
];
test('every sentence form is read with no model, and the words box sends it to the director', () => {
  const w = town();
  for (const [s, act] of FORMS) {
    assert.equal(parseGround(s)?.act, act, s);
    assert.equal(parseIntents(s, w)?.[0].do, 'ground', s);
    assert.ok(wants(s, w), s);
  }
});

test('other sentences are not taken', () => {
  for (const s of ['make hills', 'lower the hill behind the house', 'paint the wall blue', 'make it snowy', 'add a house by the road', 'make a hill and add a house', 'paint the ground', 'shape the ground', 'open the ground tool', 'make the road wider', 'add a fire near the tent', 'let the ball roll down the hill', 'make a path', 'flatten the box', 'make the ground 2 metres rocky']) assert.equal(parseGround(s), null, s);
});

test('"open" sentences open the tool; a sentence that asks for the job never does', () => {
  for (const s of ['open the ground tool', 'shape the ground', 'paint the ground', 'ground tool']) assert.equal(pickTool(s)?.tool.id, 'terrain', s);
  for (const s of ['make a hill', 'make a hill behind the house', 'dig a deep hole']) assert.equal(pickTool(s), null, s);
});

test('each sentence changes the ground where it says, in one batch, and says so', () => {
  let r = say(town(), 'make a hill behind the house');
  assert.equal(r.message, 'Made a hill 3 m high behind the house with the Ground tool.');
  const top = Math.max(...groundOf(r.world).heights);
  assert.ok(top > 2.5);
  assert.equal(height(r.world, 0, 0), 0, 'the hill stops short of the house');
  assert.ok(height(r.world, 0, -13) > 1.5);

  r = say(town(), 'raise the ground under the tower by 2 metres');
  assert.equal(height(r.world, 24, 0), 2);
  assert.equal(r.world.layers.build.items.find((i) => i.id === 'tower-1').position[1], 2);
  assert.match(r.message, /The tower went up with it\.$/);
  assert.equal(height(r.world, 0, 0), 0);

  const hilly = say(town(), 'make a hill under the house').world;
  r = say(hilly, 'flatten the ground under the house');
  for (const [x, z] of [[0, 0], [3, 3], [-3, -3]]) assert.equal(height(r.world, x, z), 0, 'the house neither sinks nor floats');

  r = say(town(), 'dig a pond-shaped dip next to the house');
  assert.ok(Math.min(...groundOf(r.world).heights) <= -1.9);
  assert.equal(height(r.world, 0, 0), 0);

  r = say(town(), 'paint a sand path from the house to the pier');
  assert.equal(surface(r.world, 5, 12), 'sand'); assert.equal(surface(r.world, 10, 24), 'sand'); assert.equal(surface(r.world, -20, -20), 'grass');
  assert.ok(groundOf(r.world).heights.every((h) => h === 0));

  r = say(town(), 'make the ground rocky near the cliff');
  assert.equal(surface(r.world, 0, 0), 'rock');
  assert.match(r.message, /middle of your view.*I could not find “cliff”/);

  r = say(r.world, 'make all the ground snowy');
  assert.equal(r.ok, true, r.message);
  assert.ok(groundOf(r.world).materials.every((m) => MATERIALS[m] === 'snow'));
  r = say(say(r.world, 'make a hill').world, 'reset the ground');
  assert.ok(groundOf(r.world).heights.every((h) => h === 0) && groundOf(r.world).materials.every((m) => m === 0));

  r = say(town(), 'make a hill', { centre: { x: -30, z: -30 } });
  assert.ok(height(r.world, -30, -30) > 2.9);
  assert.match(r.message, /middle of your view/);
});

test('a length is capped, nothing to change is said plainly, and a thing on changed ground is counted', () => {
  let r = say(town(), 'raise the ground by 500 metres');
  assert.match(r.message, new RegExp(`by ${MAX_CHANGE} m`));
  assert.match(say(town(), 'flatten the ground').message, /already flat/);
  r = say(town(), 'raise the ground', { centre: { x: 0, z: 0 } });
  assert.match(r.message, /1 thing stands on the changed ground and did not move/);
  assert.equal(r.world.layers.build.items[0].position[1], 0);
  const small = applyOperations(createWorld('s'), [{ op: 'terrain_create', size: 9, cell: 2 }]);
  assert.match(say(small, 'make a hill', { centre: { x: 500, z: 500 } }).message, /off the ground, which is 16 m across/);
});

test('a sentence is one Undo step, and the same words give the same world', () => {
  const store = createStore(town()), before = store.getWorld();
  const r = compileIntents(before, parseIntents('make a hill behind the house', before), { centre: { x: 0, z: 0 } });
  store.apply(r.ops);
  assert.ok(groundOf(store.getWorld()));
  assert.ok(store.undo()); assert.deepEqual(store.getWorld(), before); assert.equal(store.canUndo(), false);
  assert.deepEqual(say(town(), 'dig a deep hole').world, say(town(), 'dig a deep hole').world);
});

// ---- older worlds ----
test('older worlds load unchanged; unshaped ground does not move anybody', () => {
  const worlds = [...TEMPLATE_NAMES.map((n) => [n, buildTemplate(n)]), ...catalogue().entries.filter((e) => e.type === 'place').map((e) => [e.id, worldFor(e)])];
  assert.ok(worlds.length > 50);
  // updated: why: the castle now stands on a hill of real ground, and a hill marker's mound or a terrace is stood on too
  const rises = (w) => [...w.layers.ground.items, ...w.layers.build.items].some((i) => ['hill_marker', 'raised_ground', 'floor_slab'].includes(i.kind));
  for (const [id, w] of worlds) { assert.deepEqual(loadWorld(saveWorld(w)), w, id); if (id !== 'castle_ground' && !rises(w)) assert.equal(shapedGround(w), null, id); }
  const old = applyOperations(createWorld('old'), [{ op: 'terrain_create', size: 33, cell: 2, seed: 4, amplitude: 6 }]);
  assert.equal(shapedGround(old), null);
  assert.deepEqual(loadWorld(saveWorld(old)), old);
});

// ---- height map ----
function decode(png) {
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const b = Buffer.from(png), chunks = [];
  const crc = (d) => { let c = ~0; for (const x of d) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  for (let p = 8; p < b.length;) {
    const n = b.readUInt32BE(p), body = b.subarray(p + 4, p + 8 + n);
    assert.equal(b.readUInt32BE(p + 8 + n), crc(body), 'chunk check number');
    chunks.push([body.toString('latin1', 0, 4), body.subarray(4)]); p += 12 + n;
  }
  assert.deepEqual(chunks.map((c) => c[0]), ['IHDR', 'IDAT', 'IEND']);
  const head = chunks[0][1], w = head.readUInt32BE(0), h = head.readUInt32BE(4);
  assert.deepEqual([...head.subarray(8)], [16, 0, 0, 0, 0], '16-bit greyscale');
  const raw = inflateSync(chunks[1][1]);
  assert.equal(raw.length, h * (1 + w * 2));
  const levels = [];
  for (let j = 0; j < h; j++) { assert.equal(raw[j * (1 + w * 2)], 0); for (let i = 0; i < w; i++) levels.push(raw.readUInt16BE(j * (1 + w * 2) + 1 + i * 2)); }
  return { w, h, levels };
}
test('the height map is a valid 16-bit PNG whose numbers give the heights back', () => {
  for (const size of [2, 65, GROUND_MAX_SIZE, 257]) {   // 257 is more than one stored block
    let t = createTerrain({ size, cell: 2, seed: 7, amplitude: 9 });
    const png = heightPng(t), d = decode(png), min = Math.min(...t.heights), max = Math.max(...t.heights);
    assert.deepEqual([d.w, d.h], [size, size]);
    d.levels.forEach((v, k) => assert.ok(Math.abs(min + (v / 65535) * (max - min) - t.heights[k]) <= (max - min) / 65535 + 1e-9));
    const r16 = heightRaw(t);
    assert.equal(r16.length, size * size * 2);
    assert.deepEqual([...new Uint16Array(r16.buffer)], d.levels, 'the .r16 file holds the same numbers');
    assert.deepEqual(heightPng(t), png);
  }
  assert.ok(heightLevels(flat()).every((v) => v === 0), 'flat ground is all black');
  const t = { ...applyBrush(flat(), { tool: 'raise', x: 16, z: 16, radius: 8, strength: 2.5 }), position: [0, 0, 0] };
  assert.equal(heightInfoText(t), 'Height map: 33 x 33 points over 32 m by 32 m. Black is 0.00 m, white is 2.50 m.');
  assert.equal(heightFileName(createWorld('My World!'), t, 'png'), 'my-world-height-33x33-32m-from0.00-to2.50.png');
});

// ---- the rest of the world follows ----
const walkerWorld = () => {
  let w = say(createWorld('walk'), 'make a hill').world;
  const { id, ops } = addCastOps(w, 'person', { at: [-20, 0] });
  w = applyOperations(w, ops);
  for (const p of [[-20, 0], [20, 0]]) w = applyOperations(w, addWaypointOps(w, id, p));
  return { w, id };
};
test('walking routes follow a raised hill: the walking map is rebuilt and the walker goes up and over', () => {
  const before = applyOperations(createWorld('walk'), groundOps(createWorld('walk')).ops), after = say(before, 'make a hill').world;
  const a = walkWorld(before), b = walkWorld(after), area = walkArea(b, [[-20, 0], [20, 0]]);
  assert.notEqual(meshKey(a, walkArea(a, [[-20, 0], [20, 0]])), meshKey(b, area));
  assert.equal(b.heightAt(0, 0), 3);
  assert.ok(groundSoup(b, area).positions.some((v, k) => k % 3 === 1 && v === 3));
  const mesh = createNavmesh(core, b, area);
  assert.ok(mesh.ok, mesh.error);
  const on = mesh.query.findClosestPoint({ x: 0, y: 3, z: 0 }, { halfExtents: { x: 1, y: 4, z: 1 } });
  assert.ok(Math.abs(on.point.y - 3) < 0.4, `the walking map stands at ${on.point.y} on the hill top`);
  assert.ok(findRoute(mesh, b, [-20, 0], [20, 0]).ok);
  mesh.destroy();

  const { w, id } = walkerWorld(), entry = buildCastPlan(w).find((e) => e.id === id), end = entry.route.points.length && 40 / entry.route.speed;
  const ys = [0, 0.25, 0.5, 0.75, 1].map((k) => poseAt(entry, k * end).position);
  for (const [x, y, z] of ys) assert.ok(Math.abs(y - height(w, x, z)) < 0.02, `at ${x}: ${y}`);
  assert.ok(ys[2][1] > 2.9 && ys[0][1] === 0);
  assert.equal(followed(w, id).position(end / 2)[1], poseAt(entry, end / 2).position[1], 'a following camera agrees');
});

test('falling things land on a shaped ground', () => {
  for (const [sentence, y] of [['raise the ground by 4 metres', 4], ['dig a hole 4 metres deep', -4]]) {
    let w = say(createWorld('drop'), sentence).world;
    w = applyOperations(w, [{ op: 'add_item', layer: 'build', id: 'crate-1', kind: 'crate', position: [0, 9, 0] }]);
    w.layers.build.items[0].loose = true;
    const r = bakeMotion(J, w, 5);
    assert.ok(r.ok, r.message);
    const frames = r.motion.tracks[0].frames, end = frames.slice(-7);
    assert.ok(end[1] - y > -0.1 && end[1] - y < 1.6, `${sentence}: rests at ${end[1]}, ground ${y}`);
  }
});

test('walking in Play follows a shaped ground up a hill and down into a dip', () => {
  for (const [sentence, y] of [['make a hill', 3], ['dig a deep hole', -3.4]]) {
    const w = say(createWorld('play'), sentence).world, walk = createWalk(J, w, { x: -20, z: 0, yaw: 0 });
    let far = 0;
    for (let k = 0; k < 160; k++) {
      const [x, fy] = walk.advance({ forward: 0, strafe: 1, yaw: 0 }, 0.1);
      if (Math.abs(x) < 8) assert.ok(Math.abs(fy - height(w, x, 0)) < 0.35, `${sentence}: feet ${fy} at x ${x}, ground ${height(w, x, 0)}`);
      if (Math.abs(x) < 0.3) far = fy;
    }
    assert.ok(walk.feet()[0] > 15, `${sentence}: walked across`);
    assert.ok(Math.abs(far - y) < 0.35, `${sentence}: middle at ${far}`);
    walk.dispose();
  }
});

test('level export and Godot export carry the new heights and the painted ground', () => {
  const w = say(say(town(), 'make a hill 6 metres high behind the house').world, 'make the ground rocky').world;
  const lm = levelManifest(w);
  assert.ok(lm.ok);
  const field = lm.manifest.colliders.find((c) => c.shape === 'heightfield');
  assert.equal(field.maxHeight, Math.round(Math.max(...groundOf(w).heights) * 1e4) / 1e4);
  assert.ok(field.maxHeight > 5);
  assert.ok(lm.manifest.walkable[0].slope);
  const parts = sceneToGlbParts(buildScene(w, null)), g = godotLevel({ parts, manifest: lm.manifest });
  assert.ok(g.ok);
  const ground = g.parts.filter((p) => p.id.includes('ground/terrain'));
  assert.ok(ground.length && ground.every((p) => p.id.endsWith(COL)));
  assert.ok(ground.some((p) => p.positions.some((v, k) => k % 3 === 1 && v > 5)));
  assert.ok(ground.some((p) => p.id.includes('rock')));
});

test('share links and saved versions keep the shaped ground', () => {
  const w = say(say(town(), 'make a hill behind the house').world, 'paint a sand path from the house to the pier').world;
  const back = fragmentToWorld(worldToFragment(w), { remix: false });
  assert.deepEqual(groundOf(back), groundOf(w));
  const saved = saveVersion(createVersions(), w, 'hill');
  const store = saved.store ?? saved;
  assert.deepEqual(groundOf(restoreVersion(store, store.versions[0].id)), groundOf(w));
  // the biggest ground the tool makes by itself, shaped all over, still fits a link and a saved version
  let big = applyOperations(createWorld('big'), groundOps(createWorld('big'), [[200, 200]]).ops);
  for (let k = 0; k < 8; k++) big = applyOperations(big, [{ op: 'terrain_brush', tool: 'raise', x: 40 * k, z: 30 * k, radius: 90, strength: 7 }]);
  assert.equal(groundOf(big).size, GROUND_MAX_SIZE);
  assert.ok(worldToFragment(big).length <= MAX_FRAGMENT_CHARS);
  saveVersion(createVersions(), big, 'big');
  assert.deepEqual(validateWorld(big), []);
  console.log(`# sizes: flat ground 65x65 ${JSON.stringify(groundOf(applyOperations(createWorld('s'), groundOps(createWorld('s')).ops))).length} characters, biggest shaped ${JSON.stringify(groundOf(big)).length} characters, its link ${worldToFragment(big).length}; small town link ${worldToFragment(town()).length} -> ${worldToFragment(w).length}`);
});

test('a scanned ground is left alone, and a path needs two places that are there', () => {
  const made = groundOps(town()), scanned = applyOperations(town(), made.ops);
  scanned.layers.ground.items[0].label = 'captured';
  assert.match(say(scanned, 'make a hill').message, /made from a scan/);
  assert.match(say(town(), 'paint a path from the house to the castle').message, /could not find “castle”.*no path was painted/);
  assert.match(say(town(), 'paint a path from the house to the house').message, /two different places/);
});

// ---- the Ground tool and Dig: neither takes the other's sentences ----
const rocky = () => {
  let w = applyOperations(town(), groundOps(town()).ops);
  return applyOperations(w, [addDigOp(w, -24, -20, { shape: 'cave' })], { internal: true });
};
test('ground sentences go to the Ground tool and rock sentences go to Dig, with or without a rock block there', () => {
  const ground = ['dig a pond-shaped dip next to the barn', 'dig a hole', 'dig a deep pit behind the house', 'make a hill', 'make a hill behind the cave', 'raise the ground', 'flatten the ground under the rock block',
    'smooth the ground near the cave', 'paint a sand path from the house to the cave', 'paint the ground around the rock block with snow', 'make the ground rocky', 'make the ground rocky near the cliff', 'reset the ground'];
  const rock = ['dig a cave', 'dig a tunnel through the rock', 'dig a cave in the hill', 'dig a tunnel through the hill behind the house', 'carve an overhang', 'make a rock arch', 'carve into the cliff', 'dig into the rock'];
  const withRock = ['make the cave bigger', 'fill the tunnel', 'fill in the cave', 'remove the cave', 'remove the rock block'];
  for (const w of [town(), rocky()]) {
    for (const s of ground) assert.equal(parseIntents(s, w)?.[0].do, 'ground', s);
    for (const s of rock) { assert.equal(parseIntents(s, w)?.[0].do, 'dig', s); assert.equal(parseGround(s), null, s); }
  }
  for (const s of withRock) { assert.equal(parseIntents(s, rocky())?.[0].do, 'dig', s); assert.equal(parseGround(s), null, s); }
});

test('a rock block follows "raise or lower the ground under it"; otherwise it stays, and the line says so', () => {
  const start = rocky(), block = (w) => digItems(w)[0], sits = (w) => baseY(w, -24, -20, block(w).size);
  assert.equal(block(start).position[1], 0);
  for (const [s, y] of [['raise the ground under the rock block by 2 metres', 2], ['lower the ground under the cave by 2 metres', -2]]) {
    const r = say(start, s);
    assert.equal(block(r.world).position[1], y, r.message);
    assert.equal(sits(r.world), y, 'it sits on the lowest ground under it');
    assert.match(r.message, /The .+ went (up|down) with it\./);
    assert.doesNotMatch(r.message, /did not settle|stayed at its own height/);
  }
  const hill = say(start, 'make a hill under the rock block');
  assert.equal(block(hill.world).position[1], 0);
  assert.match(hill.message, /The rock block stayed at its own height: it does not settle onto new ground\./);
  assert.doesNotMatch(say(start, 'make a hill under the house').message, /rock block/);
  assert.doesNotMatch(say(start, 'make the ground snowy').message, /rock block/);
});
