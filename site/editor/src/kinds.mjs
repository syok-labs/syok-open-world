// Parametric object kinds. Each kind is a pure function: params -> list of primitive parts.
// Part: { shape: 'box'|'cylinder'|'cone'|'sphere'|'plane', size:[x,y,z], offset:[x,y,z], colour:'#rrggbb' }
//  - size is the full extent on each axis (cylinder/cone/sphere: diameter, height, diameter; plane: [w,0,d]).
//  - offset is the CENTRE of the part, relative to the object origin (origin is on the ground, y up).
import { ANIMAL_KINDS } from './kinds-animals.mjs';
// Stated bound for every kind at any clamped params: |x| <= 60, |z| <= 60, 0 <= y <= 80 (units: metres).
import { NATURE_KINDS } from './kinds-nature.mjs';
import { registerIndoorKinds } from './kinds-indoor.mjs';
import { registerPhysicsKinds } from './kinds-physics.mjs';
import { TREE_KINDS } from './kinds-trees.mjs';
export const BOUND = { x: 60, z: 60, yMin: 0, yMax: 80 };
export const SHAPES = ['box', 'cylinder', 'cone', 'sphere', 'plane'];
import { URBAN_KINDS } from './kinds-urban.mjs';

const P = (name, min, def, max) => ({ name, min, default: def, max });
const C = { wall: '#d9c9a8', roof: '#8b3a2f', wood: '#8a5a33', stone: '#8d9096', dark: '#3b3f45', leaf: '#3f7d3a', water: '#3a78b5',
  white: '#f2f2f2', red: '#c0392b', yellow: '#e8c547', metal: '#6c7a89', grass: '#6aa84f', sand: '#d8c690', glass: '#9fd3e6', blue: '#2e5fa8' };
const part = (shape, size, offset, colour) => ({ shape, size, offset, colour });
const box = (w, h, d, x, y, z, c) => part('box', [w, h, d], [x, y + h / 2, z], c);          // y = bottom
const cyl = (dia, h, x, y, z, c) => part('cylinder', [dia, h, dia], [x, y + h / 2, z], c);
const cone = (dia, h, x, y, z, c) => part('cone', [dia, h, dia], [x, y + h / 2, z], c);
const ball = (dia, x, y, z, c) => part('sphere', [dia, dia, dia], [x, y + dia / 2, z], c);
const plane = (w, d, x, y, z, c) => part('plane', [w, 0, d], [x, y, z], c);

export const KINDS = {};
// Furniture kinds (src/interiors.mjs) live in HIDDEN_KINDS: they work everywhere a kind works (add_item, scene, GLB) through kindDef(), but are NOT in KINDS,
// so the words prompt (at its size cap, and tested to list every entry of KINDS) is unchanged.
export const HIDDEN_KINDS = {};
export const kindDef = (name) => KINDS[ALIASES[name] ?? name] ?? HIDDEN_KINDS[name];
function def(name, description, params, build, hidden = false) { (hidden ? HIDDEN_KINDS : KINDS)[name] = { name, description, params, build }; }

def('house', 'Small house with pitched roof, door and two windows.', [P('width', 3, 8, 30), P('depth', 3, 6, 30), P('height', 2, 3, 12), P('roofHeight', 0.5, 2, 8)],
  (p) => [box(p.width, p.height, p.depth, 0, 0, 0, C.wall),
    cone(Math.hypot(p.width, p.depth), p.roofHeight, 0, p.height, 0, C.roof),
    box(Math.min(1.2, p.width / 3), Math.min(2, p.height * 0.8), 0.1, 0, 0, p.depth / 2, C.wood),
    box(0.8, 0.8, 0.1, -p.width / 3, p.height * 0.45, p.depth / 2, C.glass), box(0.8, 0.8, 0.1, p.width / 3, p.height * 0.45, p.depth / 2, C.glass)]);

def('tower', 'Round stone tower with a conical cap.', [P('radius', 1, 3, 12), P('height', 4, 15, 60), P('capHeight', 1, 4, 15)],
  (p) => [cyl(p.radius * 2, p.height, 0, 0, 0, C.stone), cone(p.radius * 2.4, p.capHeight, 0, p.height, 0, C.roof)]);

def('bridge', 'Flat bridge along x with side rails and two piers.', [P('length', 4, 20, 60), P('width', 1, 4, 12), P('height', 0.5, 2, 10)],
  (p) => [box(p.length, 0.4, p.width, 0, p.height, 0, C.stone),
    box(p.length, 0.6, 0.2, 0, p.height + 0.4, p.width / 2 - 0.1, C.wood), box(p.length, 0.6, 0.2, 0, p.height + 0.4, -p.width / 2 + 0.1, C.wood),
    box(1, p.height, p.width, -p.length / 2 + 0.5, 0, 0, C.stone), box(1, p.height, p.width, p.length / 2 - 0.5, 0, 0, C.stone)]);

