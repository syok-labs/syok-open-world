/* Lighter distance copies for a level's 3D model ("LOD"): every part with enough triangles is written up to three times, NAME_LOD0 (as it is),
   NAME_LOD1 and NAME_LOD2, the names game engines group by themselves. Pure: the simplifier (meshoptimizer's, MIT, vendored in
   site/vendor/meshoptimizer) is handed in, so nothing here loads anything. Parts that are already light (boxes, planes) stay as they are. */
import { partGeometry } from './glb.mjs';

export const MIN_TRIANGLES = 40;   // below this a copy would save next to nothing
export const LEVELS = [{ keep: 0.5, error: 0.03 }, { keep: 0.2, error: 0.12 }];   // share of triangles aimed for, and the most the shape may move (share of its size)
const SAVES = 0.8;                 // a copy is written only when it has at most this share of the copy before it

// Keeps only the vertices the lighter triangle list still uses.
function compact(g, indices) {
  const map = new Map(), positions = [], normals = [], colours = g.c ? [] : null, out = new Array(indices.length);
  for (let k = 0; k < indices.length; k++) {
    const v = indices[k];
    let n = map.get(v);
    if (n === undefined) {
      n = map.size; map.set(v, n);
      for (let j = 0; j < 3; j++) { positions.push(g.p[v * 3 + j]); normals.push(g.n[v * 3 + j]); colours?.push(g.c[v * 3 + j]); }
    }
    out[k] = n;
  }
  return { positions, normals, indices: out, ...(colours ? { colours } : {}) };
}

// parts: src/glb.mjs parts. simplify: MeshoptSimplifier.simplify. Returns { parts, copied, before, lightest } (triangle counts).
export function lodParts(parts, simplify) {
  const out = [];
  let copied = 0, before = 0, lightest = 0;
  parts.forEach((part, idx) => {
    const g = partGeometry(part, idx), triangles = g.i.length / 3;
    before += triangles;
    const copies = [];
    if (triangles >= MIN_TRIANGLES) {
      const points = Float32Array.from(g.p), full = Uint32Array.from(g.i);
      let last = full.length;
      for (const level of LEVELS) {
        // LockBorder: an open edge stays where it is, so neighbouring pieces of one surface do not come apart
        const [ix] = simplify(full, points, 3, Math.floor((full.length / 3) * level.keep) * 3, level.error, ['LockBorder']);
        if (!ix.length || ix.length > last * SAVES) continue;
        copies.push(compact(g, ix)); last = ix.length;
      }
    }
    lightest += copies.length ? copies.at(-1).indices.length / 3 : triangles;
    if (!copies.length) { out.push(part); return; }
    copied++;
    const name = String(part.id ?? `${part.kind}_${idx}`);
    out.push({ ...part, id: `${name}_LOD0` });
    const { position, rotation, scale, color, metallic, roughness } = part;
    const same = Object.fromEntries(Object.entries({ position, rotation, scale, color, metallic, roughness }).filter(([, v]) => v !== undefined));
    copies.forEach((c, n) => out.push({ ...same, ...c, id: `${name}_LOD${n + 1}`, kind: 'trimesh' }));
  });
  return { parts: out, copied, before, lightest };
}
