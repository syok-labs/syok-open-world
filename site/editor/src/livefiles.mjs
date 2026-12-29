// Building with friends: the imported models and the captured scan travel from the owner's page to a friend's, in pieces, over the live room.
// Pure: no DOM, no network. The friend's page checks every piece; nothing is kept until a whole file matches its hash.
export const FILE_LIMIT = 10 * 1024 * 1024;   // one file
export const TOTAL_LIMIT = 20 * 1024 * 1024;  // all files together, for one friend
export const SESSION_LIMIT = 60 * 1024 * 1024; // everything a friend's page takes in one session: the owner may swap models while building
export const BIG_LIMIT = 800 * 1024 * 1024;   // the bigger files a friend's page takes from the owner's own storage, all together
export const PIECE_BYTES = 72000;             // 96,000 characters as text: under the room's 140,000 character message limit
export const PIECE_EVERY_MS = 120;            // about 600 KB a second, well under the room's message rate

/** files: [{ hash, kind:'model'|'scan', name, size }] -> { send, left, big } within the two limits, smallest first. left: the names of big. */
export function planFiles(files) {
  const send = [], left = [], big = [];
  let total = 0;
  for (const f of [...files].sort((a, b) => a.size - b.size)) {
    if (f.size > 0 && f.size <= FILE_LIMIT && total + f.size <= TOTAL_LIMIT) { send.push(f); total += f.size; } else { left.push(f.name); if (f.size > 0) big.push(f); }
  }
  return { send, left, big };
}
const toBase64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
export function piecesOf(hash, bytes) {
  const n = Math.ceil(bytes.length / PIECE_BYTES), out = [];
  for (let i = 0; i < n; i++) out.push({ k: 'part', hash, i, n, data: toBase64(bytes.subarray(i * PIECE_BYTES, (i + 1) * PIECE_BYTES)) });
  return out;
}

/** Which of the big files a friend's page takes: those within the limit, in the order given. */
export function withinBig(files) {
  let total = 0;
  return files.filter((f) => f.size > 0 && total + f.size <= BIG_LIMIT && (total += f.size));
}

/** The friend's side. expect(list) names what may come; take(piece) -> null | { file, bytes } when one is complete and right. */
export function createReceiver(hashOf) {
  const wanted = new Map();   // hash -> { file, bytes, at, next }
  const taken = new Map();    // hash -> size: everything accepted since the start, so asking again and again cannot pass the limit
  let all = 0;
  return {
    expect(files) {
      for (const f of files) {
        if (f.size > FILE_LIMIT || f.size < 1) continue;
        if (!taken.has(f.hash)) { if (all + f.size > SESSION_LIMIT) continue; taken.set(f.hash, f.size); all += f.size; }
        if (!wanted.has(f.hash)) wanted.set(f.hash, { file: f, bytes: null, at: 0, next: 0 });
      }
    },
    waiting: () => wanted.size,
    async take(p) {
      const w = wanted.get(p.hash);
      if (!w) return null;
      if (p.i === 0) { w.bytes = new Uint8Array(w.file.size); w.at = 0; w.next = 0; }
      let text;
      try { text = atob(p.data); } catch { text = null; }
      if (p.i !== w.next || !w.bytes || text === null || w.at + text.length > w.file.size) { w.bytes = null; return null; }
      for (let k = 0; k < text.length; k++) w.bytes[w.at + k] = text.charCodeAt(k);
      w.at += text.length; w.next++;
      if (w.next < p.n) return null;
      wanted.delete(p.hash);
      return w.at === w.file.size && await hashOf(w.bytes) === p.hash ? { file: w.file, bytes: w.bytes } : null;
    },
  };
}
