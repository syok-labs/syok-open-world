// Indoor place templates for the Templates catalogue: homes, offices, shops and cafes, public rooms. Pure and deterministic (no clock, no random).
// Every room is built the same way the Rooms panel builds one: walls, doors and windows come from shellItems (src/interiors.mjs), plain home rooms also
// take their furniture from layoutRoom, and everything else is placed by hand. Rooms have no ceiling, so they can be seen from above and filmed from inside.
// Metres; north is -z, east is +x. rotationY 0 faces +z (south), 90 east, 180 north, 270 west. A person's heading uses the same angles.
import { createWorld, validateWorld } from '../world.mjs';
import { buildKind } from '../kinds.mjs';
import { checkRoom, layoutRoom, shellItems } from '../interiors.mjs';
import { makeCastMember } from '../cast.mjs';

const r3 = (v) => Math.round(v * 1000) / 1000 + 0;   // + 0 turns -0 into 0, so a saved world reads back the same
const WALL_GAP = 0.12;   // the same gap the Rooms panel keeps between a wall line and furniture
const FACE = { north: 0, south: 180, west: 90, east: 270 };
// Floor colours of the floor_slab kind.
const WOOD = 0, GREY = 1, WHITE = 2, DARK = 3, RED = 4, BLUE = 5, GREEN = 6;

// Opening helpers: at(wall, offset metres from the wall's west or north end, width).
const at = (wall, offset, width) => (width === undefined ? { wall, offset } : { wall, offset, width });

// room({ w, d, ... }) returns the tools to fill one room; .done() gives the finished, checked world.
function room(name, { w, d, h = 2.8, doors, windows = [], floor = WOOD, walls = 'plaster' }) {
  const spec = { width: w, depth: d, height: h, style: 'office', doors: doors ?? [at('south', w / 2)], windows };
  const bad = checkRoom(spec);
  if (bad) throw new Error(`${name}: ${bad}`);
  // The wall kind is at least 1 m long, so shellItems leaves out a shorter piece beside a door. A door placed like that would leave a hole.
  for (const o of spec.doors) {
    const len = o.wall === 'north' || o.wall === 'south' ? w : d, half = (o.width ?? 1) / 2;
    if (o.offset - half < 1 || len - o.offset - half < 1) throw new Error(`${name}: the door on the ${o.wall} wall needs 1 m of wall on each side`);
  }
  const world = createWorld(name), counts = {};
  const push = (layer, kind, x, z, { params, rot = 0, y = 0, material } = {}) => {
    counts[kind] = (counts[kind] ?? 0) + 1;
    const item = { id: `${kind}-${counts[kind]}`, kind, label: 'hand_made', position: [r3(x), r3(y), r3(z)] };
    if (params) item.params = params;
    if (rot) item.rotationY = rot;
    if (material) item.material = material;
    world.layers[layer].items.push(item);
  };
  push('ground', 'floor_slab', 0, 0, { params: { width: w, depth: d, height: 0.02, colour: floor } });
  for (const it of shellItems(spec)) {
    let [x, y, z] = it.position;
    // A window pane is thinner than a wall, so it is moved just proud of the inside face; otherwise it would be hidden inside the wall.
    if (it.kind === 'window_frame') { const a = (it.rotationY * Math.PI) / 180; x += 0.07 * Math.sin(a); z += 0.07 * Math.cos(a); }
    push('build', it.kind, x, z, { params: it.params, rot: it.rotationY, y, material: it.kind === 'wall' ? walls : undefined });
  }
  const api = {
    // A piece at x,z.
    add(kind, x, z, params, rot, y, material) { push('build', kind, x, z, { params, rot, y, material }); return api; },
    // A piece with its back to a wall, facing into the room. `along` is x on the north and south walls, z on the west and east walls.
    on(side, kind, along, params, y = 0) {
      let back = 0;
      for (const p of buildKind(kind, params)) back = Math.min(back, p.offset[2] - p.size[2] / 2);
      const out = WALL_GAP - back;
      const [x, z] = side === 'north' ? [along, -d / 2 + out] : side === 'south' ? [along, d / 2 - out] : side === 'west' ? [-w / 2 + out, along] : [w / 2 - out, along];
      return api.add(kind, x, z, params, FACE[side], y);
    },
    // The furniture the Rooms panel would place for this style.
    furnish(style) { for (const it of layoutRoom({ ...spec, style }).items) api.add(it.kind, it.position[0], it.position[2], it.params, it.rotationY); return api; },
    // A table with chairs: `n` chairs along each long side, plus one at each end when `ends` is set.
    table(x, z, params, n = 1, ends = false) {
      const p = { width: 1.2, depth: 0.8, height: 0.75, ...params };
      api.add('table', x, z, p);
      for (let i = 0; i < n; i++) { const cx = x - p.width / 2 + (p.width * (i + 0.5)) / n; api.add('chair', cx, z - p.depth / 2 - 0.3, undefined, 0); api.add('chair', cx, z + p.depth / 2 + 0.3, undefined, 180); }
      if (ends) { api.add('chair', x - p.width / 2 - 0.3, z, undefined, 90); api.add('chair', x + p.width / 2 + 0.3, z, undefined, 270); }
      return api;
    },
    // A desk with a monitor and a chair; the person using it faces the way opposite to `rot`.
    desk(x, z, rot = 0, width = 1.4) {
      const a = (rot * Math.PI) / 180, fx = Math.sin(a), fz = Math.cos(a);
      api.add('desk', x, z, { width, depth: 0.7, height: 0.74 }, rot);
      api.add('screen', x - fx * 0.15, z - fz * 0.15, undefined, rot, 0.74);
      return api.add('chair', x + fx * 0.65, z + fz * 0.65, undefined, (rot + 180) % 360);
    },
    rug(x, z, width, depth, colour) { return api.add('floor_slab', x, z, { width, depth, height: 0.03, colour }); },
    person(x, z, heading, who, top) {
      counts.person = (counts.person ?? 0) + 1;
      world.layers.cast.items.push(makeCastMember({ id: `person-${counts.person}`, kind: 'person', position: [r3(x), 0, r3(z)], heading, name: who, ...(top ? { look: { top } } : {}) }));
      return api;
    },
    done() {
      const errors = validateWorld(world);
      if (errors.length) throw new Error(`${name}: ${errors.join('; ')}`);
      return world;
    },
  };
  return api;
}

