// The film look of the ground and the things that are part of it: it registers the detailed drawing of the height grid (grass, flowers,
// pebbles, stones), of paved patches and raised ground, of the grassy mound and of rocks, and the ground's surfaces. Pure but for the
// surfaces, which get THREE handed in. Nothing here changes where anything is: walking, falling and every export read the plain shapes.
import { registerRich } from './richdraw.mjs';
import { registerSurface } from './surfaces.mjs';
import { groundCover, blockerIndex } from './groundcover.mjs';
import { tuftShape, flowerShape, stoneShape, moundShape, moundTufts, FLOWER_COLOURS } from './groundshapes.mjs';
import { groundSurface, patchSurface, grassSurface } from './groundsurfaces.mjs';
import { GROUND_TONES } from './kinds-urban.mjs';
import { buildKind } from './kinds.mjs';
import { materialFor } from './materials.mjs';
import { colourName, grassShade } from './surfacerules.mjs';

const GRASS = Object.freeze({ colour: '#ffffff', kind: 'grass' });
const STONE = Object.freeze({ colour: '#ffffff', roughness: 0.95, metalness: 0 });
const ROCK = Object.freeze({ ...STONE, texture: 'stone' });   // one rock: the stone pattern and signs of age of surfaces.mjs on top of its own colours
const cover = (shape, instances, surface = GRASS) => ({ ...shape, instances, surface, castShadow: false, finishOnly: true });

// the copies of one flower list shared between the four petal colours, patch by patch
function byColour(m4) {
  const lists = FLOWER_COLOURS.map(() => []);
  for (let o = 0; o < m4.length; o += 16) lists[(Math.floor(m4[o + 12] / 7) * 7 + Math.floor(m4[o + 14] / 7) * 3 >>> 0) % lists.length].push(...m4.subarray(o, o + 16));
  return lists.map((l) => new Float32Array(l));
}

// The height grid: what grows and lies on it. The ground itself is drawn by the seam with the surface of kind 'ground' (below).
export const groundDrawer = {
  id: 'ground-cover',
  build(item, ctx) {
    const { size, cell, heights, materials, keep = [] } = item.params;
    if (item.label === 'captured') return null;
    const terrain = { kind: 'heightgrid', size, cell, heights, materials }, [x, , z] = item.position, end = (size - 1) * cell;
    const hit = blockerIndex(keep, [x, z, x + end, z + end]);
    const made = groundCover({ terrain, origin: item.position, blocked: hit, level: ctx.level, seed: ctx.seed });
    const meshes = [], add = (shape, list, surface) => { if (list.length) meshes.push(cover(shape, list, surface)); };
    add(tuftShape(ctx.level), made.tufts);
    byColour(made.flowers).forEach((list, i) => add(flowerShape(FLOWER_COLOURS[i]), list));
    add(stoneShape({ radius: 0.07, height: 0.07, seed: 11, detail: 0, colour: '#a39a8a' }), made.pebbles, STONE);
    add(stoneShape({ radius: 0.24, height: 0.24, seed: 23, detail: ctx.level === 'best' ? 1 : 0, colour: '#8f8d88' }), made.stones, STONE);
    return meshes.length ? { meshes } : null;
  },
};

// ---- flat patches and blocks ----
const PATCH_OF_TONE = ['lawn', 'paving', 'soil', 'soil', 'paving', 'stain', null, 'stain', 'stain', null];   // water and white paint stay plain
function slab(w, d, y, depth = 0) {
  const quads = [[[-w / 2, y, d / 2], [w / 2, y, d / 2], [w / 2, y, -d / 2], [-w / 2, y, -d / 2], [0, 1, 0]]];
  if (depth) {
    const low = y - depth, x = w / 2, z = d / 2;
    quads.push([[-x, low, z], [x, low, z], [x, y, z], [-x, y, z], [0, 0, 1]], [[x, low, -z], [-x, low, -z], [-x, y, -z], [x, y, -z], [0, 0, -1]],
      [[x, low, z], [x, low, -z], [x, y, -z], [x, y, z], [1, 0, 0]], [[-x, low, -z], [-x, low, z], [-x, y, z], [-x, y, -z], [-1, 0, 0]]);
  }
  return quads;
}
function quadsMesh(quads) {
  const positions = [], normals = [], indices = [];
  quads.forEach(([a, b, c, d, n], i) => { positions.push(...a, ...b, ...c, ...d); normals.push(...n, ...n, ...n, ...n); indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); });
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices) };
}
const patch = (colour, texture) => ({ colour: colourName(colour) === 'grass' ? grassShade(colour) : colour, texture, kind: 'groundpatch' });

