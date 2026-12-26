// Three more trees: blossom, autumn and bare winter. Hidden kinds (src/kinds.mjs registers them), so no prompt and no picker count grows.
// These are their plain shapes: what Picture quality off, the Plain look and every export show. The detailed shapes are in ./treeshapes.mjs.
// Each stays inside the same space as the ordinary tree of the same height and crown: the trunk, then a crown from 0.35 x height up.
const P = (name, min, def, max) => ({ name, min, default: def, max });
const WOOD = '#8a5a33', DEAD = '#7a6a5c';
export const BLOSSOM_COLOURS = Object.freeze(['#f2a7c3', '#f7f0ee']);          // pink, white
export const AUTUMN_COLOURS = Object.freeze(['#b8402a', '#d97a22', '#d9ac2b']); // red, orange, yellow

const trunk = (h, to, colour) => ({ shape: 'cylinder', size: [Math.max(0.2, h * 0.06), to, Math.max(0.2, h * 0.06)], offset: [0, to / 2, 0], colour });
const crown = (h, r, colour) => ({ shape: 'sphere', size: [r * 2, r * 2, r * 2], offset: [0, h * 0.35 + r, 0], colour, loose: 'top', hinge: [0, h * 0.35, 0] });
const limb = (w, h, d, x, y, z) => ({ shape: 'box', size: [w, h, d], offset: [x, y + h / 2, z], colour: DEAD });

export const TREE_KINDS = Object.freeze([
  { name: 'blossom_tree', description: 'Blossom tree in flower: colour 0 pink, 1 white.', params: [P('height', 2, 5, 20), P('crownRadius', 0.5, 2.5, 8), P('colour', 0, 0, 1)],
    build: (p) => [trunk(p.height, p.height * 0.35, WOOD), crown(p.height, p.crownRadius, BLOSSOM_COLOURS[Math.round(p.colour)])] },
  { name: 'autumn_tree', description: 'Autumn tree: colour 0 red, 1 orange, 2 yellow.', params: [P('height', 1, 6, 30), P('crownRadius', 0.5, 2, 10), P('colour', 0, 1, 2)],
    build: (p) => [trunk(p.height, p.height * 0.35, WOOD), crown(p.height, p.crownRadius, AUTUMN_COLOURS[Math.round(p.colour)])] },
  { name: 'bare_tree', description: 'Bare winter tree with no leaves.', params: [P('height', 1, 6, 30), P('crownRadius', 0.5, 2, 10)],
    build: (p) => { const h = p.height, r = p.crownRadius, t = h * 0.35, d = Math.max(0.08, h * 0.02);
      return [trunk(h, t + r, DEAD), limb(d, r, d, 0, t + r, 0),
        limb(r * 2, d, d, 0, t + r * 0.6, 0), limb(d, d, r * 1.6, 0, t + r, 0),
        limb(d, r * 0.7, d, -r + d / 2, t + r * 0.6, 0), limb(d, r * 0.7, d, r - d / 2, t + r * 0.6, 0),
        limb(d, r * 0.55, d, 0, t + r, r * 0.8 - d / 2), limb(d, r * 0.55, d, 0, t + r, -r * 0.8 + d / 2)]; } },
].map((k) => Object.freeze(k)));
export const TREE_KIND_NAMES = Object.freeze(TREE_KINDS.map((k) => k.name));
