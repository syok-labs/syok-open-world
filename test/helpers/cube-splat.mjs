// SYNTHETIC splat fixtures for Mesh Maker and Splat Viewer tests: points on the six faces of a cube (side `side`, one corner at 0,0,0),
// so the number of filled cells and faces is known exactly. Made in memory, never checked in as a file. Not a capture of anything real.
import { gzipSync } from 'node:zlib';
import { plyFromPoints } from './synthetic-splat.mjs';

export function cubePoints(side = 1, per = 17, offset = [0, 0, 0]) {
  const seen = new Set(), pts = [];
  for (let axis = 0; axis < 3; axis++) for (const end of [0, side]) for (let i = 0; i < per; i++) for (let j = 0; j < per; j++) {
    const p = [0, 0, 0];
    p[axis] = end; p[(axis + 1) % 3] = (side * i) / (per - 1); p[(axis + 2) % 3] = (side * j) / (per - 1);
    const key = p.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    pts.push({ x: p[0] + offset[0], y: p[1] + offset[1], z: p[2] + offset[2], rgb: axis === 1 ? [0.15, 0.55, 0.9] : axis === 0 ? [0.95, 0.85, 0.2] : [0.85, 0.3, 0.2], r: side / (per - 1) * 0.6 });
  }
  return pts;
}
export const cubePly = (side, per) => plyFromPoints(cubePoints(side, per));

// .spz version 2: gzip of header, positions (24-bit fixed), opacities, colours, scales, rotations.
export function spzFromPoints(pts, fractionalBits = 12) {
  const n = pts.length, raw = new Uint8Array(16 + n * (9 + 1 + 3 + 3 + 3)), dv = new DataView(raw.buffer);
  dv.setUint32(0, 0x5053474e, true); dv.setUint32(4, 2, true); dv.setUint32(8, n, true); raw[13] = fractionalBits;
  let o = 16;
  for (const p of pts) for (const v of [p.x, p.y, p.z]) { const q = Math.round(v * 2 ** fractionalBits) & 0xffffff; raw[o++] = q & 255; raw[o++] = (q >> 8) & 255; raw[o++] = (q >> 16) & 255; }
  for (let i = 0; i < n; i++) raw[o++] = 250;
  for (const p of pts) for (const c of p.rgb) raw[o++] = Math.round(((c - 0.5) / (0.28209 / 0.15) + 0.5) * 255);
  for (const p of pts) { const s = Math.max(0, Math.min(255, Math.round((Math.log(p.r) + 10) * 16))); raw[o++] = s; raw[o++] = s; raw[o++] = s; }
  for (let i = 0; i < n * 3; i++) raw[o++] = 128;
  return new Uint8Array(gzipSync(raw));
}
