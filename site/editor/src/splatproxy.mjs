// Collision proxy for a captured splat (Phase 6, pure part): reads the splat's CENTRE points from a .ply or .splat file and turns them into a coarse
// ground height grid (a "heightgrid" item, the same kind terrain.mjs makes) that the existing level export (src/levelexport.mjs) already writes as a
// ground heightfield collider and a walkable area. No DOM, no three.js, no network.
// WHAT THIS IS: a rough ground-height guess from where the splat's blobs sit. It is NOT the .collision.glb the plan gets from splat-transform, it has no
// walls, ceilings or overhangs (one height per cell), and it has been checked only on synthetic point clouds (docs/phase6-captured-places.md has the measured error).
// Stated caps: at most MAX_READ points are read from a file (every k-th point when a file has more, so the proxy comes from a thinned sample),
// the grid is at most MAX_PROXY_SIZE points per side, heights are rounded to 1 cm and must lie within -100..100 m (the terrain rule), so a 129 x 129 grid
// is the largest (about 17,000 heights, a world file of roughly 100 KB; a share link may be too big then and says so).
// Order of use: level the splat first (src/splatlevel.mjs), because the heights are measured in the world's y-up frame with the item's rotation, scale and position applied.
import { parsePlyHeader, parseSplatSize, MAX_POINTS } from './splatlayer.mjs';
import { toWorld } from './splatlevel.mjs';
import { validateTerrain, TERRAIN_ID, TERRAIN_KIND, MATERIALS } from './terrain.mjs';
const MIN_HEIGHT = -100, MAX_HEIGHT = 100;   // a captured place is a room or a street: ground further than this from its origin means a wrong level or scale (the terrain itself allows mountains)

export const MAX_READ = 200_000;        // points read from a file (a thinned sample above this)
export const MAX_PROXY_SIZE = 129;      // grid points per side (the terrain item allows 513; a world file with that many heights would be far too big to save or share)
export const CELL_CHOICES = [0.1, 0.25, 0.5, 1, 2, 4];   // metres, offered by the panel; any positive cell is accepted
export const MIN_USED = 100;            // fewer points than this inside the grid is not a place
export const MODES = { top: { percentile: 0.9, text: 'top surface (outdoor ground, floors you stand on from above)' }, floor: { percentile: 0.1, text: 'lowest surface (rooms: ignores ceilings and things hanging above the floor)' } };
export const MIN_ALPHA = 0.1;           // blobs fainter than this are ignored (floaters); an .spz or a splat with all blobs fainter is refused
export const BOUND_LOW = 0.005, BOUND_HIGH = 0.995;   // the grid covers the middle 99% of points along x and z, so a few far floaters do not stretch it
export const EDGE = 0.5;                // slope units (tan of an angle): a change of slope across one cell bigger than this is treated as an edge, not a slope
export const FILL_RINGS = 4;            // an empty cell takes the average of the nearest filled cells within this many cells; farther ones take the median height and are counted as unknown
const PLY_SIZES = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
const refuse = (message) => ({ ok: false, message });
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round2 = (v) => { const x = Math.round(v * 100) / 100; return x === 0 ? 0 : x; };

// Property offsets of a .ply's vertex element (the header was already accepted by parsePlyHeader).
function plyLayout(bytes, headerBytes) {
  const text = new TextDecoder('latin1').decode(bytes.subarray(0, headerBytes));
  const props = []; let off = 0, inVertex = false, done = false;
  for (const l of text.split(/\r?\n/).map((x) => x.trim())) {
    const p = l.split(/\s+/);
    if (p[0] === 'element') { if (done) break; inVertex = p[1] === 'vertex'; done = inVertex || done; continue; }
    if (p[0] === 'property' && inVertex) { props.push({ type: p[1], name: p[2], offset: off }); off += PLY_SIZES[p[1]] ?? 0; }
  }
  return props;
}

