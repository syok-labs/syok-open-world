import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditorApp } from '../src/editor/app.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { buildScene, sceneToGlbParts } from '../src/editor/scene.mjs';
import { createTerrain, terrainMesh, heightRange, applyBrush, MATERIAL_COLOURS, MATERIALS } from '../src/terrain.mjs';
import { checkSky, skyBackground, skyView, DEFAULT_SKY, WEATHER } from '../src/sky.mjs';
import { createStroke, dabFor, strokeSpacing, hourLabel, terrainSummary } from '../src/editor/panels.mjs';
import { memoryAdapter } from '../src/storage.mjs';
import { sceneToGlb } from '../src/glb.mjs';

const newApp = () => createEditorApp({ adapter: memoryAdapter() });

test('terrainMesh is deterministic and has the right counts', () => {
  const t = createTerrain({ size: 5, cell: 2, seed: 3, amplitude: 4 });
  const a = terrainMesh(t), b = terrainMesh(structuredClone(t));
  assert.deepEqual(a, b);
  assert.equal(a.positions.length, 25 * 3);
  assert.equal(a.normals.length, 25 * 3);
  assert.equal(a.indices.length, 16 * 6);
  assert.deepEqual(a.positions.slice(0, 3), [0, t.heights[0], 0]);
  assert.deepEqual(a.positions.slice(-3), [8, t.heights[24], 8]);
  for (const i of a.indices) assert.ok(Number.isInteger(i) && i >= 0 && i < 25);
});
test('flat terrain: normals point up, every triangle faces up (counter-clockwise from above)', () => {
  const m = terrainMesh(createTerrain({ size: 4, cell: 1 }));
  for (let k = 0; k < m.normals.length; k += 3) assert.deepEqual(m.normals.slice(k, k + 3), [0, 1, 0]);
  for (let k = 0; k < m.indices.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((n) => m.positions.slice(m.indices[k + n] * 3, m.indices[k + n] * 3 + 3));
    const u = b.map((v, i) => v - a[i]), v = c.map((x, i) => x - a[i]);
    assert.ok(u[2] * v[0] - u[0] * v[2] > 0, 'normal y > 0');
  }
});
test('normals tilt away from a raised bump and stay unit length', () => {
  let t = createTerrain({ size: 9, cell: 1 });
  t = applyBrush(t, { tool: 'raise', x: 4, z: 4, radius: 3, strength: 2 });
  const m = terrainMesh(t);
  const n = (i, j) => m.normals.slice((j * 9 + i) * 3, (j * 9 + i) * 3 + 3);
  assert.ok(n(5, 4)[0] > 0 && n(3, 4)[0] < 0 && n(4, 5)[2] > 0 && n(4, 3)[2] < 0);
  for (let k = 0; k < m.normals.length; k += 3) assert.ok(Math.abs(Math.hypot(...m.normals.slice(k, k + 3)) - 1) < 1e-5);
});
test('groups split the triangles by material, together covering every triangle once', () => {
  let t = createTerrain({ size: 6, cell: 1 });
  t = applyBrush(t, { tool: 'paint', material: 'rock', x: 1, z: 1, radius: 2, strength: 1 });
  const m = terrainMesh(t);
  assert.deepEqual(m.groups.map((g) => g.material), [0, MATERIALS.indexOf('rock')]);
  assert.equal(m.groups.reduce((n, g) => n + g.indices.length, 0), m.indices.length);
  assert.throws(() => terrainMesh({ kind: 'heightgrid', size: 2 }), /terrain/);
});
test('heightRange', () => {
  const t = applyBrush(createTerrain({ size: 9 }), { tool: 'lower', x: 4, z: 4, radius: 3, strength: 2 });
  assert.deepEqual(heightRange(t), { min: -2, max: 0 });
});

test('scene shows terrain as one displaced mesh and the GLB parts follow the same data', () => {
  const app = newApp();
  assert.equal(app.terrain(), null);
  assert.ok(app.createTerrain({ size: 17, cell: 2 }).ok);
  const sc = app.getScene();
  const tm = sc.meshes.filter((m) => m.type === 'terrain');
  assert.equal(tm.length, 1);
  assert.deepEqual(tm[0].size, [32, 0, 32]);
  assert.equal(tm[0].terrain.heights.length, 289);
  assert.deepEqual(JSON.parse(JSON.stringify(sc)), sc, 'scene stays JSON-safe');
  assert.deepEqual(app.getScene(), sc, 'deterministic');
  const parts = sceneToGlbParts(sc).filter((p) => p.kind === 'trimesh');
  assert.equal(parts.length, 1);
  assert.equal(parts[0].color, MATERIAL_COLOURS[0]);
});

