// Clip upload (src/clipupload.mjs): request, validation, answer, error words. Pure, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as U from '../src/clipupload.mjs';
import { checkLink } from '../src/filmsend.mjs';

const blob = (size, type = 'video/mp4') => ({ size, type });
const HEAD = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);

test('limits: 90 MB, the router\'s largest per-file limit, and the default name', () => {
  assert.equal(U.MAX_UPLOAD_BYTES, 90 * 1048576); assert.equal(U.UPLOAD_PATH, '/v1/store/files'); assert.equal(U.DEFAULT_NAME, 'Whitebox clip.mp4');
});
test('safeName keeps only what the router keeps and always ends in .mp4', () => {
  assert.equal(U.safeName(), 'Whitebox clip.mp4');
  assert.equal(U.safeName('a/b\\c..d?.MP4'), 'a b c d.mp4');
  assert.equal(U.safeName('..hidden'), 'hidden.mp4');
  assert.equal(U.safeName('???'), 'Whitebox clip.mp4');
  assert.equal(U.safeName('x'.repeat(200)).length, 80);
  assert.equal(U.safeName(null), 'Whitebox clip.mp4');
  assert.match(U.safeName('Shot 1 (wide)+.mov'), /^Shot 1 \(wide\)\+\.mov\.mp4$/);
});
test('checkUpload: mp4 only, not empty, at most 90 MB, real MP4 header when given', () => {
  assert.equal(U.checkUpload({ type: 'video/mp4', bytes: 1 }), '');
  assert.equal(U.checkUpload({ type: 'video/mp4', bytes: U.MAX_UPLOAD_BYTES }), '');
  assert.equal(U.checkUpload({ type: 'video/mp4', bytes: 5000, head: HEAD }), '');
  assert.match(U.checkUpload(null), /Record one first/);
  assert.match(U.checkUpload({ type: 'video/quicktime', bytes: 5 }), /must be an MP4/);
  assert.match(U.checkUpload({ type: '', bytes: 5 }), /must be an MP4/);
  assert.match(U.checkUpload({ type: 'video/mp4', bytes: 0 }), /empty/);
  assert.match(U.checkUpload({ type: 'video/mp4', bytes: NaN }), /empty/);
  assert.match(U.checkUpload({ type: 'video/mp4', bytes: U.MAX_UPLOAD_BYTES + 1 }), /90 MB/);
  assert.match(U.checkUpload({ type: 'video/mp4', bytes: 50, head: new Uint8Array(12) }), /does not look like an MP4/);
  assert.match(U.checkUpload({ type: 'video/mp4', bytes: 50, head: new Uint8Array(3) }), /does not look like an MP4/);
});
test('buildUploadCall: PUT with the file as the body and an mp4 Content-Type, name encoded', () => {
  const b = blob(1000), c = U.buildUploadCall({ blob: b, name: 'Whitebox clip.mp4' });
  assert.equal(c.path, '/v1/store/files?name=Whitebox%20clip.mp4');
  assert.equal(c.init.method, 'PUT'); assert.equal(c.init.body, b); assert.deepEqual(c.init.headers, { 'Content-Type': 'video/mp4' });
  assert.deepEqual(Object.keys(c.init).sort(), ['body', 'headers', 'method']);
  assert.equal(U.buildUploadCall({ blob: b }).path, '/v1/store/files?name=Whitebox%20clip.mp4');
  assert.throws(() => U.buildUploadCall({ blob: blob(0) }), /empty/);
  assert.throws(() => U.buildUploadCall({ blob: blob(10, 'image/png') }), /MP4/);
  assert.throws(() => U.buildUploadCall({ blob: blob(U.MAX_UPLOAD_BYTES + 1) }), /90 MB/);
  assert.throws(() => U.buildUploadCall({}), /Record one first|MP4/);
  assert.ok(!U.buildUploadCall({ blob: b, name: 'a&b=c#d' }).path.includes('&'), 'the name cannot add another query part');
});
test('parseUpload: returns the https link, refuses anything else', () => {
  const url = 'https://syok-ai-router.hosehmanagement.workers.dev/m/abc123.mp4';
  assert.equal(U.parseUpload({ file: { url, id: 'abc123' }, usedBytes: 5 }), url);
  assert.equal(checkLink(U.parseUpload({ file: { url } })), '');                                 // what comes back is accepted by the Film link check
  for (const bad of [null, {}, { file: {} }, { file: { url: '' } }, { file: { url: 'http://x.com/a.mp4' } }, { file: { url: 'not a link' } }, { file: { url: 5 } }, { file: { url: 'https://x.com/' + 'a'.repeat(2100) } }]) assert.throws(() => U.parseUpload(bad), /no public https link/);
});
test('uploadErrorMessage: plain words for sign-in, size, plan, rate, busy and unknown errors', () => {
  const e = (status, message) => Object.assign(new Error(message), { status });
  assert.match(U.uploadErrorMessage(e(401, 'x')), /sign in/);
  assert.equal(U.uploadErrorMessage(e(413, 'That file is over 25 MB (paid plans allow 90 MB).')), 'That file is over 25 MB (paid plans allow 90 MB).');
  assert.match(U.uploadErrorMessage(e(403, 'Not enough space: you have 1 MB left.')), /The upload failed: Not enough space/);
  assert.match(U.uploadErrorMessage(e(402, 'x')), /plan/);
  assert.match(U.uploadErrorMessage(e(429, 'x')), /Too many/);
  assert.match(U.uploadErrorMessage(e(503, 'x')), /busy/);
  assert.match(U.uploadErrorMessage(new Error('Failed to fetch')), /The upload failed: Failed to fetch/);
  assert.match(U.uploadErrorMessage(null), /paste a link/);
});
