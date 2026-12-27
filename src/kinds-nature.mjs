// Hidden kinds for the nature templates (src/templates/nature.mjs) and for jungle and camp scenes. Same shapes and definition format as src/kinds.mjs, which registers them.
// Hidden: valid in add_item, templates, the scene and the GLB, but NOT in KINDS, so the words prompt does not grow. Every part is above the ground and inside BOUND.
const P = (name, min, def, max) => ({ name, min, default: def, max });
const C = { wood: '#8a5a33', stone: '#8d9096', dark: '#3b3f45', leaf: '#3f7d3a', water: '#3a78b5', white: '#f2f2f2', red: '#c0392b', yellow: '#e8c547', metal: '#6c7a89', blue: '#2e5fa8', cane: '#7fa348', cactus: '#4f8a4a', bark: '#5a4330', deep: '#2f6030', moss: '#7fa348', cut: '#c49a6c', char: '#23262b', flame: '#c0392b', pink: '#f2a7c3' };
const clampN = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const part = (shape, size, offset, colour) => ({ shape, size, offset, colour });
const box = (w, h, d, x, y, z, c) => part('box', [w, h, d], [x, y + h / 2, z], c);          // y = bottom
const cyl = (dia, h, x, y, z, c) => part('cylinder', [dia, h, dia], [x, y + h / 2, z], c);
const cone = (dia, h, x, y, z, c) => part('cone', [dia, h, dia], [x, y + h / 2, z], c);
const oval = (w, h, d, x, y, z, c) => part('sphere', [w, h, d], [x, y + h / 2, z], c);

