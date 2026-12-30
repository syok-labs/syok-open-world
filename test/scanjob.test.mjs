// View Maker's three starts: the upload, the zip, which video frames are used, size fitting, every answer and what the browser remembers.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/scanjob.mjs';

const JOB = '0123456789abcdef';
const jpg = (n) => new Uint8Array([0xff, 0xd8, n, 0xff, 0xd9]);
const names = (zip) => [...Buffer.from(zip).toString('latin1').matchAll(/PK\x01\x02[\s\S]{42}(photo-\d{3}\.jpg)/g)].map((m) => m[1]);

test('photos: 2 to 120; under 20 and blurry or small ones only warn; unreadable ones stop', () => {
  const p = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ name: `p${i}.jpg`, width: 1600, height: 1200, blur: 500, ...extra }));
  const levels = (l) => S.photoNotes(l).map((n) => n.level);
  assert.deepEqual(levels(p(1)), ['stop']);
  assert.deepEqual(levels(p(121)), ['stop']);
  assert.deepEqual(levels(p(2)), ['note']);
  assert.match(S.photoNotes(p(19))[0].text, /Only 19 photos: holes are likely/);
  assert.deepEqual(S.photoNotes(p(20)), []); assert.deepEqual(S.photoNotes(p(120)), []);
  assert.match(S.photoNotes(p(20, { blur: 5 }))[0].text, /20 of 20 look blurry \(p0\.jpg/);
  assert.match(S.photoNotes(p(20, { width: 640, height: 480 }))[0].text, /smaller than 720/);
  assert.deepEqual(levels(p(20, { width: 0, height: 0 })), ['stop']);
});

test('the zip has plain numbered names, 2 to 120 pictures, and refuses to be too big', () => {
  const zip = S.zipPhotos([jpg(1), jpg(2), jpg(3)]);
  assert.deepEqual(names(zip), ['photo-001.jpg', 'photo-002.jpg', 'photo-003.jpg']);
  assert.throws(() => S.zipPhotos([jpg(1)]), /2 to 120/);
  assert.throws(() => S.zipPhotos(Array.from({ length: 121 }, () => jpg(1))), /2 to 120/);
  assert.throws(() => S.zipPhotos([jpg(1), jpg(2)], 100), /too big to send/);
  assert.equal(S.MAX_ZIP_BYTES, 90 * 1024 * 1024);
});

test('video frames: evenly spaced groups, at most 120, and the sharpest of each group', () => {
  assert.deepEqual(S.videoFrameGroups(0), []); assert.deepEqual(S.videoFrameGroups(Infinity), []); assert.deepEqual(S.videoFrameGroups(NaN), []);
  assert.equal(S.videoFrameGroups(0.1).length, 2);
  assert.equal(S.videoFrameGroups(10).length, 30);
  const long = S.videoFrameGroups(600);
  assert.equal(long.length, 120);
  assert.ok(long.every((g) => g.length === 3 && g.every((t) => t > 0 && t < 600)));
  assert.deepEqual(long.map((g) => Math.floor(g[0] / 5)), long.map((_, i) => i), 'one group in every fifth second');
  assert.equal(S.sharpestIndex([3, 9, 4]), 1); assert.equal(S.sharpestIndex([undefined, 2, 1]), 1); assert.equal(S.sharpestIndex([undefined, undefined]), 0);
});

test('size fitting: every photo gets an equal share of 90 MB and is stepped down until it fits', async () => {
  assert.ok(120 * (S.photoBudget(120) + 200) <= S.MAX_ZIP_BYTES);
  const asked = [];
  const made = await S.fitPicture(async (step) => { asked.push(step.side); return { size: step.side * 100 }; }, 110000);
  assert.deepEqual(asked, [1600, 1600, 1280, 1024]); assert.equal(made.size, 102400);
  await assert.rejects(S.fitPicture(async () => ({ size: 9e9 }), 1000), /too big even when made small/);
});

