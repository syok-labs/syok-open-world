import test from 'node:test';
import assert from 'node:assert/strict';
import validator from 'gltf-validator';
import { sceneToGlb } from '../src/glb.mjs';
import * as L from '../src/lighting.mjs';

const model = () => new Uint8Array(sceneToGlb([{ kind: 'box' }, { kind: 'plane', size: [4, 1, 4], position: [0, -0.5, 0] }]));
const frame = { center: [0, 0, 0], radius: 2 };

test('add, rename, change and remove lights', () => {
  let s = L.defaultState();
  const a = L.addLight(s, 'point', frame); s = a.state;
  const b = L.addLight(s, 'point', frame); s = b.state;
  assert.deepEqual(s.lights.map((l) => l.name), ['Point light', 'Point light 2']);
  assert.notEqual(a.id, b.id);
  s = L.updateLight(s, a.id, { name: ' Key ', intensity: -5, color: 'red', position: [1, NaN, 3], id: 'x' });
  assert.equal(s.lights[0].id, a.id);
  assert.equal(s.lights[0].name, 'Key');
  assert.equal(s.lights[0].intensity, 0);
  assert.equal(s.lights[0].color, '#ffd9a8');
  assert.equal(s.lights[0].position[0], 1);
  assert.ok(Number.isFinite(s.lights[0].position[1]));
  s = L.removeLight(s, a.id);
  assert.deepEqual(s.lights.map((l) => l.id), [b.id]);
  assert.equal(L.addLight(s, 'laser').ok, false);
  for (let i = 1; i < L.MAX_LIGHTS; i++) s = L.addLight(s, 'sun', frame).state;
  assert.equal(L.addLight(s, 'sun', frame).ok, false);
});

test('undo and redo steps, no step for no change, a new change drops redo', () => {
  const h = L.createHistory(L.defaultState());
  assert.equal(h.canUndo, false);
  assert.equal(h.push(L.defaultState()), false);
  h.push(L.updateSky(h.state, { hour: 8 }));
  h.push(L.updateSky(h.state, { hour: 17 }));
  assert.equal(h.undo().sky.hour, 8);
  assert.equal(h.redo().sky.hour, 17);
  h.undo(); h.push(L.updateSky(h.state, { hour: 20 }));
  assert.equal(h.canRedo, false);
  h.reset(L.defaultState());
  assert.equal(h.canUndo, false);
});

test('sky mapping: noon is bright, night has no sun, a chosen colour wins, sun can be off', () => {
  const s = L.defaultState().sky;
  const noon = L.skyLighting(s), night = L.skyLighting({ ...s, hour: 0 });
  assert.ok(noon.sunIntensity > 2 && noon.elevationDeg > 60);
  assert.equal(night.sunIntensity, 0);
  assert.notEqual(noon.background, night.background);
  assert.equal(L.skyLighting({ ...s, color: '#112233' }).background, '#112233');
  assert.equal(L.skyLighting({ ...s, sunOn: false }).sunIntensity, 0);
  assert.ok(L.skyLighting({ ...s, weather: 'fog' }).fogDensity > noon.fogDensity);
});

test('splat colour: neutral by default, exposure doubles, warmth shifts red against blue', () => {
  assert.deepEqual(L.splatTint(), [1, 1, 1]);
  assert.deepEqual(L.splatTint({ exposure: 1 }), [2, 2, 2]);
  const warm = L.splatTint({ temperature: 1 });
  assert.ok(warm[0] > 1 && warm[2] < 1);
  assert.ok(L.splatTint({ tint: 1 })[1] < 1);
});

test('preset round trip, bad presets refused', () => {
  let s = L.addLight(L.defaultState(), 'spot', frame).state;
  s = L.updateSky(s, { hour: 6.5, weather: 'rain', color: '#223344', exposure: 1.5 });
  const r = L.parsePreset(L.serializePreset(s));
  assert.equal(r.ok, true);
  assert.deepEqual(r.state, s);
  for (const bad of ['{', '{}', '[]', 'null', '{"kind":"syok-lighting-preset","version":2,"lights":[]}', '{"kind":"syok-lighting-preset","version":1,"lights":[{"type":"x"}]}']) assert.equal(L.parsePreset(bad).ok, false, bad);
});

const validate = async (bytes) => (await validator.validateBytes(bytes)).issues;

test('lights go into a GLB that validates, the rest of the file is unchanged, and come back out once', async () => {
  const glb = model();
  let s = L.defaultState();
  for (const t of L.LIGHT_TYPES) s = L.addLight(s, t, frame).state;
  const { lights, skipped } = L.exportLights(s);
  assert.deepEqual(skipped, ['Area light']);
  assert.equal(lights.length, 4);
  const out = L.addLightsToGlb(glb, lights);
  assert.equal(out.ok, true);
  const issues = await validate(out.bytes);
  assert.equal(issues.numErrors, 0, JSON.stringify(issues.messages));
  const { json, rest } = L.readGlb(out.bytes);
  assert.ok(json.extensionsUsed.includes('KHR_lights_punctual'));
  assert.deepEqual(json.extensions.KHR_lights_punctual.lights.map((l) => l.type), ['directional', 'directional', 'point', 'spot']);
  assert.deepEqual(Buffer.from(rest), Buffer.from(L.readGlb(glb).rest));
  // writing again replaces our lights instead of adding a second set
  const again = L.addLightsToGlb(out.bytes, lights);
  assert.equal(L.readGlb(again.bytes).json.extensions.KHR_lights_punctual.lights.length, 4);
  const back = L.takeLightsFromGlb(out.bytes);
  assert.deepEqual(back.lights.map((l) => l.type), ['sun', 'point', 'spot']);
  assert.deepEqual(back.lights.map((l) => l.position), s.lights.slice(0, 3).map((l) => l.position));
  assert.equal(L.readGlb(back.bytes).json.extensions, undefined);
  assert.equal((await validate(back.bytes)).numErrors, 0);
});

test('a light aims along the given direction', () => {
  for (const d of [[0, -1, 0], [1, 0, 0], [0, 0, 1], [0, 0, -1], [1, -2, 3]]) {
    const [x, y, z, w] = L.aimQuaternion(d);
    const f = [-(2 * (x * z + w * y)), -(2 * (y * z - w * x)), -(1 - 2 * (x * x + y * y))];
    const n = Math.hypot(...d);
    f.forEach((v, k) => assert.ok(Math.abs(v - d[k] / n) < 1e-6, `${d}`));
  }
});

test('files that are not usable GLB models are refused', () => {
  assert.equal(L.readGlb(new Uint8Array(4)).ok, false);
  assert.equal(L.readGlb(new TextEncoder().encode('x'.repeat(40))).ok, false);
  const withJson = (json) => {
    const t = new TextEncoder().encode(JSON.stringify(json).padEnd(200));
    const b = new Uint8Array(20 + t.length), v = new DataView(b.buffer);
    [0x46546c67, 2, b.length, t.length, 0x4e4f534a].forEach((n, i) => v.setUint32(i * 4, n, true)); b.set(t, 20); return b;
  };
  assert.match(L.readGlb(withJson({ images: [{ uri: 'https://example.org/a.png' }] })).message, /outside itself/);
  assert.match(L.readGlb(withJson({ extensionsRequired: ['KHR_draco_mesh_compression'] })).message, /compressed/);
});
