// Minimal ZIP writer (method 0, "stored", no compression) for the PNG-sequence fallback. Pure: bytes in, bytes out.
// PNG files are already compressed, so storing them costs nothing. Limits are those of plain ZIP (no ZIP64).
const MAX_ENTRIES = 65535, MAX_TOTAL = 0xffffffff;
const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// entries: [{ name: string, data: Uint8Array }]. Names must be unique, non-empty, without "/" at the start or "\" or "..".
export function zipStore(entries) {
  if (!Array.isArray(entries) || !entries.length || entries.length > MAX_ENTRIES) throw new Error(`entries must be a list of 1..${MAX_ENTRIES} files`);
  const enc = new TextEncoder(), seen = new Set(), parts = [], central = [];
  let offset = 0;
  for (const e of entries) {
    if (!e || typeof e.name !== 'string' || !e.name || e.name.startsWith('/') || e.name.includes('\\') || e.name.split('/').includes('..')) throw new Error(`bad file name "${e && e.name}"`);
    if (!(e.data instanceof Uint8Array)) throw new Error(`"${e.name}": data must be a Uint8Array`);
    if (seen.has(e.name)) throw new Error(`duplicate file name "${e.name}"`);
    seen.add(e.name);
    const name = enc.encode(e.name), crc = crc32(e.data), size = e.data.length;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint32(14, crc, true); local.setUint32(18, size, true); local.setUint32(22, size, true); local.setUint16(26, name.length, true);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, size, true); cen.setUint32(24, size, true); cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), name, e.data);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + size;
    if (offset > MAX_TOTAL) throw new Error('zip would be larger than 4 GB');
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(offset + cdSize + 22);
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}
