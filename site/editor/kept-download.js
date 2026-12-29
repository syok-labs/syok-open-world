// The one download of a file kept in somebody's Syok storage (their own Worker's /m/ address, checked by ./src/cloudworlds.mjs before it
// gets here): a plain GET that carries no sign-in, follows no redirect, and is stopped if it grows too big. This file makes no other request.
// When the connection drops half-way it asks for the rest (a Range), up to five times, instead of starting again.
const GONE = 'That could not be downloaded. Check the connection and try again.', BIG = 'That file is too big to open here.';
const STEP = 8 * 1024 * 1024;   // progress(got, all) is called about this often; when it answers false the download stops
export async function downloadKept(url, max, progress = () => {}) {
  if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\/m\/[rob][a-f0-9]{32}\.zip$/.test(url)) throw new Error('That is not an address of a kept world.');
  let out = null, size = 0, all = 0, told = 0;
  for (let tries = 0; ; tries++) {
    if (tries) await new Promise((r) => setTimeout(r, tries * 1000));
    let res;
    try { res = await window.fetch(url, { method: 'GET', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', ...(size ? { headers: { Range: `bytes=${size}-` } } : {}) }); } catch { if (size && tries < 5) continue; throw new Error(GONE); }
    if (!res.ok) { if (size && tries < 5 && res.status >= 500) continue; throw new Error(res.status === 404 ? 'That file is no longer there. Its owner may have deleted it.' : `That could not be downloaded (${res.status}).`); }
    if (size && !(res.status === 206 && res.headers.get('content-range') === `bytes ${size}-${all - 1}/${all}`)) size = 0;   // not the rest: take it as the whole file again
    if (!size) {
      all = Number(res.headers.get('content-length') || 0);
      if (all > max) throw new Error(BIG);
      out = new Uint8Array(all || STEP);
    }
    const reader = res.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (size + value.length > max) { await reader.cancel(); throw Object.assign(new Error(BIG), { stop: true }); }
        if (size + value.length > out.length) { const more = new Uint8Array(Math.min(max, Math.max(out.length * 2, size + value.length))); more.set(out.subarray(0, size)); out = more; }   // the server did not say how big it is
        out.set(value, size); size += value.length;
        if (all && size - told >= STEP) { told = size; if (progress(size, all) === false) { await reader.cancel(); throw Object.assign(new Error('Stopped.'), { stop: true }); } }
      }
    } catch (e) { if (e.stop) throw e; if (all && size && tries < 5) continue; throw new Error(GONE); }
    if (all && size < all) { if (tries < 5) continue; throw new Error(GONE); }
    return size === out.length ? out : out.slice(0, size);
  }
}
