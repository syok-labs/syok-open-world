/* Mesh Maker and Splat Viewer, pure part: reads splat centre points and their colours (.ply/.splat through splatproxy, .spz here), fills
   cells of a cube grid and turns the filled cells into a surface, coloured corner by corner from the points. No DOM, no three.js, no network.
   WHAT THIS IS: a surface around the places where the splat's points sit. It is not a photo-real mesh, it has no picture texture,
   and it has been checked only on synthetic point clouds. */
import { readCentres, MAX_READ, MIN_ALPHA, MIN_USED } from './splatproxy.mjs';

export const TARGETS = {
  interior: { text: 'Interior space', inward: true, largestOnly: false },
  exterior: { text: 'Exterior space', inward: false, largestOnly: false },
  object: { text: 'Object', inward: false, largestOnly: true },
};
export const MAX_DIM = 65536;            // cells along one side; keeps every cell number a safe whole number
export const MAX_QUADS = 250_000;        // faces; measured in Node on the build machine: 311,000 faces took 0.25 s to build and 0.14 s to write (37 MB .glb), 618,000 took 0.5 s and 74 MB, too big to hand someone
export const MAX_VERTICES = MAX_QUADS * 4;
export const MAX_SMOOTH = 10;
const SPZ_MAGIC = 0x5053474e;
const refuse = (message) => ({ ok: false, message });
const fmt = (n) => n.toLocaleString('en-US');

/* ---- .spz: gzip of a 16-byte header, then all positions, then all opacities (versions 1 to 3). Only that prefix is unzipped. ---- */
async function unzipUpTo(bytes, want) {
  const ds = new DecompressionStream('gzip'), w = ds.writable.getWriter();
  w.write(bytes).catch(() => {}); w.close().catch(() => {});
  const r = ds.readable.getReader(), parts = [];
  let got = 0;
  try {
    while (got < want) {
      const { value, done } = await r.read();
      if (done) break;
      parts.push(value); got += value.length;
    }
  } catch { /* a damaged tail shows up as too few bytes below */ }
  r.cancel().catch(() => {});
  const out = new Uint8Array(Math.min(got, want));
  let o = 0;
  for (const p of parts) { const take = Math.min(p.length, out.length - o); out.set(p.subarray(0, take), o); o += take; if (o === out.length) break; }
  return out;
}
const half = (h) => { const e = (h >> 10) & 31, m = h & 1023, s = h & 0x8000 ? -1 : 1; return e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15); };

export async function readSpzCentres(bytes) {
  try {
    if (typeof DecompressionStream === 'undefined') return refuse('This browser cannot unzip .spz files. Use a .ply or .splat.');
    const head = await unzipUpTo(bytes, 16);
    if (head.length < 16) return refuse('The .spz header could not be read.');
    const hv = new DataView(head.buffer);
    if (hv.getUint32(0, true) !== SPZ_MAGIC) return refuse('This is not an .spz file.');
    const version = hv.getUint32(4, true), count = hv.getUint32(8, true), bits = head[13];
    if (version < 1 || version > 3) return refuse(`The points of a version ${version} .spz cannot be read here. Use a .ply or .splat.`);
    if (count > 3_000_000) return refuse('The file has too many points.');
    const size = version === 1 ? 6 : 9, need = 16 + count * (size + 1);
    const raw = await unzipUpTo(bytes, need + count * 3);   // the colours follow the opacities
    const colours = raw.length >= need + count * 3 ? new Uint8Array(Math.ceil(count / Math.max(1, Math.ceil(count / MAX_READ))) * 3) : null;
    if (raw.length < need) return refuse('The .spz file is cut off or damaged.');
    const every = Math.max(1, Math.ceil(count / MAX_READ)), out = new Float32Array(Math.ceil(count / every) * 3), div = 2 ** bits;
    const dv = new DataView(raw.buffer), alphaAt = 16 + count * size;
    let n = 0, dropped = 0;
    for (let i = 0; i < count; i += every) {
      if (!(raw[alphaAt + i] / 255 >= MIN_ALPHA)) { dropped++; continue; }
      const o = 16 + i * size;
      for (let k = 0; k < 3; k++) {
        if (version === 1) out[n * 3 + k] = half(dv.getUint16(o + k * 2, true));
        else { let v = raw[o + k * 3] | (raw[o + k * 3 + 1] << 8) | (raw[o + k * 3 + 2] << 16); if (v & 0x800000) v -= 0x1000000; out[n * 3 + k] = v / div; }
      }
      // a stored colour byte b is the first spherical-harmonic term (b / 255 - 0.5) / 0.15
      if (colours) for (let k = 0; k < 3; k++) colours[n * 3 + k] = Math.max(0, Math.min(255, Math.round((0.5 + 0.28209479 * ((raw[16 + count * (size + 1) + i * 3 + k] / 255 - 0.5) / 0.15)) * 255)));
      if (Number.isFinite(out[n * 3]) && Number.isFinite(out[n * 3 + 1]) && Number.isFinite(out[n * 3 + 2])) n++; else dropped++;
    }
    if (n < MIN_USED) return refuse(`Only ${n} usable points could be read (after ignoring faint blobs); at least ${MIN_USED} are needed.`);
    return { ok: true, centres: out.slice(0, n * 3), ...(colours ? { colours: colours.slice(0, n * 3) } : {}), total: count, read: n, sampleEvery: every, dropped };
  } catch (e) { return refuse(`Could not read the points: ${e?.message ?? e}`); }
}

