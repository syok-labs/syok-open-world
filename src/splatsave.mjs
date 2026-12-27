// Saving a captured place (pure code). The renderer's own converter (Spark transcodeSpz) moves, turns, sizes and crops the points and writes .spz;
// it leaves the colour that changes with the viewing angle (spherical harmonics) as it was, so after a turn that part is turned here. A .ply is
// written from the same .spz bytes, so both files hold the same points at .spz precision (positions to 1/4096 of a unit, colour in 256 steps).
export const SAVE_FORMATS = ['spz', 'ply'];
export const savedName = (fileName, format) => `${String(fileName).replace(/\.(ply|splat|spz|ksplat)$/i, '').replace(/[^\w .-]/g, '_').slice(0, 80) || 'captured'}-saved.${format}`;

const SH_DIMS = [0, 3, 8, 15];
// The colour basis splat files use, band by band, for a unit direction.
export const BANDS = [
  (x, y, z) => [-0.48860251 * y, 0.48860251 * z, -0.48860251 * x],
  (x, y, z) => [1.09254843 * x * y, -1.09254843 * y * z, 0.31539157 * (3 * z * z - 1), -1.09254843 * x * z, 0.54627421 * (x * x - y * y)],
  (x, y, z) => [-0.59004359 * y * (3 * x * x - y * y), 2.89061144 * x * y * z, -0.45704579 * y * (5 * z * z - 1), 0.37317633 * z * (5 * z * z - 3),
    -0.45704579 * x * (5 * z * z - 1), 1.44530572 * z * (x * x - y * y), -0.59004359 * x * (x * x - 3 * y * y)],
];
// [x, y, z] turned by the quaternion [x, y, z, w].
export function turnBy([qx, qy, qz, qw], [x, y, z]) {
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  return [x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx];
}
export const isTurned = (q) => Math.abs(Math.abs(q[3]) - 1) > 1e-6;
function solve(A, B) {   // Gauss-Jordan: X with A X = B
  const n = A.length, m = A.map((r, i) => [...r, ...B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let k = m[c].length - 1; k >= c; k--) m[c][k] /= m[c][c];
    for (let r = 0; r < n; r++) if (r !== c) { const f = m[r][c]; for (let k = c; k < m[r].length; k++) m[r][k] -= f * m[c][k]; }
  }
  return m.map((r) => r.slice(n));
}
// For one band, the matrix M with: (turned colour numbers) = M (colour numbers), so that the turned splat shows from a turned direction what it
// showed before. Fitted over 64 directions spread on a sphere; the fit is exact, because turning keeps a band within itself.
export function bandMatrix(q, band) {
  const back = [-q[0], -q[1], -q[2], q[3]], A = [], B = [];
  for (let i = 0; i < 64; i++) {
    const z = 1 - (2 * i + 1) / 64, r = Math.sqrt(1 - z * z), a = i * 2.399963229728653, d = [r * Math.cos(a), r * Math.sin(a), z];
    A.push(BANDS[band](...d)); B.push(BANDS[band](...turnBy(back, d)));
  }
  const n = A[0].length, sum = (X, Y) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => X.reduce((s, row, k) => s + row[i] * Y[k][j], 0)));
  return solve(sum(A, A), sum(A, B));
}