// bytes: the whole file (Uint8Array). Returns { ok, centres: Float32Array (x,y,z,...), total, read, sampleEvery, dropped } or a refusal. Never throws.
// .spz is not read here (it would need the full unzip and fixed-point decode); the caller says so in plain words.
export function readCentres({ fileName, bytes, format }) {
  try {
    if (!(bytes instanceof Uint8Array) || !bytes.length) return refuse('The file is empty.');
    if (format === 'spz') return refuse('.spz files are not read for the collision proxy (the points are compressed). Use a .ply or .splat.');
    let count, stride, base, ox, oy, oz, alpha = null, tint = null;   // tint: where a point's own colour is
    if (format === 'ply') {
      const h = parsePlyHeader(bytes.subarray(0, Math.min(bytes.length, 64 * 1024)), bytes.length);
      if (!h.ok) return h;
      const props = plyLayout(bytes, h.headerBytes), at = (n) => props.find((p) => p.name === n);
      const x = at('x'), y = at('y'), z = at('z'), op = at('opacity');
      if (![x, y, z].every((p) => p && (p.type === 'float' || p.type === 'float32'))) return refuse('The point positions (x, y, z) must be 32-bit floats to be read.');
      count = h.count; stride = h.stride; base = h.headerBytes; ox = x.offset; oy = y.offset; oz = z.offset;
      if (op && (op.type === 'float' || op.type === 'float32')) alpha = { offset: op.offset, logit: true };
      const dc = ['f_dc_0', 'f_dc_1', 'f_dc_2'].map(at), plain = ['red', 'green', 'blue'].map(at);
      if (dc.every((p) => p && (p.type === 'float' || p.type === 'float32'))) tint = { at: dc.map((p) => p.offset), sh: true };
      else if (plain.every((p) => p && (p.type === 'uchar' || p.type === 'uint8'))) tint = { at: plain.map((p) => p.offset), sh: false };
    } else if (format === 'splat') {
      const h = parseSplatSize(bytes.length);
      if (!h.ok) return h;
      count = h.count; stride = 32; base = 0; ox = 0; oy = 4; oz = 8; alpha = { offset: 27, logit: false }; tint = { at: [24, 25, 26], sh: false };
    } else return refuse('Only .ply and .splat files are read for the collision proxy.');
    if (count > MAX_POINTS) return refuse('The file has too many points.');
    const every = Math.max(1, Math.ceil(count / MAX_READ)), out = new Float32Array(Math.min(count, MAX_READ + 1) * 3);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const colours = tint ? new Uint8Array(out.length) : null;
    let n = 0, dropped = 0;
    for (let i = 0; i < count; i += every) {
      const o = base + i * stride;
      if (alpha) {
        const a = alpha.logit ? 1 / (1 + Math.exp(-dv.getFloat32(o + alpha.offset, true))) : bytes[o + alpha.offset] / 255;
        if (!(a >= MIN_ALPHA)) { dropped++; continue; }
      }
      const x = dv.getFloat32(o + ox, true), y = dv.getFloat32(o + oy, true), z = dv.getFloat32(o + oz, true);
      if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) { dropped++; continue; }
      out[n * 3] = x; out[n * 3 + 1] = y; out[n * 3 + 2] = z;
      // sh: the colour is stored as the first spherical-harmonic term; 0.28209 is its constant
      if (tint) for (let k = 0; k < 3; k++) colours[n * 3 + k] = tint.sh ? Math.max(0, Math.min(255, Math.round((0.5 + 0.28209479 * dv.getFloat32(o + tint.at[k], true)) * 255) || 0)) : bytes[o + tint.at[k]];
      n++;
    }
    if (n < MIN_USED) return refuse(`Only ${n} usable points could be read (after ignoring faint blobs); at least ${MIN_USED} are needed.`);
    return { ok: true, centres: out.slice(0, n * 3), ...(colours ? { colours: colours.slice(0, n * 3) } : {}), total: count, read: n, sampleEvery: every, dropped };
  } catch (e) { return refuse(`Could not read the points: ${e?.message ?? e}`); }
}

const pct = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))];

