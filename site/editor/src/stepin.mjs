// STAND-IN for the pure module of "Step in" (written by the other builder). Same names and signatures, minimal rules. Replaced on merge.
export const MOVES = Object.freeze([
  { id: 'forward', label: 'Forward', tip: 'Takes one step ahead into the picture.' }, { id: 'back', label: 'Back', tip: 'Takes one step back the way you came.' },
  { id: 'left', label: 'Left', tip: 'Takes one step to your left.' }, { id: 'right', label: 'Right', tip: 'Takes one step to your right.' },
  { id: 'turn-left', label: 'Turn left', tip: 'Looks a little further to the left.' }, { id: 'turn-right', label: 'Turn right', tip: 'Looks a little further to the right.' },
]);
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const n = Math.hypot(...a) || 1; return a.map((v) => v / n); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function moveCamera({ position, target }, id, nearDepth) {
  const step = Math.min(1.5, Math.max(0.2, 0.25 * nearDepth)), d = sub(target, position), flat = unit([d[0], 0, d[2]]), side = [-flat[2], 0, flat[0]];
  if (id.startsWith('turn')) {
    const a = ((id === 'turn-left' ? 1 : -1) * 20 * Math.PI) / 180;
    return { position: [...position], target: add(position, [d[0] * Math.cos(a) + d[2] * Math.sin(a), d[1], -d[0] * Math.sin(a) + d[2] * Math.cos(a)]) };
  }
  const way = { forward: flat, back: flat.map((v) => -v), right: side, left: side.map((v) => -v) }[id];
  return { position: add(position, way, step), target: add(target, way, step) };
}
export function seeThrough(onBlack, onWhite) {
  const out = new Uint8Array(onBlack.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, 255 - (onWhite[i * 4] - onBlack[i * 4])));
  return out;
}
export function holes(coverage, w, h, { under = 128 } = {}) {
  const mask = new Uint8Array(w * h);
  let count = 0;
  for (let i = 0; i < mask.length; i++) if (coverage[i] < under) { mask[i] = 1; count++; }
  return { mask, count, share: count / (w * h) };
}
const basis = (cam) => { const f = unit(sub(cam.target, cam.position)), r = unit(cross(f, cam.up)), u = cross(r, f); return { f, r, u }; };
export function depthOf(centres, cam, w, h) {
  const { f, r, u } = basis(cam), focal = h / 2 / Math.tan((cam.fov * Math.PI) / 360), out = new Float32Array(w * h).fill(Infinity);
  for (let i = 0; i < centres.length; i += 3) {
    const p = sub([centres[i], centres[i + 1], centres[i + 2]], cam.position), z = dot(p, f);
    if (!(z > 0.01)) continue;
    const x = Math.round(w / 2 + (dot(p, r) / z) * focal), y = Math.round(h / 2 - (dot(p, u) / z) * focal);
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const a = x + dx, b = y + dy;
      if (a >= 0 && b >= 0 && a < w && b < h && z < out[b * w + a]) out[b * w + a] = z;
    }
  }
  return out;
}
export function fillDepth(depth, mask, w, h) {
  let far = 0;
  for (const d of depth) if (Number.isFinite(d) && d > far) far = d;
  return Float32Array.from(depth, (d, i) => (mask[i] ? far || 1 : d));
}
export const askFor = (share) => `About ${Math.round(share * 100)}% of this picture is missing and shows as black. Continue what is around the black areas and change nothing else. No text and no people.`;
export function matches(sent, answer, mask, w, h) {
  let sum = 0, n = 0;
  for (let i = 0; i < w * h; i += 7) if (!mask[i]) { for (let k = 0; k < 3; k++) sum += Math.abs(sent[i * 4 + k] - answer[i * 4 + k]); n += 3; }
  const difference = n ? sum / n : 255;
  return { ok: difference < 24, shift: [0, 0], difference };
}
export function blend(sent, answer, mask) {
  const out = new Uint8ClampedArray(sent);
  for (let i = 0; i < mask.length; i++) if (mask[i]) for (let k = 0; k < 4; k++) out[i * 4 + k] = k === 3 ? 255 : answer[i * 4 + k];
  return out;
}
export function newSplats({ rgba, mask, depth, cam, w, h }) {
  const { f, r, u } = basis(cam), focal = h / 2 / Math.tan((cam.fov * Math.PI) / 360), centres = [], colours = [], sizes = [];
  for (let i = 0; i < w * h; i++) {
    if (!mask[i]) continue;
    const z = depth[i], x = ((i % w) + 0.5 - w / 2) / focal, y = -(Math.floor(i / w) + 0.5 - h / 2) / focal;
    for (let k = 0; k < 3; k++) centres.push(cam.position[k] + z * (f[k] + x * r[k] + y * u[k]));
    colours.push(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]); sizes.push((z / focal) * 0.7);
  }
  return { centres: Float32Array.from(centres), colours: Uint8Array.from(colours), sizes: Float32Array.from(sizes), count: sizes.length };
}
export function addToPly(plyBytes, s) {
  const text = new TextDecoder('latin1').decode(plyBytes.subarray(0, 65536)), end = text.indexOf('end_header\n') + 11, head = text.slice(0, end);
  const n = Number(/element vertex (\d+)/.exec(head)[1]), names = [...head.matchAll(/property float (\S+)/g)].map((m) => m[1]);
  const next = new TextEncoder().encode(head.replace(/element vertex \d+/, `element vertex ${n + s.count}`)), body = plyBytes.subarray(end);
  const out = new Uint8Array(next.length + body.length + s.count * names.length * 4);
  out.set(next); out.set(body, next.length);
  const dv = new DataView(out.buffer, next.length + body.length);
  for (let i = 0; i < s.count; i++) {
    const v = { x: s.centres[i * 3], y: s.centres[i * 3 + 1], z: s.centres[i * 3 + 2], opacity: 5, rot_0: 1, scale_0: Math.log(s.sizes[i]), scale_1: Math.log(s.sizes[i]), scale_2: Math.log(s.sizes[i]) };
    for (let k = 0; k < 3; k++) v[`f_dc_${k}`] = (s.colours[i * 3 + k] / 255 - 0.5) / 0.28209;
    names.forEach((name, j) => dv.setFloat32((i * names.length + j) * 4, v[name] ?? 0, true));
  }
  return out;
}
export function addToSpz(bytes, s) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset), version = dv.getUint32(4, true), n = dv.getUint32(8, true), bits = bytes[13];
  const widths = [9, 1, 3, 3, version === 3 ? 4 : 3], total = 16 + (n + s.count) * widths.reduce((a, b) => a + b);
  const out = new Uint8Array(total);
  out.set(bytes.subarray(0, 16)); new DataView(out.buffer).setUint32(8, n + s.count, true);
  let from = 16, to = 16;
  widths.forEach((width, block) => {
    out.set(bytes.subarray(from, from + n * width), to);
    from += n * width; to += n * width;
    for (let i = 0; i < s.count; i++) {
      const at = to + i * width;
      if (block === 0) for (let k = 0; k < 3; k++) { const v = Math.round(s.centres[i * 3 + k] * 2 ** bits); out[at + k * 3] = v & 255; out[at + k * 3 + 1] = (v >> 8) & 255; out[at + k * 3 + 2] = (v >> 16) & 255; }
      else if (block === 1) out[at] = 250;
      else if (block === 2) for (let k = 0; k < 3; k++) out[at + k] = Math.max(0, Math.min(255, Math.round((((s.colours[i * 3 + k] / 255 - 0.5) / 0.28209) * 0.15 + 0.5) * 255)));
      else if (block === 3) for (let k = 0; k < 3; k++) out[at + k] = Math.max(0, Math.min(255, Math.round((Math.log(s.sizes[i]) + 10) * 16)));
      else out.set(version === 3 ? [0, 0, 0, 192] : [128, 128, 128], at);
    }
    to += s.count * width;
  });
  return out;
}
