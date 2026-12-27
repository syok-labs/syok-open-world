// The one download of a file kept in somebody's Syok storage (their own Worker's /m/ address, checked by ./src/cloudworlds.mjs before it
// gets here): a plain GET that carries no sign-in, follows no redirect, and is stopped if it grows too big. This file makes no other request.
export async function downloadKept(url, max) {
  if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\/m\/[rob][a-f0-9]{32}\.zip$/.test(url)) throw new Error('That is not an address of a kept world.');
  let res;
  try { res = await window.fetch(url, { method: 'GET', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' }); } catch { throw new Error('That could not be downloaded. Check the connection and try again.'); }
  if (!res.ok) throw new Error(res.status === 404 ? 'That file is no longer there. Its owner may have deleted it.' : `That could not be downloaded (${res.status}).`);
  if (Number(res.headers.get('content-length') || 0) > max) throw new Error('That file is too big to open here.');
  const reader = res.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { await reader.cancel(); throw new Error('That file is too big to open here.'); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