// The parts of an unzipped .spz (version 2: the one asked for when saving).
export function readSpz(raw) {
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (raw.length < 16 || dv.getUint32(0, true) !== 0x5053474e || dv.getUint32(4, true) !== 2) throw new Error('The converter gave a file this page cannot read back.');
  const count = dv.getUint32(8, true), degree = raw[12], fraction = raw[13], dim = SH_DIMS[degree];
  if (dim === undefined) throw new Error('This colour detail level cannot be saved.');
  const at = { positions: 16, alphas: 16 + count * 9, colours: 16 + count * 10, scales: 16 + count * 13, turns: 16 + count * 16, sh: 16 + count * 19 };
  if (raw.length < at.sh + count * dim * 3) throw new Error('The converted file is cut off.');
  return { count, degree, dim, fraction, at };
}
// Turns the angle-dependent colour of every point, in place.
export function turnColours(raw, q) {
  const { count, degree, dim, at } = readSpz(raw);
  if (!degree || !isTurned(q)) return raw;
  const bands = Array.from({ length: degree }, (_, i) => bandMatrix(q, i)), old = new Float64Array(15);
  for (let p = 0; p < count; p++) for (let c = 0; c < 3; c++) {
    const base = at.sh + p * dim * 3 + c;
    let first = 0;
    for (const M of bands) {
      const n = M.length;
      for (let i = 0; i < n; i++) old[i] = (raw[base + (first + i) * 3] - 128) / 128;
      for (let i = 0; i < n; i++) { let v = 0; for (let j = 0; j < n; j++) v += M[i][j] * old[j]; raw[base + (first + i) * 3] = Math.max(0, Math.min(255, Math.round(v * 128 + 128))); }
      first += n;
    }
  }
  return raw;
}
// The same points as a binary .ply in the layout splat trainers write.
export function spzToPly(raw) {
  const { count, dim, fraction, at } = readSpz(raw), unit = 1 / (1 << fraction);
  const names = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', ...Array.from({ length: dim * 3 }, (_, i) => `f_rest_${i}`), 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
  const head = new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\ncomment saved by Syok Open World\nelement vertex ${count}\n${names.map((n) => `property float ${n}`).join('\n')}\nend_header\n`);
  const out = new Uint8Array(head.length + count * names.length * 4); out.set(head);
  const dv = new DataView(out.buffer); let o = head.length;
  const put = (v) => { dv.setFloat32(o, v, true); o += 4; };
  for (let p = 0; p < count; p++) {
    for (let k = 0; k < 3; k++) {
      const i = at.positions + p * 9 + k * 3, v = raw[i] | (raw[i + 1] << 8) | (raw[i + 2] << 16);
      put((v & 0x800000 ? v - 0x1000000 : v) * unit);
    }
    for (let k = 0; k < 3; k++) put((raw[at.colours + p * 3 + k] / 255 - 0.5) / 0.15);
    for (let c = 0; c < 3; c++) for (let j = 0; j < dim; j++) put((raw[at.sh + p * dim * 3 + j * 3 + c] - 128) / 128);
    const a = Math.max(1 / 510, Math.min(1 - 1 / 510, raw[at.alphas + p] / 255));
    put(Math.log(a / (1 - a)));
    for (let k = 0; k < 3; k++) put(raw[at.scales + p * 3 + k] / 16 - 10);
    const [x, y, z] = [0, 1, 2].map((k) => raw[at.turns + p * 3 + k] / 127.5 - 1);
    put(Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z))); put(x); put(y); put(z);
  }
  return out;
}
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
export const unzip = (bytes) => through(bytes, new DecompressionStream('gzip'));
export const zip = (bytes) => through(bytes, new CompressionStream('gzip'));

const mul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
const NO_TURN = [0, 0, 0, 1];
// convert: Spark's transcodeSpz. view: how the Splat Viewer shows it, { quaternion, crop: {min,max} or null }, or null.
// place: how the world holds it, { quaternion, scale, position }, or null. The crop box is the viewer's, so it is cut in the viewer's own frame
// first; the world's turn, size and place go on after that. Returns the bytes of the new file and how many points it holds.
export async function makeSaved(convert, { bytes, fileName, to, view = null, place = null }) {
  if (!SAVE_FORMATS.includes(to)) throw new Error('Save as .spz or .ply.');
  const first = view?.quaternion ?? NO_TURN;
  const passes = [];
  if (view) passes.push({ transform: { quaternion: first, scale: 1, translate: [0, 0, 0] }, clipXyz: view.crop ?? undefined });
  if (place) passes.push({ transform: { quaternion: mul(place.quaternion, [-first[0], -first[1], -first[2], first[3]]), scale: place.scale, translate: [...place.position] } });
  if (!passes.length) passes.push({ transform: { quaternion: NO_TURN, scale: 1, translate: [0, 0, 0] } });
  let data = bytes, name = fileName;
  for (const { transform, clipXyz } of passes) {
    ({ fileBytes: data } = await convert({ inputs: [{ fileBytes: data, pathOrUrl: name, transform }], clipXyz, version: 2, opacityThreshold: 0 }));
    name = 'pass.spz';
  }
  const raw = await unzip(data), { count } = readSpz(raw);
  if (!count) throw new Error('The crop box leaves no points, so nothing was saved.');
  turnColours(raw, place?.quaternion ?? first);
  return { count, bytes: to === 'ply' ? spzToPly(raw) : await zip(raw) };
}