/* One entry for all three formats. format is what inspectSplat reported. */
export async function readSplatCentres({ fileName, bytes, format }) {
  return format === 'spz' ? readSpzCentres(bytes) : readCentres({ fileName, bytes, format });
}

/* Turns a file's points upside down (half a turn about x): many photo-trained splats have y pointing down. */
export function flipCentres(centres) {
  const out = Float32Array.from(centres);
  for (let i = 0; i < out.length; i += 3) { out[i + 1] = -out[i + 1]; out[i + 2] = -out[i + 2]; }
  return out;
}

/* Smallest box holding the points. trim (0 to 0.5) leaves out that share at each end of each axis, so a few far points do not decide the view. */
export function boundsOf(centres, trim = 0) {
  const n = centres.length / 3, min = [0, 0, 0], max = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = centres[i * 3 + k];
    a.sort();
    min[k] = a[Math.floor(trim * (n - 1))]; max[k] = a[Math.ceil((1 - trim) * (n - 1))];
  }
  return { min, max };
}

/* A box inside `bounds`, each side given as shares 0..1: { x: [from, to], y: [...], z: [...] }. */
export function boxFromShares(bounds, shares) {
  const min = [0, 0, 0], max = [0, 0, 0];
  ['x', 'y', 'z'].forEach((key, k) => {
    const [a, b] = shares?.[key] ?? [0, 1], lo = Math.max(0, Math.min(a, b)), hi = Math.min(1, Math.max(a, b)), d = bounds.max[k] - bounds.min[k];
    min[k] = lo === 0 ? bounds.min[k] : bounds.min[k] + d * lo; max[k] = hi === 1 ? bounds.max[k] : bounds.min[k] + d * hi;
  });
  return { min, max };
}

/* A round starting cell size: about 1/48 of the longest side of the box holding the middle 98% of the points. */
export function suggestCell(centres) {
  const { min, max } = boundsOf(centres, 0.01);
  const want = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 48;
  if (!(want > 0)) return 0.25;
  const p = 10 ** Math.floor(Math.log10(want)), m = want / p;
  return Number(((m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p).toPrecision(3));
}

/* Which cells hold at least minPoints points. box: { min, max } (points outside are ignored); left out = all points. */
export function voxelise(centres, { cell, minPoints = 1, box, colours } = {}) {
  if (!(Number.isFinite(cell) && cell > 0)) return refuse('The cell size must be a positive number.');
  if (!(Number.isInteger(minPoints) && minPoints >= 1)) return refuse('Points per cell must be a whole number, 1 or more.');
  if (!centres?.length) return refuse('There are no points to mesh.');
  const area = box ?? boundsOf(centres), origin = area.min, dims = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    dims[k] = Math.max(1, Math.ceil((area.max[k] - area.min[k]) / cell - 1e-6));
    if (dims[k] > MAX_DIM) return refuse(`That cell size is too small for this area (${fmt(dims[k])} cells along one side; the limit is ${fmt(MAX_DIM)}). Use a larger cell or choose a smaller area.`);
  }
  const [nx, ny, nz] = dims, counts = new Map(), eps = cell * 1e-4, tint = colours?.length === centres.length ? new Map() : null;
  let used = 0;
  for (let i = 0; i < centres.length; i += 3) {
    const x = centres[i], y = centres[i + 1], z = centres[i + 2];
    if (x < area.min[0] - eps || x > area.max[0] + eps || y < area.min[1] - eps || y > area.max[1] + eps || z < area.min[2] - eps || z > area.max[2] + eps) continue;
    const a = Math.min(nx - 1, Math.max(0, Math.floor((x - origin[0]) / cell))), b = Math.min(ny - 1, Math.max(0, Math.floor((y - origin[1]) / cell))), c = Math.min(nz - 1, Math.max(0, Math.floor((z - origin[2]) / cell)));
    const key = a + nx * (b + ny * c);
    counts.set(key, (counts.get(key) ?? 0) + 1); used++;
    if (tint) { const t = tint.get(key) ?? [0, 0, 0, 0]; t[0] += colours[i]; t[1] += colours[i + 1]; t[2] += colours[i + 2]; t[3]++; tint.set(key, t); }
  }
  const solid = new Set();
  for (const [key, n] of counts) if (n >= minPoints) solid.add(key);
  return { ok: true, solid, dims, origin: [...origin], cell, used, ...(tint ? { tint } : {}) };
}