export const NATURE_KINDS = Object.freeze([
  { name: 'sea_water', description: 'Flat sheet of open water, wider than a pond.', params: [P('width', 4, 40, 120), P('depth', 4, 30, 120)],
    build: (p) => [box(p.width, 0.1, p.depth, 0, 0, 0, C.water)] },
  { name: 'palm_tree', description: 'Palm tree: leaning trunk and a crown of broad leaves.', params: [P('height', 3, 6, 14)],
    build: (p) => { const h = p.height, lean = h * 0.05, parts = [];
      for (let i = 0; i < 8; i++) parts.push(cyl(0.46 - i * 0.025, h / 8 + 0.04, (lean * i * i) / 49, (h * i) / 8, 0, C.wood));
      const x = lean, r = h * 0.38;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) parts.push(oval(dx ? r : r * 0.3, 0.25, dz ? r : r * 0.3, x + (dx * r) / 2, h - 0.15, (dz * r) / 2, C.leaf));
      for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) parts.push(oval(r * 0.42, 0.22, r * 0.42, x + dx * r * 0.28, h - 0.05, dz * r * 0.28, C.cane));
      parts.push(oval(0.6, 0.5, 0.6, x, h - 0.2, 0, C.leaf));
      for (let i = 8; i < parts.length; i++) parts[i] = { ...parts[i], loose: 'top', hinge: [x, h - 0.2, 0] };   // the leaves may bend in the wind (src/sway.mjs)
      return parts; } },
  { name: 'beach_umbrella', description: 'Beach umbrella on a pole with a coloured shade and a towel under it.', params: [P('radius', 0.6, 1.3, 2.5), P('colourIndex', 0, 0, 2)],
    build: (p) => { const c = [C.red, C.blue, C.yellow][Math.round(p.colourIndex)];
      return [cyl(0.08, 2.1, 0, 0, 0, C.white), cone(p.radius * 2, 0.55, 0, 1.8, 0, c), oval(0.14, 0.14, 0.14, 0, 2.3, 0, C.white), box(0.8, 0.04, 1.7, p.radius * 0.7, 0, 0.2, c)]; } },
  { name: 'cactus', description: 'Tall cactus with two arms.', params: [P('height', 1, 3, 7)],
    build: (p) => { const h = p.height, w = h * 0.16, a = h * 0.22;
      return [cyl(w, h, 0, 0, 0, C.cactus), oval(w, w, w, 0, h - w / 2, 0, C.cactus),
        box(a, w * 0.7, w * 0.7, a / 2, h * 0.42, 0, C.cactus), cyl(w * 0.7, h * 0.3, a, h * 0.42, 0, C.cactus),
        box(a, w * 0.7, w * 0.7, -a / 2, h * 0.55, 0, C.cactus), cyl(w * 0.7, h * 0.25, -a, h * 0.55, 0, C.cactus)]; } },
  { name: 'stalagmite', description: 'Cluster of three pointed rock spikes for caves.', params: [P('height', 0.5, 2, 6)],
    build: (p) => { const h = p.height;
      return [cone(h * 0.55, h, 0, 0, 0, C.stone), cone(h * 0.35, h * 0.6, h * 0.35, 0, h * 0.15, C.stone), cone(h * 0.3, h * 0.45, -h * 0.3, 0, -h * 0.2, C.dark)]; } },
  { name: 'bamboo_clump', description: 'Clump of tall thin bamboo canes with leaf tufts.', params: [P('height', 2, 6, 12)],
    build: (p) => { const h = p.height, parts = [];
      for (const [x, z, k] of [[0, 0, 1], [0.45, 0.2, 0.85], [-0.4, 0.3, 0.92], [0.2, -0.45, 0.78], [-0.3, -0.3, 0.88], [0.65, -0.2, 0.7], [-0.65, -0.05, 0.75]]) {
        parts.push(cyl(0.14, h * k, x, 0, z, C.cane), oval(0.9, 0.35, 0.5, x + 0.2, h * k - 0.35, z, C.leaf), oval(0.5, 0.25, 0.8, x, h * k * 0.75, z + 0.25, C.leaf)); }
      return parts; } },
  { name: 'rail_track', description: 'Narrow rail track along x on wooden sleepers.', params: [P('length', 2, 10, 60)],
    build: (p) => { const n = Math.max(2, Math.round(p.length / 0.9)), parts = [];
      for (let i = 0; i < n; i++) parts.push(box(0.25, 0.08, 1.6, -p.length / 2 + ((i + 0.5) * p.length) / n, 0, 0, C.wood));
      parts.push(box(p.length, 0.1, 0.1, 0, 0.08, 0.5, C.metal), box(p.length, 0.1, 0.1, 0, 0.08, -0.5, C.metal));
      return parts; } },
  // ---------- the forest floor and a camp, for jungle scenes ----------
  { name: 'jungle_tree', description: 'Tall rainforest tree: a long bare trunk on buttress roots, with the crown high up.', params: [P('height', 10, 30, 50), P('crownRadius', 2, 6, 14)],
    build: (p) => { const h = p.height, r = p.crownRadius, k = Math.min(r, h * 0.35), t = clampN(h * 0.035, 0.4, 1.6), top = h - k * 1.3, parts = [cyl(t, top + k * 0.3, 0, 0, 0, C.bark)];   // k: how deep the crown is
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) parts.push(box(dx ? t * 1.6 : t * 0.3, t * 1.8, dz ? t * 1.6 : t * 0.3, dx * t * 0.9, 0, dz * t * 0.9, C.bark));
      const crown = [oval(r * 2, k * 1.1, r * 2, 0, top, 0, C.leaf), oval(r * 1.3, k * 0.8, r * 1.3, r * 0.3, top + k * 0.5, -r * 0.2, C.deep), oval(r * 1.2, k * 0.7, r * 1.2, -r * 0.3, top - k * 0.2, r * 0.25, C.deep)];
      return [...parts, ...crown.map((c) => ({ ...c, loose: 'top', hinge: [0, top, 0] }))]; } },
  { name: 'log', description: 'Fallen log lying along x. moss 1 gives it a green top.', params: [P('length', 0.6, 3, 20), P('diameter', 0.15, 0.4, 2), P('moss', 0, 0, 1)],
    build: (p) => { const l = p.length, d = p.diameter, parts = [box(l, d, d * 0.8, 0, 0, 0, C.bark), box(l * 0.98, d * 0.8, d, 0, d * 0.1, 0, C.bark)];
      if (Math.round(p.moss)) parts.push(box(l * 0.9, d * 0.12, d * 0.7, 0, d, 0, C.moss));
      return parts; } },
  { name: 'tree_stump', description: 'Cut tree stump with a flat top and root flares.', params: [P('radius', 0.15, 0.5, 2), P('height', 0.2, 1, 3)],
    build: (p) => { const r = p.radius, h = p.height;
      return [cyl(r * 2, h, 0, 0, 0, C.bark), cyl(r * 1.7, 0.04, 0, h, 0, C.cut), box(r * 3, h * 0.25, r * 0.5, 0, 0, 0, C.bark), box(r * 0.5, h * 0.25, r * 3, 0, 0, 0, C.bark)]; } },
  { name: 'campfire', description: 'Camp fire: a ring of stones around crossed sticks. lit 1 adds the flame.', params: [P('radius', 0.3, 0.6, 1.5), P('lit', 0, 1, 1)],
    build: (p) => { const r = p.radius, s = r * 0.42, parts = [];
      for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; parts.push(oval(s, s * 0.7, s, Math.cos(a) * r, 0, Math.sin(a) * r, i % 2 ? C.stone : C.dark)); }
      parts.push(box(r * 1.3, r * 0.14, r * 0.14, 0, 0.02, 0, C.char), box(r * 0.14, r * 0.14, r * 1.3, 0, 0.06, 0, C.char));
      if (Math.round(p.lit)) parts.push(cone(r * 0.7, r * 1.1, 0, 0.1, 0, C.flame), cone(r * 0.4, r * 0.7, r * 0.12, 0.1, r * 0.1, C.yellow));
      return parts; } },
  { name: 'fern', description: 'Low fern or ground plant: a tuft of broad fronds.', params: [P('radius', 0.2, 0.6, 2)],
    build: (p) => { const r = p.radius, parts = [oval(r * 0.7, r * 0.7, r * 0.7, 0, 0, 0, C.deep)];
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) parts.push(oval(dx ? r : r * 0.35, r * 0.3, dz ? r : r * 0.35, dx * r * 0.5, r * 0.35, dz * r * 0.5, C.leaf));
      return parts.map((c, i) => (i ? { ...c, loose: 'top', hinge: [0, r * 0.3, 0] } : c)); } },
  { name: 'stream', description: 'Narrow running water along x with stones on both banks.', params: [P('length', 4, 16, 60), P('width', 1, 2, 8)],
    build: (p) => { const L = p.length, half = p.width / 2, parts = [box(L, 0.1, p.width, 0, 0, 0, C.water)];
      const n = Math.min(60, Math.max(3, Math.round(L / 1.1)));
      for (const side of [-1, 1]) for (let i = 0; i < n; i++) {
        const k = (i * 7 + (side > 0 ? 3 : 0)) % 5, size = 0.28 + k * 0.035, x = -L / 2 + ((i + 0.5) * L) / n;
        parts.push(oval(size * 1.5, size * 0.75, size, clampN(x + (k - 2) * 0.06, -L / 2 + size, L / 2 - size), 0, side * (half - size / 2), k % 2 ? C.stone : C.dark));
      }
      return parts; } },
  { name: 'lily_pads', description: 'A patch of round lily pads with a few pink flowers, for a pond.', params: [P('radius', 0.3, 1.2, 4)],
    build: (p) => { const R = p.radius, parts = [], n = Math.round(clampN(4 + R * 7, 5, 30));
      for (let i = 0; i < n; i++) {
        const a = i * 2.399963, d = R * 0.82 * Math.sqrt((i + 0.4) / n), size = Math.min(R * 0.36, 0.34 + ((i * 3) % 4) * 0.05);
        const x = Math.cos(a) * d, z = Math.sin(a) * d;
        parts.push(cyl(size, 0.025, x, 0.13 + (i % 3) * 0.004, z, i % 3 ? C.leaf : C.moss));
        if (i % 5 === 2) parts.push(oval(size * 0.45, size * 0.3, size * 0.45, x, 0.15, z, C.pink), oval(size * 0.14, size * 0.14, size * 0.14, x, 0.15 + size * 0.24, z, C.yellow));
      }
      return parts; } },
].map((k) => Object.freeze(k)));
export const NATURE_KIND_NAMES = Object.freeze(NATURE_KINDS.map((k) => k.name));
// For the shot checks (src/shotchecks.mjs): a camera inside these is a mistake; the others are flat or open and may be passed over or under.
export const NATURE_SOLID_KINDS = Object.freeze(['palm_tree', 'cactus', 'stalagmite', 'bamboo_clump', 'jungle_tree', 'log', 'tree_stump']);
