// The registry of detailed shapes: a helper module registers, for its own kinds, a drawer that makes a finer shape than the plain parts. Pure.
//
//   registerRich(kindOrKinds, { id, build(item, ctx) })
//     item = { id, layer, kind, params (clamped; for the height grid: { size, cell, heights, materials }), material?, position, rotationY, scale }
//     ctx  = { level: 'good'|'best', style, wear: 0..1, seed }         seed = hash of the item's id (seedOf)
//     build returns null (draw the plain parts) or
//       { meshes: [ { positions: Float32Array, normals: Float32Array, indices: Uint32Array,
//                     colors?: Float32Array      rgb per vertex, 0..1 (give surface.colour '#ffffff', the two are multiplied)
//                     uvs?: Float32Array
//                     instances?: Float32Array   16 numbers per copy, column-major, in item space
//                     sway?: Float32Array        per vertex 0..1: how much the wind moves it (the geometry attribute "sway")
//                     surface: SurfaceSpec       (surfaces.mjs)
//                     castShadow?: boolean
//                     finishOnly?: boolean       only light or picture (a glow, a light pattern): left out of the depth pass and "Show original" } ] }
//   Coordinates are in the item's own space: origin at the item's position, +Y up, before its turn and scale. The drawing code places it.
//   build must depend only on id, kind, params, material and ctx (not on position, turn or scale, not on a clock or Math.random): the drawing code
//   keeps what it made while those stay the same.
const drawers = new Map();

// Returns a function that takes the registration back (the earlier drawer of a kind, if any, returns).
export function registerRich(kindOrKinds, drawer) {
  if (!drawer || typeof drawer.build !== 'function') throw new Error('registerRich needs a drawer with build(item, ctx)');
  const before = [].concat(kindOrKinds).map((kind) => { const was = drawers.get(kind); drawers.set(kind, drawer); return [kind, was]; });
  return () => { for (const [kind, was] of before) { if (was) drawers.set(kind, was); else drawers.delete(kind); } };
}

export const richFor = (kind) => drawers.get(kind) ?? null;

// Takes every registration away and returns a function that puts them all back. For tests that need to say exactly what is plugged in.
export function resetRich() {
  const was = new Map(drawers);
  drawers.clear();
  return () => { drawers.clear(); for (const [kind, drawer] of was) drawers.set(kind, drawer); };
}

// A 32-bit number from a text, the same everywhere (FNV-1a).
export function seedOf(id) {
  let h = 0x811c9dc5;
  for (const c of String(id)) h = Math.imul(h ^ c.codePointAt(0), 0x01000193);
  return h >>> 0;
}
