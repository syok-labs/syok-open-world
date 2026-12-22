// Test helper: writes a Mapbox vector tile (protobuf) so tests can build tiny tiles offline. Not shipped to the page.
// encodeTile({ layers: [{ name, extent = 4096, features: [{ id?, type: 'point'|'line'|'polygon', props, geometry }] }] }) -> Uint8Array
// geometry: points -> [[x, y], ...]; lines -> [[[x, y], ...], ...]; polygons -> rings [[[x, y], ...], ...] (open rings; exterior rings must
// be clockwise on screen, i.e. positive in the tile spec's sense, and holes the other way: callers use ring() below to be sure).
const varint = (n) => { const b = []; let v = n; while (v >= 128) { b.push((v % 128) | 128); v = Math.floor(v / 128); } b.push(v); return b; };
const zig = (n) => (n >= 0 ? n * 2 : -n * 2 - 1);
const tag = (field, wire) => varint(field * 8 + wire);
const lenField = (field, bytes) => [...tag(field, 2), ...varint(bytes.length), ...bytes];
const text = (s) => [...new TextEncoder().encode(s)];
function value(v) {
  if (typeof v === 'string') return lenField(1, text(v));
  if (typeof v === 'boolean') return [...tag(7, 0), v ? 1 : 0];
  if (Number.isInteger(v)) return v >= 0 ? [...tag(5, 0), ...varint(v)] : [...tag(6, 0), ...varint(zig(v))];
  const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...tag(3, 1), ...b];
}
function geometry(type, geom) {
  const out = []; let x = 0, y = 0;
  const move = (cmd, pts) => { out.push(cmd | (pts.length << 3)); for (const [px, py] of pts) { out.push(zig(px - x), zig(py - y)); x = px; y = py; } };
  if (type === 'point') move(1, geom);
  else for (const part of geom) { move(1, [part[0]]); if (part.length > 1) move(2, part.slice(1)); if (type === 'polygon') out.push(7 | (1 << 3)); }
  return out;
}
export function encodeTile({ layers }) {
  const tile = [];
  for (const L of layers) {
    const keys = [], values = [], keyIx = new Map(), valIx = new Map(), feats = [];
    for (const f of L.features) {
      const tags = [];
      for (const [k, v] of Object.entries(f.props ?? {})) {
        if (!keyIx.has(k)) { keyIx.set(k, keys.length); keys.push(k); }
        const vk = typeof v + ':' + String(v);
        if (!valIx.has(vk)) { valIx.set(vk, values.length); values.push(value(v)); }
        tags.push(keyIx.get(k), valIx.get(vk));
      }
      const g = geometry(f.type, f.geometry);
      const body = [...(f.id !== undefined ? [...tag(1, 0), ...varint(f.id)] : []), ...lenField(2, tags.flatMap(varint)), ...tag(3, 0), ...varint({ point: 1, line: 2, polygon: 3 }[f.type]), ...lenField(4, g.flatMap(varint))];
      feats.push(lenField(2, body));
    }
    const layer = [...lenField(1, text(L.name)), ...feats.flat(), ...keys.flatMap((k) => lenField(3, text(k))), ...values.flatMap((v) => lenField(4, v)), ...tag(5, 0), ...varint(L.extent ?? 4096), ...tag(15, 0), ...varint(2)];
    tile.push(...lenField(3, layer));
  }
  return Uint8Array.from(tile);
}
// A rectangle as a ring in the right winding for an exterior ring (clockwise on screen) or, with hole = true, for a hole.
export function rect(x0, y0, x1, y1, hole = false) {
  const r = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  return hole ? r.reverse() : r;
}
// Terrarium PNG writer for tests: heights (metres, row by row, size x size) -> PNG bytes with R*256+G+B/256-32768 in the colour channels.
import { deflateSync } from 'node:zlib';
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function terrariumPng(size, heightAt) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = Math.round((heightAt(x, y) + 32768) * 256), o = y * (size * 3 + 1) + 1 + x * 3;
    raw[o] = (v >> 16) & 255; raw[o + 1] = (v >> 8) & 255; raw[o + 2] = v & 255;
  }
  const chunk = (type, data) => { const head = Buffer.alloc(4); head.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([head, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