const DIRS = [ /* step, then the four corners anticlockwise seen from the empty side */
  [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]], [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
  [[0, 1, 0], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
  [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [[0, 0, -1], [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]],
];
const split = (key, nx, ny) => { const a = key % nx, r = (key - a) / nx, b = r % ny; return [a, b, (r - b) / ny]; };
function neighbour(key, a, b, c, d, dims) {
  const [nx, ny, nz] = dims, x = a + d[0], y = b + d[1], z = c + d[2];
  return x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz ? -1 : x + nx * (y + ny * z);
}

/* The largest group of filled cells that touch face to face. */
export function largestPart(solid, dims) {
  const seen = new Set();
  let best = [];
  for (const start of solid) {
    if (seen.has(start)) continue;
    const part = [start];
    seen.add(start);
    for (let h = 0; h < part.length; h++) {
      const key = part[h], [a, b, c] = split(key, dims[0], dims[1]);
      for (const [d] of DIRS) {
        const n = neighbour(key, a, b, c, d, dims);
        if (n >= 0 && solid.has(n) && !seen.has(n)) { seen.add(n); part.push(n); }
      }
    }
    if (part.length > best.length) best = part;
  }
  return new Set(best);
}

/* Faces between a filled and an empty cell only. inward turns every face the other way (for rooms).
   smooth = 0 keeps sharp blocks (four own corners per face); smooth > 0 moves shared corners toward their neighbours that many times. */
export function surface({ solid, dims, origin, cell, tint }, { inward = false, smooth = 0, maxQuads = MAX_QUADS } = {}) {
  const faces = [];
  for (const key of solid) {
    const [a, b, c] = split(key, dims[0], dims[1]);
    for (let f = 0; f < 6; f++) {
      const n = neighbour(key, a, b, c, DIRS[f][0], dims);
      if (n < 0 || !solid.has(n)) faces.push(a, b, c, f);
    }
    if (faces.length / 4 > maxQuads) return refuse(`This would make more than ${fmt(maxQuads)} faces (${fmt(maxQuads * 4)} vertices), too many for the browser. Use a larger cell, more points per cell, or a smaller area.`);
  }
  const quads = faces.length / 4;
  if (!quads) return refuse('No cell holds enough points, so there is no surface. Lower the points per cell or use a larger cell.');
  const vx = dims[0] + 1, vy = dims[1] + 1, ids = new Map(), verts = [], corner = new Int32Array(quads * 4);
  for (let q = 0; q < quads; q++) {
    const [a, b, c, f] = [faces[q * 4], faces[q * 4 + 1], faces[q * 4 + 2], faces[q * 4 + 3]];
    for (let k = 0; k < 4; k++) {
      const o = DIRS[f][1][inward ? (4 - k) % 4 : k], x = a + o[0], y = b + o[1], z = c + o[2], key = x + vx * (y + vy * z);
      let id = ids.get(key);
      if (id === undefined) { id = verts.length / 3; ids.set(key, id); verts.push(origin[0] + x * cell, origin[1] + y * cell, origin[2] + z * cell); }
      corner[q * 4 + k] = id;
    }
  }
  // the colour of a corner: the average of the cells whose faces meet there, so colours blend from cell to cell (0 to 1, as on a screen)
  let shade = null;
  if (tint) {
    const sum = new Float64Array(verts.length), num = new Uint32Array(verts.length / 3);
    for (let q = 0; q < quads; q++) {
      const t = tint.get(faces[q * 4] + dims[0] * (faces[q * 4 + 1] + dims[1] * faces[q * 4 + 2]));
      for (let k = 0; k < 4; k++) { const v = corner[q * 4 + k]; for (let j = 0; j < 3; j++) sum[v * 3 + j] += t[j] / t[3] / 255; num[v]++; }
    }
    shade = Array.from(sum, (s, i) => s / num[(i / 3) | 0]);
  }
  let positions, normals, colours = null;
  const indices = new Array(quads * 6), passes = Math.max(0, Math.min(MAX_SMOOTH, Math.trunc(smooth) || 0));
  if (!passes) {
    positions = new Array(quads * 12); normals = new Array(quads * 12);
    const sign = inward ? -1 : 1;
    if (shade) colours = new Array(quads * 12);
    for (let q = 0; q < quads; q++) {
      const d = DIRS[faces[q * 4 + 3]][0];
      for (let k = 0; k < 4; k++) {
        const o = q * 12 + k * 3, v = corner[q * 4 + k] * 3;
        for (let j = 0; j < 3; j++) { positions[o + j] = verts[v + j]; normals[o + j] = d[j] * sign || 0; if (shade) colours[o + j] = shade[v + j]; }
      }
      const b = q * 4;
      indices[q * 6] = b; indices[q * 6 + 1] = b + 1; indices[q * 6 + 2] = b + 2; indices[q * 6 + 3] = b; indices[q * 6 + 4] = b + 2; indices[q * 6 + 5] = b + 3;
    }
  } else {
    const count = verts.length / 3;
    let cur = Float64Array.from(verts);
    for (let p = 0; p < passes; p++) {
      const sum = new Float64Array(count * 3), num = new Uint16Array(count);
      for (let q = 0; q < quads; q++) for (let k = 0; k < 4; k++) {
        const a = corner[q * 4 + k], b = corner[q * 4 + ((k + 1) % 4)];
        for (let j = 0; j < 3; j++) { sum[a * 3 + j] += cur[b * 3 + j]; sum[b * 3 + j] += cur[a * 3 + j]; }
        num[a]++; num[b]++;
      }
      const next = new Float64Array(count * 3);
      for (let v = 0; v < count; v++) for (let j = 0; j < 3; j++) next[v * 3 + j] = (cur[v * 3 + j] + sum[v * 3 + j] / num[v]) / 2;
      cur = next;
    }
    positions = Array.from(cur);
    colours = shade;
    const n = new Float64Array(count * 3);
    for (let q = 0; q < quads; q++) {
      const [a, b, c, d] = [corner[q * 4], corner[q * 4 + 1], corner[q * 4 + 2], corner[q * 4 + 3]];
      indices[q * 6] = a; indices[q * 6 + 1] = b; indices[q * 6 + 2] = c; indices[q * 6 + 3] = a; indices[q * 6 + 4] = c; indices[q * 6 + 5] = d;
      /* face direction from its two diagonals */
      const u = [0, 1, 2].map((j) => cur[c * 3 + j] - cur[a * 3 + j]), w = [0, 1, 2].map((j) => cur[d * 3 + j] - cur[b * 3 + j]);
      const f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      for (const v of [a, b, c, d]) for (let j = 0; j < 3; j++) n[v * 3 + j] += f[j];
    }
    normals = new Array(count * 3);
    for (let v = 0; v < count; v++) {
      const len = Math.hypot(n[v * 3], n[v * 3 + 1], n[v * 3 + 2]);
      for (let j = 0; j < 3; j++) normals[v * 3 + j] = len > 1e-12 ? n[v * 3 + j] / len : j === 1 ? 1 : 0;
    }
  }
  return { ok: true, positions, normals, ...(colours ? { colours } : {}), indices, quads, triangles: quads * 2, vertices: positions.length / 3 };
}

/* The whole job: points to surface. Returns { ok, positions, normals, indices, quads, triangles, vertices, stats } or a refusal. Never throws. */
export function buildMesh(centres, { target = 'interior', cell, minPoints = 2, smooth = 0, box, maxQuads, colours } = {}) {
  try {
    const kind = TARGETS[target];
    if (!kind) return refuse('Choose what you are meshing.');
    const grid = voxelise(centres, { cell, minPoints, box, colours });
    if (!grid.ok) return grid;
    const solidAll = grid.solid.size;
    if (kind.largestOnly && solidAll) {
      if (solidAll > 1_000_000) return refuse('Too many filled cells. Use a larger cell.');
      grid.solid = largestPart(grid.solid, grid.dims);
    }
    const mesh = surface(grid, { inward: kind.inward, smooth, maxQuads });
    if (!mesh.ok) return mesh;
    return { ...mesh, stats: { target, cell, minPoints, smooth, used: grid.used, dims: grid.dims, solid: grid.solid.size, left: solidAll - grid.solid.size } };
  } catch (e) { return refuse(`Could not make the mesh: ${e?.message ?? e}`); }
}

/* The scene handed to src/glb.mjs, with the source note that travels inside the file. The shape is named "mesh-col": Godot reads "-col" as
   "make a collision shape from this mesh too" (the same naming as the Godot level export, src/godotexport.mjs), and other tools show it as it is. */
export function meshScene(mesh, fileName) {
  const name = String(fileName ?? 'splat').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120);
  const what = mesh.colours ? 'a surface from splat point positions, coloured from the points' : 'a surface from splat point positions';
  return {
    name: 'mesh',
    credits: [`Made with Syok Open World Mesh Maker from ${name}: ${what}, not a photo-real mesh. The rights to the source splat still apply.`],
    parts: [{ id: 'mesh-col', kind: 'trimesh', positions: mesh.positions, normals: mesh.normals, indices: mesh.indices, ...(mesh.colours ? { colours: mesh.colours, color: '#ffffff' } : { color: '#b9b7ae' }), roughness: 0.9 }],
  };
}