def('road', 'Flat road strip along x with a centre line.', [P('length', 2, 30, 100), P('width', 1, 5, 20)],
  (p) => [plane(p.length, p.width, 0, 0.02, 0, C.dark), plane(p.length, Math.min(0.2, p.width / 4), 0, 0.04, 0, C.yellow)]);

def('tree', 'Tree: trunk and round or conical crown.', [P('height', 1, 6, 30), P('crownRadius', 0.5, 2, 10), P('conifer', 0, 0, 1)],
  (p) => { const t = p.height * 0.35; return [cyl(Math.max(0.2, p.height * 0.06), t, 0, 0, 0, C.wood),
    // the crown may bend in the wind (src/sway.mjs)
    p.conifer >= 0.5 ? { ...cone(p.crownRadius * 2, p.height - t * 0.6, 0, t * 0.6, 0, C.leaf), loose: 'top', hinge: [0, t * 0.6, 0] } : { ...ball(p.crownRadius * 2, 0, t, 0, C.leaf), loose: 'top', hinge: [0, t, 0] }]; });

def('lighthouse', 'Tapered tower with lamp room and cap.', [P('height', 6, 25, 70), P('radius', 1, 3, 8)],
  (p) => [cone(p.radius * 2, p.height, 0, 0, 0, C.white), cyl(p.radius * 1.2, 1.5, 0, p.height, 0, C.yellow), cone(p.radius * 1.6, 1.5, 0, p.height + 1.5, 0, C.red),
    cyl(p.radius * 2.1, 1, 0, p.height * 0.5, 0, C.red)]);

def('pier', 'Harbour pier along x with posts.', [P('length', 4, 20, 60), P('width', 1, 3, 10), P('height', 0.3, 1, 3)],
  (p) => { const parts = [box(p.length, 0.3, p.width, 0, p.height, 0, C.wood)];
    for (let i = 0; i < 5; i++) { const x = -p.length / 2 + 0.3 + (i * (p.length - 0.6)) / 4;
      parts.push(cyl(0.3, p.height, x, 0, p.width / 2 - 0.2, C.dark), cyl(0.3, p.height, x, 0, -p.width / 2 + 0.2, C.dark)); }
    return parts; });

def('boat', 'Small boat: hull, cabin and mast.', [P('length', 2, 6, 30), P('width', 1, 2, 8), P('mastHeight', 0, 4, 20)],
  (p) => [box(p.length, 0.8, p.width, 0, 0, 0, C.blue), box(p.length * 0.3, 0.8, p.width * 0.7, -p.length * 0.1, 0.8, 0, C.white),
    ...(p.mastHeight > 0.5 ? [cyl(0.15, p.mastHeight, p.length * 0.25, 0.8, 0, C.wood)] : [])]);

def('wall', 'Wall segment along x with a cap.', [P('length', 1, 10, 60), P('height', 0.5, 3, 12), P('thickness', 0.2, 0.6, 3)],
  (p) => [box(p.length, p.height, p.thickness, 0, 0, 0, C.stone), box(p.length, 0.2, p.thickness * 1.2, 0, p.height, 0, C.dark)]);

def('fence', 'Picket fence along x.', [P('length', 1, 8, 40), P('height', 0.4, 1.2, 4), P('posts', 2, 5, 20)],
  (p) => { const n = Math.round(p.posts); const parts = [box(p.length, 0.1, 0.08, 0, p.height * 0.7, 0, C.wood), box(p.length, 0.1, 0.08, 0, p.height * 0.3, 0, C.wood)];
    for (let i = 0; i < n; i++) parts.push(box(0.12, p.height, 0.12, -p.length / 2 + (i * p.length) / (n - 1), 0, 0, C.wood));
    return parts; });

def('lamp_post', 'Street lamp.', [P('height', 1.5, 4, 12)],
  (p) => [cyl(0.15, p.height, 0, 0, 0, C.dark), ball(0.5, 0, p.height, 0, C.yellow)]);

def('bench', 'Park bench.', [P('length', 0.8, 1.6, 4)],
  (p) => [box(p.length, 0.1, 0.5, 0, 0.45, 0, C.wood), box(p.length, 0.5, 0.08, 0, 0.55, -0.25, C.wood), box(0.1, 0.45, 0.45, -p.length / 2 + 0.1, 0, 0, C.dark), box(0.1, 0.45, 0.45, p.length / 2 - 0.1, 0, 0, C.dark)]);

def('car', 'Simple car with four wheels.', [P('length', 2, 4.2, 12), P('width', 1, 1.8, 4), P('bodyColour', 0, 0, 2)],
  (p) => { const col = [C.red, C.blue, C.white][Math.round(p.bodyColour)];
    const parts = [box(p.length, 0.7, p.width, 0, 0.35, 0, col), box(p.length * 0.5, 0.6, p.width * 0.9, -p.length * 0.05, 1.05, 0, C.glass)];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(part('cylinder', [0.7, 0.5, 0.3], [sx * p.length * 0.3, 0.25, sz * p.width / 2], C.dark));   // the wheels reach the ground
    return parts; });