const entry = (id, name, category, tags, about, world) => Object.freeze({ id, name, type: 'place', category, tags: Object.freeze(tags), about, world: () => world(name) });
const rows = (n, f) => { for (let i = 0; i < n; i++) f(i); };

// ---- homes ----
const HOMES = [
  entry('living_room', 'Living room', 'Indoor', ['home', 'sofa', 'lounge'], 'A lounge with a sofa, coffee table, television, bookshelf and two friends chatting.', (n) => {
    const r = room(n, { w: 5.5, d: 4.5, doors: [at('east', 2.9)], windows: [at('north', 1.2), at('north', 4.3)] });
    r.rug(0, -0.6, 2.8, 2, BLUE).on('north', 'sofa', 0, { width: 2.2 }).add('table', 0, -0.55, { width: 1, depth: 0.55, height: 0.4 })
      .on('south', 'table', -0.3, { width: 1.6, depth: 0.45, height: 0.5 }).add('screen', -0.3, 1.9, { width: 1.3, height: 0.75 }, 180, 0.5)
      .on('west', 'shelf', -0.9, { width: 1.2 }).on('west', 'plant_pot', 0.9).add('chair', -1.8, -0.4, { size: 0.65 }, 90).on('north', 'lamp_post', 1.6, { height: 1.5 });
    return r.person(1.4, -0.2, 260, 'Friend', '#3f7d3a').person(-1, 0.6, 130, 'Host').done();
  }),
  entry('home_bedroom', 'Bedroom', 'Indoor', ['home', 'bed', 'sleep'], 'A quiet bedroom with a double bed, wardrobe, writing desk, rug and window.', (n) =>
    room(n, { w: 4.5, d: 4, doors: [at('south', 3)], windows: [at('west', 2)] }).furnish('bedroom').rug(0, 0.1, 2.2, 1.6, RED).on('south', 'plant_pot', -1.6).done()),
  entry('home_kitchen', 'Kitchen', 'Indoor', ['home', 'cooking', 'counter'], 'A family kitchen with worktops, cooker, fridge, washing machine and a table for four.', (n) => {
    const r = room(n, { w: 5, d: 4.5, floor: WHITE, windows: [at('north', 2.5, 1.6)] });
    r.on('north', 'counter', -1.2, { length: 2 }).on('north', 'appliance', 0.15, { type: 1 }).on('north', 'counter', 1.05, { length: 1.2 })
      .on('north', 'appliance', 2.03, { type: 0 }).on('west', 'counter', -0.4, { length: 1.8 }).on('west', 'appliance', 0.9, { type: 2 })
      .table(0.5, 0.3, { width: 1.3 }, 2).add('plant_pot', -1.2, -2, { height: 0.35 }, 0, 0.9);
    return r.person(-0.9, -1.2, 180, 'Cook', '#e8c547').done();
  }),
  entry('studio_flat', 'Studio flat', 'Indoor', ['home', 'small', 'apartment'], 'One small room to live in: bed, sofa, television, kitchen corner and a little table.', (n) => {
    const r = room(n, { w: 6, d: 5, doors: [at('south', 4.5)], windows: [at('north', 1.5), at('west', 3.5)] });
    r.add('bed', -1.95, -1.35, { width: 1.4 }).on('north', 'shelf', -0.7, { width: 0.8, height: 1.2 })
      .on('east', 'counter', -1.2, { length: 2 }).on('east', 'appliance', 0.2, { type: 0 })
      .on('north', 'appliance', 1.6, { type: 1 })
      .add('table', 0.9, -0.2, { width: 0.8, depth: 0.8 }).add('chair', 0.9, -0.9, undefined, 0).add('chair', 0.9, 0.5, undefined, 180)
      .rug(-1.3, 1.1, 2.2, 1.8, GREEN).add('sofa', -1.3, 0.4, { width: 1.8 }).on('south', 'table', -1.3, { width: 1.2, depth: 0.4, height: 0.5 }).add('screen', -1.3, 2.18, { width: 1, height: 0.6 }, 180, 0.5);
    return r.on('west', 'plant_pot', 1.9).done();
  }),
  entry('childs_room', "Child's room", 'Indoor', ['home', 'kids', 'toys'], 'A bright child room with a small bed, toy boxes, a drawing table and a play rug.', (n) => {
    const r = room(n, { w: 4.5, d: 4, floor: WOOD, windows: [at('north', 2.3, 1.4)] });
    r.rug(0.2, 0, 2.4, 2, BLUE).add('bed', -1.55, -0.87, { width: 0.9, length: 1.8, height: 0.4 }).on('north', 'goods_shelf', 1.3, { width: 1.2, height: 1.2, goods: 0 })
      .add('table', 0.2, 0.1, { width: 0.8, depth: 0.6, height: 0.5 }).add('chair', 0.2, -0.45, { size: 0.35, height: 0.8 }, 0).add('chair', 0.85, 0.1, { size: 0.35, height: 0.8 }, 270)
      .on('east', 'crate_stack', 0.4, { size: 0.5 }).on('west', 'shelf', 1.2, { width: 0.9, height: 1 }).add('rock', -0.5, 0.8, { radius: 0.2, flatten: 1 });
    return r.person(-0.7, 0.2, 90, 'Child', '#e8c547').done();
  }),
  entry('dining_room', 'Dining room', 'Indoor', ['home', 'dinner', 'family'], 'A dining room with a long table set for eight, a sideboard and two windows.', (n) => {
    const r = room(n, { w: 6, d: 5, doors: [at('south', 4.5)], windows: [at('north', 1.6), at('north', 4.4)] });
    r.rug(0, 0, 3.6, 2.8, RED).table(0, 0, { width: 2.4, depth: 1 }, 3, true).on('west', 'counter', 0, { length: 2, depth: 0.5 })
      .on('east', 'goods_shelf', -0.5, { width: 1.4, goods: 2 }).on('east', 'plant_pot', 1.4);
    return r.add('plant_pot', -0.4, 0, { height: 0.35 }, 0, 0.75).add('plant_pot', 0.4, 0, { height: 0.35 }, 0, 0.75).person(-2, 1.4, 90, 'Host').done();
  }),
  entry('bathroom', 'Bathroom', 'Indoor', ['home', 'bath', 'wash'], 'A tiled bathroom with a bathtub, toilet, washbasin with mirror and washing machine.', (n) =>
    room(n, { w: 4, d: 3.2, floor: GREY, doors: [at('south', 2.5, 0.9)], windows: [at('east', 1.6, 0.8)] }).on('north', 'bathtub', -0.9).on('north', 'toilet', 0.5)
      .on('north', 'washbasin', 1.35, { width: 0.8 }).on('west', 'appliance', 0.5, { type: 2 }).on('east', 'shelf', 0.9, { width: 0.6, depth: 0.3, height: 1.2 }).rug(-0.8, -0.6, 1.2, 0.6, BLUE).done()),
  entry('attic_room', 'Attic room', 'Indoor', ['home', 'loft', 'storage'], 'A loft with wooden posts, a gable window, a bed, old crates and a writing desk.', (n) => {
    const r = room(n, { w: 6, d: 5, h: 2.4, walls: 'wood', doors: [at('south', 4.5)], windows: [at('north', 3, 1.2)] });
    // the gable end: shorter and shorter wall pieces stepped up above the north wall
    r.add('wall', 0, -2.5, { length: 4.4, height: 0.5, thickness: 0.2 }, 0, 2.6, 'wood').add('wall', 0, -2.5, { length: 2.4, height: 0.5, thickness: 0.2 }, 0, 3.3, 'wood');
    for (const x of [-1.1, 1.1]) r.add('floor_slab', x, -0.6, { width: 0.16, depth: 0.16, height: 2.6, colour: WOOD });   // two posts
    r.add('floor_slab', 0, -0.6, { width: 5.8, depth: 0.14, height: 0.16, colour: WOOD }, 0, 2.6);   // the roof beam on the posts
    r.add('bed', -2.25, -1.35, { width: 1.2 }).desk(1.9, -1.95, 0, 1.2).on('west', 'crate_stack', 1.1, { size: 0.55 })
      .on('east', 'goods_shelf', 0.3, { width: 1.4, height: 1.2, goods: 1 }).rug(0, 0.6, 2.4, 1.6, RED).add('sofa', -0.4, 0.9, { width: 1.6 }, 90);
    return r.done();
  }),
  entry('home_garage', 'Home garage', 'Indoor', ['home', 'car', 'workshop'], 'A garage with a parked car, a workbench, tool shelves, crates and a wide door.', (n) => {
    const r = room(n, { w: 6.5, d: 6.5, h: 3, floor: GREY, walls: 'concrete', doors: [at('south', 2.4, 2), at('east', 1.5)], windows: [at('west', 2)] });
    r.add('car', -0.85, 0.2, { bodyColour: 1 }, 90).on('north', 'table', -1.5, { width: 2.2, depth: 0.7, height: 0.9 }).on('north', 'wall_board', -1.5, { width: 2, height: 0.9, colour: 3 }, 1.2)
      .on('north', 'goods_shelf', 1.5, { width: 2, height: 2, goods: 0 }).on('east', 'crate_stack', 1.4, { size: 0.6 }).on('west', 'appliance', 1.8, { type: 0 }).on('east', 'shelf', -0.2, { width: 1.2 });
    return r.person(1.3, -1.2, 250, 'Owner', '#2e5fa8').done();
  }),
];

