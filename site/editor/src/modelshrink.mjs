// A .glb over the size the page keeps: the numbers and the rebuilding for making its pictures smaller. Pure: no DOM; the picture work itself is
// in ../site/editor/model-shrink.js. The shape (triangles) is never changed, and a picture is never made bigger than it was.
import { writeGlb, MAX_MODEL_BYTES } from './glbimport.mjs';

export const WIDTHS = Object.freeze([2048, 1024]);
export const MAX_PICTURE_SIDE = 16384;   // a picture that says it is larger is not decoded
const MB = 1048576;

// How large a file may be opened to be made smaller. memory = navigator.deviceMemory (gigabytes: 0.25 to 8; not said by every browser).
export function capFor(memory) {
  if (!(memory > 0)) return 200 * MB;
  return memory >= 8 ? 300 * MB : memory >= 4 ? 200 * MB : 100 * MB;
}
// The new size for a picture whose longest side is over `width`, else null (never made bigger).
export function targetSize(w, h, width) {
  const long = Math.max(w, h);
  if (!(long > width)) return null;
  return [Math.max(1, Math.round((w * width) / long)), Math.max(1, Math.round((h * width) / long))];
}
// What each picture is used for: colour (seen as a colour), normal (directions), data (numbers: roughness, metal, shade and the rest).
export function imageRoles(json) {
  const roles = (json.images ?? []).map(() => ({ colour: false, normal: false, data: false }));
  const walk = (o) => {
    for (const [key, v] of Object.entries(o ?? {})) {
      if (!v || typeof v !== 'object') continue;
      if (/Texture$/.test(key) && Number.isInteger(v.index)) {
        const t = json.textures?.[v.index], kind = /normal/i.test(key) ? 'normal' : /^(baseColor|emissive|diffuse|sheenColor|specularColor|specularGlossiness)Texture$/.test(key) ? 'colour' : 'data';
        for (const i of [t?.source, t?.extensions?.EXT_texture_webp?.source]) if (roles[i]) roles[i][kind] = true;
      } else walk(v);
    }
  };
  for (const m of json.materials ?? []) walk(m);
  return roles;
}
export function imageBytes(json, bin, i) {
  const v = json.bufferViews?.[json.images?.[i]?.bufferView];
  if (!v) return null;
  const at = v.byteOffset ?? 0;
  return bin.subarray(at, at + v.byteLength);
}
// A new GLB with some pictures replaced. changed: Map of picture number -> { bytes, mimeType }.
export function replaceImages(json, bin, changed) {
  const next = structuredClone(json), byView = new Map();
  for (const [i, c] of changed) { byView.set(next.images[i].bufferView, c.bytes); next.images[i].mimeType = c.mimeType; }
  const parts = [], placed = new Map();
  let size = 0;
  next.bufferViews = (next.bufferViews ?? []).map((v, n) => {
    const data = byView.get(n) ?? bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const key = byView.has(n) ? `new:${n}` : `${v.byteOffset ?? 0}:${v.byteLength}`;
    let at = placed.get(key);
    if (at === undefined) { at = size; parts.push([at, data]); size = (size + data.length + 3) & ~3; placed.set(key, at); }
    return { ...v, buffer: 0, byteOffset: at, byteLength: data.length };
  });
  const out = new Uint8Array(size);
  for (const [at, data] of parts) out.set(data, at);
  next.buffers = [{ byteLength: size }];
  return writeGlb(next, out);
}
// After resizing, the directions in a normal map are a little shorter than 1: each is stretched back. rgba is changed in place.
export function renormalise(rgba) {
  for (let i = 0; i < rgba.length; i += 4) {
    const x = rgba[i] / 127.5 - 1, y = rgba[i + 1] / 127.5 - 1, z = rgba[i + 2] / 127.5 - 1, n = Math.hypot(x, y, z);
    if (!(n > 0.001)) continue;
    rgba[i] = Math.round((x / n + 1) * 127.5); rgba[i + 1] = Math.round((y / n + 1) * 127.5); rgba[i + 2] = Math.round((z / n + 1) * 127.5);
  }
  return rgba;
}
export const hasAlpha = (rgba) => { for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 255) return true; return false; };

const mbWords = (n) => `${Math.max(1, Math.round(n / MB))} MB`;
export const shrunkText = (before, after, width) => `It was ${mbWords(before)}, over the ${mbWords(MAX_MODEL_BYTES)} this page keeps, so its pictures were made smaller (at most ${width} pixels wide); it is now ${mbWords(after)}.`;
export const stillTooBigText = (after) => `Even with its pictures made smaller that model is ${mbWords(after)} (the limit is ${mbWords(MAX_MODEL_BYTES)}), so its shape itself is too heavy. Choose the mid or low version if there is one.`;