def('rock', 'Boulder.', [P('radius', 0.2, 1, 8), P('flatten', 0.3, 0.7, 1)],
  (p) => [part('sphere', [p.radius * 2, p.radius * 2 * p.flatten, p.radius * 2], [0, p.radius * p.flatten, 0], C.stone)]);

def('hill_marker', 'Low grassy mound marking a hill.', [P('radius', 2, 10, 40), P('height', 0.5, 3, 20)],
  (p) => [part('sphere', [p.radius * 2, p.height, p.radius * 2], [0, p.height / 2, 0], C.grass)]);

def('pond', 'Pond: flat water disc with a stone rim.', [P('radius', 1, 5, 25)],
  (p) => [cyl(p.radius * 2.2, 0.1, 0, 0, 0, C.stone), cyl(p.radius * 2, 0.12, 0, 0, 0, C.water)]);

def('tent', 'Tent: cone with a door flap.', [P('radius', 1, 2, 8), P('height', 1, 2.5, 8)],
  (p) => [cone(p.radius * 2, p.height, 0, 0, 0, C.yellow), box(p.radius * 0.5, p.height * 0.5, 0.05, 0, 0, p.radius * 0.6, C.dark)]);

def('shop', 'Shop with awning and big window.', [P('width', 4, 8, 25), P('depth', 4, 8, 25), P('height', 3, 4, 10)],
  (p) => [box(p.width, p.height, p.depth, 0, 0, 0, C.wall), box(p.width, 0.2, 1.5, 0, p.height * 0.7, p.depth / 2 + 0.75, C.red),
    box(p.width * 0.6, p.height * 0.4, 0.1, 0, 0.5, p.depth / 2, C.glass), box(p.width, 0.3, p.depth, 0, p.height, 0, C.dark)]);

def('warehouse', 'Large warehouse with low roof and big door.', [P('width', 8, 20, 50), P('depth', 8, 14, 50), P('height', 4, 6, 15)],
  (p) => [box(p.width, p.height, p.depth, 0, 0, 0, C.metal), cone(Math.hypot(p.width, p.depth), 1.5, 0, p.height, 0, C.dark), box(Math.min(5, p.width / 2), Math.min(4, p.height * 0.8), 0.1, 0, 0, p.depth / 2, C.dark)]);

def('stairs', 'Staircase rising along z.', [P('steps', 2, 8, 30), P('stepHeight', 0.1, 0.2, 0.5), P('stepDepth', 0.2, 0.3, 1), P('width', 0.6, 1.5, 6)],
  (p) => { const n = Math.round(p.steps); const parts = [];
    for (let i = 0; i < n; i++) parts.push(box(p.width, p.stepHeight * (i + 1), p.stepDepth, 0, 0, i * p.stepDepth, C.stone));
    return parts; });

def('door', 'Door in a frame.', [P('width', 0.6, 1, 4), P('height', 1.5, 2.1, 5)],
  (p) => [box(0.1, p.height, 0.15, -p.width / 2 - 0.05, 0, 0, C.wood), box(0.1, p.height, 0.15, p.width / 2 + 0.05, 0, 0, C.wood),
    box(p.width + 0.2, 0.1, 0.15, 0, p.height, 0, C.wood), box(p.width, p.height, 0.06, 0, 0, 0, C.red)]);

def('window_frame', 'Window with frame and glass.', [P('width', 0.4, 1, 4), P('height', 0.4, 1.2, 4)],
  (p) => [box(p.width + 0.2, p.height + 0.2, 0.1, 0, 0, 0, C.white), box(p.width, p.height, 0.12, 0, 0.1, 0, C.glass)]);

def('roof', 'Pitched roof only.', [P('width', 2, 8, 40), P('depth', 2, 6, 40), P('height', 0.5, 2, 12)],
  (p) => [cone(Math.hypot(p.width, p.depth), p.height, 0, 0, 0, C.roof)]);

def('column', 'Stone column with base and capital.', [P('radius', 0.2, 0.5, 3), P('height', 1, 5, 25)],
  (p) => [box(p.radius * 3, 0.3, p.radius * 3, 0, 0, 0, C.stone), cyl(p.radius * 2, p.height, 0, 0.3, 0, C.white), box(p.radius * 3, 0.3, p.radius * 3, 0, p.height + 0.3, 0, C.stone)]);

def('arch', 'Arch: two pillars and a lintel.', [P('width', 2, 5, 20), P('height', 2, 5, 20), P('thickness', 0.4, 1, 4)],
  (p) => [box(p.thickness, p.height, p.thickness, -p.width / 2, 0, 0, C.stone), box(p.thickness, p.height, p.thickness, p.width / 2, 0, 0, C.stone),
    box(p.width + p.thickness, p.thickness, p.thickness, 0, p.height, 0, C.stone)]);

