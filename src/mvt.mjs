// Mapbox Vector Tile reader (the .pbf tiles OpenFreeMap serves). Pure: no network, no DOM, no dependencies.
// Written for this repo instead of vendoring pbf + @mapbox/vector-tile: the format is small, and every length and count
// below is checked against the bytes that are really there, because the bytes come from a remote server.
// Spec: the Mapbox vector tile specification, version 2.1 (a tile is a protobuf message; layers hold features,
// features hold a type, tags into the layer's key and value lists, and a command-encoded geometry).
export const MAX_DECODED_COORDS = 2_000_000;   // vertices in one tile; a dense z14 city tile has well under 500,000
export const MAX_FEATURES = 400_000;           // per tile
export const MAX_LAYERS = 64;
const UTF8 = new TextDecoder('utf-8', { fatal: true });
const TEXT = { decode(b) { try { return UTF8.decode(b); } catch { throw new Error('text in the tile is not valid UTF-8'); } } };
const GEOM = { 1: 'point', 2: 'line', 3: 'polygon' };

class Reader {
  constructor(buf, start = 0, end = buf.length) { this.buf = buf; this.pos = start; this.end = end; }
  more() { return this.pos < this.end; }
  // Unsigned varint as a Number. Exact up to 2^53; the high bits of a longer value are dropped (no field we read needs them).
  varint() {
    let lo = 0, mul = 1, i = 0;
    for (;;) {
      if (this.pos >= this.end) throw new Error('tile ends inside a number');
      const b = this.buf[this.pos++];
      lo += (b & 0x7f) * mul;
      if (!(b & 0x80)) return lo;
      mul *= 128;
      if (++i >= 10) throw new Error('number is too long');
    }
  }
  bytes(n) {
    if (!Number.isInteger(n) || n < 0 || n > this.end - this.pos) throw new Error('tile field is longer than the tile');
    const s = this.pos; this.pos += n; return [s, s + n];
  }
  skip(wire) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.bytes(8);
    else if (wire === 2) this.bytes(this.varint());
    else if (wire === 5) this.bytes(4);
    else throw new Error(`unsupported field type ${wire}`);
  }
  // [field, wire]
  tag() { const t = this.varint(); return [Math.floor(t / 8), t % 8]; }
}
const zigzag = (n) => (n % 2 === 0 ? n / 2 : -(n + 1) / 2);

function readValue(buf, [s, e]) {
  const r = new Reader(buf, s, e);
  let v = null;
  while (r.more()) {
    const [f, w] = r.tag();
    if (f === 1 && w === 2) { const [a, b] = r.bytes(r.varint()); v = TEXT.decode(buf.subarray(a, b)); }
    else if (f === 2 && w === 5) { const [a] = r.bytes(4); v = new DataView(buf.buffer, buf.byteOffset + a, 4).getFloat32(0, true); }
    else if (f === 3 && w === 1) { const [a] = r.bytes(8); v = new DataView(buf.buffer, buf.byteOffset + a, 8).getFloat64(0, true); }
    else if ((f === 4 || f === 5) && w === 0) v = r.varint();
    else if (f === 6 && w === 0) v = zigzag(r.varint());
    else if (f === 7 && w === 0) v = r.varint() !== 0;
    else r.skip(w);
  }
  return v;
}

// Decodes a geometry command list. Returns lines/rings as arrays of [x, y] in tile units (open: ClosePath does not repeat the start).
function readGeometry(cmds, type, budget) {
  const parts = []; let cur = null, x = 0, y = 0, i = 0;
  while (i < cmds.length) {
    const c = cmds[i++], id = c % 8, count = Math.floor(c / 8);
    if (id === 1 || id === 2) {
      if (count < 1 || i + count * 2 > cmds.length) throw new Error('geometry command runs past its data');
      for (let k = 0; k < count; k++) {
        x += zigzag(cmds[i++]); y += zigzag(cmds[i++]);
        if (budget.left-- <= 0) throw new Error(`tile has more than ${MAX_DECODED_COORDS} coordinates`);
        if (id === 1) { cur = [[x, y]]; parts.push(cur); }
        else { if (!cur) throw new Error('LineTo before MoveTo'); cur.push([x, y]); }
      }
    } else if (id === 7) {
      if (count !== 1) throw new Error('ClosePath must have a count of 1');
      if (!cur) throw new Error('ClosePath before MoveTo');
    } else throw new Error(`unknown geometry command ${id}`);
  }
  if (type === 'point') return parts.map((p) => p[0]);
  if (type === 'line') return parts.filter((p) => p.length >= 2);
  return parts.filter((p) => p.length >= 3);
}
// Twice the area of a ring in tile (y down) space, positive for an exterior ring and negative for a hole (the spec's rule:
// exterior rings run clockwise on screen). Checked against a real OpenFreeMap tile: 3,546 of 3,557 building rings are exterior.
// Zero means a degenerate ring.
export function ringSign(ring) {
  let s = 0;
  for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; s += (p[0] - q[0]) * (p[1] + q[1]); }
  return s;
}
// Groups polygon rings into { exterior, holes } shapes: a ring with the exterior sign starts a shape, the others are its holes.
// Degenerate rings are dropped. Returns { polygons, orphanHoles } (a hole that comes before any exterior ring is counted, not kept).
export function groupRings(rings) {
  const polygons = []; let orphanHoles = 0;
  for (const ring of rings) {
    const s = ringSign(ring);
    if (s === 0) continue;
    if (s > 0) polygons.push({ exterior: ring, holes: [] });
    else if (polygons.length) polygons[polygons.length - 1].holes.push(ring);
    else orphanHoles++;
  }
  return { polygons, orphanHoles };
}