test('the upload: mode, quality and one file, with the form type and a length', async () => {
  const form = S.scanForm({ mode: 'photos', quality: 'full', photos: new Blob([jpg(1)]) }, 'syokboundary1');
  assert.equal(form.type, 'multipart/form-data; boundary=syokboundary1');
  const got = await new Response(form.body, { headers: { 'Content-Type': form.type } }).formData();
  assert.deepEqual([...got.keys()], ['mode', 'quality', 'photos']);
  assert.equal(got.get('mode'), 'photos'); assert.equal(got.get('quality'), 'full'); assert.equal(got.get('photos').name, 'photos.zip');
  const one = await new Response(S.scanForm({ mode: 'picture', picture: new Blob([jpg(2)]) }, 'syokboundary2').body, { headers: { 'Content-Type': 'multipart/form-data; boundary=syokboundary2' } }).formData();
  assert.deepEqual([...one.keys()], ['mode', 'quality', 'picture']); assert.equal(one.get('quality'), 'quick'); assert.equal(one.get('picture').type, 'image/jpeg');
  assert.throws(() => S.scanForm({ mode: 'other' }), /photos or one picture/);
  assert.throws(() => S.scanForm({ mode: 'picture' }), /Choose a picture/);
  assert.throws(() => S.scanForm({ mode: 'photos', quality: 'huge', photos: new Blob([jpg(1)]) }), /Quick or Full/);
  const sent = S.SCAN.send({ mode: 'picture', picture: new Blob([jpg(1)]) });
  assert.equal(sent.path, '/v1/effects/modal/scan'); assert.equal(sent.init.method, 'POST'); assert.match(sent.init.headers['Content-Type'], /^multipart\/form-data; boundary=/);
});

test('the estimate says what was measured, what was not, and who pays', () => {
  const t = S.scanEstimate({ mode: 'photos', quality: 'full', count: 24, bytes: 5 * 1048576 });
  for (const re of [/24 photos \(5\.0 MB\), Full quality/, /Full quality has not been timed yet/, /no total can be given/, /US\$0\.000553 a second/, /45 minutes/, /your own account/, /estimate, not a price/]) assert.match(t, re);
  assert.match(S.scanEstimate({ mode: 'photos', count: 39, bytes: 1048576 }), /One run on 29 Dec 2026 \(39 photos, Quick\) took 116 seconds, which is about US\$0\.10 with the minute the card stays on afterwards, plus the time to start it\. More photos can take longer\./);
  assert.match(S.scanEstimate({ mode: 'picture' }), /from one picture\. Two runs on 28 Dec 2026 took about 30 seconds each, which is about US\$0\.05 with the minute the card stays on afterwards, plus the time to start it\./);
});

test('every answer: connection, start, status, save', () => {
  assert.equal(S.SCAN.connected({ services: [{ provider: 'modalh3', connected: true }] }), true);
  for (const a of [null, {}, { services: [{ provider: 'modalh3', connected: false }] }, { services: [{ provider: 'fal', connected: true }] }]) assert.equal(S.SCAN.connected(a), false);
  assert.deepEqual(S.SCAN.started({ job: JOB, state: 'queued' }), { job: JOB });
  assert.throws(() => S.SCAN.started({ job: '../x' }), /may have started/);
  assert.equal(S.SCAN.poll(JOB).path, `/v1/effects/modal/scan/status/${JOB}`);
  assert.deepEqual(S.SCAN.save(JOB), { path: `/v1/effects/modal/scan/save/${JOB}`, init: { method: 'POST', body: '{}' } });
  assert.throws(() => S.SCAN.poll('a/b'), /bad job code/);
  const st = (swap, extra = {}) => S.SCAN.status({ kind: 'scan', swap, ...extra });
  assert.equal(st({ state: 'queued' }).state, 'queued');
  assert.deepEqual(st({ state: 'generating', step: 'training' }), { state: 'running', error: null, step: 'training' });
  assert.equal(st({ state: 'done' }, { scan: { photos_used: 24, photos_placed: 20, splats: 1200000 } }).summary, '20 of 24 photos placed, 1,200,000 splats');
  assert.equal(st({ state: 'done' }).summary, '');
  assert.equal(st({ state: 'done' }, { scan: { up: 'from the cameras' } }).upright, true);
  for (const up of ['from the first photo', 'assumed from the picture', undefined]) assert.equal(st({ state: 'done' }, { scan: { up } }).upright, false);
  assert.equal(st({ state: 'error', message: 'Only 3 of 24 photos could be placed.' }).error, 'Only 3 of 24 photos could be placed.');
  assert.throws(() => S.SCAN.status({ kind: 'mesh', swap: { state: 'done' } }), /does not know/);
  assert.throws(() => S.SCAN.status({ error: 'Unknown job.' }), /Unknown job/);
  assert.equal(S.SCAN.saved({ file: { url: 'https://x.workers.dev/a.spz' } }), 'https://x.workers.dev/a.spz');
  assert.throws(() => S.SCAN.saved({ file: { url: 'javascript:1' } }), /did not give a link/);
  assert.equal(S.scanFormat(new Uint8Array([0x1f, 0x8b, 8])), 'spz'); assert.equal(S.scanFormat(new TextEncoder().encode('ply\n')), 'ply'); assert.equal(S.scanFormat(new Uint8Array([1, 2, 3])), null);
});

