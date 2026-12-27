// Indoor kinds for the room templates (src/templates/indoor.mjs). Hidden like the furniture in kinds.mjs: valid in add_item, the scene, Layout Builder,
// collision boxes and the GLB export, but NOT in KINDS, so the words prompt and the picker counts do not change.
// Local axes as for furniture: the back is at -z, the front at +z. Every part stays above the ground and inside BOUND at any clamped params.
export const INDOOR_KIND_NAMES = Object.freeze(['floor_slab', 'screen', 'wall_board', 'plant_pot', 'goods_shelf', 'stool', 'hospital_bed', 'server_rack', 'barber_chair',
  'bathtub', 'toilet', 'washbasin', 'appliance', 'clothes_rail', 'seat_row', 'curtain', 'treadmill', 'weights_rack', 'ceiling']);
// A camera inside one of these is a mistake (src/shotchecks.mjs). The floor, a screen and a wall board are flat or thin, so they are left out on purpose.
export const INDOOR_SOLID_KINDS = Object.freeze(INDOOR_KIND_NAMES.filter((n) => !['floor_slab', 'screen', 'wall_board', 'ceiling'].includes(n)));

export const CEILING_COLOUR = '#f7f7f4';
const FLOOR_COLOURS = ['#c49a6c', '#999da3', '#c4c4bc', '#4a4d55', '#8e3b3b', '#5a7a9c', '#7a9a70'];
const BOARD_COLOURS = ['#f7f7f4', '#2f5d46', '#2b2d31', '#b9895a'];
const GOODS = [['#c0392b', '#e8c547', '#2e5fa8', '#3f7d3a', '#f2f2f2'], ['#7a2e2e', '#2e4a6b', '#3d6b45', '#b08d57', '#5b4a7a'], ['#2f6b3a', '#7b3f1d', '#9fd3e6', '#5a1f2a', '#c9a227'], ['#c88a45', '#e0b06a', '#a8642f', '#f0d29a', '#8a5a33']];
const CLOTHES = ['#c0392b', '#2e5fa8', '#e8c547', '#3f7d3a', '#f2f2f2', '#3b3f45', '#c77d9b'];