// bytes: Uint8Array. opts.layers: layer names to decode (default: all). Returns { layers: { name: { extent, features } } }.
// A feature is { id, type: 'point'|'line'|'polygon', props, geometry } where geometry is a list of points ([x,y]), lines or rings.
// Throws a plain error on a damaged tile; never reads outside the bytes it was given.
export function decodeTile(bytes, { layers: want } = {}) {
  if (!(bytes instanceof Uint8Array)) throw new Error('tile must be a Uint8Array');
  const top = new Reader(bytes), out = {}, budget = { left: MAX_DECODED_COORDS };
  let nLayers = 0, nFeatures = 0;
  while (top.more()) {
    const [f, w] = top.tag();
    if (f !== 3 || w !== 2) { top.skip(w); continue; }
    if (++nLayers > MAX_LAYERS) throw new Error('tile has too many layers');
    const [ls, le] = top.bytes(top.varint());
    // first pass: name, extent, keys and values; the feature ranges are kept and read after
    const r = new Reader(bytes, ls, le), keys = [], values = [], feats = [];
    let name = null, extent = 4096, version = 1;
    while (r.more()) {
      const [lf, lw] = r.tag();
      if (lf === 1 && lw === 2) { const [a, b] = r.bytes(r.varint()); name = TEXT.decode(bytes.subarray(a, b)); }
      else if (lf === 2 && lw === 2) { if (++nFeatures > MAX_FEATURES) throw new Error('tile has too many features'); feats.push(r.bytes(r.varint())); }
      else if (lf === 3 && lw === 2) { const [a, b] = r.bytes(r.varint()); keys.push(TEXT.decode(bytes.subarray(a, b))); }
      else if (lf === 4 && lw === 2) values.push(r.bytes(r.varint()));
      else if (lf === 5 && lw === 0) extent = r.varint();
      else if (lf === 15 && lw === 0) version = r.varint();
      else r.skip(lw);
    }
    if (name === null) throw new Error('layer has no name');
    if (version !== 1 && version !== 2) throw new Error(`unsupported tile version ${version}`);
    if (!Number.isInteger(extent) || extent < 1 || extent > 65536) throw new Error('layer extent is not valid');
    if (want && !want.includes(name)) continue;
    const features = [];
    for (const [fs, fe] of feats) {
      const fr = new Reader(bytes, fs, fe), tags = []; let id = null, type = null, cmds = [];
      while (fr.more()) {
        const [ff, fw] = fr.tag();
        if (ff === 1 && fw === 0) id = fr.varint();
        else if (ff === 3 && fw === 0) type = GEOM[fr.varint()] ?? null;
        else if ((ff === 2 || ff === 4) && fw === 2) {
          const [a, b] = fr.bytes(fr.varint()), p = new Reader(bytes, a, b), list = ff === 2 ? tags : cmds;
          while (p.more()) list.push(p.varint());
        } else if ((ff === 2 || ff === 4) && fw === 0) (ff === 2 ? tags : cmds).push(fr.varint());
        else fr.skip(fw);
      }
      if (!type) continue; // type 0 (unknown) carries no usable geometry
      if (tags.length % 2) throw new Error('feature tags are not in pairs');
      const props = {};
      for (let t = 0; t < tags.length; t += 2) {
        if (tags[t] >= keys.length || tags[t + 1] >= values.length) throw new Error('feature tag points outside the key or value list');
        props[keys[tags[t]]] = readValue(bytes, values[tags[t + 1]]);
      }
      features.push({ id, type, props, geometry: readGeometry(cmds, type, budget) });
    }
    out[name] = { extent, features };
  }
  return { layers: out };
}
