// Tiny MP4 reader for the e2e: top-level boxes, ftyp brand, and for the first video track its timescale, duration,
// sample count (stsz) and codec sample entry (avc1, vp09, av01). No dependencies. Throws on a malformed file.
const u32 = (b, o) => b.readUInt32BE(o);
const tag = (b, o) => b.toString("latin1", o, o + 4);
const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "stbl"]);
function* boxes(b, start, end) {
  let o = start;
  while (o + 8 <= end) {
    let size = u32(b, o); const type = tag(b, o + 4); let head = 8;
    if (size === 1) { size = Number(b.readBigUInt64BE(o + 8)); head = 16; } else if (size === 0) size = end - o;
    if (size < head || o + size > end) throw new Error(`bad box ${type} at ${o} size ${size}`);
    yield { type, start: o, body: o + head, end: o + size };
    o += size;
  }
}
export function parseMp4(buf) {
  const top = [...boxes(buf, 0, buf.length)];
  const ftyp = top.find((x) => x.type === "ftyp");
  if (!ftyp || top[0] !== ftyp) throw new Error("first box is not ftyp");
  const out = { topLevel: top.map((x) => x.type), brand: tag(buf, ftyp.body), size: buf.length, tracks: [] };
  const moov = top.find((x) => x.type === "moov"); if (!moov) throw new Error("no moov box");
  for (const trak of boxes(buf, moov.body, moov.end)) {
    if (trak.type !== "trak") continue;
    const t = {};
    const walk = (s, e) => { for (const x of boxes(buf, s, e)) {
      if (x.type === "hdlr") t.handler = tag(buf, x.body + 8);
      else if (x.type === "mdhd") { const v = buf[x.body]; t.timescale = u32(buf, x.body + (v === 1 ? 20 : 12)); t.duration = v === 1 ? Number(buf.readBigUInt64BE(x.body + 24)) : u32(buf, x.body + 16); }
      else if (x.type === "stsz") t.samples = u32(buf, x.body + 8);
      else if (x.type === "stsd") t.codecBox = tag(buf, x.body + 12);
      else if (CONTAINERS.has(x.type)) walk(x.body, x.end);
    } };
    walk(trak.body, trak.end);
    out.tracks.push(t);
  }
  const v = out.tracks.find((t) => t.handler === "vide");
  if (!v) throw new Error("no video track");
  out.video = { ...v, seconds: v.duration / v.timescale, fps: v.samples / (v.duration / v.timescale) };
  return out;
}
export const CODEC_BOX = { avc: "avc1", vp9: "vp09", av1: "av01" };