export function registerIndoorKinds({ def, P, part, box, cyl, ball, C }) {
  const add = (name, description, params, build) => def(name, description, params, build, true);

  // A ceiling is one flat face that looks down: a camera in the room sees it, a camera above or outside the room looks straight through it.
  add('ceiling', 'Ceiling of a room: seen from inside, see-through from above.', [P('width', 0.5, 5, 25), P('depth', 0.5, 4, 25)],
    (p) => [{ ...part('plane', [p.width, 0, p.depth], [0, 0, 0], CEILING_COLOUR), ceiling: true }]);

  add('floor_slab', 'Floor, rug, raised platform, post or beam: one slab in a chosen colour.', [P('width', 0.1, 5, 25), P('depth', 0.1, 4, 25), P('height', 0.01, 0.02, 3), P('colour', 0, 0, 6)],
    (p) => [box(p.width, p.height, p.depth, 0, 0, 0, FLOOR_COLOURS[Math.round(p.colour)])]);
  add('screen', 'Computer monitor or television, with or without a stand.', [P('width', 0.3, 0.6, 8), P('height', 0.2, 0.36, 4), P('stand', 0, 1, 1)],
    (p) => { const s = p.stand >= 0.5, y = s ? 0.14 : 0;
      return [...(s ? [box(p.width * 0.35, 0.02, 0.18, 0, 0, 0, C.dark), box(0.06, 0.14, 0.04, 0, 0, -0.03, C.dark)] : []),
        box(p.width, p.height, 0.04, 0, y, 0, C.dark), box(p.width - 0.04, p.height - 0.04, 0.01, 0, y + 0.02, 0.025, C.glass)]; });
  add('wall_board', 'Board that hangs on a wall: whiteboard, blackboard, dark panel or cork board.', [P('width', 0.4, 1.8, 8), P('height', 0.3, 1.1, 3), P('colour', 0, 0, 3)],
    (p) => [box(p.width, p.height, 0.03, 0, 0, 0, C.metal), box(p.width - 0.08, p.height - 0.08, 0.02, 0, 0.04, 0.02, BOARD_COLOURS[Math.round(p.colour)])]);
  add('plant_pot', 'Indoor plant in a pot.', [P('height', 0.3, 1.2, 2.5)],
    (p) => { const h = p.height; return [cyl(h * 0.3, h * 0.28, 0, 0, 0, '#a85a3a'), cyl(0.05, h * 0.3, 0, h * 0.28, 0, C.wood), ball(h * 0.45, 0, h * 0.52, 0, C.leaf), ball(h * 0.25, h * 0.08, h * 0.75, 0, C.grass)]; });
  add('goods_shelf', 'Shelf unit full of goods: packets, books, bottles or bread.', [P('width', 0.6, 2, 6), P('depth', 0.3, 0.45, 1), P('height', 0.6, 1.8, 3), P('goods', 0, 0, 3)],
    (p) => { const style = Math.round(p.goods), cols = GOODS[style], levels = Math.max(2, Math.min(5, Math.round(p.height / 0.45))), gap = p.height / levels;
      const n = Math.max(3, Math.min(10, Math.round(p.width / 0.25))), w = (p.width - 0.1) / n;
      const parts = [box(p.width, p.height, 0.04, 0, 0, -p.depth / 2 + 0.02, C.wood), box(0.04, p.height, p.depth, -p.width / 2 + 0.02, 0, 0, C.wood), box(0.04, p.height, p.depth, p.width / 2 - 0.02, 0, 0, C.wood),
        box(p.width, 0.04, p.depth, 0, p.height - 0.04, 0, C.wood)];
      for (let l = 0; l < levels; l++) { parts.push(box(p.width - 0.08, 0.04, p.depth, 0, l * gap, 0, C.wood));
        for (let i = 0; i < n; i++) { const x = -p.width / 2 + 0.05 + w * (i + 0.5), y = l * gap + 0.04, z = p.depth * 0.08, c = cols[(i + l * 2) % cols.length];
          const h = Math.max(0.05, (gap - 0.08) * [0.85, 0.65, 0.75][(i + l) % 3]), dia = Math.min(w * 0.55, p.depth * 0.5);
          if (style === 2) parts.push(cyl(dia, h * 0.7, x, y, z, c), cyl(dia * 0.4, h * 0.3, x, y + h * 0.7, z, c));          // bottles
          else if (style === 3) parts.push(part('sphere', [w * 0.85, h * 0.6, p.depth * 0.6], [x, y + h * 0.3, z], c));          // loaves
          else parts.push(box(w * 0.8, h, p.depth * 0.6, x, y, z, c)); } }
      return parts; });
  add('stool', 'Tall round stool.', [P('height', 0.4, 0.75, 1)],
    (p) => [cyl(0.36, 0.03, 0, 0, 0, C.dark), cyl(0.07, p.height - 0.11, 0, 0.03, 0, C.metal), cyl(0.36, 0.08, 0, p.height - 0.08, 0, C.red)]);
  add('hospital_bed', 'Hospital bed with rails and a drip stand.', [P('length', 1.9, 2.1, 2.3)],
    (p) => { const L = p.length, parts = [box(0.95, 0.12, L, 0, 0.45, 0, C.metal), box(0.9, 0.14, L - 0.1, 0, 0.57, 0, C.white), box(0.92, 0.05, L * 0.55, 0, 0.71, L * 0.2, '#6fa8c9'),
        box(0.6, 0.09, 0.35, 0, 0.71, -L / 2 + 0.3, C.white), box(0.95, 0.65, 0.05, 0, 0.45, -L / 2 + 0.025, C.metal), box(0.95, 0.35, 0.05, 0, 0.45, L / 2 - 0.025, C.metal)];
      for (const sx of [-1, 1]) { for (const sz of [-1, 1]) parts.push(box(0.07, 0.45, 0.07, sx * 0.4, 0, sz * (L / 2 - 0.1), C.dark)); parts.push(box(0.03, 0.04, L * 0.45, sx * 0.49, 0.86, 0, C.metal), box(0.03, 0.3, 0.03, sx * 0.49, 0.57, 0, C.metal)); }
      parts.push(cyl(0.04, 1.8, 0.62, 0, -L / 2 + 0.15, C.metal), box(0.14, 0.22, 0.05, 0.62, 1.55, -L / 2 + 0.15, C.glass));
      return parts; });
  add('server_rack', 'Server cabinet with rows of lights.', [P('height', 1.2, 2, 2.4)],
    (p) => { const parts = [box(0.62, p.height, 0.9, 0, 0, 0, '#23262b')];
      for (let y = 0.2, i = 0; y < p.height - 0.15; y += 0.2, i++) parts.push(box(0.54, 0.14, 0.01, 0, y, 0.455, C.metal), box(0.05, 0.03, 0.01, -0.18, y + 0.055, 0.465, i % 3 ? '#4fd06a' : '#4aa3ff'), box(0.05, 0.03, 0.01, -0.09, y + 0.055, 0.465, '#4fd06a'));
      return parts; });
  add('barber_chair', 'Barber chair on a round base.', [P('height', 1, 1.2, 1.4)],
    (p) => [cyl(0.6, 0.06, 0, 0, 0, C.metal), cyl(0.14, 0.4, 0, 0.06, 0, C.metal), box(0.56, 0.12, 0.56, 0, 0.46, 0, C.red), box(0.56, p.height - 0.58, 0.12, 0, 0.58, -0.28, C.red),
      box(0.26, 0.14, 0.12, 0, p.height, -0.28, C.dark), box(0.08, 0.06, 0.5, -0.33, 0.72, 0, C.metal), box(0.08, 0.06, 0.5, 0.33, 0.72, 0, C.metal), box(0.4, 0.04, 0.2, 0, 0.18, 0.45, C.metal)]);
  add('bathtub', 'Bathtub filled with water.', [P('length', 1.4, 1.7, 2)],
    (p) => [box(p.length, 0.15, 0.75, 0, 0.05, 0, C.white), box(p.length, 0.4, 0.08, 0, 0.2, -0.335, C.white), box(p.length, 0.4, 0.08, 0, 0.2, 0.335, C.white),
      box(0.08, 0.4, 0.59, -p.length / 2 + 0.04, 0.2, 0, C.white), box(0.08, 0.4, 0.59, p.length / 2 - 0.04, 0.2, 0, C.white), box(p.length - 0.16, 0.25, 0.59, 0, 0.2, 0, C.glass),
      box(0.06, 0.2, 0.06, -p.length / 2 + 0.04, 0.6, 0, C.metal), box(0.1, 0.05, 0.75, -p.length / 2 + 0.2, 0, 0, C.metal), box(0.1, 0.05, 0.75, p.length / 2 - 0.2, 0, 0, C.metal)]);
  add('toilet', 'Toilet with a tank at the back.', [P('height', 0.7, 0.8, 0.9)],
    (p) => [box(0.42, p.height - 0.4, 0.18, 0, 0.4, -0.24, C.white), cyl(0.24, 0.36, 0, 0, 0, C.white), cyl(0.44, 0.08, 0, 0.36, 0.03, C.white), cyl(0.34, 0.02, 0, 0.44, 0.03, C.glass)]);
  add('washbasin', 'Washbasin cabinet with a tap and a mirror above.', [P('width', 0.5, 0.8, 2)],
    (p) => [box(p.width, 0.8, 0.5, 0, 0, 0, C.wood), box(p.width + 0.02, 0.05, 0.52, 0, 0.8, 0, C.white), cyl(0.34, 0.07, 0, 0.85, 0.04, C.white), cyl(0.26, 0.01, 0, 0.92, 0.04, C.glass),
      box(0.04, 0.2, 0.04, 0, 0.85, -0.18, C.metal), box(p.width * 0.8, 0.7, 0.03, 0, 1.15, -0.245, C.glass)]);
  add('appliance', 'Kitchen appliance: 0 fridge, 1 cooker, 2 washing machine.', [P('type', 0, 0, 2)],
    (p) => { const t = Math.round(p.type);
      if (t === 0) return [box(0.7, 1.8, 0.65, 0, 0, 0, C.white), box(0.7, 0.02, 0.01, 0, 1.15, 0.33, C.dark), box(0.04, 0.4, 0.04, 0.25, 1.25, 0.345, C.metal), box(0.04, 0.5, 0.04, 0.25, 0.55, 0.345, C.metal)];
      const parts = [box(0.6, 0.88, 0.6, 0, 0, 0, C.white)];
      if (t === 1) { parts.push(box(0.6, 0.02, 0.6, 0, 0.88, 0, C.dark), box(0.45, 0.4, 0.02, 0, 0.2, 0.3, C.dark));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(cyl(0.18, 0.02, sx * 0.14, 0.9, sz * 0.14, C.metal)); }
      else parts.push(box(0.36, 0.36, 0.02, 0, 0.22, 0.3, C.dark), box(0.26, 0.26, 0.02, 0, 0.27, 0.315, C.glass), box(0.5, 0.1, 0.02, 0, 0.72, 0.3, C.metal));
      return parts; });
  add('clothes_rail', 'Clothes rail with garments on hangers.', [P('length', 0.8, 1.8, 4)],
    (p) => { const n = Math.max(4, Math.min(20, Math.round(p.length / 0.16))), w = (p.length - 0.2) / n;
      const parts = [box(p.length, 0.04, 0.04, 0, 1.55, 0, C.metal), box(0.05, 1.55, 0.05, -p.length / 2 + 0.03, 0, 0, C.metal), box(0.05, 1.55, 0.05, p.length / 2 - 0.03, 0, 0, C.metal),
        box(0.08, 0.05, 0.55, -p.length / 2 + 0.04, 0, 0, C.metal), box(0.08, 0.05, 0.55, p.length / 2 - 0.04, 0, 0, C.metal)];
      for (let i = 0; i < n; i++) parts.push(box(w * 0.6, [0.75, 0.9, 0.65][i % 3], 0.45, -p.length / 2 + 0.1 + w * (i + 0.5), 1.52 - [0.75, 0.9, 0.65][i % 3], 0, CLOTHES[i % CLOTHES.length]));
      return parts; });
  add('seat_row', 'Row of fixed audience seats.', [P('seats', 1, 8, 16), P('colour', 0, 0, 1)],
    (p) => { const n = Math.round(p.seats), W = n * 0.55, c = Math.round(p.colour) ? C.blue : C.red, parts = [];
      for (let i = 0; i < n; i++) { const x = -W / 2 + 0.55 * (i + 0.5); parts.push(box(0.45, 0.1, 0.45, x, 0.38, 0.03, c), box(0.45, 0.55, 0.1, x, 0.42, -0.24, c), box(0.2, 0.38, 0.2, x, 0, 0, C.dark)); }
      for (let i = 0; i <= n; i++) parts.push(box(0.06, 0.06, 0.45, Math.max(-W / 2 + 0.03, Math.min(W / 2 - 0.03, -W / 2 + 0.55 * i)), 0.6, 0, C.dark));
      return parts; });
  add('curtain', 'Curtain that hangs in folds: 0 red stage curtain, 1 pale blue screen.', [P('width', 0.4, 2, 20), P('height', 1, 3, 6), P('colour', 0, 0, 1)],
    (p) => { const n = Math.max(3, Math.min(40, Math.round(p.width / 0.3))), w = p.width / n, [a, b] = Math.round(p.colour) ? ['#a9cbd8', '#bcd9e4'] : ['#b03040', '#8e2430'];
      return Array.from({ length: n }, (_, i) => box(w, p.height, i % 2 ? 0.1 : 0.18, -p.width / 2 + w * (i + 0.5), 0, 0, i % 2 ? b : a)); });
  add('treadmill', 'Running machine with handrails and a small display.', [P('length', 1.5, 1.8, 2.2)],
    (p) => [box(0.75, 0.2, p.length, 0, 0, 0, C.metal), box(0.55, 0.02, p.length - 0.2, 0, 0.2, 0.05, C.dark),
      box(0.05, 1.1, 0.05, -0.34, 0.2, -p.length / 2 + 0.15, C.metal), box(0.05, 1.1, 0.05, 0.34, 0.2, -p.length / 2 + 0.15, C.metal), box(0.73, 0.28, 0.1, 0, 1.2, -p.length / 2 + 0.15, C.dark),
      box(0.05, 0.05, 0.6, -0.34, 1.05, -p.length / 2 + 0.45, C.dark), box(0.05, 0.05, 0.6, 0.34, 1.05, -p.length / 2 + 0.45, C.dark)]);
  add('weights_rack', 'Rack of dumbbells.', [P('length', 1, 2, 3)],
    (p) => { const parts = [box(p.length, 0.05, 0.45, 0, 0.45, 0, C.metal), box(p.length, 0.05, 0.4, 0, 0.8, -0.03, C.metal)];
      for (const sx of [-1, 1]) parts.push(box(0.08, 0.85, 0.45, sx * (p.length / 2 - 0.04), 0, 0, C.dark));
      const n = Math.max(3, Math.round(p.length / 0.35));
      for (const y of [0.5, 0.85]) for (let i = 0; i < n; i++) { const x = -p.length / 2 + 0.1 + ((p.length - 0.2) * (i + 0.5)) / n;
        parts.push(box(0.05, 0.05, 0.16, x, y + 0.04, 0, C.metal), ball(0.14, x, y, 0.13, C.dark), ball(0.14, x, y, -0.13, C.dark)); }
      return parts; });
}