// ---- offices ----
const OFFICES = [
  entry('open_plan_office', 'Open-plan office', 'Office', ['work', 'desks', 'team'], 'Twelve desks with monitors in two islands, plants, a whiteboard and staff at work.', (n) => {
    const r = room(n, { w: 11, d: 8, h: 3, floor: BLUE, doors: [at('south', 5.5, 1.4)], windows: [at('north', 2, 2), at('north', 5.5, 2), at('north', 9, 2)] });
    for (const x of [-2.6, 2.6]) rows(3, (i) => { r.desk(x - 1.4 + i * 1.4, -0.75, 180, 1.35).desk(x - 1.4 + i * 1.4, -0.03, 0, 1.35); });
    r.on('west', 'wall_board', 1, { width: 2.2 }, 0.9).on('north', 'plant_pot', 0).on('east', 'goods_shelf', -1.5, { width: 1.6, goods: 1 }).on('east', 'shelf', 0.2, { width: 1.2 }).on('east', 'plant_pot', 2.8).on('west', 'plant_pot', -2.8);
    return r.person(0, 1.6, 180, 'Team lead', '#c0392b').person(-4.3, 1.8, 90, 'Colleague').person(3.8, 2.4, 300, 'Colleague').done();
  }),
  entry('private_office', 'Private office', 'Office', ['work', 'manager', 'desk'], "A manager's office with a desk, two visitor chairs, a sofa and bookshelves.", (n) => {
    const r = room(n, { w: 5, d: 4.5, doors: [at('east', 3)], windows: [at('north', 2.5, 2)] });
    r.rug(0, -0.2, 2.8, 2.4, RED).desk(0, -0.45, 180, 1.8).add('chair', -0.45, 0.45, undefined, 180).add('chair', 0.45, 0.45, undefined, 180)
      .on('west', 'shelf', -1.2, { width: 1.2, height: 2 }).on('west', 'shelf', 0.1, { width: 1.2, height: 2 }).on('south', 'sofa', -1, { width: 1.8 })
      .on('east', 'plant_pot', -1.6).on('east', 'wall_board', -0.4, { width: 1.2, height: 0.8, colour: 3 }, 1.1);
    return r.person(-1.4, -1, 60, 'Manager', '#3b3f45').done();
  }),
  entry('meeting_room', 'Meeting room', 'Office', ['work', 'conference', 'table'], 'A long table with ten chairs, a wall screen, a whiteboard and a presenter.', (n) => {
    const r = room(n, { w: 7, d: 5, floor: GREY, doors: [at('east', 3.5)], windows: [at('north', 1.8, 1.8), at('north', 5.2, 1.8)] });
    r.table(0, 0, { width: 3, depth: 1.2 }, 4, true).on('west', 'screen', 0, { width: 2, height: 1.15, stand: 0 }, 0.9).on('south', 'wall_board', -1, { width: 2 }, 0.9)
      .add('screen', 0, 0, { width: 0.4, height: 0.25 }, 270, 0.75).on('north', 'plant_pot', 0);
    return r.person(-2.7, -1.3, 70, 'Presenter', '#2e5fa8').done();
  }),
  entry('reception_lobby', 'Reception lobby', 'Office', ['work', 'welcome', 'waiting'], 'An office entrance with a reception desk, waiting sofas, plants and a visitor.', (n) => {
    const r = room(n, { w: 9, d: 7, h: 3.2, floor: WHITE, doors: [at('south', 4.5, 1.8)], windows: [at('south', 1.6, 1.6), at('south', 7.4, 1.6)] });
    r.add('counter', 0, -1.4, { length: 3, depth: 0.7, height: 1 }).add('screen', -0.7, -1.55, undefined, 180, 1).add('chair', -0.7, -2.2)
      .on('north', 'wall_board', 0, { width: 3.2, height: 1.2, colour: 2 }, 1.3).rug(-2.8, 1, 2.6, 2.8, BLUE).on('west', 'sofa', 1, { width: 2.2 }).add('table', -2.6, 1, { width: 0.6, depth: 1, height: 0.45 })
      .on('east', 'sofa', 1, { width: 2.2 }).on('west', 'plant_pot', -2, { height: 1.8 }).on('east', 'plant_pot', -2, { height: 1.8 });
    return r.person(0.7, -2.2, 0, 'Receptionist', '#c0392b').person(0.4, 0, 180, 'Visitor').done();
  }),
  entry('call_centre', 'Call centre floor', 'Office', ['work', 'phones', 'support'], 'Rows of small booths with screens, partition panels, a wallboard and agents.', (n) => {
    const r = room(n, { w: 10, d: 8, h: 3, floor: GREY, doors: [at('south', 8.5)], windows: [at('west', 2, 2), at('west', 6, 2)] });
    for (const z of [-1.9, 0.3, 2.3]) rows(5, (i) => { const x = -3.2 + i * 1.5; r.desk(x, z, 0, 1.2).add('wall_board', x, z - 0.39, { width: 1.4, height: 0.55, colour: 3 }, 0, 0.75); });
    r.on('north', 'screen', 0, { width: 2.4, height: 1, stand: 0 }, 1.5).on('east', 'plant_pot', -3).on('east', 'plant_pot', 0);
    return r.person(4.2, -1, 270, 'Supervisor', '#2e5fa8').person(3.9, 1.4, 250, 'Agent').done();
  }),
  entry('coworking_space', 'Co-working space', 'Office', ['work', 'shared', 'laptops'], 'A shared work room with a long bench table, a sofa corner, coffee counter and plants.', (n) => {
    const r = room(n, { w: 10, d: 8, h: 3.2, walls: 'brick', doors: [at('south', 8)], windows: [at('north', 2.5, 2.4), at('north', 7.5, 2.4)] });
    r.table(-2, -0.6, { width: 3, depth: 1.3 }, 3);
    for (const x of [-3, -2, -1]) r.add('screen', x, -0.75, { width: 0.4, height: 0.26 }, 0, 0.75);
    r.desk(-3.6, 2.2, 0).desk(-1.9, 2.2, 0).rug(2.7, 1, 2.8, 2.6, GREEN).on('east', 'sofa', 1, { width: 2.2 }).add('sofa', 2.7, -0.25, { width: 1.8 }).add('table', 2.7, 1, { width: 0.9, depth: 0.9, height: 0.45 })
      .on('north', 'counter', 2.6, { length: 2.2 }).add('screen', 3.2, -3.7, { width: 0.35, height: 0.3, stand: 0 }, 0, 0.9).add('stool', 2, -2.9).add('stool', 3.2, -2.9)
      .on('west', 'goods_shelf', 0.5, { width: 1.8, goods: 1 }).on('west', 'plant_pot', -2.5, { height: 1.7 }).on('east', 'plant_pot', -2);
    return r.person(1.4, -2.9, 90, 'Member', '#e8c547').person(0.7, 1.3, 260, 'Member').done();
  }),
  entry('server_room', 'Server room', 'Office', ['work', 'computers', 'data'], 'Two rows of server racks with blinking lights, a dark floor and a technician.', (n) => {
    const r = room(n, { w: 7, d: 7, h: 3, floor: DARK, walls: 'concrete', doors: [at('south', 3.5)] });
    rows(6, (i) => { const z = -2.5 + i * 0.66; r.add('server_rack', -1.5, z, undefined, 90).add('server_rack', 1.5, z, undefined, 270); });
    r.desk(-2.3, 2.5, 180, 1.2).on('east', 'appliance', 2.3, { type: 0 }).rug(0, -0.85, 1.4, 4, GREY);
    return r.person(0.2, -1, 270, 'Technician', '#3f7d3a').done();
  }),
];