// centres: Float32Array (x,y,z,...) in the file's own coordinates. item: the splat item (rotation, scale, position, levelled...).
// opts: { cell (metres, default 0.5), mode ('top' | 'floor'), bounds?: [x0, z0, x1, z1] in world metres (default: the middle 99% of the points) }
// Returns { ok, terrain, stats } or a refusal. The terrain is a heightgrid item with id "terrain", label "captured", position [x, 0, z] of its corner and a `proxy` note.
export function buildProxy({ centres, item, cell = 0.5, mode = 'top', bounds, fileName } = {}) {
  try {
    if (!centres || centres.length < MIN_USED * 3 || centres.length % 3 !== 0) return refuse('There are not enough readable points for a collision proxy.');
    if (!item || !isNum(item.scale) || item.scale <= 0 || !Array.isArray(item.position)) return refuse('There is no captured place to build a proxy for.');
    if (!item.levelled) return refuse('Level the ground first (the proxy measures heights upward from the ground, so the place must be levelled).');
    if (!MODES[mode]) return refuse('Mode must be "top" or "floor".');
    if (!(isNum(cell) && cell > 0 && cell <= 100)) return refuse('The cell size must be a positive number of metres, at most 100.');
    const n = centres.length / 3, wx = new Float64Array(n), wy = new Float64Array(n), wz = new Float64Array(n);
    for (let i = 0; i < n; i++) { const w = toWorld(item, [centres[i * 3], centres[i * 3 + 1], centres[i * 3 + 2]]); wx[i] = w[0]; wy[i] = w[1]; wz[i] = w[2]; }
    let x0, z0, x1, z1;
    if (bounds) {
      if (!(Array.isArray(bounds) && bounds.length === 4 && bounds.every(isNum) && bounds[2] > bounds[0] && bounds[3] > bounds[1])) return refuse('bounds must be [x0, z0, x1, z1] with x1 > x0 and z1 > z0.');
      [x0, z0, x1, z1] = bounds;
    } else {
      const sx = Float64Array.from(wx).sort(), sz = Float64Array.from(wz).sort();
      x0 = pct(sx, BOUND_LOW); x1 = pct(sx, BOUND_HIGH); z0 = pct(sz, BOUND_LOW); z1 = pct(sz, BOUND_HIGH);
    }
    const side = Math.max(x1 - x0, z1 - z0);
    if (!(side > 0)) return refuse('All the points are on one line or one spot, so there is no ground to measure.');
    const size = Math.max(2, Math.ceil(side / cell - 1e-9) + 1);
    if (size > MAX_PROXY_SIZE) {
      const need = [...CELL_CHOICES, ...[8, 16, 32, 64]].find((c) => Math.ceil(side / c - 1e-9) + 1 <= MAX_PROXY_SIZE);
      return refuse(`The place is ${side.toFixed(1)} m across, which needs ${size} points per side at a cell of ${cell} m; the most allowed is ${MAX_PROXY_SIZE}. Use a cell of ${need ?? 'more than 64'} m or larger.`);
    }
    const ox = (x0 + x1) / 2 - ((size - 1) * cell) / 2, oz = (z0 + z1) / 2 - ((size - 1) * cell) / 2;
    const bins = Array.from({ length: size * size }, () => []);
    let used = 0, outside = 0;
    for (let i = 0; i < n; i++) {
      const gi = Math.round((wx[i] - ox) / cell), gj = Math.round((wz[i] - oz) / cell);   // nearest grid point: a grid point owns the square of one cell around it
      if (gi < 0 || gj < 0 || gi >= size || gj >= size) { outside++; continue; }
      bins[gj * size + gi].push(i); used++;
    }
    if (used < MIN_USED) return refuse(`Only ${used} points fall inside the grid; at least ${MIN_USED} are needed.`);
    const q = MODES[mode].percentile;
    // Pass 1: the plain percentile of the heights in each cell. On a slope this is biased (the 90th percentile of a tilted cell sits above its middle).
    // Pass 2: the slope between neighbouring cells (at most 45 degrees) is used to bring every point to the height it would have at the grid point, then the percentile is taken again.
    const pass = (grad) => {
      const h = new Float64Array(size * size).fill(NaN);
      for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const idx = bins[j * size + i]; if (!idx.length) continue;
        const gx = grad ? grad.gx[j * size + i] : 0, gz = grad ? grad.gz[j * size + i] : 0, vx = ox + i * cell, vz = oz + j * cell;
        const v = idx.map((p) => wy[p] - gx * (wx[p] - vx) - gz * (wz[p] - vz)).sort((a, b) => a - b);
        h[j * size + i] = pct(v, q);
      }
      return h;
    };
    // empty cells: average of the nearest filled cells (smallest ring first), else the median of all filled cells (counted as unknown)
    let emptyFilled = 0, unknown = 0;
    const fill = (h, count) => {
      const known = Array.from(h).filter(Number.isFinite).sort((a, b) => a - b), median = known[Math.floor((known.length - 1) / 2)], out = Float64Array.from(h);
      for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        if (Number.isFinite(h[j * size + i])) continue;
        let v = null;
        for (let r = 1; r <= FILL_RINGS && v === null; r++) {
          let sum = 0, c = 0;
          for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
            if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
            const a = i + di, b = j + dj;
            if (a >= 0 && b >= 0 && a < size && b < size && Number.isFinite(h[b * size + a])) { sum += h[b * size + a]; c++; }
          }
          if (c) v = sum / c;
        }
        if (v === null) { v = median; if (count) unknown++; } else if (count) emptyFilled++;
        out[j * size + i] = v;
      }
      return out;
    };
    const h1 = pass(null), f1 = fill(h1, false);
    const gx = new Float64Array(size * size), gz = new Float64Array(size * size);
    // a slope is used only where the ground on both sides of a cell agrees about it (a plane or a gentle curve); at a sharp edge (the slope on one side differs from the other by more than EDGE) it is not applied
    const slope = (back, mid, fwd) => (Math.abs((fwd - mid) - (mid - back)) / cell > EDGE ? 0 : Math.max(-1, Math.min(1, (fwd - back) / (2 * cell))));
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      if (i > 0 && i < size - 1) gx[j * size + i] = slope(f1[j * size + i - 1], f1[j * size + i], f1[j * size + i + 1]);
      if (j > 0 && j < size - 1) gz[j * size + i] = slope(f1[(j - 1) * size + i], f1[j * size + i], f1[(j + 1) * size + i]);
    }
    const h = pass({ gx, gz }), filled = Array.from(h).filter(Number.isFinite).length, out = fill(h, true);
    const heights = Array.from(out, round2);
    if (!heights.every((v) => v >= MIN_HEIGHT && v <= MAX_HEIGHT)) return refuse(`Some ground heights fall outside ${MIN_HEIGHT} to ${MAX_HEIGHT} m. The place is probably not levelled correctly or the scale is wrong; no proxy was made.`);
    const terrain = {
      id: TERRAIN_ID, kind: TERRAIN_KIND, label: 'captured', size, cell, seed: 0, heights, materials: new Array(size * size).fill(0), palette: [...MATERIALS],
      position: [round2(ox), 0, round2(oz)],
      proxy: { fileName: typeof fileName === 'string' ? fileName.slice(0, 120) : item.fileName, mode, cell, points: used, sampled: n, scale: item.scale, rotation: [...(item.rotation ?? [0, 0, 0])], positionY: item.position[1], emptyCells: size * size - filled, filledCells: emptyFilled, unknownCells: unknown },
    };
    const bad = checkProxyTerrain(terrain); if (bad) return refuse(bad);
    const jsonChars = JSON.stringify(terrain).length;
    return { ok: true, terrain, stats: { size, cell, mode, extent: Number(((size - 1) * cell).toFixed(3)), points: n, used, outside, cellsFilled: filled, cellsEmptyFilled: emptyFilled, cellsUnknown: unknown, cells: size * size, jsonChars } };
  } catch (e) { return refuse(`Could not build the collision proxy: ${e?.message ?? e}`); }
}

