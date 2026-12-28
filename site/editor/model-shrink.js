// Makes the pictures inside a too-large .glb smaller, in this browser, until the file fits (./src/modelshrink.mjs has the rules). Loaded only
// when such a file is brought in. Pictures are decoded without any colour change, so normal and roughness maps keep their numbers.
import { parseGlb, countTriangles, selfContained, writeGlb, tooBigText, detailText, compressedText, MAX_TRIANGLES, MAX_MODEL_BYTES } from './src/glbimport.mjs';
import { imageSize } from './src/bibleref.mjs';
import { WIDTHS, MAX_PICTURE_SIDE, targetSize, imageRoles, imageBytes, replaceImages, renormalise, hasAlpha, shrunkText, stillTooBigText } from './src/modelshrink.mjs';

const rest = () => new Promise((r) => setTimeout(r, 0));   // lets the page draw the progress line

async function smaller(bytes, mimeType, role, to, last) {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mimeType }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const [w, h] = to ?? [bitmap.width, bitmap.height];
  const canvas = new OffscreenCanvas(w, h), g = canvas.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const numbers = role.normal || role.data;
  let type = mimeType === 'image/webp' && numbers ? 'image/png' : mimeType;
  if (role.normal) { const d = g.getImageData(0, 0, w, h); renormalise(d.data); g.putImageData(d, 0, 0); }
  // on the last try a solid colour picture may become a JPEG, which is far smaller
  else if (last && !numbers && type === 'image/png' && !hasAlpha(g.getImageData(0, 0, w, h).data)) type = 'image/jpeg';
  const blob = await canvas.convertToBlob({ type, quality: 0.92 });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mimeType: blob.type };
}

/** bytes: the .glb or .gltf as read; name: its file name; limit: what it must fit in. -> { bytes (a .glb), note }. Throws a plain message. */
export async function shrinkModel(bytes, name, { limit = MAX_MODEL_BYTES, progress = () => {} } = {}) {
  let json, bin;
  try {
    if (/\.gltf$/i.test(name)) ({ json, bin } = selfContained(JSON.parse(new TextDecoder().decode(bytes)), new Uint8Array(0)) ?? {});
    else {
      ({ json, bin } = parseGlb(bytes));
      const packed = selfContained(json, bin);
      if (packed) ({ json, bin } = packed);
    }
    if (!json || !String(json.asset?.version ?? '').startsWith('2')) throw new Error('not glTF 2');
  } catch { throw new Error(tooBigText(bytes.length)); }   // not a model the page can look into: only its size can be said
  const packedText = compressedText(json); if (packedText) throw new Error(packedText);
  const triangles = countTriangles(json);
  if (triangles > MAX_TRIANGLES) throw new Error(detailText(triangles));
  if ((json.buffers ?? []).length > 1) throw new Error('That model file is damaged: part of its data is missing.');
  let out = writeGlb(json, bin);
  if (out.length <= limit) return { bytes: out, note: '' };   // packing it was enough
  const roles = imageRoles(json), sizes = (json.images ?? []).map((_, i) => { const b = imageBytes(json, bin, i); return b ? imageSize(b) : null; });
  if (sizes.some((s) => s && Math.max(s.width, s.height) > MAX_PICTURE_SIDE)) throw new Error(`A picture inside that model is over ${MAX_PICTURE_SIDE} pixels wide, which this page cannot make smaller. Choose the mid or low version if there is one.`);
  for (const [pass, width] of WIDTHS.entries()) {
    const changed = new Map(), last = pass === WIDTHS.length - 1;
    for (const [i, size] of sizes.entries()) {
      if (!size) continue;
      const to = targetSize(size.width, size.height, width);
      const mimeType = json.images[i].mimeType;
      if (!to && !(last && mimeType === 'image/png')) continue;
      progress(`Making picture ${i + 1} of ${sizes.length} smaller (${width} pixels wide)...`);
      await rest();
      const old = imageBytes(json, bin, i);
      let made;
      try { made = await smaller(old, mimeType, roles[i], to, last); }
      catch { throw new Error('A picture inside that model could not be read, so it could not be made smaller.'); }
      if (to || made.bytes.length < old.length) changed.set(i, made);
    }
    out = replaceImages(json, bin, changed);
    if (out.length <= limit) return { bytes: out, note: shrunkText(bytes.length, out.length, width) };
  }
  throw new Error(stillTooBigText(out.length));
}