def('container', 'Shipping container.', [P('length', 3, 12, 20), P('width', 1.5, 2.4, 4), P('height', 1.5, 2.6, 4), P('colourIndex', 0, 0, 2)],
  (p) => [box(p.length, p.height, p.width, 0, 0, 0, [C.red, C.blue, C.yellow][Math.round(p.colourIndex)])]);

def('crane', 'Harbour crane: tower, jib and hook line.', [P('height', 6, 20, 60), P('jibLength', 4, 15, 55)],
  (p) => [box(1.2, p.height, 1.2, 0, 0, 0, C.yellow), box(p.jibLength, 0.8, 0.8, p.jibLength / 2, p.height, 0, C.yellow), box(0.05, p.height * 0.4, 0.05, p.jibLength * 0.9, p.height * 0.6, 0, C.dark)]);

def('sign', 'Sign board on a post.', [P('width', 0.5, 1.5, 6), P('height', 0.3, 0.8, 3), P('postHeight', 0.5, 2, 6)],
  (p) => [cyl(0.12, p.postHeight, 0, 0, 0, C.wood), box(p.width, p.height, 0.08, 0, p.postHeight, 0, C.white)]);

def('flag', 'Flag on a pole.', [P('poleHeight', 2, 6, 25), P('flagWidth', 0.5, 1.5, 6)],
  (p) => [cyl(0.1, p.poleHeight, 0, 0, 0, C.metal), { ...box(p.flagWidth, p.flagWidth * 0.6, 0.03, p.flagWidth / 2 + 0.05, p.poleHeight * 0.75, 0, C.red), loose: 'flag', hinge: [0, p.poleHeight * 0.75, 0] }]);

def('bush', 'Low round bush.', [P('radius', 0.3, 0.8, 4)],
  (p) => [ball(p.radius * 2, 0, 0, 0, C.leaf)]);

// Furniture for src/interiors.mjs. Hidden kinds: valid everywhere (add_item, templates, GLB) but NOT listed in the words prompt (it is at its size cap).
// Local axes: the back is at -z, the front at +z; the footprint is exactly the x and z extent of the parts (test/interiors.test.mjs checks that).
def('bed', 'Bed with headboard at the back (-z).', [P('width', 0.9, 1.6, 2), P('length', 1.8, 2, 2.2), P('height', 0.4, 0.5, 0.7)],
  (p) => [box(p.width, p.height, p.length, 0, 0, 0, C.wood), box(p.width - 0.1, 0.18, p.length - 0.3, 0, p.height, 0.1, C.white), box(p.width, p.height + 0.5, 0.1, 0, 0, -p.length / 2 + 0.05, C.wood)], true);
def('sofa', 'Sofa with back at the rear (-z) and two arms.', [P('width', 1.2, 2, 3.2), P('depth', 0.7, 0.9, 1.2), P('height', 0.7, 0.85, 1)],
  (p) => [box(p.width, 0.4, p.depth, 0, 0, 0, C.blue), box(p.width, p.height - 0.4, 0.2, 0, 0.4, -p.depth / 2 + 0.1, C.blue),
    box(0.2, 0.25, p.depth - 0.2, -p.width / 2 + 0.1, 0.4, 0.1, C.dark), box(0.2, 0.25, p.depth - 0.2, p.width / 2 - 0.1, 0.4, 0.1, C.dark)], true);
def('table', 'Table with four legs (use a low height for a coffee table).', [P('width', 0.6, 1.2, 3), P('depth', 0.5, 0.8, 2), P('height', 0.4, 0.75, 1)],
  (p) => { const parts = [box(p.width, 0.06, p.depth, 0, p.height - 0.06, 0, C.wood)];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(box(0.06, p.height - 0.06, 0.06, sx * (p.width / 2 - 0.05), 0, sz * (p.depth / 2 - 0.05), C.dark));
    return parts; }, true);
def('chair', 'Chair, seat square, back at the rear (-z).', [P('size', 0.35, 0.5, 0.7), P('height', 0.8, 0.9, 1.2)],
  (p) => [box(p.size, 0.06, p.size, 0, 0.42, 0, C.wood), box(p.size, p.height - 0.48, 0.05, 0, 0.48, -p.size / 2 + 0.025, C.wood),
    box(0.05, 0.42, 0.05, -p.size / 2 + 0.025, 0, p.size / 2 - 0.025, C.dark), box(0.05, 0.42, 0.05, p.size / 2 - 0.025, 0, p.size / 2 - 0.025, C.dark),
    box(0.05, 0.42, 0.05, -p.size / 2 + 0.025, 0, -p.size / 2 + 0.025, C.dark), box(0.05, 0.42, 0.05, p.size / 2 - 0.025, 0, -p.size / 2 + 0.025, C.dark)], true);
