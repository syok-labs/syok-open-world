// The 78 ready movements (src/movements.mjs) and their data files: unchanged from Syok 3D Studio, read, packed and fitted to the figure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { CATALOG, GROUP_BYTES, GAITS, findMovement, encodeClip, decodeClip, clipToBase64, clipFromBase64, clipOf, retarget, setMovementData, forgetMovementData, movementReady, groupOf, STRIDE } from '../src/movements.mjs';
import { restOf, outlineOf } from '../src/skeleton.mjs';
import { lookFromId } from '../src/look.mjs';
import { dataDir, loadAll } from './movements-help.mjs';

// Copied unchanged from Syok 3D Studio (app/motions, MIT); the motion itself is Quaternius's Universal Animation Library 1 and 2, CC0 1.0.
const PINNED = {
  LICENSE: 'd77329b05c4c206e76c83285ecdd1e5f2b3df2350ec80657ebdb5a706a0fc0de',
  'dance.bin': '8c02b0ce6d4b33c8db1955aa63af3d01e274bcff701ec6954eb1c3e35714241a',
  'everyday.bin': '4a126d286f7accc03927edc52ad5bcea121b77df2ae9566f06dc4c7100eb7ce1',
  'fight.bin': '81cab98c2d90b21aa93ee8c17d6e0d1cfa6880c273f6aac58e9890f37daf0f0c',
  'index.json': '43d3254a6c05f6d8e80481bc805104645ef254aa4a133e8d4f50a231496e5d80',
  'jump.bin': '67e6bf65775e19534d07d7eda0e2daea7c76c9ebe1baedec4527f283160a2b51',
  'sit.bin': '8b790d37d5cc03b158f14d0c13df789a9d8d84a3592937a142f06a3ad0347c66',
  'walk.bin': '015911e40ddeb297ffe7c15ac20753a46417bae0bfec2415e717a412bb548d62',
  'work.bin': '886e649937a07ee2ece9209da2d4c81eee634b1e1660d1d9f058afd367f86579',
};

test('the data files are the pinned ones, credited, and nothing else is in the folder', () => {
  assert.deepEqual(readdirSync(dataDir).sort(), Object.keys(PINNED).sort());
  for (const [f, sum] of Object.entries(PINNED)) assert.equal(createHash('sha256').update(readFileSync(new URL(f, dataDir))).digest('hex'), sum, f);
  for (const [group, bytes] of Object.entries(GROUP_BYTES)) assert.equal(readFileSync(new URL(`${group}.bin`, dataDir)).length, bytes, group);
  assert.match(readFileSync(new URL('../NOTICE', import.meta.url), 'utf8'), /Universal Animation Library/);
});

test('the catalogue is the data index: 78 movements with names and groups', () => {
  const index = JSON.parse(readFileSync(new URL('index.json', dataDir)));
  assert.equal(CATALOG.length, 78);
  assert.deepEqual(CATALOG.map((m) => m.id).sort(), Object.keys(index.clips).sort());
  loadAll();
  for (const m of CATALOG) assert.equal(clipOf(m.id).frames, index.clips[m.id].frames, m.id);
  for (const m of CATALOG) assert.ok(m.name && m.groupLabel && m.seconds > 0 && groupOf(m.id) === m.group, m.id);
  for (const id of GAITS) assert.ok(CATALOG.find((m) => m.id === id)?.loop, id);
});

test('plain words find a movement', () => {
  for (const [said, id] of [['sit down', 'sit-down'], ['she sits down', 'sit-down'], ['Sit', 'sit'], ['walk', 'walk'], ['picks up', 'pick-up'], ['dance', 'dance'], ['stand up', 'stand-up'], ['talk', 'talk'], ['call out', 'lean-call']]) assert.equal(findMovement(said)?.id, id, said);
  for (const none of ['', null, 'fly to the moon', 'the red house', 'wave' /* no movement in the data is a plain wave */]) assert.equal(findMovement(none), null, String(none));
});

test('a movement is read only from a whole file, and says when it is not there', () => {
  forgetMovementData();
  assert.equal(movementReady('sit'), false); assert.equal(clipOf('sit'), null); assert.equal(movementReady('my:abcdefgh'), true);
  assert.throws(() => setMovementData('sit', new ArrayBuffer(10)));
  assert.equal(movementReady('sit'), false);
  loadAll();
  assert.equal(movementReady('sit'), true);
});

test('packing a movement and reading it back keeps it; base64 is exact', () => {
  loadAll();
  const clip = clipOf('walk'), packed = encodeClip(clip);
  assert.equal(packed.length, clip.frames * STRIDE);
  assert.deepEqual(Array.from(clipFromBase64(clipToBase64(packed))), Array.from(packed));
  const again = decodeClip(packed, clip.frames);
  assert.deepEqual(Array.from(encodeClip(again)), Array.from(packed));
});

test('every movement fits every build: finite numbers, unit turns, feet not under the ground', () => {
  loadAll();
  for (const build of ['slim', 'average', 'heavy']) {
    const look = { ...lookFromId('a'), build }, rig = restOf(look), outline = outlineOf(look);
    for (const m of CATALOG) {
      const out = retarget(clipOf(m.id), rig, { spot: true, outline });
      assert.ok(out.frames >= 2 && out.rot.every(Number.isFinite) && out.root.every(Number.isFinite), m.id);
      for (let i = 0; i < out.rot.length; i += 4) assert.ok(Math.abs(Math.hypot(out.rot[i], out.rot[i + 1], out.rot[i + 2], out.rot[i + 3]) - 1) < 1e-3, m.id);
      for (let f = 0; f < out.frames; f++) assert.ok(out.root[f * 3 + 1] > -0.05 && out.root[f * 3 + 1] < 2.5, `${m.id} hips height ${out.root[f * 3 + 1]}`);
    }
  }
});
