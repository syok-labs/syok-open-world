import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CAMERAS, MAX_KEPT_FILES, PITCH_LIMIT, addCamera, removeCamera, viewName, viewFileName, flipCameras, fileKey, readKept, writeKept, gateLines, gateSummary, moveAxes, directionOf, anglesOf, look } from '../src/viewmaker.mjs';
import { buildSplatJob } from '../src/splatjob.mjs';
import * as THREE from '../site/vendor/three/three.module.js';
import { PREFILL_KEY, BAD_PREFILL, NOT_A_WORLD, parsePrefill, readWorldText, textHash, notDrawn, frameBox, viewOf, closedSides } from '../src/viewmaker.mjs';
import { templateText, buildTemplate } from '../src/templates.mjs';
import { saveWorld, createWorld } from '../src/world.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { buildCastPlan } from '../src/editor/shoot-panel.mjs';
import { createWorldDraw } from '../src/worlddraw.mjs';

const cam = (list, p = [0, 1, 5]) => addCamera(list, { position: p, target: [0, 0, 0] });

test('cameras: numbered from 1, the lowest free number is reused, at most eight', () => {
  let list = [];
  for (let i = 0; i < MAX_CAMERAS; i++) { const r = cam(list); assert.equal(r.ok, true); list = r.list; }
  assert.deepEqual(list.map((c) => c.number), [1, 2, 3, 4, 5, 6, 7, 8]);
  const full = cam(list);
  assert.equal(full.ok, false); assert.match(full.message, /already 8 cameras/); assert.equal(full.list, list);
  list = removeCamera(list, 3);
  const again = cam(list);
  assert.equal(again.camera.number, 3); assert.deepEqual(again.list.map((c) => c.number), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(viewName(again.camera), 'View 3');
});
test('cameras: a bad position, or one looking at itself, is refused', () => {
  assert.equal(addCamera([], { position: [0, 0], target: [0, 0, 0] }).ok, false);
  assert.equal(addCamera([], { position: [0, NaN, 0], target: [0, 0, 1] }).ok, false);
  assert.equal(addCamera([], { position: [1, 1, 1], target: [1, 1, 1] }).ok, false);
  assert.equal(addCamera([]).ok, false);
});
test('view file names are plain and safe, and keep letters of any language', () => {
  assert.equal(viewFileName('My Kitchen (2).ply', { number: 3 }), 'my-kitchen-2-view-3.png');
  assert.equal(viewFileName('../../.spz', { number: 1 }), 'splat-view-1.png');
  assert.equal(viewFileName('厨房.splat', { number: 1 }), '厨房-view-1.png');
});
test('turning upright takes the cameras along, and twice is where they started', () => {
  const list = [{ number: 1, position: [1, 2, 3], target: [0, 0, 0] }];
  assert.deepEqual(flipCameras(list)[0].position, [1, -2, -3]);
  assert.deepEqual(flipCameras(flipCameras(list)), list);
});
test('kept cameras: per file, bad text and bad entries are dropped, the store is capped', () => {
  const key = fileKey('a.ply', 100), cameras = cam([]).list;
  const text = writeKept(null, key, { cameras, flipped: true });
  assert.deepEqual(readKept(text, key), { cameras, flipped: true });
  assert.deepEqual(readKept(text, fileKey('a.ply', 101)), { cameras: [], flipped: false });
  assert.deepEqual(readKept('nonsense', key), { cameras: [], flipped: false });
  assert.deepEqual(readKept(JSON.stringify([{ key, cameras: [{ number: 99, position: [0, 0, 0], target: [1, 1, 1] }, null, cameras[0], cameras[0]] }]), key).cameras, cameras);
  let t = text;
  for (let i = 0; i < MAX_KEPT_FILES + 5; i++) t = writeKept(t, `f${i}`, { cameras, flipped: false });
  assert.equal(JSON.parse(t).length, MAX_KEPT_FILES);
  assert.equal(JSON.parse(writeKept(t, `f${MAX_KEPT_FILES + 4}`, { cameras: [], flipped: false })).length, MAX_KEPT_FILES - 1);
});
test('photo check lines and summary: refused and passed', () => {
  const small = { name: 'a.png', bytes: 500, width: 64, height: 64, blur: 500 };
  const bad = buildSplatJob({ photos: [small, small, small] });
  const lines = gateLines(bad);
  assert.ok(lines.length >= 2 && lines.every((l) => l.level === 'stop'));
  assert.match(gateSummary(bad, 3), /^Checked 3 photos on this device\. Nothing was sent\. Not ready: \d+ problems to fix\.$/);
  const big = { name: 'b.jpg', bytes: 500000, width: 1920, height: 1080, blur: 500 };
  const good = buildSplatJob({ photos: Array.from({ length: 40 }, () => big) });
  assert.equal(gateSummary(good, 40), 'Checked 40 photos on this device. Nothing was sent. The checks passed.');
  assert.ok(gateLines(good).every((l) => l.level === 'note'));
  assert.deepEqual(gateLines(null), []); assert.equal(gateSummary(null, 0), '');
});
test('fly controls: key axes, direction and angles agree, pitch is limited', () => {
  assert.deepEqual(moveAxes(new Set(['w', 'd', 'e'])), [1, 1, 1]);
  assert.deepEqual(moveAxes(new Set(['w', 's', 'a', 'q'])), [-1, -1, 0]);
  assert.deepEqual(directionOf(0, 0).map((v) => Math.round(v) + 0), [0, 0, -1]);
  for (const [yaw, pitch] of [[0.3, -0.4], [2.5, 1.1], [-1.7, 0]]) {
    const a = anglesOf(directionOf(yaw, pitch));
    assert.ok(Math.abs(a.yaw - yaw) < 1e-9 && Math.abs(a.pitch - pitch) < 1e-9);
  }
  assert.equal(look({ yaw: 0, pitch: 0 }, 0, 100000).pitch, PITCH_LIMIT);
  assert.equal(look({ yaw: 0, pitch: 0 }, 0, -100000).pitch, -PITCH_LIMIT);
});

// ---------- opening a world ----------
const village = templateText('village');
const wrap = (o) => JSON.stringify({ v: 1, name: 'Village', world: village, ...o });

test('prefill: a good one gives its name and world', () => {
  assert.equal(PREFILL_KEY, 'view-maker:prefill');
  const r = parsePrefill(wrap());
  assert.equal(r.ok, true);
  assert.equal(r.name, 'Village');
  assert.equal(saveWorld(r.world), village);
  assert.equal(r.text, village);
});
test('prefill: anything else is refused with one plain sentence, never a throw', () => {
  const broken = village.replace('"version": 1', '"version": 2');
  for (const bad of [null, undefined, 5, '', 'not json', '[]', 'null', wrap({ v: 2 }), wrap({ v: '1' }), wrap({ name: '' }), wrap({ name: '   ' }), wrap({ name: 7 }), wrap({ name: 'x'.repeat(121) }),
    wrap({ world: JSON.parse(village) }), wrap({ world: '{}' }), wrap({ world: broken }), wrap({ world: 'nonsense' }), wrap({ extra: true }), JSON.stringify({ v: 1, world: village })]) {
    assert.deepEqual(parsePrefill(bad), { ok: false, message: BAD_PREFILL }, String(bad).slice(0, 60));
  }
  assert.match(BAD_PREFILL, /nothing was opened\.$/);
});
test('world text: the saved format only', () => {
  assert.equal(readWorldText(village).ok, true);
  for (const bad of [null, '', '{}', 'x', village.replace('syok-open-world', 'other')]) assert.deepEqual(readWorldText(bad), { ok: false, message: NOT_A_WORLD });
  assert.notEqual(textHash(village), textHash(village + ' '));
});
test('what is not drawn is said plainly', () => {
  const w = buildTemplate('village');
  assert.equal(notDrawn(w), '');
  w.sky = { hour: 12, weather: 'snow', amount: 1 };
  w.layers.ground.items.push({ id: 's', kind: 'splat', position: [0, 0, 0] });
  w.layers.build.items.push({ id: 'm', kind: 'model', position: [0, 0, 0], model: { hash: 'a'.repeat(64), name: 'm.glb', size: 1 } });
  assert.equal(notDrawn(w), 'Not drawn here: 1 imported model, the captured splat.');   // updated: View Maker now draws falling rain and snow
});
test('frameBox: every corner is inside the picture, seen from above and to the side', () => {
  for (const box of [{ min: [-30, 0, -20], max: [30, 8, 20] }, { min: [-0.3, 0, -0.3], max: [0.3, 1.8, 0.3] }, { min: [100, 0, 100], max: [101, 60, 101] }]) {
    for (const aspect of [1.6, 0.6]) {
      const { position, target, distance } = frameBox(box, { fov: 40, aspect });
      assert.ok(position[1] > target[1]);
      const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const unit = (a) => a.map((v) => v / Math.hypot(...a));
      const f = unit(sub(target, position)), right = unit(cross(f, [0, 1, 0])), up = cross(right, f), tanV = Math.tan((20 * Math.PI) / 180);
      let widest = 0;
      for (let n = 0; n < 8; n++) {
        const rel = sub([0, 1, 2].map((i) => ((n >> i) & 1 ? box.max[i] : box.min[i])), position), depth = dot(rel, f);
        assert.ok(depth > 0);
        const x = Math.abs(dot(rel, right)) / depth / (tanV * aspect), y = Math.abs(dot(rel, up)) / depth / tanV;
        assert.ok(x <= 1 && y <= 1, `corner ${n} at ${x},${y}`);
        widest = Math.max(widest, x, y);
      }
      assert.ok(distance <= 0.5 || widest > 0.8, `fills the picture (${widest})`);
    }
  }
});
test('frameBox with points: the picture is centred on them and filled', () => {
  const points = [[0, 0, 0], [20, 0, 0], [0, 0, 20], [1, 12, 1]], box = { min: [0, 0, 0], max: [20, 12, 20] };
  const { position, target } = frameBox(box, { fov: 36, aspect: 1.6, azimuth: 30, elevation: 30, margin: 1, points });
  const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => a.map((v) => v / Math.hypot(...a));
  const f = unit(sub(target, position)), right = unit(cross(f, [0, 1, 0])), up = cross(right, f), tanV = Math.tan((18 * Math.PI) / 180);
  const seen = points.map((p) => { const rel = sub(p, position), d = dot(rel, f); return [dot(rel, right) / d / (tanV * 1.6), dot(rel, up) / d / tanV]; });
  for (const axis of [0, 1]) { const v = seen.map((s) => s[axis]); assert.ok(Math.abs(Math.max(...v) + Math.min(...v)) < 0.05, `centred on axis ${axis}: ${v}`); }
  const widest = Math.max(...seen.flat().map(Math.abs));
  assert.ok(widest <= 1.0001 && widest > 0.95, `${widest}`);
});
test('viewOf: flat ground runs out of the picture; a walled room is looked down into through its open side', () => {
  const flat = { min: [-100, 0, -100], max: [100, 0.04, 100] }, hut = { min: [-2, 0, -2], max: [2, 3, 2] };
  assert.deepEqual(viewOf([flat, hut]).box, hut);
  assert.ok(viewOf([flat]).distance > 100);
  assert.deepEqual(viewOf([]).box, { min: [-10, 0, -10], max: [10, 4, 10] });
  const wall = (x0, z0, x1, z1) => ({ min: [x0, 0, z0], max: [x1, 3, z1] });
  const room = [wall(-4, -3.1, 4, -2.9), wall(-4.1, -3, -3.9, 3), wall(3.9, -3, 4.1, 3)];   // open to the south (+z)
  const sides = closedSides(room, { min: [-4.1, 0, -3.1], max: [4.1, 3, 3] });
  assert.deepEqual(sides.map((s) => s.closed > 0.5), [false, true, true, true]);
  const v = viewOf(room);
  assert.ok(v.position[2] > v.target[2], 'stands on the open side');
  assert.ok((v.position[1] - v.target[1]) / v.distance > Math.sin((45 * Math.PI) / 180), 'looks down in');
});
test('world drawing: items, height grid, sun and cast become three.js objects', () => {
  const draw = createWorldDraw(THREE), group = new THREE.Group(), w = buildTemplate('village');
  w.layers.cast.items.push({ id: 'p', kind: 'person', position: [1, 0, 2], heading: 90, scale: 1 }, { id: 'v', kind: 'vehicle', position: [4, 0, 2], heading: 0, scale: 1 }, { id: 'c', kind: 'crowd', position: [8, 0, 2], heading: 0, scale: 1, count: 3 });
  const desc = buildScene(w);
  draw.itemsInto(group, desc.meshes);
  assert.equal(group.children.length, desc.meshes.filter((m) => m.layer !== 'cast').length, 'the cast is not drawn as plain boxes');
  const made = buildCastPlan(w).map((e) => { const o = draw.castObject(e, { own: (m) => m }); draw.poseCast(e, o.object, o.rig, 0); return o.object; });
  assert.equal(made.length, 3);
  assert.deepEqual(made[0].position.toArray().map((v) => Math.round(v) + 0), [1, 0, 2]);
  // updated: a crowd is no longer one capsule each; it is three whole figures, drawn as instanced pieces
  assert.equal(made[2].userData.people, 3);
  assert.ok(made[2].children.every((m) => m.isInstancedMesh) && made[2].children.reduce((n, m) => n + m.count, 0) >= 3 * 15);
  const scene = new THREE.Scene(), { hemi, sun } = draw.makeLights();
  draw.applySky(desc.sky, { scene, sun, hemi, centre: new THREE.Vector3() });
  assert.equal(`#${scene.background.getHexString()}`, desc.sky.backgroundHex);
  const t = createWorld('t');
  t.layers.ground.items.push({ id: 'g', kind: 'heightgrid', label: 'hand_made', position: [0, 0, 0], size: 3, cell: 2, heights: Array(9).fill(0), materials: Array(9).fill(0) });
  const terrain = buildScene(t).meshes.find((m) => m.type === 'terrain');
  assert.ok(draw.terrainObject(terrain).geometry.getAttribute('position').count >= 9);
});