test('a stroke is one undo step, however many dabs it has', () => {
  const app = newApp(); app.createTerrain({ size: 33, cell: 2 });
  const before = app.terrain().heights.slice();
  const s = createStroke(app, { tool: 'raise', radius: 6, strength: 1 });
  assert.ok(s.start(30, 30).ok);
  for (let x = 30; x <= 40; x += 2) assert.ok(s.move(x, 30).ok);
  assert.ok(s.end() > 3);
  assert.ok(app.terrainInfo().max > 0.4);
  assert.ok(app.undo());
  assert.deepEqual(app.terrain().heights, before, 'one undo removes the whole stroke');
  assert.ok(app.undo(), 'next undo removes the terrain itself');
  assert.equal(app.terrain(), null);
  assert.ok(app.redo() && app.redo());
  assert.ok(app.terrainInfo().max > 0.4, 'redo brings the stroke back in one step');
  assert.equal(app.canRedo(), false);
});
test('two strokes are two undo steps; moves closer than the spacing add no dab', () => {
  const app = newApp(); app.createTerrain();
  const run = () => { const s = createStroke(app, { tool: 'lower', radius: 8, strength: 0.5 }); s.start(30, 30); s.move(30.1, 30); s.move(30.2, 30); return s.end(); };
  assert.equal(run(), 1);
  const after1 = app.terrain().heights.slice(); run();
  assert.ok(app.terrainInfo().min < Math.min(...after1));
  app.undo(); assert.deepEqual(app.terrain().heights, after1);
});
test('flatten uses the height under the first dab for the whole stroke; paint sets material', () => {
  const app = newApp(); app.createTerrain({ size: 33, cell: 2 });
  let s = createStroke(app, { tool: 'raise', radius: 8, strength: 1 }); s.start(32, 32); s.end();
  const top = app.terrainInfo().max;
  s = createStroke(app, { tool: 'flatten', radius: 8, strength: 1 }); s.start(32, 32); s.move(36, 32); s.end();
  assert.ok(app.terrainInfo().max <= top + 1e-9);
  s = createStroke(app, { tool: 'paint', radius: 5, strength: 1, material: 'sand' }); s.start(10, 10); s.end();
  assert.ok(app.terrain().materials.includes(MATERIALS.indexOf('sand')));
});
test('a stroke without terrain is refused and leaves no history', () => {
  const app = newApp();
  const s = createStroke(app, { tool: 'raise', radius: 5, strength: 1 });
  assert.equal(s.start(1, 1).ok, false);
  assert.equal(app.canUndo(), false);
  assert.equal(s.end(), 0);
});
test('dabFor clamps radius and strength and maps raise/lower to metres', () => {
  assert.deepEqual(dabFor({ tool: 'raise', radius: 99, strength: 5 }, 1, 2), { tool: 'raise', x: 1, z: 2, radius: 20, strength: 0.5 });
  assert.equal(dabFor({ tool: 'smooth', radius: 0, strength: 0 }, 0, 0).radius, 1);
  assert.equal(dabFor({ tool: 'paint', radius: 3, strength: 1, material: 'snow' }, 0, 0).material, 'snow');
  assert.throws(() => dabFor({ tool: 'dig', radius: 3, strength: 1 }, 0, 0), /unknown tool/);
  assert.ok(strokeSpacing(8) === 2);
});
test('store groups: only the first apply in a group makes an undo step; undo ends a group', () => {
  const st = createStore(createWorld('w'));
  st.beginGroup();
  st.apply([{ op: 'set_sky', hour: 3 }]); st.apply([{ op: 'set_sky', hour: 4 }]); st.apply([{ op: 'set_sky', hour: 5 }]);
  st.endGroup();
  assert.deepEqual(st.historySize(), { undo: 1, redo: 0 });
  st.apply([{ op: 'set_sky', hour: 6 }]);
  assert.deepEqual(st.historySize(), { undo: 2, redo: 0 });
  st.beginGroup(); st.undo(); st.apply([{ op: 'set_sky', hour: 7 }]); st.endGroup();
  assert.equal(st.historySize().undo, 2);
  st.beginGroup(); st.endGroup(); // empty group makes no step
  assert.equal(st.historySize().undo, 2);
});