def('desk', 'Desk with a drawer block on the right.', [P('width', 0.9, 1.4, 2.2), P('depth', 0.5, 0.7, 1), P('height', 0.7, 0.74, 0.8)],
  (p) => [box(p.width, 0.05, p.depth, 0, p.height - 0.05, 0, C.wood), box(0.4, p.height - 0.05, p.depth - 0.05, p.width / 2 - 0.2, 0, 0, C.wood),
    box(0.05, p.height - 0.05, p.depth - 0.05, -p.width / 2 + 0.025, 0, 0, C.dark)], true);
def('shelf', 'Bookshelf or cupboard, front at +z.', [P('width', 0.5, 1, 2), P('depth', 0.25, 0.35, 0.6), P('height', 0.8, 1.8, 2.4)],
  (p) => [box(p.width, p.height, p.depth, 0, 0, 0, C.wood), box(p.width - 0.1, 0.03, 0.02, 0, p.height * 0.33, p.depth / 2 - 0.01, C.dark), box(p.width - 0.1, 0.03, 0.02, 0, p.height * 0.66, p.depth / 2 - 0.01, C.dark)], true);
def('counter', 'Kitchen counter run with a worktop.', [P('length', 0.8, 2.4, 4), P('depth', 0.5, 0.6, 0.8), P('height', 0.8, 0.9, 1)],
  (p) => [box(p.length, p.height - 0.04, p.depth, 0, 0, 0, C.white), box(p.length, 0.04, p.depth, 0, p.height - 0.04, 0, C.dark)], true);

// Scene kinds for the street, square, warehouse and park templates (src/templates.mjs). Hidden like the furniture: valid in add_item, templates, the scene and the GLB,
// but NOT in KINDS, so the words prompt stays under its size cap. Every part stays above the ground and inside BOUND at any clamped params.
def('fountain', 'Fountain: round basin, water, centre pillar and top jet.', [P('radius', 1, 2.5, 6), P('height', 1, 2.5, 5)],
  (p) => [cyl(p.radius * 2, 0.5, 0, 0, 0, C.stone), cyl(p.radius * 2 - 0.4, 0.1, 0, 0.45, 0, C.water), cyl(0.5, p.height, 0, 0.5, 0, C.stone), ball(0.8, 0, p.height + 0.5, 0, C.water)], true);
def('gazebo', 'Gazebo: wooden floor, six columns and a conical roof.', [P('radius', 1.5, 3, 6), P('height', 2.5, 3.2, 5)],
  (p) => { const parts = [cyl(p.radius * 2, 0.2, 0, 0, 0, C.wood)];
    for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; parts.push(cyl(0.2, p.height, Math.cos(a) * (p.radius - 0.3), 0.2, Math.sin(a) * (p.radius - 0.3), C.white)); }
    parts.push(cone(p.radius * 2.4, 1.5, 0, 0.2 + p.height, 0, C.roof));
    return parts; }, true);
def('picnic_table', 'Picnic table with two benches.', [P('length', 1.2, 1.8, 3)],
  (p) => { const parts = [box(p.length, 0.06, 0.8, 0, 0.72, 0, C.wood), box(p.length, 0.06, 0.3, 0, 0.42, 0.65, C.wood), box(p.length, 0.06, 0.3, 0, 0.42, -0.65, C.wood)];
    for (const sx of [-1, 1]) parts.push(box(0.08, 0.72, 1.5, sx * (p.length / 2 - 0.2), 0, 0, C.dark));
    return parts; }, true);
def('bus_stop', 'Bus shelter: glass back, roof, two posts, bench and a stop sign.', [P('length', 2, 3.5, 6), P('height', 2.2, 2.5, 3.2)],
  (p) => [box(p.length, p.height, 0.06, 0, 0, -0.7, C.glass), box(p.length + 0.2, 0.1, 1.6, 0, p.height, 0, C.metal),
    box(0.1, p.height, 0.1, -p.length / 2 + 0.05, 0, 0.6, C.metal), box(0.1, p.height, 0.1, p.length / 2 - 0.05, 0, 0.6, C.metal),
    box(p.length * 0.6, 0.08, 0.4, 0, 0.45, -0.4, C.wood), cyl(0.08, p.height + 0.6, p.length / 2 + 0.4, 0, 0.2, C.dark), box(0.5, 0.5, 0.05, p.length / 2 + 0.4, p.height + 0.1, 0.2, C.blue)], true);
def('traffic_light', 'Traffic light: pole with a three-lamp head.', [P('height', 3, 5, 7)],
  (p) => [cyl(0.15, p.height, 0, 0, 0, C.dark), box(0.4, 1.1, 0.3, 0, p.height, 0, C.dark),
    ball(0.25, 0, p.height + 0.78, 0.16, C.red), ball(0.25, 0, p.height + 0.42, 0.16, C.yellow), ball(0.25, 0, p.height + 0.06, 0.16, C.leaf)], true);