// ---- shops and cafes ----
const SHOPS = [
  entry('small_cafe', 'Small cafe', 'Shops and cafes', ['coffee', 'cafe', 'tables'], 'A cafe with a serving counter, coffee machine, four small tables, a barista and guests.', (n) => {
    const r = room(n, { w: 8, d: 6.5, h: 3, walls: 'brick', doors: [at('south', 6.5)], windows: [at('south', 2.2, 2.4), at('west', 4, 1.6)] });
    r.add('counter', 0.6, -1.7, { length: 3.6, depth: 0.7, height: 1 }).add('screen', -0.6, -1.7, { width: 0.45, height: 0.35, stand: 0 }, 0, 1).add('plant_pot', 1.9, -1.7, { height: 0.35 }, 0, 1)
      .on('north', 'goods_shelf', 0.6, { width: 2.6, goods: 3 }).on('north', 'wall_board', -2.6, { width: 1.6, height: 1, colour: 2 }, 1.3).on('east', 'appliance', -2.4, { type: 0 });
    for (const [x, z] of [[-2.3, -0.3], [-2.3, 1.7], [0.2, 1], [2.4, 0.4]]) r.table(x, z, { width: 0.7, depth: 0.7 }, 1);
    r.on('west', 'plant_pot', -2.5);
    return r.person(0.3, -2.4, 0, 'Barista', '#3f7d3a').person(1, -0.9, 180, 'Customer').person(-3.3, 1.7, 90, 'Guest').done();
  }),
  entry('small_restaurant', 'Small restaurant', 'Shops and cafes', ['dinner', 'food', 'dining'], 'Six dining tables on red carpet, a host stand, a serving counter, a waiter and guests.', (n) => {
    const r = room(n, { w: 10, d: 8, h: 3.2, floor: RED, doors: [at('south', 8)], windows: [at('south', 3, 3), at('west', 4, 2)] });
    for (const x of [-3, 0, 3]) for (const z of [-0.8, 1.7]) r.table(x, z, { width: 0.9, depth: 0.8 }, 1, true).add('plant_pot', x, z, { height: 0.3 }, 0, 0.75);
    r.add('counter', -2, -2.8, { length: 3.6, depth: 0.7, height: 1 }).on('north', 'goods_shelf', -2, { width: 3, goods: 2 }).add('table', 3.9, 3.2, { width: 0.6, depth: 0.5, height: 1 })
      .on('north', 'curtain', 2.6, { width: 2.4, height: 2.4 }).on('east', 'plant_pot', -2.5, { height: 1.6 });
    return r.person(1.5, 0.4, 270, 'Waiter', '#f2f2f2').person(2.8, 3.2, 90, 'Host', '#3b3f45').person(-1.5, 3, 210, 'Guest').done();
  }),
  entry('corner_bar', 'Corner bar', 'Shops and cafes', ['drinks', 'night', 'stools'], 'A bar with a long counter, stools, a bottle wall, two high tables and a bartender.', (n) => {
    const r = room(n, { w: 8, d: 6, h: 3, floor: DARK, walls: 'brick', doors: [at('south', 6.2)], windows: [at('south', 2, 1.6)] });
    r.add('counter', -0.6, -1.3, { length: 4, depth: 0.7, height: 1 }).on('north', 'goods_shelf', -1.6, { width: 2, goods: 2, height: 2.2 }).on('north', 'goods_shelf', 0.5, { width: 2, goods: 2, height: 2.2 });
    for (const x of [-2.2, -1.2, -0.2, 0.8]) r.add('stool', x, -0.6, { height: 0.8 });
    for (const [x, z] of [[-2.2, 1.3], [1, 1.2]]) r.add('table', x, z, { width: 0.6, depth: 0.6, height: 1 }).add('stool', x - 0.6, z).add('stool', x + 0.6, z);
    r.on('east', 'sofa', 0.2, { width: 2.4 }).on('west', 'screen', 0.3, { width: 1.4, height: 0.8, stand: 0 }, 1.5).on('east', 'plant_pot', -2.3);
    return r.person(-0.5, -2, 0, 'Bartender', '#f2f2f2').person(1.6, -0.6, 270, 'Guest').done();
  }),
  entry('convenience_shop', 'Convenience shop', 'Shops and cafes', ['store', 'groceries', 'aisles'], 'A small grocery shop with stocked aisles, drink fridges, a till and a cashier.', (n) => {
    const r = room(n, { w: 9, d: 7, h: 3, floor: WHITE, doors: [at('south', 7, 1.2)], windows: [at('south', 2.5, 2.8)] });
    for (const x of [-2.4, -0.4, 1.6]) r.add('goods_shelf', x, -0.6, { width: 3, height: 1.4, goods: 0 }, 270).add('goods_shelf', x + 0.46, -0.6, { width: 3, height: 1.4, goods: 0 }, 90);
    rows(3, (i) => r.on('north', 'appliance', -3.2 + i * 0.75, { type: 0 }));
    r.on('north', 'goods_shelf', 1, { width: 3, goods: 2, height: 2 }).on('west', 'goods_shelf', 0, { width: 3.4, goods: 0 })
      .add('counter', 3, 1.6, { length: 2, height: 1 }, 90).add('screen', 3, 1.2, undefined, 90, 1).on('east', 'goods_shelf', 1.6, { width: 1.6, goods: 2 });
    return r.person(3.65, 1.7, 270, 'Cashier', '#c0392b').person(2.2, 1.8, 90, 'Shopper').done();
  }),
  entry('bookshop', 'Bookshop', 'Shops and cafes', ['books', 'reading', 'store'], 'Walls of bookshelves, two display tables, a reading chair and a bookseller at the till.', (n) => {
    const r = room(n, { w: 8, d: 7, h: 3, floor: WOOD, doors: [at('south', 4, 1.2)], windows: [at('south', 1.6, 1.8), at('south', 6.4, 1.8)] });
    for (const x of [-2.6, -0.4, 1.8]) r.on('north', 'goods_shelf', x, { width: 2.1, height: 2.4, goods: 1 });
    for (const z of [-1.7, 0.5]) r.on('west', 'goods_shelf', z, { width: 2.1, height: 2.4, goods: 1 }).on('east', 'goods_shelf', z, { width: 2.1, height: 2.4, goods: 1 });
    for (const x of [-1.3, 1]) { r.add('table', x, -0.4, { width: 1.3, depth: 0.9, height: 0.7 });
      for (const [dx, dz, n] of [[-0.35, -0.15, 4], [0.05, 0.15, 3], [0.4, -0.1, 5]]) rows(n, (i) => r.add('floor_slab', x + dx, -0.4 + dz, { width: 0.26, depth: 0.34, height: 0.05, colour: [RED, BLUE, GREEN][(i + n) % 3] }, 0, 0.7 + i * 0.05)); }
    r.add('counter', 2.4, 2, { length: 1.8, height: 1 }).add('screen', 2.8, 2, undefined, 0, 1).rug(-2.4, 2.2, 1.8, 1.4, GREEN).add('chair', -2.6, 2.2, { size: 0.7 }, 90).add('lamp_post', -3.3, 2.9, { height: 1.5 });
    return r.person(2.3, 2.75, 180, 'Bookseller', '#3f7d3a').person(-0.2, 0.8, 200, 'Reader').done();
  }),
  entry('clothes_shop', 'Clothes shop', 'Shops and cafes', ['fashion', 'store', 'boutique'], 'Clothes rails, a fitting room curtain, a mirror, folded stock and a shop assistant.', (n) => {
    const r = room(n, { w: 8, d: 7, h: 3, floor: GREY, doors: [at('south', 4, 1.4)], windows: [at('south', 1.6, 2), at('south', 6.4, 2)] });
    r.on('west', 'clothes_rail', -1.5, { length: 2.4 }).on('west', 'clothes_rail', 1.2, { length: 2.4 }).add('clothes_rail', -1.3, -0.5, { length: 2 }, 90).add('clothes_rail', 1.1, -0.5, { length: 2 }, 90)
      .on('north', 'curtain', -2.2, { width: 1.6, height: 2.3 }).on('north', 'wall_board', 0, { width: 0.9, height: 1.9, colour: 0 }, 0.15).on('north', 'goods_shelf', 2.3, { width: 2.2, goods: 0 })
      .add('table', 0, 0.8, { width: 1.2, depth: 0.8, height: 0.7 }).on('east', 'counter', 1, { length: 1.8, height: 1 }).add('plant_pot', 3.4, -0.6);
    return r.person(2.2, 1.6, 270, 'Assistant', '#c77d9b').person(0.3, -1.8, 180, 'Shopper').done();
  }),
  entry('barber_shop', 'Barber shop', 'Shops and cafes', ['haircut', 'salon', 'mirror'], 'Three barber chairs facing mirrors, a waiting bench, a wash basin and two barbers.', (n) => {
    const r = room(n, { w: 7, d: 5, floor: WHITE, doors: [at('south', 5.4)], windows: [at('south', 2.2, 2.2)] });
    for (const x of [-2, 0, 2]) r.on('north', 'washbasin', x, { width: 0.9 }).add('barber_chair', x, -1.15, undefined, 180);
    r.on('south', 'bench', -1.4, { length: 2.4 }).on('west', 'goods_shelf', 0.2, { width: 1.4, goods: 2, height: 1.4 }).on('east', 'washbasin', -0.3, { width: 0.8 }).on('east', 'plant_pot', 1.6);
    return r.person(-1.35, -0.9, 270, 'Barber', '#3b3f45').person(1.3, -0.9, 90, 'Barber', '#3b3f45').person(0.4, 1.3, 180, 'Customer').done();
  }),
  entry('bakery', 'Bakery', 'Shops and cafes', ['bread', 'food', 'oven'], 'A bakery with bread shelves, a serving counter, ovens, a baker and a customer.', (n) => {
    const r = room(n, { w: 7, d: 6, h: 3, floor: WOOD, doors: [at('south', 5.5)], windows: [at('south', 2.2, 2.4)] });
    r.add('counter', -0.6, 0, { length: 3.4, depth: 0.7, height: 1 }).add('crate_stack', -1.4, 0, { size: 0.5 }, 0, 1).add('screen', 0.7, 0, undefined, 180, 1)
      .on('north', 'goods_shelf', -1.8, { width: 2.2, goods: 3 }).on('north', 'goods_shelf', 0.5, { width: 2.2, goods: 3 }).on('north', 'appliance', 2.2, { type: 1 }).on('north', 'appliance', 2.9, { type: 1 })
      .on('west', 'goods_shelf', 1.2, { width: 2, goods: 3, height: 1.4 }).on('east', 'table', -0.8, { width: 1.8, depth: 0.8, height: 0.9 }).add('table', 1.9, 1.4, { width: 0.7, depth: 0.7 }).add('chair', 1.9, 0.75);
    return r.person(-0.4, -1.1, 0, 'Baker', '#f2f2f2').person(-0.2, 1.1, 180, 'Customer').done();
  }),
];

