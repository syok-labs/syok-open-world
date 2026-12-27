// Makes a small SYNTHETIC Gaussian-splat file for tests: points on a flat square in the x-z plane (y = 0), coloured as a checkerboard, so the
// real size is known exactly (`side` metres in file units). It is not a capture of anything real. Never checked in as a file: tests make it in memory.
// ply(): the layout trainers write (binary little-endian, x y z, f_dc_0..2, opacity, scale_0..2, rot_0..3).
// splat(): the 32-byte-per-point .splat layout.
// tiltX (degrees, default 0): turns the whole square about the x axis, so the file's ground is tilted by a known amount (for levelling tests).
export function planePoints(count = 4000, side = 10, tiltX = 0) {
  const n = Math.round(Math.sqrt(count)), pts = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = -side / 2 + (side * i) / (n - 1), z = -side / 2 + (side * j) / (n - 1);
    const dark = (Math.floor(i / 6) + Math.floor(j / 6)) % 2 === 0;
    const a = (tiltX * Math.PI) / 180, ty = tiltX ? -z * Math.sin(a) : 0, tz = tiltX ? z * Math.cos(a) : z;
    pts.push({ x, y: ty, z: tz, rgb: dark ? [0.15, 0.55, 0.9] : [0.95, 0.85, 0.2], r: (side / (n - 1)) * 0.7 });
  }
  return pts;
}
export function ply(count = 4000, side = 10, tiltX = 0) {
  return plyFromPoints(planePoints(count, side, tiltX));
}
// Any list of { x, y, z, rgb, r } points as a .ply (the same layout).
export function plyFromPoints(pts) {
  const props = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
  const head = `ply\nformat binary_little_endian 1.0\ncomment synthetic test splat\nelement vertex ${pts.length}\n${props.map((p) => `property float ${p}`).join('\n')}\nend_header\n`;
  const hb = new TextEncoder().encode(head), out = new Uint8Array(hb.length + pts.length * props.length * 4);
  out.set(hb); const dv = new DataView(out.buffer);
  pts.forEach((p, i) => {
    const row = [p.x, p.y, p.z, (p.rgb[0] - 0.5) / 0.28209, (p.rgb[1] - 0.5) / 0.28209, (p.rgb[2] - 0.5) / 0.28209, 5, Math.log(p.r), Math.log(p.r), Math.log(p.r * 0.2), 1, 0, 0, 0];
    row.forEach((v, k) => dv.setFloat32(hb.length + (i * props.length + k) * 4, v, true));
  });
  return out;
}
export function splat(count = 4000, side = 10, tiltX = 0) {
  const pts = planePoints(count, side, tiltX), out = new Uint8Array(pts.length * 32), dv = new DataView(out.buffer);
  pts.forEach((p, i) => {
    const o = i * 32;
    dv.setFloat32(o, p.x, true); dv.setFloat32(o + 4, p.y, true); dv.setFloat32(o + 8, p.z, true);
    dv.setFloat32(o + 12, p.r, true); dv.setFloat32(o + 16, p.r, true); dv.setFloat32(o + 20, p.r * 0.2, true);
    out[o + 24] = Math.round(p.rgb[0] * 255); out[o + 25] = Math.round(p.rgb[1] * 255); out[o + 26] = Math.round(p.rgb[2] * 255); out[o + 27] = 250;
    out[o + 28] = 255; out[o + 29] = 128; out[o + 30] = 128; out[o + 31] = 128;
  });
  return out;
}
// The .ksplat layout (GaussianSplats3D, not packed): a 4096-byte header, one 1024-byte section header, then 44 bytes a point.
export function ksplat(count = 4000, side = 10) {
  const pts = planePoints(count, side), DATA = 4096 + 1024, out = new Uint8Array(DATA + pts.length * 44), dv = new DataView(out.buffer);
  out[1] = 1;                                                     // version 0.1
  [1, 1, pts.length, pts.length].forEach((v, i) => dv.setUint32(4 + i * 4, v, true));   // sections room, sections, points room, points
  dv.setUint32(4096, pts.length, true); dv.setUint32(4100, pts.length, true);
  pts.forEach((p, i) => {
    const o = DATA + i * 44;
    [p.x, p.y, p.z, p.r, p.r, p.r * 0.2, 1, 0, 0, 0].forEach((v, k) => dv.setFloat32(o + k * 4, v, true));
    out.set([...p.rgb.map((c) => Math.round(c * 255)), 250], o + 40);
  });
  return out;
}