export const cityGroundDrawer = {
  id: 'ground-patch',
  build(item) {
    const tone = Math.round(item.params.tone ?? 1), texture = PATCH_OF_TONE[tone];
    if (!texture) return null;
    const part = buildKind('city_ground', item.params)[0], colour = materialFor(item.material)?.colour ?? GROUND_TONES[tone];
    return { meshes: [{ ...quadsMesh(slab(part.size[0], part.size[2], part.offset[1])), surface: patch(colour, texture), castShadow: false }] };
  },
};

export const raisedGroundDrawer = {
  id: 'raised-ground',
  build(item, ctx) {
    const [side, top] = buildKind('raised_ground', item.params), preset = materialFor(item.material)?.colour;
    const tone = Math.round(item.params.tone ?? 0), [w, , d] = top.size, h = item.params.height;
    // sides: the block under the top slab, then the slab's own thin edge and face
    const meshes = [
      { ...quadsMesh(slab(w, d, h - top.size[1], h - top.size[1]).slice(1)), surface: patch(preset ?? side.colour, 'stain'), castShadow: true },
      { ...quadsMesh(slab(w, d, h, top.size[1])), surface: patch(preset ?? (tone === 1 ? GROUND_TONES[0] : top.colour), ['paving', 'lawn', 'soil'][tone] ?? 'stain'), castShadow: true },
    ];
    if (tone === 1 && !preset) {
      // grass on a grass terrace, as on the ground
      const cell = 2, size = Math.min(513, Math.ceil(Math.max(w, d) / cell) + 1);
      const flat = { kind: 'heightgrid', size, cell, heights: new Array(size * size).fill(0), materials: new Array(size * size).fill(0) };
      const made = groundCover({ terrain: flat, blocked: (x, z) => x > w - 0.15 || z > d - 0.15 || x < 0.15 || z < 0.15, level: ctx.level, seed: ctx.seed });
      for (let o = 0; o < made.tufts.length; o += 16) { made.tufts[o + 12] -= w / 2; made.tufts[o + 13] += h; made.tufts[o + 14] -= d / 2; }
      if (made.tufts.length) meshes.push(cover(tuftShape(ctx.level), made.tufts));
    }
    return { meshes };
  },
};

export const hillDrawer = {
  id: 'grassy-mound',
  build(item, ctx) {
    if (materialFor(item.material)) return null;
    const { radius, height } = item.params, mound = moundShape({ radius, height, seed: ctx.seed | 0, level: ctx.level });
    return { meshes: [{ ...mound, surface: { colour: '#ffffff', texture: 'lawn', kind: 'groundpatch' }, castShadow: true },
      cover(tuftShape(ctx.level), moundTufts({ radius, height, seed: ctx.seed | 0, level: ctx.level }))] };
  },
};

export const rockDrawer = {
  id: 'stone',
  build(item, ctx) {
    const { radius, flatten } = item.params, preset = materialFor(item.material);
    const shape = stoneShape({ radius, height: radius * 2 * flatten, seed: ctx.seed | 0, detail: ctx.level === 'best' ? 3 : 2, sink: 0.25, colour: preset?.colour ?? '#9d978c' });
    return { meshes: [{ ...shape, surface: preset ? { colour: '#ffffff', roughness: preset.roughness, metalness: preset.metalness } : ROCK, castShadow: true }] };
  },
};

registerRich('heightgrid', groundDrawer);
registerRich('city_ground', cityGroundDrawer);
registerRich('raised_ground', raisedGroundDrawer);
registerRich('hill_marker', hillDrawer);
registerRich('rock', rockDrawer);
registerSurface('ground', (THREE) => groundSurface(THREE));
registerSurface('groundpatch', (THREE, spec, ctx) => patchSurface(THREE, spec, ctx));
registerSurface('grass', (THREE) => grassSurface(THREE));