// ---- public rooms ----
const PUBLIC = [
  entry('classroom', 'Classroom', 'Public rooms', ['school', 'lesson', 'desks'], 'Rows of pupil desks facing a board and a teacher, with windows down one side.', (n) => {
    const r = room(n, { w: 8, d: 9, h: 3, doors: [at('east', 1.5)], windows: [at('west', 2, 1.8), at('west', 4.5, 1.8), at('west', 7, 1.8)] });
    r.on('north', 'wall_board', 0, { width: 3.6, height: 1.3, colour: 1 }, 0.9).desk(-2.2, -2.6, 180, 1.5);
    for (const x of [-2.2, 0, 2.2]) for (const z of [-0.8, 0.8, 2.4]) r.add('table', x, z, { width: 1.1, depth: 0.55, height: 0.72 }).add('chair', x, z + 0.6, undefined, 180);
    r.on('east', 'goods_shelf', 1.5, { width: 1.8, goods: 1, height: 1.4 }).on('south', 'wall_board', -1.5, { width: 2, colour: 3 }, 1);
    return r.person(0.6, -3.4, 0, 'Teacher', '#2e5fa8').person(3, 1.8, 270, 'Pupil').done();
  }),
  entry('lecture_hall', 'Lecture hall', 'Public rooms', ['university', 'talk', 'seats'], 'Raised rows of blue seats facing a big screen, a lectern and a speaker.', (n) => {
    const r = room(n, { w: 12, d: 12, h: 4.5, floor: GREY, doors: [at('east', 2)], windows: [at('west', 3, 2), at('west', 8, 2)] });
    r.on('north', 'screen', 0, { width: 5, height: 2.4, stand: 0 }, 1.4).add('table', -3.4, -3.9, { width: 0.8, depth: 0.6, height: 1 });
    rows(5, (i) => { const z = -1.4 + i * 1.5, rise = i * 0.25; if (i) r.add('floor_slab', 0, z + 0.05, { width: 11.6, depth: 1.5, height: rise, colour: DARK });
      for (const x of [-2.9, 2.9]) r.add('seat_row', x, z, { seats: 8, colour: 1 }, 180, rise); });
    return r.person(-2.6, -4.3, 0, 'Lecturer', '#3b3f45').done();
  }),
  entry('library_room', 'Library reading room', 'Public rooms', ['books', 'study', 'quiet'], 'Long reading tables and floor lamps between tall bookshelves, with a librarian.', (n) => {
    const r = room(n, { w: 11, d: 9, h: 3.4, walls: 'plaster', doors: [at('south', 5.5, 1.6)], windows: [at('south', 2, 2), at('south', 9, 2)] });
    for (const x of [-4, -1.6, 1.6, 4]) r.on('north', 'goods_shelf', x, { width: 2.2, height: 2.6, goods: 1 });
    for (const z of [-2.6, -0.2, 2.2]) r.on('west', 'goods_shelf', z, { width: 2.2, height: 2.6, goods: 1 }).on('east', 'goods_shelf', z, { width: 2.2, height: 2.6, goods: 1 });
    for (const x of [-2, 2]) { r.table(x, -0.3, { width: 2.4, depth: 1.1 }, 3).add('lamp_post', x, -2.2, { height: 1.8 }); }
    r.add('counter', 3, 2.8, { length: 2, height: 1 }).add('screen', 3.4, 2.8, undefined, 0, 1);
    return r.person(2.8, 3.55, 180, 'Librarian', '#3f7d3a').person(-0.1, 1.6, 200, 'Reader').done();
  }),
  entry('hospital_ward', 'Hospital ward', 'Public rooms', ['medical', 'beds', 'nurse'], 'Six hospital beds with curtains and drip stands, a nurse station, a nurse and a doctor.', (n) => {
    const r = room(n, { w: 10, d: 8, h: 3, floor: WHITE, doors: [at('south', 5, 1.8)], windows: [at('west', 4, 2), at('east', 4, 2)] });
    for (const x of [-3.4, -0.4, 2.6]) r.on('north', 'hospital_bed', x).on('north', 'shelf', x - 0.9, { width: 0.5, depth: 0.35, height: 0.8 }).add('curtain', x + 1.35, -2.9, { width: 1.8, height: 2, colour: 1 }, 90);
    for (const x of [-3.4, -0.4]) r.on('south', 'hospital_bed', x - (x < -1 ? 0 : 1.1));
    r.add('counter', 3, 1.8, { length: 2.2, height: 1 }).add('screen', 2.5, 1.8, undefined, 0, 1).add('chair', 3, 2.5, undefined, 180).on('east', 'goods_shelf', 3, { width: 1.4, goods: 2 });
    return r.person(-1.8, -0.9, 200, 'Nurse', '#9fd3e6').person(1, 0.2, 320, 'Doctor', '#f2f2f2').done();
  }),
  entry('clinic_waiting_room', 'Clinic waiting room', 'Public rooms', ['medical', 'queue', 'reception'], 'Rows of waiting chairs, a reception window, a notice board and patients.', (n) => {
    const r = room(n, { w: 8, d: 7, floor: GREY, doors: [at('south', 6.5), at('east', 1.6)], windows: [at('west', 3.5, 2)] });
    r.add('counter', 0, -2.2, { length: 2.6, height: 1.05 }).add('screen', -0.6, -2.3, undefined, 180, 1.05).add('chair', -0.6, -2.95);
    for (const z of [0, 1.4]) rows(4, (i) => r.add('chair', -2.6 + i * 0.6, z, undefined, 180).add('chair', 0.8 + i * 0.6, z, undefined, 180));
    r.on('north', 'wall_board', -2.8, { width: 1.4, colour: 3 }, 1.1).on('north', 'screen', 2.6, { width: 1.1, height: 0.65, stand: 0 }, 1.7).on('west', 'plant_pot', -2.5).on('west', 'table', 2.2, { width: 0.8, depth: 0.5, height: 0.45 });
    return r.person(0.7, -2.95, 0, 'Receptionist', '#9fd3e6').person(2.9, 0.6, 270, 'Patient').person(-3.2, 1.4, 90, 'Patient').done();
  }),
  entry('indoor_gym', 'Indoor gym', 'Public rooms', ['fitness', 'exercise', 'weights'], 'Running machines, weight racks, floor mats, a mirror wall and a trainer.', (n) => {
    const r = room(n, { w: 10, d: 8, h: 3.4, floor: DARK, walls: 'concrete', doors: [at('south', 8.5)], windows: [at('north', 2.5, 2.4), at('north', 7.5, 2.4)] });
    for (const x of [-3.6, -2.4, -1.2, 0]) r.add('treadmill', x, -2.7);
    r.on('west', 'wall_board', 0.8, { width: 3.4, height: 2, colour: 0 }, 0.2).on('east', 'weights_rack', -1.5, { length: 2.6 }).on('east', 'weights_rack', 1.3, { length: 2 });
    for (const x of [-2.6, -1.2, 0.2]) r.rug(x, 1.2, 0.8, 1.8, BLUE);
    r.add('table', 2.6, -0.2, { width: 0.5, depth: 1.3, height: 0.5 }).add('stool', 2.6, 1.3, { height: 0.5 }).on('south', 'bench', -2, { length: 2 }).on('south', 'appliance', 0, { type: 0 });
    return r.person(1.4, 0.8, 270, 'Trainer', '#c0392b').person(-1.2, 1.2, 0, 'Member').done();
  }),
  entry('cinema_hall', 'Cinema hall', 'Public rooms', ['movie', 'seats', 'screen'], 'A dark cinema with raised rows of red seats facing a wide screen with curtains.', (n) => {
    const r = room(n, { w: 12, d: 12, h: 5, floor: DARK, walls: 'concrete', doors: [at('east', 2), at('west', 2)] });
    r.on('north', 'screen', 0, { width: 7, height: 3, stand: 0 }, 1.2).on('north', 'curtain', -4.6, { width: 1.8, height: 4.6 }).on('north', 'curtain', 4.6, { width: 1.8, height: 4.6 });
    rows(5, (i) => { const z = -1 + i * 1.3, rise = i * 0.25; if (i) r.add('floor_slab', 0, z + 0.02, { width: 9.6, depth: 1.3, height: rise, colour: RED });
      for (const x of [-2.5, 2.5]) r.add('seat_row', x, z, { seats: 7 }, 180, rise); });
    return r.person(5.2, -2, 270, 'Usher', '#3b3f45').done();
  }),
  entry('theatre_stage', 'Theatre stage', 'Public rooms', ['play', 'curtain', 'performance'], 'A raised wooden stage with red curtains, two actors and rows of audience seats.', (n) => {
    const r = room(n, { w: 12, d: 12, h: 5, floor: DARK, walls: 'brick', doors: [at('south', 6, 1.8)] });
    r.add('floor_slab', 0, -3.6, { width: 10, depth: 4.4, height: 0.8, colour: WOOD }).on('north', 'curtain', 0, { width: 9.6, height: 4.2 }, 0)
      .add('curtain', -4.4, -1.7, { width: 1.2, height: 4 }, 0, 0.8).add('curtain', 4.4, -1.7, { width: 1.2, height: 4 }, 0, 0.8).add('table', 1.2, -3.8, { width: 0.9 }, 0, 0.8).add('chair', 2.1, -3.8, undefined, 270, 0.8).add('statue', -2.8, -4.6, { height: 2 }, 0, 0.8);
    rows(4, (i) => { for (const x of [-2.8, 2.8]) r.add('seat_row', x, 0.2 + i * 1.3, { seats: 8 }, 180); });
    const world = r.done();
    // the actors stand on the deck, so they are lifted onto it
    for (const [who, x, heading, top] of [['Actor', -1, 60, '#2e5fa8'], ['Actor', 0.4, 300, '#e8c547']]) world.layers.cast.items.push(makeCastMember({ id: `person-${world.layers.cast.items.length + 1}`, kind: 'person', position: [x, 0.8, -2.8], heading, name: who, look: { top } }));
    return world;
  }),
  entry('courtroom', 'Courtroom', 'Public rooms', ['law', 'judge', 'trial'], "A court with a raised judge's bench, witness box, jury seats, lawyers' tables and public benches.", (n) => {
    const r = room(n, { w: 11, d: 11, h: 4, walls: 'wood', floor: GREY, doors: [at('south', 5.5, 1.8)], windows: [at('west', 3, 1.6), at('east', 8, 1.6)] });
    r.add('floor_slab', 0, -4.2, { width: 5, depth: 2.2, height: 0.4, colour: WOOD }).add('counter', 0, -3.6, { length: 3.2, depth: 0.7, height: 1 }, 0, 0.4).add('chair', 0, -4.4, { size: 0.7, height: 1.2 }, 0, 0.4)
      .on('north', 'flag', -3.6, { poleHeight: 2.6, flagWidth: 0.9 }).on('north', 'wall_board', 0, { width: 2, height: 1, colour: 3 }, 2.2)
      .add('counter', -3.1, -2.6, { length: 1.2, height: 1 }).add('counter', 3.4, -0.9, { length: 3.4, depth: 0.5, height: 0.9 }, 90);
    rows(5, (i) => { r.add('chair', 4.2, -2.3 + i * 0.7, undefined, 270).add('chair', 5, -2.3 + i * 0.7, undefined, 270); });
    for (const x of [-2, 2]) r.add('table', x, -0.2, { width: 1.8, depth: 0.8 }).add('chair', x - 0.4, 0.5, undefined, 180).add('chair', x + 0.4, 0.5, undefined, 180);
    r.add('barrier_fence', -3, 1.5, { length: 4, height: 0.9 }).add('barrier_fence', 3, 1.5, { length: 4, height: 0.9 });
    for (const z of [2.6, 3.7]) r.add('bench', -3, z, { length: 3.6 }, 180).add('bench', 3, z, { length: 3.6 }, 180);
    const world = r.person(-3.1, -3.3, 30, 'Witness').person(-1.2, -1.3, 180, 'Lawyer', '#3b3f45').person(2.4, -1.3, 180, 'Lawyer', '#3b3f45').done();
    world.layers.cast.items.push(makeCastMember({ id: 'person-4', kind: 'person', position: [0.9, 0.4, -4.2], heading: 0, name: 'Judge', look: { top: '#3b3f45' } }));
    return world;
  }),
  entry('interview_room', 'Police interview room', 'Public rooms', ['police', 'questions', 'thriller'], 'A bare grey room with one table, facing chairs, a recorder and a dark viewing window.', (n) => {
    const r = room(n, { w: 4.5, d: 4, floor: GREY, walls: 'concrete', doors: [at('south', 3)] });
    r.add('table', 0, -0.3, { width: 1.4, depth: 0.8 }).add('chair', 0, -1.1).add('chair', -0.35, 0.5, undefined, 180).add('chair', 0.35, 0.5, undefined, 180)
      .add('screen', 0.45, -0.3, { width: 0.3, height: 0.2, stand: 0 }, 270, 0.75).on('west', 'wall_board', -0.2, { width: 2, height: 1, colour: 2 }, 1)
      .add('lamp_post', 1.6, -1.4, { height: 1.8 }).on('east', 'screen', 0, { width: 0.4, height: 0.25, stand: 0 }, 2.2);
    return r.person(-1.2, -1.2, 60, 'Detective', '#2e5fa8').person(1.2, -1.1, 300, 'Person interviewed').done();
  }),
  entry('hotel_lobby', 'Hotel lobby', 'Public rooms', ['travel', 'reception', 'luggage'], 'A grand entrance with columns, a fountain, a front desk, sofas and guests.', (n) => {
    const r = room(n, { w: 14, d: 11, h: 4.5, floor: WHITE, doors: [at('south', 7, 2)], windows: [at('south', 2.5, 3), at('south', 11.5, 3), at('west', 5.5, 3)] });
    r.rug(0, 1.8, 2.4, 7, RED);
    for (const x of [-3.2, 3.2]) for (const z of [-2, 2]) r.add('column', x, z, { radius: 0.3, height: 3.8 });
    r.add('fountain', 0, -0.4, { radius: 1.2, height: 1.4 }).add('counter', 0, -3.8, { length: 4, depth: 0.8, height: 1.1 }).add('screen', -1, -3.95, undefined, 180, 1.1)
      .on('north', 'wall_board', 0, { width: 4, height: 1.6, colour: 3 }, 1.6);
    for (const [x, rot] of [[-5.3, 90], [5.3, 270]]) r.rug(x, 0.8, 2.6, 3, BLUE).add('sofa', x + (x < 0 ? -0.8 : 0.8), 0.8, { width: 2.4 }, rot).add('table', x + (x < 0 ? 0.3 : -0.3), 0.8, { width: 0.7, depth: 1.2, height: 0.45 }).add('plant_pot', x, -1.6, { height: 2 }).add('plant_pot', x, 3.2, { height: 2 });
    r.add('crate_stack', 2.1, 3.6, { size: 0.5 });
    return r.person(1.2, -4.6, 0, 'Receptionist', '#c0392b').person(-0.6, -2.8, 180, 'Guest').person(1.6, 2.8, 210, 'Porter', '#e8c547').done();
  }),
  entry('warehouse_aisle', 'Warehouse aisle', 'Public rooms', ['storage', 'racks', 'forklift'], 'Inside a warehouse: two tall rows of loaded racks, a forklift, pallets and a worker.', (n) => {
    const r = room(n, { w: 10, d: 16, h: 6, floor: GREY, walls: 'metal', doors: [at('south', 5, 2)] });
    rows(4, (i) => { const z = -5.6 + i * 3.1; for (const x of [-2.6, 2.6]) r.add('pallet_rack', x, z, { width: 3, depth: 1.2, height: 5, levels: 4 }, 90); });
    r.rug(-1.6, 0, 0.12, 14, WOOD).rug(1.6, 0, 0.12, 14, WOOD).add('forklift', 0.4, -2, undefined, 90).add('shipping_pallet', -0.7, 2.6).add('shipping_pallet', 4.2, 6).on('west', 'crate_stack', 6, { size: 0.7 });
    return r.person(0.2, 1.4, 180, 'Worker', '#e8c547').done();
  }),
];

export const ENTRIES = Object.freeze([...HOMES, ...OFFICES, ...SHOPS, ...PUBLIC]);
