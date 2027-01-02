// The ready-made 3D parts of the building fronts (balconies, air conditioners, awnings, shop fronts ...): reads site/editor/fronts/parts.json and
// parts.bin, which tools/fronts/make-kit.mjs makes. Pure: the caller fetches the two files.
//
//   decodeKit(json, arrayBuffer) -> Map name -> { box: [[x,y,z], [x,y,z]], sizes: { full: size, light? } }
//     size = { solid?, glass?, glow?, leaf? }, each { positions: Float32Array, normals: Float32Array, colours: Uint8Array, indices: Uint16Array }
//   Space: x to the right as seen from the street, y up, z out of the wall towards the street, metres, each part's own origin.
//   colours holds 4 bytes a corner: red, green, blue in LINEAR light (0..255, what a three.js colour attribute takes, normalized) and a
//   fourth byte that is NOT see-through-ness: high 4 bits metalness 0..15, low 4 bits roughness 0..15. Soft shading is already in the colour.
//   glass is to be drawn see-through (about 0.3), glow without light or shade (lamps); solid and leaf are opaque. All faces are one-sided.
//   `light` (about 300 triangles at most, for 10 m and more) is only there for the often repeated parts; use sizes.light ?? sizes.full.

export const KIT_UNIT = 0.0005;   // metres for one step of a stored position
export const KIT_GROUPS = ['solid', 'glass', 'glow', 'leaf'];
const SIZES = ['full', 'light'];

const bad = (what) => { throw new Error(`front parts: ${what}`); };
const span = (s, what) => {
  if (!Array.isArray(s) || s.length !== 2 || !s.every((n) => Number.isInteger(n) && n >= 0)) bad(`${what} is not an [offset, count] pair`);
  return s;
};

function group(g, buffer, what) {
  const [at, n] = span(g?.v, `${what}, corners`), [from, count] = span(g?.i, `${what}, triangles`);
  if (at % 2 || from % 2) bad(`${what}: an offset is odd`);
  if (!n || at + n * 13 > buffer.byteLength) bad(`${what}: the corners run past the end of the file`);
  if (!count || count % 3 || from + count * 2 > buffer.byteLength) bad(`${what}: the triangles are cut off or run past the end of the file`);
  const raw = new Int16Array(buffer, at, n * 3), nrm = new Int8Array(buffer, at + n * 6, n * 3);
  const positions = Float32Array.from(raw, (v) => v * KIT_UNIT), normals = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i += 3) {
    const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]);
    if (!l) bad(`${what}: corner ${i / 3} has no direction`);
    normals[i] = nrm[i] / l; normals[i + 1] = nrm[i + 1] / l; normals[i + 2] = nrm[i + 2] / l;
  }
  const colours = new Uint8Array(buffer.slice(at + n * 9, at + n * 13));
  const indices = new Uint16Array(buffer.slice(from, from + count * 2));
  for (const i of indices) if (i >= n) bad(`${what}: a triangle points at corner ${i} of ${n}`);
  return { positions, normals, colours, indices };
}

export function decodeKit(json, buffer) {
  if (json?.v !== 1) bad('this is not a version 1 parts file');
  if (!(buffer instanceof ArrayBuffer)) bad('the data is not an ArrayBuffer');
  if (!json.parts || typeof json.parts !== 'object') bad('the list of parts is missing');
  const out = new Map();
  for (const [name, p] of Object.entries(json.parts)) {
    if (!Array.isArray(p?.box) || p.box.length !== 2 || !p.box.every((c) => Array.isArray(c) && c.length === 3 && c.every(Number.isFinite))) bad(`${name}: no box`);
    if (!p.sizes?.full) bad(`${name}: no full size`);
    const sizes = {};
    for (const size of SIZES) {
      if (!p.sizes[size]) continue;
      const groups = p.sizes[size].groups ?? {};
      for (const g of Object.keys(groups)) if (!KIT_GROUPS.includes(g)) bad(`${name}: unknown group ${g}`);
      sizes[size] = {};
      for (const g of KIT_GROUPS) if (groups[g]) sizes[size][g] = group(groups[g], buffer, `${name} ${size} ${g}`);
      if (!Object.keys(sizes[size]).length) bad(`${name} ${size}: empty`);
    }
    out.set(name, { box: p.box.map((c) => [...c]), sizes });
  }
  return out;
}