test('refusals: what was surely not started, and what may have been', () => {
  const fail = (status, data, message = 'no') => S.SCAN.refusal(Object.assign(new Error(message), { status, data }));
  const down = fail(409, { weights: 'downloading', message: 'Downloading.' });
  assert.equal(down.unsure, false); assert.match(down.message, /^Downloading\. No run was started/);
  assert.match(fail(413).message, /too big for your router, so nothing was started/);
  assert.deepEqual(fail(400, {}, 'Bad zip.'), { message: 'Bad zip. Nothing was started.', unsure: false });
  assert.equal(fail(502).unsure, true); assert.match(fail(undefined).message, /look in your Modal dashboard/);
  assert.equal(fail(400, {}, 'It may have started.').unsure, true);
  const said = 'Your Modal app did not confirm the scan. It may still have started: check your Modal dashboard before you send it again.';
  assert.deepEqual(fail(502, { error: said }, said), { message: said, unsure: true });
});

test('what is remembered: one waiting run and the places kept, damaged entries dropped', () => {
  assert.equal(S.SCAN_JOB_KEY, 'view-maker:scan-job', 'the store adds its own prefix, so none is written here');
  const rec = { job: JOB, mode: 'photos', name: 'Place', startedAt: 5 };
  assert.deepEqual(S.readScanJob(JSON.stringify(rec)), rec);
  for (const bad of [null, '', 'x', JSON.stringify({ ...rec, job: 'zz' }), JSON.stringify({ ...rec, mode: 'mesh' })]) assert.equal(S.readScanJob(bad), null);
  const made = { job: JOB, name: 'Place', format: 'spz', mode: 'picture', note: '', upright: false };
  const list = S.addMade(S.readMade(JSON.stringify([made, { job: 'x' }, null])), made);
  assert.deepEqual(list, [made]); assert.deepEqual(S.readMade('{'), []);
});

test('one picture: stand where it was taken only when everything is on one side of the middle', () => {
  const front = []; for (let x = -1; x <= 1; x += 0.2) for (let y = -1; y <= 1; y += 0.2) front.push(x, y, -4);
  const v = S.pictureView(Float32Array.from(front));
  assert.deepEqual(v.position, [0, 0, 0]); assert.ok(Math.abs(v.target[2] + 4) < 1e-6);
  const around = [...front, ...front.map((n) => -n)];
  assert.equal(S.pictureView(Float32Array.from(around)), null);
  assert.equal(S.pictureView(new Float32Array(0)), null);
});

test('the lens of a place made from one picture: found from its points, kept with a stepped-in one, refused for other places', () => {
  const c = [];
  for (let y = -36; y <= 36; y++) for (let x = -54; x <= 54; x++) { const d = 3 + ((x * 7 + y * 13) % 5 + 5) % 5; c.push((x / 54) * 0.73 * d, (y / 36) * 0.47 * d, -d); }
  const lens = S.pictureLens(Float32Array.from(c));
  assert.ok(Math.abs(lens.fov - (2 * Math.atan((0.73 / (16 / 9)) * 0.99) * 180) / Math.PI) < 1.5, String(lens.fov));
  assert.deepEqual(lens.target.slice(0, 2), [0, 0]); assert.ok(lens.target[2] < 0);
  assert.equal(S.pictureLens(Float32Array.from(c.map((v, i) => (i % 3 === 2 ? v + 5 : v)))), null);   // points behind the eye
  assert.equal(S.pictureLens(Float32Array.from(c.map((v, i) => (i % 3 === 0 ? v + 3 : v)))), null);   // all to one side
  assert.equal(S.pictureLens(new Float32Array(9)), null);
  // a tall or square photo is shown whole from top to bottom, not cut down to a slice
  for (const [w, h] of [[0.394, 0.7], [0.478, 0.637], [0.52, 0.52]]) {
    const p = []; for (let y = -30; y <= 30; y++) for (let x = -30; x <= 30; x++) p.push((x / 30) * w * 4, (y / 30) * h * 4, -4);
    assert.ok(Math.abs(S.pictureLens(Float32Array.from(p)).fov - (2 * Math.atan(h) * 180) / Math.PI) < 2, `${w} by ${h}`);
  }
  const kept = (fov) => S.readMade(JSON.stringify([{ job: '00aa11bb22cc33dd', name: 'A', format: 'spz', mode: 'picture', fov }]))[0].fov;
  assert.equal(kept(45.2), 45.2); for (const bad of [0, 400, 'x', null]) assert.equal(kept(bad), undefined);
});