def('pallet_rack', 'Warehouse rack: four uprights, beams and loaded pallets on each level.', [P('width', 1.5, 3, 6), P('depth', 0.8, 1.1, 1.5), P('height', 2, 4, 8), P('levels', 1, 3, 5)],
  (p) => { const n = Math.round(p.levels); const parts = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(box(0.1, p.height, 0.1, sx * (p.width / 2 - 0.05), 0, sz * (p.depth / 2 - 0.05), C.blue));
    for (let i = 0; i < n; i++) { const y = (i * (p.height - 0.2)) / n + 0.1;
      parts.push(box(p.width, 0.12, 0.08, 0, y, p.depth / 2 - 0.04, C.red), box(p.width, 0.12, 0.08, 0, y, -p.depth / 2 + 0.04, C.red),
        box(p.width * 0.9, 0.15, p.depth * 0.9, 0, y + 0.12, 0, C.wood), box(p.width * 0.7, Math.max(0.1, Math.min(0.6, p.height / n - 0.5)), p.depth * 0.7, 0, y + 0.27, 0, C.sand)); }
    return parts; }, true);
def('crate_stack', 'Stack of three wooden crates.', [P('size', 0.5, 0.9, 1.5)],
  (p) => [box(p.size, p.size, p.size, -p.size * 0.55, 0, 0, C.wood), box(p.size, p.size, p.size, p.size * 0.55, 0, 0, C.wood), box(p.size, p.size, p.size, 0, p.size, 0, C.sand),
    box(p.size * 2.2, 0.05, p.size * 1.02, 0, p.size * 0.5, 0, C.dark)], true);
def('forklift', 'Forklift: yellow body, cab roof, mast, two forks and four wheels.', [P('length', 2.5, 2.8, 4)],
  (p) => { const parts = [box(p.length * 0.7, 0.8, 1.1, -p.length * 0.15, 0.2, 0, C.yellow), box(p.length * 0.35, 0.08, 1.0, -p.length * 0.25, 1.9, 0, C.dark),
    box(0.06, 0.9, 0.06, -p.length * 0.4, 1.0, 0.45, C.dark), box(0.06, 0.9, 0.06, -p.length * 0.4, 1.0, -0.45, C.dark), box(0.06, 0.9, 0.06, -p.length * 0.1, 1.0, 0.45, C.dark), box(0.06, 0.9, 0.06, -p.length * 0.1, 1.0, -0.45, C.dark),
    box(0.1, 2.2, 0.8, p.length * 0.28, 0, 0, C.metal), box(0.9, 0.05, 0.12, p.length * 0.28 + 0.5, 0.1, 0.3, C.metal), box(0.9, 0.05, 0.12, p.length * 0.28 + 0.5, 0.1, -0.3, C.metal)];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(part('cylinder', [0.5, 0.2, 0.5], [sx * p.length * 0.25 - p.length * 0.05, 0.25, sz * 0.55], C.dark));
    return parts; }, true);
def('statue', 'Statue on a stone plinth.', [P('height', 2, 4, 8)],
  (p) => { const w = p.height * 0.25; return [box(w, p.height * 0.3, w, 0, 0, 0, C.stone), cyl(w * 0.8, p.height * 0.45, 0, p.height * 0.3, 0, C.white), ball(w * 0.7, 0, p.height * 0.75, 0, C.white)]; }, true);
def('swing_set', 'Swing set: frame, top bar and two swings.', [P('width', 1.5, 3, 5), P('height', 1.8, 2.4, 3.5)],
  (p) => { const parts = [box(p.width + 0.4, 0.1, 0.1, 0, p.height, 0, C.metal)];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(box(0.1, p.height, 0.1, sx * (p.width / 2 + 0.15), 0, sz * 0.5, C.metal));
    for (const sx of [-1, 1]) parts.push(box(0.03, p.height - 0.5, 0.03, sx * p.width / 4, 0.5, 0, C.dark), box(0.4, 0.05, 0.18, sx * p.width / 4, 0.45, 0, C.wood));
    return parts; }, true);
export const EXTRA_KIND_NAMES = Object.freeze(['fountain', 'gazebo', 'picnic_table', 'bus_stop', 'traffic_light', 'pallet_rack', 'crate_stack', 'forklift', 'statue', 'swing_set']);

// Ten more hidden kinds for film sets, game levels, planners and event simulation (src/templates.mjs: concert_stage, outdoor_market, construction_site, festival_grounds).
// Same rules as above: hidden, so the words prompt is unchanged. Every part is above the ground and inside BOUND at any clamped params. Solid or passable is decided in src/shotchecks.mjs.
def('stage', 'Concert stage: raised deck, tall back wall, front steps and two speaker boxes.', [P('width', 4, 12, 40), P('depth', 3, 8, 20), P('height', 0.5, 1.2, 3)],
  (p) => [box(p.width, p.height, p.depth, 0, 0, 0, C.dark), box(p.width, 3.5, 0.2, 0, p.height, -p.depth / 2 + 0.1, C.dark),
    box(0.8, 1.6, 0.8, -p.width / 2 + 0.6, p.height, p.depth / 2 - 0.8, C.metal), box(0.8, 1.6, 0.8, p.width / 2 - 0.6, p.height, p.depth / 2 - 0.8, C.metal),
    box(Math.min(2, p.width / 2), p.height / 2, 0.6, 0, 0, p.depth / 2 + 0.3, C.stone)], true);