// The world-file check for a proxy terrain: a valid heightgrid, the proxy label, a small grid, a proxy note.
export function checkProxyTerrain(t) {
  if (!t || typeof t !== 'object') return 'the collision proxy must be an object';
  const bad = validateTerrain(t); if (bad) return `collision proxy: ${bad}`;
  if (t.id !== TERRAIN_ID || t.label !== 'captured') return `collision proxy must have id "${TERRAIN_ID}" and label "captured"`;
  if (t.size > MAX_PROXY_SIZE) return `collision proxy: the grid is at most ${MAX_PROXY_SIZE} points per side`;
  if (!(Array.isArray(t.position) && t.position.length === 3 && t.position.every(isNum))) return 'collision proxy position must be [x, y, z] numbers';
  const p = t.proxy;
  if (!p || typeof p !== 'object' || Array.isArray(p) || typeof p.fileName !== 'string' || !MODES[p.mode] || !isNum(p.cell) || !isNum(p.scale) || !isNum(p.positionY) || !Array.isArray(p.rotation) || p.rotation.length !== 3 || !p.rotation.every(isNum)) return 'collision proxy needs a proxy note (file name, mode, cell, scale, rotation, height)';
  return null;
}

// Is the stored proxy still made from the splat as it is placed now? (scale, rotation and height are what the heights depend on)
export function proxyIsCurrent(terrain, item) {
  const p = terrain?.proxy; if (!p || !item) return false;
  const r = item.rotation ?? [0, 0, 0];
  return p.scale === item.scale && p.positionY === item.position[1] && p.rotation.every((v, i) => v === r[i]) && p.fileName === item.fileName;
}
// Height of the proxy at a world x, z (bilinear on the same triangles the mesh and the level export use); null outside the grid.
export function proxyHeightAt(terrain, x, z) {
  const lx = x - terrain.position[0], lz = z - terrain.position[2], max = (terrain.size - 1) * terrain.cell;
  if (lx < -1e-9 || lz < -1e-9 || lx > max + 1e-9 || lz > max + 1e-9) return null;
  const { size, cell, heights: h } = terrain, cx = Math.min(max, Math.max(0, lx)), cz = Math.min(max, Math.max(0, lz));
  const i = Math.min(size - 2, Math.floor(cx / cell)), j = Math.min(size - 2, Math.floor(cz / cell)), u = cx / cell - i, v = cz / cell - j;
  const a = h[j * size + i], b = h[(j + 1) * size + i], c = h[j * size + i + 1], d = h[(j + 1) * size + i + 1];
  return terrain.position[1] + (u + v <= 1 ? a + (c - a) * u + (b - a) * v : d + (b - d) * (1 - u) + (c - d) * (1 - v));
}
