import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import { makeSplatItem } from '../src/splatlayer.mjs';
import { worldToFragment, fragmentToWorld, noticeFor, hasCaptured, MAP_NOTICE, CAPTURED_NOTICE, NOTICE_KEY } from '../src/share.mjs';
import { createVersions, saveVersion, listVersions, capturedText, restoreVersion } from '../src/versions.mjs';

const withSplat = (extra = {}) => { const w = createWorld('Captured'); w.layers.ground.items.push({ ...makeSplatItem({ fileName: 'room.ply', format: 'ply', count: 5000, scale: 2.5 }), ...extra }); return w; };

test('a share link of a world with a captured place says, inside the link, that the splat file is not there; metadata and nothing else comes back', () => {
  const w = withSplat({ scaleSet: true, knownMetres: 5 });
  const back = fragmentToWorld(worldToFragment(w), { remix: false });
  assert.match(back[NOTICE_KEY], /NOT the splat file/); assert.equal(back[NOTICE_KEY], CAPTURED_NOTICE);
  const it = back.layers.ground.items[0];
  assert.deepEqual([it.kind, it.label, it.fileName, it.count, it.scale, it.scaleSet], ['splat', 'captured', 'room.ply', 5000, 2.5, true]);
  assert.equal(JSON.stringify(back).length < 3000, true, 'no points in the link');
  assert.equal(hasCaptured(back), true); assert.equal(hasCaptured(createWorld('x')), false);
});
test('the notice is the map reminder alone, the captured note alone, both, or none; an old notice does not linger', () => {
  const plain = createWorld('p'); assert.equal(noticeFor(plain), null);
  const map = createWorld('m'); map.layers.build.label = 'map_data'; map.layers.build.credit = '(c) OpenStreetMap contributors';
  assert.equal(noticeFor(map), MAP_NOTICE);
  const both = withSplat(); both.layers.build.label = 'map_data'; assert.equal(noticeFor(both), `${MAP_NOTICE}. ${CAPTURED_NOTICE}`);
  assert.equal(noticeFor(withSplat()), CAPTURED_NOTICE);
  const stale = createWorld('s'); stale[NOTICE_KEY] = CAPTURED_NOTICE;
  assert.equal(fragmentToWorld(worldToFragment(stale), { remix: false })[NOTICE_KEY], undefined);
});
test('Versions list the captured place metadata and say the file is not kept; restore returns the same metadata', () => {
  const w = withSplat({ scaleSet: false }), { store } = saveVersion(createVersions(), w, 'with room', new Date('2026-12-24T10:00:00Z'));
  const plain = saveVersion(store, createWorld('p'), 'empty', new Date('2026-12-24T11:00:00Z')).store;
  const rows = listVersions(plain);
  assert.equal(rows[0].captured, null); assert.deepEqual(rows[1].captured, { fileName: 'room.ply', scale: 2.5, scaleSet: false, levelled: false });
  assert.equal(capturedText(null), '');
  assert.match(capturedText(rows[1].captured), /Captured place "room\.ply": scale 2\.5 \(not checked\), not levelled\. The splat file is not kept in a version\./);
  assert.match(capturedText({ ...rows[1].captured, scaleSet: true, levelled: true }), /scale 2\.5, levelled/);
  assert.equal(restoreVersion(plain, 'v-1').layers.ground.items[0].fileName, 'room.ply');
});