def('truss', 'Lighting truss: open box frame with four rails and uprights.', [P('length', 2, 8, 40), P('height', 1, 4, 12)],
  (p) => { const n = Math.max(1, Math.round(p.length / 2)); const parts = [];
    for (const sz of [-1, 1]) { parts.push(box(p.length, 0.06, 0.06, 0, 0.03, sz * 0.15, C.metal), box(p.length, 0.06, 0.06, 0, p.height - 0.09, sz * 0.15, C.metal));
      for (let i = 0; i <= n; i++) parts.push(box(0.05, p.height, 0.05, -p.length / 2 + (i * p.length) / n, 0, sz * 0.15, C.metal)); }
    return parts; }, true);
def('speaker_stack', 'Speaker stack: subwoofer, mid box and top box.', [P('width', 0.6, 1, 2), P('height', 1, 2.2, 4)],
  (p) => { const d = p.width * 0.8; return [box(p.width, p.height * 0.45, d, 0, 0, 0, C.dark), box(p.width * 0.9, p.height * 0.3, d * 0.9, 0, p.height * 0.45, 0, C.dark), box(p.width * 0.8, p.height * 0.25, d * 0.8, 0, p.height * 0.75, 0, C.metal)]; }, true);
def('tent_marquee', 'Open marquee: four poles, side beams and a wide pyramid roof, open on all sides.', [P('width', 3, 6, 20), P('depth', 3, 6, 20), P('height', 2.2, 3, 5)],
  (p) => { const parts = [cone(Math.hypot(p.width, p.depth), 1.5, 0, p.height, 0, C.white), box(p.width, 0.1, 0.1, 0, p.height - 0.1, p.depth / 2 - 0.05, C.metal), box(p.width, 0.1, 0.1, 0, p.height - 0.1, -p.depth / 2 + 0.05, C.metal)];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(cyl(0.12, p.height, sx * (p.width / 2 - 0.1), 0, sz * (p.depth / 2 - 0.1), C.metal));
    return parts; }, true);
def('barrier_fence', 'Crowd barrier: two rails on uprights with feet, open between the rails.', [P('length', 1, 2.5, 12), P('height', 0.8, 1.1, 1.5)],
  (p) => { const n = Math.max(2, Math.ceil(p.length / 1.25) + 1); const parts = [box(p.length, 0.05, 0.05, 0, p.height - 0.05, 0, C.metal), box(p.length, 0.05, 0.05, 0, p.height * 0.5, 0, C.metal)];
    for (let i = 0; i < n; i++) { const x = -p.length / 2 + 0.025 + (i * (p.length - 0.05)) / (n - 1); parts.push(box(0.05, p.height, 0.05, x, 0, 0, C.metal), box(0.05, 0.05, 0.5, x, 0, 0, C.metal)); }
    return parts; }, true);
def('food_stall', 'Food stall: counter at the front (+z), back and side walls, red roof and goods on the counter.', [P('width', 1.5, 3, 6), P('depth', 1.2, 2, 4), P('height', 2, 2.4, 3.2)],
  (p) => [box(p.width, 0.9, 0.7, 0, 0, p.depth / 2 - 0.35, C.wood), box(p.width, p.height, 0.1, 0, 0, -p.depth / 2 + 0.05, C.white),
    box(0.1, p.height, p.depth, -p.width / 2 + 0.05, 0, 0, C.white), box(0.1, p.height, p.depth, p.width / 2 - 0.05, 0, 0, C.white),
    box(p.width + 0.4, 0.1, p.depth + 0.6, 0, p.height, 0.2, C.red), box(p.width * 0.5, 0.3, 0.4, 0, 0.9, p.depth / 2 - 0.35, C.yellow)], true);
def('scaffolding', 'Scaffolding: open frame of uprights, side ledgers and boarded decks every two metres.', [P('width', 2, 4, 20), P('height', 2, 6, 20), P('depth', 1, 1.5, 3)],
  (p) => { const n = Math.max(1, Math.round(p.width / 2)), lv = Math.max(1, Math.floor(p.height / 2)); const parts = [];
    for (let i = 0; i <= n; i++) for (const sz of [-1, 1]) parts.push(box(0.1, p.height, 0.1, -p.width / 2 + (i * p.width) / n, 0, sz * (p.depth / 2 - 0.05), C.metal));
    for (let k = 0; k < lv; k++) { const y = ((k + 1) * p.height) / lv - 0.1;
      parts.push(box(p.width, 0.1, p.depth, 0, y, 0, C.wood), box(p.width, 0.06, 0.06, 0, y - 0.9, p.depth / 2 - 0.05, C.metal), box(p.width, 0.06, 0.06, 0, y - 0.9, -p.depth / 2 + 0.05, C.metal)); }
    return parts; }, true);