test('world.sky is validated', () => {
  const w = createWorld('s');
  assert.deepEqual(validateWorld(w), []);
  w.sky = { hour: 6, weather: 'rain', amount: 0.5 }; assert.deepEqual(validateWorld(w), []);
  for (const bad of [{ hour: 25, weather: 'clear', amount: 1 }, { hour: -1, weather: 'clear', amount: 1 }, { hour: NaN, weather: 'clear', amount: 1 },
    { hour: 1, weather: 'hail', amount: 1 }, { hour: 1, weather: 'clear', amount: 2 }, { hour: 1, weather: 'clear' }, { hour: 1, weather: 'clear', amount: 1, extra: 1 }, null, 5, []]) {
    const x = { ...createWorld('s'), sky: bad };
    assert.equal(validateWorld(x).length, 1, JSON.stringify(bad));
  }
  assert.equal(checkSky(DEFAULT_SKY), null);
});
test('set_sky through the app keeps world.sky valid and clamps', () => {
  const app = newApp();
  assert.deepEqual(app.sky(), DEFAULT_SKY);
  assert.ok(app.setSky({ hour: 99, weather: 'snow' }).ok);
  assert.deepEqual(app.sky(), { hour: 24, weather: 'snow', amount: 1 });
  assert.equal(app.setSky({ weather: 'hail' }).ok, false);
  assert.equal(app.getScene().sky.weather, 'snow');
});
test('sky background: dark at night, blue at noon, greyer and never brighter in bad weather', () => {
  const lum = (c) => c[0] + c[1] + c[2];
  const noon = skyBackground(12), night = skyBackground(0), dusk = skyBackground(18);
  assert.notEqual(noon.hex, night.hex);
  assert.ok(lum(noon.rgb) > 4 * lum(night.rgb));
  assert.ok(noon.rgb[2] > noon.rgb[0], 'blue by day');
  assert.ok(dusk.rgb[0] > dusk.rgb[2], 'warm at sunset');
  for (const w of WEATHER) for (const h of [0, 6, 12, 18]) {
    const c = skyBackground(h, w).rgb; assert.ok(c.every((v) => v >= 0 && v <= 1)); assert.match(skyBackground(h, w).hex, /^#[0-9a-f]{6}$/);
  }
  const spread = (c) => Math.max(...c) - Math.min(...c);
  assert.ok(spread(skyBackground(12, 'fog').rgb) < spread(noon.rgb));
  assert.ok(lum(skyBackground(0, 'fog').rgb) < 0.4, 'night fog stays dark');
  assert.deepEqual(skyBackground(12, 'rain', 1), skyBackground(12, 'rain', 1));
  assert.deepEqual(skyBackground(12, 'rain', 0), noon);
});
test('skyView carries light, fog and background; scene uses the default sky when the world has none', () => {
  const v = skyView({ hour: 12, weather: 'fog', amount: 1 });
  assert.equal(v.fogDensity, 0.03); assert.equal(v.sunIntensity, 0.35 * skyView().sunIntensity / 1);
  assert.match(v.backgroundHex, /^#[0-9a-f]{6}$/);
  assert.deepEqual(buildScene(createWorld('x')).sky, skyView(DEFAULT_SKY));
  assert.equal(buildScene({ ...createWorld('x'), sky: { hour: 0, weather: 'clear', amount: 1 } }).sky.sunIntensity, 0);
});
test('hour label and terrain summary text', () => {
  assert.equal(hourLabel(6.5), '6:30'); assert.equal(hourLabel(0), '0:00'); assert.equal(hourLabel(24), '0:00'); assert.equal(hourLabel(13.25), '13:15');
  assert.match(terrainSummary(null), /No terrain/);
  assert.match(terrainSummary({ size: 33, extent: 64, min: -1, max: 2.345 }), /Highest 2\.35 m, lowest -1\.00 m/);
});

test('GLB of a world with raised, painted terrain passes the official validator with no errors or warnings', async () => {
  const validator = await import('gltf-validator');
  const app = newApp(); app.createTerrain({ size: 33, cell: 2 });
  for (const [tool, material, x, z] of [['raise', undefined, 20, 20], ['paint', 'rock', 40, 20], ['paint', 'snow', 20, 44], ['lower', undefined, 50, 50]]) {
    const s = createStroke(app, { tool, radius: 8, strength: 1, material }); s.start(x, z); s.move(x + 4, z); s.end();
  }
  const r = app.exportGlb();
  assert.ok(r.ok, r.message);
  const v = await validator.validateBytes(r.bytes);
  assert.equal(v.issues.numErrors, 0, JSON.stringify(v.issues.messages));
  assert.equal(v.issues.numWarnings, 0, JSON.stringify(v.issues.messages));
  assert.ok(v.info.totalTriangleCount >= 32 * 32 * 2);
  assert.ok(r.bytes.length > 10000);
});
test('GLB of a flat terrain by itself and of a 129-point terrain validates', async () => {
  const validator = await import('gltf-validator');
  for (const size of [2, 129]) {
    const w = { ...createWorld('t') }; w.layers.ground.items.push(createTerrain({ size, cell: 1, seed: 1, amplitude: 5 }));
    const bytes = sceneToGlb({ name: 't', parts: sceneToGlbParts(buildScene(w)) });
    const v = await validator.validateBytes(bytes);
    assert.equal(v.issues.numErrors + v.issues.numWarnings, 0, JSON.stringify(v.issues.messages));
  }
});
test('glb trimesh refuses bad data', () => {
  const bad = (o) => assert.throws(() => sceneToGlb({ parts: [{ kind: 'trimesh', positions: [0, 0, 0, 1, 0, 0, 0, 0, 1], normals: [0, 1, 0, 0, 1, 0, 0, 1, 0], indices: [0, 1, 2], ...o }] }), /trimesh/);
  bad({ indices: [0, 1, 3] }); bad({ normals: [0, 1, 0] }); bad({ positions: [0, 0, NaN, 1, 0, 0, 0, 0, 1] }); bad({ indices: [0, 1] });
});
