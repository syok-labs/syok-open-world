// The download of a kept file: whole, or going on where it stopped when the connection drops.
import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadKept } from '../site/editor/kept-download.js';

const URL_OK = 'https://me.acct.workers.dev/m/r' + 'a'.repeat(32) + '.zip';
const FILE = new Uint8Array(50000).map((_, i) => (i * 13) % 251);
/** cut(n): how many bytes the n-th answer gives before the connection drops (null: all of them). */
function serve({ cut = () => null, status = () => 0, length = true, ignoreRange = false } = {}) {
  const asked = [];
  globalThis.window = { fetch: async (url, opts) => {
    asked.push(opts.headers?.Range ?? 'whole');
    const n = asked.length, bad = status(n);
    if (bad) return new Response('', { status: bad });
    const from = ignoreRange ? 0 : Number(/bytes=(\d+)-/.exec(opts.headers?.Range ?? '')?.[1] ?? 0), body = FILE.subarray(from), stop = cut(n);
    let at = 0;
    const stream = new ReadableStream({ pull(c) {
      if (stop !== null && at >= stop) return c.error(new TypeError('network error'));
      if (at >= body.length) return c.close();
      const end = Math.min(body.length, at + 4096, stop ?? Infinity); c.enqueue(body.slice(at, end)); at = end;
    } });
    return new Response(stream, { status: from ? 206 : 200, headers: { ...(length ? { 'content-length': String(body.length) } : {}), ...(from ? { 'content-range': `bytes ${from}-${FILE.length - 1}/${FILE.length}` } : {}) } });
  } };
  return asked;
}
const same = (b) => assert.ok(b.length === FILE.length && b.every((x, i) => x === FILE[i]), 'byte for byte');

test('a whole file arrives, with or without its size said first', async () => {
  let asked = serve(); same(await downloadKept(URL_OK, 1e6)); assert.deepEqual(asked, ['whole']);
  asked = serve({ length: false }); same(await downloadKept(URL_OK, 1e6)); assert.deepEqual(asked, ['whole']);
});
test('a dropped connection goes on from where it stopped', async () => {
  const asked = serve({ cut: (n) => (n === 1 ? 20000 : n === 2 ? 8192 : null) });
  same(await downloadKept(URL_OK, 1e6));
  assert.equal(asked[0], 'whole'); assert.ok(asked.slice(1).every((a) => /^bytes=[1-9]\d*-$/.test(a)), String(asked)); assert.equal(asked.length, 3);
});
test('a server that sends the whole file again instead of the rest still gives the right file', async () => {
  serve({ cut: (n) => (n === 1 ? 20000 : null), ignoreRange: true });
  same(await downloadKept(URL_OK, 1e6));
});
test('too big, gone, and a wrong address are said plainly', async () => {
  serve(); await assert.rejects(downloadKept(URL_OK, 1000), /too big/);
  serve({ length: false }); await assert.rejects(downloadKept(URL_OK, 1000), /too big/);
  serve({ status: () => 404 }); await assert.rejects(downloadKept(URL_OK, 1e6), /no longer there/);
  const asked = serve(); await assert.rejects(downloadKept('https://example.com/a.zip', 1e6), /not an address/); assert.equal(asked.length, 0);
});