def('shipping_pallet', 'Shipping pallet with runners, a deck and a wrapped load.', [P('width', 0.8, 1.2, 2), P('loadHeight', 0.3, 1, 2.5)],
  (p) => { const d = p.width * 0.83; const parts = [box(p.width, 0.04, d, 0, 0.11, 0, C.wood), box(p.width * 0.95, p.loadHeight, d * 0.95, 0, 0.15, 0, C.sand)];
    for (const z of [-d / 2 + 0.05, 0, d / 2 - 0.05]) parts.push(box(p.width, 0.1, 0.1, 0, 0, z, C.wood));
    return parts; }, true);
def('market_table', 'Market table with a cloth front, four legs and two piles of goods.', [P('width', 1, 2, 4), P('depth', 0.6, 1, 1.6), P('height', 0.7, 0.9, 1.1)],
  (p) => { const parts = [box(p.width, 0.05, p.depth, 0, p.height - 0.05, 0, C.wood), box(p.width + 0.04, 0.3, 0.03, 0, p.height - 0.35, p.depth / 2 + 0.02, C.white),
    box(p.width * 0.3, 0.15, p.depth * 0.5, -p.width * 0.25, p.height, 0, C.red), box(p.width * 0.25, 0.2, p.depth * 0.5, p.width * 0.2, p.height, 0, C.leaf)];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(box(0.05, p.height - 0.05, 0.05, sx * (p.width / 2 - 0.05), 0, sz * (p.depth / 2 - 0.05), C.dark));
    return parts; }, true);
def('tram_stop', 'Tram stop: low platform, glass back, roof on two posts, bench, kerb stripe and a stop sign.', [P('length', 3, 6, 12), P('height', 2.4, 2.8, 3.5)],
  (p) => [box(p.length, 0.3, 2.4, 0, 0, 0, C.stone), box(p.length, p.height * 0.7, 0.05, 0, 0.3, -0.7, C.glass), box(p.length + 0.2, 0.1, 1.6, 0, 0.3 + p.height, 0, C.metal),
    box(0.1, p.height, 0.1, -p.length / 2 + 0.05, 0.3, 0.6, C.metal), box(0.1, p.height, 0.1, p.length / 2 - 0.05, 0.3, 0.6, C.metal),
    box(p.length * 0.4, 0.08, 0.4, 0, 0.75, -0.45, C.wood), box(p.length, 0.02, 0.2, 0, 0.3, 1.1, C.yellow),
    cyl(0.08, p.height + 0.2, p.length / 2 + 0.4, 0.3, 0.5, C.dark), box(0.5, 0.5, 0.05, p.length / 2 + 0.4, p.height + 0.2, 0.5, C.blue)], true);
export const MORE_KIND_NAMES = Object.freeze(['stage', 'truss', 'speaker_stack', 'tent_marquee', 'barrier_fence', 'food_stall', 'scaffolding', 'shipping_pallet', 'market_table', 'tram_stop']);

Object.assign(HIDDEN_KINDS, ANIMAL_KINDS); // the Templates animals (src/kinds-animals.mjs): hidden, like the furniture
for (const [name, k] of Object.entries(URBAN_KINDS)) def(name, k.description, k.params, k.build, true); // urban templates (hidden)
for (const k of NATURE_KINDS) def(k.name, k.description, k.params, k.build, true);   // nature templates (src/kinds-nature.mjs), hidden
registerIndoorKinds({ def, P, part, box, cyl, ball, C });   // indoor kinds for src/templates/indoor.mjs (hidden)
for (const k of TREE_KINDS) def(k.name, k.description, k.params, k.build, true);   // blossom, autumn and bare trees (src/kinds-trees.mjs), hidden
registerPhysicsKinds({ def, P, box, ball, C });   // one crate and one ball for falling and colliding (hidden)

export const KIND_NAMES = Object.keys(KINDS);
// Names already used elsewhere in the repo that are not parametric kinds themselves.
export const ALIASES = { building: 'house' };

export function clampParams(kind, params = {}) {
  const k = kindDef(kind);
  if (!k) throw new Error(`unknown kind "${kind}"`);
  const out = {};
  for (const s of k.params) {
    let v = Number(params?.[s.name]);
    if (!Number.isFinite(v)) v = s.default;
    out[s.name] = Math.min(s.max, Math.max(s.min, v));
  }
  return out;
}

export function buildKind(kind, params = {}) {
  const k = kindDef(kind);
  if (!k) throw new Error(`unknown kind "${kind}"`);
  return k.build(clampParams(kind, params));
}
